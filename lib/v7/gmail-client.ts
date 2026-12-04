import type { InboundGmail } from "./gmail-reply-loop";
import type { GmailMailboxClient } from "./gmail-hook";

export type GmailEnv = {
  GMAIL_OAUTH_CLIENT_ID?: string;
  GMAIL_OAUTH_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN_INFO?: string;
  GMAIL_REFRESH_TOKEN_GABY?: string;
  GMAIL_PUBSUB_TOPIC?: string;
  [key: string]: string | undefined;
};

export function gmailClientFromEnv(env: GmailEnv, fetchImpl: typeof fetch): GmailMailboxClient {
  const configured = !!(
    env.GMAIL_OAUTH_CLIENT_ID?.trim() &&
    env.GMAIL_OAUTH_CLIENT_SECRET?.trim() &&
    (env.GMAIL_REFRESH_TOKEN_INFO?.trim() || env.GMAIL_REFRESH_TOKEN_GABY?.trim())
  );
  return {
    configured,
    listHistory: (mailbox, startHistoryId) => listHistory(fetchImpl, env, mailbox, startHistoryId),
    watch: (mailbox) => watchMailbox(fetchImpl, env, mailbox),
    send: (input) => sendMail(fetchImpl, env, input),
  };
}

async function tokenFor(fetchImpl: typeof fetch, env: GmailEnv, mailbox: string): Promise<string | null> {
  const refresh = mailbox.startsWith("gaby@") ? env.GMAIL_REFRESH_TOKEN_GABY : env.GMAIL_REFRESH_TOKEN_INFO;
  const clientId = env.GMAIL_OAUTH_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GMAIL_OAUTH_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret || !refresh?.trim()) return null;
  const response = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refresh.trim(),
    }),
  });
  if (!response.ok) return null;
  const json = (await response.json()) as { access_token?: unknown };
  return typeof json.access_token === "string" ? json.access_token : null;
}

async function listHistory(fetchImpl: typeof fetch, env: GmailEnv, mailbox: string, startHistoryId: string): Promise<{ historyId: string; messages: InboundGmail[] }> {
  const token = await tokenFor(fetchImpl, env, mailbox);
  if (!token) return { historyId: startHistoryId, messages: [] };
  const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(mailbox)}/history`);
  url.searchParams.set("startHistoryId", startHistoryId);
  url.searchParams.set("historyTypes", "messageAdded");
  url.searchParams.set("labelId", "INBOX");
  const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) return { historyId: startHistoryId, messages: [] };
  const json = (await response.json()) as { historyId?: string; history?: Array<{ messagesAdded?: Array<{ message?: { id?: string } }> }> };
  const ids = new Set<string>();
  for (const item of json.history ?? []) {
    for (const added of item.messagesAdded ?? []) {
      if (added.message?.id) ids.add(added.message.id);
    }
  }
  const messages: InboundGmail[] = [];
  for (const id of ids) {
    const message = await readMessage(fetchImpl, token, mailbox, id);
    if (message) messages.push(message);
  }
  return { historyId: json.historyId || startHistoryId, messages };
}

async function readMessage(fetchImpl: typeof fetch, token: string, mailbox: string, id: string): Promise<InboundGmail | null> {
  const url = `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(mailbox)}/messages/${encodeURIComponent(id)}?format=full`;
  const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) return null;
  const json = (await response.json()) as {
    id?: string;
    threadId?: string;
    labelIds?: string[];
    internalDate?: string;
    payload?: { headers?: Array<{ name?: string; value?: string }>; body?: { data?: string }; parts?: unknown[] };
  };
  const headers = json.payload?.headers ?? [];
  const header = (name: string) => headers.find((item) => item.name?.toLowerCase() === name)?.value ?? "";
  const received = json.internalDate ? new Date(Number(json.internalDate)).toISOString() : new Date().toISOString();
  return {
    mailbox,
    messageId: json.id ?? id,
    threadId: json.threadId ?? null,
    labelIds: json.labelIds ?? [],
    from: header("from"),
    to: header("to"),
    subject: header("subject"),
    body: decodeBody(json.payload),
    receivedAt: received,
  };
}

function decodeBody(payload: { body?: { data?: string }; parts?: unknown[] } | undefined): string {
  if (!payload) return "";
  if (payload.body?.data) return Buffer.from(payload.body.data, "base64url").toString("utf8");
  const parts = Array.isArray(payload.parts) ? payload.parts : [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const record = part as { mimeType?: string; body?: { data?: string }; parts?: unknown[] };
    if (record.mimeType === "text/plain" && record.body?.data) return Buffer.from(record.body.data, "base64url").toString("utf8");
    const nested = decodeBody(record);
    if (nested) return nested;
  }
  return "";
}

async function watchMailbox(fetchImpl: typeof fetch, env: GmailEnv, mailbox: string): Promise<{ historyId: string; expiration: string }> {
  const token = await tokenFor(fetchImpl, env, mailbox);
  const topic = env.GMAIL_PUBSUB_TOPIC?.trim() ?? "";
  if (!token || !topic) throw new Error("gmail_unconfigured");
  const response = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(mailbox)}/watch`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ topicName: topic, labelIds: ["INBOX"] }),
  });
  if (!response.ok) throw new Error("gmail_watch_failed");
  const json = (await response.json()) as { historyId?: string; expiration?: string };
  if (!json.historyId || !json.expiration) throw new Error("gmail_watch_failed");
  return { historyId: String(json.historyId), expiration: String(json.expiration) };
}

async function sendMail(
  fetchImpl: typeof fetch,
  env: GmailEnv,
  input: { from: string; to: string; subject: string; body: string }
): Promise<{ id: string }> {
  const token = await tokenFor(fetchImpl, env, input.from);
  if (!token) throw new Error("gmail_unconfigured");
  const raw = Buffer.from(
    [`From: ${input.from}`, `To: ${input.to}`, `Subject: ${input.subject}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", input.body].join("\r\n")
  ).toString("base64url");
  const response = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(input.from)}/messages/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
  });
  if (!response.ok) throw new Error("gmail_send_failed");
  const json = (await response.json()) as { id?: string };
  if (!json.id) throw new Error("gmail_send_failed");
  return { id: json.id };
}

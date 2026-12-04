import { GMAIL_GABY_ALIAS, GMAIL_INFO_MAILBOX } from "./copy";
import type { GmailMailboxClient, GmailSendAsState } from "./gmail-hook";
import { emailAddress, type InboundGmail } from "./gmail-reply-loop";

export type GmailEnv = {
  GMAIL_OAUTH_CLIENT_ID?: string;
  GMAIL_OAUTH_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN_INFO?: string;
  /** @deprecated gaby@ is a send-as alias on the info mailbox. This field is never read. */
  GMAIL_REFRESH_TOKEN_GABY?: string;
  GMAIL_PUBSUB_TOPIC?: string;
  [key: string]: string | undefined;
};

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const SEND_AS_TTL_MS = 60_000;

type SendAsAlias = {
  sendAsEmail?: string;
  isPrimary?: boolean;
  verificationStatus?: string;
};

type SendAsCache = {
  value: { at: number; aliases: SendAsAlias[] } | null;
};

type Header = { name?: string; value?: string };

export function gmailClientFromEnv(env: GmailEnv, fetchImpl: typeof fetch): GmailMailboxClient {
  const cache: SendAsCache = { value: null };
  const configured = !!(
    env.GMAIL_OAUTH_CLIENT_ID?.trim() &&
    env.GMAIL_OAUTH_CLIENT_SECRET?.trim() &&
    env.GMAIL_REFRESH_TOKEN_INFO?.trim()
  );
  return {
    configured,
    listHistory: (mailbox, startHistoryId) => listHistory(fetchImpl, env, mailbox, startHistoryId),
    watch: (mailbox) => watchMailbox(fetchImpl, env, mailbox),
    send: (input) => sendMail(fetchImpl, env, input, cache),
    sendAsReadiness: () => sendAsReadiness(fetchImpl, env, cache),
  };
}

async function tokenFor(fetchImpl: typeof fetch, env: GmailEnv): Promise<string | null> {
  const refresh = env.GMAIL_REFRESH_TOKEN_INFO;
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

async function listHistory(
  fetchImpl: typeof fetch,
  env: GmailEnv,
  _mailbox: string,
  startHistoryId: string
): Promise<{ historyId: string; messages: InboundGmail[] }> {
  const token = await tokenFor(fetchImpl, env);
  if (!token) return { historyId: startHistoryId, messages: [] };
  const url = new URL(`${GMAIL_API}/history`);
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
    const message = await readMessage(fetchImpl, token, id);
    if (message) messages.push(message);
  }
  return { historyId: json.historyId || startHistoryId, messages };
}

async function readMessage(fetchImpl: typeof fetch, token: string, id: string): Promise<InboundGmail | null> {
  const url = `${GMAIL_API}/messages/${encodeURIComponent(id)}?format=full`;
  const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) return null;
  const json = (await response.json()) as {
    id?: string;
    threadId?: string;
    labelIds?: string[];
    internalDate?: string;
    payload?: { headers?: Header[]; body?: { data?: string }; parts?: unknown[] };
  };
  const headers = json.payload?.headers ?? [];
  const header = (name: string) => headers.find((item) => item.name?.toLowerCase() === name)?.value ?? "";
  const received = json.internalDate ? new Date(Number(json.internalDate)).toISOString() : new Date().toISOString();
  return {
    mailbox: mailboxFromHeaders(headers),
    messageId: json.id ?? id,
    threadId: json.threadId ?? null,
    labelIds: json.labelIds ?? [],
    from: header("from"),
    to: header("to"),
    subject: header("subject"),
    body: decodeBody(json.payload),
    receivedAt: received,
    headers: {
      "auto-submitted": header("auto-submitted"),
      "x-autoreply": header("x-autoreply"),
      "x-autorespond": header("x-autorespond"),
      precedence: header("precedence"),
      "list-id": header("list-id"),
      "list-unsubscribe": header("list-unsubscribe"),
    },
  };
}

export function mailboxFromHeaders(headers: readonly Header[]): string {
  const addressed = ["to", "cc", "delivered-to"]
    .flatMap((name) => headers.filter((item) => item.name?.toLowerCase() === name).map((item) => item.value ?? ""))
    .join(" ")
    .toLowerCase();
  if (addressed.includes(GMAIL_GABY_ALIAS)) return GMAIL_GABY_ALIAS;
  return GMAIL_INFO_MAILBOX;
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

async function watchMailbox(fetchImpl: typeof fetch, env: GmailEnv, _mailbox: string): Promise<{ historyId: string; expiration: string }> {
  const token = await tokenFor(fetchImpl, env);
  const topic = env.GMAIL_PUBSUB_TOPIC?.trim() ?? "";
  if (!token || !topic) throw new Error("gmail_unconfigured");
  const response = await fetchImpl(`${GMAIL_API}/watch`, {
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
  input: { from: string; to: string; subject: string; body: string },
  cache: SendAsCache
): Promise<{ id: string }> {
  const token = await tokenFor(fetchImpl, env);
  if (!token) throw new Error("gmail_unconfigured");
  await assertSendAs(fetchImpl, token, input.from, cache);
  const raw = Buffer.from(
    [`From: ${input.from}`, `To: ${input.to}`, `Subject: ${input.subject}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", input.body].join("\r\n")
  ).toString("base64url");
  const response = await fetchImpl(`${GMAIL_API}/messages/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
  });
  if (!response.ok) throw new Error("gmail_send_failed");
  const json = (await response.json()) as { id?: string };
  if (!json.id) throw new Error("gmail_send_failed");
  return { id: json.id };
}

async function sendAsReadiness(fetchImpl: typeof fetch, env: GmailEnv, cache: SendAsCache): Promise<{ address: string; status: GmailSendAsState }> {
  const token = await tokenFor(fetchImpl, env);
  if (!token) return { address: GMAIL_GABY_ALIAS, status: "unconfigured" };
  try {
    const aliases = await loadSendAs(fetchImpl, token, cache);
    return { address: GMAIL_GABY_ALIAS, status: classifySendAs(aliases, GMAIL_GABY_ALIAS) };
  } catch {
    return { address: GMAIL_GABY_ALIAS, status: "unconfigured" };
  }
}

async function assertSendAs(fetchImpl: typeof fetch, token: string, from: string, cache: SendAsCache): Promise<void> {
  const aliases = await loadSendAs(fetchImpl, token, cache);
  if (!sendAsAllows(classifySendAs(aliases, from))) throw new Error("gmail_sendas_unverified");
}

async function loadSendAs(fetchImpl: typeof fetch, token: string, cache: SendAsCache): Promise<SendAsAlias[]> {
  const now = Date.now();
  if (cache.value && now - cache.value.at < SEND_AS_TTL_MS) return cache.value.aliases;
  const response = await fetchImpl(`${GMAIL_API}/settings/sendAs`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("gmail_sendas_unverified");
  const json = (await response.json()) as { sendAs?: SendAsAlias[] };
  const aliases = Array.isArray(json.sendAs) ? json.sendAs : [];
  cache.value = { at: now, aliases };
  return aliases;
}

function classifySendAs(aliases: readonly SendAsAlias[], from: string): Exclude<GmailSendAsState, "unconfigured" | "unknown"> {
  const match = aliases.find((alias) => emailAddress(alias.sendAsEmail ?? "") === emailAddress(from));
  if (!match) return "missing";
  if (match.isPrimary === true) return "primary";
  if ((match.verificationStatus ?? "").toLowerCase() === "accepted") return "accepted";
  return "pending";
}

function sendAsAllows(status: Exclude<GmailSendAsState, "unconfigured" | "unknown">): boolean {
  switch (status) {
    case "accepted":
    case "primary":
      return true;
    case "pending":
    case "missing":
      return false;
    default: {
      const neverStatus: never = status;
      return neverStatus;
    }
  }
}

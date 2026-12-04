import { createVerify, timingSafeEqual, createHash } from "node:crypto";

import { GMAIL_GABY_ALIAS, GMAIL_INFO_MAILBOX, GMAIL_PRIMARY_ADDRESS } from "./copy";
import { recordOpsEvent } from "./ops-events";
import { processInboundGmail, type InboundGmail } from "./gmail-reply-loop";
import { isRecord, type V7Store } from "./store";

export const GMAIL_HISTORY_FACT = "ops.gmail_history";

export type PubSubNotice = {
  emailAddress: string;
  historyId: string;
};

export type GmailHistoryCursor = {
  historyId: string;
  expiration?: string | null;
};

export type GmailHistoryState = Record<string, GmailHistoryCursor>;

export const GMAIL_CURSOR_KEY = GMAIL_INFO_MAILBOX;

const CURSOR_READ_KEYS = [GMAIL_INFO_MAILBOX, GMAIL_PRIMARY_ADDRESS, GMAIL_GABY_ALIAS] as const;

export type GmailSendAsState = "accepted" | "pending" | "missing" | "primary" | "unconfigured" | "unknown";

export type GmailMailboxClient = {
  configured: boolean;
  listHistory(mailbox: string, startHistoryId: string): Promise<{ historyId: string; messages: InboundGmail[] }>;
  watch(mailbox: string): Promise<{ historyId: string; expiration: string }>;
  send(input: { from: string; to: string; subject: string; body: string }): Promise<{ id: string }>;
  sendAsReadiness?: () => Promise<{ address: string; status: GmailSendAsState }>;
};

export type Jwk = {
  kid?: string;
  kty: string;
  n?: string;
  e?: string;
  alg?: string;
  use?: string;
};

export type GmailHookDeps = {
  secret?: string;
  audience?: string;
  serviceAccount?: string;
  nowMs?: number;
  store: V7Store;
  gmail: GmailMailboxClient;
  waitUntil?: (promise: Promise<unknown>) => void;
  fetchJwks?: (kid?: string) => Promise<Jwk[]>;
};

const ALLOWED = new Set<string>([GMAIL_INFO_MAILBOX, GMAIL_PRIMARY_ADDRESS, GMAIL_GABY_ALIAS]);

export function canonicalMailbox(email: string): string | null {
  const value = email.trim().toLowerCase();
  if (!ALLOWED.has(value)) return null;
  return GMAIL_CURSOR_KEY;
}

export function tagInboundMailbox(message: { mailbox?: string; to?: string }): string {
  const mailbox = (message.mailbox ?? "").trim().toLowerCase();
  const to = (message.to ?? "").toLowerCase();
  if (mailbox === GMAIL_GABY_ALIAS || to.includes(GMAIL_GABY_ALIAS)) return GMAIL_GABY_ALIAS;
  return GMAIL_INFO_MAILBOX;
}

export function readHistoryCursor(state: GmailHistoryState): GmailHistoryCursor | null {
  for (const key of CURSOR_READ_KEYS) {
    const cursor = state[key];
    if (cursor?.historyId) return cursor;
  }
  return null;
}

export function decodePubSubPush(body: unknown): PubSubNotice | null {
  if (!isRecord(body) || !isRecord(body.message)) return null;
  const data = body.message.data;
  if (typeof data !== "string" || !data) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(data, "base64").toString("utf8"));
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const emailAddress = typeof parsed.emailAddress === "string" ? parsed.emailAddress.trim().toLowerCase() : "";
  const historyId = typeof parsed.historyId === "string" || typeof parsed.historyId === "number" ? String(parsed.historyId) : "";
  if (!emailAddress || !historyId) return null;
  return { emailAddress, historyId };
}

export async function authorizeGmailPush(request: Request, deps: Pick<GmailHookDeps, "secret" | "audience" | "serviceAccount" | "nowMs" | "fetchJwks">): Promise<boolean> {
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  const shared = request.headers.get("x-preppy-webhook-secret") ?? "";
  if (deps.secret && (timingSafeString(bearer, deps.secret) || timingSafeString(shared, deps.secret))) return true;
  if (!bearer.includes(".")) return false;
  return verifyPubSubJwt(bearer, deps);
}

export async function handleGmailHook(request: Request, deps: GmailHookDeps): Promise<Response> {
  if (!(await authorizeGmailPush(request, deps))) {
    await recordOpsEvent(deps.store, { source: "gmail", kind: "webhook", ok: false, detail: { status: 401 } });
    return new Response(null, { status: 401 });
  }
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const notice = decodePubSubPush(body);
  if (!notice) {
    await recordOpsEvent(deps.store, { source: "gmail", kind: "webhook", ok: false, detail: { status: 400 } });
    return new Response(null, { status: 400 });
  }
  if (!ALLOWED.has(notice.emailAddress)) {
    await recordOpsEvent(deps.store, { source: "gmail", kind: "webhook", ok: true, detail: { status: 200 } });
    return new Response(null, { status: 200 });
  }
  const task = processGmailNotification(deps.store, deps.gmail, notice, new Date(deps.nowMs ?? Date.now()).toISOString())
    .then(() => recordOpsEvent(deps.store, { source: "gmail", kind: "webhook", ok: true, detail: { status: 200 } }))
    .catch(() => recordOpsEvent(deps.store, { source: "gmail", kind: "webhook", ok: false, detail: { status: 500 } }));
  if (deps.waitUntil) deps.waitUntil(task);
  else await task;
  return new Response(null, { status: 200 });
}

export async function readHistoryState(store: V7Store): Promise<GmailHistoryState> {
  const value = await store.getFact(GMAIL_HISTORY_FACT);
  if (!isRecord(value)) return {};
  const state: GmailHistoryState = {};
  for (const [key, item] of Object.entries(value)) {
    if (!isRecord(item) || typeof item.historyId !== "string") continue;
    state[key] = { historyId: item.historyId, expiration: typeof item.expiration === "string" ? item.expiration : null };
  }
  return state;
}

export async function processGmailNotification(
  store: V7Store,
  gmail: GmailMailboxClient,
  notice: PubSubNotice,
  nowIso: string
): Promise<void> {
  const mailbox = canonicalMailbox(notice.emailAddress);
  if (!mailbox) return;
  const state = await readHistoryState(store);
  const existing = readHistoryCursor(state);
  const cursor = existing?.historyId ?? null;
  if (!cursor) {
    await store.upsertUnlockedFact(
      GMAIL_HISTORY_FACT,
      "ops",
      { [GMAIL_CURSOR_KEY]: { historyId: notice.historyId, expiration: null } },
      "v7 gmail history cursor"
    );
    return;
  }
  if (!gmail.configured) return;
  if (historyNewer(cursor, notice.historyId) === "older") return;
  const page = await gmail.listHistory(mailbox, cursor);
  for (const message of page.messages) {
    await processInboundGmail(store, { ...message, mailbox: tagInboundMailbox(message) }, nowIso);
  }
  const expiration = state[GMAIL_CURSOR_KEY]?.expiration ?? existing?.expiration ?? null;
  await store.upsertUnlockedFact(
    GMAIL_HISTORY_FACT,
    "ops",
    { [GMAIL_CURSOR_KEY]: { historyId: page.historyId || notice.historyId, expiration } },
    "v7 gmail history cursor"
  );
}

export function historyNewer(stored: string, incoming: string): "older" | "same" | "newer" {
  try {
    const left = BigInt(stored);
    const right = BigInt(incoming);
    if (right < left) return "older";
    if (right === left) return "same";
    return "newer";
  } catch {
    if (incoming < stored) return "older";
    if (incoming === stored) return "same";
    return "newer";
  }
}

function timingSafeString(input: string, expected: string): boolean {
  if (!input || !expected) return false;
  const left = createHash("sha256").update(input).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

type JwtPayload = {
  iss?: string;
  aud?: string | string[];
  exp?: number;
  email?: string;
  email_verified?: boolean;
};

export async function verifyPubSubJwt(
  token: string,
  deps: Pick<GmailHookDeps, "audience" | "serviceAccount" | "nowMs" | "fetchJwks">
): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [encodedHeader, encodedPayload, encodedSig] = parts;
  let header: { alg?: string; kid?: string };
  let payload: JwtPayload;
  try {
    header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8")) as { alg?: string; kid?: string };
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as JwtPayload;
  } catch {
    return false;
  }
  if (header.alg !== "RS256") return false;
  if (payload.iss !== "https://accounts.google.com" && payload.iss !== "accounts.google.com") return false;
  const now = Math.floor((deps.nowMs ?? Date.now()) / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= now) return false;
  if (deps.audience) {
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes(deps.audience)) return false;
  }
  if (deps.serviceAccount) {
    if (payload.email_verified !== true || payload.email !== deps.serviceAccount) return false;
  }
  if (!deps.fetchJwks || typeof header.kid !== "string" || !header.kid) return false;
  let keys: Jwk[];
  try {
    keys = await deps.fetchJwks(header.kid);
  } catch {
    return false;
  }
  const jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) return false;
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();
  try {
    return verifier.verify({ key: jwk, format: "jwk" }, Buffer.from(encodedSig, "base64url"));
  } catch {
    return false;
  }
}

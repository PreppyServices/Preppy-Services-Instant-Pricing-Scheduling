import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { relayToGaby, scheduleRelay, type GabyRelayEnv } from "./gabyRelay";

const MAX_BODY_BYTES = 65536;

export type JobberWebhookEnv = GabyRelayEnv & {
  JOBBER_CLIENT_SECRET?: string;
};

export type JobberWebhookDeps = {
  env: JobberWebhookEnv;
  fetch: typeof fetch;
  waitUntil?: (promise: Promise<unknown>) => void;
};

type WebhookEvent = {
  topic: string | null;
  itemId: string | null;
  occurredAt: string | null;
};

function unauthorized(): Response {
  return new Response(null, { status: 401 });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function readJobberWebhookEvent(body: unknown): WebhookEvent {
  const empty: WebhookEvent = { topic: null, itemId: null, occurredAt: null };
  const event = asRecord(asRecord(asRecord(body)?.data)?.webHookEvent);
  if (!event) return empty;
  const occurredAt = readString(event.occurredAt) ?? readString(event.occuredAt);
  return {
    topic: readString(event.topic),
    itemId: readString(event.itemId),
    occurredAt,
  };
}

function signatureMatches(raw: Buffer, secret: string, header: string): boolean {
  const digest = createHmac("sha256", secret).update(raw).digest("base64");
  const left = createHash("sha256").update(digest).digest();
  const right = createHash("sha256").update(header).digest();
  return timingSafeEqual(left, right);
}

export async function handleJobberWebhook(request: Request, deps: JobberWebhookDeps): Promise<Response> {
  const secret = deps.env.JOBBER_CLIENT_SECRET?.trim() ?? "";
  if (!secret) return unauthorized();

  const declared = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return unauthorized();

  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.byteLength > MAX_BODY_BYTES) return unauthorized();

  const header = request.headers.get("X-Jobber-Hmac-SHA256");
  if (!header || !signatureMatches(raw, secret, header)) return unauthorized();

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    parsed = null;
  }
  const event = readJobberWebhookEvent(parsed);
  const task = relayToGaby(deps.fetch, deps.env, {
    source: "jobber",
    topic: event.topic,
    itemId: event.itemId,
    occurredAt: event.occurredAt,
  });
  const pending = scheduleRelay(deps.waitUntil, task);
  if (pending) await pending;
  return new Response(null, { status: 200 });
}

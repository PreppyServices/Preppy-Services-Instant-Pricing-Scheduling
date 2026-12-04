import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { cronAuthorized } from "./cron-auth";
import { exchangeJobberCode, jobberAuthorizeUrl, jobberReaderFromEnv, type JobberClientEnv } from "./jobber-client";
import { processJobberEvent, type JobberProcessResult } from "./jobber-hook";
import { requestSecure, sessionFromRequest, type OpsAuthEnv } from "./ops-auth";
import { recordOpsEvent } from "./ops-events";
import type { V7Store } from "./store";

export const JOBBER_STATE_COOKIE = "preppy_jobber_state";
const STATE_MS = 10 * 60 * 1000;

type StatePayload = { v: 1; csrf: string; exp: number };

export type JobberOAuthDeps = {
  env: OpsAuthEnv & JobberClientEnv;
  store: V7Store;
  fetch: typeof fetch;
  nowMs?: number;
};

export function signJobberState(secret: string, csrf: string, nowMs: number): string {
  const payload: StatePayload = { v: 1, csrf, exp: nowMs + STATE_MS };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readJobberState(token: string, secret: string, nowMs: number): StatePayload | null {
  if (!secret || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const left = createHash("sha256").update(sig).digest();
  const right = createHash("sha256").update(expected).digest();
  if (!timingSafeEqual(left, right)) return null;
  let payload: StatePayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as StatePayload;
  } catch {
    return null;
  }
  if (payload.v !== 1 || typeof payload.csrf !== "string" || payload.csrf.length < 8) return null;
  if (typeof payload.exp !== "number" || payload.exp <= nowMs) return null;
  return payload;
}

export async function handleJobberConnect(request: Request, deps: JobberOAuthDeps): Promise<Response> {
  const nowMs = deps.nowMs ?? Date.now();
  const session = sessionFromRequest(request, deps.env, nowMs);
  if (!session) return redirect("/ops/login");
  const clientId = deps.env.JOBBER_CLIENT_ID?.trim() ?? "";
  const secret = deps.env.OPS_OWNER_SESSION_SECRET?.trim() ?? "";
  if (!clientId || !secret) return redirect("/ops?jobber=unconfigured");
  const state = signJobberState(secret, session.csrf, nowMs);
  const headers = new Headers({
    Location: jobberAuthorizeUrl(clientId, state),
    "Cache-Control": "no-store",
    "Set-Cookie": stateCookie(state, requestSecure(request), 600),
  });
  return new Response(null, { status: 302, headers });
}

export async function handleJobberCallback(request: Request, deps: JobberOAuthDeps): Promise<Response> {
  const nowMs = deps.nowMs ?? Date.now();
  const url = new URL(request.url);
  const secret = deps.env.OPS_OWNER_SESSION_SECRET?.trim() ?? "";
  const cookie = readCookie(request, JOBBER_STATE_COOKIE);
  const state = url.searchParams.get("state") ?? "";
  const clear = stateCookie("", requestSecure(request), 0);
  if (!secret || !cookie || !state || !sameToken(cookie, state)) {
    return redirect("/ops?jobber=state", clear);
  }
  const payload = readJobberState(state, secret, nowMs);
  const session = sessionFromRequest(request, deps.env, nowMs);
  if (!payload || (session && session.csrf !== payload.csrf)) {
    return redirect("/ops?jobber=state", clear);
  }
  if (url.searchParams.get("error")) {
    await recordOpsEvent(deps.store, { source: "jobber", kind: "oauth", ok: false, detail: { reason: "denied" } });
    return redirect("/ops?jobber=denied", clear);
  }
  const code = url.searchParams.get("code") ?? "";
  if (!code) return redirect("/ops?jobber=state", clear);
  const exchanged = await exchangeJobberCode(deps.fetch, deps.env, code, nowMs);
  if (exchanged.ok === false) {
    await recordOpsEvent(deps.store, {
      source: "jobber",
      kind: "oauth",
      ok: false,
      detail: { reason: "exchange_failed", status: exchanged.status },
    });
    return redirect("/ops?jobber=exchange", clear);
  }
  await deps.store.upsertJobberOAuth(exchanged.value);
  await recordOpsEvent(deps.store, { source: "jobber", kind: "oauth", ok: true, detail: { connected: true } });
  return redirect("/ops?jobber=connected", clear);
}

export async function handleJobberReplay(request: Request, deps: JobberOAuthDeps & { cronSecret?: string }): Promise<Response> {
  if (!cronAuthorized(request, deps.cronSecret)) return json(401, { ok: false, reason: "unauthorized" });
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const topic = readField(body, "topic");
  const itemId = readField(body, "itemId");
  if (!topic || !itemId) return json(400, { ok: false, reason: "body" });
  const nowMs = deps.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const outcome = await processJobberEvent(
    deps.store,
    jobberReaderFromEnv(deps.env, deps.fetch, deps.store),
    { data: { webHookEvent: { topic, itemId, occurredAt: nowIso } } },
    nowIso,
    nowMs
  );
  return json(200, publicOutcome(outcome));
}

export function publicOutcome(outcome: JobberProcessResult): {
  ok: boolean;
  revenue: JobberProcessResult["revenue"];
  review: boolean;
  founding: boolean;
  skip: JobberProcessResult["skip"];
} {
  return {
    ok: outcome.skip == null,
    revenue: outcome.revenue,
    review: outcome.review,
    founding: outcome.founding,
    skip: outcome.skip,
  };
}

function stateCookie(value: string, secure: boolean, maxAge: number): string {
  const parts = [
    `${JOBBER_STATE_COOKIE}=${value}`,
    "HttpOnly",
    "Path=/api/ops/jobber/callback",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function redirect(location: string, cookie?: string): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return rest.join("=") || null;
  }
  return null;
}

function sameToken(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

function readField(body: unknown, key: "topic" | "itemId"): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

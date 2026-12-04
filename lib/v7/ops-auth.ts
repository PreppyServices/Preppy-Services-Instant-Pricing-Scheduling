import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const OPS_COOKIE = "preppy_ops_session";
const SESSION_VERSION = 1;
const SESSION_MS = 12 * 60 * 60 * 1000;

export type OwnerSession = {
  v: 1;
  sub: "joe";
  exp: number;
  csrf: string;
};

export type OpsAuthEnv = {
  OPS_OWNER_PASSWORD?: string;
  OPS_OWNER_SESSION_SECRET?: string;
  [key: string]: string | undefined;
};

export function authConfigured(env: OpsAuthEnv): boolean {
  return !!env.OPS_OWNER_PASSWORD?.trim() && !!env.OPS_OWNER_SESSION_SECRET?.trim();
}

export function passwordMatches(input: string, expected: string | undefined): boolean {
  const want = expected ?? "";
  if (!want || !input) return false;
  const left = createHash("sha256").update(input).digest();
  const right = createHash("sha256").update(want).digest();
  return timingSafeEqual(left, right);
}

export function signSession(secret: string, nowMs = Date.now(), csrf = randomBytes(18).toString("base64url")): string {
  const payload: OwnerSession = {
    v: SESSION_VERSION,
    sub: "joe",
    exp: Math.floor((nowMs + SESSION_MS) / 1000),
    csrf,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readSession(token: string | undefined | null, env: OpsAuthEnv, nowMs = Date.now()): OwnerSession | null {
  const secret = env.OPS_OWNER_SESSION_SECRET?.trim() ?? "";
  if (!secret || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  let payload: OwnerSession;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as OwnerSession;
  } catch {
    return null;
  }
  if (payload.v !== SESSION_VERSION || payload.sub !== "joe") return null;
  if (typeof payload.csrf !== "string" || payload.csrf.length < 8) return null;
  if (typeof payload.exp !== "number" || payload.exp * 1000 <= nowMs) return null;
  return payload;
}

export function cookieHeader(token: string, secure: boolean, maxAge = Math.floor(SESSION_MS / 1000)): string {
  const parts = [`${OPS_COOKIE}=${token}`, "HttpOnly", "Path=/", "SameSite=Strict", `Max-Age=${maxAge}`];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookieHeader(secure: boolean): string {
  return cookieHeader("", secure, 0);
}

export function requestSecure(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  return proto === "https";
}

export function originAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function csrfMatches(header: string | null, session: OwnerSession): boolean {
  if (!header) return false;
  const left = createHash("sha256").update(header).digest();
  const right = createHash("sha256").update(session.csrf).digest();
  return timingSafeEqual(left, right);
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return rest.join("=") || null;
  }
  return null;
}

export function sessionFromRequest(request: Request, env: OpsAuthEnv, nowMs = Date.now()): OwnerSession | null {
  if (!authConfigured(env)) return null;
  return readSession(readCookie(request, OPS_COOKIE), env, nowMs);
}

export function forgedApprover(body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  return Object.prototype.hasOwnProperty.call(body, "approved_by");
}

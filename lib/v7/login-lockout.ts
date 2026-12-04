const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;
const GLOBAL_KEY = "global";

type Bucket = {
  attempts: number[];
  lockedUntil: number;
};

const buckets = new Map<string, Bucket>();

export type LockStatus = {
  locked: boolean;
  retryAfter: number;
};

function bucketFor(key: string): Bucket {
  const existing = buckets.get(key);
  if (existing) return existing;
  const created: Bucket = { attempts: [], lockedUntil: 0 };
  buckets.set(key, created);
  return created;
}

function prune(bucket: Bucket, nowMs: number): void {
  bucket.attempts = bucket.attempts.filter((at) => nowMs - at < WINDOW_MS);
  if (bucket.lockedUntil > 0 && bucket.lockedUntil <= nowMs) {
    bucket.lockedUntil = 0;
    bucket.attempts = [];
  }
}

function keysFor(ip: string): string[] {
  return [GLOBAL_KEY, `ip:${ip}`];
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const first = forwarded.split(",")[0]?.trim() ?? "";
  const candidate = first || request.headers.get("x-real-ip")?.trim() || request.headers.get("cf-connecting-ip")?.trim() || "unknown";
  return candidate.slice(0, 120) || "unknown";
}

export function loginLockStatus(ip: string, nowMs: number): LockStatus {
  let retryAfter = 0;
  let locked = false;
  for (const key of keysFor(ip)) {
    const bucket = bucketFor(key);
    prune(bucket, nowMs);
    if (bucket.lockedUntil > nowMs) {
      locked = true;
      retryAfter = Math.max(retryAfter, Math.ceil((bucket.lockedUntil - nowMs) / 1000));
    }
  }
  return { locked, retryAfter };
}

export function recordLoginFailure(ip: string, nowMs: number): LockStatus {
  for (const key of keysFor(ip)) {
    const bucket = bucketFor(key);
    prune(bucket, nowMs);
    bucket.attempts.push(nowMs);
    if (bucket.attempts.length >= MAX_FAILS && bucket.lockedUntil <= nowMs) {
      bucket.lockedUntil = nowMs + LOCK_MS;
    }
  }
  return loginLockStatus(ip, nowMs);
}

export function recordLoginSuccess(ip: string): void {
  buckets.delete(GLOBAL_KEY);
  buckets.delete(`ip:${ip}`);
}

export function resetLoginLockout(): void {
  buckets.clear();
}

export function lockoutMessage(): string {
  return "Too many sign in attempts. Try again in 15 minutes.";
}

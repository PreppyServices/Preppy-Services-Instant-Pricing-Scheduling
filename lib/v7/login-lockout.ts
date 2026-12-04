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

const LOCKOUT_FACT = "ops.login_attempts";

export type LockoutFacts = {
  getFact(key: string): Promise<unknown>;
  upsertUnlockedFact(key: string, category: string, value: unknown, sourceDoc: string): Promise<void>;
};

type PersistedLocks = { attempts: Record<string, number[]>; lockedUntil: Record<string, number> };

function emptyLocks(): PersistedLocks {
  return { attempts: {}, lockedUntil: {} };
}

function readLocks(value: unknown): PersistedLocks {
  if (!value || typeof value !== "object" || Array.isArray(value)) return emptyLocks();
  const record = value as { attempts?: unknown; lockedUntil?: unknown };
  const attempts: Record<string, number[]> = {};
  const lockedUntil: Record<string, number> = {};
  if (record.attempts && typeof record.attempts === "object" && !Array.isArray(record.attempts)) {
    for (const [key, list] of Object.entries(record.attempts as Record<string, unknown>)) {
      if (Array.isArray(list)) attempts[key] = list.filter((item): item is number => typeof item === "number");
    }
  }
  if (record.lockedUntil && typeof record.lockedUntil === "object" && !Array.isArray(record.lockedUntil)) {
    for (const [key, at] of Object.entries(record.lockedUntil as Record<string, unknown>)) {
      if (typeof at === "number") lockedUntil[key] = at;
    }
  }
  return { attempts, lockedUntil };
}

function pruneKey(state: PersistedLocks, key: string, nowMs: number): void {
  const lockedUntil = state.lockedUntil[key] ?? 0;
  if (lockedUntil > 0 && lockedUntil <= nowMs) {
    state.lockedUntil[key] = 0;
    state.attempts[key] = [];
    return;
  }
  state.attempts[key] = (state.attempts[key] ?? []).filter((at) => nowMs - at < WINDOW_MS);
}

function statusFrom(state: PersistedLocks, ip: string, nowMs: number): LockStatus {
  let retryAfter = 0;
  let locked = false;
  for (const key of keysFor(ip)) {
    pruneKey(state, key, nowMs);
    const until = state.lockedUntil[key] ?? 0;
    if (until > nowMs) {
      locked = true;
      retryAfter = Math.max(retryAfter, Math.ceil((until - nowMs) / 1000));
    }
  }
  return { locked, retryAfter };
}

export async function storedLoginLockStatus(store: LockoutFacts, ip: string, nowMs: number): Promise<LockStatus> {
  return statusFrom(readLocks(await store.getFact(LOCKOUT_FACT)), ip, nowMs);
}

export async function storedRecordLoginFailure(store: LockoutFacts, ip: string, nowMs: number): Promise<LockStatus> {
  const state = readLocks(await store.getFact(LOCKOUT_FACT));
  for (const key of keysFor(ip)) {
    pruneKey(state, key, nowMs);
    const attempts = state.attempts[key] ?? [];
    attempts.push(nowMs);
    state.attempts[key] = attempts;
    if (attempts.length >= MAX_FAILS && (state.lockedUntil[key] ?? 0) <= nowMs) {
      state.lockedUntil[key] = nowMs + LOCK_MS;
    }
  }
  await store.upsertUnlockedFact(LOCKOUT_FACT, "ops", state, "v7 login lockout");
  return statusFrom(state, ip, nowMs);
}

export async function storedRecordLoginSuccess(store: LockoutFacts, ip: string): Promise<void> {
  const state = readLocks(await store.getFact(LOCKOUT_FACT));
  delete state.attempts[GLOBAL_KEY];
  delete state.attempts[`ip:${ip}`];
  delete state.lockedUntil[GLOBAL_KEY];
  delete state.lockedUntil[`ip:${ip}`];
  await store.upsertUnlockedFact(LOCKOUT_FACT, "ops", state, "v7 login lockout");
}

export function resetLoginLockout(): void {
  buckets.clear();
}

export function lockoutMessage(): string {
  return "Too many sign in attempts. Try again in 15 minutes.";
}

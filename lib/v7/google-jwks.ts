import type { Jwk } from "./gmail-hook";

export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";

const DEFAULT_TTL_MS = 10 * 60 * 1000;
const MAX_TTL_MS = 60 * 60 * 1000;
const FORCED_REFRESH_MS = 60 * 1000;

type CacheEntry = {
  keys: Jwk[];
  expiresAt: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function parseKeys(body: unknown): Jwk[] | null {
  if (!isRecord(body) || !Array.isArray(body.keys)) return null;
  const keys: Jwk[] = [];
  for (const item of body.keys) {
    if (!isRecord(item)) continue;
    const kty = stringField(item.kty);
    if (!kty) continue;
    const key: Jwk = { kty };
    const kid = stringField(item.kid);
    const n = stringField(item.n);
    const e = stringField(item.e);
    const alg = stringField(item.alg);
    const use = stringField(item.use);
    if (kid) key.kid = kid;
    if (n) key.n = n;
    if (e) key.e = e;
    if (alg) key.alg = alg;
    if (use) key.use = use;
    keys.push(key);
  }
  return keys;
}

function ttlFromCacheControl(header: string | null): number {
  const match = header ? /max-age=(\d+)/i.exec(header) : null;
  if (!match) return DEFAULT_TTL_MS;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds)) return DEFAULT_TTL_MS;
  return Math.min(seconds * 1000, MAX_TTL_MS);
}

export function fetchGoogleJwks(fetchImpl: typeof fetch = fetch): (kid?: string) => Promise<Jwk[]> {
  let cache: CacheEntry | null = null;
  let lastForcedAt = 0;
  let pending: Promise<Jwk[]> | null = null;

  function remember(keys: Jwk[], cacheControl: string | null): Jwk[] {
    cache = { keys, expiresAt: Date.now() + ttlFromCacheControl(cacheControl) };
    return keys;
  }

  function refresh(): Promise<Jwk[]> {
    if (pending) return pending;
    pending = (async () => {
      try {
        const response = await fetchImpl(GOOGLE_JWKS_URL, { method: "GET", cache: "no-store" });
        if (!response.ok) return cache?.keys ?? [];
        let body: unknown;
        try {
          body = await response.json();
        } catch {
          return cache?.keys ?? [];
        }
        const keys = parseKeys(body);
        if (!keys) return cache?.keys ?? [];
        return remember(keys, response.headers.get("cache-control"));
      } catch {
        return cache?.keys ?? [];
      } finally {
        pending = null;
      }
    })();
    return pending;
  }

  return async (kid?: string) => {
    try {
      const now = Date.now();
      if (cache && now < cache.expiresAt) {
        if (!kid || cache.keys.some((key) => key.kid === kid)) return cache.keys;
        if (pending) return pending;
        if (now - lastForcedAt < FORCED_REFRESH_MS) return cache.keys;
        lastForcedAt = now;
        return await refresh();
      }
      if (pending) return pending;
      return await refresh();
    } catch {
      return cache?.keys ?? [];
    }
  };
}

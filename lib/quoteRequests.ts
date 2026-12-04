// Universal fallback quote leads.
// Saves the lead before any photo upload. Grok wakes stay off unless
// QUOTE_REQUEST_WAKE_ENABLED=true, then stop at 20 per America/New_York day.
// An unset Supabase env validates and dedupes in memory so preview and CI work.

import { createHash, randomUUID } from "node:crypto";

import { sanitizeUtmValue, ATTRIBUTION_KEYS, type UtmParams } from "./batchUtm";
import { readQuoteLeadFields } from "./leadAttribution";
import { attachQuoteFromEnv, readLeadAttribution } from "./v7/quote-pipeline";
import {
  FALLBACK_MAX_PHOTO_BYTES,
  fallbackContactKind,
  fallbackCopy,
  isFallbackCadence,
  isFallbackPhotoMime,
  isFallbackService,
  normalizeFallbackContact,
  type FallbackCadence,
  type FallbackPhotoMime,
  type FallbackService,
} from "./fallbackQuoteCopy";
import { relayToGaby, scheduleRelay, type GabyRelayEnv } from "./gabyRelay";
import { isAllowedBookingOrigin } from "./jobberBooking";
import { parsePublicLang, type PublicLang } from "./publicLang";
import { etDateString, etWallTimeToUtc } from "./slotRules";

export const DAILY_WAKE_CAP = 20;
export const PENDING_SYNC_THRESHOLD_MINUTES = 15;
export const QUOTE_REQUEST_TABLE_DEFAULT = "quote_request_exceptions";
export const QUOTE_PHOTOS_BUCKET_DEFAULT = "quote-request-photos";
export const QUOTE_ALERT_TO_DEFAULT = "info@preppyservices.com";
export const RATE_LIMIT_MAX = 5;
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

const MAX_BODY_BYTES = 16_384;
const MAX_PROPERTY = 200;
const MAX_UNIT = 40;
const MAX_FILENAME = 80;
const REQUEST_ID = /^qr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type QuoteSyncStatus = "pending_sync" | "synced" | "sync_failed";
export type NotificationStatus = "sent" | "failed" | "unconfigured" | "skipped_dedupe";
export type PhotoStatus = "none" | "photos_pending" | "uploaded";

export type QuoteRequestEnv = GabyRelayEnv & {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_QUOTE_REQUESTS_TABLE?: string;
  SUPABASE_QUOTE_PHOTOS_BUCKET?: string;
  QUOTE_REQUEST_WAKE_ENABLED?: string;
  QUOTE_REQUEST_ALERT_FROM?: string;
  QUOTE_REQUEST_ALERT_TO?: string;
  RESEND_API_KEY?: string;
  VERCEL_ENV?: string;
  VERCEL_URL?: string;
  VERCEL_BRANCH_URL?: string;
  JOBBER_ACCESS_TOKEN?: string;
  JOBBER_CLIENT_ID?: string;
  JOBBER_CLIENT_SECRET?: string;
  JOBBER_REFRESH_TOKEN?: string;
  JOBBER_API_VERSION?: string;
};

export type MemoryLead = {
  id: string;
  createdAt: string;
  dedupeKey: string;
  contactNormalized: string;
  day: string;
  notificationStatus: NotificationStatus;
  notificationError: string | null;
  similarLeadFlag: boolean;
  relatedRequestId: string | null;
  photoStatus: PhotoStatus;
};

export type QuoteRequestMemory = {
  leads: Map<string, MemoryLead>;
  wakes: Map<string, number>;
  hits: Map<string, number[]>;
  chain: Promise<void>;
};

export type QuoteRequestDeps = {
  env: QuoteRequestEnv;
  fetch: typeof fetch;
  nowMs?: number;
  log?: (line: string) => void;
  waitUntil?: (promise: Promise<unknown>) => void;
  memory?: QuoteRequestMemory;
};

export type PendingSyncRow = {
  id?: string;
  sync_status?: string | null;
  created_at?: string | null;
};

type NormalizedLead = {
  serviceType: FallbackService;
  property: string;
  unit: string;
  cadence: FallbackCadence;
  contact: string;
  contactKind: "phone" | "email";
  hasPhotos: boolean;
  lang: PublicLang | null;
  sourcePath: string | null;
  utm: UtmParams;
  leadId: string | null;
  referrerHost: string | null;
};

type StorageConfig = { origin: string; key: string };

const defaultMemory: QuoteRequestMemory = {
  leads: new Map(),
  wakes: new Map(),
  hits: new Map(),
  chain: Promise.resolve(),
};

export function createQuoteRequestMemory(): QuoteRequestMemory {
  return { leads: new Map(), wakes: new Map(), hits: new Map(), chain: Promise.resolve() };
}

export function readQuoteRequestEnv(source: Record<string, string | undefined>): QuoteRequestEnv {
  return {
    SUPABASE_URL: source.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: source.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_QUOTE_REQUESTS_TABLE: source.SUPABASE_QUOTE_REQUESTS_TABLE,
    SUPABASE_QUOTE_PHOTOS_BUCKET: source.SUPABASE_QUOTE_PHOTOS_BUCKET,
    QUOTE_REQUEST_WAKE_ENABLED: source.QUOTE_REQUEST_WAKE_ENABLED,
    QUOTE_REQUEST_ALERT_FROM: source.QUOTE_REQUEST_ALERT_FROM,
    QUOTE_REQUEST_ALERT_TO: source.QUOTE_REQUEST_ALERT_TO,
    RESEND_API_KEY: source.RESEND_API_KEY,
    GABY_ROUTINE_WEBHOOK_SECRET: source.GABY_ROUTINE_WEBHOOK_SECRET,
    GABY_ROUTINE_WEBHOOK_URL: source.GABY_ROUTINE_WEBHOOK_URL,
    VERCEL_ENV: source.VERCEL_ENV,
    VERCEL_URL: source.VERCEL_URL,
    VERCEL_BRANCH_URL: source.VERCEL_BRANCH_URL,
    JOBBER_ACCESS_TOKEN: source.JOBBER_ACCESS_TOKEN,
    JOBBER_CLIENT_ID: source.JOBBER_CLIENT_ID,
    JOBBER_CLIENT_SECRET: source.JOBBER_CLIENT_SECRET,
    JOBBER_REFRESH_TOKEN: source.JOBBER_REFRESH_TOKEN,
    JOBBER_API_VERSION: source.JOBBER_API_VERSION,
  };
}

export function quoteStorageReady(env: QuoteRequestEnv): boolean {
  return supabaseConfig(env) !== null;
}

export function quoteFormAvailable(env: QuoteRequestEnv): boolean {
  if (quoteStorageReady(env)) return true;
  return env.VERCEL_ENV !== "production";
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]" || hostname === "::1";
}

export function isAllowedQuoteRequestOrigin(
  origin: string | null,
  requestUrl: string,
  env: Pick<QuoteRequestEnv, "VERCEL_URL" | "VERCEL_BRANCH_URL">
): boolean {
  if (isAllowedBookingOrigin(origin, env)) return true;
  if (!origin) return false;
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  if (originUrl.origin !== origin) return false;
  if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;
  if (!isLoopbackHost(originUrl.hostname)) return false;
  // Next can pass a relative URL, or localhost while the browser says 127.0.0.1.
  let page: URL | null = null;
  try {
    page = new URL(requestUrl);
  } catch {
    page = null;
  }
  if (!page) return true;
  return isLoopbackHost(page.hostname);
}

export function buildDedupeKey(input: {
  property: string;
  unit: string;
  contact: string;
  contactKind: "phone" | "email";
  day: string;
}): string {
  const canonical = [
    normalizeFallbackContact(input.contact, input.contactKind),
    normalizeText(input.property),
    normalizeText(input.unit),
    input.day,
  ].join("\n");
  return createHash("sha256").update(canonical).digest("hex");
}

export function findStuckPendingSyncs<T extends PendingSyncRow>(
  rows: readonly T[],
  nowMs: number,
  thresholdMinutes = PENDING_SYNC_THRESHOLD_MINUTES
): T[] {
  const thresholdMs = thresholdMinutes * 60 * 1000;
  if (!Number.isFinite(nowMs) || !Number.isFinite(thresholdMs) || thresholdMs < 0) return [];
  const stuck: T[] = [];
  for (const row of rows) {
    if (row.sync_status !== "pending_sync" || typeof row.created_at !== "string") continue;
    const created = Date.parse(row.created_at);
    if (!Number.isFinite(created)) continue;
    if (nowMs - created > thresholdMs) stuck.push(row);
  }
  return stuck;
}

export type PhotoUploadInput = {
  requestId: string;
  filename: string;
  mime: FallbackPhotoMime;
  size: number;
};

export function parsePhotoUpload(
  data: unknown
): { ok: true; value: PhotoUploadInput } | { ok: false; reason: "body" | "request" | "filename" | "mime" | "size" } {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, reason: "body" };
  const raw = data as Record<string, unknown>;
  const requestId = typeof raw.requestId === "string" ? raw.requestId.trim().toLowerCase() : "";
  if (!REQUEST_ID.test(requestId)) return { ok: false, reason: "request" };
  const mimeRaw = typeof raw.mime === "string" ? raw.mime.trim().toLowerCase() : "";
  if (!isFallbackPhotoMime(mimeRaw)) return { ok: false, reason: "mime" };
  const filename = typeof raw.filename === "string" ? raw.filename : "";
  if (!filenameAllowed(filename, mimeRaw)) return { ok: false, reason: "filename" };
  const size = raw.size;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1 || size > FALLBACK_MAX_PHOTO_BYTES) {
    return { ok: false, reason: "size" };
  }
  return { ok: true, value: { requestId, filename, mime: mimeRaw, size } };
}

export async function handleQuoteAvailability(request: Request, deps: QuoteRequestDeps): Promise<Response> {
  if (request.method !== "GET") return json(405, { ok: false, reason: "method" });
  if (!isAllowedQuoteRequestOrigin(request.headers.get("origin"), request.url, deps.env)) {
    return json(403, { ok: false, reason: "origin" });
  }
  return json(200, { available: quoteFormAvailable(deps.env) });
}

export async function handleQuoteRequest(request: Request, deps: QuoteRequestDeps): Promise<Response> {
  if (request.method !== "POST") return json(405, { ok: false, reason: "method" });
  if (!isAllowedQuoteRequestOrigin(request.headers.get("origin"), request.url, deps.env)) {
    return json(403, { ok: false, reason: "origin" });
  }
  if (deps.env.VERCEL_ENV === "production" && !quoteStorageReady(deps.env)) {
    return json(503, { ok: false, reason: "storage_unconfigured" });
  }
  const parsed = await readJson(request);
  if (parsed.ok === false) return json(parsed.status, { ok: false, reason: parsed.reason });
  const nowMs = deps.nowMs ?? Date.now();
  const day = etDateString(nowMs);
  if (!day) return json(500, { ok: false, reason: "clock" });
  const memory = deps.memory ?? defaultMemory;
  const ip = rateLimitKey(request, deps.env);
  return enqueue(memory, () => {
    if (ip && rateLimited(memory, ip, nowMs)) {
      return Promise.resolve(json(429, { ok: false, reason: "rate_limit", message: fallbackCopy("en", nowMs).errRate }));
    }
    if (honeypotTripped(parsed.value)) return Promise.resolve(json(400, { ok: false, reason: "rejected" }));
    const lead = normalizeLead(parsed.value);
    if (lead.ok === false) return Promise.resolve(json(400, { ok: false, reason: lead.reason }));
    return persistLead({
      lead: lead.value,
      day,
      nowMs,
      memory,
      deps,
      log: deps.log ?? (() => {}),
    });
  });
}

export async function handleQuotePhotoStatus(request: Request, deps: QuoteRequestDeps): Promise<Response> {
  if (request.method !== "POST") return json(405, { ok: false, reason: "method" });
  if (!isAllowedQuoteRequestOrigin(request.headers.get("origin"), request.url, deps.env)) {
    return json(403, { ok: false, reason: "origin" });
  }
  const parsed = await readJson(request);
  if (parsed.ok === false) return json(parsed.status, { ok: false, reason: parsed.reason });
  const raw = parsed.value;
  const requestId =
    raw && typeof raw === "object" && !Array.isArray(raw) && typeof (raw as { requestId?: unknown }).requestId === "string"
      ? (raw as { requestId: string }).requestId.trim().toLowerCase()
      : "";
  if (!REQUEST_ID.test(requestId)) return json(400, { ok: false, reason: "request" });
  const memory = deps.memory ?? defaultMemory;
  await markPhotoStatus(deps, memory, requestId, "photos_pending");
  return json(200, { ok: true, photoStatus: "photos_pending" });
}

export async function handleQuoteUploadUrl(request: Request, deps: QuoteRequestDeps): Promise<Response> {
  if (request.method !== "POST") return json(405, { ok: false, reason: "method" });
  if (!isAllowedQuoteRequestOrigin(request.headers.get("origin"), request.url, deps.env)) {
    return json(403, { ok: false, reason: "origin" });
  }
  const parsed = await readJson(request);
  if (parsed.ok === false) return json(parsed.status, { ok: false, reason: parsed.reason });
  const photo = parsePhotoUpload(parsed.value);
  if (photo.ok === false) return json(400, { ok: false, reason: photo.reason, photoUploadAvailable: false });
  const storage = supabaseConfig(deps.env);
  if (!storage) {
    await markPhotoStatus(deps, deps.memory ?? defaultMemory, photo.value.requestId, "photos_pending");
    return json(503, { ok: false, reason: "unconfigured", photoUploadAvailable: false, photoStatus: "photos_pending" });
  }
  const bucket = bucketName(deps.env);
  const table = tableName(deps.env);
  const objectPath = `${photo.value.requestId}/${photo.value.filename}`;
  try {
    const existing = await supabaseFetch(deps.fetch, storage, `/rest/v1/${table}?id=eq.${encodeURIComponent(photo.value.requestId)}&select=id,photo_paths`);
    if (!existing.ok) return json(503, { ok: false, reason: "store", photoUploadAvailable: false });
    const rows = (await existing.json()) as Array<{ id?: string; photo_paths?: unknown }>;
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row?.id) return json(404, { ok: false, reason: "request", photoUploadAvailable: false });
    const paths = Array.isArray(row.photo_paths) ? row.photo_paths.filter((item) => typeof item === "string") : [];
    if (paths.length >= 5 && !paths.includes(objectPath)) {
      return json(400, { ok: false, reason: "limit", photoUploadAvailable: true });
    }
    const encoded = objectPath.split("/").map((part) => encodeURIComponent(part)).join("/");
    const signed = await supabaseFetch(
      deps.fetch,
      storage,
      `/storage/v1/object/upload/sign/${bucket}/${encoded}`,
      { method: "POST", body: JSON.stringify({}) }
    );
    if (!signed.ok) {
      await markPhotoStatus(deps, deps.memory ?? defaultMemory, photo.value.requestId, "photos_pending");
      return json(503, { ok: false, reason: "store", photoUploadAvailable: false, photoStatus: "photos_pending" });
    }
    const payload = (await signed.json()) as { url?: unknown; token?: unknown };
    const uploadUrl = absoluteUploadUrl(storage.origin, typeof payload.url === "string" ? payload.url : "");
    const token = typeof payload.token === "string" ? payload.token : "";
    if (!uploadUrl || uploadUrl.includes("..")) {
      await markPhotoStatus(deps, deps.memory ?? defaultMemory, photo.value.requestId, "photos_pending");
      return json(503, { ok: false, reason: "store", photoUploadAvailable: false, photoStatus: "photos_pending" });
    }
    if (!paths.includes(objectPath)) {
      await supabaseFetch(
        deps.fetch,
        storage,
        `/rest/v1/${table}?id=eq.${encodeURIComponent(photo.value.requestId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ photo_paths: [...paths, objectPath], photo_status: "uploaded" }),
        }
      );
    }
    return json(200, {
      ok: true,
      uploadUrl,
      token,
      path: objectPath,
      photoUploadAvailable: true,
    });
  } catch {
    await markPhotoStatus(deps, deps.memory ?? defaultMemory, photo.value.requestId, "photos_pending");
    return json(503, { ok: false, reason: "store", photoUploadAvailable: false, photoStatus: "photos_pending" });
  }
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function honeypotTripped(data: unknown): boolean {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const website = (data as { website?: unknown }).website;
  return typeof website === "string" && website.trim().length > 0;
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim() ?? "";
    if (first) return first.slice(0, 80);
  }
  const real = request.headers.get("x-real-ip")?.trim() ?? "";
  return real ? real.slice(0, 80) : "";
}

function rateLimitKey(request: Request, env: QuoteRequestEnv): string | null {
  const ip = clientIp(request);
  if (ip) return ip;
  if (env.VERCEL_ENV === "production") return "unknown";
  return null;
}

function rateLimited(memory: QuoteRequestMemory, ip: string, nowMs: number): boolean {
  const windowStart = nowMs - RATE_LIMIT_WINDOW_MS;
  const recent = (memory.hits.get(ip) ?? []).filter((stamp) => stamp > windowStart);
  if (recent.length >= RATE_LIMIT_MAX) {
    memory.hits.set(ip, recent);
    return true;
  }
  recent.push(nowMs);
  memory.hits.set(ip, recent);
  return false;
}

function findSimilar(memory: QuoteRequestMemory, contactNormalized: string, day: string, dedupeKey: string): MemoryLead | null {
  for (const lead of memory.leads.values()) {
    if (lead.day === day && lead.contactNormalized === contactNormalized && lead.dedupeKey !== dedupeKey) return lead;
  }
  return null;
}

async function findSimilarRemote(
  fetchImpl: typeof fetch,
  storage: StorageConfig,
  env: QuoteRequestEnv,
  contactNormalized: string,
  dedupeKey: string,
  nowMs: number
): Promise<{ id: string } | null> {
  const window = etDayWindow(nowMs);
  if (!window) return null;
  const query = [
    "select=id,dedupe_key",
    `created_at=gte.${encodeURIComponent(window.startIso)}`,
    `created_at=lt.${encodeURIComponent(window.endIso)}`,
    `contact_normalized=eq.${encodeURIComponent(contactNormalized)}`,
  ].join("&");
  try {
    const response = await supabaseFetch(fetchImpl, storage, `/rest/v1/${tableName(env)}?${query}`);
    if (!response.ok) return null;
    const rows = (await response.json()) as Array<{ id?: unknown; dedupe_key?: unknown }>;
    if (!Array.isArray(rows)) return null;
    for (const row of rows) {
      if (typeof row.id === "string" && row.dedupe_key !== dedupeKey) return { id: row.id };
    }
    return null;
  } catch {
    return null;
  }
}

async function sendLeadAlert(
  fetchImpl: typeof fetch,
  env: QuoteRequestEnv,
  id: string,
  lead: NormalizedLead,
  similar: boolean
): Promise<{ status: NotificationStatus; error: string | null }> {
  const key = env.RESEND_API_KEY?.trim() ?? "";
  const from = env.QUOTE_REQUEST_ALERT_FROM?.trim() ?? "";
  const to = env.QUOTE_REQUEST_ALERT_TO?.trim() || QUOTE_ALERT_TO_DEFAULT;
  if (!key || !from) return { status: "unconfigured", error: null };
  try {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "New fallback quote request",
        text: [
          `id: ${id}`,
          `service: ${lead.serviceType}`,
          `property: ${lead.property}`,
          `unit: ${lead.unit || ""}`,
          `cadence: ${lead.cadence}`,
          `contact: ${lead.contact}`,
          `similar: ${similar ? "yes" : "no"}`,
        ].join("\n"),
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return { status: "failed", error: `resend_${response.status}`.slice(0, 80) };
    return { status: "sent", error: null };
  } catch {
    return { status: "failed", error: "resend_unreachable" };
  }
}

async function patchLead(
  fetchImpl: typeof fetch,
  storage: StorageConfig,
  env: QuoteRequestEnv,
  id: string,
  fields: Record<string, unknown>
): Promise<boolean> {
  try {
    const response = await supabaseFetch(fetchImpl, storage, `/rest/v1/${tableName(env)}?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(fields),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function markPhotoStatus(
  deps: QuoteRequestDeps,
  memory: QuoteRequestMemory,
  requestId: string,
  photoStatus: PhotoStatus
): Promise<void> {
  for (const [key, lead] of memory.leads) {
    if (lead.id === requestId) memory.leads.set(key, { ...lead, photoStatus });
  }
  const storage = supabaseConfig(deps.env);
  if (!storage) return;
  await patchLead(deps.fetch, storage, deps.env, requestId, { photo_status: photoStatus });
}

function filenameAllowed(filename: string, mime: FallbackPhotoMime): boolean {
  if (filename.length < 1 || filename.length > MAX_FILENAME) return false;
  if (filename !== filename.trim()) return false;
  if (
    filename.includes("..") ||
    filename.includes("/") ||
    filename.includes("\\") ||
    filename.includes("\0")
  ) {
    return false;
  }
  if (filename.startsWith(".") || !/^[A-Za-z0-9._-]+$/.test(filename)) return false;
  return extensionOk(filename, mime);
}

function extensionOk(filename: string, mime: FallbackPhotoMime): boolean {
  const lower = filename.toLowerCase();
  switch (mime) {
    case "image/jpeg":
      return lower.endsWith(".jpg") || lower.endsWith(".jpeg");
    case "image/png":
      return lower.endsWith(".png");
    case "image/webp":
      return lower.endsWith(".webp");
    case "image/heic":
    case "image/heif":
      return lower.endsWith(".heic") || lower.endsWith(".heif");
    default: {
      const neverMime: never = mime;
      return neverMime;
    }
  }
}

function normalizeLead(data: unknown): { ok: true; value: NormalizedLead } | { ok: false; reason: string } {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, reason: "body" };
  const raw = data as Record<string, unknown>;
  const serviceType = typeof raw.service_type === "string" ? raw.service_type.trim() : "";
  if (!isFallbackService(serviceType)) return { ok: false, reason: "service_type" };
  const property = typeof raw.property_name_or_address === "string" ? raw.property_name_or_address.trim() : "";
  if (!property || property.length > MAX_PROPERTY) return { ok: false, reason: "property" };
  const unit = typeof raw.unit_number === "string" ? raw.unit_number.trim() : "";
  if (unit.length > MAX_UNIT) return { ok: false, reason: "unit" };
  const cadence = typeof raw.cadence === "string" ? raw.cadence.trim() : "";
  if (!isFallbackCadence(cadence)) return { ok: false, reason: "cadence" };
  const contact = typeof raw.contact_value === "string" ? raw.contact_value.trim() : "";
  const contactKind = fallbackContactKind(contact);
  if (!contactKind) return { ok: false, reason: "contact" };
  return {
    ok: true,
    value: {
      serviceType,
      property,
      unit,
      cadence,
      contact,
      contactKind,
      hasPhotos: raw.has_photos === true,
      lang: parsePublicLang(typeof raw.lang === "string" ? raw.lang : null),
      sourcePath: sourcePath(raw.source_path),
      utm: readLeadAttribution(raw, readUtm(raw.utm)),
      ...readQuoteLeadFields(raw),
    },
  };
}

function sourcePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.length > 200) return null;
  if (trimmed.includes("..") || trimmed.includes("://") || trimmed.includes("\\")) return null;
  return trimmed;
}

function readUtm(value: unknown): UtmParams {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const out: UtmParams = {};
  for (const key of ATTRIBUTION_KEYS) {
    const cleaned = sanitizeUtmValue(typeof raw[key] === "string" ? raw[key] : null);
    if (cleaned) out[key] = cleaned;
  }
  return out;
}

function quoteUtmJson(lead: NormalizedLead): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ATTRIBUTION_KEYS) {
    const value = lead.utm[key];
    if (value) out[key] = value;
  }
  if (lead.leadId) out.lead_id = lead.leadId;
  if (lead.referrerHost) out.referrer_host = lead.referrerHost;
  return out;
}

async function persistLead(input: {
  lead: NormalizedLead;
  day: string;
  nowMs: number;
  memory: QuoteRequestMemory;
  deps: QuoteRequestDeps;
  log: (line: string) => void;
}): Promise<Response> {
  const { lead, day, nowMs, memory, deps, log } = input;
  const storage = supabaseConfig(deps.env);
  const storageMode = storage ? "supabase" : "unconfigured";
  const contactNormalized = normalizeFallbackContact(lead.contact, lead.contactKind);
  const dedupeKey = buildDedupeKey({
    property: lead.property,
    unit: lead.unit,
    contact: lead.contact,
    contactKind: lead.contactKind,
    day,
  });
  const cached = memory.leads.get(dedupeKey);
  if (cached) return saved(storageMode, cached, true, "skipped_dedupe");
  if (storage) {
    const remote = await findByDedupe(deps.fetch, storage, deps.env, dedupeKey);
    if (remote === "error") return json(503, { ok: false, reason: "store" });
    if (remote) {
      const row = remembered(remote.id, remote.createdAt, dedupeKey, contactNormalized, day, "skipped_dedupe", null, false, null, "none");
      memory.leads.set(dedupeKey, row);
      return saved(storageMode, row, true, "skipped_dedupe");
    }
  }
  const similar = findSimilar(memory, contactNormalized, day, dedupeKey);
  const remoteSimilar = storage ? await findSimilarRemote(deps.fetch, storage, deps.env, contactNormalized, dedupeKey, nowMs) : null;
  const relatedRequestId = similar?.id ?? remoteSimilar?.id ?? null;
  const id = `qr_${randomUUID()}`;
  const createdAt = new Date(nowMs).toISOString();
  const photoStatus: PhotoStatus = lead.hasPhotos && !storage ? "photos_pending" : "none";
  const row = remembered(
    id,
    createdAt,
    dedupeKey,
    contactNormalized,
    day,
    "unconfigured",
    null,
    relatedRequestId !== null,
    relatedRequestId,
    photoStatus
  );
  if (storage) {
    const inserted = await insertLead(deps.fetch, storage, deps.env, { id, createdAt, dedupeKey, lead, row });
    if (inserted === "conflict") {
      const remote = await findByDedupe(deps.fetch, storage, deps.env, dedupeKey);
      if (remote && remote !== "error") {
        const existing = remembered(remote.id, remote.createdAt, dedupeKey, contactNormalized, day, "skipped_dedupe", null, false, null, "none");
        memory.leads.set(dedupeKey, existing);
        return saved(storageMode, existing, true, "skipped_dedupe");
      }
      return json(503, { ok: false, reason: "store" });
    }
    if (inserted !== "ok") {
      logEvent(log, "quote_request_store_failed", { status: inserted });
      return json(503, { ok: false, reason: "store" });
    }
  }
  const notice = await sendLeadAlert(deps.fetch, deps.env, id, lead, row.similarLeadFlag);
  row.notificationStatus = notice.status;
  row.notificationError = notice.error;
  memory.leads.set(dedupeKey, row);
  if (storage && (notice.status === "sent" || notice.status === "failed")) {
    await patchLead(deps.fetch, storage, deps.env, id, {
      notification_status: notice.status,
      notification_error: notice.error,
    });
  }
  if (await claimWake({ deps, memory, storage, id, lead, createdAt, day, nowMs, log })) {
    const task = relayToGaby(deps.fetch, deps.env, wakePayload(id, lead, createdAt));
    const pending = scheduleRelay(deps.waitUntil, task);
    if (pending) await pending;
  }
  if (storage) {
    try {
      await attachQuoteFromEnv({
        env: deps.env,
        fetch: deps.fetch,
        requestId: row.id,
        nowMs,
        lead: {
          property: lead.property,
          unit: lead.unit,
          contact: lead.contact,
          contactKind: lead.contactKind,
          serviceType: lead.serviceType,
          cadence: lead.cadence,
          utm: lead.utm,
          lang: lead.lang,
          leadId: lead.leadId,
          referrerHost: lead.referrerHost,
        },
      });
    } catch {
      logEvent(log, "quote_backbone_skipped", { id: row.id });
    }
  }
  return saved(storageMode, row, false, notice.status);
}

function remembered(
  id: string,
  createdAt: string,
  dedupeKey: string,
  contactNormalized: string,
  day: string,
  notificationStatus: NotificationStatus,
  notificationError: string | null,
  similarLeadFlag: boolean,
  relatedRequestId: string | null,
  photoStatus: PhotoStatus
): MemoryLead {
  return {
    id,
    createdAt,
    dedupeKey,
    contactNormalized,
    day,
    notificationStatus,
    notificationError,
    similarLeadFlag,
    relatedRequestId,
    photoStatus,
  };
}

function saved(
  storageMode: "supabase" | "unconfigured",
  row: MemoryLead,
  deduped: boolean,
  notificationStatus: NotificationStatus
): Response {
  return json(storageMode === "unconfigured" ? 202 : 200, {
    ok: true,
    id: row.id,
    deduped,
    syncStatus: "pending_sync",
    storageMode,
    photoUploadAvailable: storageMode === "supabase",
    similarLeadFlag: deduped ? false : row.similarLeadFlag,
    relatedRequestId: deduped ? null : row.relatedRequestId,
    notificationStatus,
    photoStatus: row.photoStatus,
  });
}

function wakePayload(id: string, lead: NormalizedLead, createdAt: string): Record<string, unknown> {
  return {
    source: "quote_request_exception",
    id,
    service_type: lead.serviceType,
    cadence: lead.cadence,
    property_name_or_address: lead.property,
    unit_number: lead.unit,
    contact_kind: lead.contactKind,
    contact_value: lead.contact,
    lang: lead.lang,
    sync_status: "pending_sync",
    created_at: createdAt,
  };
}

async function claimWake(input: {
  deps: QuoteRequestDeps;
  memory: QuoteRequestMemory;
  storage: StorageConfig | null;
  id: string;
  lead: NormalizedLead;
  createdAt: string;
  day: string;
  nowMs: number;
  log: (line: string) => void;
}): Promise<boolean> {
  const secret = input.deps.env.GABY_ROUTINE_WEBHOOK_SECRET?.trim() ?? "";
  if (input.deps.env.QUOTE_REQUEST_WAKE_ENABLED !== "true" || !secret) return false;
  const window = etDayWindow(input.nowMs);
  if (!window) {
    logEvent(input.log, "quote_request_wake_clock_failed", { day: input.day });
    return false;
  }
  let remote = 0;
  if (input.storage) {
    const count = await countWakes(input.deps.fetch, input.storage, input.deps.env, window);
    if (count == null) {
      logEvent(input.log, "quote_request_wake_count_failed", { day: window.day });
      return false;
    }
    remote = count;
  }
  const current = Math.max(input.memory.wakes.get(window.day) ?? 0, remote);
  if (current >= DAILY_WAKE_CAP) {
    logEvent(input.log, "quote_request_wake_cap_reached", { day: window.day, cap: DAILY_WAKE_CAP });
    return false;
  }
  input.memory.wakes.set(window.day, current + 1);
  if (input.storage) {
    const marked = await markNotified(input.deps.fetch, input.storage, input.deps.env, input.id, input.createdAt);
    if (!marked) {
      logEvent(input.log, "quote_request_wake_mark_failed", { day: window.day });
      return false;
    }
  }
  return true;
}

function etDayWindow(nowMs: number): { day: string; startIso: string; endIso: string } | null {
  const day = etDateString(nowMs);
  if (!day) return null;
  const start = etWallTimeToUtc(day, 0, 0);
  const noon = etWallTimeToUtc(day, 12, 0);
  if (start == null || noon == null) return null;
  const nextDay = etDateString(noon + 26 * 60 * 60 * 1000);
  if (!nextDay) return null;
  const end = etWallTimeToUtc(nextDay, 0, 0);
  if (end == null) return null;
  return { day, startIso: new Date(start).toISOString(), endIso: new Date(end).toISOString() };
}

async function findByDedupe(
  fetchImpl: typeof fetch,
  storage: StorageConfig,
  env: QuoteRequestEnv,
  dedupeKey: string
): Promise<{ id: string; createdAt: string } | null | "error"> {
  try {
    const response = await supabaseFetch(
      fetchImpl,
      storage,
      `/rest/v1/${tableName(env)}?select=id,created_at&dedupe_key=eq.${encodeURIComponent(dedupeKey)}`
    );
    if (!response.ok) return "error";
    const rows = (await response.json()) as Array<{ id?: unknown; created_at?: unknown }>;
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row || typeof row.id !== "string") return null;
    const createdAt = typeof row.created_at === "string" ? row.created_at : new Date(0).toISOString();
    return { id: row.id, createdAt };
  } catch {
    return "error";
  }
}

async function insertLead(
  fetchImpl: typeof fetch,
  storage: StorageConfig,
  env: QuoteRequestEnv,
  input: { id: string; createdAt: string; dedupeKey: string; lead: NormalizedLead; row: MemoryLead }
): Promise<"ok" | "conflict" | number> {
  try {
    const response = await supabaseFetch(fetchImpl, storage, `/rest/v1/${tableName(env)}`, {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        id: input.id,
        created_at: input.createdAt,
        updated_at: input.createdAt,
        dedupe_key: input.dedupeKey,
        service_type: input.lead.serviceType,
        property_name_or_address: input.lead.property,
        unit_number: input.lead.unit || null,
        cadence: input.lead.cadence,
        contact_value: input.lead.contact,
        contact_kind: input.lead.contactKind,
        contact_normalized: input.row.contactNormalized,
        photo_paths: [],
        photo_status: input.row.photoStatus,
        sync_status: "pending_sync",
        gaby_notified_at: null,
        notification_status: "unconfigured",
        notification_error: null,
        similar_lead_flag: input.row.similarLeadFlag,
        related_request_id: input.row.relatedRequestId,
        source_path: input.lead.sourcePath,
        utm_json: quoteUtmJson(input.lead),
        lead_id: input.lead.leadId,
        referrer_host: input.lead.referrerHost,
        lang: input.lead.lang,
      }),
    });
    if (response.status === 409) return "conflict";
    if (!response.ok) return response.status;
    return "ok";
  } catch {
    return 0;
  }
}

async function countWakes(
  fetchImpl: typeof fetch,
  storage: StorageConfig,
  env: QuoteRequestEnv,
  window: { startIso: string; endIso: string }
): Promise<number | null> {
  const query = [
    "select=id",
    `gaby_notified_at=gte.${encodeURIComponent(window.startIso)}`,
    `gaby_notified_at=lt.${encodeURIComponent(window.endIso)}`,
  ].join("&");
  try {
    const response = await supabaseFetch(fetchImpl, storage, `/rest/v1/${tableName(env)}?${query}`, {
      headers: { Prefer: "count=exact", Range: "0-0" },
    });
    if (!response.ok) return null;
    return parseCount(response.headers.get("content-range"));
  } catch {
    return null;
  }
}

async function markNotified(
  fetchImpl: typeof fetch,
  storage: StorageConfig,
  env: QuoteRequestEnv,
  id: string,
  createdAt: string
): Promise<boolean> {
  try {
    const response = await supabaseFetch(
      fetchImpl,
      storage,
      `/rest/v1/${tableName(env)}?id=eq.${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ gaby_notified_at: createdAt }),
      }
    );
    return response.ok;
  } catch {
    return false;
  }
}

function parseCount(header: string | null): number | null {
  if (!header) return null;
  const match = /\/(\d+)$/.exec(header.trim());
  if (!match) return null;
  return Number(match[1]);
}

async function supabaseFetch(
  fetchImpl: typeof fetch,
  storage: StorageConfig,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("apikey", storage.key);
  headers.set("Authorization", `Bearer ${storage.key}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetchImpl(`${storage.origin}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    signal: init.signal ?? AbortSignal.timeout(8000),
  });
}

function absoluteUploadUrl(origin: string, rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    if (rawUrl.startsWith("https://")) {
      const url = new URL(rawUrl);
      return url.origin === origin ? url.toString() : null;
    }
    if (!rawUrl.startsWith("/object/upload/sign/")) return null;
    return `${origin}/storage/v1${rawUrl}`;
  } catch {
    return null;
  }
}

function supabaseConfig(env: QuoteRequestEnv): StorageConfig | null {
  const origin = httpsOrigin(env.SUPABASE_URL);
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (!origin || key.length < 20 || /\s/.test(key)) return null;
  return { origin, key };
}

function httpsOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (url.search || url.hash) return null;
    if (url.pathname !== "/" && url.pathname !== "") return null;
    return url.origin;
  } catch {
    return null;
  }
}

function tableName(env: QuoteRequestEnv): string {
  const raw = env.SUPABASE_QUOTE_REQUESTS_TABLE?.trim() || QUOTE_REQUEST_TABLE_DEFAULT;
  return /^[a-z_][a-z0-9_]*$/.test(raw) ? raw : QUOTE_REQUEST_TABLE_DEFAULT;
}

function bucketName(env: QuoteRequestEnv): string {
  const raw = env.SUPABASE_QUOTE_PHOTOS_BUCKET?.trim() || QUOTE_PHOTOS_BUCKET_DEFAULT;
  return /^[a-z0-9][a-z0-9_-]{0,62}$/.test(raw) ? raw : QUOTE_PHOTOS_BUCKET_DEFAULT;
}

function enqueue<T>(memory: QuoteRequestMemory, task: () => Promise<T>): Promise<T> {
  const run = memory.chain.then(task, task);
  memory.chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function readJson(
  request: Request
): Promise<{ ok: true; value: unknown } | { ok: false; status: number; reason: string }> {
  const declared = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return { ok: false, status: 413, reason: "body" };
  }
  let text = "";
  try {
    text = await request.text();
  } catch {
    return { ok: false, status: 400, reason: "body" };
  }
  if (text.length > MAX_BODY_BYTES) return { ok: false, status: 413, reason: "body" };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, reason: "body" };
  }
}

function logEvent(log: (line: string) => void, event: string, fields: Record<string, string | number | boolean>) {
  log(JSON.stringify({ event, ...fields }));
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

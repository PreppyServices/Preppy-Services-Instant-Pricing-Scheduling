// First-touch lead attribution for the quote widget.
// A random lead id and any UTM or click id values stay in localStorage for
// 30 days. A later visit does not replace them. Names, emails, and phones
// are never stored. The referrer is the hostname only.

import {
  ATTRIBUTION_KEYS,
  readUtmSearch,
  sanitizeUtmValue,
  type UtmParams,
  type UtmStorage,
} from "./batchUtm";

export const LEAD_STORAGE_KEY = "preppy_lead_30d";
export const LEAD_TOUCH_MS = 30 * 24 * 60 * 60 * 1000;

const LEAD_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HOST = /^[a-z0-9.-]+$/;
const MAX_HOST = 80;

export type LeadTouch = {
  leadId: string;
  utm: UtmParams;
  referrerHost: string | null;
};

export type ParsedLeadSource = {
  leadId: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
};

type StoredLead = LeadTouch & { capturedAt: number };

export function parseLeadId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!LEAD_ID.test(trimmed)) return null;
  return trimmed;
}

export function referrerHostFrom(referrer: string | null | undefined): string | null {
  if (!referrer) return null;
  const trimmed = referrer.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return acceptHost(url.hostname);
  } catch {
    return null;
  }
}

export function sanitizeReferrerHost(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200) return null;
  if (trimmed.includes("://") || trimmed.includes("/") || trimmed.includes("?") || trimmed.includes("@")) {
    return referrerHostFrom(trimmed);
  }
  return acceptHost(trimmed);
}

export function readQuoteLeadFields(raw: Record<string, unknown>): {
  leadId: string | null;
  referrerHost: string | null;
} {
  return {
    leadId: parseLeadId(raw.lead_id),
    referrerHost: sanitizeReferrerHost(raw.referrer_host),
  };
}

export function readBookingLead(raw: Record<string, unknown>): {
  leadId: string | null;
  leadSource: string | null;
  leadCampaign: string | null;
} {
  return {
    leadId: parseLeadId(raw.lead_id),
    leadSource: sanitizeUtmValue(typeof raw.lead_source === "string" ? raw.lead_source : null),
    leadCampaign: sanitizeUtmValue(typeof raw.lead_campaign === "string" ? raw.lead_campaign : null),
  };
}

export function leadSourceLine(input: {
  leadId?: string | null;
  utmSource?: string | null;
  utmCampaign?: string | null;
}): string {
  const leadId = parseLeadId(input.leadId);
  const source = sanitizeUtmValue(input.utmSource ?? null);
  const campaign = sanitizeUtmValue(input.utmCampaign ?? null);
  if (!leadId && !source && !campaign) return "";
  const pair = [source, campaign].filter((part): part is string => !!part).join("/");
  const label = pair || "direct";
  return leadId ? `Lead source: ${label}, lead_id ${leadId}` : `Lead source: ${label}`;
}

export function parseLeadSourceLine(text: string): ParsedLeadSource | null {
  const match = text.match(
    /Lead source: ([^\n,]*?)(?:, lead_id ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))?(?:\n|$)/i
  );
  if (!match) return null;
  const label = match[1]?.trim() ?? "";
  let utmSource: string | null = null;
  let utmCampaign: string | null = null;
  if (label && label.toLowerCase() !== "direct") {
    const slash = label.indexOf("/");
    if (slash === -1) {
      utmSource = sanitizeUtmValue(label);
    } else {
      utmSource = sanitizeUtmValue(label.slice(0, slash));
      utmCampaign = sanitizeUtmValue(label.slice(slash + 1));
    }
  }
  const leadId = parseLeadId(match[2] ?? null);
  if (!leadId && !utmSource && !utmCampaign) return null;
  return { leadId, utmSource, utmCampaign };
}

export function parseLeadSourceNotes(notes: readonly string[]): ParsedLeadSource {
  for (const note of notes) {
    const parsed = parseLeadSourceLine(note);
    if (parsed) return parsed;
  }
  return { leadId: null, utmSource: null, utmCampaign: null };
}

export function isTestAttribution(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return (value as { test?: unknown }).test === true;
}

export function captureLeadTouch(input: {
  search: string;
  referrer?: string | null;
  storage: UtmStorage | null;
  now?: number;
  mint?: () => string;
}): LeadTouch {
  const now = input.now ?? Date.now();
  const existing = readStored(input.storage, now);
  if (existing) {
    return { leadId: existing.leadId, utm: existing.utm, referrerHost: existing.referrerHost };
  }
  const touch: StoredLead = {
    leadId: freshLeadId(input.mint),
    utm: readUtmSearch(input.search),
    referrerHost: referrerHostFrom(input.referrer),
    capturedAt: now,
  };
  writeStored(input.storage, touch);
  return { leadId: touch.leadId, utm: touch.utm, referrerHost: touch.referrerHost };
}

function acceptHost(raw: string): string | null {
  const host = raw.trim().toLowerCase().replace(/\.$/, "");
  if (!host || host.length > MAX_HOST) return null;
  if (!HOST.test(host) || host.includes("..") || host.startsWith(".") || host.endsWith(".")) return null;
  return host;
}

function freshLeadId(mint?: () => string): string {
  if (mint) {
    const minted = parseLeadId(mint());
    if (minted) return minted;
  }
  const native = globalThis.crypto?.randomUUID?.();
  const parsed = parseLeadId(native);
  if (parsed) return parsed;
  return fallbackUuid();
}

function fallbackUuid(): string {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function utmFromRecord(data: Record<string, unknown>): UtmParams {
  const out: UtmParams = {};
  for (const key of ATTRIBUTION_KEYS) {
    const value = sanitizeUtmValue(typeof data[key] === "string" ? data[key] : null);
    if (value) out[key] = value;
  }
  return out;
}

function readStored(storage: UtmStorage | null, now: number): StoredLead | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(LEAD_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const capturedAt = data?.capturedAt;
    const fresh =
      typeof capturedAt === "number" && Number.isFinite(capturedAt) && now - capturedAt <= LEAD_TOUCH_MS && now >= capturedAt;
    const leadId = parseLeadId(data?.lead_id);
    if (!fresh || !leadId) {
      dropStored(storage);
      return null;
    }
    return {
      leadId,
      utm: utmFromRecord(data),
      referrerHost: sanitizeReferrerHost(data.referrer_host),
      capturedAt,
    };
  } catch {
    dropStored(storage);
    return null;
  }
}

function writeStored(storage: UtmStorage | null, touch: StoredLead): void {
  if (!storage) return;
  const payload: Record<string, string | number> = {
    lead_id: touch.leadId,
    capturedAt: touch.capturedAt,
  };
  if (touch.referrerHost) payload.referrer_host = touch.referrerHost;
  for (const key of ATTRIBUTION_KEYS) {
    const value = touch.utm[key];
    if (value) payload[key] = value;
  }
  try {
    storage.setItem(LEAD_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Private mode and blocked storage should not stop a quote.
  }
}

function dropStored(storage: UtmStorage): void {
  try {
    if (typeof storage.removeItem === "function") storage.removeItem(LEAD_STORAGE_KEY);
    else storage.setItem(LEAD_STORAGE_KEY, "");
  } catch {
    // Private mode and blocked storage should not stop a quote.
  }
}

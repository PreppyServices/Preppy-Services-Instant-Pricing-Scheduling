import { cronAuthorized } from "./cron-auth";
import { recordOpsEvent } from "./ops-events";
import { isSha256Hex } from "./hashes";
import { csrfMatches, originAllowed, sessionFromRequest, type OpsAuthEnv } from "./ops-auth";
import { ATTRIBUTION_EXPORT_COLUMNS, type AttributionExportRow } from "./types";
import type { V7Store } from "./store";

const META_VERSION_DEFAULT = "v24.0";
const META_VERSION_RE = /^v\d+\.\d+$/;

export function metaApiVersion(env: Pick<AttributionEnv, "META_API_VERSION"> | undefined): string {
  const raw = (env?.META_API_VERSION || META_VERSION_DEFAULT).trim();
  return META_VERSION_RE.test(raw) ? raw : META_VERSION_DEFAULT;
}

const RAW_PII_KEYS = [
  "email",
  "phone",
  "email_normalized",
  "phone_e164",
  "display_name",
  "contact_value",
  "first_name",
  "last_name",
  "internal_suppression_note",
];

export type AttributionEnv = {
  OPS_OWNER_PASSWORD?: string;
  OPS_OWNER_SESSION_SECRET?: string;
  CRON_SECRET?: string;
  GOOGLE_ADS_DATA_MANAGER_TOKEN?: string;
  GOOGLE_ADS_CUSTOMER_ID?: string;
  GOOGLE_ADS_LOGIN_CUSTOMER_ID?: string;
  META_DATASET_ID?: string;
  META_CAPI_ACCESS_TOKEN?: string;
  META_API_VERSION?: string;
  [key: string]: string | undefined;
};

export type AttributionDeps = {
  env: AttributionEnv;
  store: V7Store;
  fetch: typeof fetch;
  nowMs?: number;
  dryRun?: boolean;
};

export function buildGoogleDataManagerEvents(rows: readonly AttributionExportRow[], customerId: string): Record<string, unknown> {
  const events = rows.filter(readyRow).map((row) => {
    const identifiers = googleIdentifiers(row);
    return {
      transactionId: row.order_id,
      eventTimestamp: row.conversion_time,
      eventSource: "WEB",
      adIdentifiers: row.gclid ? { gclid: row.gclid } : undefined,
      userData: identifiers.length ? { userIdentifiers: identifiers } : undefined,
      currency: row.currency ?? "USD",
      conversionValue: row.conversion_value,
      eventName: "purchase",
    };
  });
  return {
    destinations: [
      {
        operatingAccount: { accountId: customerId, accountType: "GOOGLE_ADS" },
        productDestinationId: `customers/${customerId}`,
      },
    ],
    events,
    encoding: "HEX",
  };
}

export function buildGoogleAudienceMembers(rows: readonly AttributionExportRow[], customerId: string): Record<string, unknown> {
  return {
    destinations: [
      {
        operatingAccount: { accountId: customerId, accountType: "GOOGLE_ADS" },
        productDestinationId: `customers/${customerId}`,
      },
    ],
    audienceMembers: rows.filter(readyRow).map((row) => ({
      userData: { userIdentifiers: googleIdentifiers(row) },
    })),
    encoding: "HEX",
    consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
  };
}

export function buildMetaEvents(rows: readonly AttributionExportRow[]): Array<Record<string, unknown>> {
  return rows.filter(readyRow).map((row) => {
    const userData: Record<string, string[]> = {};
    if (isSha256Hex(row.hashed_email_meta)) userData.em = [row.hashed_email_meta as string];
    if (isSha256Hex(row.hashed_phone_meta)) userData.ph = [row.hashed_phone_meta as string];
    const event: Record<string, unknown> = {
      event_name: "Purchase",
      event_time: row.conversion_time ? Math.floor(Date.parse(row.conversion_time) / 1000) : undefined,
      action_source: "system_generated",
      event_id: row.order_id,
      user_data: userData,
      custom_data: {
        currency: row.currency ?? "USD",
        value: row.conversion_value,
        order_id: row.order_id,
      },
    };
    return event;
  });
}

export function payloadHasRawPii(value: unknown): boolean {
  return containsRaw(value);
}

export async function syncAttribution(deps: AttributionDeps): Promise<{
  dryRun: boolean;
  rows: number;
  google: "sent" | "dry_run" | "skipped";
  meta: "sent" | "dry_run" | "skipped";
}> {
  const rows = (await deps.store.listAttribution()).filter((row) => row.data_manager_ready !== false);
  const customerId = deps.env.GOOGLE_ADS_CUSTOMER_ID?.trim() ?? "";
  const googleToken = deps.env.GOOGLE_ADS_DATA_MANAGER_TOKEN?.trim() ?? "";
  const dataset = deps.env.META_DATASET_ID?.trim() ?? "";
  const metaToken = deps.env.META_CAPI_ACCESS_TOKEN?.trim() ?? "";
  const googleReady = !!googleToken && !!customerId && deps.dryRun !== true;
  const metaReady = !!dataset && !!metaToken && deps.dryRun !== true;
  let google: "sent" | "dry_run" | "skipped" = rows.length === 0 ? "skipped" : googleReady ? "sent" : "dry_run";
  let meta: "sent" | "dry_run" | "skipped" = rows.length === 0 ? "skipped" : metaReady ? "sent" : "dry_run";
  if (google === "sent") {
    const body = buildGoogleDataManagerEvents(rows, customerId);
    if (payloadHasRawPii(body)) throw new Error("raw_pii_blocked");
    const response = await deps.fetch("https://datamanager.googleapis.com/v1/events:ingest", {
      method: "POST",
      headers: { Authorization: `Bearer ${googleToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) google = "skipped";
  }
  if (meta === "sent") {
    const data = buildMetaEvents(rows);
    if (payloadHasRawPii(data)) throw new Error("raw_pii_blocked");
    const response = await deps.fetch(`https://graph.facebook.com/${metaApiVersion(deps.env)}/${encodeURIComponent(dataset)}/events`, {
      method: "POST",
      headers: { Authorization: `Bearer ${metaToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ data }),
    });
    if (!response.ok) meta = "skipped";
  }
  return { dryRun: !googleReady || !metaReady, rows: rows.length, google, meta };
}

export async function handleAttributionCron(request: Request, deps: AttributionDeps): Promise<Response> {
  if (!cronAuthorized(request, deps.env.CRON_SECRET)) {
    await recordOpsEvent(deps.store, { source: "attribution-sync", kind: "cron", ok: false, detail: { status: 401 } });
    return json(401, { ok: false, reason: "unauthorized" });
  }
  const result = await syncAttribution(deps);
  await recordOpsEvent(deps.store, { source: "attribution-sync", kind: "cron", ok: true, detail: { status: 200 } });
  return json(200, { ok: true, ...result });
}

export async function handleOpsAttribution(request: Request, deps: AttributionDeps): Promise<Response> {
  const session = sessionFromRequest(request, deps.env, deps.nowMs ?? Date.now());
  if (!session) return json(401, { ok: false, reason: "unauthorized" });
  if (request.method === "POST") {
    if (!originAllowed(request) || !csrfMatches(request.headers.get("x-ops-csrf"), session)) {
      return json(403, { ok: false, reason: "csrf" });
    }
  }
  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "csv" ? "csv" : "json";
  const dryRun = url.searchParams.get("dry_run") !== "0";
  const rows = await deps.store.listAttribution();
  if (payloadHasRawPii(rows)) return json(500, { ok: false, reason: "raw_pii_blocked" });
  const customerId = deps.env.GOOGLE_ADS_CUSTOMER_ID?.trim() || "unset";
  const preview = {
    ok: true,
    dryRun,
    columns: ATTRIBUTION_EXPORT_COLUMNS,
    rows,
    google: buildGoogleDataManagerEvents(rows, customerId),
    audience: buildGoogleAudienceMembers(rows, customerId),
    meta: buildMetaEvents(rows),
  };
  if (request.method === "POST" && url.searchParams.get("send") === "1") {
    const sent = await syncAttribution({ ...deps, dryRun });
    return json(200, { ...preview, sent });
  }
  if (format === "csv") {
    return new Response(toCsv(rows), {
      status: 200,
      headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return json(200, preview);
}

function googleIdentifiers(row: AttributionExportRow): Array<Record<string, string>> {
  const identifiers: Array<Record<string, string>> = [];
  if (isSha256Hex(row.hashed_email)) identifiers.push({ emailAddress: row.hashed_email as string });
  if (isSha256Hex(row.hashed_phone)) identifiers.push({ phoneNumber: row.hashed_phone as string });
  return identifiers;
}

function readyRow(row: AttributionExportRow): boolean {
  return row.data_manager_ready !== false && (isSha256Hex(row.hashed_email) || isSha256Hex(row.hashed_phone) || !!row.gclid);
}

function containsRaw(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => containsRaw(item));
  if (!value || typeof value !== "object") {
    return typeof value === "string" && value.includes("@");
  }
  for (const [key, item] of Object.entries(value)) {
    if (RAW_PII_KEYS.includes(key)) return true;
    if (containsRaw(item)) return true;
  }
  return false;
}

export function toCsv(rows: readonly AttributionExportRow[]): string {
  const header = ATTRIBUTION_EXPORT_COLUMNS.join(",");
  const lines = rows.map((row) => ATTRIBUTION_EXPORT_COLUMNS.map((column) => csvCell(row[column])).join(","));
  return [header, ...lines].join("\n");
}

function csvCell(value: unknown): string {
  if (value == null) return "";
  const text = String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

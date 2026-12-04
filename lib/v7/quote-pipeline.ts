import { ATTRIBUTION_KEYS, sanitizeUtmValue, type UtmParams } from "../batchUtm";
import { leadSourceLine } from "../leadAttribution";
import { coiHoldBody, followupBody } from "./copy";
import { hashesForSubmit, normalizeEmail, toE164 } from "./hashes";
import { hardBlockCodes, outboxStatusForPreflight, preflightPassed, runPreflight } from "./preflight";
import { recordPreflight } from "./rsi-hook";
import { createPostgrestStore, isRecord, type PostgrestEnv, type V7Store } from "./store";
import type { ContactKind, JsonObject, SafeContact } from "./types";

export const FOLLOWUP_SLOTS = ["1h", "24h", "72h"] as const;
export type FollowupSlot = (typeof FOLLOWUP_SLOTS)[number];

const SLOT_MS: Record<FollowupSlot, number> = {
  "1h": 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "72h": 72 * 60 * 60 * 1000,
};

export type QuoteBackboneLead = {
  property: string;
  unit: string;
  contact: string;
  contactKind: "phone" | "email";
  serviceType: string;
  cadence: string;
  utm: UtmParams;
  lang: string | null;
  leadId?: string | null;
  referrerHost?: string | null;
};

export type QuoteBackboneInput = {
  store: V7Store;
  lead: QuoteBackboneLead;
  requestId: string;
  nowMs: number;
  createJobberRequest?: (input: {
    requestId: string;
    lead: QuoteBackboneLead;
    contactId: string | null;
  }) => Promise<void | string | null>;
};

export async function attachQuoteBackbone(input: QuoteBackboneInput): Promise<{
  contactId: string | null;
  vendorStatus: string | null;
  hold: boolean;
  followups: FollowupSlot[];
}> {
  const nowIso = new Date(input.nowMs).toISOString();
  const contact = await upsertLeadContact(input.store, input.lead, input.requestId, nowIso);
  const building = await input.store.findBuildingByName(input.lead.property);
  const hold = !building || building.vendor_status !== "approved";
  if (contact && building && contact.building_id !== building.id) {
    await input.store.updateContact(contact.id, { building_id: building.id, unit_number: input.lead.unit || null });
  }
  const fresh = contact ? (await input.store.getSafeContact(contact.id)) ?? contact : null;
  if (hold) {
    recordPreflight(input.store, { source: "quote", reasonCode: "coi_hold" });
    await stageHold(input.store, fresh, input.lead, input.requestId, nowIso);
  }
  if (input.createJobberRequest) {
    try {
      const jobberClientId = await input.createJobberRequest({
        requestId: input.requestId,
        lead: input.lead,
        contactId: fresh?.id ?? null,
      });
      if (typeof jobberClientId === "string" && jobberClientId && fresh) {
        await input.store.updateContact(fresh.id, { jobber_client_id: jobberClientId });
      }
    } catch {
      // A missing Jobber token or a provider error must not fail the visitor.
    }
  }
  const followups = await scheduleFollowups(input.store, fresh, input.lead, input.requestId, input.nowMs);
  const previous = isRecord(input.lead.utm) ? { ...input.lead.utm } : {};
  const patched: JsonObject = {
    ...previous,
    ...hashesForSubmit({
      email: input.lead.contactKind === "email" ? input.lead.contact : null,
      phone: input.lead.contactKind === "phone" ? input.lead.contact : null,
    }),
    v7_followups: followups.map((slot) => ({
      slot,
      due_at: new Date(input.nowMs + SLOT_MS[slot]).toISOString(),
      status: "scheduled",
    })),
    v7_vendor_status: building?.vendor_status ?? "unmatched",
    v7_booking_date: null,
  };
  if (input.lead.leadId) patched.lead_id = input.lead.leadId;
  if (input.lead.referrerHost) patched.referrer_host = input.lead.referrerHost;
  await input.store.patchQuoteUtm(input.requestId, patched);
  return { contactId: fresh?.id ?? null, vendorStatus: building?.vendor_status ?? null, hold, followups };
}

export function readLeadAttribution(raw: Record<string, unknown>, nested: UtmParams): UtmParams {
  const fromFlat: UtmParams = {};
  for (const key of ATTRIBUTION_KEYS) {
    const value = sanitizeUtmValue(typeof raw[key] === "string" ? raw[key] : null);
    if (value) fromFlat[key] = value;
  }
  return { ...fromFlat, ...nested };
}

async function upsertLeadContact(store: V7Store, lead: QuoteBackboneLead, requestId: string, nowIso: string): Promise<SafeContact | null> {
  const email = lead.contactKind === "email" ? normalizeEmail(lead.contact) : null;
  const phone = lead.contactKind === "phone" ? toE164(lead.contact) : null;
  const existing = email ? await store.findContactByEmail(email) : phone ? await store.findContactByPhone(phone) : null;
  const hashes = hashesForSubmit({ email, phone });
  const attribution: JsonObject = {
    ...lead.utm,
    ...hashes,
    quote_request_id: requestId,
    captured_at: nowIso,
  };
  if (lead.leadId) attribution.lead_id = lead.leadId;
  if (lead.referrerHost) attribution.referrer_host = lead.referrerHost;
  if (!existing) {
    try {
      return await store.insertContact({
        kind: "resident",
        email_normalized: email,
        phone_e164: phone,
        lang: lead.lang === "es" ? "es" : "en",
        unit_number: lead.unit || null,
        first_touch_json: { ...attribution, attribution },
        first_quote_request_id: requestId,
      });
    } catch {
      return null;
    }
  }
  const touch = mergeFirstTouch(existing.first_touch_json, attribution);
  try {
    return await store.updateContact(existing.id, {
      email_normalized: existing.email_normalized ?? email,
      phone_e164: existing.phone_e164 ?? phone,
      unit_number: existing.unit_number ?? (lead.unit || null),
      first_touch_json: touch,
      first_quote_request_id: existing.first_quote_request_id ?? requestId,
      suppressed_at: existing.suppressed_at,
      suppressed_reason: existing.suppressed_reason,
      is_existing_client: existing.is_existing_client === true,
    });
  } catch {
    return existing;
  }
}

export function mergeFirstTouch(existing: JsonObject | null, attribution: JsonObject): JsonObject {
  const base: JsonObject = existing ? { ...existing } : {};
  const previous = isRecord(base.attribution) ? base.attribution : {};
  const next: JsonObject = {};
  for (const [key, value] of Object.entries(attribution)) {
    if (previous[key] == null || previous[key] === "") next[key] = value;
  }
  base.attribution = { ...next, ...previous };
  for (const key of ["gclid", "fbclid", "utm_source", "utm_medium", "utm_campaign"] as const) {
    if ((base[key] == null || base[key] === "") && typeof attribution[key] === "string") base[key] = attribution[key];
  }
  return base;
}

async function stageHold(store: V7Store, contact: SafeContact | null, lead: QuoteBackboneLead, requestId: string, nowIso: string): Promise<void> {
  const body = coiHoldBody();
  const report = runPreflight({
    body,
    subject: "Building access",
    suppressedReason: contact?.suppressed_reason,
    suppressedCodes: contact?.suppressed_codes,
    suppressedAt: contact?.suppressed_at,
  });
  const suppressed = !!contact?.suppressed_at || report.violations.some((item) => item.code === "suppressed");
  if (!preflightPassed(report)) {
    if (!suppressed) {
      for (const code of hardBlockCodes(report)) recordPreflight(store, { source: "quote", reasonCode: code });
      await store.insertOutbox(
        {
          channel: "gmail",
          recipient: lead.contactKind === "email" ? normalizeEmail(lead.contact) : lead.contact,
          sender: "info@preppyservices.com",
          subject: "Building access",
          body,
          status: outboxStatusForPreflight("ready_for_joe", report),
          preflight_report_json: report,
          created_by: "v7-quote-pipeline",
          kind: "coi_hold",
          contact_id: contact?.id ?? null,
          source_message_id: requestId,
          dedupe_key: `quote-hold:${requestId}`,
        },
        nowIso
      );
    }
    return;
  }
  await store.insertOutbox(
    {
      channel: "gmail",
      recipient: lead.contactKind === "email" ? normalizeEmail(lead.contact) : lead.contact,
      sender: "info@preppyservices.com",
      subject: "Building access",
      body,
      status: "ready_for_joe",
      preflight_report_json: report,
      created_by: "v7-quote-pipeline",
      kind: "coi_hold",
      contact_id: contact?.id ?? null,
      source_message_id: requestId,
      dedupe_key: `quote-hold:${requestId}`,
    },
    nowIso
  );
}

async function scheduleFollowups(
  store: V7Store,
  contact: SafeContact | null,
  lead: QuoteBackboneLead,
  requestId: string,
  nowMs: number
): Promise<FollowupSlot[]> {
  const saved: FollowupSlot[] = [];
  for (const slot of FOLLOWUP_SLOTS) {
    const due = new Date(nowMs + SLOT_MS[slot]).toISOString();
    try {
      const result = await store.insertMessage({
        channel: "web_form",
        direction: "inbound",
        provider_message_id: `followup:${requestId}:${slot}`,
        thread_key: requestId,
        mailbox: null,
        contact_id: contact?.id ?? null,
        from_handle: lead.contactKind === "email" ? normalizeEmail(lead.contact) : null,
        to_handle: "info@preppyservices.com",
        body_text: followupBody(slot),
        received_at: due,
        is_real_human: false,
        parsed_intent: null,
        parser_json: { type: "followup_clock", quote_request_id: requestId, slot, due_at: due, status: "scheduled" },
      });
      if (result === "inserted") saved.push(slot);
    } catch {
      // The quote row is already saved. A clock write can be retried by the cron.
    }
  }
  return saved;
}

export function quoteContactKind(kind: string): ContactKind {
  return kind === "resident" ? "resident" : "other";
}

type JobberEnv = {
  JOBBER_ACCESS_TOKEN?: string;
  JOBBER_CLIENT_ID?: string;
  JOBBER_CLIENT_SECRET?: string;
  JOBBER_REFRESH_TOKEN?: string;
  JOBBER_API_VERSION?: string;
};

export async function attachQuoteFromEnv(input: {
  env: PostgrestEnv & JobberEnv;
  fetch: typeof fetch;
  lead: QuoteBackboneLead;
  requestId: string;
  nowMs: number;
}): Promise<void> {
  const store = createPostgrestStore(input.env, input.fetch);
  if (!store) return;
  await attachQuoteBackbone({
    store,
    lead: input.lead,
    requestId: input.requestId,
    nowMs: input.nowMs,
    createJobberRequest: jobberRequestConfigured(input.env)
      ? (args) => createQuoteJobberRequest(input.fetch, input.env, { requestId: args.requestId, lead: args.lead })
      : undefined,
  });
}

export function jobberRequestConfigured(env: JobberEnv): boolean {
  if (env.JOBBER_ACCESS_TOKEN?.trim()) return true;
  return !!(env.JOBBER_CLIENT_ID?.trim() && env.JOBBER_CLIENT_SECRET?.trim() && env.JOBBER_REFRESH_TOKEN?.trim());
}

export async function createQuoteJobberRequest(
  fetchImpl: typeof fetch,
  env: JobberEnv,
  input: { requestId: string; lead: QuoteBackboneLead }
): Promise<string | null> {
  if (!jobberRequestConfigured(env)) return null;
  const token = await jobberAccessToken(fetchImpl, env);
  if (!token) return null;
  const version = env.JOBBER_API_VERSION?.trim() || "2025-04-16";
  const clientId = await jobberClientId(fetchImpl, token, version, input.lead);
  if (!clientId) return null;
  const title = `Quote ${input.requestId} ${input.lead.property}`.replace(/\s+/g, " ").slice(0, 240);
  const created = await jobberGraphql(fetchImpl, token, version, `mutation RequestCreate($input: RequestCreateInput!) {
    requestCreate(input: $input) { request { id } userErrors { message } }
  }`, { input: { clientId, title } });
  const payload = created?.requestCreate as { request?: { id?: string }; userErrors?: unknown[] } | undefined;
  const requestId = payload?.request?.id ?? "";
  const line = leadSourceLine({
    leadId: input.lead.leadId,
    utmSource: input.lead.utm.utm_source,
    utmCampaign: input.lead.utm.utm_campaign,
  });
  if (requestId && line && (!payload?.userErrors || payload.userErrors.length === 0)) {
    await jobberGraphql(fetchImpl, token, version, `mutation RequestNote($requestId: EncodedId!, $input: RequestCreateNoteInput!) {
      requestCreateNote(requestId: $requestId, input: $input) { requestNote { id } userErrors { message } }
    }`, { requestId, input: { message: line } });
  }
  return clientId;
}

async function jobberClientId(fetchImpl: typeof fetch, token: string, version: string, lead: QuoteBackboneLead): Promise<string | null> {
  const search = lead.contactKind === "email" ? normalizeEmail(lead.contact) : lead.contact;
  const found = await jobberGraphql(fetchImpl, token, version, `query FindClients($searchTerm: String!) {
    clients(searchTerm: $searchTerm, first: 5) { nodes { id } }
  }`, { searchTerm: search });
  const nodes = found?.clients as { nodes?: Array<{ id?: string }> } | undefined;
  const existing = nodes?.nodes?.find((node) => node.id)?.id;
  if (existing) return existing;
  const created = await jobberGraphql(fetchImpl, token, version, `mutation ClientCreate($input: ClientCreateInput!) {
    clientCreate(input: $input) { client { id } userErrors { message } }
  }`, {
    input: {
      firstName: "Quote",
      lastName: lead.property.slice(0, 80) || "Lead",
      ...(lead.contactKind === "email" ? { emails: [{ description: "MAIN", primary: true, address: normalizeEmail(lead.contact) }] } : {}),
      ...(lead.contactKind === "phone" ? { phones: [{ description: "MAIN", primary: true, number: lead.contact }] } : {}),
    },
  });
  const payload = created?.clientCreate as { client?: { id?: string }; userErrors?: unknown[] } | undefined;
  if (payload?.userErrors && payload.userErrors.length > 0) return null;
  return payload?.client?.id ?? null;
}

async function jobberGraphql(
  fetchImpl: typeof fetch,
  token: string,
  version: string,
  query: string,
  variables: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  const response = await fetchImpl("https://api.getjobber.com/api/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-JOBBER-GRAPHQL-VERSION": version,
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) return null;
  const json = (await response.json()) as { data?: unknown; errors?: unknown[] };
  if (!json.data || typeof json.data !== "object" || (Array.isArray(json.errors) && json.errors.length > 0)) return null;
  return json.data as Record<string, unknown>;
}

async function jobberAccessToken(fetchImpl: typeof fetch, env: JobberEnv): Promise<string | null> {
  const existing = env.JOBBER_ACCESS_TOKEN?.trim() ?? "";
  if (existing) return existing;
  const clientId = env.JOBBER_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.JOBBER_CLIENT_SECRET?.trim() ?? "";
  const refresh = env.JOBBER_REFRESH_TOKEN?.trim() ?? "";
  if (!clientId || !clientSecret || !refresh) return null;
  const response = await fetchImpl("https://api.getjobber.com/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refresh,
    }),
  });
  if (!response.ok) return null;
  const json = (await response.json()) as { access_token?: unknown };
  return typeof json.access_token === "string" ? json.access_token : null;
}

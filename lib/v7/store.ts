import { randomUUID } from "node:crypto";

import { isTestAttribution } from "../leadAttribution";
import type { OpsEventInsert, OpsEventRow } from "./ops-events";
import { type SendClaimBounds } from "./safe-send";
import { preflightJsonPasses } from "./preflight";
import { suppressionCodes } from "./suppression";
import {
  ATTRIBUTION_EXPORT_COLUMNS,
  INTERNAL_NOTE_KEY,
  SAFE_CONTACT_COLUMNS,
  type AttributionExportRow,
  type BookingVisitInsert,
  type BookingVisitRow,
  type BuildingRow,
  type ComplianceRow,
  type ContactWrite,
  type DraftFeedbackAction,
  type DraftFeedbackInsert,
  type DraftFeedbackRow,
  type DraftFeedbackStat,
  type DraftOutcomeInsert,
  type DraftOutcomeKind,
  type DraftOutcomeRow,
  type DraftOutcomeStat,
  type JobberVisitRow,
  type JsonObject,
  type MessageRow,
  type OutboxRow,
  type OutboxStatus,
  type QuoteLeadRow,
  type RevenueRow,
  type SafeContact,
  type VendorStatus,
} from "./types";

export type OutboxInsert = {
  channel: string;
  recipient: string;
  sender?: string | null;
  subject?: string | null;
  body: string;
  status: "draft" | "preflight_failed" | "ready_for_joe";
  preflight_report_json: JsonObject;
  created_by: string;
  kind?: string | null;
  contact_id?: string | null;
  source_message_id?: string | null;
  dedupe_key?: string | null;
  send_after?: string | null;
  meta_json?: JsonObject | null;
};

export type MessageInsert = Omit<MessageRow, "id" | "created_at" | "outbox_id" | "handled_at"> & {
  outbox_id?: string | null;
  handled_at?: string | null;
};

export type RevenueInsert = Omit<RevenueRow, "id">;

export type ComplianceUpsert = {
  item_type: "building_coi";
  subject: string;
  building_id: string | null;
  vendor_name: string | null;
  status: "requested";
  owner_agent: string;
  notes: string;
};

export type ExceptionInsert = {
  category: "rsi_draft_edit" | "rsi_preflight" | "login_lockout";
  severity: "info";
  reason_code: string;
  source: string;
  detail_json: JsonObject;
};

export const JOBBER_OAUTH_FACT = "ops.jobber_oauth";

/** Facts the editor must not render or save. The send switch stays false. The Jobber fact holds tokens. */
export function editorLockedFact(key: string): boolean {
  return key === "ops.sending_enabled" || key === JOBBER_OAUTH_FACT;
}

export type JobberOAuthFact = {
  refresh_token: string;
  access_token: string;
  expires_at: string;
};

export type V7Store = {
  sendingEnabled(): Promise<boolean>;
  getFact(key: string): Promise<unknown>;
  upsertUnlockedFact(key: string, category: string, value: unknown, sourceDoc: string): Promise<void>;
  upsertJobberOAuth(value: JobberOAuthFact): Promise<void>;
  findContactByEmail(email: string): Promise<SafeContact | null>;
  findContactByPhone(phone: string): Promise<SafeContact | null>;
  findContactByJobberId(jobberClientId: string): Promise<SafeContact | null>;
  getSafeContact(id: string): Promise<SafeContact | null>;
  listSafeContacts(ids: readonly string[]): Promise<SafeContact[]>;
  insertContact(row: ContactWrite): Promise<SafeContact>;
  updateContact(id: string, patch: Partial<ContactWrite>): Promise<SafeContact | null>;
  findBuildingByName(name: string): Promise<BuildingRow | null>;
  getBuilding(id: string): Promise<BuildingRow | null>;
  insertMessage(row: MessageInsert): Promise<"inserted" | "duplicate">;
  listMessages(): Promise<MessageRow[]>;
  updateMessage(
    id: string,
    patch: Partial<Pick<MessageRow, "parser_json" | "handled_at" | "parsed_intent" | "outbox_id" | "contact_id" | "is_real_human">>
  ): Promise<void>;
  insertOutbox(row: OutboxInsert, nowIso: string): Promise<OutboxRow | "duplicate" | "blocked">;
  listOutboxByStatus(status: OutboxStatus): Promise<OutboxRow[]>;
  getOutbox(id: string): Promise<OutboxRow | null>;
  updateOutbox(id: string, patch: Partial<OutboxRow>, expectStatus?: OutboxStatus): Promise<OutboxRow | null>;
  claimApprovedSend(id: string, bounds: SendClaimBounds): Promise<OutboxRow | null>;
  countSentBetween(startIso: string, endIso: string): Promise<number | null>;
  upsertCompliance(row: ComplianceUpsert, nowIso: string): Promise<ComplianceRow>;
  listOpenCompliance(): Promise<ComplianceRow[]>;
  insertRevenue(row: RevenueInsert): Promise<"inserted" | "duplicate">;
  listRevenue(): Promise<RevenueRow[]>;
  listAttribution(): Promise<AttributionExportRow[]>;
  patchQuoteUtm(id: string, utm: JsonObject): Promise<void>;
  insertException(row: ExceptionInsert): Promise<void>;
  insertOpsEvent(row: OpsEventInsert): Promise<void>;
  listOpsEvents(sinceIso?: string): Promise<OpsEventRow[]>;
  insertDraftFeedback(row: DraftFeedbackInsert): Promise<void>;
  listDraftFeedbackBetween(sinceIso: string, untilIso: string): Promise<DraftFeedbackStat[]>;
  listQuoteLeads(): Promise<QuoteLeadRow[]>;
  listJobberVisits(): Promise<JobberVisitRow[]>;
  findBookingVisit(dedupeKey: string): Promise<BookingVisitRow | null>;
  listBookingVisits(): Promise<BookingVisitRow[]>;
  upsertBookingVisit(row: BookingVisitInsert): Promise<BookingVisitRow | null>;
  insertDraftOutcome(row: DraftOutcomeInsert): Promise<"inserted" | "duplicate">;
  listDraftOutcomes(): Promise<DraftOutcomeStat[]>;
};

type MemoryContact = ContactWrite & {
  id: string;
  kind: ContactWrite["kind"];
  lang: "en" | "es";
  is_existing_client: boolean;
  membership_status: string;
  created_at: string;
  updated_at: string;
};

const BASE_CONTACT_COLUMNS = SAFE_CONTACT_COLUMNS.filter(
  (column) => column !== "suppressed_codes" && column !== "legacy_parity_active"
);

const VENDOR: readonly VendorStatus[] = ["not_started", "packet_sent", "pending", "approved", "rejected", "paused"];

export function isVendorStatus(value: string): value is VendorStatus {
  return (VENDOR as readonly string[]).includes(value);
}

export function legacyParityActive(firstTouch: unknown): boolean {
  if (!isRecord(firstTouch)) return false;
  const ops = firstTouch.ops;
  if (!isRecord(ops)) return false;
  const parity = ops.legacy_parity;
  return !!parity && typeof parity === "object" && !Array.isArray(parity);
}

export function stripInternalNote(value: unknown): JsonObject | null {
  if (!isRecord(value)) return null;
  const copy: JsonObject = { ...value };
  const ops = copy.ops;
  if (isRecord(ops)) {
    const next = { ...ops };
    delete next[INTERNAL_NOTE_KEY];
    copy.ops = next;
  }
  return copy;
}

export function scrubTree(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => scrubTree(item));
  if (!isRecord(value)) return value;
  const copy: JsonObject = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === INTERNAL_NOTE_KEY) continue;
    copy[key] = scrubTree(item);
  }
  return copy;
}

export function toSafeContact(row: MemoryContact): SafeContact {
  return {
    id: row.id,
    kind: row.kind,
    display_name: row.display_name ?? null,
    email_normalized: row.email_normalized ?? null,
    phone_e164: row.phone_e164 ?? null,
    whatsapp_wa_id: null,
    imessage_handle: null,
    lang: row.lang,
    building_id: row.building_id ?? null,
    unit_number: row.unit_number ?? null,
    is_existing_client: row.is_existing_client,
    membership_status: row.membership_status,
    jobber_client_id: row.jobber_client_id ?? null,
    qbo_customer_id: null,
    first_touch_json: stripInternalNote(row.first_touch_json ?? null),
    first_quote_request_id: row.first_quote_request_id ?? null,
    suppressed_at: row.suppressed_at ?? null,
    suppressed_reason: row.suppressed_reason ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    suppressed_codes: suppressionCodes(row.suppressed_reason),
    legacy_parity_active: legacyParityActive(row.first_touch_json ?? null),
  };
}

function contactBlock(contact: MemoryContact | null, kind: string | null, sourceMessageId: string | null): string | null {
  if (sourceMessageId) return null;
  if (!contact) {
    return kind === "resident" ? "resident_outreach_needs_contact_id" : null;
  }
  if (contact.suppressed_at) return "contact_suppressed";
  if (isRecord(contact.first_touch_json) && isRecord(contact.first_touch_json.ops) && contact.first_touch_json.ops.archived != null) {
    return "contact_archived";
  }
  if ((contact.kind === "resident" || kind === "resident") && !contact.building_id) {
    return "resident_no_building_not_eligible_for_outreach";
  }
  return null;
}

export function createMemoryStore(): V7Store & {
  contacts: Map<string, MemoryContact>;
  buildings: Map<string, BuildingRow>;
  messages: Map<string, MessageRow>;
  outbox: Map<string, OutboxRow>;
  compliance: Map<string, ComplianceRow>;
  revenue: Map<string, RevenueRow>;
  facts: Map<string, unknown>;
  quotes: Map<string, JsonObject>;
  attribution: AttributionExportRow[];
  exceptions: ExceptionInsert[];
  events: OpsEventRow[];
  feedback: DraftFeedbackRow[];
  quoteLeads: QuoteLeadRow[];
  visits: JobberVisitRow[];
  bookingVisits: Map<string, BookingVisitRow>;
  outcomes: DraftOutcomeRow[];
} {
  const contacts = new Map<string, MemoryContact>();
  const buildings = new Map<string, BuildingRow>();
  const messages = new Map<string, MessageRow>();
  const outbox = new Map<string, OutboxRow>();
  const compliance = new Map<string, ComplianceRow>();
  const revenue = new Map<string, RevenueRow>();
  const facts = new Map<string, unknown>();
  const quotes = new Map<string, JsonObject>();
  const attribution: AttributionExportRow[] = [];
  const exceptions: ExceptionInsert[] = [];
  const events: OpsEventRow[] = [];
  const feedback: DraftFeedbackRow[] = [];
  const quoteLeads: QuoteLeadRow[] = [];
  const visits: JobberVisitRow[] = [];
  const bookingVisits = new Map<string, BookingVisitRow>();
  const outcomes: DraftOutcomeRow[] = [];
  facts.set("ops.sending_enabled", false);

  function safeById(id: string): SafeContact | null {
    const row = contacts.get(id);
    return row ? toSafeContact(row) : null;
  }

  const store: V7Store = {
    async sendingEnabled() {
      return facts.get("ops.sending_enabled") === true;
    },
    async getFact(key) {
      return facts.has(key) ? facts.get(key) : null;
    },
    async upsertUnlockedFact(key, _category, value) {
      if (editorLockedFact(key)) return;
      facts.set(key, value);
    },
    async upsertJobberOAuth(value) {
      facts.set(JOBBER_OAUTH_FACT, {
        refresh_token: value.refresh_token,
        access_token: value.access_token,
        expires_at: value.expires_at,
      });
    },
    async findContactByEmail(email) {
      const wanted = email.trim().toLowerCase();
      for (const row of contacts.values()) {
        if ((row.email_normalized ?? "").toLowerCase() === wanted) return toSafeContact(row);
      }
      return null;
    },
    async findContactByPhone(phone) {
      for (const row of contacts.values()) {
        if (row.phone_e164 === phone) return toSafeContact(row);
      }
      return null;
    },
    async findContactByJobberId(jobberClientId) {
      for (const row of contacts.values()) {
        if (row.jobber_client_id === jobberClientId) return toSafeContact(row);
      }
      return null;
    },
    async getSafeContact(id) {
      return safeById(id);
    },
    async listSafeContacts(ids) {
      const wanted = new Set(ids);
      const rows: SafeContact[] = [];
      for (const id of wanted) {
        const safe = safeById(id);
        if (safe) rows.push(safe);
      }
      return rows;
    },
    async insertContact(row) {
      const now = new Date().toISOString();
      const saved: MemoryContact = {
        ...row,
        id: row.id ?? `ct_${randomUUID()}`,
        kind: row.kind,
        lang: row.lang ?? "en",
        is_existing_client: row.is_existing_client === true,
        membership_status: "none",
        created_at: now,
        updated_at: now,
      };
      contacts.set(saved.id, saved);
      return toSafeContact(saved);
    },
    async updateContact(id, patch) {
      const current = contacts.get(id);
      if (!current) return null;
      const next: MemoryContact = {
        ...current,
        ...patch,
        id: current.id,
        kind: patch.kind ?? current.kind,
        updated_at: new Date().toISOString(),
      };
      if (current.suppressed_at && patch.suppressed_at === undefined) next.suppressed_at = current.suppressed_at;
      contacts.set(id, next);
      return toSafeContact(next);
    },
    async findBuildingByName(name) {
      const wanted = name.trim().toLowerCase();
      for (const row of buildings.values()) {
        if (row.name.trim().toLowerCase() === wanted) return row;
      }
      return null;
    },
    async getBuilding(id) {
      return buildings.get(id) ?? null;
    },
    async insertMessage(row) {
      for (const existing of messages.values()) {
        if (existing.channel === row.channel && existing.provider_message_id === row.provider_message_id) return "duplicate";
      }
      const saved: MessageRow = {
        ...row,
        id: `msg_${randomUUID()}`,
        outbox_id: row.outbox_id ?? null,
        handled_at: row.handled_at ?? null,
        created_at: new Date().toISOString(),
      };
      messages.set(saved.id, saved);
      return "inserted";
    },
    async listMessages() {
      return [...messages.values()];
    },
    async updateMessage(id, patch) {
      const current = messages.get(id);
      if (!current) return;
      messages.set(id, { ...current, ...patch });
    },
    async insertOutbox(row, nowIso) {
      if (row.dedupe_key) {
        for (const existing of outbox.values()) {
          if (existing.dedupe_key === row.dedupe_key) return "duplicate";
        }
      }
      const report = row.preflight_report_json;
      const violations = Array.isArray(report.violations) ? report.violations : [];
      const pass = preflightJsonPasses(report);
      let status = row.status;
      let preflight = report;
      if (status === "ready_for_joe" && !pass) return "blocked";
      const contact = row.contact_id ? contacts.get(row.contact_id) ?? null : null;
      if (status === "ready_for_joe") {
        const block = contactBlock(contact, row.kind ?? null, row.source_message_id ?? null);
        if (block) {
          status = "preflight_failed";
          preflight = {
            ...report,
            status: "BLOCK",
            violations: [...violations, { rule: "contact_gate", code: block, message: block }],
          };
        }
      }
      const saved: OutboxRow = {
        id: `ob_${randomUUID()}`,
        channel: row.channel,
        recipient: row.recipient,
        sender: row.sender ?? null,
        subject: row.subject ?? null,
        body: row.body,
        attachments_json: [],
        status,
        preflight_report_json: preflight,
        created_by: row.created_by,
        created_at: nowIso,
        updated_at: nowIso,
        kind: row.kind ?? null,
        contact_id: row.contact_id ?? null,
        source_message_id: row.source_message_id ?? null,
        dedupe_key: row.dedupe_key ?? null,
        send_after: row.send_after ?? null,
        approved_by: null,
        approved_at: null,
        approved_hash: null,
        sent_at: null,
        provider_message_id: null,
        last_error: null,
        meta_json: row.meta_json ?? null,
      };
      outbox.set(saved.id, saved);
      return saved;
    },
    async listOutboxByStatus(status) {
      return [...outbox.values()].filter((row) => row.status === status).sort((a, b) => a.created_at.localeCompare(b.created_at));
    },
    async getOutbox(id) {
      return outbox.get(id) ?? null;
    },
    async updateOutbox(id, patch, expectStatus) {
      const current = outbox.get(id);
      if (!current) return null;
      if (expectStatus && current.status !== expectStatus) return null;
      if (current.status === "sent" && patch.status && patch.status !== "sent") return null;
      const next: OutboxRow = { ...current, ...patch, id: current.id, updated_at: new Date().toISOString() };
      outbox.set(id, next);
      return next;
    },
    async claimApprovedSend(id, bounds) {
      const current = outbox.get(id);
      if (!current || current.status !== "approved" || !current.approved_at) return null;
      const approvedMs = Date.parse(current.approved_at);
      const notBefore = Date.parse(bounds.notBeforeIso);
      const withinFrom = Date.parse(bounds.withinFromIso);
      if (!Number.isFinite(approvedMs) || !Number.isFinite(notBefore) || !Number.isFinite(withinFrom)) return null;
      if (!(approvedMs > notBefore) || approvedMs < withinFrom) return null;
      const next: OutboxRow = { ...current, status: "sending", updated_at: new Date().toISOString() };
      outbox.set(id, next);
      return next;
    },
    async countSentBetween(startIso, endIso) {
      const start = Date.parse(startIso);
      const end = Date.parse(endIso);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
      let count = 0;
      for (const row of outbox.values()) {
        if (row.status !== "sent" || !row.sent_at) continue;
        const at = Date.parse(row.sent_at);
        if (Number.isFinite(at) && at >= start && at < end) count += 1;
      }
      return count;
    },
    async upsertCompliance(row, nowIso) {
      const key = `${row.item_type}:${row.subject}`;
      const existing = compliance.get(key);
      const saved: ComplianceRow = {
        id: existing?.id ?? `coi_${randomUUID()}`,
        item_type: row.item_type,
        subject: row.subject,
        building_id: row.building_id,
        vendor_name: row.vendor_name,
        status: row.status,
        owner_agent: row.owner_agent,
        notes: row.notes,
        created_at: existing?.created_at ?? nowIso,
        updated_at: nowIso,
      };
      compliance.set(key, saved);
      return saved;
    },
    async listOpenCompliance() {
      return [...compliance.values()].filter((row) => row.status !== "done" && row.status !== "not_required");
    },
    async insertRevenue(row) {
      for (const existing of revenue.values()) {
        if (existing.source === row.source && existing.source_event_id === row.source_event_id) return "duplicate";
      }
      revenue.set(row.source_event_id, { ...row, id: `rv_${randomUUID()}` });
      return "inserted";
    },
    async listRevenue() {
      return [...revenue.values()].filter((row) => !isTestAttribution(row.attribution_json));
    },
    async listAttribution() {
      return attribution.map((row) => ({ ...row }));
    },
    async patchQuoteUtm(id, utm) {
      quotes.set(id, utm);
    },
    async insertException(row) {
      exceptions.push(JSON.parse(JSON.stringify(row)) as ExceptionInsert);
    },
    async insertOpsEvent(row) {
      events.push({
        id: `ev_${randomUUID()}`,
        source: row.source,
        kind: row.kind,
        ok: row.ok,
        detail: row.detail ?? {},
        created_at: new Date().toISOString(),
      });
    },
    async listOpsEvents(sinceIso) {
      const since = sinceIso ? Date.parse(sinceIso) : null;
      return events.filter((row) => {
        if (since == null || !Number.isFinite(since)) return true;
        return Date.parse(row.created_at) >= since;
      });
    },
    async insertDraftFeedback(row) {
      feedback.push({
        ...row,
        id: `fb_${randomUUID()}`,
        created_at: new Date().toISOString(),
      });
    },
    async listDraftFeedbackBetween(sinceIso, untilIso) {
      const since = Date.parse(sinceIso);
      const until = Date.parse(untilIso);
      if (!Number.isFinite(since) || !Number.isFinite(until)) return [];
      return feedback
        .filter((row) => {
          const at = Date.parse(row.created_at);
          return Number.isFinite(at) && at >= since && at < until;
        })
        .map(feedbackStat)
        .filter((row): row is DraftFeedbackStat => !!row);
    },
    async listQuoteLeads() {
      return quoteLeads.map((row) => ({ ...row }));
    },
    async listJobberVisits() {
      return visits.map((row) => ({ ...row }));
    },
    async findBookingVisit(dedupeKey) {
      const row = bookingVisits.get(dedupeKey);
      return row ? { ...row } : null;
    },
    async listBookingVisits() {
      return [...bookingVisits.values()].map((row) => ({ ...row }));
    },
    async upsertBookingVisit(row) {
      const current = bookingVisits.get(row.dedupe_key);
      const saved: BookingVisitRow = {
        ...row,
        id: current?.id ?? `bv_${randomUUID()}`,
        created_at: current?.created_at ?? new Date().toISOString(),
      };
      bookingVisits.set(saved.dedupe_key, saved);
      return { ...saved };
    },
    async insertDraftOutcome(row) {
      const existing = outcomes.find((item) => item.outbox_id === row.outbox_id && item.outcome === row.outcome);
      if (existing) return "duplicate";
      outcomes.push({
        ...row,
        id: `oc_${randomUUID()}`,
        created_at: new Date().toISOString(),
      });
      return "inserted";
    },
    async listDraftOutcomes() {
      return outcomes.map(outcomeStat).filter((row): row is DraftOutcomeStat => !!row);
    },
  };

  return Object.assign(store, {
    contacts,
    buildings,
    messages,
    outbox,
    compliance,
    revenue,
    facts,
    quotes,
    attribution,
    exceptions,
    events,
    feedback,
    quoteLeads,
    visits,
    bookingVisits,
    outcomes,
  });
}

type StorageConfig = { origin: string; key: string };

export type PostgrestEnv = {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_QUOTE_REQUESTS_TABLE?: string;
  [key: string]: string | undefined;
};

export function createPostgrestStore(env: PostgrestEnv, fetchImpl: typeof fetch): V7Store | null {
  const storage = storageConfig(env);
  if (!storage) return null;
  const quoteTable = env.SUPABASE_QUOTE_REQUESTS_TABLE?.trim() || "quote_request_exceptions";

  async function rest<T>(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: T | null }> {
    const headers = new Headers(init.headers);
    headers.set("apikey", storage.key);
    headers.set("Authorization", `Bearer ${storage.key}`);
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    const response = await fetchImpl(`${storage.origin}${path}`, { ...init, headers, cache: "no-store" });
    if (response.status === 204) return { ok: response.ok, status: response.status, data: null };
    const text = await response.text();
    if (!text) return { ok: response.ok, status: response.status, data: null };
    try {
      return { ok: response.ok, status: response.status, data: JSON.parse(text) as T };
    } catch {
      return { ok: false, status: response.status, data: null };
    }
  }

  function one<T>(data: T[] | T | null): T | null {
    if (Array.isArray(data)) return data[0] ?? null;
    return data;
  }

  return {
    async sendingEnabled() {
      const result = await rest<Array<{ value_json?: unknown }>>(
        `/rest/v1/preppy_facts?key=eq.ops.sending_enabled&select=value_json`
      );
      const row = one(result.data);
      return row?.value_json === true;
    },
    async getFact(key) {
      const result = await rest<Array<{ value_json?: unknown }>>(
        `/rest/v1/preppy_facts?key=eq.${encodeURIComponent(key)}&select=value_json`
      );
      const row = one(result.data);
      return row ? row.value_json ?? null : null;
    },
    async upsertUnlockedFact(key, category, value, sourceDoc) {
      if (editorLockedFact(key)) return;
      await rest(`/rest/v1/preppy_facts?on_conflict=key`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ key, category, value_json: value, source_doc: sourceDoc }),
      });
    },
    async upsertJobberOAuth(value) {
      // locked_at stays null. Jobber rotates the refresh token, and PostgREST
      // cannot set preppy.fact_unlock. The editor lock is editorLockedFact.
      await rest(`/rest/v1/preppy_facts?on_conflict=key`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          key: JOBBER_OAUTH_FACT,
          category: "ops",
          value_json: {
            refresh_token: value.refresh_token,
            access_token: value.access_token,
            expires_at: value.expires_at,
          },
          source_doc: "v7 jobber bridge oauth",
        }),
      });
    },
    async findContactByEmail(email) {
      const result = await rest<SafeContact[]>(
        `/rest/v1/preppy_contacts_safe?select=${SAFE_CONTACT_COLUMNS.join(",")}&email_normalized=eq.${encodeURIComponent(email)}`
      );
      return scrubSafe(one(result.data));
    },
    async findContactByPhone(phone) {
      const result = await rest<SafeContact[]>(
        `/rest/v1/preppy_contacts_safe?select=${SAFE_CONTACT_COLUMNS.join(",")}&phone_e164=eq.${encodeURIComponent(phone)}`
      );
      return scrubSafe(one(result.data));
    },
    async findContactByJobberId(jobberClientId) {
      const result = await rest<SafeContact[]>(
        `/rest/v1/preppy_contacts_safe?select=${SAFE_CONTACT_COLUMNS.join(",")}&jobber_client_id=eq.${encodeURIComponent(jobberClientId)}`
      );
      return scrubSafe(one(result.data));
    },
    async getSafeContact(id) {
      const rows = await this.listSafeContacts([id]);
      return rows[0] ?? null;
    },
    async listSafeContacts(ids) {
      if (ids.length === 0) return [];
      const list = ids.map((id) => encodeURIComponent(id)).join(",");
      const result = await rest<SafeContact[]>(
        `/rest/v1/preppy_contacts_safe?select=${SAFE_CONTACT_COLUMNS.join(",")}&id=in.(${list})`
      );
      return (result.data ?? []).map((row) => scrubSafe(row)).filter((row): row is SafeContact => !!row);
    },
    async insertContact(row) {
      const result = await rest<SafeContact[] | SafeContact>(
        `/rest/v1/preppy_contacts?select=${BASE_CONTACT_COLUMNS.join(",")}`,
        {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(row),
        }
      );
      const saved = fromBaseContact(one(result.data));
      if (!saved) throw new Error("contact_insert_failed");
      return saved;
    },
    async updateContact(id, patch) {
      const result = await rest<SafeContact[]>(
        `/rest/v1/preppy_contacts?id=eq.${encodeURIComponent(id)}&select=${BASE_CONTACT_COLUMNS.join(",")}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(patch),
        }
      );
      return fromBaseContact(one(result.data));
    },
    async findBuildingByName(name) {
      const result = await rest<BuildingRow[]>(
        `/rest/v1/preppy_buildings?select=id,name,vendor_status&name=ilike.${encodeURIComponent(name)}`
      );
      const row = one(result.data);
      if (!row || !isVendorStatus(row.vendor_status)) return null;
      return row;
    },
    async getBuilding(id) {
      const result = await rest<BuildingRow[]>(
        `/rest/v1/preppy_buildings?select=id,name,vendor_status&id=eq.${encodeURIComponent(id)}`
      );
      const row = one(result.data);
      if (!row || !isVendorStatus(row.vendor_status)) return null;
      return row;
    },
    async insertMessage(row) {
      const result = await rest(`/rest/v1/preppy_messages`, {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(row),
      });
      if (result.status === 409) return "duplicate";
      if (!result.ok) throw new Error("message_insert_failed");
      return "inserted";
    },
    async listMessages() {
      const result = await rest<MessageRow[]>(
        `/rest/v1/preppy_messages?select=id,channel,direction,provider_message_id,thread_key,mailbox,contact_id,from_handle,to_handle,body_text,received_at,is_real_human,parsed_intent,parser_json,outbox_id,handled_at,created_at&order=received_at.asc&limit=500`
      );
      return result.data ?? [];
    },
    async updateMessage(id, patch) {
      await rest(`/rest/v1/preppy_messages?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(patch),
      });
    },
    async insertOutbox(row, _nowIso) {
      const result = await rest<OutboxRow[]>(`/rest/v1/preppy_outbox`, {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ ...row, attachments_json: [] }),
      });
      if (result.status === 409) return "duplicate";
      const saved = one(result.data);
      if (!result.ok || !saved) return "blocked";
      return saved;
    },
    async listOutboxByStatus(status) {
      const result = await rest<OutboxRow[]>(
        `/rest/v1/preppy_outbox?status=eq.${encodeURIComponent(status)}&order=created_at.asc`
      );
      return result.data ?? [];
    },
    async getOutbox(id) {
      const result = await rest<OutboxRow[]>(`/rest/v1/preppy_outbox?id=eq.${encodeURIComponent(id)}`);
      return one(result.data);
    },
    async updateOutbox(id, patch, expectStatus) {
      const filter = expectStatus ? `&status=eq.${encodeURIComponent(expectStatus)}` : "";
      const result = await rest<OutboxRow[]>(`/rest/v1/preppy_outbox?id=eq.${encodeURIComponent(id)}${filter}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(patch),
      });
      return one(result.data);
    },
    async claimApprovedSend(id, bounds) {
      const path =
        `/rest/v1/preppy_outbox?id=eq.${encodeURIComponent(id)}` +
        `&status=eq.approved` +
        `&approved_at=gt.${encodeURIComponent(bounds.notBeforeIso)}` +
        `&approved_at=gte.${encodeURIComponent(bounds.withinFromIso)}`;
      const result = await rest<OutboxRow[]>(path, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "sending" }),
      });
      if (!result.ok || !Array.isArray(result.data) || result.data.length !== 1) return null;
      return result.data[0] ?? null;
    },
    async countSentBetween(startIso, endIso) {
      const path =
        `/rest/v1/preppy_outbox?select=id&status=eq.sent` +
        `&sent_at=gte.${encodeURIComponent(startIso)}` +
        `&sent_at=lt.${encodeURIComponent(endIso)}`;
      const result = await rest<Array<{ id: string }>>(path);
      if (!result.ok || !Array.isArray(result.data)) return null;
      return result.data.length;
    },
    async upsertCompliance(row, _nowIso) {
      const result = await rest<ComplianceRow[]>(`/rest/v1/preppy_compliance_items?on_conflict=item_type,subject`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(row),
      });
      const saved = one(result.data);
      if (!saved) throw new Error("compliance_upsert_failed");
      return saved;
    },
    async listOpenCompliance() {
      const result = await rest<ComplianceRow[]>(
        `/rest/v1/preppy_compliance_items?status=in.(active,missing,requested)&order=created_at.asc`
      );
      return result.data ?? [];
    },
    async insertRevenue(row) {
      const result = await rest(`/rest/v1/preppy_revenue_events`, {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(row),
      });
      if (result.status === 409) return "duplicate";
      if (!result.ok) throw new Error("revenue_insert_failed");
      return "inserted";
    },
    async listRevenue() {
      const result = await rest<RevenueRow[]>(`/rest/v1/preppy_revenue_events?select=*&order=created_at.asc`);
      return (result.data ?? []).filter((row) => !isTestAttribution(row.attribution_json));
    },
    async listAttribution() {
      const result = await rest<AttributionExportRow[]>(
        `/rest/v1/preppy_paid_attribution_export?select=${ATTRIBUTION_EXPORT_COLUMNS.join(",")}&order=conversion_time.asc`
      );
      return (result.data ?? []).map(normalizeAttribution);
    },
    async patchQuoteUtm(id, utm) {
      await rest(`/rest/v1/${quoteTable}?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ utm_json: utm }),
      });
    },
    async insertException(row) {
      try {
        await rest(`/rest/v1/preppy_exceptions`, {
          method: "POST",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify(row),
        });
      } catch {
        // A missing table or a network miss must not break the caller.
      }
    },
    async insertOpsEvent(row) {
      try {
        await rest(`/rest/v1/ops_events`, {
          method: "POST",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ source: row.source, kind: row.kind, ok: row.ok, detail: row.detail ?? {} }),
        });
      } catch {
        // A missing ops_events table must not block the webhook or cron.
      }
    },
    async listOpsEvents(sinceIso) {
      const since = sinceIso ? `&created_at=gte.${encodeURIComponent(sinceIso)}` : "";
      const result = await rest<OpsEventRow[]>(
        `/rest/v1/ops_events?select=id,source,kind,ok,detail,created_at&order=created_at.desc&limit=500${since}`
      );
      if (!result.ok || !Array.isArray(result.data)) return [];
      return result.data;
    },
    async insertDraftFeedback(row) {
      const result = await rest(`/rest/v1/preppy_draft_feedback`, {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          outbox_id: row.outbox_id,
          kind: row.kind,
          action: row.action,
          subject_changed: row.subject_changed,
          body_changed: row.body_changed,
          original_body: row.original_body,
          final_body: row.final_body,
          diff: row.diff,
          chars_added: row.chars_added,
          chars_removed: row.chars_removed,
          intent: row.intent,
          template_id: row.template_id,
          template_version: row.template_version,
          reject_reason: row.reject_reason,
          edit_type: row.edit_type,
        }),
      });
      if (!result.ok) {
        const error = new Error("draft_feedback_write_failed");
        (error as { status?: number }).status = result.status;
        throw error;
      }
    },
    async listDraftFeedbackBetween(sinceIso, untilIso) {
      const path =
        `/rest/v1/preppy_draft_feedback?select=kind,action,chars_added,chars_removed,created_at` +
        `&created_at=gte.${encodeURIComponent(sinceIso)}` +
        `&created_at=lt.${encodeURIComponent(untilIso)}` +
        `&order=created_at.asc`;
      const result = await rest<DraftFeedbackStat[]>(path);
      if (!result.ok || !Array.isArray(result.data)) {
        const error = new Error("draft_feedback_read_failed");
        (error as { status?: number }).status = result.status;
        throw error;
      }
      return result.data.map(feedbackStat).filter((row): row is DraftFeedbackStat => !!row);
    },
    async listQuoteLeads() {
      const result = await rest<QuoteLeadRow[]>(
        `/rest/v1/${quoteTable}?select=id,created_at,contact_normalized,contact_value,contact_kind,lead_id&order=created_at.asc&limit=500`
      );
      if (!result.ok || !Array.isArray(result.data)) return [];
      return result.data.filter((row) => typeof row.created_at === "string" && typeof row.id === "string");
    },
    async listJobberVisits() {
      return [];
    },
    async findBookingVisit(dedupeKey) {
      try {
        const result = await rest<BookingVisitRow[]>(
          `/rest/v1/booking_visits?select=id,dedupe_key,jobber_visit_id,jobber_job_id,contact_id,building_id,visit_on,slot_start,access_cleared,created_at&dedupe_key=eq.${encodeURIComponent(dedupeKey)}`
        );
        if (!result.ok) return null;
        return one(result.data);
      } catch {
        return null;
      }
    },
    async listBookingVisits() {
      try {
        const result = await rest<BookingVisitRow[]>(
          `/rest/v1/booking_visits?select=id,dedupe_key,jobber_visit_id,jobber_job_id,contact_id,building_id,visit_on,slot_start,access_cleared,created_at&order=visit_on.asc&limit=500`
        );
        if (!result.ok || !Array.isArray(result.data)) return [];
        return result.data;
      } catch {
        return [];
      }
    },
    async upsertBookingVisit(row) {
      try {
        const result = await rest<BookingVisitRow[]>(`/rest/v1/booking_visits?on_conflict=dedupe_key`, {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify(row),
        });
        if (!result.ok) return null;
        return one(result.data);
      } catch {
        return null;
      }
    },
    async insertDraftOutcome(row) {
      const result = await rest(`/rest/v1/preppy_draft_outcomes?on_conflict=outbox_id,outcome`, {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({
          outbox_id: row.outbox_id,
          outcome: row.outcome,
          amount_cents: row.amount_cents,
          occurred_at: row.occurred_at,
          source: row.source,
        }),
      });
      if (result.status === 409) return "duplicate";
      if (!result.ok) {
        const error = new Error("draft_outcome_write_failed");
        (error as { status?: number }).status = result.status;
        throw error;
      }
      return "inserted";
    },
    async listDraftOutcomes() {
      const result = await rest<DraftOutcomeStat[]>(
        `/rest/v1/preppy_draft_outcomes?select=outbox_id,outcome,occurred_at&order=occurred_at.asc&limit=1000`
      );
      if (!result.ok || !Array.isArray(result.data)) return [];
      return result.data.map(outcomeStat).filter((row): row is DraftOutcomeStat => !!row);
    },
  };
}

const FEEDBACK_ACTIONS: readonly DraftFeedbackAction[] = ["approved", "edited", "rejected", "returned"];
const OUTCOME_KINDS: readonly DraftOutcomeKind[] = ["replied", "quote_started", "booked", "revenue"];

function outcomeStat(row: {
  outbox_id?: string | null;
  outcome?: string | null;
  occurred_at?: string | null;
}): DraftOutcomeStat | null {
  if (!row.outbox_id || !row.outcome || !row.occurred_at) return null;
  if (!OUTCOME_KINDS.includes(row.outcome as DraftOutcomeKind)) return null;
  return {
    outbox_id: row.outbox_id,
    outcome: row.outcome as DraftOutcomeKind,
    occurred_at: row.occurred_at,
  };
}

function feedbackStat(row: {
  kind?: string | null;
  action?: string | null;
  chars_added?: number | null;
  chars_removed?: number | null;
  created_at?: string | null;
}): DraftFeedbackStat | null {
  if (!row.action || !FEEDBACK_ACTIONS.includes(row.action as DraftFeedbackAction)) return null;
  if (!row.created_at) return null;
  const added = Number(row.chars_added);
  const removed = Number(row.chars_removed);
  return {
    kind: typeof row.kind === "string" && row.kind ? row.kind : null,
    action: row.action as DraftFeedbackAction,
    chars_added: Number.isFinite(added) ? added : 0,
    chars_removed: Number.isFinite(removed) ? removed : 0,
    created_at: row.created_at,
  };
}

function scrubSafe(row: SafeContact | null): SafeContact | null {
  if (!row || typeof row.id !== "string") return null;
  const parity = row.legacy_parity_active === true || legacyParityActive(row.first_touch_json);
  return {
    ...row,
    first_touch_json: stripInternalNote(row.first_touch_json),
    suppressed_codes: Array.isArray(row.suppressed_codes) ? row.suppressed_codes : suppressionCodes(row.suppressed_reason),
    legacy_parity_active: parity,
  };
}

function fromBaseContact(row: SafeContact | null): SafeContact | null {
  if (!row || typeof row.id !== "string") return null;
  return {
    ...row,
    first_touch_json: stripInternalNote(row.first_touch_json),
    suppressed_codes: suppressionCodes(row.suppressed_reason),
    legacy_parity_active: legacyParityActive(row.first_touch_json),
  };
}

function normalizeAttribution(row: AttributionExportRow): AttributionExportRow {
  const value = row.conversion_value;
  const amount = typeof value === "number" ? value : value == null ? null : Number(value);
  return { ...row, conversion_value: amount != null && Number.isFinite(amount) ? amount : null };
}

function storageConfig(env: PostgrestEnv): StorageConfig | null {
  const raw = env.SUPABASE_URL?.trim() ?? "";
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (!raw || !key) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    return { origin: url.origin, key };
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is JsonObject {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

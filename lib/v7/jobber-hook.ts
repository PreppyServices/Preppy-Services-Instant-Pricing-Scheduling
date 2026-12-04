import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { parseLeadId, parseLeadSourceNotes } from "../leadAttribution";
import { etDateString } from "../slotRules";
import { confirmApprovedQuote, confirmPaidInvoice, type BookingJobber } from "./booking-confirmation";
import { FOUNDING_DEADLINE, foundingMemberBody, reviewRequestBody } from "./copy";
import { recordOpsEvent } from "./ops-events";
import { hardBlockCodes, outboxStatusForPreflight, preflightPassed, runPreflight } from "./preflight";
import { recordPreflight } from "./rsi-hook";
import { isRecord, type V7Store } from "./store";
import type { JobberVisitRow, JsonObject, SafeContact, ServiceLine } from "./types";

export type JobberHookEnv = {
  JOBBER_WEBHOOK_SECRET?: string;
};

export type JobberInvoice = {
  id: string;
  status: string;
  total: number | null;
  clientId: string | null;
  clientEmail: string | null;
  jobId: string | null;
  jobStatus: string | null;
  scheduledStart?: string | null;
  buildingName?: string | null;
  line?: string | null;
  unit?: string | null;
  services?: string | null;
  intro?: boolean;
  monthly?: boolean;
  interior?: boolean;
  offeredSlots?: readonly { start: string; label?: string }[];
};

export type JobberQuote = {
  id: string;
  status: string;
  total: number | null;
  clientId: string | null;
  clientEmail: string | null;
  jobId: string | null;
  scheduledStart?: string | null;
  buildingName?: string | null;
  line?: string | null;
  unit?: string | null;
  services?: string | null;
  intro?: boolean;
  monthly?: boolean;
  interior?: boolean;
  offeredSlots?: readonly { start: string; label?: string }[];
};

export type JobberJob = {
  id: string;
  status: string;
  clientId: string | null;
  clientEmail: string | null;
  total: number | null;
};

export type JobberTokenStep =
  | "env_access_token"
  | "env_refresh_token"
  | "stored_access_token"
  | "stored_refresh_token"
  | "graphql"
  | "missing_credentials";

export type JobberFailure = {
  ok: false;
  step: JobberTokenStep;
  status: number | "graphql_errors" | "missing";
};

export type JobberResult<T> = { ok: true; value: T } | JobberFailure;

export type JobberSkipReason =
  | "jobber_unconfigured"
  | "no_item_id"
  | "invoice_fetch_failed"
  | "invoice_not_paid"
  | "job_fetch_failed"
  | "job_not_completed"
  | "quote_fetch_failed"
  | "quote_not_approved"
  | "unhandled_topic";

export type JobberSkip = {
  reason: JobberSkipReason;
  topic: string | null;
  itemId: string | null;
  status?: number | "graphql_errors" | "missing";
  step?: JobberTokenStep;
  invoiceStatus?: string;
  quoteStatus?: string;
};

export type JobberProcessResult = {
  revenue: "inserted" | "duplicate" | "skipped";
  review: boolean;
  founding: boolean;
  skip: JobberSkip | null;
};

export type JobberReader = {
  configured: boolean;
  ready?(): Promise<boolean>;
  invoice(id: string): Promise<JobberInvoice | JobberResult<JobberInvoice> | null>;
  job(id: string): Promise<JobberJob | JobberResult<JobberJob> | null>;
  paymentInvoiceId?(id: string): Promise<string | JobberResult<string> | null>;
  leadNotes?(clientId: string): Promise<string[] | JobberResult<string[]> | null>;
  visits?(): Promise<JobberVisitRow[] | JobberResult<JobberVisitRow[]>>;
  quote?(id: string): Promise<JobberQuote | JobberResult<JobberQuote> | null>;
  ensureVisit?: BookingJobber["ensureVisit"];
  noteOnJob?: BookingJobber["noteOnJob"];
};

export type JobberHookDeps = {
  env: JobberHookEnv;
  store: V7Store;
  jobber: JobberReader;
  nowMs?: number;
  waitUntil?: (promise: Promise<unknown>) => void;
};

export function jobberSignature(raw: Buffer, secret: string): string {
  return createHmac("sha256", secret).update(raw).digest("base64");
}

export function jobberSignatureMatches(raw: Buffer, secret: string, header: string): boolean {
  const digest = jobberSignature(raw, secret);
  const left = createHash("sha256").update(digest).digest();
  const right = createHash("sha256").update(header).digest();
  return timingSafeEqual(left, right);
}

export function readJobberTopic(body: unknown): { topic: string | null; itemId: string | null; occurredAt: string | null } {
  const root = isRecord(body) ? body : null;
  const data = root && isRecord(root.data) ? root.data : null;
  const event = data && isRecord(data.webHookEvent) ? data.webHookEvent : root;
  if (!event) return { topic: null, itemId: null, occurredAt: null };
  return {
    topic: readString(event.topic),
    itemId: readString(event.itemId),
    occurredAt: readString(event.occurredAt) ?? readString(event.occuredAt),
  };
}

export async function handleJobberHook(request: Request, deps: JobberHookDeps): Promise<Response> {
  const secret = deps.env.JOBBER_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) return new Response(null, { status: 401 });
  const raw = Buffer.from(await request.arrayBuffer());
  const header = request.headers.get("x-jobber-hmac-sha256") ?? "";
  if (!header || !jobberSignatureMatches(raw, secret, header)) {
    recordPreflight(deps.store, { source: "jobber", reasonCode: "bad_hmac" });
    await recordOpsEvent(deps.store, { source: "jobber", kind: "webhook", ok: false, detail: { status: 401 } });
    return new Response(null, { status: 401 });
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    parsed = null;
  }
  const nowIso = new Date(deps.nowMs ?? Date.now()).toISOString();
  const task = processJobberEvent(deps.store, deps.jobber, parsed, nowIso, deps.nowMs ?? Date.now())
    .then((outcome) => recordOpsEvent(deps.store, { source: "jobber", kind: "webhook", ok: outcome.skip == null, detail: webhookDetail(outcome) }))
    .catch(() => recordOpsEvent(deps.store, { source: "jobber", kind: "webhook", ok: false, detail: { status: 500 } }));
  if (deps.waitUntil) deps.waitUntil(task);
  else await task;
  return new Response(null, { status: 200 });
}

export function webhookDetail(outcome: JobberProcessResult): JsonObject {
  const detail: JsonObject = {
    status: 200,
    revenue: outcome.revenue,
    review: outcome.review,
    founding: outcome.founding,
  };
  if (outcome.skip) detail.skip = skipDetail(outcome.skip);
  return detail;
}

export async function processJobberEvent(
  store: V7Store,
  jobber: JobberReader,
  body: unknown,
  nowIso: string,
  nowMs: number
): Promise<JobberProcessResult> {
  const event = readJobberTopic(body);
  const topic = (event.topic ?? "").toUpperCase();
  const itemId = event.itemId;
  if (!itemId) return skip(store, "no_item_id", event.topic, null);
  const configured = jobber.ready ? await jobber.ready() : jobber.configured;
  if (!configured) return skip(store, "jobber_unconfigured", event.topic, itemId);
  if (topic.startsWith("INVOICE")) return settleInvoice(store, jobber, itemId, event.topic, event.occurredAt ?? nowIso, nowIso, nowMs);
  if (topic === "PAYMENT_CREATE" || topic === "PAYMENT_UPDATE") {
    if (!jobber.paymentInvoiceId) return skip(store, "invoice_fetch_failed", event.topic, itemId, { step: "graphql", status: "missing" });
    const resolved = unwrapId(await jobber.paymentInvoiceId(itemId));
    if (resolved.ok === false) return skip(store, "invoice_fetch_failed", event.topic, itemId, { step: resolved.step, status: resolved.status });
    return settleInvoice(store, jobber, resolved.value, event.topic, event.occurredAt ?? nowIso, nowIso, nowMs, itemId);
  }
  if (topic.startsWith("QUOTE")) return settleQuote(store, jobber, itemId, event.topic, nowIso, nowMs);
  if (topic.startsWith("JOB")) {
    const job = unwrap(await jobber.job(itemId));
    if (job.ok === false) return skip(store, "job_fetch_failed", event.topic, itemId, { step: job.step, status: job.status });
    if (!completed(job.value.status)) return skip(store, "job_not_completed", event.topic, itemId);
    const contact = await linkClient(store, job.value.clientId, job.value.clientEmail, nowIso);
    const review = await stageReview(store, contact, job.value.id, job.value.clientEmail, nowIso);
    const founding = await stageFounding(store, contact, job.value.id, job.value.clientEmail, nowIso, nowMs);
    return { revenue: "skipped", review, founding, skip: null };
  }
  return skip(store, "unhandled_topic", event.topic, itemId);
}

async function settleInvoice(
  store: V7Store,
  jobber: JobberReader,
  invoiceId: string,
  topic: string | null,
  occurredAt: string,
  nowIso: string,
  nowMs: number,
  itemId = invoiceId
): Promise<JobberProcessResult> {
  const read = unwrap(await jobber.invoice(invoiceId));
  if (read.ok === false) return skip(store, "invoice_fetch_failed", topic, itemId, { step: read.step, status: read.status });
  if (read.value.status.toLowerCase() !== "paid") {
    return skip(store, "invoice_not_paid", topic, itemId, { invoiceStatus: read.value.status });
  }
  const settled = await settlePaid(store, jobber, read.value, occurredAt, nowIso, nowMs);
  if (settled.revenue === "duplicate") {
    recordPreflight(store, { source: "jobber", reasonCode: "duplicate_event" });
  }
  return settled;
}

async function settlePaid(
  store: V7Store,
  jobber: JobberReader,
  invoice: JobberInvoice,
  occurredAt: string,
  nowIso: string,
  nowMs: number
): Promise<JobberProcessResult> {
  const wasExisting = await clientWasExisting(store, invoice.clientId, invoice.clientEmail);
  const contact = await linkClient(store, invoice.clientId, invoice.clientEmail, nowIso);
  const notes = await readLeadNotes(jobber, invoice.clientId);
  const attribution = attributionFrom(contact, notes);
  // Paid invoices are not filtered by amount. A $1 test invoice still continues.
  await recordOpsEvent(store, {
    source: "jobber",
    kind: "invoice_paid_recheck",
    ok: true,
    detail: { invoiceId: invoice.id, paid: true, amountUsd: invoice.total },
  });
  const revenue = await store.insertRevenue({
    source: "jobber",
    source_event_id: `payment_received:${invoice.id}`,
    event_type: "payment_received",
    occurred_at: occurredAt,
    contact_id: contact?.id ?? null,
    building_id: contact?.building_id ?? null,
    service_line: serviceLine(contact),
    amount_usd: invoice.total,
    jobber_client_id: invoice.clientId,
    jobber_job_id: invoice.jobId,
    jobber_invoice_id: invoice.id,
    attribution_json: attribution,
  });
  await recordOpsEvent(store, {
    source: "jobber",
    kind: "revenue_event",
    ok: revenue === "inserted" || revenue === "duplicate",
    detail: { invoiceId: invoice.id, result: revenue },
  });
  const jobKey = invoice.jobId ?? invoice.id;
  const review = await stageReview(store, contact, jobKey, invoice.clientEmail, nowIso);
  await recordOpsEvent(store, {
    source: "jobber",
    kind: "review_draft",
    ok: true,
    detail: { invoiceId: invoice.id, created: review, duplicate: revenue === "duplicate" },
  });
  const founding = await stageFounding(store, contact, jobKey, invoice.clientEmail, nowIso, nowMs);
  try {
    await confirmPaidInvoice(store, jobber, invoice, contact, wasExisting, nowMs);
  } catch {
    await recordOpsEvent(store, { source: "booking", kind: "confirmation_drafted", ok: false, detail: { invoiceId: invoice.id } });
  }
  return { revenue, review, founding, skip: null };
}

async function settleQuote(
  store: V7Store,
  jobber: JobberReader,
  quoteId: string,
  topic: string | null,
  nowIso: string,
  nowMs: number
): Promise<JobberProcessResult> {
  if (!jobber.quote) return skip(store, "quote_fetch_failed", topic, quoteId, { step: "graphql", status: "missing" });
  const read = unwrap(await jobber.quote(quoteId));
  if (read.ok === false) return skip(store, "quote_fetch_failed", topic, quoteId, { step: read.step, status: read.status });
  if (!quoteApproved(read.value.status)) {
    return skip(store, "quote_not_approved", topic, quoteId, { quoteStatus: read.value.status });
  }
  const wasExisting = await clientWasExisting(store, read.value.clientId, read.value.clientEmail);
  const contact = await linkClient(store, read.value.clientId, read.value.clientEmail, nowIso);
  try {
    await confirmApprovedQuote(store, jobber, read.value, contact, wasExisting, nowMs);
  } catch {
    await recordOpsEvent(store, { source: "booking", kind: "confirmation_drafted", ok: false, detail: { quoteId } });
  }
  return { revenue: "skipped", review: false, founding: false, skip: null };
}

function quoteApproved(status: string): boolean {
  const value = status.toLowerCase();
  return value === "approved" || value === "accepted" || value === "converted";
}

async function clientWasExisting(store: V7Store, clientId: string | null, email: string | null): Promise<boolean> {
  const byJobber = clientId ? await store.findContactByJobberId(clientId) : null;
  if (byJobber) return byJobber.is_existing_client === true;
  const byEmail = email ? await store.findContactByEmail(email) : null;
  return byEmail?.is_existing_client === true;
}

async function linkClient(store: V7Store, clientId: string | null, email: string | null, nowIso: string): Promise<SafeContact | null> {
  const byJobber = clientId ? await store.findContactByJobberId(clientId) : null;
  const byEmail = !byJobber && email ? await store.findContactByEmail(email) : null;
  const contact = byJobber ?? byEmail;
  if (!contact) return null;
  await store.updateContact(contact.id, {
    is_existing_client: true,
    jobber_client_id: contact.jobber_client_id ?? clientId,
  });
  return { ...contact, is_existing_client: true, jobber_client_id: contact.jobber_client_id ?? clientId, updated_at: nowIso };
}

export function foundingEligible(contact: SafeContact | null, nowMs: number): boolean {
  if (!contact) return false;
  if (contact.kind !== "resident") return false;
  if (contact.legacy_parity_active === true) return false;
  if (contact.suppressed_at) return false;
  const day = etDateString(nowMs);
  if (!day) return false;
  return day <= FOUNDING_DEADLINE;
}

async function stageReview(
  store: V7Store,
  contact: SafeContact | null,
  jobKey: string,
  email: string | null,
  nowIso: string
): Promise<boolean> {
  return stageDraft(store, contact, email, {
    dedupeKey: `review:${jobKey}`,
    kind: "google_review",
    subject: "Your visit with Preppy Services",
    body: reviewRequestBody(),
    createdBy: "v7-jobber",
    nowIso,
    status: "draft",
  });
}

async function stageFounding(
  store: V7Store,
  contact: SafeContact | null,
  jobKey: string,
  email: string | null,
  nowIso: string,
  nowMs: number
): Promise<boolean> {
  if (!foundingEligible(contact, nowMs)) return false;
  return stageDraft(store, contact, email, {
    dedupeKey: `founding:${jobKey}`,
    kind: "founding_member",
    subject: "2027 Founding Member",
    body: foundingMemberBody(),
    createdBy: "v7-jobber",
    nowIso,
    status: "ready_for_joe",
  });
}

async function stageDraft(
  store: V7Store,
  contact: SafeContact | null,
  email: string | null,
  input: {
    dedupeKey: string;
    kind: string;
    subject: string;
    body: string;
    createdBy: string;
    nowIso: string;
    status: "draft" | "ready_for_joe";
  }
): Promise<boolean> {
  const recipient = contact?.email_normalized ?? email;
  if (!recipient) return false;
  const report = runPreflight({
    body: input.body,
    subject: input.subject,
    suppressedReason: contact?.suppressed_reason,
    suppressedCodes: contact?.suppressed_codes,
    suppressedAt: contact?.suppressed_at,
  });
  const status = outboxStatusForPreflight(input.status, report);
  if (!preflightPassed(report)) {
    for (const code of hardBlockCodes(report)) recordPreflight(store, { source: "jobber", reasonCode: code });
  }
  const saved = await store.insertOutbox(
    {
      channel: "gmail",
      recipient,
      sender: "info@preppyservices.com",
      subject: input.subject,
      body: input.body,
      status,
      preflight_report_json: report,
      created_by: input.createdBy,
      kind: input.kind,
      contact_id: contact?.id ?? null,
      source_message_id: null,
      dedupe_key: input.dedupeKey,
    },
    input.nowIso
  );
  return saved !== "duplicate" && saved !== "blocked" && saved.status === input.status;
}

function completed(status: string): boolean {
  const value = status.toLowerCase();
  return value === "completed" || value === "complete" || value === "closed" || value === "archived" || value === "requires_invoicing";
}

function serviceLine(contact: SafeContact | null): ServiceLine {
  if (contact?.kind === "storefront" || contact?.kind === "commercial") return "storefront";
  if (contact?.kind === "resident") return "balcony_glass";
  return "other";
}

const ATTRIBUTION_FIELDS = [
  "gclid",
  "fbclid",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "referrer_host",
  "lead_id",
] as const;

function attributionFrom(contact: SafeContact | null, notes: readonly string[]): JsonObject | null {
  const touch = contact?.first_touch_json;
  const nested = touch && isRecord(touch) && isRecord(touch.attribution) ? touch.attribution : {};
  const out: JsonObject = {};
  if (isRecord(touch)) {
    for (const key of ATTRIBUTION_FIELDS) {
      const top = typeof touch[key] === "string" ? touch[key] : null;
      const inner = typeof nested[key] === "string" ? nested[key] : null;
      const value = top ?? inner;
      if (typeof value !== "string" || !value) continue;
      if (key === "lead_id") {
        const leadId = parseLeadId(value);
        if (leadId) out.lead_id = leadId;
        continue;
      }
      out[key] = value;
    }
    if (touch.test === true || nested.test === true) out.test = true;
  }
  const fromNote = parseLeadSourceNotes(notes);
  if (fromNote.leadId) out.lead_id = fromNote.leadId;
  if (fromNote.utmSource) out.utm_source = fromNote.utmSource;
  if (fromNote.utmCampaign) out.utm_campaign = fromNote.utmCampaign;
  return Object.keys(out).length ? out : null;
}

async function readLeadNotes(jobber: JobberReader, clientId: string | null): Promise<string[]> {
  if (!clientId || !jobber.leadNotes) return [];
  try {
    const read = unwrapList(await jobber.leadNotes(clientId));
    return read.ok ? read.value : [];
  } catch {
    return [];
  }
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

async function skip(
  store: V7Store,
  reason: JobberSkipReason,
  topic: string | null,
  itemId: string | null,
  extra?: { status?: JobberFailure["status"]; step?: JobberTokenStep; invoiceStatus?: string; quoteStatus?: string }
): Promise<JobberProcessResult> {
  const row: JobberSkip = { reason, topic, itemId };
  if (extra?.status != null) row.status = extra.status;
  if (extra?.step) row.step = extra.step;
  if (extra?.invoiceStatus != null) row.invoiceStatus = extra.invoiceStatus;
  if (extra?.quoteStatus != null) row.quoteStatus = extra.quoteStatus;
  await recordOpsEvent(store, { source: "jobber", kind: "skip", ok: false, detail: skipDetail(row) });
  return { revenue: "skipped", review: false, founding: false, skip: row };
}

function skipDetail(row: JobberSkip): JsonObject {
  const detail: JsonObject = { reason: row.reason, topic: row.topic, itemId: row.itemId };
  if (row.status != null) detail.status = row.status;
  if (row.step) detail.step = row.step;
  if (row.invoiceStatus != null) detail.invoiceStatus = row.invoiceStatus;
  if (row.quoteStatus != null) detail.quoteStatus = row.quoteStatus;
  return detail;
}

function unwrap<T extends object>(value: T | JobberResult<T> | null | undefined): JobberResult<T> {
  if (value == null) return { ok: false, step: "graphql", status: "graphql_errors" };
  if (typeof value === "object" && "ok" in value && (value.ok === true || value.ok === false)) {
    return value as JobberResult<T>;
  }
  return { ok: true, value };
}

function unwrapList(value: string[] | JobberResult<string[]> | null | undefined): JobberResult<string[]> {
  if (Array.isArray(value)) return { ok: true, value: value.filter((item) => typeof item === "string") };
  if (value && typeof value === "object" && "ok" in value) return value;
  return { ok: false, step: "graphql", status: "graphql_errors" };
}

function unwrapId(value: string | JobberResult<string> | null | undefined): JobberResult<string> {
  if (typeof value === "string" && value.trim()) return { ok: true, value };
  if (value && typeof value === "object" && "ok" in value) return value;
  return { ok: false, step: "graphql", status: "graphql_errors" };
}

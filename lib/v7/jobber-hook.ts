import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { etDateString } from "../slotRules";
import { FOUNDING_DEADLINE, foundingMemberBody, reviewRequestBody } from "./copy";
import { recordOpsEvent } from "./ops-events";
import { preflightPassed, runPreflight } from "./preflight";
import { recordPreflight } from "./rsi-hook";
import { isRecord, type V7Store } from "./store";
import type { JsonObject, SafeContact, ServiceLine } from "./types";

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
};

export type JobberJob = {
  id: string;
  status: string;
  clientId: string | null;
  clientEmail: string | null;
  total: number | null;
};

export type JobberReader = {
  configured: boolean;
  invoice(id: string): Promise<JobberInvoice | null>;
  job(id: string): Promise<JobberJob | null>;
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
    .then(() => recordOpsEvent(deps.store, { source: "jobber", kind: "webhook", ok: true, detail: { status: 200 } }))
    .catch(() => recordOpsEvent(deps.store, { source: "jobber", kind: "webhook", ok: false, detail: { status: 500 } }));
  if (deps.waitUntil) deps.waitUntil(task);
  else await task;
  return new Response(null, { status: 200 });
}

export async function processJobberEvent(
  store: V7Store,
  jobber: JobberReader,
  body: unknown,
  nowIso: string,
  nowMs: number
): Promise<{ revenue: "inserted" | "duplicate" | "skipped"; review: boolean; founding: boolean }> {
  const event = readJobberTopic(body);
  const topic = (event.topic ?? "").toUpperCase();
  if (!event.itemId || !jobber.configured) return { revenue: "skipped", review: false, founding: false };
  if (topic.startsWith("INVOICE")) {
    const invoice = await jobber.invoice(event.itemId);
    if (!invoice || invoice.status.toLowerCase() !== "paid") return { revenue: "skipped", review: false, founding: false };
    const settled = await settlePaid(store, invoice, event.occurredAt ?? nowIso, nowIso, nowMs);
    if (settled.revenue === "duplicate") {
      recordPreflight(store, { source: "jobber", reasonCode: "duplicate_event" });
    }
    return settled;
  }
  if (topic.startsWith("JOB")) {
    const job = await jobber.job(event.itemId);
    if (!job || !completed(job.status)) return { revenue: "skipped", review: false, founding: false };
    const contact = await linkClient(store, job.clientId, job.clientEmail, nowIso);
    const review = await stageReview(store, contact, job.id, job.clientEmail, nowIso);
    const founding = await stageFounding(store, contact, job.id, job.clientEmail, nowIso, nowMs);
    return { revenue: "skipped", review, founding };
  }
  return { revenue: "skipped", review: false, founding: false };
}

async function settlePaid(
  store: V7Store,
  invoice: JobberInvoice,
  occurredAt: string,
  nowIso: string,
  nowMs: number
): Promise<{ revenue: "inserted" | "duplicate" | "skipped"; review: boolean; founding: boolean }> {
  const contact = await linkClient(store, invoice.clientId, invoice.clientEmail, nowIso);
  const attribution = attributionFrom(contact);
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
  return { revenue, review, founding };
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
  if (!preflightPassed(report)) return false;
  const saved = await store.insertOutbox(
    {
      channel: "gmail",
      recipient,
      sender: "info@preppyservices.com",
      subject: input.subject,
      body: input.body,
      status: input.status,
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

function attributionFrom(contact: SafeContact | null): JsonObject | null {
  const touch = contact?.first_touch_json;
  if (!isRecord(touch)) return null;
  const nested = isRecord(touch.attribution) ? touch.attribution : {};
  const keys = ["gclid", "fbclid", "utm_source", "utm_medium", "utm_campaign"] as const;
  const out: JsonObject = {};
  for (const key of keys) {
    const top = typeof touch[key] === "string" ? touch[key] : null;
    const inner = typeof nested[key] === "string" ? nested[key] : null;
    const value = top ?? inner;
    if (typeof value === "string" && value) out[key] = value;
  }
  return Object.keys(out).length ? out : null;
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

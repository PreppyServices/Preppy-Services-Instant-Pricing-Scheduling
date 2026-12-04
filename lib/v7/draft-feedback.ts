import { isTestAttribution } from "../leadAttribution";
import { recordOpsEvent } from "./ops-events";
import { charEditCounts } from "./rsi-hook";
import { isRecord, type V7Store } from "./store";
import type {
  DraftFeedbackAction,
  DraftFeedbackInsert,
  DraftFeedbackStat,
  DraftOutcomeInsert,
  DraftOutcomeKind,
  EditType,
  JobberVisitRow,
  JsonObject,
  MessageRow,
  OutboxRow,
  QuoteLeadRow,
  RejectReason,
  RevenueRow,
  SafeContact,
} from "./types";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NY_ZONE = "America/New_York";
const DOLLAR_RE = /\$\s*\d[\d,]*(?:\.\d+)?/g;
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;

export const REJECT_REASONS = ["wrong_intent", "wrong_price", "tone", "facts_wrong", "not_needed", "other"] as const;

export type DraftFeedbackNote = {
  outboxId: string;
  kind: string | null;
  action: DraftFeedbackAction;
  originalSubject: string;
  finalSubject: string;
  originalBody: string;
  finalBody: string;
  intent: string | null;
  templateId: string | null;
  templateVersion: string | null;
  rejectReason: RejectReason | null;
};

export type DraftMeta = {
  intent: string | null;
  templateId: string | null;
  templateVersion: string | null;
};

/** Best effort. A failed insert must not change the approve or reject result. */
export async function recordDraftFeedback(store: V7Store, note: DraftFeedbackNote): Promise<void> {
  try {
    const subjectCounts = charEditCounts(note.originalSubject, note.finalSubject);
    const bodyCounts = charEditCounts(note.originalBody, note.finalBody);
    const row: DraftFeedbackInsert = {
      outbox_id: note.outboxId,
      kind: note.kind,
      action: note.action,
      subject_changed: note.originalSubject !== note.finalSubject,
      body_changed: note.originalBody !== note.finalBody,
      original_body: note.originalBody,
      final_body: note.finalBody,
      diff: draftFeedbackDiff(note),
      chars_added: subjectCounts.added + bodyCounts.added,
      chars_removed: subjectCounts.removed + bodyCounts.removed,
      intent: shortToken(note.intent),
      template_id: shortToken(note.templateId),
      template_version: shortToken(note.templateVersion),
      reject_reason: note.action === "rejected" && isRejectReason(note.rejectReason) ? note.rejectReason : null,
      edit_type: editTypeFor(note),
    };
    await store.insertDraftFeedback(row);
  } catch (error) {
    await recordOpsEvent(store, {
      source: "ops",
      kind: "feedback_write_failed",
      ok: false,
      detail: { outbox_id: note.outboxId, status: httpStatus(error) },
    });
  }
}

export function draftFeedbackDiff(note: Pick<DraftFeedbackNote, "originalSubject" | "finalSubject" | "originalBody" | "finalBody">): string {
  const parts: string[] = [];
  if (note.originalSubject !== note.finalSubject) {
    parts.push("--- subject", "+++ subject", ...unifiedLines(note.originalSubject, note.finalSubject));
  }
  if (note.originalBody !== note.finalBody) {
    parts.push("--- body", "+++ body", ...unifiedLines(note.originalBody, note.finalBody));
  }
  return parts.join("\n");
}

/** Monday in America/New_York, once per ISO week. No draft bodies in the event. */
export async function recordWeeklyDraftFeedback(store: V7Store, nowMs: number): Promise<void> {
  try {
    const week = mondayIsoWeek(nowMs);
    if (!week) return;
    const existing = await store.listOpsEvents();
    const already = existing.some((row) => row.source === "ops" && row.kind === "draft_feedback_weekly" && weekOf(row.detail) === week);
    if (already) return;
    const until = new Date(nowMs).toISOString();
    const since = new Date(nowMs - WEEK_MS).toISOString();
    const rows = await store.listDraftFeedbackBetween(since, until);
    const outcomeRates = await outcomeRatesForWeek(store, since, until);
    await recordOpsEvent(store, {
      source: "ops",
      kind: "draft_feedback_weekly",
      ok: true,
      detail: {
        ...summarizeDraftFeedback(rows, week),
        outcome_rates_by_template: outcomeRates,
      },
    });
  } catch {
    // The health email still sends when the summary cannot be written.
  }
}

export function mondayIsoWeek(nowMs: number): string | null {
  const civil = nyCivilDate(nowMs);
  if (!civil || civil.weekday !== "Mon") return null;
  return isoWeek(civil.year, civil.month, civil.day);
}

export function summarizeDraftFeedback(rows: readonly DraftFeedbackStat[], week: string): JsonObject {
  const byAction = { approved: 0, edited: 0, rejected: 0, returned: 0 };
  const byKind: Record<string, number> = {};
  const added: number[] = [];
  const removed: number[] = [];
  for (const row of rows) {
    switch (row.action) {
      case "approved":
        byAction.approved += 1;
        break;
      case "edited":
        byAction.edited += 1;
        break;
      case "rejected":
        byAction.rejected += 1;
        break;
      case "returned":
        byAction.returned += 1;
        break;
      default: {
        const neverAction: never = row.action;
        void neverAction;
        break;
      }
    }
    if (row.kind) byKind[row.kind] = (byKind[row.kind] ?? 0) + 1;
    added.push(row.chars_added);
    removed.push(row.chars_removed);
  }
  const total = byAction.approved + byAction.edited + byAction.rejected + byAction.returned;
  return {
    week,
    by_action: byAction,
    by_kind: byKind,
    edit_rate: total === 0 ? 0 : byAction.edited / total,
    median_chars_added: median(added),
    median_chars_removed: median(removed),
  };
}

export function draftMetaFrom(row: Pick<OutboxRow, "meta_json"> | null | undefined): DraftMeta {
  const meta = row?.meta_json;
  if (!isRecord(meta)) return { intent: null, templateId: null, templateVersion: null };
  return {
    intent: typeof meta.intent === "string" ? meta.intent : null,
    templateId: typeof meta.template_id === "string" ? meta.template_id : null,
    templateVersion: typeof meta.template_version === "string" ? meta.template_version : null,
  };
}

export function isRejectReason(value: unknown): value is RejectReason {
  return typeof value === "string" && (REJECT_REASONS as readonly string[]).includes(value);
}

export function readRejectReason(body: unknown): RejectReason | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = (body as { reject_reason?: unknown }).reject_reason;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return isRejectReason(trimmed) ? trimmed : null;
}

/**
 * Price when a dollar figure changes. Facts when a URL changes.
 * Otherwise the edit distance: a small change is a typo, a mostly
 * added or removed chunk is length, a large substitution is a rewrite,
 * and the rest is tone.
 */
export function classifyDraftEdit(before: string, after: string): EditType {
  if (tokens(before, DOLLAR_RE) !== tokens(after, DOLLAR_RE)) return "price";
  if (tokens(before, URL_RE) !== tokens(after, URL_RE)) return "facts";
  const counts = charEditCounts(before, after);
  const size = counts.added + counts.removed;
  const lengthGap = Math.abs(after.length - before.length);
  if (size > 0 && lengthGap >= 40 && lengthGap / size >= 0.75) return "length";
  if (size <= 12) return "typo";
  if (size >= 100) return "rewrite";
  return "tone";
}

/** Idempotent through unique (outbox_id, outcome). A failed write does not throw. */
export async function recordDraftOutcomes(store: V7Store, visits: readonly JobberVisitRow[]): Promise<void> {
  try {
    const sent = await store.listOutboxByStatus("sent");
    const messages = await store.listMessages();
    const quotes = await store.listQuoteLeads();
    const revenue = (await store.listRevenue()).filter((row) => !isTestAttribution(row.attribution_json));
    for (const row of sent) {
      const sentMs = row.sent_at ? Date.parse(row.sent_at) : NaN;
      if (!Number.isFinite(sentMs)) continue;
      const contact = row.contact_id ? await store.getSafeContact(row.contact_id) : null;
      const replyAt = matchReply(messages, row, sentMs);
      if (replyAt) await putOutcome(store, blankOutcome(row.id, "replied", replyAt, "gmail"));
      const quote = matchQuote(quotes, contact, row.recipient, sentMs);
      if (quote) await putOutcome(store, blankOutcome(row.id, "quote_started", quote.created_at, "quote_request_exceptions"));
      const visit = matchVisit(visits, contact, row.recipient, sentMs);
      if (visit) await putOutcome(store, blankOutcome(row.id, "booked", visit.created_at, "jobber"));
      const paid = matchRevenue(revenue, contact, row.contact_id, sentMs);
      if (paid) {
        await putOutcome(store, {
          outbox_id: row.id,
          outcome: "revenue",
          amount_cents: toCents(paid.amount_usd),
          occurred_at: paid.occurred_at,
          source: paid.source,
        });
      }
    }
  } catch (error) {
    await recordOpsEvent(store, {
      source: "ops",
      kind: "outcome_write_failed",
      ok: false,
      detail: { status: httpStatus(error) },
    });
  }
}

export function summarizeOutcomeRates(
  sent: readonly { id: string; templateId: string | null; sentAt: string | null }[],
  outcomes: readonly { outboxId: string; outcome: DraftOutcomeKind; occurredAt: string; templateId: string | null }[],
  sinceIso: string,
  untilIso: string
): JsonObject {
  const since = Date.parse(sinceIso);
  const until = Date.parse(untilIso);
  const rates: Record<string, { sent: number; replied: number; quote_started: number; booked: number; revenue: number }> = {};
  const bucket = (templateId: string | null) => {
    const key = templateKey(templateId);
    const current = rates[key] ?? { sent: 0, replied: 0, quote_started: 0, booked: 0, revenue: 0 };
    rates[key] = current;
    return current;
  };
  if (!Number.isFinite(since) || !Number.isFinite(until)) return rates;
  for (const row of sent) {
    const at = row.sentAt ? Date.parse(row.sentAt) : NaN;
    if (!Number.isFinite(at) || at < since || at >= until) continue;
    bucket(row.templateId).sent += 1;
  }
  for (const row of outcomes) {
    const at = Date.parse(row.occurredAt);
    if (!Number.isFinite(at) || at < since || at >= until) continue;
    const current = bucket(row.templateId);
    switch (row.outcome) {
      case "replied":
        current.replied += 1;
        break;
      case "quote_started":
        current.quote_started += 1;
        break;
      case "booked":
        current.booked += 1;
        break;
      case "revenue":
        current.revenue += 1;
        break;
      default: {
        const neverOutcome: never = row.outcome;
        void neverOutcome;
        break;
      }
    }
  }
  return rates;
}

function unifiedLines(before: string, after: string): string[] {
  const left = before.split(/\r?\n/);
  const right = after.split(/\r?\n/);
  const n = left.length;
  const m = right.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    const next = dp[i + 1] ?? [];
    const curr = dp[i] ?? [];
    for (let j = m - 1; j >= 0; j -= 1) {
      curr[j] = left[i] === right[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, curr[j + 1] ?? 0);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (left[i] === right[j]) {
      out.push(` ${left[i] ?? ""}`);
      i += 1;
      j += 1;
      continue;
    }
    const down = dp[i + 1]?.[j] ?? 0;
    const rightScore = dp[i]?.[j + 1] ?? 0;
    if (down >= rightScore) {
      out.push(`-${left[i] ?? ""}`);
      i += 1;
    } else {
      out.push(`+${right[j] ?? ""}`);
      j += 1;
    }
  }
  while (i < n) {
    out.push(`-${left[i] ?? ""}`);
    i += 1;
  }
  while (j < m) {
    out.push(`+${right[j] ?? ""}`);
    j += 1;
  }
  return out;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1];
  const right = sorted[mid];
  if (left == null || right == null) return null;
  return (left + right) / 2;
}

function httpStatus(error: unknown): number {
  if (!error || typeof error !== "object" || !("status" in error)) return 0;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" && Number.isFinite(status) ? status : 0;
}

function weekOf(detail: JsonObject | null | undefined): string | null {
  if (!isRecord(detail)) return null;
  return typeof detail.week === "string" ? detail.week : null;
}

function nyCivilDate(nowMs: number): { year: number; month: number; day: number; weekday: string } | null {
  if (!Number.isFinite(nowMs)) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NY_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(new Date(nowMs));
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const year = Number(read("year"));
  const month = Number(read("month"));
  const day = Number(read("day"));
  const weekday = read("weekday");
  if (!year || !month || !day || !weekday) return null;
  return { year, month, day, weekday };
}

function isoWeek(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const isoYear = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

function editTypeFor(note: DraftFeedbackNote): EditType | null {
  if (note.action !== "edited") return null;
  const before = `${note.originalSubject}\n${note.originalBody}`;
  const after = `${note.finalSubject}\n${note.finalBody}`;
  if (before === after) return null;
  return classifyDraftEdit(before, after);
}

function shortToken(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 120) return null;
  return trimmed;
}

function tokens(text: string, pattern: RegExp): string {
  pattern.lastIndex = 0;
  const found = text.match(pattern) ?? [];
  return found.map((item) => item.replace(/\s+/g, "").toLowerCase()).sort().join("|");
}

async function putOutcome(store: V7Store, row: DraftOutcomeInsert): Promise<void> {
  await store.insertDraftOutcome(row);
}

function blankOutcome(outboxId: string, outcome: DraftOutcomeKind, occurredAt: string, source: string): DraftOutcomeInsert {
  return { outbox_id: outboxId, outcome, amount_cents: null, occurred_at: occurredAt, source };
}

function toCents(amountUsd: number | null): number | null {
  if (amountUsd == null || !Number.isFinite(amountUsd)) return null;
  return Math.round(amountUsd * 100);
}

function matchReply(messages: readonly MessageRow[], row: OutboxRow, sentMs: number): string | null {
  const sourceId = row.source_message_id;
  if (!sourceId) return null;
  const source = messages.find((message) => message.channel === "gmail" && message.provider_message_id === sourceId);
  const thread = source?.thread_key;
  if (!thread) return null;
  let best: string | null = null;
  let bestMs = Number.POSITIVE_INFINITY;
  for (const message of messages) {
    if (message.channel !== "gmail" || message.direction !== "inbound") continue;
    if (message.thread_key !== thread) continue;
    if (message.provider_message_id === sourceId) continue;
    const at = Date.parse(message.received_at);
    if (!Number.isFinite(at) || at <= sentMs || at >= bestMs) continue;
    bestMs = at;
    best = message.received_at;
  }
  return best;
}

function matchQuote(quotes: readonly QuoteLeadRow[], contact: SafeContact | null, recipient: string, sentMs: number): QuoteLeadRow | null {
  let best: QuoteLeadRow | null = null;
  let bestMs = Number.POSITIVE_INFINITY;
  for (const quote of quotes) {
    const at = Date.parse(quote.created_at);
    if (!Number.isFinite(at) || at <= sentMs || at >= bestMs) continue;
    if (!quoteMatchesContact(quote, contact, recipient)) continue;
    bestMs = at;
    best = quote;
  }
  return best;
}

function quoteMatchesContact(quote: QuoteLeadRow, contact: SafeContact | null, recipient: string): boolean {
  const emails = new Set<string>();
  if (contact?.email_normalized) emails.add(contact.email_normalized.trim().toLowerCase());
  if (recipient.includes("@")) emails.add(recipient.trim().toLowerCase());
  for (const value of [quote.contact_normalized, quote.contact_value]) {
    if (typeof value === "string" && value.includes("@") && emails.has(value.trim().toLowerCase())) return true;
  }
  if (!quote.lead_id || !contact) return false;
  if (contact.first_quote_request_id && contact.first_quote_request_id === quote.lead_id) return true;
  const touch = contact.first_touch_json;
  return isRecord(touch) && touch.lead_id === quote.lead_id;
}

function matchVisit(visits: readonly JobberVisitRow[], contact: SafeContact | null, recipient: string, sentMs: number): JobberVisitRow | null {
  let best: JobberVisitRow | null = null;
  let bestMs = Number.POSITIVE_INFINITY;
  const email = contact?.email_normalized?.trim().toLowerCase() ?? "";
  const recipientEmail = recipient.includes("@") ? recipient.trim().toLowerCase() : "";
  for (const visit of visits) {
    const at = Date.parse(visit.created_at);
    if (!Number.isFinite(at) || at <= sentMs || at >= bestMs) continue;
    const visitEmail = visit.email?.trim().toLowerCase() ?? "";
    const clientMatch = !!contact?.jobber_client_id && visit.client_id === contact.jobber_client_id;
    const emailMatch = !!visitEmail && (visitEmail === email || visitEmail === recipientEmail);
    if (!clientMatch && !emailMatch) continue;
    bestMs = at;
    best = visit;
  }
  return best;
}

function matchRevenue(rows: readonly RevenueRow[], contact: SafeContact | null, contactId: string | null, sentMs: number): RevenueRow | null {
  let best: RevenueRow | null = null;
  let bestMs = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    if (isTestAttribution(row.attribution_json)) continue;
    const at = Date.parse(row.occurred_at);
    if (!Number.isFinite(at) || at <= sentMs || at >= bestMs) continue;
    const sameContact = !!contactId && row.contact_id === contactId;
    const sameClient = !!contact?.jobber_client_id && row.jobber_client_id === contact.jobber_client_id;
    if (!sameContact && !sameClient) continue;
    bestMs = at;
    best = row;
  }
  return best;
}

async function outcomeRatesForWeek(store: V7Store, sinceIso: string, untilIso: string): Promise<JsonObject> {
  try {
    const sent = await store.listOutboxByStatus("sent");
    const outcomes = await store.listDraftOutcomes();
    const templates = new Map(sent.map((row) => [row.id, draftMetaFrom(row).templateId]));
    return summarizeOutcomeRates(
      sent.map((row) => ({ id: row.id, templateId: draftMetaFrom(row).templateId, sentAt: row.sent_at })),
      outcomes.map((row) => ({
        outboxId: row.outbox_id,
        outcome: row.outcome,
        occurredAt: row.occurred_at,
        templateId: templates.get(row.outbox_id) ?? null,
      })),
      sinceIso,
      untilIso
    );
  } catch {
    return {};
  }
}

function templateKey(templateId: string | null): string {
  if (!templateId) return "unknown";
  const trimmed = templateId.trim();
  if (!/^[a-z0-9._]{1,80}$/i.test(trimmed)) return "unknown";
  return trimmed;
}

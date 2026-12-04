import { HEALTH_RECIPIENT, HEALTH_SENDER, lockHealthRecipient } from "./health-report";
import { recordOpsEvent, type OpsEventRow } from "./ops-events";
import type { V7Store } from "./store";
import type { MessageRow, OutboxRow } from "./types";

export type AlertMailClient = {
  configured: boolean;
  send(input: { from: string; to: string; subject: string; body: string }): Promise<{ id: string }>;
};

export type SpeedToLeadResult = {
  sent: number;
  held: number;
  newDrafts: number;
  alarms: number;
};

const NY = "America/New_York";
const DESK_URL = "https://quote.preppyservices.com/ops";
const BUSINESS_PHONE = "305-414-0305";
const ALARM_MS = 30 * 60 * 1000;
const WEEKDAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const LONG_NUMBER = /\+?\d[\d\s().-]{8,}\d/g;
const STREET = /\d+\s+\S+\s+(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Way|Lane|Ln)\b/gi;
const DASH = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212-]/g;

type NyClock = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: string;
};

/** Monday to Friday 8:30 to 6:30, Saturday 9:30 to 3:30, never Sunday. America/New_York. */
export function alertWindowOpen(nowMs: number): boolean {
  const clock = nyClock(nowMs);
  const minutes = clock.hour * 60 + clock.minute;
  if (clock.weekday === "Sat") return minutes >= 9 * 60 + 30 && minutes <= 15 * 60 + 30;
  if (!WEEKDAYS.has(clock.weekday)) return false;
  return minutes >= 8 * 60 + 30 && minutes <= 18 * 60 + 30;
}

/**
 * One pass over ready drafts. New drafts share a single email.
 * Overdue drafts share a single alarm. Outside the window, nothing is sent.
 * At the next open, held work goes out as one catch up email.
 */
export async function runSpeedToLead(
  store: V7Store,
  gmail: AlertMailClient | null | undefined,
  nowMs: number
): Promise<SpeedToLeadResult> {
  const pending = await store.listOutboxByStatus("ready_for_joe");
  const events = await store.listOpsEvents();
  const announced = alertedIds(events, "new_draft");
  const alarmed = alertedIds(events, "queue_alarm");
  const freshNew = pending.filter((row) => !announced.has(row.id));
  const freshAlarms = pending.filter((row) => !alarmed.has(row.id) && waited(row, nowMs) >= ALARM_MS);
  const waiting = new Set<string>();
  for (const row of freshNew) waiting.add(row.id);
  for (const row of freshAlarms) waiting.add(row.id);
  const quiet: SpeedToLeadResult = { sent: 0, held: waiting.size, newDrafts: freshNew.length, alarms: freshAlarms.length };
  if (waiting.size === 0) return { ...quiet, held: 0 };
  if (!alertWindowOpen(nowMs) || !gmail?.configured) {
    if (alertWindowOpen(nowMs)) {
      await recordOpsEvent(store, { source: "alerts", kind: "error", ok: false, detail: { status: 503 } });
    }
    return quiet;
  }
  const messages = await store.listMessages();
  const labels = await customerLabels(store, pending);
  const openAt = windowStartMs(nowMs);
  const catchup = freshNew.some((row) => readyMs(row) < openAt) || freshAlarms.some((row) => readyMs(row) + ALARM_MS <= openAt);
  if (catchup) {
    const body = catchupBody(pending, freshNew, freshAlarms, labels, messages, nowMs);
    const sent = await deliver(store, gmail, "Drafts waiting for Joe", body);
    if (!sent) return quiet;
    await markDrafts(store, "new_draft", freshNew);
    await markDrafts(store, "queue_alarm", freshAlarms);
    return { sent: 1, held: 0, newDrafts: freshNew.length, alarms: freshAlarms.length };
  }
  let sent = 0;
  if (freshNew.length > 0) {
    const subject = freshNew.length === 1 ? "New draft for Joe" : "New drafts for Joe";
    const ok = await deliver(store, gmail, subject, newDraftBody(freshNew, labels, messages, nowMs));
    if (!ok) return { sent, held: 0, newDrafts: freshNew.length, alarms: freshAlarms.length };
    await markDrafts(store, "new_draft", freshNew);
    sent += 1;
  }
  if (freshAlarms.length > 0) {
    const ok = await deliver(store, gmail, "Drafts waiting for Joe", alarmBody(freshAlarms, nowMs));
    if (!ok) return { sent, held: 0, newDrafts: freshNew.length, alarms: freshAlarms.length };
    await markDrafts(store, "queue_alarm", freshAlarms);
    sent += 1;
  }
  return { sent, held: 0, newDrafts: freshNew.length, alarms: freshAlarms.length };
}

async function deliver(store: V7Store, gmail: AlertMailClient, subject: string, body: string): Promise<boolean> {
  const to = lockHealthRecipient();
  if (to !== HEALTH_RECIPIENT) {
    await recordOpsEvent(store, { source: "alerts", kind: "error", ok: false, detail: { status: 400 } });
    return false;
  }
  try {
    await gmail.send({ from: HEALTH_SENDER, to, subject, body });
    return true;
  } catch {
    await recordOpsEvent(store, { source: "alerts", kind: "error", ok: false, detail: { status: 502 } });
    return false;
  }
}

async function markDrafts(store: V7Store, kind: "new_draft" | "queue_alarm", rows: readonly OutboxRow[]): Promise<void> {
  for (const row of rows) {
    await recordOpsEvent(store, { source: "alerts", kind, ok: true, detail: { outboxId: row.id } });
  }
}

function alertedIds(events: readonly OpsEventRow[], kind: "new_draft" | "queue_alarm"): Set<string> {
  const ids = new Set<string>();
  for (const event of events) {
    if (event.source !== "alerts" || event.kind !== kind || event.ok !== true) continue;
    const outboxId = event.detail.outboxId;
    if (typeof outboxId === "string" && outboxId) ids.add(outboxId);
  }
  return ids;
}

async function customerLabels(store: V7Store, rows: readonly OutboxRow[]): Promise<Map<string, string>> {
  const ids = rows.map((row) => row.contact_id).filter((id): id is string => typeof id === "string" && id.length > 0);
  const contacts = await store.listSafeContacts(ids);
  const labels = new Map<string, string>();
  for (const contact of contacts) labels.set(contact.id, customerLabel(contact.display_name));
  return labels;
}

function newDraftBody(
  rows: readonly OutboxRow[],
  labels: ReadonlyMap<string, string>,
  messages: readonly MessageRow[],
  nowMs: number
): string {
  const intro = rows.length === 1 ? "A draft is ready for you." : `${rows.length} drafts are ready for you.`;
  const cards = rows.map((row) => draftCard(row, labels, messages, nowMs));
  return [intro, "", ...cards.flatMap((card) => [card, ""]), `Desk: ${DESK_URL}`].join("\n");
}

function alarmBody(rows: readonly OutboxRow[], nowMs: number): string {
  return [waitSentence(rows.length), `Oldest wait: ${waitPhrase(oldestReady(rows), nowMs)}.`, `Desk: ${DESK_URL}`].join("\n");
}

function catchupBody(
  waiting: readonly OutboxRow[],
  freshNew: readonly OutboxRow[],
  freshAlarms: readonly OutboxRow[],
  labels: ReadonlyMap<string, string>,
  messages: readonly MessageRow[],
  nowMs: number
): string {
  const noun = waiting.length === 1 ? "1 draft is" : `${waiting.length} drafts are`;
  const lines = [`Catch up. ${noun} still waiting.`, ""];
  for (const row of freshNew) {
    lines.push(draftCard(row, labels, messages, nowMs), "");
  }
  if (freshAlarms.length > 0) {
    lines.push(waitSentence(freshAlarms.length), `Oldest wait: ${waitPhrase(oldestReady(freshAlarms), nowMs)}.`);
  }
  lines.push(`Desk: ${DESK_URL}`);
  return lines.join("\n");
}

function draftCard(
  row: OutboxRow,
  labels: ReadonlyMap<string, string>,
  messages: readonly MessageRow[],
  nowMs: number
): string {
  const name = row.contact_id ? labels.get(row.contact_id) ?? "a customer" : "a customer";
  return [
    `Kind: ${kindLabel(row.kind)}`,
    `Customer: ${name}`,
    `Subject: ${subjectLabel(row.subject)}`,
    `Inbound: ${agePhrase(inboundMs(messages, row), nowMs)}`,
  ].join("\n");
}

function waitSentence(count: number): string {
  if (count === 1) return "1 draft has waited 30 minutes or more.";
  return `${count} drafts have waited 30 minutes or more.`;
}

function inboundMs(messages: readonly MessageRow[], row: OutboxRow): number {
  let best: number | null = null;
  for (const message of messages) {
    const bySource = !!row.source_message_id && message.provider_message_id === row.source_message_id;
    const byOutbox = message.outbox_id === row.id;
    if (!bySource && !byOutbox) continue;
    if (!bySource && message.direction !== "inbound") continue;
    const ms = Date.parse(message.received_at);
    if (!Number.isFinite(ms)) continue;
    if (best == null || ms < best) best = ms;
  }
  return best ?? readyMs(row);
}

function customerLabel(displayName: string | null | undefined): string {
  const token = (displayName ?? "").trim().split(/\s+/)[0] ?? "";
  if (!/^[A-Za-z][A-Za-z']*$/.test(token)) return "a customer";
  return token;
}

function kindLabel(kind: string | null): string {
  return safeLine(kind) || "draft";
}

function subjectLabel(subject: string | null): string {
  return safeLine(subject) || "No subject";
}

function safeLine(value: string | null | undefined): string {
  const raw = (value ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const pieces = raw.split(BUSINESS_PHONE);
  const cleaned = pieces
    .map((piece) => piece.replace(EMAIL, "").replace(LONG_NUMBER, "").replace(STREET, "").replace(DASH, " "))
    .join(BUSINESS_PHONE);
  return cleaned.replace(/\s+/g, " ").trim();
}

function readyMs(row: OutboxRow): number {
  const ms = Date.parse(row.created_at);
  return Number.isFinite(ms) ? ms : 0;
}

function waited(row: OutboxRow, nowMs: number): number {
  return Math.max(0, nowMs - readyMs(row));
}

function oldestReady(rows: readonly OutboxRow[]): number {
  let oldest = Number.POSITIVE_INFINITY;
  for (const row of rows) oldest = Math.min(oldest, readyMs(row));
  return oldest;
}

function elapsedMinutes(fromMs: number, nowMs: number): number {
  if (!Number.isFinite(fromMs)) return 0;
  return Math.max(0, Math.floor((nowMs - fromMs) / 60_000));
}

function waitPhrase(fromMs: number, nowMs: number): string {
  const minutes = elapsedMinutes(fromMs, nowMs);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rem = minutes % 60;
  const parts: string[] = [];
  if (days === 1) parts.push("1 day");
  else if (days > 1) parts.push(`${days} days`);
  if (hours === 1) parts.push("1 hour");
  else if (hours > 1) parts.push(`${hours} hours`);
  if (rem === 1) parts.push("1 minute");
  else if (rem > 1) parts.push(`${rem} minutes`);
  if (parts.length === 0) return "less than a minute";
  return parts.join(" ");
}

function agePhrase(fromMs: number, nowMs: number): string {
  const phrase = waitPhrase(fromMs, nowMs);
  if (phrase === "less than a minute") return "less than a minute ago";
  return `${phrase} ago`;
}

function windowStartMs(nowMs: number): number {
  const clock = nyClock(nowMs);
  const start = clock.weekday === "Sat" ? 9 * 60 + 30 : 8 * 60 + 30;
  return nyLocalToUtc(clock.year, clock.month, clock.day, start);
}

function nyClock(nowMs: number): NyClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NY,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(nowMs));
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: map.hour === "24" ? 0 : Number(map.hour),
    minute: Number(map.minute),
    weekday: map.weekday ?? "",
  };
}

function nyLocalToUtc(year: number, month: number, day: number, minutes: number): number {
  let cursor = Date.UTC(year, month - 1, day, 5, 0, 0) + minutes * 60_000;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const shown = nyClock(cursor);
    const shownDay = shown.year * 10000 + shown.month * 100 + shown.day;
    const wantedDay = year * 10000 + month * 100 + day;
    const dayDelta = shownDay === wantedDay ? 0 : shownDay < wantedDay ? 1 : -1;
    const minDelta = shown.hour * 60 + shown.minute - minutes;
    if (dayDelta === 0 && minDelta === 0) return cursor;
    cursor += dayDelta * 86_400_000 - minDelta * 60_000;
  }
  return cursor;
}

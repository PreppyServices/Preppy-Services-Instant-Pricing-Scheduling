import { GMAIL_CURSOR_KEY, readHistoryCursor, readHistoryState } from "./gmail-hook";
import { jobberConnectionLabel, jobberIsConnected, type JobberClientEnv } from "./jobber-client";
import { isRecord, JOBBER_OAUTH_FACT, type V7Store } from "./store";
import type { MessageRow } from "./types";

export const HEALTH_RECIPIENT = "josephlanigan@gmail.com";
export const HEALTH_SENDER = "info@preppyservices.com";

const DAY_MS = 24 * 60 * 60 * 1000;

export function lockHealthRecipient(requested?: string | null): string {
  if (requested == null || requested.trim() === "") return HEALTH_RECIPIENT;
  if (requested.trim().toLowerCase() !== HEALTH_RECIPIENT) {
    throw new Error("health_recipient_locked");
  }
  return HEALTH_RECIPIENT;
}

export function watchDaysLeft(expiration: string | null | undefined, nowMs: number): number | null {
  if (!expiration) return null;
  const numeric = Number(expiration);
  const exp = Number.isFinite(numeric) && numeric > 1_000_000_000_000 ? numeric : Date.parse(expiration);
  if (!Number.isFinite(exp)) return null;
  return (exp - nowMs) / DAY_MS;
}

export function watchNeedsAlert(daysLeft: number | null): boolean {
  return daysLeft == null || daysLeft < 2;
}

export function renderHealthReport(input: {
  lastOk: Record<string, string | null>;
  failures: number;
  daysLeft: number | null;
  approved: number;
  sent: number;
  unhandled: number;
  jobberConnected?: boolean;
}): string {
  const days = input.daysLeft == null ? "missing" : input.daysLeft.toFixed(1);
  const watch = watchNeedsAlert(input.daysLeft)
    ? `Gmail watch alert: renew the watch. Days left: ${days}`
    : `Gmail watch days left: ${days}`;
  const lines = ["Preppy ops health"];
  for (const [source, at] of Object.entries(input.lastOk)) {
    lines.push(`Last OK ${source}: ${at ?? "none"}`);
  }
  lines.push(`Failures in the last 24 hours: ${input.failures}`);
  lines.push(watch);
  lines.push(`Outbox approved: ${input.approved}`);
  lines.push(`Outbox sent: ${input.sent}`);
  lines.push(`Unhandled human replies: ${input.unhandled}`);
  lines.push(jobberConnectionLabel(input.jobberConnected === true));
  return lines.join("\n");
}

export function isUnhandledHumanReply(row: MessageRow): boolean {
  if (row.direction !== "inbound" || row.is_real_human !== true || row.handled_at) return false;
  if (isRecord(row.parser_json) && row.parser_json.type === "followup_clock") return false;
  return true;
}

export async function collectHealthReport(store: V7Store, nowMs: number, env?: JobberClientEnv): Promise<{
  text: string;
  daysLeft: number | null;
  alert: boolean;
  unhandled: number;
  jobberConnected: boolean;
}> {
  const since = new Date(nowMs - DAY_MS).toISOString();
  const events = await store.listOpsEvents(since);
  const lastOk: Record<string, string | null> = {};
  let failures = 0;
  for (const event of events) {
    if (!event.ok) failures += 1;
    if (event.ok && (!lastOk[event.source] || (lastOk[event.source] ?? "") < event.created_at)) {
      lastOk[event.source] = event.created_at;
    }
  }
  const state = await readHistoryState(store);
  const cursor = readHistoryCursor(state) ?? state[GMAIL_CURSOR_KEY] ?? null;
  const daysLeft = watchDaysLeft(cursor?.expiration, nowMs);
  const approved = (await store.listOutboxByStatus("approved")).length;
  const sent = (await store.listOutboxByStatus("sent")).length;
  const unhandled = (await store.listMessages()).filter(isUnhandledHumanReply).length;
  const jobberConnected = jobberIsConnected(env ?? {}, await store.getFact(JOBBER_OAUTH_FACT));
  return {
    text: renderHealthReport({ lastOk, failures, daysLeft, approved, sent, unhandled, jobberConnected }),
    daysLeft,
    alert: watchNeedsAlert(daysLeft),
    unhandled,
    jobberConnected,
  };
}

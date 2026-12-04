import { recordOpsEvent } from "./ops-events";
import { charEditCounts } from "./rsi-hook";
import { isRecord, type V7Store } from "./store";
import type { DraftFeedbackAction, DraftFeedbackInsert, DraftFeedbackStat, JsonObject } from "./types";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NY_ZONE = "America/New_York";

export type DraftFeedbackNote = {
  outboxId: string;
  kind: string | null;
  action: DraftFeedbackAction;
  originalSubject: string;
  finalSubject: string;
  originalBody: string;
  finalBody: string;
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
    await recordOpsEvent(store, {
      source: "ops",
      kind: "draft_feedback_weekly",
      ok: true,
      detail: summarizeDraftFeedback(rows, week),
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

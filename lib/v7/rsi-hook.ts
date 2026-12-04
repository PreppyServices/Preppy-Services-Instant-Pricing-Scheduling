import type { ExceptionInsert, V7Store } from "./store";
import type { JsonObject } from "./types";

const BUSINESS_PHONES = ["305-414-0305", "305.414.0305"];
const BUSINESS_TOKEN = "\u0000BUSINESS_PHONE\u0000";
const EMAIL_RE = /\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?<!\w)(?:\+\d{1,3}[\s.\-]?)?(?:\(\d{3}\)|\d{3})[\s.\-]?\d{3}[\s.\-]?\d{4}(?!\d)/g;
const UNIT_RE = /\b(?:unit|apt|apartment|suite|ste)\s*#?\s*[A-Za-z0-9]{1,8}\b|#\d{2,5}[A-Za-z]?\b/gi;
const SECRET_RES = [
  /\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\b/g,
  /\bsk_(?:live|test)_[A-Za-z0-9]+\b/g,
  /\bya29\.[A-Za-z0-9._\-]+\b/g,
  /\bBearer\s+[A-Za-z0-9._\-]+=*/gi,
  /\b(?:api[_-]?key|password|secret|token|service_role)\b\s*[:=]\s*\S+/gi,
  /\bAKIA[0-9A-Z]{16}\b/g,
];
const SIGNOFF_RE = /^(thanks|thank you|best|sincerely|regards|cheers|warmly|talk soon)\b/i;

const rsiPending = new Set<Promise<void>>();

function resetPattern(pattern: RegExp): void {
  pattern.lastIndex = 0;
}

export function scrubRsiText(text: string): string {
  resetPattern(EMAIL_RE);
  resetPattern(PHONE_RE);
  resetPattern(UNIT_RE);
  for (const pattern of SECRET_RES) resetPattern(pattern);
  let protectedText = text;
  for (const phone of BUSINESS_PHONES) {
    protectedText = protectedText.split(phone).join(BUSINESS_TOKEN);
  }
  for (const pattern of SECRET_RES) {
    protectedText = protectedText.replace(pattern, "[secret]");
  }
  protectedText = protectedText.replace(EMAIL_RE, "[email]");
  protectedText = protectedText.replace(PHONE_RE, (match) => {
    const digits = match.replace(/\D/g, "");
    const tail = digits.length >= 10 ? digits.slice(-10) : digits;
    return tail === "3054140305" ? BUSINESS_TOKEN : "[phone]";
  });
  protectedText = protectedText.replace(UNIT_RE, "[unit]");
  return protectedText.split(BUSINESS_TOKEN).join("305-414-0305");
}

export function hasBannedDash(text: string): boolean {
  return text.includes("\u2014") || text.includes("\u2013") || text.includes("--");
}

export function hasSignoff(text: string): boolean {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const last = lines[lines.length - 1] ?? "";
  return SIGNOFF_RE.test(last);
}

export function signoffFlag(before: string, after: string): "added" | "removed" | "unchanged" {
  const beforeFlag = hasSignoff(before);
  const afterFlag = hasSignoff(after);
  if (afterFlag && !beforeFlag) return "added";
  if (beforeFlag && !afterFlag) return "removed";
  return "unchanged";
}

export function charEditCounts(before: string, after: string): { added: number; removed: number; changed: number } {
  const left = before.length > 4000 ? before.slice(0, 4000) : before;
  const right = after.length > 4000 ? after.slice(0, 4000) : after;
  const cols = right.length + 1;
  let prev = new Array<number>(cols).fill(0);
  let curr = new Array<number>(cols).fill(0);
  for (let i = 1; i <= left.length; i += 1) {
    curr[0] = 0;
    for (let j = 1; j <= right.length; j += 1) {
      curr[j] = left[i - 1] === right[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1]);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  const lcs = prev[right.length] ?? 0;
  const removed = left.length - lcs;
  const added = right.length - lcs;
  return { added, removed, changed: added + removed };
}

export function compactDiff(before: string, after: string): string {
  const left = before.split(/\r?\n/);
  const right = after.split(/\r?\n/);
  const lines: string[] = [];
  const max = Math.max(left.length, right.length);
  for (let index = 0; index < max && lines.length < 12; index += 1) {
    const from = left[index];
    const to = right[index];
    if ((from ?? "") === (to ?? "")) continue;
    if (from != null) lines.push(`- ${from}`);
    if (to != null) lines.push(`+ ${to}`);
  }
  return scrubRsiText(lines.join("\n")).slice(0, 480);
}

export type DraftEditSummary = {
  template: string | null;
  charsChanged: number;
  charsAdded: number;
  charsRemoved: number;
  dashFlag: boolean;
  signoffFlag: "added" | "removed" | "unchanged";
  diffSnippet: string;
};

export function summarizeDraftEdit(before: string, after: string, template: string | null): DraftEditSummary {
  const counts = charEditCounts(before, after);
  return {
    template,
    charsChanged: counts.changed,
    charsAdded: counts.added,
    charsRemoved: counts.removed,
    dashFlag: hasBannedDash(after),
    signoffFlag: signoffFlag(before, after),
    diffSnippet: compactDiff(before, after),
  };
}

export function recordRsiException(store: V7Store | null | undefined, row: ExceptionInsert): void {
  try {
    if (!store || typeof store.insertException !== "function") return;
    const pending = Promise.resolve()
      .then(() => store.insertException(row))
      .then(() => undefined)
      .catch(() => undefined);
    rsiPending.add(pending);
    void pending.finally(() => {
      rsiPending.delete(pending);
    });
  } catch {
    // RSI logging never blocks or throws into the caller.
  }
}

export async function flushRsi(): Promise<void> {
  while (rsiPending.size > 0) {
    await Promise.all([...rsiPending]);
  }
}

export function recordDraftEdit(
  store: V7Store | null | undefined,
  input: { outboxId: string; template: string | null; before: string; after: string }
): void {
  try {
    const summary = summarizeDraftEdit(input.before, input.after, input.template);
    const detail: JsonObject = {
      outbox_id: input.outboxId,
      template: summary.template,
      chars_changed: summary.charsChanged,
      chars_added: summary.charsAdded,
      chars_removed: summary.charsRemoved,
      dash_flag: summary.dashFlag,
      signoff_flag: summary.signoffFlag,
      diff_snippet: summary.diffSnippet,
    };
    recordRsiException(store, {
      category: "rsi_draft_edit",
      severity: "info",
      reason_code: "draft_edit",
      source: "ops_approve",
      detail_json: detail,
    });
  } catch {
    // A bad diff still must not fail approve.
  }
}

export function recordPreflight(
  store: V7Store | null | undefined,
  input: { source: string; reasonCode: string; outboxId?: string | null }
): void {
  const detail: JsonObject = {};
  if (input.outboxId) detail.outbox_id = input.outboxId;
  recordRsiException(store, {
    category: "rsi_preflight",
    severity: "info",
    reason_code: scrubRsiText(input.reasonCode).slice(0, 80),
    source: input.source,
    detail_json: detail,
  });
}

export function recordLockout(store: V7Store | null | undefined): void {
  recordRsiException(store, {
    category: "login_lockout",
    severity: "info",
    reason_code: "login_lockout",
    source: "ops_login",
    detail_json: { window_minutes: 15, attempt_limit: 5 },
  });
}

export function mapGuardCode(code: string): string {
  if (code === "suppressed" || code === "contact_suppressed") return "suppression_block";
  return code;
}

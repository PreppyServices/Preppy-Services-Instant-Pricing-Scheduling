import { normalizeEmail, sha256Hex } from "./hashes";
import type { V7Store } from "./store";

export const SENDING_ENABLED_AT = "ops.sending_enabled_at";
export const DAILY_SEND_CAP = 25;
export const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

const NY = "America/New_York";

export type ApprovalWindow = "ok" | "missing_flip" | "before_flip" | "expired" | "missing_approval";

export type SendClaimBounds = {
  notBeforeIso: string;
  withinFromIso: string;
};

export function approvalHash(input: {
  recipient: string;
  sender: string | null;
  subject: string | null;
  body: string;
}): string {
  const canonical = [
    normalizeEmail(input.recipient),
    normalizeEmail(input.sender ?? ""),
    (input.subject ?? "").replace(/\r\n/g, "\n").trim(),
    input.body.replace(/\r\n/g, "\n"),
  ].join("\n");
  return sha256Hex(canonical);
}

export function approvalSendWindow(input: {
  approvedAt: string | null;
  enabledAt: string | null;
  nowMs: number;
}): ApprovalWindow {
  if (!input.approvedAt) return "missing_approval";
  const approvedMs = Date.parse(input.approvedAt);
  if (!Number.isFinite(approvedMs)) return "missing_approval";
  if (!input.enabledAt) return "missing_flip";
  const enabledMs = Date.parse(input.enabledAt);
  if (!Number.isFinite(enabledMs)) return "missing_flip";
  if (!(approvedMs > enabledMs)) return "before_flip";
  if (input.nowMs - approvedMs > APPROVAL_TTL_MS) return "expired";
  return "ok";
}

export function nyDayWindow(nowMs: number): { startIso: string; endIso: string; day: string } {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: NY,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(nowMs));
  return { day, startIso: nyMidnightUtc(day), endIso: nyMidnightUtc(addDays(day, 1)) };
}

/** Building access and the insurance flag are rechecked at send time. */
export async function sendBlockReason(store: V7Store, row: { contact_id: string | null }): Promise<string | null> {
  const insurance = await store.getFact("insurance.eligible");
  if (insurance === false) return "not_eligible";
  if (!row.contact_id) return null;
  const contact = await store.getSafeContact(row.contact_id);
  if (!contact) return null;
  if (contact.suppressed_at) return "not_eligible";
  if (!contact.building_id) return null;
  const building = await store.getBuilding(contact.building_id);
  if (!building || building.vendor_status !== "approved") return "not_eligible";
  return null;
}

/** Writes the flip timestamp only when sending is already on. Never turns sending on. */
export async function recordSendingEnabledAt(store: V7Store, nowIso: string): Promise<void> {
  if (!(await store.sendingEnabled())) return;
  const existing = await store.getFact(SENDING_ENABLED_AT);
  if (typeof existing === "string" && existing.trim() && Number.isFinite(Date.parse(existing))) return;
  await store.upsertUnlockedFact(SENDING_ENABLED_AT, "ops", nowIso, "v7 sending flip");
}

function addDays(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

function nyMidnightUtc(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  let cursor = Date.UTC(year, month - 1, date, 5, 0, 0);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: NY,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(cursor));
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== "literal") map[part.type] = part.value;
    }
    const hour = map.hour === "24" ? 0 : Number(map.hour);
    const shownDay = `${map.year}-${map.month}-${map.day}`;
    const shownMs = (hour * 3600 + Number(map.minute) * 60 + Number(map.second)) * 1000;
    const dayDelta = shownDay === day ? 0 : shownDay < day ? 1 : -1;
    if (dayDelta === 0 && shownMs === 0) return new Date(cursor).toISOString();
    cursor += dayDelta * 86_400_000 - shownMs;
  }
  return new Date(cursor).toISOString();
}

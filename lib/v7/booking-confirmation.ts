import { pricing } from "../../data/buildings";
import { BOOKING_WINDOW_MIN, BUSY_BUFFER_MIN, removeBusySlots, type BusyBlock } from "../jobberBusy";
import { firstServicePrice, lineInteriorQuote } from "../introPricing";
import { resolveUnitQuote } from "../lineResolver";
import { etDateString, etWallTimeToUtc, HOLIDAY_BLACKOUT_RANGES, isBookableSlot } from "../slotRules";
import { STOREFRONT_TIER_LIST } from "../storefrontCopy";
import { BUSINESS_PHONE } from "./copy";
import { recordOpsEvent } from "./ops-events";
import { isPublishedPrice, outboxStatusForPreflight, runPreflight } from "./preflight";
import { alertWindowOpen } from "./speed-to-lead";
import { isRecord, type V7Store } from "./store";
import type { BookingVisitRow, BuildingRow, JsonObject, SafeContact } from "./types";

/** Fact key. When it is missing, HOLIDAY_BLACKOUT_RANGES is the only date source. */
export const HOLIDAY_BLACKOUT_FACT = "ops.holiday_blackout";

export const COI_NEEDED_FLAG = "COI needed, ask Geoffrey";
export const VISIT_MISSING_FLAG = "Visit was not created, ask Joe";
export const TIME_NEEDED_FLAG = "Needs a time, ask Joe";
export const COI_ON_FILE_NOTE = "Vendor COI is on file for this building.";

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const CONFIRM_KIND = "booking_confirmation";
const REMINDER_KIND = "access_reminder";

export type OpenSlot = { start: string; label: string };

export type BookingJobber = {
  ensureVisit?(input: {
    jobId: string | null;
    clientId: string | null;
    start: string;
    end: string;
    instructions: string;
  }): Promise<{ visitId: string; jobId: string; created: boolean } | null>;
  noteOnJob?(jobId: string, message: string): Promise<boolean>;
};

export type BookingConfirmInput = {
  dedupeKey: string;
  email: string | null;
  contactId: string | null;
  existingClient: boolean;
  storefront: boolean;
  buildingName: string | null;
  buildingId: string | null;
  line: string | null;
  unit: string | null;
  services: string | null;
  start: string | null;
  priceShown: number | null;
  intro: boolean;
  monthly: boolean;
  interior: boolean;
  jobId: string | null;
  clientId: string | null;
  offeredSlots?: readonly { start: string; label?: string }[];
  busy?: readonly BusyBlock[];
  accessCleared?: boolean;
  invoiceId?: string | null;
  quoteId?: string | null;
};

export type WidgetBookingInput = {
  status: string;
  bookingRef: string;
  bookingId: string | null;
  start: string;
  building: string;
  line: string;
  unit: string;
  priceShown: string;
  intro: boolean;
  email: string;
  services: string;
  monthly?: boolean;
  interior?: boolean;
};

type Range = { start: string; end: string };

type SlotPlan =
  | { action: "book"; start: string; ymd: string }
  | { action: "blackout"; slots: OpenSlot[] }
  | { action: "choose"; slots: OpenSlot[] };

export type QuoteWidgetPriceInput = {
  building: string;
  line: string;
  unit: string | null;
  intro: boolean;
  monthly: boolean;
  interior: boolean;
  existingClient: boolean;
  storefront: boolean;
};

export function quoteWidgetPrice(input: QuoteWidgetPriceInput): number | null {
  if (input.storefront) return storefrontMonthly(input.line);
  const entry = pricing[input.building];
  if (!entry) return null;
  const regular = regularLinePrice(input.building, input.line, input.unit);
  if (regular == null) return null;
  const allowIntro = input.intro && !input.monthly && !input.existingClient && !input.storefront;
  const charged = allowIntro ? firstServicePrice(regular) : regular;
  const interior = input.interior ? lineInteriorQuote(entry, input.line, regular, allowIntro) : 0;
  return charged + interior;
}

/** The live widget price, or the booked amount when that amount is higher. */
export function confirmationPrice(widget: number | null, booked: number | null): number | null {
  const shown = finiteDollars(booked);
  if (widget == null) return shown;
  if (shown == null) return widget;
  return Math.max(widget, shown);
}

export type ScheduledBooking = {
  id: string;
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

export async function confirmPaidInvoice(
  store: V7Store,
  jobber: BookingJobber,
  invoice: ScheduledBooking,
  contact: SafeContact | null,
  wasExisting: boolean,
  nowMs: number
): Promise<void> {
  await confirmFromSchedule(store, jobber, invoice, contact, wasExisting, nowMs, `invoice:${invoice.id}`, invoice.id, null);
}

export async function confirmApprovedQuote(
  store: V7Store,
  jobber: BookingJobber,
  quote: ScheduledBooking,
  contact: SafeContact | null,
  wasExisting: boolean,
  nowMs: number
): Promise<void> {
  await confirmFromSchedule(store, jobber, quote, contact, wasExisting, nowMs, `quote:${quote.id}`, null, quote.id);
}

async function confirmFromSchedule(
  store: V7Store,
  jobber: BookingJobber,
  item: ScheduledBooking,
  contact: SafeContact | null,
  wasExisting: boolean,
  nowMs: number,
  dedupeKey: string,
  invoiceId: string | null,
  quoteId: string | null
): Promise<void> {
  const building = await buildingFor(store, contact, item.buildingName, contact?.building_id ?? null);
  await confirmBooking(
    store,
    jobber,
    {
      dedupeKey,
      email: contact?.email_normalized ?? item.clientEmail,
      contactId: contact?.id ?? null,
      existingClient: wasExisting,
      storefront: contact?.kind === "storefront",
      buildingName: item.buildingName ?? building?.name ?? null,
      buildingId: building?.id ?? contact?.building_id ?? null,
      line: item.line ?? null,
      unit: item.unit ?? contact?.unit_number ?? null,
      services: item.services ?? null,
      start: item.scheduledStart ?? null,
      priceShown: finiteDollars(item.total),
      intro: item.intro === true,
      monthly: item.monthly === true || contact?.membership_status === "monthly",
      interior: item.interior === true,
      jobId: item.jobId,
      clientId: item.clientId,
      offeredSlots: item.offeredSlots,
      accessCleared: false,
      invoiceId,
      quoteId,
    },
    nowMs
  );
}

export async function confirmWidgetBooking(
  store: V7Store,
  jobber: BookingJobber,
  booking: WidgetBookingInput,
  nowMs: number
): Promise<void> {
  if (booking.status !== "ok") return;
  const contact = booking.email ? await store.findContactByEmail(booking.email) : null;
  const building = await buildingFor(store, contact, booking.building);
  await confirmBooking(
    store,
    jobber,
    {
      dedupeKey: `widget:${booking.bookingRef || booking.bookingId || "booking"}`,
      email: booking.email || contact?.email_normalized || null,
      contactId: contact?.id ?? null,
      existingClient: contact?.is_existing_client === true,
      storefront: contact?.kind === "storefront",
      buildingName: booking.building || building?.name || null,
      buildingId: building?.id ?? contact?.building_id ?? null,
      line: booking.line || null,
      unit: booking.unit || contact?.unit_number || null,
      services: booking.services || null,
      start: booking.start || null,
      priceShown: finiteDollars(numberFrom(booking.priceShown)),
      intro: booking.intro === true,
      monthly: booking.monthly === true,
      interior: booking.interior === true,
      jobId: null,
      clientId: contact?.jobber_client_id ?? null,
      accessCleared: false,
    },
    nowMs
  );
}

export async function confirmBooking(
  store: V7Store,
  jobber: BookingJobber,
  input: BookingConfirmInput,
  nowMs: number
): Promise<void> {
  const nowIso = new Date(nowMs).toISOString();
  const existing = await store.findBookingVisit(input.dedupeKey);
  if (existing?.jobber_visit_id) {
    await stageConfirmation(store, input, existing, "book", [], HOLIDAY_BLACKOUT_RANGES.map((range) => ({ start: range.start, end: range.end })), nowIso, false);
    return;
  }
  const ranges = await blackoutRanges(store);
  const busy = await busyBlocks(store, input);
  const plan = planSlot(input, ranges, busy, nowMs);
  const flags: string[] = [];
  let visit: BookingVisitRow | null = null;
  if (plan.action === "book") {
    const created = await createVisit(store, jobber, input, plan, nowIso);
    visit = created.visit;
    if (!created.visit) flags.push(VISIT_MISSING_FLAG);
  }
  const building = await buildingFor(store, null, input.buildingName, input.buildingId);
  const coi = coiOnFile(building);
  if (coi === "on_file" && (visit?.jobber_job_id || input.jobId)) {
    const jobId = visit?.jobber_job_id || input.jobId;
    if (jobId && jobber.noteOnJob) await jobber.noteOnJob(jobId, COI_ON_FILE_NOTE);
  }
  if (coi === "needed") flags.push(COI_NEEDED_FLAG);
  if (plan.action === "choose" && plan.slots.length === 0) flags.push(TIME_NEEDED_FLAG);
  const drafted = await stageConfirmation(
    store,
    input,
    visit,
    plan.action,
    plan.action === "book" ? [] : plan.slots,
    ranges,
    nowIso,
    true,
    flags,
    building?.id ?? input.buildingId
  );
  if (!drafted) return;
  if (plan.action === "blackout") {
    await bookingEvent(store, "blackout_redirect", true, { outboxId: drafted.id, dedupeKey: input.dedupeKey });
  }
  if (flags.includes(COI_NEEDED_FLAG)) {
    await bookingEvent(store, "coi_flag", true, {
      outboxId: drafted.id,
      buildingId: building?.id ?? input.buildingId,
      dedupeKey: input.dedupeKey,
    });
  }
}

export async function draftAccessReminders(store: V7Store, nowMs: number): Promise<{ drafted: number }> {
  if (!alertWindowOpen(nowMs)) return { drafted: 0 };
  const today = etDateString(nowMs);
  const tomorrow = today ? addDays(today, 1) : null;
  if (!tomorrow) return { drafted: 0 };
  const nowIso = new Date(nowMs).toISOString();
  let drafted = 0;
  const visits = await store.listBookingVisits();
  for (const visit of visits) {
    if (visit.visit_on !== tomorrow || visit.access_cleared) continue;
    const contact = visit.contact_id ? await store.getSafeContact(visit.contact_id) : null;
    const recipient = contact?.email_normalized ?? null;
    if (!recipient) {
      await bookingEvent(store, "access_reminder", false, { visitId: visit.id, created: false });
      continue;
    }
    const body = reminderBody(tomorrow);
    const subject = "Your visit tomorrow";
    const report = runPreflight({
      body,
      subject,
      suppressedReason: contact?.suppressed_reason,
      suppressedCodes: contact?.suppressed_codes,
      suppressedAt: contact?.suppressed_at,
    });
    const saved = await store.insertOutbox(
      {
        channel: "gmail",
        recipient,
        sender: "info@preppyservices.com",
        subject,
        body,
        status: outboxStatusForPreflight("ready_for_joe", report),
        preflight_report_json: report,
        created_by: "v7-booking",
        kind: REMINDER_KIND,
        contact_id: contact?.id ?? null,
        source_message_id: null,
        dedupe_key: `${REMINDER_KIND}:${visit.id}`,
      },
      nowIso
    );
    const created = saved !== "duplicate" && saved !== "blocked";
    if (created && saved.status === "ready_for_joe") drafted += 1;
    await bookingEvent(store, "access_reminder", created, {
      visitId: visit.id,
      outboxId: created ? saved.id : null,
      created,
    });
  }
  return { drafted };
}

async function createVisit(
  store: V7Store,
  jobber: BookingJobber,
  input: BookingConfirmInput,
  plan: { start: string; ymd: string },
  nowIso: string
): Promise<{ visit: BookingVisitRow | null }> {
  const endMs = Date.parse(plan.start) + BOOKING_WINDOW_MIN * 60_000;
  const end = Number.isFinite(endMs) ? new Date(endMs).toISOString() : plan.start;
  const ensured = jobber.ensureVisit
    ? await jobber.ensureVisit({
        jobId: input.jobId,
        clientId: input.clientId,
        start: plan.start,
        end,
        instructions: visitInstructions(input),
      })
    : null;
  if (!ensured?.visitId) {
    await bookingEvent(store, "visit_created", false, {
      jobId: input.jobId,
      dedupeKey: input.dedupeKey,
      invoiceId: input.invoiceId ?? null,
      quoteId: input.quoteId ?? null,
    });
    return { visit: null };
  }
  const saved = await store.upsertBookingVisit({
    dedupe_key: input.dedupeKey,
    jobber_visit_id: ensured.visitId,
    jobber_job_id: ensured.jobId || input.jobId,
    contact_id: input.contactId,
    building_id: input.buildingId,
    visit_on: plan.ymd,
    slot_start: plan.start,
    access_cleared: input.accessCleared === true,
  });
  await bookingEvent(store, "visit_created", true, {
    visitId: saved?.id ?? ensured.visitId,
    jobId: ensured.jobId || input.jobId,
    dedupeKey: input.dedupeKey,
    invoiceId: input.invoiceId ?? null,
    quoteId: input.quoteId ?? null,
    contactId: input.contactId,
  });
  return { visit: saved };
}

async function stageConfirmation(
  store: V7Store,
  input: BookingConfirmInput,
  visit: BookingVisitRow | null,
  action: SlotPlan["action"],
  slots: readonly OpenSlot[],
  ranges: readonly Range[],
  nowIso: string,
  emitDraftEvent: boolean,
  flags: string[] = [],
  buildingId: string | null = input.buildingId
): Promise<{ id: string } | null> {
  const recipient = input.email?.trim().toLowerCase() ?? "";
  if (!recipient) return null;
  const contact = input.contactId ? await store.getSafeContact(input.contactId) : null;
  const price = priced(input);
  const body = confirmationBody(input, action, slots, price, ranges);
  const subject = "Your Preppy Services visit";
  const report = runPreflight({
    body,
    subject,
    suppressedReason: contact?.suppressed_reason,
    suppressedCodes: contact?.suppressed_codes,
    suppressedAt: contact?.suppressed_at,
  });
  const saved = await store.insertOutbox(
    {
      channel: "gmail",
      recipient,
      sender: "info@preppyservices.com",
      subject,
      body,
      status: outboxStatusForPreflight("ready_for_joe", report),
      preflight_report_json: report,
      created_by: "v7-booking",
      kind: CONFIRM_KIND,
      contact_id: input.contactId,
      source_message_id: null,
      dedupe_key: `${CONFIRM_KIND}:${input.dedupeKey}`,
      meta_json: { ops_flags: flags },
    },
    nowIso
  );
  if (saved === "duplicate" || saved === "blocked") return null;
  if (emitDraftEvent && saved.status === "ready_for_joe") {
    await bookingEvent(store, "confirmation_drafted", true, {
      outboxId: saved.id,
      visitId: visit?.id ?? null,
      buildingId,
      dedupeKey: input.dedupeKey,
      invoiceId: input.invoiceId ?? null,
      quoteId: input.quoteId ?? null,
    });
  }
  return { id: saved.id };
}

function confirmationBody(
  input: BookingConfirmInput,
  action: SlotPlan["action"],
  slots: readonly OpenSlot[],
  price: number | null,
  ranges: readonly Range[]
): string {
  const lines: string[] = ["Hello,"];
  switch (action) {
    case "book": {
      const ymd = input.start ? etDateString(Date.parse(input.start)) : null;
      const when = ymd ? longDate(ymd) : "the booked day";
      lines.push(`Your visit is set for ${when}. Arrival is 9 AM or later.`);
      break;
    }
    case "blackout":
      lines.push(
        `We cannot schedule a visit from ${longDate(rangeStart(ranges))} through ${longDate(rangeEnd(ranges))}. The first day back is ${longDate(returnDay(ranges))}. Arrival is 9 AM or later.`
      );
      lines.push(slotOffer(slots));
      break;
    case "choose":
      lines.push("We do not have that time open. Arrival is 9 AM or later.");
      lines.push(slotOffer(slots));
      break;
    default: {
      const neverAction: never = action;
      return neverAction;
    }
  }
  const unit = plain(input.unit);
  if (unit) lines.push(`Unit ${unit}.`);
  const services = serviceLabel(input);
  const amount = price == null ? "" : dollarLabel(price);
  if (services && amount) lines.push(`Services: ${services}. Price: ${amount}.`);
  else if (services) lines.push(`Services: ${services}.`);
  lines.push(
    "Please email your building management or front desk to authorize Preppy Services and Joe Lanigan for the visit before the appointment."
  );
  lines.push("Our team will show ID on request.");
  lines.push(`For changes, call ${BUSINESS_PHONE}.`);
  lines.push("Best,");
  return lines.filter((line) => line.length > 0).join("\n\n");
}

function reminderBody(ymd: string): string {
  return [
    "Hello,",
    `This is a reminder for your visit on ${longDate(ymd)}. Arrival is 9 AM or later.`,
    "Please email your building management or front desk to authorize Preppy Services and Joe Lanigan for the visit before the appointment.",
    "Our team will show ID on request.",
    `For changes, call ${BUSINESS_PHONE}.`,
    "Best,",
  ].join("\n\n");
}

function slotOffer(slots: readonly OpenSlot[]): string {
  if (slots.length === 0) return "Joe will confirm an open time with you.";
  const list = slots.map((slot) => slot.label).join(". ");
  return `Open times you can choose: ${list}.`;
}

function serviceLabel(input: BookingConfirmInput): string {
  const given = plain(input.services);
  if (given) return given;
  if (input.storefront) {
    const tier = STOREFRONT_TIER_LIST.find((item) => item.id === (input.line ?? ""));
    return plain(tier?.name ?? "") || "Storefront glass";
  }
  return input.interior ? "Balcony glass. Interior glass" : "Balcony glass";
}

function priced(input: BookingConfirmInput): number | null {
  const widget = quoteWidgetPrice({
    building: input.buildingName ?? "",
    line: input.line ?? "",
    unit: input.unit,
    intro: input.intro,
    monthly: input.monthly,
    interior: input.interior,
    existingClient: input.existingClient,
    storefront: input.storefront,
  });
  const chosen = confirmationPrice(widget, input.priceShown);
  if (chosen != null && isPublishedPrice(chosen)) return chosen;
  if (widget != null && isPublishedPrice(widget)) return widget;
  if (input.priceShown != null && isPublishedPrice(input.priceShown)) return input.priceShown;
  return null;
}

function planSlot(
  input: BookingConfirmInput,
  ranges: readonly Range[],
  busy: readonly BusyBlock[],
  nowMs: number
): SlotPlan {
  const requested = input.start?.trim() ?? "";
  const ymd = requested ? etDateString(Date.parse(requested)) : null;
  const returnOn = returnDay(ranges);
  if (ymd && inRanges(ymd, ranges)) {
    return { action: "blackout", slots: listOpen(input.offeredSlots ?? [], busy, nowMs, ranges, returnOn) };
  }
  const offered = input.offeredSlots;
  const listed = offered ? listOpen(offered, busy, nowMs, ranges, null) : [];
  const inOffer = !offered || listed.some((slot) => slot.start === requested);
  const free = requested
    ? removeBusySlots([{ start: requested }], busy, BOOKING_WINDOW_MIN, BUSY_BUFFER_MIN).length === 1
    : false;
  if (requested && ymd && free && inOffer && isBookableSlot(requested, nowMs) && !inRanges(ymd, ranges)) {
    return { action: "book", start: requested, ymd };
  }
  const alternatives = offered ? listed.filter((slot) => slot.start !== requested) : [];
  return { action: "choose", slots: alternatives };
}

function listOpen(
  offered: readonly { start: string }[],
  busy: readonly BusyBlock[],
  nowMs: number,
  ranges: readonly Range[],
  earliestYmd: string | null
): OpenSlot[] {
  const candidates = offered.filter((slot) => {
    const startMs = Date.parse(slot.start);
    if (!Number.isFinite(startMs)) return false;
    const ymd = etDateString(startMs);
    if (!ymd || inRanges(ymd, ranges)) return false;
    if (earliestYmd && ymd < earliestYmd) return false;
    return isBookableSlot(slot.start, nowMs);
  });
  const free = removeBusySlots(candidates, busy, BOOKING_WINDOW_MIN, BUSY_BUFFER_MIN);
  const slots: OpenSlot[] = [];
  for (const slot of free) {
    const label = describeSlot(slot.start);
    if (!label) continue;
    slots.push({ start: slot.start, label });
    if (slots.length === 4) break;
  }
  return slots;
}

async function busyBlocks(store: V7Store, input: BookingConfirmInput): Promise<BusyBlock[]> {
  const blocks: BusyBlock[] = [...(input.busy ?? [])];
  const visits = await store.listBookingVisits();
  for (const visit of visits) {
    if (visit.dedupe_key === input.dedupeKey || !visit.slot_start) continue;
    const startMs = Date.parse(visit.slot_start);
    if (!Number.isFinite(startMs)) continue;
    blocks.push({
      start: visit.slot_start,
      end: new Date(startMs + BOOKING_WINDOW_MIN * 60_000).toISOString(),
    });
  }
  return blocks;
}

async function blackoutRanges(store: V7Store): Promise<Range[]> {
  const fact = rangesFromFact(await store.getFact(HOLIDAY_BLACKOUT_FACT));
  if (fact && fact.length > 0) return fact;
  return HOLIDAY_BLACKOUT_RANGES.map((range) => ({ start: range.start, end: range.end }));
}

function rangesFromFact(value: unknown): Range[] | null {
  if (Array.isArray(value)) {
    const ranges = value.map(readRange).filter((range): range is Range => range != null);
    return ranges.length > 0 ? ranges : null;
  }
  if (!isRecord(value)) return null;
  if (Array.isArray(value.ranges)) return rangesFromFact(value.ranges);
  const one = readRange(value);
  return one ? [one] : null;
}

function readRange(value: unknown): Range | null {
  if (!isRecord(value)) return null;
  const start = typeof value.start === "string" ? value.start : "";
  const end = typeof value.end === "string" ? value.end : "";
  if (!YMD.test(start) || !YMD.test(end) || start > end) return null;
  return { start, end };
}

function inRanges(ymd: string, ranges: readonly Range[]): boolean {
  return ranges.some((range) => ymd >= range.start && ymd <= range.end);
}

function returnDay(ranges: readonly Range[]): string {
  let end = ranges[0]?.end ?? HOLIDAY_BLACKOUT_RANGES[0].end;
  for (const range of ranges) {
    if (range.end > end) end = range.end;
  }
  return addDays(end, 1) ?? HOLIDAY_BLACKOUT_RANGES[0].end;
}

function rangeStart(ranges: readonly Range[]): string {
  return ranges[0]?.start ?? HOLIDAY_BLACKOUT_RANGES[0].start;
}

function rangeEnd(ranges: readonly Range[]): string {
  let end = ranges[0]?.end ?? HOLIDAY_BLACKOUT_RANGES[0].end;
  for (const range of ranges) {
    if (range.end > end) end = range.end;
  }
  return end;
}

function coiOnFile(building: BuildingRow | null): "on_file" | "needed" {
  if (building?.vendor_status === "approved") return "on_file";
  return "needed";
}

async function buildingFor(
  store: V7Store,
  contact: SafeContact | null,
  name?: string | null,
  buildingId?: string | null
): Promise<BuildingRow | null> {
  if (buildingId) {
    const byId = await store.getBuilding(buildingId);
    if (byId) return byId;
  }
  if (contact?.building_id) {
    const byContact = await store.getBuilding(contact.building_id);
    if (byContact) return byContact;
  }
  if (name?.trim()) return store.findBuildingByName(name);
  return null;
}

function visitInstructions(input: BookingConfirmInput): string {
  const parts = [
    input.unit ? `Unit ${plain(input.unit)}` : "",
    serviceLabel(input) ? `Services ${serviceLabel(input)}` : "",
    input.buildingName ? `Building ${plain(input.buildingName)}` : "",
  ].filter((part) => part.length > 0);
  return parts.join(". ").slice(0, 1000);
}

function regularLinePrice(building: string, line: string, unit: string | null): number | null {
  const entry = pricing[building];
  if (!entry) return null;
  // A booked line key is the price the widget showed. The unit is the
  // residence, and it must not replace that line with a different one.
  if (line && entry.lines[line] != null) return entry.lines[line];
  if (unit) {
    const resolved = resolveUnitQuote(building, unit, pricing);
    if (resolved.status === "priced") return resolved.regular;
  }
  if (line) {
    const resolved = resolveUnitQuote(building, line, pricing);
    if (resolved.status === "priced") return resolved.regular;
  }
  return null;
}

function storefrontMonthly(line: string): number | null {
  const tier = STOREFRONT_TIER_LIST.find((item) => item.id === line);
  return tier?.monthly ?? null;
}

function finiteDollars(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return value;
}

function numberFrom(value: string): number | null {
  const cleaned = value.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function dollarLabel(amount: number): string | null {
  if (!Number.isFinite(amount)) return null;
  const rounded = Math.round(amount);
  if (Math.abs(amount - rounded) > 0.001) return null;
  return `$${rounded}`;
}

function plain(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function describeSlot(start: string): string | null {
  const startMs = Date.parse(start);
  if (!Number.isFinite(startMs)) return null;
  const ymd = etDateString(startMs);
  const clock = clockLabel(startMs);
  if (!ymd || !clock) return null;
  return `${longDate(ymd)} at ${clock}`;
}

function longDate(ymd: string): string {
  const ms = etWallTimeToUtc(ymd, 12, 0);
  if (ms == null) return ymd;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "long",
    day: "numeric",
    year: "numeric",
  })
    .format(new Date(ms))
    .replace(/[\u202f\u00a0]/g, " ");
}

function clockLabel(ms: number): string | null {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  let hour = Number(read("hour"));
  const minute = Number(read("minute"));
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  if (hour === 24) hour = 0;
  const suffix = hour >= 12 ? "PM" : "AM";
  let hour12 = hour % 12;
  if (hour12 === 0) hour12 = 12;
  if (minute === 0) return `${hour12} ${suffix}`;
  return `${hour12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

function addDays(ymd: string, days: number): string | null {
  const match = YMD.exec(ymd);
  if (!match) return null;
  const shifted = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return shifted.toISOString().slice(0, 10);
}

const DETAIL_KEYS = new Set([
  "visitId",
  "jobId",
  "outboxId",
  "buildingId",
  "invoiceId",
  "quoteId",
  "contactId",
  "dedupeKey",
  "created",
]);

async function bookingEvent(
  store: V7Store,
  kind: string,
  ok: boolean,
  detail: Record<string, string | boolean | null | undefined>
): Promise<void> {
  const clean: JsonObject = {};
  for (const [key, value] of Object.entries(detail)) {
    if (!DETAIL_KEYS.has(key) || value == null || value === "") continue;
    if (typeof value === "boolean") {
      clean[key] = value;
      continue;
    }
    if (typeof value === "string" && !value.includes("@")) clean[key] = value;
  }
  await recordOpsEvent(store, { source: "booking", kind, ok, detail: clean });
}

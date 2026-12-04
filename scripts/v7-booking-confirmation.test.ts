/**
 * Booking confirmation: one visit, one desk draft, no send.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { pricing } from "../data/buildings.ts";
import { handleJobberBooking } from "../lib/jobberBooking.ts";
import { firstServicePrice } from "../lib/introPricing.ts";
import { etWallTimeToUtc } from "../lib/slotRules.ts";
import {
  COI_NEEDED_FLAG,
  COI_ON_FILE_NOTE,
  HOLIDAY_BLACKOUT_FACT,
  confirmBooking,
  confirmWidgetBooking,
  quoteWidgetPrice,
  type BookingConfirmInput,
  type BookingJobber,
} from "../lib/v7/booking-confirmation.ts";
import { handleFollowupClock } from "../lib/v7/followup-clock.ts";
import { processJobberEvent, type JobberReader } from "../lib/v7/jobber-hook.ts";
import { handleOpsQueue } from "../lib/v7/ops-desk.ts";
import { signSession } from "../lib/v7/ops-auth.ts";
import { preflightPassed, runPreflight } from "../lib/v7/preflight.ts";
import { createMemoryStore } from "../lib/v7/store.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nowMs = Date.parse("2026-12-04T15:00:00.000Z");
const nowIso = new Date(nowMs).toISOString();
const closedMs = Date.parse("2026-12-08T02:00:00.000Z");
const reminderMs = Date.parse("2026-12-07T15:00:00.000Z");

function at(ymd: string, hour = 9): string {
  const ms = etWallTimeToUtc(ymd, hour, 0);
  if (ms == null) throw new Error(ymd);
  return new Date(ms).toISOString();
}

const dec22 = at("2026-12-22");
const jan1 = at("2027-01-01");
const jan2 = at("2027-01-02");
const jan4 = at("2027-01-04");
const jan5 = at("2027-01-05");
const jan6 = at("2027-01-06");
const dec8 = at("2026-12-08");

const oneParaiso = pricing["One Paraiso"].lines["01"];
const granParaiso = pricing["Gran Paraiso"].lines["02"];

function jobber(): BookingJobber & { calls: string[]; notes: string[] } {
  const calls: string[] = [];
  const notes: string[] = [];
  return {
    calls,
    notes,
    async ensureVisit(input) {
      calls.push(input.start);
      return { visitId: `visit-${calls.length}`, jobId: input.jobId ?? "job-made", created: true };
    },
    async noteOnJob(_jobId, message) {
      notes.push(message);
      return true;
    },
  };
}

function base(patch: Partial<BookingConfirmInput>): BookingConfirmInput {
  return {
    dedupeKey: "booking-1",
    email: "resident@example.com",
    contactId: null,
    existingClient: false,
    storefront: false,
    buildingName: "One Paraiso",
    buildingId: "op",
    line: "01",
    unit: "1204",
    services: "Balcony glass",
    start: jan5,
    priceShown: oneParaiso,
    intro: false,
    monthly: false,
    interior: false,
    jobId: "job-1",
    clientId: "client-1",
    accessCleared: false,
    ...patch,
  };
}

const paidStore = createMemoryStore();
paidStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
await paidStore.insertContact({
  id: "ct-payer",
  kind: "resident",
  email_normalized: "payer@example.com",
  building_id: "op",
  unit_number: "1204",
  lang: "en",
  is_existing_client: false,
});
const paidJobber = jobber();
const paidReader: JobberReader = {
  configured: true,
  async invoice() {
    return {
      id: "inv-paid",
      status: "paid",
      total: oneParaiso,
      clientId: "client-1",
      clientEmail: "payer@example.com",
      jobId: "job-1",
      jobStatus: "completed",
      scheduledStart: jan5,
      buildingName: "One Paraiso",
      line: "01",
      unit: "1204",
      services: "Balcony glass",
      intro: false,
    };
  },
  async job() {
    return null;
  },
  ensureVisit: paidJobber.ensureVisit,
  noteOnJob: paidJobber.noteOnJob,
};
const paidBody = { data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: "inv-paid", occurredAt: nowIso } } };
await processJobberEvent(paidStore, paidReader, paidBody, nowIso, nowMs);
await processJobberEvent(paidStore, paidReader, paidBody, nowIso, nowMs);
const confirmations = [...paidStore.outbox.values()].filter((row) => row.kind === "booking_confirmation");
const paidDraft = confirmations[0];
check(paidJobber.calls.length === 1 && paidStore.bookingVisits.size === 1, "a paid invoice creates one visit");
check(confirmations.length === 1 && paidDraft?.status === "ready_for_joe", "a paid invoice creates one ready draft and replay does not add another");
check(paidStore.facts.get("ops.sending_enabled") === false && confirmations.every((row) => row.status !== "sent"), "the confirmation is not sent");
check(paidJobber.notes.length === 1 && paidJobber.notes[0] === COI_ON_FILE_NOTE, "a building with a vendor COI on file is noted on the job");
check(!confirmations.some((row) => (row.meta_json?.ops_flags as string[] | undefined)?.includes(COI_NEEDED_FLAG)), "an on file COI does not flag Geoffrey");
const paidEvents = paidStore.events.filter((row) => row.source === "booking");
const paidEventText = JSON.stringify(paidEvents);
check(paidEvents.some((row) => row.kind === "visit_created") && paidEvents.some((row) => row.kind === "confirmation_drafted"), "visit and draft steps are logged");
check(!paidEventText.includes("@") && !paidEventText.includes("1204") && !paidEventText.includes("305"), "booking events keep ids only");

const priceLine = paidDraft?.body ?? "";
check(priceLine.includes(`Price: $${oneParaiso}.`), "the paid draft price is the One Paraiso widget price");
check(priceLine.includes("Unit 1204."), "the draft names the unit");
check(priceLine.includes("Services: Balcony glass."), "the draft names the booked service");
check(priceLine.includes("January 5, 2027"), "the draft names the date");
check(priceLine.includes("Arrival is 9 AM or later."), "the draft states the arrival window");
check(priceLine.includes("Please email your building management or front desk to authorize Preppy Services and Joe Lanigan for the visit before the appointment."), "the draft asks the resident to authorize the visit");
check(priceLine.includes("Our team will show ID on request."), "the draft says the team will show ID");
check(priceLine.includes("For changes, call 305-414-0305."), "the draft gives the changes number");
check(priceLine.trim().endsWith("Best,") && !priceLine.trim().slice(0, -5).includes("Best,"), "the draft ends with Best,");
check(!/clean|wash|squeegee|mop|scrub|detailing|unsubscribe|insured|insurance|certificate|\bCOI\b|bonded|licensed/i.test(priceLine), "the draft names no method, footer, or insurance promise");
const paidReport = runPreflight({ body: priceLine, subject: paidDraft?.subject });
check(preflightPassed(paidReport) && paidDraft?.preflight_report_json && (paidDraft.preflight_report_json as { status?: string }).status === "PASS", "the confirmation passes preflight");

const granStore = createMemoryStore();
granStore.buildings.set("gp", { id: "gp", name: "Gran Paraiso", vendor_status: "approved" });
const granJobber = jobber();
await confirmBooking(
  granStore,
  granJobber,
  base({
    dedupeKey: "gran",
    buildingName: "Gran Paraiso",
    buildingId: "gp",
    line: "02",
    unit: "804",
    start: jan6,
    priceShown: granParaiso,
    email: "gran@example.com",
  }),
  nowMs
);
const granDraft = [...granStore.outbox.values()].find((row) => row.kind === "booking_confirmation");
check(
  quoteWidgetPrice({ building: "One Paraiso", line: "01", unit: "1204", intro: false, monthly: false, interior: false, existingClient: false, storefront: false }) === oneParaiso &&
    quoteWidgetPrice({ building: "Gran Paraiso", line: "02", unit: "804", intro: false, monthly: false, interior: false, existingClient: false, storefront: false }) === granParaiso,
  "the widget price helper matches the catalog lines"
);
check(priceLine.includes(`$${oneParaiso}`) && granDraft?.body.includes(`Price: $${granParaiso}.`), "the draft price equals the widget price for 2 buildings");
check(pricing["One Paraiso"].lines["01"] === oneParaiso && pricing["Gran Paraiso"].lines["02"] === granParaiso, "catalog prices stay unchanged");

const introPrice = firstServicePrice(oneParaiso);
const introStore = createMemoryStore();
introStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
await confirmBooking(introStore, jobber(), base({ dedupeKey: "intro", intro: true, priceShown: introPrice, email: "new@example.com" }), nowMs);
const introBody = [...introStore.outbox.values()][0]?.body ?? "";
check(introBody.includes(`Price: $${introPrice}.`) && !introBody.includes(`Price: $${oneParaiso}.`), "a new client intro draft uses the widget first service price");

const currentStore = createMemoryStore();
currentStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
await confirmBooking(
  currentStore,
  jobber(),
  base({ dedupeKey: "current", existingClient: true, intro: true, priceShown: introPrice, email: "current@example.com" }),
  nowMs
);
const currentBody = [...currentStore.outbox.values()][0]?.body ?? "";
check(currentBody.includes(`Price: $${oneParaiso}.`) && !currentBody.includes(`$${introPrice}`), "a current client does not get the 20 percent price");

const monthStore = createMemoryStore();
monthStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
await confirmBooking(
  monthStore,
  jobber(),
  base({ dedupeKey: "month", monthly: true, intro: true, priceShown: introPrice, email: "month@example.com" }),
  nowMs
);
const monthBody = [...monthStore.outbox.values()][0]?.body ?? "";
check(monthBody.includes(`Price: $${oneParaiso}.`) && !monthBody.includes(`$${introPrice}`), "monthly replaces the 20 percent discount");

const shopStore = createMemoryStore();
await confirmBooking(
  shopStore,
  jobber(),
  base({
    dedupeKey: "shop",
    storefront: true,
    buildingName: "Shop",
    buildingId: null,
    line: "tiny",
    services: "Tiny storefront near an existing account",
    intro: true,
    priceShown: 240,
    email: "shop@example.com",
    jobId: "job-shop",
  }),
  nowMs
);
const shopBody = [...shopStore.outbox.values()][0]?.body ?? "";
check(shopBody.includes("Price: $240.") && !shopBody.includes("$192"), "a storefront does not get the 20 percent price");

const highStore = createMemoryStore();
highStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
await confirmBooking(highStore, jobber(), base({ dedupeKey: "high", priceShown: 400, email: "high@example.com" }), nowMs);
const highBody = [...highStore.outbox.values()][0]?.body ?? "";
check(highBody.includes("Price: $400.") && !highBody.includes("Price: $340."), "the higher booked price wins");
const lowStore = createMemoryStore();
lowStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
await confirmBooking(lowStore, jobber(), base({ dedupeKey: "low", priceShown: 200, email: "low@example.com" }), nowMs);
check([...lowStore.outbox.values()][0]?.body.includes("Price: $340."), "the higher widget price wins");

const busyJobber = jobber();
const busyStore = createMemoryStore();
busyStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
await confirmBooking(busyStore, busyJobber, base({ dedupeKey: "busy-a", start: jan6, email: "a@example.com" }), nowMs);
await confirmBooking(busyStore, busyJobber, base({ dedupeKey: "busy-b", start: jan6, email: "b@example.com" }), nowMs);
check(busyJobber.calls.length === 1 && busyStore.bookingVisits.size === 1, "a second booking on a busy slot does not create another visit");

const openSlots = [
  { start: dec22, label: "closed" },
  { start: jan1, label: "closed" },
  { start: jan2, label: "open" },
];
const blackoutJobber = jobber();
const blackoutStore = createMemoryStore();
blackoutStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
await confirmBooking(blackoutStore, blackoutJobber, base({ dedupeKey: "dec22", start: dec22, offeredSlots: openSlots, email: "hol@example.com" }), nowMs);
await confirmBooking(blackoutStore, blackoutJobber, base({ dedupeKey: "jan1", start: jan1, offeredSlots: openSlots, email: "hol@example.com" }), nowMs);
check(blackoutJobber.calls.length === 0 && blackoutStore.bookingVisits.size === 0, "December 22 and January 1 do not create visits");
const blackoutDrafts = [...blackoutStore.outbox.values()].filter((row) => row.kind === "booking_confirmation");
check(blackoutDrafts.length === 2 && blackoutDrafts.every((row) => row.body.includes("January 2, 2027 at 9 AM")), "blackout drafts offer the next open time on January 2");
check(blackoutDrafts.every((row) => !row.body.includes("Open times you can choose: December 22") && !row.body.includes("Open times you can choose: January 1")), "blackout drafts do not offer the closed days");
check(blackoutStore.events.filter((row) => row.kind === "blackout_redirect").length === 2, "blackout redirects are logged");

const allowed = jobber();
const allowedStore = createMemoryStore();
allowedStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
await confirmBooking(allowedStore, allowed, base({ dedupeKey: "jan2", start: jan2, offeredSlots: openSlots, email: "back@example.com" }), nowMs);
check(allowed.calls.length === 1 && allowedStore.bookingVisits.size === 1, "January 2 can be booked");

const factStore = createMemoryStore();
factStore.facts.set(HOLIDAY_BLACKOUT_FACT, { start: "2027-01-02", end: "2027-01-02" });
factStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
const factJobber = jobber();
await confirmBooking(
  factStore,
  factJobber,
  base({ dedupeKey: "fact-jan2", start: jan2, offeredSlots: [{ start: jan2 }, { start: jan4 }], email: "fact@example.com" }),
  nowMs
);
check(factJobber.calls.length === 0 && [...factStore.outbox.values()][0]?.body.includes("January 4, 2027"), "a preppy fact blackout replaces the constant");

const coiStore = createMemoryStore();
coiStore.buildings.set("need", { id: "need", name: "Cap Tower", vendor_status: "packet_sent" });
const coiContact = await coiStore.insertContact({
  id: "ct-coi",
  kind: "resident",
  email_normalized: "coi@example.com",
  building_id: "need",
  unit_number: "12",
  lang: "en",
});
const coiJobber = jobber();
await confirmBooking(
  coiStore,
  coiJobber,
  base({
    dedupeKey: "coi",
    email: "coi@example.com",
    contactId: coiContact.id,
    buildingName: "Cap Tower",
    buildingId: "need",
    unit: "12",
  }),
  nowMs
);
const coiDraft = [...coiStore.outbox.values()].find((row) => row.kind === "booking_confirmation");
const coiFlags = (coiDraft?.meta_json?.ops_flags as string[] | undefined) ?? [];
check(coiFlags.includes(COI_NEEDED_FLAG) && coiJobber.notes.length === 0, "a missing vendor COI flags Geoffrey and does not claim the file");
check(!/insured|insurance|certificate|\bCOI\b|bonded|licensed/i.test(coiDraft?.body ?? ""), "the COI card does not put an insurance claim in the draft");
const session = signSession("session-secret-value", nowMs, "csrf-token-value");
const queueResponse = await handleOpsQueue(
  new Request("https://quote.preppyservices.com/api/ops/queue", { headers: { cookie: `preppy_ops_session=${session}` } }),
  {
    env: { OPS_OWNER_PASSWORD: "owner-password-value", OPS_OWNER_SESSION_SECRET: "session-secret-value" },
    store: coiStore,
    gmail: { configured: false, async send() { return { id: "no" }; } },
    nowMs,
  }
);
const queue = (await queueResponse.json()) as { outbox?: Array<{ flags?: string[]; kind?: string | null }> };
const coiCard = queue.outbox?.find((card) => card.kind === "booking_confirmation");
check(queueResponse.status === 200 && coiCard?.flags?.includes(COI_NEEDED_FLAG), "the ops card shows COI needed, ask Geoffrey");

const quoteStore = createMemoryStore();
quoteStore.buildings.set("gp", { id: "gp", name: "Gran Paraiso", vendor_status: "approved" });
const quoteCalls: string[] = [];
await processJobberEvent(
  quoteStore,
  {
    configured: true,
    async invoice() {
      return null;
    },
    async job() {
      return null;
    },
    async quote() {
      return {
        id: "quote-1",
        status: "approved",
        total: granParaiso,
        clientId: null,
        clientEmail: "quote@example.com",
        jobId: "job-quote",
        scheduledStart: jan6,
        buildingName: "Gran Paraiso",
        line: "02",
        unit: "804",
        services: "Balcony glass",
      };
    },
    async ensureVisit(input) {
      quoteCalls.push(input.start);
      return { visitId: "visit-quote", jobId: "job-quote", created: true };
    },
    async noteOnJob() {
      return true;
    },
  },
  { data: { webHookEvent: { topic: "QUOTE_APPROVED", itemId: "quote-1", occurredAt: nowIso } } },
  nowIso,
  nowMs
);
check(quoteCalls.length === 1 && [...quoteStore.outbox.values()].filter((row) => row.kind === "booking_confirmation").length === 1, "an approved quote creates one visit and one draft");

const widgetStore = createMemoryStore();
widgetStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
const widgetJobber = jobber();
const widgetResponse = await handleJobberBooking(
  new Request("https://quote.preppyservices.com/api/booking/jobber", {
    method: "POST",
    headers: { Origin: "https://quote.preppyservices.com", "Content-Type": "application/json" },
    body: JSON.stringify({
      bookingId: "BK-200",
      status: "ok",
      start: jan5,
      slot: "Tue Jan 5, 9:00 AM",
      building: "One Paraiso",
      line: "01",
      unit: "1204",
      priceShown: oneParaiso,
      intro: false,
      name: "Ada Lovelace",
      email: "ada@example.com",
      phone: "3055550199",
      services: "Balcony glass",
    }),
  }),
  {
    env: {},
    fetch: async () => new Response("no"),
    confirm: async (booking) => {
      await confirmWidgetBooking(widgetStore, widgetJobber, booking, nowMs);
    },
  }
);
check(widgetResponse.status === 202 && widgetJobber.calls.length === 1 && widgetStore.outbox.size === 1, "a widget booking drafts a confirmation and a visit");
check(readFileSync(join(root, "app/api/booking/jobber/route.ts"), "utf8").includes("confirmWidgetBooking"), "the booking route uses the confirmation engine");
check(readFileSync(join(root, "lib/v7/jobber-hook.ts"), "utf8").includes("confirmPaidInvoice"), "the webhook path uses the confirmation engine");

const remindStore = createMemoryStore();
remindStore.buildings.set("op", { id: "op", name: "One Paraiso", vendor_status: "approved" });
const remindContact = await remindStore.insertContact({
  id: "ct-remind",
  kind: "resident",
  email_normalized: "remind@example.com",
  building_id: "op",
  unit_number: "1204",
  lang: "en",
});
const clearedContact = await remindStore.insertContact({
  id: "ct-cleared",
  kind: "resident",
  email_normalized: "cleared@example.com",
  building_id: "op",
  unit_number: "1205",
  lang: "en",
});
await confirmBooking(
  remindStore,
  jobber(),
  base({ dedupeKey: "remind", start: dec8, email: "remind@example.com", contactId: remindContact.id, accessCleared: false }),
  nowMs
);
await confirmBooking(
  remindStore,
  jobber(),
  base({ dedupeKey: "cleared", start: at("2026-12-08", 13), email: "cleared@example.com", contactId: clearedContact.id, accessCleared: true, unit: "1205" }),
  nowMs
);
const quiet = await handleFollowupClock(
  new Request("https://quote.preppyservices.com/api/cron/followup-clock", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: remindStore, nowMs: closedMs }
);
const quietBody = (await quiet.json()) as { reminders?: number };
const open = await handleFollowupClock(
  new Request("https://quote.preppyservices.com/api/cron/followup-clock", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: remindStore, nowMs: reminderMs }
);
const again = await handleFollowupClock(
  new Request("https://quote.preppyservices.com/api/cron/followup-clock", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: remindStore, nowMs: reminderMs }
);
const reminders = [...remindStore.outbox.values()].filter((row) => row.kind === "access_reminder");
const reminderEvents = remindStore.events.filter((row) => row.kind === "access_reminder" && row.detail.created === true);
check(quiet.status === 200 && quietBody.reminders === 0, "the day before reminder waits for outreach hours");
check(open.status === 200 && again.status === 200 && reminders.length === 1 && reminders[0]?.status === "ready_for_joe", "the day before reminder fires once");
check(reminders[0]?.recipient === "remind@example.com" && reminders[0]?.body.includes("Arrival is 9 AM or later."), "the reminder is for the visit that is not cleared");
check(preflightPassed(runPreflight({ body: reminders[0]?.body ?? "", subject: reminders[0]?.subject })), "the reminder passes preflight");
check(reminderEvents.length === 1 && reminderEvents[0]?.source === "booking", "the reminder result is one booking ops event");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 booking confirmation tests passed");

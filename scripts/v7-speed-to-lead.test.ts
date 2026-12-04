/**
 * Speed to lead: one internal alert when a draft is ready, one alarm at 30 minutes,
 * business hours only, and a single catch up when the desk opens.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { handleFollowupClock } from "../lib/v7/followup-clock.ts";
import { HEALTH_SENDER, lockHealthRecipient } from "../lib/v7/health-report.ts";
import { DAILY_SEND_CAP, nyDayWindow } from "../lib/v7/safe-send.ts";
import { alertWindowOpen, runSpeedToLead, type AlertMailClient } from "../lib/v7/speed-to-lead.ts";
import { createMemoryStore, type V7Store } from "../lib/v7/store.ts";
import type { OutboxRow } from "../lib/v7/types.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PASS = { status: "PASS" as const, violations: [] as [] };

const FRIDAY_10 = Date.parse("2026-12-04T15:00:00.000Z");
const FRIDAY_1029 = Date.parse("2026-12-04T15:29:00.000Z");
const FRIDAY_1030 = Date.parse("2026-12-04T15:30:00.000Z");
const FRIDAY_1045 = Date.parse("2026-12-04T15:45:00.000Z");
const FRIDAY_11 = Date.parse("2026-12-04T16:00:00.000Z");
const FRIDAY_1830 = Date.parse("2026-12-04T23:30:00.000Z");
const FRIDAY_19 = Date.parse("2026-12-05T00:00:00.000Z");
const SATURDAY_8 = Date.parse("2026-12-05T13:00:00.000Z");
const SATURDAY_930 = Date.parse("2026-12-05T14:30:00.000Z");
const SATURDAY_1530 = Date.parse("2026-12-05T20:30:00.000Z");
const SATURDAY_16 = Date.parse("2026-12-05T21:00:00.000Z");
const SUNDAY_10 = Date.parse("2026-12-06T15:00:00.000Z");
const MONDAY_829 = Date.parse("2026-12-07T13:29:00.000Z");
const MONDAY_830 = Date.parse("2026-12-07T13:30:00.000Z");
const MONDAY_845 = Date.parse("2026-12-07T13:45:00.000Z");

const BANNED = [
  "DRAFTBODYTOKEN",
  "ADDRESSTOKEN",
  "UNITTOKEN12B",
  "ada.secret@example.com",
  "luis.secret@example.com",
  "nia.cole@example.com",
  "omar.vega@example.com",
  "305-555-0199",
  "+13055550199",
  "@example.com",
  "Secret",
  "Cole",
  "Vega",
  "sent already",
];

type Sent = { from: string; to: string; subject: string; body: string };

function mailer(sent: Sent[], configured = true): AlertMailClient {
  return {
    configured,
    async send(input) {
      sent.push({ from: input.from, to: input.to, subject: input.subject, body: input.body });
      return { id: `m-${sent.length}` };
    },
  };
}

function strayDash(text: string): boolean {
  return /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212-]/.test(text.split("305-414-0305").join(""));
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

async function seedCap(store: ReturnType<typeof createMemoryStore>, at: string): Promise<void> {
  for (let i = 0; i < DAILY_SEND_CAP; i += 1) {
    const row = await store.insertOutbox(
      {
        channel: "gmail",
        recipient: `cap${i}@example.com`,
        sender: "info@preppyservices.com",
        subject: "Cap",
        body: "sent already",
        status: "ready_for_joe",
        preflight_report_json: PASS,
        created_by: "test",
        kind: "yes",
        dedupe_key: `cap:${at}:${i}`,
      },
      at
    );
    if (row === "duplicate" || row === "blocked") throw new Error("cap seed blocked");
    await store.updateOutbox(row.id, { status: "sent", sent_at: at });
  }
}

async function seedDraft(
  store: ReturnType<typeof createMemoryStore>,
  opts: {
    name: string | null;
    email: string;
    kind: string;
    subject: string;
    createdAt: number;
    receivedAt: number;
    messageId: string;
  }
): Promise<OutboxRow> {
  const contact = await store.insertContact({
    kind: "resident",
    display_name: opts.name,
    email_normalized: opts.email,
    phone_e164: "+13055550199",
    unit_number: "UNITTOKEN12B",
  });
  await store.insertMessage({
    channel: "gmail",
    direction: "inbound",
    provider_message_id: opts.messageId,
    thread_key: null,
    mailbox: "info@preppyservices.com",
    contact_id: contact.id,
    from_handle: opts.email,
    to_handle: "info@preppyservices.com",
    body_text: `ADDRESSTOKEN ${opts.email}`,
    received_at: iso(opts.receivedAt),
    is_real_human: true,
    parsed_intent: "yes",
    parser_json: null,
  });
  const row = await store.insertOutbox(
    {
      channel: "gmail",
      recipient: opts.email,
      sender: "info@preppyservices.com",
      subject: opts.subject,
      body: `DRAFTBODYTOKEN call 305-555-0199 ${opts.email}`,
      status: "ready_for_joe",
      preflight_report_json: PASS,
      created_by: "test",
      kind: opts.kind,
      contact_id: contact.id,
      source_message_id: opts.messageId,
      dedupe_key: opts.messageId,
    },
    iso(opts.createdAt)
  );
  if (row === "duplicate" || row === "blocked") throw new Error(`draft blocked ${opts.messageId}`);
  return row;
}

function checkMail(sent: Sent[], label: string): void {
  check(sent.length > 0, `${label} sent mail`);
  for (const mail of sent) {
    const text = `${mail.subject}\n${mail.body}`;
    check(mail.from === HEALTH_SENDER, `${label} uses the health sender`);
    check(mail.to === "josephlanigan@gmail.com", `${label} recipient is locked`);
    check(!mail.to.includes("example.com"), `${label} does not go to a customer`);
    check(mail.body.includes("https://quote.preppyservices.com/ops"), `${label} links to the desk`);
    check(!strayDash(text), `${label} has no dash except the business phone`);
    for (const token of BANNED) check(!text.includes(token), `${label} leaks ${token}`);
  }
}

async function alertCount(store: V7Store, kind: string, outboxId?: string): Promise<number> {
  const events = await store.listOpsEvents();
  return events.filter((event) => {
    if (event.source !== "alerts" || event.kind !== kind || event.ok !== true) return false;
    if (!outboxId) return true;
    return event.detail.outboxId === outboxId;
  }).length;
}

check(alertWindowOpen(FRIDAY_10) && alertWindowOpen(FRIDAY_1830), "weekday hours run from 8:30 AM through 6:30 PM");
check(!alertWindowOpen(FRIDAY_19), "7 PM on a weekday is closed");
check(!alertWindowOpen(SUNDAY_10), "Sunday is closed");
check(!alertWindowOpen(MONDAY_829) && alertWindowOpen(MONDAY_830), "Monday opens at 8:30 AM");
check(!alertWindowOpen(SATURDAY_8) && alertWindowOpen(SATURDAY_930) && alertWindowOpen(SATURDAY_1530) && !alertWindowOpen(SATURDAY_16), "Saturday hours run from 9:30 AM through 3:30 PM");

let locked = false;
try {
  lockHealthRecipient("ada.secret@example.com");
} catch (error) {
  locked = error instanceof Error && error.message === "health_recipient_locked";
}
check(locked, "the recipient is locked");
check(lockHealthRecipient() === "josephlanigan@gmail.com", "the locked recipient is Joe");

const friday = createMemoryStore();
check(friday.facts.get("ops.sending_enabled") === false, "sending stays off");
await seedCap(friday, iso(FRIDAY_10));
const day = nyDayWindow(FRIDAY_10);
const capped = await friday.countSentBetween(day.startIso, day.endIso);
check(capped === DAILY_SEND_CAP, "the day starts at the customer cap");
const ada = await seedDraft(friday, {
  name: "Ada Secret",
  email: "ada.secret@example.com",
  kind: "yes",
  subject: "Balcony quote",
  createdAt: FRIDAY_10,
  receivedAt: FRIDAY_10 - 12 * 60 * 1000,
  messageId: "ada-inbound",
});
const fridaySent: Sent[] = [];
const fridayMail = mailer(fridaySent);
await runSpeedToLead(friday, fridayMail, FRIDAY_10);
check(fridaySent.length === 1, "a new draft alerts once");
const first = fridaySent[0];
check(first?.subject === "New draft for Joe", "a single new draft has its own subject");
check(first?.body.includes("A draft is ready for you."), "the new draft email says a draft is ready");
check(first?.body.includes("Kind: yes"), "the new draft email names the kind");
check(first?.body.includes("Customer: Ada"), "the new draft email uses the first name");
check(first?.body.includes("Subject: Balcony quote"), "the new draft email names the subject");
check(first?.body.includes("Inbound: 12 minutes ago"), "the new draft email says how long ago the inbound arrived");
check(!first?.body.includes("Catch up."), "a fresh draft is not a catch up");
checkMail(fridaySent, "new draft");
await runSpeedToLead(friday, fridayMail, FRIDAY_10);
check(fridaySent.length === 1, "the dedupe holds");
check(await alertCount(friday, "new_draft", ada.id) === 1, "one new_draft event is stored");
await runSpeedToLead(friday, fridayMail, FRIDAY_1029);
check(fridaySent.length === 1, "a draft under 30 minutes does not alarm");
await runSpeedToLead(friday, fridayMail, FRIDAY_1030);
check(fridaySent.length === 2, "the 30 minute alarm fires once");
check(fridaySent[1]?.body.includes("1 draft has waited 30 minutes or more."), "the alarm names the count");
check(fridaySent[1]?.body.includes("Oldest wait: 30 minutes."), "the alarm names the oldest wait");
check(!fridaySent[1]?.body.includes("DRAFTBODYTOKEN"), "the alarm has no draft body");
checkMail(fridaySent, "alarm");
await runSpeedToLead(friday, fridayMail, FRIDAY_1045);
check(fridaySent.length === 2, "the alarm dedupe holds");
check(await alertCount(friday, "queue_alarm", ada.id) === 1, "one queue_alarm event is stored");
const stillReady = await friday.getOutbox(ada.id);
check(stillReady?.status === "ready_for_joe", "an alert does not approve or send the draft");
check((await friday.countSentBetween(day.startIso, day.endIso)) === DAILY_SEND_CAP, "the cap is unaffected");
check(friday.facts.get("ops.sending_enabled") === false, "alerts do not turn sending on");

const pair = createMemoryStore();
const pairSent: Sent[] = [];
await seedDraft(pair, {
  name: "Nia Cole",
  email: "nia.cole@example.com",
  kind: "photos",
  subject: "Window quote",
  createdAt: FRIDAY_11,
  receivedAt: FRIDAY_11 - 4 * 60 * 1000,
  messageId: "nia-inbound",
});
await seedDraft(pair, {
  name: null,
  email: "omar.vega@example.com",
  kind: "followup_1h",
  subject: "Your Preppy Services quote",
  createdAt: FRIDAY_11,
  receivedAt: FRIDAY_11 - 4 * 60 * 1000,
  messageId: "omar-inbound",
});
await runSpeedToLead(pair, mailer(pairSent), FRIDAY_11);
check(pairSent.length === 1, "several drafts in one tick share one email");
check(pairSent[0]?.subject === "New drafts for Joe", "a combined alert names more than one draft");
check(pairSent[0]?.body.includes("2 drafts are ready for you."), "the combined alert counts the drafts");
check(pairSent[0]?.body.includes("Customer: Nia"), "the combined alert names the first customer");
check(pairSent[0]?.body.includes("Customer: a customer"), "a missing name becomes a customer");
check(pairSent[0]?.body.includes("Kind: photos") && pairSent[0]?.body.includes("Kind: followup_1h"), "the combined alert keeps each kind");
check(pairSent[0]?.body.includes("Subject: Window quote") && pairSent[0]?.body.includes("Subject: Your Preppy Services quote"), "the combined alert keeps each subject");
check(pairSent[0]?.body.includes("Inbound: 4 minutes ago"), "the combined alert ages the inbound");
checkMail(pairSent, "combined");
check((await pair.listOpsEvents()).filter((event) => event.source === "alerts" && event.kind === "new_draft").length === 2, "each draft gets its own new_draft event");

const closed = createMemoryStore();
const closedSent: Sent[] = [];
await seedDraft(closed, {
  name: "Ada Secret",
  email: "ada.secret@example.com",
  kind: "yes",
  subject: "Balcony quote",
  createdAt: FRIDAY_19,
  receivedAt: FRIDAY_19,
  messageId: "evening-inbound",
});
await runSpeedToLead(closed, mailer(closedSent), FRIDAY_19);
await runSpeedToLead(closed, mailer(closedSent), SUNDAY_10);
check(closedSent.length === 0, "nothing sends on Sunday or at 7 PM on a weekday");
check(await alertCount(closed, "new_draft") === 0, "a held draft is not marked sent");

const weekend = createMemoryStore();
const weekendSent: Sent[] = [];
const weekendMail = mailer(weekendSent);
await seedDraft(weekend, {
  name: "Ada Secret",
  email: "ada.secret@example.com",
  kind: "yes",
  subject: "Balcony quote",
  createdAt: SUNDAY_10,
  receivedAt: SUNDAY_10,
  messageId: "sunday-ada",
});
await seedDraft(weekend, {
  name: null,
  email: "luis.secret@example.com",
  kind: "photos",
  subject: "Window quote",
  createdAt: SUNDAY_10,
  receivedAt: SUNDAY_10,
  messageId: "sunday-luis",
});
await runSpeedToLead(weekend, weekendMail, SUNDAY_10);
await runSpeedToLead(weekend, weekendMail, MONDAY_829);
check(weekendSent.length === 0, "Sunday and early Monday hold the alerts");
await runSpeedToLead(weekend, weekendMail, MONDAY_830);
check(weekendSent.length === 1, "there's one catch-up email at Monday 8:30");
check(weekendSent[0]?.body.includes("Catch up."), "the Monday email is a catch up");
check(weekendSent[0]?.body.includes("2 drafts are still waiting."), "the catch up covers everything still waiting");
check(weekendSent[0]?.body.includes("Customer: Ada") && weekendSent[0]?.body.includes("Customer: a customer"), "the catch up names each waiting customer once");
check(weekendSent[0]?.body.includes("Kind: yes") && weekendSent[0]?.body.includes("Kind: photos"), "the catch up keeps each kind");
check(weekendSent[0]?.body.includes("Oldest wait:"), "the catch up includes the oldest wait");
checkMail(weekendSent, "catch up");
await runSpeedToLead(weekend, weekendMail, MONDAY_845);
check(weekendSent.length === 1, "the catch up does not repeat");
check(await alertCount(weekend, "new_draft") === 2, "the catch up records one new_draft event per draft");
check(await alertCount(weekend, "queue_alarm") === 2, "the catch up records one queue_alarm event per overdue draft");

const saturday = createMemoryStore();
const saturdaySent: Sent[] = [];
const saturdayMail = mailer(saturdaySent);
await seedDraft(saturday, {
  name: "Ada Secret",
  email: "ada.secret@example.com",
  kind: "followup_1h",
  subject: "Balcony quote",
  createdAt: SATURDAY_8,
  receivedAt: SATURDAY_8,
  messageId: "saturday-early",
});
await runSpeedToLead(saturday, saturdayMail, SATURDAY_8);
check(saturdaySent.length === 0, "Saturday before 9:30 holds the alert");
await runSpeedToLead(saturday, saturdayMail, SATURDAY_930);
check(saturdaySent.length === 1 && saturdaySent[0]?.body.includes("Catch up."), "Saturday 9:30 sends one catch up");
await seedDraft(saturday, {
  name: "Nia Cole",
  email: "nia.cole@example.com",
  kind: "yes",
  subject: "Window quote",
  createdAt: SATURDAY_16,
  receivedAt: SATURDAY_16,
  messageId: "saturday-late",
});
await runSpeedToLead(saturday, saturdayMail, SATURDAY_16);
check(saturdaySent.length === 1, "Saturday after 3:30 holds a new draft");

const edge = createMemoryStore();
const edgeSent: Sent[] = [];
await seedDraft(edge, {
  name: "Ada Secret",
  email: "ada.secret@example.com",
  kind: "yes",
  subject: "Balcony quote",
  createdAt: FRIDAY_1830,
  receivedAt: FRIDAY_1830,
  messageId: "edge-inbound",
});
await runSpeedToLead(edge, mailer(edgeSent), FRIDAY_1830);
check(edgeSent.length === 1 && edgeSent[0]?.subject === "New draft for Joe", "6:30 PM still sends a new draft");
checkMail(edgeSent, "6:30");

const dark = createMemoryStore();
const darkSent: Sent[] = [];
await seedDraft(dark, {
  name: "Ada Secret",
  email: "ada.secret@example.com",
  kind: "yes",
  subject: "Balcony quote",
  createdAt: FRIDAY_10,
  receivedAt: FRIDAY_10,
  messageId: "dark-inbound",
});
await runSpeedToLead(dark, mailer(darkSent, false), FRIDAY_10);
check(darkSent.length === 0, "an unconfigured mailbox does not send");
const errors = (await dark.listOpsEvents()).filter((event) => event.source === "alerts" && event.kind === "error");
check(errors.length === 1 && errors[0]?.ok === false, "an unconfigured mailbox logs an alert error");
check(JSON.stringify(errors[0]?.detail) === JSON.stringify({ status: 503 }), "the alert error stores a status only");
await runSpeedToLead(dark, mailer(darkSent, true), FRIDAY_10);
check(darkSent.length === 1, "a later configured tick still sends the held draft");

const clock = createMemoryStore();
const clockSent: Sent[] = [];
const clockMail = mailer(clockSent);
const denied = await handleFollowupClock(new Request("https://quote.preppyservices.com/api/cron/followup-clock"), {
  cronSecret: "cron",
  store: clock,
  gmail: clockMail,
  nowMs: FRIDAY_10,
});
check(denied.status === 401 && clockSent.length === 0, "an unauthorized clock does not send");
await seedDraft(clock, {
  name: "Ada Secret",
  email: "ada.secret@example.com",
  kind: "yes",
  subject: "Balcony quote",
  createdAt: FRIDAY_10,
  receivedAt: FRIDAY_10 - 12 * 60 * 1000,
  messageId: "clock-inbound",
});
const clocked = await handleFollowupClock(
  new Request("https://quote.preppyservices.com/api/cron/followup-clock", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: clock, gmail: clockMail, nowMs: FRIDAY_10 }
);
const clockBody = (await clocked.json()) as { ok?: boolean; alertSent?: number };
check(clocked.status === 200 && clockBody.ok === true && clockBody.alertSent === 1 && clockSent.length === 1, "the followup clock sends the alert");
checkMail(clockSent, "clock");
const again = await handleFollowupClock(
  new Request("https://quote.preppyservices.com/api/cron/followup-clock", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: clock, gmail: clockMail, nowMs: FRIDAY_10 }
);
const againBody = (await again.json()) as { alertSent?: number };
check(again.status === 200 && againBody.alertSent === 0 && clockSent.length === 1, "the followup clock dedupes the alert");

const speedSource = readFileSync(join(root, "lib/v7/speed-to-lead.ts"), "utf8");
const clockSource = readFileSync(join(root, "lib/v7/followup-clock.ts"), "utf8");
const routeSource = readFileSync(join(root, "app/api/cron/followup-clock/route.ts"), "utf8");
const vercel = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as { crons: Array<{ path: string }> };
check(speedSource.includes("lockHealthRecipient"), "alerts lock the health recipient");
check(!speedSource.includes("DAILY_SEND_CAP") && !speedSource.includes("safe-send") && !speedSource.includes("sending_enabled"), "alerts do not use the customer send path");
check(clockSource.includes("runSpeedToLead"), "the followup clock runs the alerts");
check(routeSource.includes("gmailClientFromEnv"), "the followup route uses the gmail mailbox client");
check(
  vercel.crons.map((cron) => cron.path).join(",") ===
    "/api/cron/gmail-watch,/api/cron/followup-clock,/api/cron/attribution-sync,/api/cron/gmail-poll,/api/cron/ops-health",
  "no new cron was added"
);

const detailEvents = [
  ...(await friday.listOpsEvents()),
  ...(await pair.listOpsEvents()),
  ...(await weekend.listOpsEvents()),
  ...(await dark.listOpsEvents()),
].filter((event) => event.source === "alerts");
for (const event of detailEvents) {
  const keys = Object.keys(event.detail).sort().join(",");
  if (event.kind === "error") check(keys === "status", "an alert error detail is a status only");
  else check(keys === "outboxId", "an alert detail is the outbox id only");
  const blob = JSON.stringify(event.detail);
  for (const token of BANNED) check(!blob.includes(token), "an alert event leaks private text");
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 speed to lead tests passed");

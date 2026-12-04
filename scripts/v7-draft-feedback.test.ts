/**
 * Review draft link and ops draft-feedback learning.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { GOOGLE_REVIEW_URL, reviewRequestBody } from "../lib/v7/copy.ts";
import { classifyDraftEdit, mondayIsoWeek, recordDraftOutcomes } from "../lib/v7/draft-feedback.ts";
import { processInboundGmail } from "../lib/v7/gmail-reply-loop.ts";
import { handleOpsApprove } from "../lib/v7/ops-desk.ts";
import { handleOpsHealth } from "../lib/v7/ops-health.ts";
import { signSession } from "../lib/v7/ops-auth.ts";
import { preflightPassed, runPreflight } from "../lib/v7/preflight.ts";
import { createMemoryStore, createPostgrestStore } from "../lib/v7/store.ts";
import type { DraftFeedbackAction, DraftFeedbackInsert } from "../lib/v7/types.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nowMs = Date.parse("2026-12-04T15:00:00.000Z");
const nowIso = new Date(nowMs).toISOString();
const ownerEnv = { OPS_OWNER_PASSWORD: "owner-password-value", OPS_OWNER_SESSION_SECRET: "session-secret-value" };
const STALE_REVIEW_URL = "https://g.page/r/CfXsTHnU8MenEBM";
const REVIEW_BODY = "Hello, thank you for choosing Preppy Services. If you have a moment, an honest Google review of your visit helps your neighbors find us: https://g.page/r/CZngzVX9XfijEBM/review Call or text 305-414-0305.";
const INSIDE_BODY = "INSIDEBODYTEXT Call or text 305-414-0305.";
const POISON_BODY = "ZEBRAQUILLBODY Call or text 305-414-0305.";

const session = signSession(ownerEnv.OPS_OWNER_SESSION_SECRET, nowMs, "csrf-token-value");
const headers = {
  cookie: `preppy_ops_session=${session}`,
  origin: "https://quote.preppyservices.com",
  host: "quote.preppyservices.com",
  "x-ops-csrf": "csrf-token-value",
  "Content-Type": "application/json",
};
const gmail = {
  configured: true,
  async listHistory() {
    return { historyId: "1", messages: [] as never[] };
  },
  async watch() {
    return { historyId: "1", expiration: "1" };
  },
  async send() {
    return { id: "health-1" };
  },
};

function approve(store: ReturnType<typeof createMemoryStore>, id: string, payload: Record<string, unknown>) {
  return handleOpsApprove(
    new Request("https://quote.preppyservices.com/api/ops/approve", {
      method: "POST",
      headers,
      body: JSON.stringify({ id, ...payload }),
    }),
    { env: ownerEnv, store, gmail, nowMs }
  );
}

async function ready(store: ReturnType<typeof createMemoryStore>, body: string, kind: string, dedupe: string, subject = "Preppy Services") {
  const row = await store.insertOutbox(
    {
      channel: "gmail",
      recipient: "neighbor@example.com",
      sender: "info@preppyservices.com",
      subject,
      body,
      status: "ready_for_joe",
      preflight_report_json: { status: "PASS", violations: [] },
      created_by: "test",
      kind,
      dedupe_key: dedupe,
    },
    nowIso
  );
  if (row === "duplicate" || row === "blocked") throw new Error(dedupe);
  return row;
}

const copySource = readFileSync(join(root, "lib/v7/copy.ts"), "utf8");
check(GOOGLE_REVIEW_URL === "https://g.page/r/CZngzVX9XfijEBM/review", "GOOGLE_REVIEW_URL is the verified short link");
check(reviewRequestBody() === REVIEW_BODY, "the review body is the exact neutral draft");
check(reviewRequestBody().includes(GOOGLE_REVIEW_URL), "the review body contains the verified URL");
check(!reviewRequestBody().includes("CfXsTHnU8MenEBM") && !copySource.includes("CfXsTHnU8MenEBM"), "the review copy has no stale g.page link");
check(!reviewRequestBody().includes(STALE_REVIEW_URL), "the review body does not use the stale review URL");
check(!/\bstars?\b|\brating\b|\bdiscount\b|\bgift\b|\bcoupon\b|\bincentive\b/i.test(reviewRequestBody()), "the review body has no star, rating, or incentive ask");
const withoutPhone = reviewRequestBody().split("305-414-0305").join("");
check(!/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212-]/.test(withoutPhone), "the review body has no dash outside the phone number");
check(preflightPassed(runPreflight({ body: reviewRequestBody(), subject: "Your visit with Preppy Services" })), "preflight allows the verified review URL");

const desk = createMemoryStore();
const plainBody = "Hello, we noted your yes. Call or text 305-414-0305.";
const plain = await ready(desk, plainBody, "yes", "plain");
const editedDraft = await ready(desk, plainBody, "google_review", "edited");
const rejected = await ready(desk, plainBody, "yes", "reject");
const returned = await ready(desk, plainBody, "followup_24h", "return");

const plainResponse = await approve(desk, plain.id, { action: "approve" });
const editedResponse = await approve(desk, editedDraft.id, {
  action: "approve",
  edited_subject: "Your visit",
  edited_body: "Hello, we noted your yes today. Call or text 305-414-0305.",
});
const rejectResponse = await approve(desk, rejected.id, { action: "reject" });
const returnResponse = await approve(desk, returned.id, { action: "hold" });

check(plainResponse.status === 200 && desk.outbox.get(plain.id)?.status === "approved", "approve unchanged still approves");
check(editedResponse.status === 200 && desk.outbox.get(editedDraft.id)?.status === "approved", "approve with edits still approves");
check(rejectResponse.status === 200 && desk.outbox.get(rejected.id)?.status === "canceled", "reject cancels the draft");
check(returnResponse.status === 200 && desk.outbox.get(returned.id)?.status === "draft", "hold sends the draft back to draft");

const byId = new Map(desk.feedback.map((row) => [row.outbox_id, row]));
const plainRow = byId.get(plain.id);
const editedRow = byId.get(editedDraft.id);
const rejectedRow = byId.get(rejected.id);
const returnedRow = byId.get(returned.id);
check(desk.feedback.length === 4, "each draft action writes one feedback row");
check(plainRow?.action === "approved" && plainRow.subject_changed === false && plainRow.body_changed === false, "approve unchanged records approved");
check(plainRow?.diff === "" && plainRow.chars_added === 0 && plainRow.chars_removed === 0, "an unchanged approve has an empty diff");
check(plainRow?.original_body === plainBody && plainRow.final_body === plainBody, "an unchanged approve keeps the original body");
check(editedRow?.action === "edited" && editedRow.subject_changed === true && editedRow.body_changed === true, "an edited approve records edited");
check(!!editedRow?.diff.includes("today") && !!editedRow.diff.includes("Your visit") && !!editedRow.diff.includes("-"), "the edited diff contains the body and subject change");
check(editedRow?.original_body === plainBody && editedRow.final_body.includes("today") === true, "the edited row keeps the original and final body");
check((editedRow?.chars_added ?? 0) > 0, "an edit records chars added");
check(rejectedRow?.action === "rejected" && rejectedRow.body_changed === false, "reject records rejected");
check(rejectedRow?.reject_reason === null && rejectedRow?.edit_type === null, "reject without a reason stores a null reason");
check(returnedRow?.action === "returned" && returnedRow.kind === "followup_24h", "hold records returned");
check(plainRow?.intent === null && plainRow?.template_id === null && plainRow?.edit_type === null, "an approve without draft meta stores null intent and template");
check(editedRow?.edit_type === "tone", "the small wording edit is classified as tone");

const failed = createMemoryStore();
const failedDraft = await ready(failed, plainBody, "yes", "fail");
failed.insertDraftFeedback = async () => {
  const error = new Error("draft_feedback_write_failed");
  (error as { status?: number }).status = 503;
  throw error;
};
const failedResponse = await approve(failed, failedDraft.id, { action: "approve" });
const failure = failed.events.find((row) => row.kind === "feedback_write_failed");
const failureKeys = Object.keys(failure?.detail ?? {}).sort();
check(failedResponse.status === 200 && failed.outbox.get(failedDraft.id)?.status === "approved", "a feedback write failure still approves");
check(failed.feedback.length === 0, "a failed feedback write does not leave a row");
check(failure?.source === "ops" && failure.ok === false, "a feedback write failure logs an ops event");
check(failure?.detail.outbox_id === failedDraft.id && failure.detail.status === 503, "the failure detail has the outbox id and HTTP status");
check(failureKeys.join(",") === "outbox_id,status", "the failure detail has no other fields");
check(!JSON.stringify(failure ?? {}).includes(plainBody) && !JSON.stringify(failure ?? {}).includes("neighbor@example.com"), "the failure log has no body or recipient");

const mondayMs = Date.parse("2026-12-07T13:00:00.000Z");
const week = mondayIsoWeek(mondayMs);
check(week != null, "Monday 13:00 UTC is Monday in America/New_York");
check(mondayIsoWeek(Date.parse("2026-12-06T18:00:00.000Z")) === null, "Sunday afternoon ET is not a weekly day");
check(mondayIsoWeek(Date.parse("2026-12-07T04:30:00.000Z")) === null, "Monday morning UTC is still Sunday in America/New_York");
check(mondayIsoWeek(Date.parse("2026-12-08T13:00:00.000Z")) === null, "Tuesday is not a weekly day");

const weekly = createMemoryStore();
const insideAt = new Date(mondayMs - 2 * 24 * 60 * 60 * 1000).toISOString();
const outsideAt = new Date(mondayMs - 8 * 24 * 60 * 60 * 1000).toISOString();
const seeds: Array<Partial<DraftFeedbackInsert> & { action: DraftFeedbackAction; created_at: string }> = [
  { action: "approved", kind: "google_review", chars_added: 1, chars_removed: 0, created_at: insideAt, original_body: INSIDE_BODY, final_body: INSIDE_BODY },
  { action: "edited", kind: "google_review", chars_added: 3, chars_removed: 2, created_at: insideAt, original_body: INSIDE_BODY, final_body: `${INSIDE_BODY} today`, diff: "--- body\n+++ body\n-old\n+today" },
  { action: "rejected", kind: "yes", chars_added: 9, chars_removed: 8, created_at: insideAt },
  { action: "returned", kind: "yes", chars_added: 4, chars_removed: 6, created_at: insideAt },
  { action: "edited", kind: "leaked_kind", chars_added: 1000, chars_removed: 1000, created_at: outsideAt, original_body: POISON_BODY, final_body: POISON_BODY, diff: POISON_BODY },
];
for (const seed of seeds) {
  await weekly.insertDraftFeedback({
    outbox_id: "ob-weekly",
    kind: seed.kind ?? "yes",
    action: seed.action,
    subject_changed: false,
    body_changed: seed.action === "edited",
    original_body: seed.original_body ?? INSIDE_BODY,
    final_body: seed.final_body ?? INSIDE_BODY,
    diff: seed.diff ?? "",
    chars_added: seed.chars_added ?? 0,
    chars_removed: seed.chars_removed ?? 0,
    intent: null,
    template_id: null,
    template_version: null,
    reject_reason: null,
    edit_type: null,
  });
  const saved = weekly.feedback[weekly.feedback.length - 1];
  if (saved) saved.created_at = seed.created_at;
}

let healthTo = "";
const healthGmail = {
  ...gmail,
  async send(input: { to: string }) {
    healthTo = input.to;
    return { id: "health-weekly" };
  },
};
const healthRequest = () =>
  new Request("https://quote.preppyservices.com/api/cron/ops-health", { headers: { Authorization: "Bearer cron" } });
const sunday = await handleOpsHealth(healthRequest(), { cronSecret: "cron", store: createMemoryStore(), gmail: healthGmail, nowMs: Date.parse("2026-12-06T18:00:00.000Z") });
check(sunday.status === 200 && sunday.ok, "Sunday health mail still sends");
const earlyMonday = await handleOpsHealth(healthRequest(), { cronSecret: "cron", store: createMemoryStore(), gmail: healthGmail, nowMs: Date.parse("2026-12-07T04:30:00.000Z") });
check(earlyMonday.status === 200, "a Monday UTC instant that is still Sunday ET still sends health mail");

const firstWeekly = await handleOpsHealth(healthRequest(), { cronSecret: "cron", store: weekly, gmail: healthGmail, nowMs: mondayMs });
const secondWeekly = await handleOpsHealth(healthRequest(), { cronSecret: "cron", store: weekly, gmail: healthGmail, nowMs: mondayMs });
const weeklyRows = weekly.events.filter((row) => row.kind === "draft_feedback_weekly");
const summary = weeklyRows[0];
const detail = summary?.detail ?? {};
const byAction = detail.by_action as { approved?: number; edited?: number; rejected?: number; returned?: number } | undefined;
const byKind = detail.by_kind as Record<string, number> | undefined;
const summaryText = JSON.stringify(summary ?? {});
check(firstWeekly.status === 200 && secondWeekly.status === 200 && healthTo === "josephlanigan@gmail.com", "the weekly summary does not change the health recipient");
check(weeklyRows.length === 1 && summary?.source === "ops" && summary.ok === true, "Monday ET writes one weekly row and a second run does not");
check(detail.week === week, "the weekly row is keyed by the ISO week");
check(byAction?.approved === 1 && byAction.edited === 1 && byAction.rejected === 1 && byAction.returned === 1, "the weekly row counts the previous 7 days by action");
check(byKind?.google_review === 2 && byKind.yes === 2 && byKind.leaked_kind == null, "the weekly row counts kinds inside the window only");
check(detail.edit_rate === 0.25, "the edit rate is edited actions over all actions");
check(detail.median_chars_added === 3.5 && detail.median_chars_removed === 4, "the weekly row has the median chars added and removed");
check(!summaryText.includes(INSIDE_BODY) && !summaryText.includes(POISON_BODY) && !summaryText.includes("neighbor@") && !summaryText.includes("original_body"), "the weekly detail has no body text or recipient");

const quiet = createMemoryStore();
await handleOpsHealth(healthRequest(), { cronSecret: "cron", store: quiet, gmail: healthGmail, nowMs: Date.parse("2026-12-06T18:00:00.000Z") });
await handleOpsHealth(healthRequest(), { cronSecret: "cron", store: quiet, gmail: healthGmail, nowMs: Date.parse("2026-12-07T04:30:00.000Z") });
await handleOpsHealth(healthRequest(), { cronSecret: "cron", store: quiet, gmail: healthGmail, nowMs: Date.parse("2026-12-08T13:00:00.000Z") });
check(quiet.events.filter((row) => row.kind === "draft_feedback_weekly").length === 0, "the weekly row is absent off Monday ET");

let postedUrl = "";
let postedBody = "";
let listedUrl = "";
let outcomeUrl = "";
let outcomePosts = 0;
const remote = createPostgrestStore(
  { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role" },
  async (input, init) => {
    const url = String(input);
    if (url.includes("/rest/v1/preppy_draft_feedback") && init?.method === "POST") {
      postedUrl = url;
      postedBody = String(init.body ?? "");
      return new Response(JSON.stringify({ message: POISON_BODY }), { status: 503 });
    }
    if (url.includes("/rest/v1/preppy_draft_feedback")) {
      listedUrl = url;
      return new Response(JSON.stringify([{ kind: "yes", action: "edited", chars_added: 4, chars_removed: 1, created_at: insideAt, original_body: POISON_BODY }]), { status: 200 });
    }
    if (url.includes("/rest/v1/preppy_draft_outcomes") && init?.method === "POST") {
      outcomePosts += 1;
      outcomeUrl = url;
      return new Response(null, { status: outcomePosts > 1 ? 409 : 201 });
    }
    return new Response("[]", { status: 200 });
  }
);
check(remote != null, "the postgrest store is configured");
let thrownStatus = -1;
let thrownMessage = "";
try {
  await remote?.insertDraftFeedback({
    outbox_id: "ob-remote",
    kind: "yes",
    action: "edited",
    subject_changed: true,
    body_changed: true,
    original_body: POISON_BODY,
    final_body: POISON_BODY,
    diff: `+${POISON_BODY}`,
    chars_added: 4,
    chars_removed: 1,
    intent: "yes",
    template_id: "reply.en.yes",
    template_version: "1",
    reject_reason: null,
    edit_type: "tone",
  });
} catch (error) {
  thrownStatus = error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : 0;
  thrownMessage = error instanceof Error ? error.message : "";
}
check(postedUrl.includes("/rest/v1/preppy_draft_feedback") && postedBody.includes("\"action\":\"edited\"") && postedBody.includes("\"template_id\":\"reply.en.yes\"") && postedBody.includes("today") === false, "feedback posts to preppy_draft_feedback");
check(thrownStatus === 503 && thrownMessage === "draft_feedback_write_failed" && !thrownMessage.includes(POISON_BODY), "a postgrest feedback failure exposes only the HTTP status");
const listed = await remote?.listDraftFeedbackBetween(outsideAt, new Date(mondayMs).toISOString());
check(listedUrl.includes("select=kind,action,chars_added,chars_removed,created_at") && !listedUrl.includes("original_body") && !listedUrl.includes("diff="), "the weekly read does not select bodies");
check(listed?.length === 1 && listed[0]?.action === "edited" && listed[0].chars_added === 4 && !JSON.stringify(listed).includes(POISON_BODY), "the weekly read drops body columns");
const firstOutcome = await remote?.insertDraftOutcome({
  outbox_id: "ob-remote",
  outcome: "replied",
  amount_cents: null,
  occurred_at: insideAt,
  source: "gmail",
});
const secondOutcome = await remote?.insertDraftOutcome({
  outbox_id: "ob-remote",
  outcome: "replied",
  amount_cents: null,
  occurred_at: insideAt,
  source: "gmail",
});
check(firstOutcome === "inserted" && secondOutcome === "duplicate", "a repeated outcome insert is a duplicate");
check(outcomeUrl.includes("/rest/v1/preppy_draft_outcomes") && outcomeUrl.includes("on_conflict=outbox_id,outcome"), "outcomes post through the unique key");
check(!outcomeUrl.includes(POISON_BODY) && !outcomeUrl.includes("neighbor@"), "the outcome url has no body or recipient");

const before = "Hello, we noted your yes. Call or text 305-414-0305.";
const typo = classifyDraftEdit(before, "Hello, we noted your yes. Call or text 305-414-0305!");
const price = classifyDraftEdit(`${before} The visit is $40.`, `${before} The visit is $50.`);
const facts = classifyDraftEdit(`${before} https://quote.preppyservices.com/book`, `${before} https://quote.preppyservices.com/access`);
const length = classifyDraftEdit(before, `${before} We can walk the balcony once building access is confirmed with the office.`);
const rewrite = classifyDraftEdit(
  "Hello, we noted your yes and will confirm the building, the unit, and the weekday before any visit is booked. Call or text 305-414-0305.",
  "Thanks for the note. A person will review the photos, the gate code, and the service day, then write back with the next step. Call or text 305-414-0305."
);
check(typo === "typo" && price === "price" && facts === "facts" && length === "length" && rewrite === "rewrite", "edit type follows diff size, dollar figures, and URLs");

const learned = createMemoryStore();
const drafted = await processInboundGmail(learned, {
  mailbox: "info@preppyservices.com",
  messageId: "gmail-weekly-1",
  threadId: "thread-weekly",
  labelIds: [],
  from: "Sample Resident <sample.resident@example.com>",
  to: "info@preppyservices.com",
  subject: "Booking question",
  body: "Hello, this is Sample Resident. Can I book a weekly cleaning?",
  receivedAt: nowIso,
}, nowIso);
check(drafted.action === "draft", "a weekly booking question becomes a draft");
const draftedId = drafted.action === "draft" ? drafted.outboxId : "";
const draftedRow = learned.outbox.get(draftedId);
const draftedMeta = draftedRow?.meta_json as { intent?: string; template_id?: string; template_version?: string } | null;
check(draftedMeta?.intent === "weekly" && draftedMeta.template_id === "reply.en.weekly" && draftedMeta.template_version === "1", "the outbox meta stores the classifier intent and template");
const learnedApprove = await approve(learned, draftedId, { action: "approve" });
const learnedFeedback = learned.feedback.find((row) => row.outbox_id === draftedId);
check(learnedApprove.status === 200 && learnedFeedback?.intent === "weekly" && learnedFeedback.template_id === "reply.en.weekly" && learnedFeedback.template_version === "1", "approve copies intent and template onto the feedback row");

const reasoned = await ready(learned, plainBody, "yes", "reasoned");
const invalid = await ready(learned, plainBody, "yes", "invalid-reason");
const priceEdit = await ready(learned, plainBody, "yes", "price-edit");
await learned.updateOutbox(reasoned.id, { meta_json: { intent: "yes", template_id: "reply.en.yes", template_version: "1" } });
const reasonResponse = await approve(learned, reasoned.id, { action: "reject", reject_reason: "wrong_price" });
const invalidResponse = await approve(learned, invalid.id, { action: "reject", reject_reason: "nope" });
const priceResponse = await approve(learned, priceEdit.id, {
  action: "approve",
  edited_body: "Hello, we noted your yes. See https://quote.preppyservices.com for the building. Call or text 305-414-0305.",
});
const reasonRow = learned.feedback.find((row) => row.outbox_id === reasoned.id);
const invalidRow = learned.feedback.find((row) => row.outbox_id === invalid.id);
const priceRow = learned.feedback.find((row) => row.outbox_id === priceEdit.id);
check(reasonResponse.status === 200 && reasonRow?.reject_reason === "wrong_price" && reasonRow.action === "rejected", "reject stores the optional reason");
check(invalidResponse.status === 200 && learned.outbox.get(invalid.id)?.status === "canceled" && invalidRow?.reject_reason === null, "an unknown reject reason does not block reject");
check(priceResponse.status === 200 && priceRow?.action === "edited" && priceRow.edit_type === "facts", "an edited URL is a facts edit");

const OUTCOME_BODY = "OUTCOMEBODY Call or text 305-414-0305.";
const outcomes = createMemoryStore();
const replyContact = await outcomes.insertContact({
  kind: "other",
  email_normalized: "sample.resident@example.com",
});
const quoteContact = await outcomes.insertContact({
  kind: "other",
  email_normalized: "quote.resident@example.com",
  first_touch_json: { lead_id: "lead-sample-1" },
});
const bookedContact = await outcomes.insertContact({
  kind: "other",
  email_normalized: "booked.resident@example.com",
  jobber_client_id: "jobber-client-1",
});
const revenueContact = await outcomes.insertContact({
  kind: "other",
  email_normalized: "revenue.resident@example.com",
});
await outcomes.insertMessage({
  channel: "gmail",
  direction: "inbound",
  provider_message_id: "src-reply",
  thread_key: "thread-reply",
  mailbox: "info@preppyservices.com",
  contact_id: replyContact.id,
  from_handle: "sample.resident@example.com",
  to_handle: "info@preppyservices.com",
  body_text: "earlier note",
  received_at: "2026-12-05T12:00:00.000Z",
  is_real_human: true,
  parsed_intent: "weekly",
  parser_json: {},
});
await outcomes.insertMessage({
  channel: "gmail",
  direction: "inbound",
  provider_message_id: "reply-after",
  thread_key: "thread-reply",
  mailbox: "info@preppyservices.com",
  contact_id: replyContact.id,
  from_handle: "sample.resident@example.com",
  to_handle: "info@preppyservices.com",
  body_text: OUTCOME_BODY,
  received_at: "2026-12-06T18:00:00.000Z",
  is_real_human: true,
  parsed_intent: null,
  parser_json: {},
});
const sentAt = "2026-12-06T15:00:00.000Z";
async function sentDraft(dedupe: string, templateId: string, contactId: string, recipient: string, sourceMessageId: string | null) {
  const row = await ready(outcomes, OUTCOME_BODY, "yes", dedupe);
  await outcomes.updateOutbox(row.id, {
    status: "sent",
    sent_at: sentAt,
    contact_id: contactId,
    source_message_id: sourceMessageId,
    recipient,
    meta_json: { intent: "yes", template_id: templateId, template_version: "1" },
  });
  return row.id;
}
const replyId = await sentDraft("sent-reply", "reply.en.weekly", replyContact.id, "sample.resident@example.com", "src-reply");
const quoteId = await sentDraft("sent-quote", "reply.en.yes", quoteContact.id, "quote.resident@example.com", null);
const bookedId = await sentDraft("sent-booked", "reply.en.photos", bookedContact.id, "booked.resident@example.com", null);
const revenueId = await sentDraft("sent-revenue", "reply.en.member", revenueContact.id, "revenue.resident@example.com", null);
outcomes.quoteLeads.push(
  {
    id: "quote-early",
    created_at: "2026-12-01T12:00:00.000Z",
    contact_normalized: "sample.resident@example.com",
    contact_value: "sample.resident@example.com",
    contact_kind: "email",
    lead_id: null,
  },
  {
    id: "quote-after",
    created_at: "2026-12-06T16:00:00.000Z",
    contact_normalized: null,
    contact_value: "someone-else@example.com",
    contact_kind: "email",
    lead_id: "lead-sample-1",
  }
);
outcomes.visits.push(
  { id: "visit-early", created_at: "2026-12-01T12:00:00.000Z", client_id: "jobber-client-1", email: null },
  { id: "visit-after", created_at: "2026-12-06T17:00:00.000Z", client_id: "jobber-client-1", email: null }
);
await outcomes.insertRevenue({
  source: "jobber",
  source_event_id: "payment_received:test-invoice",
  event_type: "payment_received",
  occurred_at: "2026-12-06T19:00:00.000Z",
  contact_id: revenueContact.id,
  building_id: null,
  service_line: null,
  amount_usd: 1,
  jobber_client_id: null,
  jobber_job_id: null,
  jobber_invoice_id: "test-invoice",
  attribution_json: { test: true },
});
await outcomes.insertRevenue({
  source: "jobber",
  source_event_id: "payment_received:real-invoice",
  event_type: "payment_received",
  occurred_at: "2026-12-06T20:00:00.000Z",
  contact_id: revenueContact.id,
  building_id: null,
  service_line: null,
  amount_usd: 19.99,
  jobber_client_id: null,
  jobber_job_id: null,
  jobber_invoice_id: "real-invoice",
  attribution_json: { test: false, lead_id: "lead-sample-1" },
});
const outcomeRequest = () => new Request("https://quote.preppyservices.com/api/cron/ops-health", { headers: { Authorization: "Bearer cron" } });
const firstOutcomes = await handleOpsHealth(outcomeRequest(), { cronSecret: "cron", store: outcomes, gmail: healthGmail, nowMs: mondayMs });
const secondOutcomes = await handleOpsHealth(outcomeRequest(), { cronSecret: "cron", store: outcomes, gmail: healthGmail, nowMs: mondayMs });
const byOutcome = new Map(outcomes.outcomes.map((row) => [`${row.outbox_id}:${row.outcome}`, row]));
check(firstOutcomes.status === 200 && secondOutcomes.status === 200, "outcome computation does not block the health mail");
check(outcomes.outcomes.length === 4, "each sent draft records one outcome and a second run does not add another");
check(byOutcome.get(`${replyId}:replied`)?.source === "gmail" && byOutcome.get(`${replyId}:replied`)?.occurred_at === "2026-12-06T18:00:00.000Z", "replied is a later inbound on the same thread");
check(byOutcome.get(`${quoteId}:quote_started`)?.source === "quote_request_exceptions" && byOutcome.get(`${quoteId}:quote_started`)?.occurred_at === "2026-12-06T16:00:00.000Z", "quote_started matches the contact lead id after the send");
check(byOutcome.get(`${bookedId}:booked`)?.source === "jobber" && byOutcome.get(`${bookedId}:booked`)?.occurred_at === "2026-12-06T17:00:00.000Z", "booked is a later Jobber visit for that client");
check(byOutcome.get(`${revenueId}:revenue`)?.amount_cents === 1999 && byOutcome.get(`${revenueId}:revenue`)?.source === "jobber", "revenue uses the non test event and stores cents");
check(!outcomes.outcomes.some((row) => row.amount_cents === 100), "attribution_json.test true is not an outcome");
const directAgain = await recordDraftOutcomes(outcomes, outcomes.visits);
void directAgain;
check(outcomes.outcomes.length === 4, "recording outcomes again is idempotent");
const outcomeSummary = outcomes.events.find((row) => row.kind === "draft_feedback_weekly");
const rates = outcomeSummary?.detail.outcome_rates_by_template as Record<string, { sent?: number; replied?: number; quote_started?: number; booked?: number; revenue?: number }> | undefined;
const outcomeSummaryText = JSON.stringify(outcomeSummary ?? {});
check(rates?.["reply.en.weekly"]?.sent === 1 && rates["reply.en.weekly"]?.replied === 1, "the weekly summary counts replied by template");
check(rates?.["reply.en.yes"]?.quote_started === 1 && rates["reply.en.photos"]?.booked === 1 && rates["reply.en.member"]?.revenue === 1, "the weekly summary counts quote, booked, and revenue by template");
check(!outcomeSummaryText.includes(OUTCOME_BODY) && !outcomeSummaryText.includes("sample.resident@") && !outcomeSummaryText.includes("1999") && !outcomeSummaryText.includes("lead-sample-1"), "the weekly outcome summary has counts only");

const outcomeFailed = createMemoryStore();
const failedSent = await ready(outcomeFailed, OUTCOME_BODY, "yes", "outcome-fail");
await outcomeFailed.updateOutbox(failedSent.id, { status: "sent", sent_at: sentAt, recipient: "sample.resident@example.com", source_message_id: "src-fail" });
await outcomeFailed.insertMessage({
  channel: "gmail",
  direction: "inbound",
  provider_message_id: "src-fail",
  thread_key: "thread-fail",
  mailbox: "info@preppyservices.com",
  contact_id: null,
  from_handle: "sample.resident@example.com",
  to_handle: "info@preppyservices.com",
  body_text: "earlier note",
  received_at: "2026-12-05T12:00:00.000Z",
  is_real_human: true,
  parsed_intent: null,
  parser_json: {},
});
await outcomeFailed.insertMessage({
  channel: "gmail",
  direction: "inbound",
  provider_message_id: "reply-fail",
  thread_key: "thread-fail",
  mailbox: "info@preppyservices.com",
  contact_id: null,
  from_handle: "sample.resident@example.com",
  to_handle: "info@preppyservices.com",
  body_text: OUTCOME_BODY,
  received_at: "2026-12-06T18:00:00.000Z",
  is_real_human: true,
  parsed_intent: null,
  parser_json: {},
});
outcomeFailed.insertDraftOutcome = async () => {
  const error = new Error("draft_outcome_write_failed");
  (error as { status?: number }).status = 503;
  throw error;
};
const failedHealth = await handleOpsHealth(outcomeRequest(), { cronSecret: "cron", store: outcomeFailed, gmail: healthGmail, nowMs: Date.parse("2026-12-06T18:00:00.000Z") });
const outcomeFailure = outcomeFailed.events.find((row) => row.kind === "outcome_write_failed");
check(failedHealth.status === 200 && outcomeFailure?.ok === false && outcomeFailure.detail.status === 503, "a failed outcome write still sends the health mail");
check(Object.keys(outcomeFailure?.detail ?? {}).join(",") === "status" && !JSON.stringify(outcomeFailure ?? {}).includes(OUTCOME_BODY) && !JSON.stringify(outcomeFailure ?? {}).includes("sample.resident@"), "the outcome failure log has no body or recipient");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 draft feedback tests passed");

/**
 * Review draft link and ops draft-feedback learning.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { GOOGLE_REVIEW_URL, reviewRequestBody } from "../lib/v7/copy.ts";
import { mondayIsoWeek } from "../lib/v7/draft-feedback.ts";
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
check(returnedRow?.action === "returned" && returnedRow.kind === "followup_24h", "hold records returned");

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
  });
} catch (error) {
  thrownStatus = error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : 0;
  thrownMessage = error instanceof Error ? error.message : "";
}
check(postedUrl.includes("/rest/v1/preppy_draft_feedback") && postedBody.includes("\"action\":\"edited\"") && postedBody.includes("today") === false, "feedback posts to preppy_draft_feedback");
check(thrownStatus === 503 && thrownMessage === "draft_feedback_write_failed" && !thrownMessage.includes(POISON_BODY), "a postgrest feedback failure exposes only the HTTP status");
const listed = await remote?.listDraftFeedbackBetween(outsideAt, new Date(mondayMs).toISOString());
check(listedUrl.includes("select=kind,action,chars_added,chars_removed,created_at") && !listedUrl.includes("original_body") && !listedUrl.includes("diff="), "the weekly read does not select bodies");
check(listed?.length === 1 && listed[0]?.action === "edited" && listed[0].chars_added === 4 && !JSON.stringify(listed).includes(POISON_BODY), "the weekly read drops body columns");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 draft feedback tests passed");

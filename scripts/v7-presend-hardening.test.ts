/**
 * V7 pre-send hardening: replies, health mail, lockout cookie, plain text, and the $1 review path.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { coiFactsBody, followupBody, replyDraftBody, replyDraftBodyEs, reviewRequestBody } from "../lib/v7/copy.ts";
import { runGmailBackupPoll } from "../lib/v7/gmail-poll.ts";
import { processInboundGmail } from "../lib/v7/gmail-reply-loop.ts";
import { renderHealthReport } from "../lib/v7/health-report.ts";
import { handleOpsHealth } from "../lib/v7/ops-health.ts";
import { cookieHeader } from "../lib/v7/ops-auth.ts";
import { handleOpsSend } from "../lib/v7/ops-desk.ts";
import { plainTextEmail } from "../lib/v7/plain-text.ts";
import { processJobberEvent } from "../lib/v7/jobber-hook.ts";
import { createMemoryStore } from "../lib/v7/store.ts";
import { signSession } from "../lib/v7/ops-auth.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nowMs = Date.parse("2026-12-04T15:00:00.000Z");
const nowIso = new Date(nowMs).toISOString();
const ownerEnv = { OPS_OWNER_PASSWORD: "owner-password-value", OPS_OWNER_SESSION_SECRET: "session-secret-value" };

function inbound(mailbox: string, messageId: string, from: string, body: string, extra: { subject?: string; headers?: Record<string, string>; to?: string } = {}) {
  return {
    mailbox,
    messageId,
    threadId: `t-${messageId}`,
    labelIds: ["INBOX"],
    from,
    to: extra.to ?? mailbox,
    subject: extra.subject ?? "Hello",
    body,
    receivedAt: nowIso,
    headers: extra.headers,
  };
}

const cookie = cookieHeader("token", false);
check(cookie.includes("Secure") && cookie.includes("HttpOnly") && cookie.includes("SameSite=Strict") && cookie.includes("Max-Age=43200"), "the session cookie is Secure, HttpOnly, SameSite=Strict, and 12 hours");
check(!readFileSync(join(root, "app/ops/desk.tsx"), "utf8").includes("dangerouslySetInnerHTML"), "the ops desk does not render HTML");
check(plainTextEmail("<b>hi</b><script>alert(1)</script>") === "hi", "inbound mail renders as plain text");

const report = renderHealthReport({ lastOk: { gmail: nowIso }, failures: 1, daysLeft: 1, approved: 2, sent: 3, unhandled: 4 });
check(report.includes("Gmail watch alert") && report.includes("Outbox approved: 2") && report.includes("Unhandled human replies: 4"), "the health report names the watch, the outbox, and unhandled replies");

const bodies = [replyDraftBody("yes"), replyDraftBodyEs("yes"), followupBody("1h"), reviewRequestBody(), coiFactsBody(["AmTrust policy TWC4912515"], "en"), report];
for (const body of bodies) {
  check(!/unsubscribe/i.test(body), "an email body contains unsubscribe");
  check(!/\bSTOP\b/.test(body), "an email body contains STOP");
  check(!/\d+\s+[A-Za-z0-9.]+\s+(Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr)\b/i.test(body), "an email body contains a street address");
}

const oooStore = createMemoryStore();
const ooo = await processInboundGmail(oooStore, inbound("info@preppyservices.com", "ooo-1", "Ada <ada@example.com>", "I am away", { subject: "Out of office", headers: { "auto-submitted": "auto-replied" } }), nowIso);
check(ooo.action === "skipped_auto" && oooStore.outbox.size === 0, "an out of office message creates no draft");

const spamStore = createMemoryStore();
const spam = await processInboundGmail(spamStore, inbound("info@preppyservices.com", "spam-1", "Vendor <seo@vendor.example>", "We help businesses increase your sales", { subject: "SEO partnership opportunity" }), nowIso);
check(spam.action === "skipped_spam" && spamStore.outbox.size === 0, "a cold pitch creates no draft");

const esStore = createMemoryStore();
const spanish = await processInboundGmail(esStore, inbound("info@preppyservices.com", "es-1", "Rosa <rosa@example.com>", "Hola, necesito limpieza del balcon por favor"), nowIso);
const esDraft = [...esStore.outbox.values()][0];
check(spanish.action === "draft" && !!esDraft?.body.startsWith("Hola"), "a Spanish inbound email gets a Spanish draft");

const cancelStore = createMemoryStore();
const contact = await cancelStore.insertContact({ kind: "resident", email_normalized: "rosa@example.com", lang: "es", building_id: "tower" });
cancelStore.buildings.set("tower", { id: "tower", name: "Tower", vendor_status: "approved" });
await cancelStore.insertMessage({
  channel: "web_form",
  direction: "inbound",
  provider_message_id: "followup:qr:1h",
  thread_key: "qr",
  mailbox: null,
  contact_id: contact.id,
  from_handle: "rosa@example.com",
  to_handle: "info@preppyservices.com",
  body_text: followupBody("1h"),
  received_at: nowIso,
  is_real_human: false,
  parsed_intent: null,
  parser_json: { type: "followup_clock", quote_request_id: "qr", slot: "1h", due_at: nowIso, status: "scheduled" },
});
await cancelStore.insertOutbox(
  {
    channel: "gmail",
    recipient: "rosa@example.com",
    sender: "info@preppyservices.com",
    subject: "Your Preppy Services quote",
    body: followupBody("24h"),
    status: "ready_for_joe",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "test",
    kind: "followup_24h",
    contact_id: contact.id,
    dedupe_key: "followup:qr:24h",
  },
  nowIso
);
await processInboundGmail(cancelStore, inbound("info@preppyservices.com", "reply-1", "Rosa <rosa@example.com>", "yes"), nowIso);
const clock = [...cancelStore.messages.values()].find((row) => row.provider_message_id === "followup:qr:1h");
const follow = [...cancelStore.outbox.values()].find((row) => row.dedupe_key === "followup:qr:24h");
check(clock?.parser_json && (clock.parser_json as { status?: string }).status === "canceled" && follow?.status === "canceled", "a human reply cancels follow-ups");

const coiStore = createMemoryStore();
await coiStore.upsertUnlockedFact("insurance.workers_comp", "insurance", "AmTrust policy TWC4912515", "test");
const coi = await processInboundGmail(coiStore, inbound("gaby@preppyservices.com", "coi-es", "PM <pm@tower.example>", "Please send a sample COI and certificate holder page"), nowIso);
const coiDraft = [...coiStore.outbox.values()][0];
check(coi.action === "coi_intake" && coiDraft?.body.includes("AmTrust policy TWC4912515") && !/state farm|one million|fully covered/i.test(coiDraft?.body ?? ""), "a COI reply repeats only stored insurance facts");
check(coiDraft?.sender === "gaby@preppyservices.com", "mail to gaby@ drafts from gaby@");

const oldStore = createMemoryStore();
await oldStore.upsertUnlockedFact("pricing.current", "pricing", "live-rate-card-2026-12-04", "test");
await processInboundGmail(oldStore, inbound("info@preppyservices.com", "old-1", "Bea <bea@example.com>", "You quoted $180 last spring. Can we book?"), nowIso);
const oldDraft = [...oldStore.outbox.values()][0];
check(!!oldDraft && !oldDraft.body.includes("$180") && (oldDraft.preflight_report_json as { pricing_source?: string })?.pricing_source === "live-rate-card-2026-12-04", "an old thread uses today's pricing source");

const session = signSession(ownerEnv.OPS_OWNER_SESSION_SECRET, nowMs, "csrf-token-value");
const healthStore = createMemoryStore();
healthStore.facts.set("ops.sending_enabled", false);
let healthTo = "";
const locked = await handleOpsHealth(
  new Request("https://quote.preppyservices.com/api/cron/ops-health?to=eve@evil.com", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: healthStore, gmail: { configured: true, async listHistory() { return { historyId: "1", messages: [] }; }, async watch() { return { historyId: "1", expiration: "1" }; }, async send(input) { healthTo = input.to; return { id: "no" }; } }, nowMs }
);
check(locked.status === 400 && healthTo === "", "the health email cannot be addressed to anyone else");
const sentHealth = await handleOpsHealth(
  new Request("https://quote.preppyservices.com/api/cron/ops-health", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: healthStore, gmail: { configured: true, async listHistory() { return { historyId: "1", messages: [] }; }, async watch() { return { historyId: "1", expiration: "1" }; }, async send(input) { healthTo = input.to; return { id: "health-1" }; } }, nowMs }
);
check(sentHealth.status === 200 && healthTo === "josephlanigan@gmail.com" && healthStore.facts.get("ops.sending_enabled") === false, "the health email goes only to the owner while sending stays off");

const pollStore = createMemoryStore();
pollStore.facts.set("ops.gmail_history", { "info@preppyservices.com": { historyId: "41", expiration: String(nowMs + 6 * 24 * 60 * 60 * 1000) } });
const seenStarts: string[] = [];
const pollGmail = {
  configured: true,
  async listHistory(_mailbox: string, start: string) {
    seenStarts.push(start);
    if (seenStarts.length > 1) return { historyId: "42", messages: [] as never[] };
    return { historyId: "42", messages: [inbound("info@preppyservices.com", "poll-1", "Cara <cara@example.com>", "yes")] };
  },
  async watch() { return { historyId: "1", expiration: "1" }; },
  async send() { return { id: "no" }; },
};
await runGmailBackupPoll(pollStore, pollGmail, nowIso);
await runGmailBackupPoll(pollStore, pollGmail, nowIso);
check(seenStarts[0] === "41" && pollStore.outbox.size === 1, "the backup poll reads the saved history cursor and dedupes the message");

const paidStore = createMemoryStore();
paidStore.facts.set("ops.sending_enabled", false);
paidStore.buildings.set("gp", { id: "gp", name: "Gran Paraiso", vendor_status: "approved" });
const payer = await paidStore.insertContact({ kind: "resident", email_normalized: "payer@example.com", building_id: "gp", lang: "en" });
const reader = {
  configured: true,
  async invoice(id: string) {
    return { id, status: "paid", total: 1, clientId: "jobber-payer", clientEmail: "payer@example.com", jobId: "job-dollar", jobStatus: "completed" };
  },
  async job() { return null; },
};
const invoiceBody = { data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: "inv-dollar", occurredAt: nowIso } } };
await processJobberEvent(paidStore, reader, invoiceBody, nowIso, nowMs);
await processJobberEvent(paidStore, reader, invoiceBody, nowIso, nowMs);
const reviews = [...paidStore.outbox.values()].filter((row) => row.kind === "google_review");
check(paidStore.revenue.size === 1 && reviews.length === 1 && reviews[0]?.status === "draft", "a $1 paid invoice creates one revenue event and one unsent review draft");
check(!/5[\s-]?star|five[\s-]?star|positive review|excellent/i.test(reviews[0]?.body ?? ""), "the review draft stays neutral");
const kinds = paidStore.events.map((row) => row.kind);
check(kinds.includes("invoice_paid_recheck") && kinds.includes("revenue_event") && kinds.includes("review_draft"), "the paid invoice path writes an ops event for each step");
const draftSend = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers: { cookie: `preppy_ops_session=${session}`, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": "csrf-token-value", "Content-Type": "application/json" },
    body: JSON.stringify({ id: reviews[0]?.id }),
  }),
  { env: ownerEnv, store: paidStore, gmail: pollGmail, nowMs }
);
check(draftSend.status === 409 && reviews[0]?.status === "draft" && payer.email_normalized === "payer@example.com", "a review draft is not sendable while it is still a draft");
check(!readFileSync(join(root, "lib/v7/jobber-hook.ts"), "utf8").includes("minimum"), "no amount minimum blocks the $1 invoice");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 presend hardening tests passed");

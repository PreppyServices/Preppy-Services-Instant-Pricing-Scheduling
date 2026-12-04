/**
 * V7 webhook backbone: Gmail, owner desk, Jobber, quote clock, attribution.
 * Handlers run against an in memory store that follows the live table rules.
 */
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildGoogleAudienceMembers, buildGoogleDataManagerEvents, buildMetaEvents, handleOpsAttribution, payloadHasRawPii, syncAttribution, toCsv } from "../lib/v7/attribution.ts";
import { reviewRequestBody } from "../lib/v7/copy.ts";
import { runFollowupClock } from "../lib/v7/followup-clock.ts";
import { authorizeGmailPush, decodePubSubPush, handleGmailHook, processGmailNotification, verifyPubSubJwt } from "../lib/v7/gmail-hook.ts";
import { isPreppySender, processInboundGmail } from "../lib/v7/gmail-reply-loop.ts";
import { handleGmailWatch } from "../lib/v7/gmail-watch.ts";
import { hashesForSubmit, sha256Hex } from "../lib/v7/hashes.ts";
import { handleJobberHook, jobberSignature, processJobberEvent } from "../lib/v7/jobber-hook.ts";
import { handleOpsApprove, handleOpsLogin, handleOpsQueue, handleOpsSend } from "../lib/v7/ops-desk.ts";
import { passwordMatches, signSession } from "../lib/v7/ops-auth.ts";
import { attachQuoteBackbone } from "../lib/v7/quote-pipeline.ts";
import { createMemoryStore, createPostgrestStore, scrubTree } from "../lib/v7/store.ts";
import { ATTRIBUTION_EXPORT_COLUMNS, SAFE_CONTACT_COLUMNS } from "../lib/v7/types.ts";
import { handleQuoteRequest } from "../lib/quoteRequests.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const nowMs = Date.parse("2026-12-04T15:00:00.000Z");
const nowIso = new Date(nowMs).toISOString();
const secret = "pubsub-secret";
const ownerEnv = { OPS_OWNER_PASSWORD: "owner-password-value", OPS_OWNER_SESSION_SECRET: "session-secret-value" };
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function pubsubBody(emailAddress: string, historyId: string) {
  return {
    message: { data: Buffer.from(JSON.stringify({ emailAddress, historyId })).toString("base64"), messageId: "m1" },
    subscription: "projects/preppy/subscriptions/gmail",
  };
}

const decoded = decodePubSubPush(pubsubBody("info@preppyservices.com", "50"));
check(decoded?.emailAddress === "info@preppyservices.com" && decoded.historyId === "50", "pubsub payload decodes email and history id");

const denied = await authorizeGmailPush(new Request("https://quote.preppyservices.com/api/hooks/gmail", { method: "POST" }), { secret });
check(denied === false, "gmail push without a secret is rejected");
const shared = await authorizeGmailPush(
  new Request("https://quote.preppyservices.com/api/hooks/gmail", { method: "POST", headers: { "x-preppy-webhook-secret": secret } }),
  { secret }
);
check(shared === true, "gmail push accepts the shared webhook secret");

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as { kty: string; n: string; e: string };
const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-key" })).toString("base64url");
const payload = Buffer.from(
  JSON.stringify({
    iss: "https://accounts.google.com",
    aud: "https://quote.preppyservices.com/api/hooks/gmail",
    exp: Math.floor(nowMs / 1000) + 600,
    email: "push@preppy.iam.gserviceaccount.com",
    email_verified: true,
  })
).toString("base64url");
const signed = createSign("RSA-SHA256").update(`${header}.${payload}`).end().sign(privateKey).toString("base64url");
const jwtOk = await verifyPubSubJwt(`${header}.${payload}.${signed}`, {
  audience: "https://quote.preppyservices.com/api/hooks/gmail",
  serviceAccount: "push@preppy.iam.gserviceaccount.com",
  nowMs,
  fetchJwks: async () => [{ ...jwk, kid: "test-key" }],
});
check(jwtOk === true, "gmail push verifies an OIDC RS256 token");
const jwtBad = await verifyPubSubJwt(`${header}.${payload}.${signed}`, {
  audience: "https://evil.example/api/hooks/gmail",
  serviceAccount: "push@preppy.iam.gserviceaccount.com",
  nowMs,
  fetchJwks: async () => [{ ...jwk, kid: "test-key" }],
});
check(jwtBad === false, "gmail push rejects the wrong OIDC audience");

const gmailStore = createMemoryStore();
const seen: string[] = [];
const gmail = {
  configured: true,
  async listHistory(_mailbox: string, startHistoryId: string) {
    seen.push(startHistoryId);
    return {
      historyId: "60",
      messages: [
        inbound("info@preppyservices.com", "self-1", "Preppy <info@preppyservices.com>", "Hello"),
        inbound("info@preppyservices.com", "sent-1", "Resident <ada@example.com>", "Thanks", ["SENT"]),
        inbound("info@preppyservices.com", "stop-1", "Ada <ada@example.com>", "STOP"),
        inbound("info@preppyservices.com", "coi-1", "PM <pm@tower.example>", "Sample COI and certificate holder instructions for the vendor packet"),
        inbound("info@preppyservices.com", "yes-1", "Bea <bea@example.com>", "yes"),
      ],
    };
  },
  async watch(mailbox: string) {
    return { historyId: mailbox.startsWith("gaby") ? "80" : "70", expiration: String(nowMs + 6 * 24 * 60 * 60 * 1000) };
  },
  async send() {
    return { id: "gmail-sent" };
  },
};

function inbound(mailbox: string, messageId: string, from: string, body: string, labelIds: string[] = ["INBOX"]) {
  return { mailbox, messageId, threadId: `t-${messageId}`, labelIds, from, to: mailbox, subject: "Hello", body, receivedAt: nowIso };
}

check(isPreppySender("Preppy <info@preppyservices.com>", ["INBOX"]) === true, "preppy sender addresses are skipped");
check(isPreppySender("Ada <ada@example.com>", ["SENT"]) === true, "SENT mail is skipped");
check(isPreppySender("Ada <ada@example.com>", ["INBOX"]) === false, "a resident inbox message is kept");

const firstPush = await handleGmailHook(
  new Request("https://quote.preppyservices.com/api/hooks/gmail", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify(pubsubBody("info@preppyservices.com", "40")),
  }),
  { secret, store: gmailStore, gmail, nowMs }
);
check(firstPush.status === 200 && seen.length === 0, "the first push stores a cursor and returns 200 without backfill");

gmailStore.contacts.set("ada", {
  id: "ada",
  kind: "resident",
  lang: "en",
  email_normalized: "ada@example.com",
  suppressed_reason: "blacklist,do_not_contact",
  is_existing_client: false,
  membership_status: "none",
  created_at: nowIso,
  updated_at: nowIso,
});
gmailStore.buildings.set("tower", { id: "tower", name: "Tower", vendor_status: "packet_sent" });
gmailStore.contacts.set("bea", {
  id: "bea",
  kind: "resident",
  lang: "en",
  email_normalized: "bea@example.com",
  building_id: "tower",
  is_existing_client: false,
  membership_status: "none",
  created_at: nowIso,
  updated_at: nowIso,
});

const secondPush = await handleGmailHook(
  new Request("https://quote.preppyservices.com/api/hooks/gmail", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify(pubsubBody("info@preprock.com", "60")),
  }),
  { secret, store: gmailStore, gmail, nowMs }
);
check(secondPush.status === 200, "alias info@preprock.com is accepted on the info mailbox");
const ada = gmailStore.contacts.get("ada");
check(ada?.suppressed_at === nowIso, "STOP sets suppressed_at when it was empty");
check(ada?.suppressed_reason === "blacklist,do_not_contact,stop", "STOP merges a code and keeps the existing ones");
check([...gmailStore.outbox.values()].every((row) => row.recipient !== "ada@example.com"), "STOP does not stage a draft");
check([...gmailStore.compliance.values()].some((row) => row.subject === "gmail:coi-1" && row.owner_agent === "geoffrey"), "COI mail upserts a compliance item");
check([...gmailStore.messages.values()].some((row) => row.provider_message_id === "coi-1" && (row.parser_json as { tag?: string })?.tag === "coi_intake"), "COI mail is tagged coi_intake");
const beaDraft = [...gmailStore.outbox.values()].find((row) => row.recipient === "bea@example.com");
check(beaDraft?.kind === "coi_hold" && beaDraft.status === "ready_for_joe", "a non approved building gets a COI hold draft");
check(!beaDraft?.body.toLowerCase().includes("booked for") && beaDraft?.body.includes("cannot set a service date") === true, "the hold draft does not promise a service date");
const again = await processInboundGmail(gmailStore, inbound("info@preppyservices.com", "yes-1", "Bea <bea@example.com>", "yes"), nowIso);
check(again.action === "duplicate", "the same Gmail message id does not create a second draft");
check([...gmailStore.outbox.values()].filter((row) => row.dedupe_key === "gmail:yes-1").length === 1, "one draft for one message id");

const ordinary = await processInboundGmail(gmailStore, inbound("info@preppyservices.com", "pass-1", "Cara <cara@example.com>", "Can you stop by Tuesday?"), nowIso);
check(ordinary.action === "draft", "an ordinary sentence with stop by is not an opt out");

const watchDenied = await handleGmailWatch(new Request("https://quote.preppyservices.com/api/cron/gmail-watch"), { cronSecret: "cron", store: gmailStore, gmail, nowMs });
check(watchDenied.status === 401, "gmail watch cron rejects a missing bearer");
const watchOk = await handleGmailWatch(
  new Request("https://quote.preppyservices.com/api/cron/gmail-watch", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: gmailStore, gmail, nowMs }
);
check(watchOk.status === 200, "gmail watch cron renews when the bearer matches");
const cursors = gmailStore.facts.get("ops.gmail_history") as Record<string, { historyId?: string }>;
check(!!cursors["info@preppyservices.com"]?.historyId && !!cursors["gaby@preppyservices.com"]?.historyId, "both mailboxes keep a history cursor");

const login = await handleOpsLogin(
  new Request("https://quote.preppyservices.com/api/ops/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", host: "quote.preppyservices.com", origin: "https://quote.preppyservices.com" },
    body: JSON.stringify({ password: ownerEnv.OPS_OWNER_PASSWORD }),
  }),
  ownerEnv,
  nowMs
);
const setCookie = login.headers.get("set-cookie") ?? "";
const cookie = setCookie.split(";")[0];
check(login.status === 200 && cookie.startsWith("preppy_ops_session="), "owner login sets an httpOnly session cookie");
check(setCookie.includes("HttpOnly"), "the owner cookie is httpOnly");
const noSession = await handleOpsQueue(new Request("https://quote.preppyservices.com/api/ops/queue"), { env: ownerEnv, store: gmailStore, gmail, nowMs });
check(noSession.status === 401, "the ops queue is 401 without a session");
const queueResponse = await handleOpsQueue(new Request("https://quote.preppyservices.com/api/ops/queue", { headers: { cookie } }), {
  env: ownerEnv,
  store: gmailStore,
  gmail,
  nowMs,
});
const queue = (await queueResponse.json()) as { csrf: string; sendingEnabled: boolean; outbox: Array<{ id: string }> };
check(queueResponse.status === 200 && queue.sendingEnabled === false, "sending stays off while the fact is false");
check(!JSON.stringify(queue).includes("internal_suppression_note"), "the queue does not return the internal suppression note key");
gmailStore.contacts.set("secret", {
  id: "secret",
  kind: "resident",
  lang: "en",
  email_normalized: "secret@example.com",
  building_id: "tower",
  is_existing_client: false,
  membership_status: "none",
  created_at: nowIso,
  updated_at: nowIso,
  first_touch_json: { ops: { internal_suppression_note: "SECRET_NOTE_DO_NOT_LEAK", legacy_parity: { verified: true } } },
});
const leaked = JSON.stringify(scrubTree(gmailStore.contacts.get("secret")));
check(!leaked.includes("SECRET_NOTE_DO_NOT_LEAK"), "scrub removes the internal suppression note");
const safeSecret = [...(await gmailStore.listSafeContacts(["secret"]))][0];
check(safeSecret?.legacy_parity_active === true && !JSON.stringify(safeSecret).includes("SECRET_NOTE_DO_NOT_LEAK"), "the safe contact keeps legacy parity and drops the note");

const pendingId = queue.outbox[0]?.id ?? "";
const forged = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: pendingId, approved_by: "mallory" }),
  }),
  { env: ownerEnv, store: gmailStore, gmail, nowMs }
);
check(forged.status === 400, "a forged approved_by is rejected");
check(gmailStore.outbox.get(pendingId)?.status === "ready_for_joe", "a forged approver does not change the draft");
const approved = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: pendingId, action: "approve" }),
  }),
  { env: ownerEnv, store: gmailStore, gmail, nowMs }
);
check(approved.status === 200 && gmailStore.outbox.get(pendingId)?.approved_by === "joe", "a real session sets approved_by to joe");
let sends = 0;
const sendingGmail = { ...gmail, async send() { sends += 1; return { id: "sent-1" }; } };
const blockedSend = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: pendingId }),
  }),
  { env: ownerEnv, store: gmailStore, gmail: sendingGmail, nowMs }
);
check(blockedSend.status === 409 && sends === 0 && gmailStore.outbox.get(pendingId)?.status === "approved", "sending_enabled false blocks delivery");
gmailStore.facts.set("ops.sending_enabled", true);
const sent = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: pendingId }),
  }),
  { env: ownerEnv, store: gmailStore, gmail: sendingGmail, nowMs }
);
const resent = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: pendingId }),
  }),
  { env: ownerEnv, store: gmailStore, gmail: sendingGmail, nowMs }
);
check(sent.status === 200 && resent.status === 200 && sends === 1, "a retried send does not call Gmail twice");
check(gmailStore.outbox.get(pendingId)?.status === "sent", "the row is sent after the owner send");
gmailStore.facts.set("ops.sending_enabled", false);

const jobberStore = createMemoryStore();
jobberStore.buildings.set("gp", { id: "gp", name: "Gran Paraiso", vendor_status: "approved" });
const resident = await jobberStore.insertContact({
  kind: "resident",
  email_normalized: "resident@example.com",
  building_id: "gp",
  lang: "en",
  first_touch_json: { gclid: "gclid-1", utm_source: "google", utm_medium: "cpc", utm_campaign: "balcony" },
});
const legacy = await jobberStore.insertContact({
  kind: "resident",
  email_normalized: "legacy@example.com",
  building_id: "gp",
  lang: "en",
  first_touch_json: { ops: { legacy_parity: { verified: true } } },
});
const reader = {
  configured: true,
  async invoice(id: string) {
    return {
      id,
      status: "paid",
      total: 220,
      clientId: id.endsWith("legacy") ? "jobber-legacy" : "jobber-resident",
      clientEmail: id.endsWith("legacy") ? "legacy@example.com" : "resident@example.com",
      jobId: id.endsWith("legacy") ? "job-legacy" : "job-resident",
      jobStatus: "completed",
    };
  },
  async job() {
    return null;
  },
};
const invoiceBody = { data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: "inv-1", occurredAt: nowIso } } };
for (let i = 0; i < 3; i += 1) {
  await processJobberEvent(jobberStore, reader, invoiceBody, nowIso, nowMs);
}
check(jobberStore.revenue.size === 1, "three INVOICE_UPDATE deliveries leave one revenue row");
check([...jobberStore.outbox.values()].filter((row) => row.kind === "google_review").length === 1, "one neutral review draft per job");
const review = [...jobberStore.outbox.values()].find((row) => row.kind === "google_review");
check(!!review && !/discount|gift|5[\s-]*star|five[\s-]*star/i.test(review.body), "the review draft has no discount, gift, or star demand");
check(review?.status === "ready_for_joe", "the review draft waits for Joe");
check([...jobberStore.outbox.values()].some((row) => row.kind === "founding_member" && row.contact_id === resident.id), "an eligible resident gets one Founding Member draft");
await processJobberEvent(jobberStore, reader, { data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: "inv-legacy", occurredAt: nowIso } } }, nowIso, nowMs);
check(![...jobberStore.outbox.values()].some((row) => row.kind === "founding_member" && row.contact_id === legacy.id), "legacy parity clients do not get the Founding Member draft");
check(jobberStore.contacts.get(resident.id)?.is_existing_client === true && jobberStore.contacts.get(resident.id)?.jobber_client_id === "jobber-resident", "a paid invoice marks the contact as an existing Jobber client");
const raw = Buffer.from(JSON.stringify(invoiceBody));
const signature = jobberSignature(raw, "jobber-secret");
const badHook = await handleJobberHook(
  new Request("https://quote.preppyservices.com/api/hooks/jobber", { method: "POST", headers: { "X-Jobber-Hmac-SHA256": "nope" }, body: raw }),
  { env: { JOBBER_WEBHOOK_SECRET: "jobber-secret" }, store: jobberStore, jobber: reader, nowMs }
);
check(badHook.status === 401, "Jobber rejects a bad HMAC");
const goodHook = await handleJobberHook(
  new Request("https://quote.preppyservices.com/api/hooks/jobber", { method: "POST", headers: { "X-Jobber-Hmac-SHA256": signature }, body: raw }),
  { env: { JOBBER_WEBHOOK_SECRET: "jobber-secret" }, store: jobberStore, jobber: reader, nowMs }
);
check(goodHook.status === 200 && jobberStore.revenue.size === 2, "a signed INVOICE_UPDATE is acknowledged and still deduped");

const quoteStore = createMemoryStore();
quoteStore.buildings.set("hold", { id: "hold", name: "Cap Tower", vendor_status: "packet_sent" });
const quote = await attachQuoteBackbone({
  store: quoteStore,
  nowMs,
  requestId: "qr_test",
  lead: {
    property: "Cap Tower",
    unit: "12B",
    contact: "dana@example.com",
    contactKind: "email",
    serviceType: "Balcony glass",
    cadence: "Once",
    utm: { gclid: "gclid-quote", fbclid: "fb-quote", utm_source: "google", utm_medium: "cpc", utm_campaign: "balcony" },
    lang: "en",
  },
});
check(quote.hold === true && quote.followups.join(",") === "1h,24h,72h", "an unapproved building is a COI hold and gets three follow ups");
const quoteContact = [...quoteStore.contacts.values()][0];
const touch = quoteContact?.first_touch_json as { gclid?: string; attribution?: { hashed_email?: string } };
check(touch?.gclid === "gclid-quote" && touch.attribution?.hashed_email === hashesForSubmit({ email: "dana@example.com" }).hashed_email, "submit stores gclid and the Google email hash");
check(quoteStore.outbox.size === 1 && [...quoteStore.outbox.values()][0]?.kind === "coi_hold", "the quote gate stages one hold draft");
const early = await runFollowupClock(quoteStore, nowMs + 30 * 60 * 1000);
check(early.drafted === 0, "follow ups wait until they are due");
await quoteStore.insertMessage({
  channel: "gmail",
  direction: "inbound",
  provider_message_id: "reply-1",
  thread_key: null,
  mailbox: "info@preppyservices.com",
  contact_id: quoteContact?.id ?? null,
  from_handle: "dana@example.com",
  to_handle: "info@preppyservices.com",
  body_text: "We booked another day",
  received_at: new Date(nowMs + 40 * 60 * 1000).toISOString(),
  is_real_human: true,
  parsed_intent: "needs_human",
  parser_json: null,
});
const canceled = await runFollowupClock(quoteStore, nowMs + 80 * 60 * 60 * 1000);
check(canceled.canceled === 3 && canceled.drafted === 0, "a reply cancels the 1h, 24h, and 72h clock");

const hashes = hashesForSubmit({ email: "a.b@gmail.com", phone: "3055550100" });
check(hashes.hashed_email === sha256Hex("ab@gmail.com"), "Google email hash strips gmail dots");
check(hashes.hashed_email_meta === sha256Hex("a.b@gmail.com"), "Meta email hash keeps gmail dots");
check(hashes.hashed_phone === sha256Hex("+13055550100"), "Google phone hash includes the E.164 plus");
check(hashes.hashed_phone_meta === sha256Hex("13055550100"), "Meta phone hash drops only the plus");
const exportRow = {
  order_id: "rv1",
  invoice_id: "inv-1",
  gclid: "gclid-1",
  fbclid: null,
  utm_source: "google",
  utm_medium: "cpc",
  utm_campaign: "balcony",
  hashed_email: hashes.hashed_email,
  hashed_email_meta: hashes.hashed_email_meta,
  hashed_phone: hashes.hashed_phone,
  hashed_phone_meta: hashes.hashed_phone_meta,
  conversion_value: 220,
  currency: "USD",
  conversion_time: nowIso,
  building_slug: "gp",
  contact_kind: "resident",
  service_line: "balcony_glass",
  event_source: "jobber",
  data_manager_ready: true,
};
const googlePayload = buildGoogleDataManagerEvents([exportRow], "1234567890");
const metaPayload = buildMetaEvents([exportRow]);
check(payloadHasRawPii(googlePayload) === false && payloadHasRawPii(metaPayload) === false, "ad payloads have no raw email or phone");
check(JSON.stringify(googlePayload).includes("ab@gmail.com") === false, "the Google payload does not contain the raw gmail address");
check(JSON.stringify(googlePayload).includes("datamanager") === false, "the payload is a body, not a legacy upload URL");
const posted: string[] = [];
const attrStore = createMemoryStore();
attrStore.attribution.push(exportRow);
const synced = await syncAttribution({
  env: { GOOGLE_ADS_CUSTOMER_ID: "1234567890", GOOGLE_ADS_DATA_MANAGER_TOKEN: "ya29", META_DATASET_ID: "dataset", META_CAPI_ACCESS_TOKEN: "meta-token" },
  store: attrStore,
  dryRun: false,
  fetch: async (input) => {
    posted.push(String(input));
    return new Response("{}", { status: 200 });
  },
});
check(synced.google === "sent" && synced.meta === "sent", "configured tokens send both networks");
check(posted.some((url) => url === "https://datamanager.googleapis.com/v1/events:ingest"), "Google uses Data Manager events ingest");
check(posted.every((url) => !url.includes("googleads.googleapis.com") && !url.includes("uploadClickConversions") && !url.includes("offlineUserDataJobs")), "legacy offline conversion uploads are not called");
check(posted.some((url) => url.startsWith("https://graph.facebook.com/v21.0/dataset/events")), "Meta uses the v21 dataset events edge");
const audience = buildGoogleAudienceMembers([exportRow], "1234567890");
check(Array.isArray((audience as { audienceMembers?: unknown[] }).audienceMembers) && payloadHasRawPii(audience) === false, "audience member hashes stay hashed");
check(toCsv([exportRow]).split("\n")[0] === ATTRIBUTION_EXPORT_COLUMNS.join(","), "csv uses the live export columns and nothing else");
const dry = await syncAttribution({ env: {}, store: attrStore, fetch: async () => new Response("no") });
check(dry.google === "dry_run" && dry.meta === "dry_run" && dry.dryRun === true, "missing ad tokens stay in dry run");
const previewDenied = await handleOpsAttribution(new Request("https://quote.preppyservices.com/api/ops/attribution"), { env: ownerEnv, store: attrStore, fetch: async () => new Response("no"), nowMs });
check(previewDenied.status === 401, "attribution preview requires the owner session");

const calls: string[] = [];
const remote = createPostgrestStore({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role" }, async (input) => {
  calls.push(String(input));
  const url = String(input);
  if (url.includes("ops.sending_enabled")) return new Response(JSON.stringify([{ value_json: false }]), { status: 200 });
  return new Response("[]", { status: 200 });
});
await remote?.listSafeContacts(["c1"]);
await remote?.listAttribution();
await remote?.sendingEnabled();
check(calls.some((url) => url.includes("/rest/v1/preppy_contacts_safe?") && url.includes("suppressed_codes") && url.includes("legacy_parity_active")), "ops reads preppy_contacts_safe");
check(calls.every((url) => !url.includes("internal_suppression_note")), "no query selects the internal note");
check(calls.some((url) => url.includes("/rest/v1/preppy_paid_attribution_export?") && SAFE_CONTACT_COLUMNS.every((column) => !url.includes(`select=${column},email`))), "attribution reads the export view");
check((await remote?.sendingEnabled()) === false, "value_json false is not sending enabled");

const quoteCalls: string[] = [];
const quoteResponse = await handleQuoteRequest(
  new Request("https://quote.preppyservices.com/api/quote-request", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://quote.preppyservices.com" },
    body: JSON.stringify({
      service_type: "Balcony glass",
      property_name_or_address: "Cap Tower",
      unit_number: "12B",
      cadence: "Once",
      contact_value: "3055550199",
      lang: "en",
      source_path: "/",
      gclid: "gclid-flat",
      utm_source: "google",
      utm: { utm_medium: "cpc", utm_campaign: "balcony" },
    }),
  }),
  {
    env: { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-value-0123456789" },
    fetch: async (input, init) => {
      const url = String(input);
      quoteCalls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("preppy_buildings")) return new Response(JSON.stringify([{ id: "hold", name: "Cap Tower", vendor_status: "packet_sent" }]), { status: 200 });
      if (url.includes("preppy_contacts") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { first_touch_json?: { gclid?: string } };
        quoteCalls.push(`contact-gclid:${body.first_touch_json?.gclid ?? ""}`);
        return new Response(JSON.stringify([{ id: "ct1", kind: "resident", first_touch_json: body.first_touch_json ?? null, suppressed_reason: null }]), { status: 201 });
      }
      if (url.includes("preppy_contacts") && init?.method === "PATCH") return new Response(JSON.stringify([{ id: "ct1", kind: "resident", building_id: "hold" }]), { status: 200 });
      if (url.includes("preppy_outbox") && init?.method === "POST") return new Response(JSON.stringify([{ id: "ob1", status: "ready_for_joe" }]), { status: 201 });
      if (init?.method === "POST") return new Response("[]", { status: 201 });
      return new Response("[]", { status: 200 });
    },
    nowMs,
  }
);
const quoteBody = (await quoteResponse.json()) as { ok?: boolean; deduped?: boolean; storageMode?: string };
check(quoteResponse.status === 200 && quoteBody.ok === true && quoteBody.deduped === false && quoteBody.storageMode === "supabase", "quote request response stays compatible");
check(quoteCalls.some((line) => line.startsWith("contact-gclid:gclid-flat")), "the quote route stores a top level gclid");
check(quoteCalls.some((line) => line.includes("preppy_messages")), "the quote route writes the follow up clock");

check(passwordMatches("owner-password-value", ownerEnv.OPS_OWNER_PASSWORD) === true, "owner password match is exact");
check(passwordMatches("nope", ownerEnv.OPS_OWNER_PASSWORD) === false, "a wrong owner password fails");
check(signSession(ownerEnv.OPS_OWNER_SESSION_SECRET, nowMs).split(".").length === 2, "sessions are signed");
check(!reviewRequestBody().includes("\u2014") && !reviewRequestBody().includes("--"), "review copy has no em dash or double hyphen");
const checklist = readFileSync(join(root, "docs/V7-WEBHOOK-ENV-CHECKLIST.md"), "utf8");
check(checklist.includes("OPS_OWNER_PASSWORD") && checklist.includes("ops.sending_enabled") && checklist.includes("events:ingest"), "the env checklist names the owner secret, kill switch, and Data Manager");

const routes = [
  "app/api/hooks/gmail/route.ts",
  "app/api/hooks/jobber/route.ts",
  "app/api/cron/gmail-watch/route.ts",
  "app/api/cron/followup-clock/route.ts",
  "app/api/cron/attribution-sync/route.ts",
  "app/api/ops/login/route.ts",
  "app/api/ops/logout/route.ts",
  "app/api/ops/queue/route.ts",
  "app/api/ops/approve/route.ts",
  "app/api/ops/send/route.ts",
  "app/api/ops/attribution/route.ts",
  "app/ops/page.tsx",
  "vercel.json",
];
for (const route of routes) check(readFileSync(join(root, route), "utf8").length > 0, `${route} exists`);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 webhook backbone tests passed");

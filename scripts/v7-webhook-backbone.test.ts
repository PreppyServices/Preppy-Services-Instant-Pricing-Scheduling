/**
 * V7 webhook backbone: Gmail, owner desk, Jobber, quote clock, attribution.
 * Handlers run against an in memory store that follows the live table rules.
 */
import { createHash, createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildGoogleAudienceMembers, buildGoogleDataManagerEvents, buildMetaEvents, handleOpsAttribution, metaApiVersion, payloadHasRawPii, syncAttribution, toCsv } from "../lib/v7/attribution.ts";
import { reviewRequestBody } from "../lib/v7/copy.ts";
import { resetLoginLockout } from "../lib/v7/login-lockout.ts";
import { flushRsi } from "../lib/v7/rsi-hook.ts";
import { runFollowupClock } from "../lib/v7/followup-clock.ts";
import { authorizeGmailPush, canonicalMailbox, decodePubSubPush, handleGmailHook, processGmailNotification, verifyPubSubJwt } from "../lib/v7/gmail-hook.ts";
import { gmailClientFromEnv, mailboxFromHeaders } from "../lib/v7/gmail-client.ts";
import { fetchGoogleJwks, GOOGLE_JWKS_URL } from "../lib/v7/google-jwks.ts";
import { isPreppySender, processInboundGmail } from "../lib/v7/gmail-reply-loop.ts";
import { handleGmailWatch } from "../lib/v7/gmail-watch.ts";
import { hashesForSubmit, sha256Hex } from "../lib/v7/hashes.ts";
import { handleJobberHook, jobberSignature, processJobberEvent } from "../lib/v7/jobber-hook.ts";
import { handleOpsApprove, handleOpsLogin, handleOpsQueue, handleOpsSend } from "../lib/v7/ops-desk.ts";
import { passwordMatches, signSession } from "../lib/v7/ops-auth.ts";
import { attachQuoteBackbone } from "../lib/v7/quote-pipeline.ts";
import { approvalHash, nyDayWindow } from "../lib/v7/safe-send.ts";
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

const oidcAudience = "https://quote.preppyservices.com/api/hooks/gmail";
const oidcAccount = "push@preppy.iam.gserviceaccount.com";

function oidcClaims(overrides: Record<string, unknown> = {}) {
  return {
    iss: "https://accounts.google.com",
    aud: oidcAudience,
    exp: Math.floor(nowMs / 1000) + 600,
    email: oidcAccount,
    email_verified: true,
    ...overrides,
  };
}

function signOidc(key: KeyObject, kid: string, claims: Record<string, unknown>) {
  const encodedHeader = Buffer.from(JSON.stringify({ alg: "RS256", kid })).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createSign("RSA-SHA256").update(`${encodedHeader}.${encodedPayload}`).end().sign(key).toString("base64url");
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

function certsResponse(keys: Array<Record<string, unknown>>, cacheControl = "public, max-age=600") {
  return new Response(JSON.stringify({ keys }), {
    status: 200,
    headers: { "Cache-Control": cacheControl },
  });
}

const gmailRouteSource = readFileSync(join(root, "app/api/hooks/gmail/route.ts"), "utf8");
check(
  gmailRouteSource.includes("fetchGoogleJwks") &&
    /authorizeGmailPush\(request,\s*\{[^}]*fetchJwks/.test(gmailRouteSource) &&
    /handleGmailHook\(request,\s*\{[^}]*fetchJwks/.test(gmailRouteSource),
  "gmail route passes fetchJwks into authorize and handle"
);

const certUrls: string[] = [];
const cachedJwks = fetchGoogleJwks(async (input) => {
  certUrls.push(String(input));
  return certsResponse([{ ...jwk, kid: "test-key" }]);
});
const liveToken = signOidc(privateKey, "test-key", oidcClaims());
const liveDeps = { audience: oidcAudience, serviceAccount: oidcAccount, nowMs, fetchJwks: cachedJwks };
const liveOk = await verifyPubSubJwt(liveToken, liveDeps);
const liveAgain = await verifyPubSubJwt(liveToken, liveDeps);
check(liveOk === true && certUrls[0] === GOOGLE_JWKS_URL, "a token signed by a mocked Google cert verifies");
check(liveAgain === true && certUrls.length === 1, "two verifications within the JWKS TTL fetch certs once");
let uncachedFetches = 0;
const uncachedJwks = fetchGoogleJwks(async () => {
  uncachedFetches += 1;
  return certsResponse([{ ...jwk, kid: "test-key" }], "public, max-age=0");
});
await uncachedJwks("test-key");
await uncachedJwks("test-key");
check(uncachedFetches === 2, "Cache-Control max-age=0 does not reuse Google certs");

const authorized = await authorizeGmailPush(
  new Request("https://quote.preppyservices.com/api/hooks/gmail", { method: "POST", headers: { Authorization: `Bearer ${liveToken}` } }),
  liveDeps
);
check(authorized === true, "authorizeGmailPush accepts an OIDC bearer when fetchJwks is set");
const handled = await handleGmailHook(
  new Request("https://quote.preppyservices.com/api/hooks/gmail", {
    method: "POST",
    headers: { Authorization: `Bearer ${liveToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(pubsubBody("info@preppyservices.com", "41")),
  }),
  {
    ...liveDeps,
    store: createMemoryStore(),
    gmail: {
      configured: false,
      async listHistory() {
        return { historyId: "41", messages: [] };
      },
      async watch() {
        return { historyId: "41", expiration: "0" };
      },
      async send() {
        return { id: "unused" };
      },
    },
  }
);
check(handled.status === 200 && certUrls.length === 1, "handleGmailHook accepts an OIDC push when fetchJwks is set");

const wrongAudience = await verifyPubSubJwt(signOidc(privateKey, "test-key", oidcClaims({ aud: "https://evil.example/api/hooks/gmail" })), liveDeps);
check(wrongAudience === false, "google jwks path rejects the wrong OIDC audience");
const wrongAccount = await verifyPubSubJwt(signOidc(privateKey, "test-key", oidcClaims({ email: "other@preppy.iam.gserviceaccount.com" })), liveDeps);
check(wrongAccount === false, "google jwks path rejects the wrong service account");
const unverifiedAccount = await verifyPubSubJwt(signOidc(privateKey, "test-key", oidcClaims({ email_verified: false })), liveDeps);
check(unverifiedAccount === false, "google jwks path rejects an unverified service account email");

const rotationKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const rotatedJwk = rotationKeys.publicKey.export({ format: "jwk" }) as { kty: string; n: string; e: string };
let rotationFetches = 0;
const rotationJwks = fetchGoogleJwks(async () => {
  rotationFetches += 1;
  if (rotationFetches === 1) return certsResponse([{ ...jwk, kid: "old-key" }]);
  return certsResponse([{ ...rotatedJwk, kid: "new-key" }]);
});
const rotationDeps = { audience: oidcAudience, serviceAccount: oidcAccount, nowMs, fetchJwks: rotationJwks };
const primed = await verifyPubSubJwt(signOidc(privateKey, "old-key", oidcClaims()), rotationDeps);
const afterRotation = await verifyPubSubJwt(signOidc(rotationKeys.privateKey, "new-key", oidcClaims()), rotationDeps);
const flooded = await verifyPubSubJwt(signOidc(rotationKeys.privateKey, "no-such-kid", oidcClaims()), rotationDeps);
const floodedAgain = await verifyPubSubJwt(signOidc(rotationKeys.privateKey, "still-missing", oidcClaims()), rotationDeps);
check(primed === true && afterRotation === true && rotationFetches === 2, "an unknown kid forces one JWKS refresh and then verifies");
check(flooded === false && floodedAgain === false && rotationFetches === 2, "a flood of unknown kids triggers at most one forced refresh");

let fetchThrew = false;
let failedOpen = true;
try {
  failedOpen = await verifyPubSubJwt(signOidc(privateKey, "test-key", oidcClaims()), {
    audience: oidcAudience,
    serviceAccount: oidcAccount,
    nowMs,
    fetchJwks: fetchGoogleJwks(async () => {
      throw new Error("certs unavailable");
    }),
  });
} catch {
  fetchThrew = true;
}
check(fetchThrew === false && failedOpen === false, "a Google certs fetch failure fails closed and does not throw");

let cachedAttempts = 0;
const flakyJwks = fetchGoogleJwks(async () => {
  cachedAttempts += 1;
  if (cachedAttempts === 1) return certsResponse([{ ...jwk, kid: "test-key" }]);
  throw new Error("certs unavailable");
});
const warmKeys = await flakyJwks("test-key");
const fallbackKeys = await flakyJwks("rotated-away");
check(warmKeys.some((key) => key.kid === "test-key") && fallbackKeys.some((key) => key.kid === "test-key") && cachedAttempts === 2, "a later certs failure returns the cached keys");
const emptyKeys = await fetchGoogleJwks(async () => new Response("nope", { status: 503 }))();
const badJsonKeys = await fetchGoogleJwks(async () => new Response("not-json", { status: 200 }))();
check(emptyKeys.length === 0 && badJsonKeys.length === 0, "certs HTTP and parse failures return no keys when the cache is empty");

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
check(!!cursors["info@preppyservices.com"]?.historyId && !cursors["gaby@preppyservices.com"], "the watch stores one history cursor on the info mailbox");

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
gmailStore.facts.set("ops.sending_enabled_at", "2026-12-04T14:00:00.000Z");
gmailStore.buildings.set("tower", { id: "tower", name: "Tower", vendor_status: "approved" });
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
const reviewBanned = ["5-star", "five-star", "5 star", "five star", "discount", "gift"];
const reviewText = reviewRequestBody().toLowerCase();
check(!!review && review.body === reviewRequestBody(), "the staged review draft is the neutral generator");
for (const phrase of reviewBanned) {
  check(!reviewText.includes(phrase) && !(review?.body ?? "").toLowerCase().includes(phrase), `t-review-neutral review draft does not contain ${phrase}`);
}
check(review?.status === "draft", "the review draft stays a draft and is not auto-sent");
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
check(posted.some((url) => url.startsWith("https://graph.facebook.com/v24.0/dataset/events")), "t-meta-api-version Meta defaults to the v24.0 dataset events edge");
check(metaApiVersion({}) === "v24.0" && metaApiVersion({ META_API_VERSION: "v21" }) === "v24.0" && metaApiVersion({ META_API_VERSION: "v24.0.1" }) === "v24.0", "t-meta-api-version an invalid META_API_VERSION falls back to v24.0");
const customPosted: string[] = [];
const customSync = await syncAttribution({
  env: { GOOGLE_ADS_CUSTOMER_ID: "1234567890", GOOGLE_ADS_DATA_MANAGER_TOKEN: "ya29", META_DATASET_ID: "dataset", META_CAPI_ACCESS_TOKEN: "meta-token", META_API_VERSION: "v30.1" },
  store: attrStore,
  dryRun: false,
  fetch: async (input) => {
    customPosted.push(String(input));
    return new Response("{}", { status: 200 });
  },
});
check(customSync.meta === "sent" && customPosted.some((url) => url.startsWith("https://graph.facebook.com/v30.1/dataset/events")), "t-meta-api-version META_API_VERSION overrides the Graph version");
check(customPosted.every((url) => !url.includes("/v21.0/")), "t-meta-api-version the override does not call retired v21.0");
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
check(!checklist.includes("GMAIL_REFRESH_TOKEN_GABY"), "the checklist does not ask for a gaby refresh token");
check(checklist.includes("send-as alias") && checklist.includes("info@preprock.com"), "the checklist explains the single mailbox alias model");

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

const rsiDraft = await gmailStore.insertOutbox(
  {
    channel: "gmail",
    recipient: "bea@example.com",
    sender: "info@preppyservices.com",
    subject: "Preppy Services",
    body: "Hello ada@example.com. Call 305-555-0199. Unit 12B. sk_live_abc123secret.\nBest,",
    status: "ready_for_joe",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "rsi-test",
    kind: "yes",
    dedupe_key: "rsi-edit-1",
  },
  nowIso
);
check(rsiDraft !== "duplicate" && rsiDraft !== "blocked", "t-rsi-draft-edit a draft is ready for an edit");
const editId = rsiDraft !== "duplicate" && rsiDraft !== "blocked" ? rsiDraft.id : "";
const edited = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({
      id: editId,
      action: "approve",
      edited_subject: "Your visit",
      edited_body: "Hello, we noted your yes. Call or text 305-414-0305.",
    }),
  }),
  { env: ownerEnv, store: gmailStore, gmail, nowMs }
);
await flushRsi();
const editEvent = gmailStore.exceptions.find((row) => row.category === "rsi_draft_edit");
const editBlob = JSON.stringify(editEvent ?? {});
check(edited.status === 200 && gmailStore.outbox.get(editId)?.body.includes("305-414-0305") === true, "t-rsi-draft-edit an edited approve stores the new body");
check(editEvent?.severity === "info" && editEvent.detail_json.signoff_flag === "removed", "t-rsi-draft-edit logs a scrubbed draft edit with the signoff flag");
check(!editBlob.includes("ada@example.com") && !editBlob.includes("305-555-0199") && !editBlob.includes("12B") && !editBlob.includes("sk_live_"), "t-rsi-pii-scrub the draft edit log has no raw email, phone, unit, or secret");
check(editBlob.includes("305-414-0305"), "t-rsi-pii-scrub the business phone stays in the scrubbed diff");

const plainDraft = await gmailStore.insertOutbox(
  {
    channel: "gmail",
    recipient: "bea@example.com",
    sender: "info@preppyservices.com",
    subject: "Preppy Services",
    body: "Hello, we noted your yes. Call or text 305-414-0305.",
    status: "ready_for_joe",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "rsi-test",
    kind: "yes",
    dedupe_key: "rsi-plain-1",
  },
  nowIso
);
const plainId = plainDraft !== "duplicate" && plainDraft !== "blocked" ? plainDraft.id : "";
const plainBefore = gmailStore.outbox.get(plainId)?.body;
const editsBefore = gmailStore.exceptions.filter((row) => row.category === "rsi_draft_edit").length;
const plain = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: plainId, action: "approve" }),
  }),
  { env: ownerEnv, store: gmailStore, gmail, nowMs }
);
await flushRsi();
check(plain.status === 200 && gmailStore.outbox.get(plainId)?.body === plainBefore, "approve without edited_body stays backwards compatible");
check(gmailStore.exceptions.filter((row) => row.category === "rsi_draft_edit").length === editsBefore, "approve without edits does not log a draft edit");

const dashDraft = await gmailStore.insertOutbox(
  {
    channel: "gmail",
    recipient: "bea@example.com",
    sender: "info@preppyservices.com",
    subject: "Preppy Services",
    body: "Hello \u2014 neighbor. Call or text 305-414-0305.",
    status: "ready_for_joe",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "rsi-test",
    kind: "yes",
    dedupe_key: "rsi-dash-1",
  },
  nowIso
);
const dashId = dashDraft !== "duplicate" && dashDraft !== "blocked" ? dashDraft.id : "";
const blockedPreflight = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: dashId, action: "approve" }),
  }),
  { env: ownerEnv, store: gmailStore, gmail, nowMs }
);
await flushRsi();
check(blockedPreflight.status === 422 && gmailStore.outbox.get(dashId)?.status === "ready_for_joe", "t-ops-preflight-block a dash still blocks approve");
check(gmailStore.exceptions.some((row) => row.category === "rsi_preflight" && row.reason_code === "em_dash"), "preflight reason codes log without changing the 422");

const originalInsert = gmailStore.insertException.bind(gmailStore);
gmailStore.insertException = () => {
  throw new Error("rsi down");
};
const throwDraft = await gmailStore.insertOutbox(
  {
    channel: "gmail",
    recipient: "bea@example.com",
    sender: "info@preppyservices.com",
    subject: "Preppy Services",
    body: "Hello, we noted your yes. Call or text 305-414-0305.",
    status: "ready_for_joe",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "rsi-test",
    kind: "yes",
    dedupe_key: "rsi-throw-1",
  },
  nowIso
);
const throwId = throwDraft !== "duplicate" && throwDraft !== "blocked" ? throwDraft.id : "";
const thrownApprove = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: throwId, edited_body: "Hello, we noted your yes today. Call or text 305-414-0305." }),
  }),
  { env: ownerEnv, store: gmailStore, gmail, nowMs }
);
check(thrownApprove.status === 200, "approve still succeeds when RSI logging throws");
let releaseSlow: () => void = () => undefined;
gmailStore.insertException = () => new Promise((resolve) => {
  releaseSlow = () => resolve();
});
const slowDraft = await gmailStore.insertOutbox(
  {
    channel: "gmail",
    recipient: "bea@example.com",
    sender: "info@preppyservices.com",
    subject: "Preppy Services",
    body: "Hello, we noted your yes. Call or text 305-414-0305.",
    status: "ready_for_joe",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "rsi-test",
    kind: "yes",
    dedupe_key: "rsi-slow-1",
  },
  nowIso
);
const slowId = slowDraft !== "duplicate" && slowDraft !== "blocked" ? slowDraft.id : "";
const slowStarted = Date.now();
const slowApprove = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: slowId }),
  }),
  { env: ownerEnv, store: gmailStore, gmail, nowMs }
);
check(slowApprove.status === 200 && Date.now() - slowStarted < 250, "preflight logging does not delay the approve response");
releaseSlow();
await flushRsi();
gmailStore.insertException = originalInsert;

check(gmailStore.exceptions.some((row) => row.reason_code === "sending_disabled"), "sending_disabled is logged as a preflight reason");
check(gmailStore.exceptions.some((row) => row.reason_code === "forged_approver"), "forged_approver is logged as a preflight reason");
check(jobberStore.exceptions.some((row) => row.reason_code === "bad_hmac"), "bad_hmac is logged without changing the 401");
check(jobberStore.exceptions.some((row) => row.reason_code === "duplicate_event"), "duplicate_event is logged for a repeated invoice");
check(gmailStore.exceptions.some((row) => row.reason_code === "coi_hold"), "coi_hold is logged for a non approved building");

const flipStore = createMemoryStore();
flipStore.facts.set("ops.sending_enabled", false);
const queued = await flipStore.insertOutbox(
  {
    channel: "gmail",
    recipient: "queue@example.com",
    sender: "info@preppyservices.com",
    subject: "Queued",
    body: "Hello, this draft is still waiting. Call or text 305-414-0305.",
    status: "ready_for_joe",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "rsi-test",
    kind: "yes",
    dedupe_key: "flip-queue",
  },
  nowIso
);
const draftedOnly = await flipStore.insertOutbox(
  {
    channel: "gmail",
    recipient: "draft@example.com",
    sender: "info@preppyservices.com",
    subject: "Draft",
    body: "Hello, this is only a draft. Call or text 305-414-0305.",
    status: "draft",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "rsi-test",
    kind: "yes",
    dedupe_key: "flip-draft",
  },
  nowIso
);
check(queued !== "duplicate" && queued !== "blocked" && draftedOnly !== "duplicate" && draftedOnly !== "blocked", "historical queue rows exist before the flip");
const queuedId = queued !== "duplicate" && queued !== "blocked" ? queued.id : "";
const draftOnlyId = draftedOnly !== "duplicate" && draftedOnly !== "blocked" ? draftedOnly.id : "";
flipStore.facts.set("ops.sending_enabled", true);
flipStore.facts.set("ops.sending_enabled_at", "2026-12-04T14:00:00.000Z");
let flipSends = 0;
const flipGmail = {
  configured: true,
  async listHistory() {
    return { historyId: "1", messages: [] as never[] };
  },
  async watch() {
    return { historyId: "1", expiration: "1" };
  },
  async send() {
    flipSends += 1;
    return { id: "should-not-send" };
  },
};
await handleGmailWatch(
  new Request("https://quote.preppyservices.com/api/cron/gmail-watch", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: flipStore, gmail: flipGmail, nowMs }
);
await runFollowupClock(flipStore, nowMs + 60 * 60 * 1000);
await syncAttribution({ env: {}, store: flipStore, fetch: async () => new Response("no") });
const approvedOnly = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: queuedId }),
  }),
  { env: ownerEnv, store: flipStore, gmail: flipGmail, nowMs }
);
check(approvedOnly.status === 200 && flipSends === 0, "t-no-autosend approve does not send when the kill switch flips on");
check(flipStore.outbox.get(queuedId)?.status === "approved" && flipStore.outbox.get(draftOnlyId)?.status === "draft", "t-no-autosend ready_for_joe and draft rows are not auto-sent");
const noSessionSend = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ outbox_id: queuedId }),
  }),
  { env: ownerEnv, store: flipStore, gmail: flipGmail, nowMs }
);
check(noSessionSend.status === 401 && flipSends === 0, "t-no-autosend send without an owner session is refused");
const missingId = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "send" }),
  }),
  { env: ownerEnv, store: flipStore, gmail: flipGmail, nowMs }
);
check(missingId.status === 400 && flipSends === 0, "t-no-autosend send requires one explicit outbox id");
const unapprovedSend = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ outbox_id: draftOnlyId }),
  }),
  { env: ownerEnv, store: flipStore, gmail: flipGmail, nowMs }
);
check(unapprovedSend.status === 409 && flipSends === 0 && flipStore.outbox.get(draftOnlyId)?.status === "draft", "t-no-autosend a draft is not sendable");
const approvedRow = flipStore.outbox.get(queuedId);
if (approvedRow) approvedRow.approved_by = "mallory";
const forgedOwner = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ outbox_id: queuedId }),
  }),
  { env: ownerEnv, store: flipStore, gmail: flipGmail, nowMs }
);
check(forgedOwner.status === 409 && flipSends === 0, "t-no-autosend send requires approved_by joe");
if (approvedRow) approvedRow.approved_by = "joe";
const explicitSend = await handleOpsSend(
  new Request("https://quote.preppyservices.com/api/ops/send", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ outbox_id: queuedId }),
  }),
  { env: ownerEnv, store: flipStore, gmail: flipGmail, nowMs }
);
check(explicitSend.status === 200 && flipSends === 1 && flipStore.outbox.get(queuedId)?.status === "sent", "t-no-autosend one approved outbox id sends only that row");
check(flipStore.outbox.get(draftOnlyId)?.status === "draft", "t-no-autosend the other queued row stays unsent");

resetLoginLockout();
const lockBase = Date.parse("2026-12-04T18:00:00.000Z");
async function attemptLogin(password: string, at: number, forwardedFor: string) {
  return handleOpsLogin(
    new Request("https://quote.preppyservices.com/api/ops/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "quote.preppyservices.com",
        origin: "https://quote.preppyservices.com",
        "x-forwarded-for": forwardedFor,
      },
      body: JSON.stringify({ password }),
    }),
    ownerEnv,
    at,
    gmailStore
  );
}
for (let attempt = 0; attempt < 4; attempt += 1) {
  const failed = await attemptLogin("wrong-password", lockBase, "203.0.113.10");
  check(failed.status === 401, "a failed password before lockout is 401");
}
const fifth = await attemptLogin("wrong-password", lockBase, "203.0.113.10");
await flushRsi();
check(fifth.status === 429 && fifth.headers.get("retry-after") === "900", "five failed attempts return 429 with Retry-After");
const fifthBody = (await fifth.json()) as { reason?: string; message?: string };
check(fifthBody.reason === "login_lockout" && fifthBody.message === "Too many sign in attempts. Try again in 15 minutes.", "lockout message is explicit");
const duringLock = await attemptLogin(ownerEnv.OPS_OWNER_PASSWORD, lockBase + 1000, "203.0.113.99");
check(duringLock.status === 429, "a valid password stays locked until the window expires");
check(gmailStore.exceptions.some((row) => row.category === "login_lockout" && row.reason_code === "login_lockout"), "login_lockout is logged through the RSI hook");
const afterLock = await attemptLogin(ownerEnv.OPS_OWNER_PASSWORD, lockBase + 15 * 60 * 1000, "203.0.113.10");
check(afterLock.status === 200, "login works again after the 15 minute lockout");
for (let attempt = 0; attempt < 4; attempt += 1) {
  const failed = await attemptLogin("wrong-password", lockBase + 16 * 60 * 1000, "203.0.113.10");
  check(failed.status === 401, "a successful login resets the failure counter");
}
resetLoginLockout();
for (let attempt = 0; attempt < 5; attempt += 1) {
  await attemptLogin("wrong-password", lockBase, `198.51.100.${attempt}`);
}
const rotated = await attemptLogin(ownerEnv.OPS_OWNER_PASSWORD, lockBase + 1000, "198.51.100.50");
check(rotated.status === 429, "rotating forwarded IP headers cannot bypass the global lockout");

const gatedContact = await quoteStore.insertContact({
  kind: "resident",
  email_normalized: "nobuilding@example.com",
  lang: "en",
});
const gated = await quoteStore.insertOutbox(
  {
    channel: "gmail",
    recipient: "nobuilding@example.com",
    subject: "Hello",
    body: "Hello. Call or text 305-414-0305.",
    status: "ready_for_joe",
    preflight_report_json: { status: "PASS", violations: [] },
    created_by: "rsi-test",
    kind: "resident",
    contact_id: gatedContact.id,
    dedupe_key: "gate-resident",
  },
  nowIso
);
check(gated !== "duplicate" && gated !== "blocked" && gated.status === "preflight_failed", "t-resident-no-building a resident without a building is not queued");
await quoteStore.updateContact(gatedContact.id, { suppressed_at: nowIso, suppressed_reason: "stop,blacklist" });
const mergedContact = await quoteStore.updateContact(gatedContact.id, { display_name: "Kept" });
check(mergedContact?.suppressed_reason === "stop,blacklist" && mergedContact.suppressed_at === nowIso, "t-suppression-survives-merge suppression survives a contact update");

check(canonicalMailbox("info@preprock.com") === "info@preppyservices.com", "the primary address routes to the single history cursor");
check(canonicalMailbox("gaby@preppyservices.com") === "info@preppyservices.com", "gaby@ routes to the single history cursor");
check(canonicalMailbox("info@preppyservices.com") === "info@preppyservices.com", "the info alias routes to the single history cursor");
check(
  mailboxFromHeaders([
    { name: "To", value: "Info <info@preppyservices.com>" },
    { name: "Cc", value: "Gaby <gaby@preppyservices.com>" },
  ]) === "gaby@preppyservices.com",
  "Cc gaby@ tags the message as gaby"
);
check(
  mailboxFromHeaders([{ name: "Delivered-To", value: "gaby@preppyservices.com" }]) === "gaby@preppyservices.com",
  "Delivered-To gaby@ tags the message as gaby"
);

const gmailAliasEnv = {
  GMAIL_OAUTH_CLIENT_ID: "client-id",
  GMAIL_OAUTH_CLIENT_SECRET: "client-secret",
  GMAIL_REFRESH_TOKEN_INFO: "info-refresh-token",
  GMAIL_REFRESH_TOKEN_GABY: "gaby-refresh-token",
  GMAIL_PUBSUB_TOPIC: "projects/preppy/topics/preppy-gmail-events",
};

type GmailCall = { url: string; method: string; body: string };
type ScriptedAlias = { sendAsEmail: string; isPrimary?: boolean; verificationStatus?: string };
type ScriptedMessage = { to?: string; cc?: string; deliveredTo?: string; from?: string };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function scriptGmailFetch(options: {
  historyId?: string;
  messages?: Record<string, ScriptedMessage>;
  sendAs?: ScriptedAlias[];
  sendStatus?: number;
}) {
  const calls: GmailCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = input instanceof URL ? input.href : String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : init?.body instanceof URLSearchParams ? init.body.toString() : "";
    calls.push({ url, method, body });
    if (url.includes("oauth2.googleapis.com/token")) return jsonResponse({ access_token: "ya29.test-access" });
    if (url.includes("/users/me/history")) {
      const ids = Object.keys(options.messages ?? {});
      return jsonResponse({
        historyId: options.historyId ?? "90",
        history: ids.map((id) => ({ messagesAdded: [{ message: { id } }] })),
      });
    }
    if (url.includes("/users/me/messages/") && method !== "POST") {
      const id = decodeURIComponent(url.split("/messages/")[1]?.split("?")[0] ?? "");
      const message = options.messages?.[id] ?? {};
      const headers = [
        { name: "From", value: message.from ?? "Ada <ada@example.com>" },
        { name: "To", value: message.to ?? "info@preppyservices.com" },
        { name: "Subject", value: "Hello" },
      ];
      if (message.cc) headers.push({ name: "Cc", value: message.cc });
      if (message.deliveredTo) headers.push({ name: "Delivered-To", value: message.deliveredTo });
      return jsonResponse({
        id,
        threadId: `t-${id}`,
        labelIds: ["INBOX"],
        internalDate: String(nowMs),
        payload: { headers, mimeType: "text/plain", body: { data: Buffer.from("hello").toString("base64url") } },
      });
    }
    if (url.includes("/users/me/watch")) return jsonResponse({ historyId: "70", expiration: String(nowMs + 86_400_000) });
    if (url.includes("/users/me/settings/sendAs")) return jsonResponse({ sendAs: options.sendAs ?? [] });
    if (url.includes("/users/me/messages/send")) {
      if ((options.sendStatus ?? 200) !== 200) return new Response("no", { status: options.sendStatus });
      return jsonResponse({ id: "sent-alias-1" });
    }
    return new Response("unexpected", { status: 500 });
  };
  return { fetchImpl, calls };
}

function tokenUsesInfo(calls: GmailCall[]): boolean {
  const tokens = calls.filter((call) => call.url.includes("oauth2.googleapis.com/token"));
  return tokens.length > 0 && tokens.every((call) => call.body.includes("refresh_token=info-refresh-token") && !call.body.includes("gaby-refresh-token"));
}

function urlsUseMe(calls: GmailCall[]): boolean {
  const gmailCalls = calls.filter((call) => call.url.includes("gmail.googleapis.com"));
  return gmailCalls.length > 0 && gmailCalls.every((call) => call.url.includes("/users/me/") || call.url.endsWith("/users/me")) && gmailCalls.every((call) => !call.url.includes("@") && !call.url.includes("%40"));
}

const acceptedAliases: ScriptedAlias[] = [
  { sendAsEmail: "info@preprock.com", isPrimary: true },
  { sendAsEmail: "info@preppyservices.com", verificationStatus: "accepted" },
  { sendAsEmail: "gaby@preppyservices.com", verificationStatus: "accepted" },
];
const taggedMessages: Record<string, ScriptedMessage> = {
  "gaby-to": { to: "Gaby <gaby@preppyservices.com>", from: "Ada <ada@example.com>" },
  "info-to": { to: "Info <info@preppyservices.com>", from: "Bea <bea@example.com>" },
};
const aliasScript = scriptGmailFetch({ historyId: "90", messages: taggedMessages, sendAs: acceptedAliases });
const aliasClient = gmailClientFromEnv(gmailAliasEnv, aliasScript.fetchImpl);
check(aliasClient.configured === true, "the info refresh token configures the client");
const gabyOnly = gmailClientFromEnv({ ...gmailAliasEnv, GMAIL_REFRESH_TOKEN_INFO: "  " }, aliasScript.fetchImpl);
check(gabyOnly.configured === false, "a gaby refresh token alone does not configure the client");

const tagged = await aliasClient.listHistory("gaby@preppyservices.com", "41");
check(tokenUsesInfo(aliasScript.calls), "only the INFO token is used for gaby@");
check(urlsUseMe(aliasScript.calls), "history and message URLs use users/me");
check(tagged.messages.find((message) => message.messageId === "gaby-to")?.mailbox === "gaby@preppyservices.com", "a To: gaby@ message is tagged gaby@");
check(tagged.messages.find((message) => message.messageId === "info-to")?.mailbox === "info@preppyservices.com", "a To: info@ message is tagged info");

const gabyAliasStore = createMemoryStore();
const gabyRouted = await processInboundGmail(
  gabyAliasStore,
  tagged.messages.find((message) => message.messageId === "gaby-to") ?? inbound("gaby@preppyservices.com", "gaby-to", "Ada <ada@example.com>", "hello"),
  nowIso
);
check(gabyRouted.action === "draft", "a gaby-tagged message still drafts in the reply loop");
check(
  [...gabyAliasStore.outbox.values()].some((row) => row.sender === "gaby@preppyservices.com"),
  "a gaby@ inbound draft uses From gaby@"
);
const infoAliasStore = createMemoryStore();
const infoRouted = await processInboundGmail(
  infoAliasStore,
  tagged.messages.find((message) => message.messageId === "info-to") ?? inbound("info@preppyservices.com", "info-to", "Bea <bea@example.com>", "hello"),
  nowIso
);
check(infoRouted.action === "draft", "an info-tagged message still drafts in the reply loop");
check(
  [...infoAliasStore.outbox.values()].some((row) => row.sender === "info@preppyservices.com"),
  "an info@ inbound draft uses From info@"
);

const aliasSent = await aliasClient.send({
  from: "gaby@preppyservices.com",
  to: "ada@example.com",
  subject: "Hello",
  body: "Thanks",
});
const sendCall = aliasScript.calls.find((call) => call.url.includes("/messages/send"));
const aliasRaw = sendCall ? Buffer.from((JSON.parse(sendCall.body) as { raw?: string }).raw ?? "", "base64url").toString("utf8") : "";
check(aliasSent.id === "sent-alias-1" && aliasRaw.startsWith("From: gaby@preppyservices.com"), "send-as accepted lets the send through with the From header preserved");
check(aliasScript.calls.filter((call) => call.url.includes("/settings/sendAs")).length === 1, "the send-as check is cached in memory");
await aliasClient.send({ from: "gaby@preppyservices.com", to: "ada@example.com", subject: "Hello", body: "Thanks again" });
check(aliasScript.calls.filter((call) => call.url.includes("/settings/sendAs")).length === 1, "a second send reuses the cached send-as list");
check(tokenUsesInfo(aliasScript.calls) && urlsUseMe(aliasScript.calls), "send and watch paths keep the info token and users/me");

async function expectUnverified(label: string, sendAs: ScriptedAlias[]) {
  const script = scriptGmailFetch({ sendAs });
  const client = gmailClientFromEnv(gmailAliasEnv, script.fetchImpl);
  let message = "";
  try {
    await client.send({ from: "gaby@preppyservices.com", to: "ada@example.com", subject: "Hello", body: "Thanks" });
  } catch (error) {
    message = error instanceof Error ? error.message : "";
  }
  const sentAny = script.calls.some((call) => call.url.includes("/messages/send"));
  check(message === "gmail_sendas_unverified" && !sentAny, label);
}

await expectUnverified("send-as missing throws gmail_sendas_unverified and makes no send call", [
  { sendAsEmail: "info@preprock.com", isPrimary: true },
]);
await expectUnverified("send-as pending throws gmail_sendas_unverified and makes no send call", [
  { sendAsEmail: "info@preprock.com", isPrimary: true },
  { sendAsEmail: "gaby@preppyservices.com", verificationStatus: "pending" },
]);

const primaryScript = scriptGmailFetch({
  sendAs: [{ sendAsEmail: "info@preprock.com", isPrimary: true }],
});
const primaryClient = gmailClientFromEnv(gmailAliasEnv, primaryScript.fetchImpl);
const primarySent = await primaryClient.send({
  from: "info@preprock.com",
  to: "ada@example.com",
  subject: "Hello",
  body: "Thanks",
});
check(primarySent.id === "sent-alias-1", "the primary address sends without a verificationStatus");

const cursorStore = createMemoryStore();
cursorStore.facts.set("ops.gmail_history", {
  "info@preppyservices.com": { historyId: "41", expiration: "old" },
  "gaby@preppyservices.com": { historyId: "99", expiration: null },
});
const cursorScript = scriptGmailFetch({ historyId: "42", messages: {} });
const cursorClient = gmailClientFromEnv(gmailAliasEnv, cursorScript.fetchImpl);
await processGmailNotification(cursorStore, cursorClient, { emailAddress: "info@preprock.com", historyId: "50" }, nowIso);
const historyUrl = cursorScript.calls.find((call) => call.url.includes("/history"))?.url ?? "";
check(historyUrl.includes("startHistoryId=41") && !historyUrl.includes("startHistoryId=99"), "existing history-cursor state is still read");
const storedCursor = cursorStore.facts.get("ops.gmail_history") as Record<string, { historyId?: string }>;
check(storedCursor["info@preppyservices.com"]?.historyId === "42", "the advanced cursor stays on the canonical info key");

const legacyStore = createMemoryStore();
legacyStore.facts.set("ops.gmail_history", {
  "info@preprock.com": { historyId: "33", expiration: null },
});
const legacyScript = scriptGmailFetch({ historyId: "34", messages: {} });
await processGmailNotification(legacyStore, gmailClientFromEnv(gmailAliasEnv, legacyScript.fetchImpl), { emailAddress: "info@preprock.com", historyId: "40" }, nowIso);
check(
  (legacyScript.calls.find((call) => call.url.includes("/history"))?.url ?? "").includes("startHistoryId=33"),
  "a cursor stored under the primary address is still read"
);

const watchStore = createMemoryStore();
watchStore.facts.set("ops.gmail_history", {
  "info@preppyservices.com": { historyId: "41", expiration: "old" },
});
const watchScript = scriptGmailFetch({
  historyId: "72",
  messages: {},
  sendAs: acceptedAliases,
});
const watchClient = gmailClientFromEnv(gmailAliasEnv, watchScript.fetchImpl);
const watchResponse = await handleGmailWatch(
  new Request("https://quote.preppyservices.com/api/cron/gmail-watch", { headers: { Authorization: "Bearer cron" } }),
  { cronSecret: "cron", store: watchStore, gmail: watchClient, nowMs }
);
const watchBody = (await watchResponse.json()) as {
  ok?: boolean;
  mailboxes?: Array<{ mailbox?: string; watched?: boolean; historyId?: string; expiration?: string; primary?: boolean; sendAs?: string }>;
};
const watched = (watchBody.mailboxes ?? []).filter((row) => row.watched);
const gabyStatus = (watchBody.mailboxes ?? []).find((row) => row.mailbox === "gaby@preppyservices.com");
const primaryStatus = (watchBody.mailboxes ?? []).find((row) => row.mailbox === "info@preprock.com");
const infoStatus = (watchBody.mailboxes ?? []).find((row) => row.mailbox === "info@preppyservices.com");
const watchCalls = watchScript.calls.filter((call) => call.method === "POST" && call.url.includes("/users/me/watch"));
check(watchResponse.status === 200 && watchBody.ok === true && watched.length === 1 && watchCalls.length === 1, "the cron watches exactly one mailbox");
check(infoStatus?.watched === true && infoStatus.historyId === "72", "the watched row is the info mailbox");
check(primaryStatus?.watched === false && primaryStatus.primary === true, "the primary address is reported and not watched again");
check(gabyStatus?.watched === false && gabyStatus.sendAs === "accepted", "the cron reports gaby send-as readiness without sending");
const watchJson = JSON.stringify(watchBody);
check(!watchJson.includes("info-refresh-token") && !watchJson.includes("gaby-refresh-token") && !watchJson.includes("ya29"), "the cron response has no secrets");
check(!watchScript.calls.some((call) => call.url.includes("/messages/send")), "the send-as report does not send");
check(
  (watchScript.calls.find((call) => call.url.includes("/history"))?.url ?? "").includes("startHistoryId=41"),
  "the cron keeps the existing info history cursor"
);
check(tokenUsesInfo(watchScript.calls) && urlsUseMe(watchScript.calls), "the cron uses the info token and users/me");

const safeSendSql = readFileSync(join(root, "supabase/migrations/20261204_outbox_safe_send.sql"), "utf8");
check(safeSendSql.includes("'sending'") && safeSendSql.includes("'failed'") && safeSendSql.includes("'canceled'"), "the safe-send migration allows sending, failed, and canceled");
check(safeSendSql.includes("approved_hash") && safeSendSql.includes("approved_at") && safeSendSql.includes("provider_message_id"), "the safe-send migration adds the approval hash and provider id");
check(safeSendSql.includes("josephlanigan@gmail.com") && safeSendSql.includes("status = 'approved'") && safeSendSql.includes("status = 'canceled'"), "the migration cancels approved rows, including the josephlanigan test draft");
check(!safeSendSql.includes("ops.sending_enabled") , "the migration does not turn sending on");

const nyDay = nyDayWindow(nowMs);
check(nyDay.day === "2026-12-04" && nyDay.startIso === "2026-12-04T05:00:00.000Z", "the daily cap uses the America/New_York calendar day");
check(gmailStore.outbox.get(pendingId)?.approved_hash === approvalHash({
  recipient: gmailStore.outbox.get(pendingId)?.recipient ?? "",
  sender: gmailStore.outbox.get(pendingId)?.sender ?? null,
  subject: gmailStore.outbox.get(pendingId)?.subject ?? null,
  body: gmailStore.outbox.get(pendingId)?.body ?? "",
}), "approval stores the hash of recipient, sender, subject, and body");

function ownerSend(store: ReturnType<typeof createMemoryStore>, id: string, gmailClient: typeof gmail) {
  return handleOpsSend(
    new Request("https://quote.preppyservices.com/api/ops/send", {
      method: "POST",
      headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }),
    { env: ownerEnv, store, gmail: gmailClient, nowMs }
  );
}

async function readyRow(store: ReturnType<typeof createMemoryStore>, dedupe: string, recipient = "guest@example.com") {
  return store.insertOutbox(
    {
      channel: "gmail",
      recipient,
      sender: "info@preppyservices.com",
      subject: "Preppy Services",
      body: "Hello, we received your yes. Call or text 305-414-0305.",
      status: "ready_for_joe",
      preflight_report_json: { status: "PASS", violations: [] },
      created_by: "safe-send-test",
      kind: "yes",
      dedupe_key: dedupe,
    },
    nowIso
  );
}

const claimStore = createMemoryStore();
claimStore.facts.set("ops.sending_enabled", true);
claimStore.facts.set("ops.sending_enabled_at", "2026-12-04T14:00:00.000Z");
const claimDraft = await readyRow(claimStore, "safe-claim");
const claimId = claimDraft !== "duplicate" && claimDraft !== "blocked" ? claimDraft.id : "";
const claimApproved = await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: claimId }),
  }),
  { env: ownerEnv, store: claimStore, gmail, nowMs }
);
check(claimApproved.status === 200 && !!claimStore.outbox.get(claimId)?.approved_hash, "safe send approval writes approved_hash");
let claimSends = 0;
const claimGmail = { ...gmail, async send() { claimSends += 1; return { id: "claim-sent" }; } };
const [firstClaim, secondClaim] = await Promise.all([ownerSend(claimStore, claimId, claimGmail), ownerSend(claimStore, claimId, claimGmail)]);
const claimStatuses = [firstClaim.status, secondClaim.status].sort();
check(claimSends === 1 && claimStore.outbox.get(claimId)?.status === "sent" && claimStatuses.includes(200), "a double send claims once and calls Gmail once");
check(claimStore.outbox.get(claimId)?.provider_message_id === "claim-sent", "a successful send stores the Gmail message id");

const hashStore = createMemoryStore();
hashStore.facts.set("ops.sending_enabled", true);
hashStore.facts.set("ops.sending_enabled_at", "2026-12-04T14:00:00.000Z");
const hashDraft = await readyRow(hashStore, "safe-hash");
const hashId = hashDraft !== "duplicate" && hashDraft !== "blocked" ? hashDraft.id : "";
await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: hashId }),
  }),
  { env: ownerEnv, store: hashStore, gmail, nowMs }
);
const hashRow = hashStore.outbox.get(hashId);
if (hashRow) hashRow.body = "Hello, this text was edited after approval. Call or text 305-414-0305.";
let hashSends = 0;
const hashGmail = { ...gmail, async send() { hashSends += 1; return { id: "nope" }; } };
const hashSend = await ownerSend(hashStore, hashId, hashGmail);
check(hashSend.status === 409 && hashSends === 0 && hashStore.outbox.get(hashId)?.status === "failed" && hashStore.outbox.get(hashId)?.last_error === "hash_mismatch", "a hash mismatch is failed and is not sent");

const staleStore = createMemoryStore();
staleStore.facts.set("ops.sending_enabled", true);
staleStore.facts.set("ops.sending_enabled_at", "2026-12-03T14:00:00.000Z");
const staleDraft = await readyRow(staleStore, "safe-stale");
const staleId = staleDraft !== "duplicate" && staleDraft !== "blocked" ? staleDraft.id : "";
await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: staleId }),
  }),
  { env: ownerEnv, store: staleStore, gmail, nowMs }
);
const staleRow = staleStore.outbox.get(staleId);
if (staleRow) staleRow.approved_at = "2026-12-03T14:30:00.000Z";
let staleSends = 0;
const staleGmail = { ...gmail, async send() { staleSends += 1; return { id: "nope" }; } };
const staleSend = await ownerSend(staleStore, staleId, staleGmail);
const staleBody = (await staleSend.json()) as { reason?: string };
check(staleSend.status === 409 && staleBody.reason === "expired" && staleSends === 0 && staleStore.outbox.get(staleId)?.status === "approved", "an approval older than 24 hours is not sent");

const earlyStore = createMemoryStore();
earlyStore.facts.set("ops.sending_enabled", true);
earlyStore.facts.set("ops.sending_enabled_at", "2026-12-04T16:00:00.000Z");
const earlyDraft = await readyRow(earlyStore, "safe-early");
const earlyId = earlyDraft !== "duplicate" && earlyDraft !== "blocked" ? earlyDraft.id : "";
await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: earlyId }),
  }),
  { env: ownerEnv, store: earlyStore, gmail, nowMs }
);
let earlySends = 0;
const earlyGmail = { ...gmail, async send() { earlySends += 1; return { id: "nope" }; } };
const earlySend = await ownerSend(earlyStore, earlyId, earlyGmail);
const earlyBody = (await earlySend.json()) as { reason?: string };
check(earlySend.status === 409 && earlyBody.reason === "before_flip" && earlySends === 0 && earlyStore.outbox.get(earlyId)?.status === "approved", "an approval from before the flip needs a fresh approval");

const capStore = createMemoryStore();
capStore.facts.set("ops.sending_enabled", true);
capStore.facts.set("ops.sending_enabled_at", "2026-12-04T14:00:00.000Z");
for (let sentIndex = 0; sentIndex < 25; sentIndex += 1) {
  const seeded = await readyRow(capStore, `safe-cap-${sentIndex}`, `cap${sentIndex}@example.com`);
  if (seeded !== "duplicate" && seeded !== "blocked") {
    await capStore.updateOutbox(seeded.id, { status: "sent", sent_at: nowIso, approved_by: "joe", approved_at: "2026-12-04T14:30:00.000Z" });
  }
}
const capDraft = await readyRow(capStore, "safe-cap-next");
const capId = capDraft !== "duplicate" && capDraft !== "blocked" ? capDraft.id : "";
await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: capId }),
  }),
  { env: ownerEnv, store: capStore, gmail, nowMs }
);
let capSends = 0;
const capGmail = { ...gmail, async send() { capSends += 1; return { id: "nope" }; } };
const capSend = await ownerSend(capStore, capId, capGmail);
const capBody = (await capSend.json()) as { reason?: string };
check(capSend.status === 409 && capBody.reason === "daily_cap" && capSends === 0 && capStore.outbox.get(capId)?.status === "approved", "the 26th send in an America/New_York day is refused");

const priorDay = await readyRow(capStore, "safe-prior-day", "yesterday@example.com");
if (priorDay !== "duplicate" && priorDay !== "blocked") {
  await capStore.updateOutbox(priorDay.id, { status: "sent", sent_at: "2026-12-04T04:30:00.000Z" });
}
check((await capStore.countSentBetween(nyDay.startIso, nyDay.endIso)) === 25, "a send from the previous New York day does not count toward the cap");

const failStore = createMemoryStore();
failStore.facts.set("ops.sending_enabled", true);
failStore.facts.set("ops.sending_enabled_at", "2026-12-04T14:00:00.000Z");
const failDraft = await readyRow(failStore, "safe-fail");
const failId = failDraft !== "duplicate" && failDraft !== "blocked" ? failDraft.id : "";
await handleOpsApprove(
  new Request("https://quote.preppyservices.com/api/ops/approve", {
    method: "POST",
    headers: { cookie, origin: "https://quote.preppyservices.com", host: "quote.preppyservices.com", "x-ops-csrf": queue.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ id: failId }),
  }),
  { env: ownerEnv, store: failStore, gmail, nowMs }
);
let failSends = 0;
const failGmail = {
  ...gmail,
  async send() {
    failSends += 1;
    throw new Error("gmail_timeout");
  },
};
const failedSend = await ownerSend(failStore, failId, failGmail);
const failedRetry = await ownerSend(failStore, failId, failGmail);
check(failedSend.status === 502 && failedRetry.status === 409 && failSends === 1, "a failed send is not retried");
check(failStore.outbox.get(failId)?.status === "failed" && failStore.outbox.get(failId)?.last_error === "gmail_failed", "a Gmail error marks the row failed");

const deskSource = readFileSync(join(root, "lib/v7/ops-desk.ts"), "utf8");
const safeSource = readFileSync(join(root, "lib/v7/safe-send.ts"), "utf8");
check(!deskSource.includes('facts.set("ops.sending_enabled", true)') && !safeSource.includes("sending_enabled\", true"), "sending stays off in the safe-send code");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 webhook backbone tests passed");

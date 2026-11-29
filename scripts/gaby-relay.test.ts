/**
 * Jobber webhook signatures and the best-effort relay to Gaby's routine.
 * The relay secret stays on the server. An unset secret skips the forward.
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { handleJobberBooking, type JobberDeps, type JobberEnv } from "../lib/jobberBooking.ts";
import { GABY_ROUTINE_WEBHOOK_URL_DEFAULT, relayToGaby } from "../lib/gabyRelay.ts";
import { handleJobberWebhook, type JobberWebhookDeps } from "../lib/jobberWebhook.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CLIENT_SECRET = "jobber-client-secret";
const RELAY_SECRET = "gaby-relay-secret";
const DEFAULT_URL = "https://api2.cursor.sh/automations/webhook/64a6f7c2-ce75-5c1b-b156-612f10b594a7";

function sign(raw: string, secret = CLIENT_SECRET): string {
  return createHmac("sha256", secret).update(raw).digest("base64");
}

function webhookRequest(raw: string, header?: string): Request {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (header !== undefined) headers.set("X-Jobber-Hmac-SHA256", header);
  return new Request("https://quote.preppyservices.com/api/jobber-webhook", {
    method: "POST",
    headers,
    body: raw,
  });
}

type Seen = { url: string; init?: RequestInit };

function recordingFetch(calls: Seen[], status = 200): JobberWebhookDeps["fetch"] {
  return async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response("ok", { status });
  };
}

const webhookEnv = {
  JOBBER_CLIENT_SECRET: CLIENT_SECRET,
  GABY_ROUTINE_WEBHOOK_SECRET: RELAY_SECRET,
};

async function runWebhook(
  request: Request,
  env: JobberWebhookDeps["env"],
  fetchImpl: JobberWebhookDeps["fetch"],
  waitUntil?: JobberWebhookDeps["waitUntil"]
) {
  return handleJobberWebhook(request, { env, fetch: fetchImpl, waitUntil });
}

const payload = JSON.stringify({
  data: {
    webHookEvent: {
      topic: "INVOICE_UPDATE",
      appId: "app",
      accountId: "MQ==",
      itemId: "INV1",
      occurredAt: "2026-07-16T16:31:31-06:00",
    },
  },
});

const validCalls: Seen[] = [];
const valid = await runWebhook(webhookRequest(payload, sign(payload)), webhookEnv, recordingFetch(validCalls));
check(valid.status === 200, "valid signature returns 200");
check(validCalls.length === 1, "valid signature forwards once");
const validInit = validCalls[0]?.init;
const validHeaders = new Headers(validInit?.headers);
check(validCalls[0]?.url === DEFAULT_URL, "forward uses the default routine URL");
check(validHeaders.get("Authorization") === `Bearer ${RELAY_SECRET}`, "forward sends the bearer secret");
check(validHeaders.get("Content-Type") === "application/json", "forward is JSON");
const validBody = validInit?.body ? JSON.parse(String(validInit.body)) : null;
check(
  JSON.stringify(validBody) ===
    JSON.stringify({
      source: "jobber",
      topic: "INVOICE_UPDATE",
      itemId: "INV1",
      occurredAt: "2026-07-16T16:31:31-06:00",
    }),
  "forward keeps only source, topic, itemId, and occurredAt"
);
check(!String(validInit?.body || "").includes(RELAY_SECRET), "relay body does not contain the secret");
check(!String(validInit?.body || "").includes(CLIENT_SECRET), "relay body does not contain the Jobber secret");

const missingHeader = await runWebhook(webhookRequest(payload), webhookEnv, recordingFetch([]));
check(missingHeader.status === 401, "missing signature is rejected");

const badSignature = await runWebhook(
  webhookRequest(payload, sign(payload, "other-secret")),
  webhookEnv,
  recordingFetch([])
);
check(badSignature.status === 401, "wrong signature is rejected");

const shortHeader = await runWebhook(webhookRequest(payload, "abc"), webhookEnv, recordingFetch([]));
check(shortHeader.status === 401, "a short signature is rejected without throwing");

const noSecretCalls: Seen[] = [];
const noSecret = await runWebhook(
  webhookRequest(payload, sign(payload)),
  { GABY_ROUTINE_WEBHOOK_SECRET: RELAY_SECRET },
  recordingFetch(noSecretCalls)
);
check(noSecret.status === 401, "missing Jobber client secret is rejected");
check(noSecretCalls.length === 0, "rejected webhooks are not forwarded");

const blankSecret = await runWebhook(
  webhookRequest(payload, sign(payload)),
  { JOBBER_CLIENT_SECRET: "   ", GABY_ROUTINE_WEBHOOK_SECRET: RELAY_SECRET },
  recordingFetch([])
);
check(blankSecret.status === 401, "blank Jobber client secret is rejected");

const skipCalls: Seen[] = [];
const skipped = await runWebhook(
  webhookRequest(payload, sign(payload)),
  { JOBBER_CLIENT_SECRET: CLIENT_SECRET },
  recordingFetch(skipCalls)
);
check(skipped.status === 200, "unset relay secret still acknowledges the webhook");
check(skipCalls.length === 0, "unset relay secret skips the forward");

const legacyRaw = JSON.stringify({
  data: { webHookEvent: { topic: "REQUEST_CREATE", itemId: "RQ1", occuredAt: "2023-01-02T03:04:05Z" } },
});
const legacyCalls: Seen[] = [];
const legacy = await runWebhook(
  webhookRequest(legacyRaw, sign(legacyRaw)),
  webhookEnv,
  recordingFetch(legacyCalls)
);
check(legacy.status === 200, "legacy occuredAt still acknowledges");
const legacyBody = legacyCalls[0]?.init?.body ? JSON.parse(String(legacyCalls[0].init.body)) : null;
check(legacyBody?.occurredAt === "2023-01-02T03:04:05Z", "legacy occuredAt fills occurredAt");
check(legacyBody?.topic === "REQUEST_CREATE" && legacyBody?.itemId === "RQ1", "legacy payload keeps topic and itemId");

const sparseRaw = JSON.stringify({ data: { webHookEvent: { topic: "PAYMENT_CREATE" } } });
const sparseCalls: Seen[] = [];
const sparse = await runWebhook(
  webhookRequest(sparseRaw, sign(sparseRaw)),
  webhookEnv,
  recordingFetch(sparseCalls)
);
check(sparse.status === 200, "absent fields still acknowledge");
const sparseBody = sparseCalls[0]?.init?.body ? JSON.parse(String(sparseCalls[0].init.body)) : null;
check(sparseBody?.topic === "PAYMENT_CREATE", "present topic is kept");
check(sparseBody?.itemId === null && sparseBody?.occurredAt === null, "absent itemId and occurredAt are null");

const garbage = "not-json";
const garbageCalls: Seen[] = [];
const garbageResponse = await runWebhook(
  webhookRequest(garbage, sign(garbage)),
  webhookEnv,
  recordingFetch(garbageCalls)
);
check(garbageResponse.status === 200, "non JSON body with a valid signature still acknowledges");
const garbageBody = garbageCalls[0]?.init?.body ? JSON.parse(String(garbageCalls[0].init.body)) : null;
check(
  garbageBody?.topic === null && garbageBody?.itemId === null && garbageBody?.occurredAt === null,
  "unreadable payloads forward null fields"
);

const customCalls: Seen[] = [];
const custom = await runWebhook(
  webhookRequest(payload, sign(payload)),
  { ...webhookEnv, GABY_ROUTINE_WEBHOOK_URL: "https://example.com/routine" },
  recordingFetch(customCalls)
);
check(custom.status === 200 && customCalls[0]?.url === "https://example.com/routine", "relay URL can be overridden");

let released = false;
let releaseFetch: (() => void) | null = null;
const deferred = new Promise<Response>((resolve) => {
  releaseFetch = () => {
    released = true;
    resolve(new Response("ok", { status: 200 }));
  };
});
const hungFetch: JobberWebhookDeps["fetch"] = async (input, init) => {
  customCalls.push({ url: String(input), init });
  return deferred;
};
let scheduled: Promise<unknown> | null = null;
const fast = await Promise.race([
  runWebhook(webhookRequest(payload, sign(payload)), webhookEnv, hungFetch, (promise) => {
    scheduled = promise;
  }),
  new Promise<Response>((resolve) => {
    setTimeout(() => resolve(new Response(null, { status: 599 })), 500);
  }),
]);
check(fast.status === 200, "waitUntil lets the webhook return before the forward finishes");
check(released === false, "the forward is still running when the webhook responds");
check(scheduled !== null, "the forward promise is handed to waitUntil");
releaseFetch?.();
if (scheduled) await scheduled;

const failedForward = await runWebhook(webhookRequest(payload, sign(payload)), webhookEnv, async () => {
  throw new Error("relay down");
});
check(failedForward.status === 200, "a relay failure still acknowledges the webhook");

const relayCalls: Seen[] = [];
const timed = await Promise.race([
  relayToGaby(
    async (_input, init) => {
      await new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error("missing timeout signal"));
          return;
        }
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
      return new Response("late", { status: 200 });
    },
    { GABY_ROUTINE_WEBHOOK_SECRET: RELAY_SECRET },
    { source: "jobber" },
    40
  ).then(() => "done"),
  new Promise<string>((resolve) => setTimeout(() => resolve("hung"), 500)),
]);
check(timed === "done", "a relay timeout finishes instead of hanging");
await relayToGaby(recordingFetch(relayCalls), { GABY_ROUTINE_WEBHOOK_SECRET: "   " }, { source: "form" });
check(relayCalls.length === 0, "a blank relay secret skips");
check(GABY_ROUTINE_WEBHOOK_URL_DEFAULT === DEFAULT_URL, "default routine URL matches the relay target");

const lead = {
  bookingId: "BK-100",
  status: "ok",
  start: "2026-12-05T23:00:00.000Z",
  slot: "Sat Dec 5, 6:00 PM",
  building: "Gran Paraiso",
  line: "01",
  unit: "3204",
  priceShown: 280,
  intro: true,
  name: "Ada Lovelace",
  email: "resident@example.com",
  phone: "3055550199",
  notes: "gate code",
  utm: { utm_source: "quo_sms" },
};

function bookingRequest(body: unknown) {
  return new Request("https://quote.preppyservices.com/api/booking/jobber", {
    method: "POST",
    headers: {
      Origin: "https://quote.preppyservices.com",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function runBooking(
  body: unknown,
  env: JobberEnv,
  fetchImpl: JobberDeps["fetch"],
  waitUntil?: JobberDeps["waitUntil"]
) {
  const response = await handleJobberBooking(bookingRequest(body), {
    env,
    fetch: fetchImpl,
    waitUntil,
    log: () => {},
  });
  const json = (await response.json()) as { synced: boolean; reason?: string };
  return { response, json };
}

const formCalls: Seen[] = [];
const formEnv: JobberEnv = { GABY_ROUTINE_WEBHOOK_SECRET: RELAY_SECRET };
const booked = await runBooking(lead, formEnv, recordingFetch(formCalls));
check(booked.response.status === 202 && booked.json.reason === "disabled", "form relay leaves the disabled booking response");
check(formCalls.length === 1, "a confirmed booking forwards once");
const formBody = formCalls[0]?.init?.body ? JSON.parse(String(formCalls[0].init.body)) : null;
check(
  JSON.stringify(formBody) ===
    JSON.stringify({
      source: "form",
      type: "residential",
      name: "Ada Lovelace",
      building: "Gran Paraiso",
      contact: "3055550199",
    }),
  "form relay sends source, type, name, building, and contact"
);
check(new Headers(formCalls[0]?.init?.headers).get("Authorization") === `Bearer ${RELAY_SECRET}`, "form relay uses the bearer secret");

const emailOnlyCalls: Seen[] = [];
const emailOnly = await runBooking(
  { ...lead, phone: "", email: "resident@example.com" },
  formEnv,
  recordingFetch(emailOnlyCalls)
);
const emailBody = emailOnlyCalls[0]?.init?.body ? JSON.parse(String(emailOnlyCalls[0].init.body)) : null;
check(emailOnly.response.status === 202, "email only contact still books");
check(emailBody?.contact === "resident@example.com", "contact falls back to email when phone is absent");

const missedCalls: Seen[] = [];
const missed = await runBooking({ ...lead, status: "error" }, formEnv, recordingFetch(missedCalls));
check(missed.response.status === 202, "a failed intake still returns 202");
check(missedCalls.length === 0, "a failed intake is not forwarded");

const quietCalls: Seen[] = [];
const quiet = await runBooking(lead, {}, async () => {
  quietCalls.push({ url: "called" });
  throw new Error("must not fetch");
});
check(quiet.response.status === 202, "unset secret still returns the booking response");
check(quietCalls.length === 0, "unset secret does not call fetch");

const broken = await runBooking(lead, formEnv, async () => {
  throw new Error("relay down");
});
check(broken.response.status === 202 && broken.json.reason === "disabled", "a form relay failure does not change the booking");

const syncCalls: Seen[] = [];
const syncEnv: JobberEnv = {
  ...formEnv,
  JOBBER_SYNC_ENABLED: "true",
  JOBBER_CLIENT_ID: "client-id",
  JOBBER_CLIENT_SECRET: "client-secret",
  JOBBER_REFRESH_TOKEN: "refresh-token",
};
const synced = await runBooking(lead, syncEnv, async (input) => {
  const url = String(input);
  syncCalls.push({ url });
  if (url === DEFAULT_URL) return new Response("ok", { status: 200 });
  return new Response(JSON.stringify({ error: "invalid_grant" }), {
    status: 400,
    headers: { "Content-Type": "application/json" },
  });
});
check(synced.response.status === 202 && synced.json.reason === "token", "Jobber token failure stays a token failure");
check(syncCalls.some((call) => call.url === DEFAULT_URL), "a confirmed booking still forwards when Jobber sync fails");

const timeoutCalls: Seen[] = [];
const timedOut = await runBooking({ ...lead, status: "timeout" }, formEnv, recordingFetch(timeoutCalls));
check(timedOut.response.status === 202, "an unconfirmed booking still returns 202");
check(timeoutCalls.length === 0, "an unconfirmed booking is not forwarded");

let formReleased = false;
const formDeferred = new Promise<Response>((resolve) => {
  setTimeout(() => {
    formReleased = true;
    resolve(new Response("ok", { status: 200 }));
  }, 250);
});
const started = Date.now();
const quick = await runBooking(lead, formEnv, async () => formDeferred, () => {});
check(quick.response.status === 202, "waitUntil keeps the booking response");
check(Date.now() - started < 200, "the booking response is not waiting on the relay");
check(formReleased === false, "the form relay is still running after the response");

const widget = readFileSync(join(root, "components/PreppyLuxuryWidget.tsx"), "utf8");
const storefront = readFileSync(join(root, "components/StorefrontBooking.tsx"), "utf8");
check(!widget.includes("GABY_ROUTINE_WEBHOOK_SECRET"), "the quote widget does not contain the relay secret");
check(!storefront.includes("GABY_ROUTINE_WEBHOOK_SECRET"), "the storefront does not contain the relay secret");
check(!widget.includes(DEFAULT_URL), "the quote widget does not call the routine URL");
check(!storefront.includes(DEFAULT_URL), "the storefront does not call the routine URL");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("gaby relay guard passed");

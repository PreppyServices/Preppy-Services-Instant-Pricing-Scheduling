/**
 * Jobber sync retries transient upstream failures, keeps a stable booking ref,
 * and never reports a failed sync as synced.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  handleJobberBooking,
  resolveBookingRef,
  syncBackoffMs,
  type JobberDeps,
  type JobberEnv,
} from "../lib/jobberBooking.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const SECRET = "super-secret-refresh";
const CLIENT_SECRET = "client-secret-value";
const EMAIL = "resident@example.com";
const PHONE = "3055550199";
const FALLBACK = "https://ops.example/booking-fallback";
const ALERT = "https://ops.example/booking-alert";

const enabledEnv: JobberEnv = {
  JOBBER_SYNC_ENABLED: "true",
  JOBBER_CLIENT_ID: "client-id-value",
  JOBBER_CLIENT_SECRET: CLIENT_SECRET,
  JOBBER_REFRESH_TOKEN: SECRET,
};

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
  email: EMAIL,
  phone: PHONE,
  notes: "gate code",
  services: "Balcony glass cleaning",
};

type SyncBody = {
  ok?: boolean;
  synced?: boolean;
  reason?: string;
  error?: string;
  bookingRef?: string;
  attempts?: number;
  queuedFallback?: boolean;
  upstreamStatus?: number | null;
};

type Call = { url: string; body: string };

function bookingRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://quote.preppyservices.com/api/booking/jobber", {
    method: "POST",
    headers: {
      Origin: "https://quote.preppyservices.com",
      "Content-Type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function happyResponse(url: string, body: string) {
  if (url.includes("/oauth/token")) return jsonResponse({ access_token: "access-token-value" });
  const query = body ? (JSON.parse(body).query as string) : "";
  if (query.includes("clients(")) return jsonResponse({ data: { clients: { nodes: [] } } });
  if (query.includes("clientCreate")) {
    return jsonResponse({ data: { clientCreate: { client: { id: "C1" }, userErrors: [] } } });
  }
  if (query.includes("requests(")) return jsonResponse({ data: { requests: { nodes: [] } } });
  if (query.includes("requestCreateNote")) {
    return jsonResponse({ data: { requestCreateNote: { requestNote: { id: "N1" }, userErrors: [] } } });
  }
  if (query.includes("requestCreate")) {
    return jsonResponse({
      data: { requestCreate: { request: { id: "R1", title: "Widget booking" }, userErrors: [] } },
    });
  }
  return jsonResponse({ data: {} });
}

function noSleep() {
  return async () => {};
}

async function run(
  request: Request,
  env: JobberEnv,
  fetchImpl: JobberDeps["fetch"],
  sleep: JobberDeps["sleep"] = noSleep(),
  attemptTimeoutMs = 40
) {
  const lines: string[] = [];
  const response = await handleJobberBooking(request, {
    env,
    fetch: fetchImpl,
    log: (line) => lines.push(line),
    sleep,
    attemptTimeoutMs,
    syncBudgetMs: 5000,
  });
  const body = (await response.json()) as SyncBody;
  return { response, body, lines };
}

function sensitive(blob: string) {
  return (
    blob.includes(SECRET) ||
    blob.includes(CLIENT_SECRET) ||
    blob.includes(EMAIL) ||
    blob.includes(PHONE) ||
    blob.includes("gate code") ||
    blob.includes("Ada Lovelace")
  );
}

check(syncBackoffMs(0) === 200, "first retry waits 200 ms");
check(syncBackoffMs(1) === 400, "second retry waits 400 ms");

const refInput = {
  building: "Gran Paraiso",
  unit: "3204",
  line: "01",
  services: "Balcony glass cleaning",
  slot: "Sat Dec 5, 6:00 PM",
  start: "2026-12-05T23:00:00.000Z",
  priceShown: "280",
  intro: true,
  name: "Ada Lovelace",
  email: EMAIL,
  phone: PHONE,
};
const hashed = resolveBookingRef(refInput);
const hashedAgain = resolveBookingRef(refInput);
check(hashed === hashedAgain && hashed.startsWith("bk_"), "the same visit hashes to one booking ref");
check(resolveBookingRef({ ...refInput, unit: "9999" }) !== hashed, "a different unit gets a different ref");
check(resolveBookingRef({ ...refInput, bookingId: "BK-100" }) === "BK-100", "bookingId is the ref when no explicit ref is sent");
check(
  resolveBookingRef({ ...refInput, bookingId: "BK-100", bookingRef: "ref-42" }) === "ref-42",
  "an explicit bookingRef wins"
);
check(resolveBookingRef(refInput, "header-ref") === "header-ref", "the idempotency header is accepted");

const sleeps: number[] = [];
const rememberSleep = async (ms: number) => {
  sleeps.push(ms);
};

let tokenTries = 0;
const tokenThenHappy: Call[] = [];
const recovered = await run(
  bookingRequest(lead),
  enabledEnv,
  async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? init.body : "";
    tokenThenHappy.push({ url, body });
    if (url.includes("/oauth/token")) {
      tokenTries += 1;
      if (tokenTries === 1) return jsonResponse({ error: "unavailable" }, 500);
    }
    return happyResponse(url, body);
  },
  rememberSleep
);
check(recovered.response.status === 200 && recovered.body.ok === true && recovered.body.synced === true, "a 500 then success syncs");
check(recovered.body.attempts === 2, "a recovered 500 reports attempt 2");
check(recovered.body.bookingRef === "BK-100", "a recovered sync keeps the booking ref");
check(tokenTries === 2, "the token call is retried once");
check(sleeps[0] === 200, "the retry waits before the second token attempt");
check(!sensitive(recovered.lines.join("\n")), "a recovered sync log has no contact details");

let networkTries = 0;
const networkSleeps: number[] = [];
const networkRecovered = await run(
  bookingRequest(lead),
  enabledEnv,
  async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? init.body : "";
    if (url.includes("/oauth/token")) {
      networkTries += 1;
      if (networkTries < 3) throw new TypeError("fetch failed");
    }
    return happyResponse(url, body);
  },
  async (ms) => {
    networkSleeps.push(ms);
  }
);
check(
  networkRecovered.response.status === 200 && networkRecovered.body.synced === true && networkRecovered.body.attempts === 3,
  "a network error succeeds on attempt 3"
);
check(networkSleeps.join(",") === "200,400", "network retries use both backoff steps");

const rateSleeps: number[] = [];
let rateTries = 0;
const rateLimited = await run(
  bookingRequest(lead),
  enabledEnv,
  async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? init.body : "";
    if (url.includes("/oauth/token")) {
      rateTries += 1;
      if (rateTries === 1) return jsonResponse({ error: "slow down" }, 429);
    }
    return happyResponse(url, body);
  },
  async (ms) => {
    rateSleeps.push(ms);
  }
);
check(rateLimited.body.synced === true && rateLimited.body.attempts === 2, "HTTP 429 is retried and can succeed");
check(rateSleeps[0] === 200, "HTTP 429 waits before the next attempt");

const permanentCalls: Call[] = [];
const permanentSleeps: number[] = [];
const permanent = await run(
  bookingRequest(lead),
  { ...enabledEnv, BOOKING_FALLBACK_WEBHOOK_URL: FALLBACK },
  async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? init.body : "";
    permanentCalls.push({ url, body });
    if (url === FALLBACK) return jsonResponse({ ok: true });
    return jsonResponse({ error: "down" }, 500);
  },
  async (ms) => {
    permanentSleeps.push(ms);
  }
);
check(permanent.response.status === 502, "a permanent upstream failure returns 502");
check(permanent.body.ok === false && permanent.body.synced === false, "a permanent failure is not synced");
check(permanent.body.queuedFallback === true, "a configured fallback is marked queued");
check(permanent.body.bookingRef === "BK-100", "a permanent failure still returns the booking ref");
check(permanent.body.attempts === 3, "a permanent failure uses all 3 attempts");
check(permanent.body.upstreamStatus === 500, "a permanent failure reports the upstream status");
check(permanent.body.error === "upstream_500", "a permanent failure names the upstream error");
check(permanentSleeps.join(",") === "200,400", "a permanent failure backs off between attempts");
check(
  permanentCalls.filter((call) => call.url.includes("/oauth/token")).length === 3,
  "the token endpoint is called 3 times and then stops"
);
check(
  permanentCalls.every((call) => call.url.includes("/oauth/token") || call.url === FALLBACK),
  "a failed token sync does not continue into GraphQL"
);
const failureLog = permanent.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
const event = failureLog.find((line) => line.event === "booking_jobber_sync_failed");
check(!!event, "a permanent failure logs booking_jobber_sync_failed");
check(event?.level === "error", "the failure log level is error");
check(event?.bookingRef === "BK-100", "the failure log keeps the booking ref");
check(event?.attempts === 3, "the failure log keeps the attempt count");
check(event?.upstreamStatus === 500, "the failure log keeps the upstream status");
check(event?.error === "upstream_500", "the failure log keeps the error code");
check(event?.building === "Gran Paraiso", "the failure log keeps the building");
check(event?.unit === "3204", "the failure log keeps the unit");
check(event?.service === "Balcony glass cleaning", "the failure log keeps the service");
check(event?.slot === "Sat Dec 5, 6:00 PM", "the failure log keeps the slot");
check(event?.price === "280", "the failure log keeps the price");
check(!sensitive(permanent.lines.join("\n")), "the failure log has no contact details or secrets");
const fallbackCall = permanentCalls.find((call) => call.url === FALLBACK);
const fallbackBody = fallbackCall ? (JSON.parse(fallbackCall.body) as Record<string, unknown>) : null;
check(fallbackBody?.event === "booking_jobber_sync_failed", "the fallback payload names the failure");
check(fallbackBody?.bookingRef === "BK-100", "the fallback payload carries the booking ref");
check(fallbackBody?.error === "upstream_500", "the fallback payload carries the error");
check(!sensitive(fallbackCall?.body || ""), "the fallback payload has no contact details or secrets");

const alertCalls: string[] = [];
const alertOnly = await run(
  bookingRequest(lead),
  { ...enabledEnv, BOOKING_ALERT_WEBHOOK_URL: ALERT },
  async (input) => {
    const url = String(input);
    alertCalls.push(url);
    if (url === ALERT) return jsonResponse({ ok: true });
    return jsonResponse({ error: "down" }, 502);
  }
);
check(alertOnly.body.queuedFallback === true, "the existing alert URL is used when no fallback URL is set");
check(alertCalls.filter((url) => url === ALERT).length === 1, "the alert URL is called once for the failure");

const bothCalls: string[] = [];
const both = await run(
  bookingRequest(lead),
  { ...enabledEnv, BOOKING_FALLBACK_WEBHOOK_URL: FALLBACK, BOOKING_ALERT_WEBHOOK_URL: ALERT },
  async (input) => {
    const url = String(input);
    bothCalls.push(url);
    if (url === FALLBACK || url === ALERT) return jsonResponse({ ok: true });
    return jsonResponse({ error: "down" }, 500);
  }
);
check(bothCalls.includes(FALLBACK) && bothCalls.includes(ALERT), "failure notifies both configured URLs");
check(both.body.synced === false, "notifying both URLs still reports the sync as failed");

const thrownFallback = await run(
  bookingRequest(lead),
  { ...enabledEnv, BOOKING_FALLBACK_WEBHOOK_URL: FALLBACK },
  async (input) => {
    if (String(input) === FALLBACK) throw new Error("webhook down");
    return jsonResponse({ error: "down" }, 500);
  }
);
check(
  thrownFallback.response.status === 502 && thrownFallback.body.queuedFallback === true && thrownFallback.body.synced === false,
  "a failed fallback webhook still returns the sync failure"
);

const quiet = await run(bookingRequest(lead), enabledEnv, async () => jsonResponse({ error: "down" }, 500));
check(quiet.body.queuedFallback === false, "no fallback URL leaves queuedFallback false");
check(
  quiet.lines.some((line) => line.includes("booking_jobber_sync_failed")),
  "a failure without a webhook is still logged"
);

const deniedCalls: string[] = [];
const denied = await run(bookingRequest(lead), enabledEnv, async (input) => {
  deniedCalls.push(String(input));
  return jsonResponse({ error: "invalid_grant" }, 400);
});
check(denied.response.status === 502 && denied.body.error === "token", "a token 400 is a permanent failure");
check(denied.body.attempts === 1 && denied.body.upstreamStatus === 400, "a token 400 is not retried");
check(deniedCalls.length === 1, "a token 400 makes one upstream call");

let timedOut = 0;
const timeoutSleeps: number[] = [];
const timed = await run(
  bookingRequest(lead),
  enabledEnv,
  async (_input, init) => {
    timedOut += 1;
    const signal = init?.signal;
    if (!signal) throw new Error("missing timeout");
    await new Promise((_resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    return jsonResponse({ ok: true });
  },
  async (ms) => {
    timeoutSleeps.push(ms);
  }
);
check(timed.response.status === 502 && timed.body.synced === false, "a timeout is not reported as synced");
check(timed.body.error === "timeout" && timed.body.attempts === 3, "a timeout retries and then fails");
check(timedOut === 3, "a timeout makes 3 attempts");
check(timeoutSleeps.join(",") === "200,400", "timeouts use the same backoff");

const malformedCalls: string[] = [];
const malformed = await run(
  bookingRequest("{"),
  enabledEnv,
  async (input) => {
    malformedCalls.push(String(input));
    throw new Error("must not fetch");
  }
);
check(malformed.response.status === 400 && malformed.body.error === "body" && malformed.body.synced === false, "malformed JSON returns 400");
check(malformedCalls.length === 0, "malformed JSON does not call upstream");

const missing = await run(bookingRequest({ notes: "gate code" }), enabledEnv, async () => {
  throw new Error("must not fetch");
});
check(missing.response.status === 400 && missing.body.reason === "contact", "a payload without a contact returns 400");

const arrayBody = await run(bookingRequest([]), enabledEnv, async () => {
  throw new Error("must not fetch");
});
check(arrayBody.response.status === 400 && arrayBody.body.error === "body", "an array payload returns 400");

const explicit = await run(
  bookingRequest({ ...lead, bookingId: null, bookingRef: "ref-42" }),
  {},
  async () => {
    throw new Error("disabled path must not fetch");
  }
);
check(explicit.response.status === 202 && explicit.body.bookingRef === "ref-42", "an explicit bookingRef is echoed when sync is off");

const noId = { ...lead, bookingId: null };
const firstRef = await run(bookingRequest(noId), {}, async () => {
  throw new Error("disabled path must not fetch");
});
const secondRef = await run(bookingRequest(noId), {}, async () => {
  throw new Error("disabled path must not fetch");
});
check(
  !!firstRef.body.bookingRef && firstRef.body.bookingRef === secondRef.body.bookingRef,
  "two posts of the same visit share a booking ref"
);
check(firstRef.body.bookingRef?.startsWith("bk_") === true, "a missing booking id gets a generated ref");

const headerRequest = bookingRequest(
  { ...lead, bookingId: null },
  { "Idempotency-Key": "header-77" }
);
const headerRef = await run(headerRequest, {}, async () => {
  throw new Error("disabled path must not fetch");
});
check(headerRef.body.bookingRef === "header-77", "the route accepts an idempotency key header");

const duplicateCalls: Call[] = [];
const duplicate = await run(bookingRequest(lead), enabledEnv, async (input, init) => {
  const url = String(input);
  const body = typeof init?.body === "string" ? init.body : "";
  duplicateCalls.push({ url, body });
  if (url.includes("/oauth/token")) return jsonResponse({ access_token: "access-token-value" });
  const query = body ? (JSON.parse(body).query as string) : "";
  if (query.includes("clients(")) {
    return jsonResponse({
      data: {
        clients: {
          nodes: [{ id: "C1", isArchived: false, emails: [{ address: EMAIL }], phones: [] }],
        },
      },
    });
  }
  if (query.includes("requests(")) {
    const variables = JSON.parse(body).variables as { searchTerm?: string };
    check(variables.searchTerm === "BK-100", "duplicate search uses the booking ref");
    return jsonResponse({
      data: { requests: { nodes: [{ id: "R1", title: "Widget booking BK-100", requestStatus: "new" }] } },
    });
  }
  return jsonResponse({ data: {} });
});
check(duplicate.response.status === 200 && duplicate.body.reason === "duplicate" && duplicate.body.synced === true, "an open request is not created again");
check(
  duplicateCalls.every((call) => !call.body.includes("requestCreate(")),
  "a duplicate booking does not call requestCreate"
);

const route = readFileSync(join(process.cwd(), "app/api/booking/jobber/route.ts"), "utf8");
check(route.includes("BOOKING_FALLBACK_WEBHOOK_URL"), "the booking route reads the fallback webhook env");

const widget = readFileSync(join(process.cwd(), "components/PreppyLuxuryWidget.tsx"), "utf8");
check(widget.includes('fetch("/api/booking/jobber"'), "the widget still posts the booking after Apps Script");
check(widget.includes("void pending.catch"), "the widget ignores a Jobber sync failure");
check(!widget.includes("synced"), "the widget does not read the sync flag");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("jobber booking retry guard passed");

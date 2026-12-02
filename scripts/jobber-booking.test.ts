/**
 * Jobber booking sync stays inert until configured, rejects a foreign origin
 * and a lead with no contact, and never writes secrets or email into logs.
 */
import {
  handleJobberBooking,
  isAllowedBookingOrigin,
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
  name: "  Ada Lovelace  ",
  email: EMAIL,
  phone: "3055550199",
  notes: "gate code",
  utm: { utm_source: "quo_sms" },
};

function bookingRequest(body: unknown, origin = "https://quote.preppyservices.com") {
  return new Request("https://quote.preppyservices.com/api/booking/jobber", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type Call = { url: string; body: string };

function classify(call: Call): string {
  if (call.url.includes("/oauth/token")) return "token";
  const query = JSON.parse(call.body).query as string;
  if (query.includes("requestCreateNote")) return "requestCreateNote";
  if (query.includes("requestEdit")) return "requestEdit";
  if (query.includes("requestCreate")) return "requestCreate";
  if (query.includes("clientCreate")) return "clientCreate";
  if (query.includes("clients(")) return "search";
  if (query.includes("requests(")) return "requests";
  return "other";
}

function happyFetch(calls: Call[]) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? init.body : "";
    calls.push({ url, body });
    if (url.includes("/oauth/token")) {
      return jsonResponse({ access_token: "access-token-value" });
    }
    const query = body ? (JSON.parse(body).query as string) : "";
    if (query.includes("clients(")) {
      return jsonResponse({ data: { clients: { nodes: [] } } });
    }
    if (query.includes("clientCreate")) {
      return jsonResponse({ data: { clientCreate: { client: { id: "C1" }, userErrors: [] } } });
    }
    if (query.includes("requests(")) {
      return jsonResponse({ data: { requests: { nodes: [] } } });
    }
    if (query.includes("requestCreateNote")) {
      return jsonResponse({ data: { requestCreateNote: { requestNote: { id: "N1" }, userErrors: [] } } });
    }
    if (query.includes("requestCreate")) {
      return jsonResponse({
        data: { requestCreate: { request: { id: "R1", title: "Widget booking" }, userErrors: [] } },
      });
    }
    return jsonResponse({ data: {} });
  };
}

function logsHaveSecrets(lines: string[]) {
  const blob = lines.join("\n");
  return blob.includes(SECRET) || blob.includes(CLIENT_SECRET) || blob.includes(EMAIL) || blob.includes("3055550199");
}

async function run(request: Request, env: JobberEnv, fetchImpl: JobberDeps["fetch"]) {
  const lines: string[] = [];
  const response = await handleJobberBooking(request, {
    env,
    fetch: fetchImpl,
    log: (line) => lines.push(line),
  });
  const body = (await response.json()) as {
    ok?: boolean;
    synced: boolean;
    reason?: string;
    attempts?: number;
    bookingRef?: string;
  };
  return { response, body, lines };
}

const disabledFetch: JobberDeps["fetch"] = async () => {
  throw new Error("disabled path must not call fetch");
};
const disabled = await run(bookingRequest(lead), {}, disabledFetch);
check(disabled.response.status === 202, "disabled path returns 202");
check(disabled.body.synced === false && disabled.body.reason === "disabled", "disabled path reports disabled");
check(disabled.lines.length === 1, "disabled path logs one line");
const disabledLog = JSON.parse(disabled.lines[0] || "{}") as {
  bookingId?: string;
  building?: string;
  status?: string;
};
check(disabledLog.bookingId === "BK-100", "disabled log keeps bookingId");
check(disabledLog.building === "Gran Paraiso", "disabled log keeps building");
check(disabledLog.status === "ok", "disabled log keeps status");
check(!logsHaveSecrets(disabled.lines), "disabled log has no secret or email");

const teamPreview = "https://preppy-services-instant-pricing-scheduling-9csauqiz5-preppyservices-projects.vercel.app";
const branchAlias = "https://preppy-services-instant-pric-git-22b98f-preppyservices-projects.vercel.app";
const lookalike = "https://preppy-services-instant-pricing-scheduling-evil.vercel.app";
const otherTeam = "https://preppy-services-instant-pricing-scheduling-abc123-another-team.vercel.app";

check(isAllowedBookingOrigin(teamPreview), "team hash preview is allowed");
check(isAllowedBookingOrigin(branchAlias), "team branch alias is allowed");
check(!isAllowedBookingOrigin(lookalike), "lookalike without the team suffix is rejected");
check(!isAllowedBookingOrigin(otherTeam), "another team's domain is rejected");
check(
  isAllowedBookingOrigin("https://preppy-services-instant-pricing-scheduling-9csauqiz5.vercel.app", {
    VERCEL_URL: "preppy-services-instant-pricing-scheduling-9csauqiz5.vercel.app",
  }),
  "the deployment's own VERCEL_URL is allowed"
);
check(
  isAllowedBookingOrigin(branchAlias, {
    VERCEL_BRANCH_URL: "preppy-services-instant-pric-git-22b98f-preppyservices-projects.vercel.app",
  }),
  "the deployment's own VERCEL_BRANCH_URL is allowed"
);
check(
  !isAllowedBookingOrigin(lookalike, {
    VERCEL_URL: "preppy-services-instant-pricing-scheduling-9csauqiz5.vercel.app",
  }),
  "a lookalike is not allowed just because some other VERCEL_URL is set"
);

const preview = await run(bookingRequest(lead, teamPreview), {}, disabledFetch);
check(preview.response.status === 202 && preview.body.reason === "disabled", "project preview origin is allowed");

const foreign = await run(bookingRequest(lead, "https://evil.example"), enabledEnv, disabledFetch);
check(foreign.response.status === 403 && foreign.body.reason === "origin", "bad origin is rejected");
check(foreign.lines.length === 0, "bad origin writes no log");

const otherProject = await run(bookingRequest(lead, "https://not-this-project.vercel.app"), enabledEnv, disabledFetch);
check(otherProject.response.status === 403, "another vercel.app project is rejected");

const evilPreview = await run(bookingRequest(lead, lookalike), enabledEnv, disabledFetch);
check(evilPreview.response.status === 403, "lookalike preview origin is rejected");

const otherTeamRequest = await run(bookingRequest(lead, otherTeam), enabledEnv, disabledFetch);
check(otherTeamRequest.response.status === 403, "another team's preview origin is rejected");

const noContact = await run(
  bookingRequest({ ...lead, email: "  ", phone: "", name: "Ada" }),
  enabledEnv,
  disabledFetch
);
check(noContact.response.status === 400 && noContact.body.reason === "contact", "missing contact is rejected");

const noName = await run(
  bookingRequest({ ...lead, name: " " }),
  enabledEnv,
  disabledFetch
);
check(noName.response.status === 400, "missing name is rejected");

const calls: Call[] = [];
const happy = await run(bookingRequest(lead), enabledEnv, happyFetch(calls));
check(happy.response.status === 200 && happy.body.synced === true && happy.body.ok === true, "happy path returns 200 synced");
check(happy.body.attempts === 1, "happy path records one attempt");
check(happy.body.bookingRef === "BK-100", "happy path keeps the booking id as the ref");
const order = calls.map(classify);
let cursor = -1;
for (const step of ["token", "search", "clientCreate", "requestCreate"]) {
  const next = order.indexOf(step, cursor + 1);
  check(next > cursor, `${step} is called in order, saw ${order.join(",")}`);
  cursor = next;
}
const createCall = calls.find((call) => classify(call) === "requestCreate");
const createBody = createCall ? (JSON.parse(createCall.body) as { variables?: { input?: Record<string, unknown> } }) : null;
const createInput = createBody?.variables?.input || {};
check(createInput.clientId === "C1", "requestCreate receives the new client id");
check(
  createInput.title === "Widget booking BK-100 · Gran Paraiso · line 01 · Sat Dec 5, 6:00 PM",
  "requestCreate title matches the booking"
);
check(!Object.prototype.hasOwnProperty.call(createInput, "source"), "requestCreate does not send a source field");
check(calls.some((call) => classify(call) === "requestCreateNote"), "details are sent as a request note");
const clientCall = calls.find((call) => classify(call) === "clientCreate");
const clientInput =
  (clientCall &&
    (JSON.parse(clientCall.body) as { variables?: { input?: { phones?: Array<{ smsAllowed?: boolean }> } } })
      .variables?.input) ||
  {};
const phones = clientInput.phones || [];
check(phones.length > 0, "clientCreate sends the phone");
for (const phone of phones) {
  check(phone.smsAllowed !== true, "clientCreate never sets smsAllowed true");
  check(phone.smsAllowed === false, "clientCreate sets smsAllowed false");
}
check(!logsHaveSecrets(happy.lines), "happy path log has no secret or email");

const failed = await run(bookingRequest(lead), enabledEnv, async (input) => {
  if (String(input).includes("/oauth/token")) return jsonResponse({ error: "invalid_grant" }, 400);
  return jsonResponse({ data: {} });
});
check(failed.response.status === 502 && failed.body.synced === false && failed.body.ok === false, "Jobber error returns 502 failed");
check(failed.body.reason === "token", "Jobber token failure names token");
check(!logsHaveSecrets(failed.lines), "failed log has no secret or email");

const unconfirmedCalls: Call[] = [];
const unconfirmed = await run(
  bookingRequest({ ...lead, status: "timeout", bookingId: null }),
  enabledEnv,
  happyFetch(unconfirmedCalls)
);
check(unconfirmed.body.synced === true, "a timeout still creates the Jobber request");
const unconfirmedCreate = unconfirmedCalls.find((call) => classify(call) === "requestCreate");
const unconfirmedTitle =
  (unconfirmedCreate &&
    (JSON.parse(unconfirmedCreate.body) as { variables?: { input?: { title?: string } } }).variables?.input?.title) ||
  "";
check(unconfirmedTitle.startsWith("UNCONFIRMED Widget booking NO-ID"), "a failed Apps Script booking is marked unconfirmed");

const christmasStart = "2026-12-25T15:00:00.000Z";
const jan2Start = "2027-01-02T13:00:00.000Z";
let blackoutWrites = 0;
let blackoutFetches = 0;
const blackout = await handleJobberBooking(
  bookingRequest({ ...lead, start: christmasStart, slot: "Fri Dec 25, 10:00 AM" }),
  {
    env: { ...enabledEnv, JOBBER_BOOKING_WRITE_ENABLED: "true" },
    fetch: async () => {
      blackoutFetches += 1;
      throw new Error("blackout must not sync");
    },
    writeClient: {
      write: async () => {
        blackoutWrites += 1;
      },
    },
    log: () => {},
  }
);
const blackoutBody = (await blackout.json()) as { ok?: boolean; synced?: boolean; reason?: string };
check(blackout.status === 400, "a Christmas booking is rejected with 400");
check(blackoutBody.synced === false && blackoutBody.ok === false, "a Christmas booking is not synced");
check(blackoutBody.reason === "closed", "a Christmas booking closes");
check(blackoutWrites === 0 && blackoutFetches === 0, "a Christmas booking never reaches Jobber");

for (const field of [
  ["slotStart", "2026-12-22T15:00:00.000Z"],
  ["startIso", "2026-12-31T15:00:00.000Z"],
  ["date", "2027-01-01"],
  ["scheduledStart", "2026-12-28T16:00:00.000Z"],
] as const) {
  const payload = { ...lead, start: jan2Start, [field[0]]: field[1] };
  let fetches = 0;
  const response = await handleJobberBooking(bookingRequest(payload), {
    env: enabledEnv,
    fetch: async () => {
      fetches += 1;
      throw new Error("blackout field must not sync");
    },
    log: () => {},
  });
  const body = (await response.json()) as { reason?: string; synced?: boolean };
  check(response.status === 400 && body.reason === "closed" && body.synced === false, `${field[0]} in the blackout is rejected`);
  check(fetches === 0, `${field[0]} in the blackout does not call Jobber`);
}

const eveningBefore = await run(
  bookingRequest({ ...lead, start: "2026-12-22T00:00:00.000Z", slot: "Mon Dec 21, 7:00 PM" }),
  enabledEnv,
  happyFetch([])
);
check(
  eveningBefore.response.status === 200 && eveningBefore.body.synced === true,
  "7:00 PM ET on Dec 21 is accepted even though UTC is Dec 22"
);

const jan2Calls: Call[] = [];
const jan2 = await run(
  bookingRequest({ ...lead, start: jan2Start, slot: "Sat Jan 2, 8:00 AM", date: "not-a-date" }),
  enabledEnv,
  happyFetch(jan2Calls)
);
check(jan2.response.status === 200 && jan2.body.synced === true, "Jan 2 2027 is accepted");
check(jan2Calls.some((call) => classify(call) === "requestCreate"), "Jan 2 2027 still syncs to Jobber");

const missingStart = { ...lead } as { start?: string };
delete missingStart.start;
const missing = await run(bookingRequest(missingStart), {}, disabledFetch);
check(missing.response.status === 202 && missing.body.reason === "disabled", "a missing start stays on the existing path");

const unparseable = await run(bookingRequest({ ...lead, start: "not-a-time", date: "" }), {}, disabledFetch);
check(unparseable.response.status === 202 && unparseable.body.reason === "disabled", "an unparseable start stays on the existing path");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("jobber booking guard passed");

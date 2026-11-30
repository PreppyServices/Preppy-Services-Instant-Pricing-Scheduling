/**
 * Confirmed bookings write a Jobber job and a lead only when the flag is on.
 * The flag is off unless tests set it. The mock never opens a live connection.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { handleJobberBooking, type JobberDeps, type JobberEnv } from "../lib/jobberBooking.ts";
import {
  mapJobberBookingWrite,
  type BookingWriteSource,
  type JobberBookingWriteClient,
  type JobberBookingWritePayload,
} from "../lib/jobberBookingWrite.ts";
import { createJobberBookingWriteClient } from "../lib/jobberWriteClient.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const EMAIL = "resident@example.com";
const PHONE = "3055550199";
const NAME = "Ada Lovelace";
const SECRET = "refresh-token-value";
const CLIENT_SECRET = "client-secret-value";
const PRICE = "280";
const UNIT = "3204";
const WINDOW = "Sat Dec 5, 6:00 PM";
const SERVICES = "Balcony glass cleaning";

const writeEnv: JobberEnv = {
  JOBBER_BOOKING_WRITE_ENABLED: "true",
  JOBBER_CLIENT_ID: "client-id-value",
  JOBBER_CLIENT_SECRET: CLIENT_SECRET,
  JOBBER_REFRESH_TOKEN: SECRET,
};

const lead = {
  bookingId: "BK-100",
  status: "ok",
  start: "2026-12-05T23:00:00.000Z",
  slot: WINDOW,
  building: "Gran Paraiso",
  line: "01",
  unit: UNIT,
  priceShown: 280,
  intro: true,
  services: SERVICES,
  name: NAME,
  email: EMAIL,
  phone: PHONE,
  notes: "gate code",
  accessNotes: "dock pass",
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

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type Recorded = { url: string; body: string };

function classify(call: Recorded): string {
  if (call.url.includes("/oauth/token")) return "token";
  const query = JSON.parse(call.body).query as string;
  if (query.includes("requestCreateNote")) return "note";
  if (query.includes("requestEdit")) return "requestEdit";
  if (query.includes("jobCreate")) return "job";
  if (query.includes("requestCreate")) return "lead";
  if (query.includes("clientCreate")) return "clientCreate";
  if (query.includes("clients(")) return "search";
  if (query.includes("requests(")) return "requests";
  return "other";
}

function stubFetch(calls: Recorded[]): JobberDeps["fetch"] {
  return async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? init.body : "";
    calls.push({ url, body });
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
      return jsonResponse({ data: { requestCreate: { request: { id: "R1" }, userErrors: [] } } });
    }
    if (query.includes("jobCreate")) {
      return jsonResponse({ data: { jobCreate: { job: { id: "J1" }, userErrors: [] } } });
    }
    return jsonResponse({ data: {} });
  };
}

function logsHavePersonalData(lines: string[]) {
  const blob = lines.join("\n");
  return (
    blob.includes(SECRET) ||
    blob.includes(CLIENT_SECRET) ||
    blob.includes(EMAIL) ||
    blob.includes(PHONE) ||
    blob.includes(NAME) ||
    blob.includes("dock pass") ||
    blob.includes("gate code")
  );
}

async function run(
  body: unknown,
  env: JobberEnv,
  fetchImpl: JobberDeps["fetch"],
  writeClient?: JobberBookingWriteClient
) {
  const lines: string[] = [];
  const response = await handleJobberBooking(bookingRequest(body), {
    env,
    fetch: fetchImpl,
    log: (line) => lines.push(line),
    writeClient,
  });
  const json = (await response.json()) as { synced: boolean; reason?: string };
  return { response, json, lines };
}

const mapped = mapJobberBookingWrite({
  bookingId: "BK-100",
  status: "ok",
  building: "Gran Paraiso",
  unit: UNIT,
  line: "01",
  services: SERVICES,
  priceShown: PRICE,
  slot: WINDOW,
  start: "2026-12-05T23:00:00.000Z",
  phone: PHONE,
  email: EMAIL,
  name: NAME,
  notes: "gate code",
  accessNotes: "",
  intro: true,
} satisfies BookingWriteSource);
check(mapped.job.record === "job" && mapped.lead.record === "lead", "mapper emits one job and one lead");
check(mapped.job.priceAsBooked === PRICE && mapped.lead.priceAsBooked === PRICE, "mapper copies the booked price");
check(mapped.job.priceAsBooked !== "224" && mapped.lead.priceAsBooked !== "224", "mapper does not discount the price");
check(mapped.job.unit === UNIT && mapped.lead.unit === UNIT, "mapper copies the unit");
check(mapped.job.window === WINDOW && mapped.lead.window === WINDOW, "mapper copies the window");
check(mapped.job.accessNotes === "gate code", "blank access notes fall back to the booking notes");
check(mapped.job.intro === true, "intro stays a flag beside the booked price");

let offFetches = 0;
const offWrites: JobberBookingWritePayload[] = [];
const offClient: JobberBookingWriteClient = {
  async write(payload) {
    offWrites.push(payload);
  },
};
const off = await run(
  lead,
  { ...writeEnv, JOBBER_BOOKING_WRITE_ENABLED: undefined },
  async () => {
    offFetches += 1;
    throw new Error("live network");
  },
  offClient
);
check(off.response.status === 202 && off.json.reason === "disabled", "flag off keeps the current booking response");
check(offWrites.length === 0, "flag off does not call the write client");
check(offFetches === 0, "flag off does not call fetch");

const falseFlagWrites: JobberBookingWritePayload[] = [];
await run(
  lead,
  { ...writeEnv, JOBBER_BOOKING_WRITE_ENABLED: "false" },
  async () => {
    throw new Error("live network");
  },
  {
    async write(payload) {
      falseFlagWrites.push(payload);
    },
  }
);
check(falseFlagWrites.length === 0, "the string false does not call the write client");

const shoutedWrites: JobberBookingWritePayload[] = [];
await run(
  lead,
  { ...writeEnv, JOBBER_BOOKING_WRITE_ENABLED: "TRUE" },
  async () => {
    throw new Error("live network");
  },
  {
    async write(payload) {
      shoutedWrites.push(payload);
    },
  }
);
check(shoutedWrites.length === 0, "only the lowercase string true enables the write");

let missingFetches = 0;
const missingWrites: JobberBookingWritePayload[] = [];
const missing = await run(
  lead,
  { ...writeEnv, JOBBER_REFRESH_TOKEN: "   " },
  async () => {
    missingFetches += 1;
    throw new Error("live network");
  },
  {
    async write(payload) {
      missingWrites.push(payload);
    },
  }
);
check(missing.response.status === 202 && missing.json.reason === "disabled", "a blank credential keeps the booking response");
check(missingWrites.length === 0 && missingFetches === 0, "a blank credential does not write");

const writes: JobberBookingWritePayload[] = [];
let liveFetches = 0;
const on = await run(
  lead,
  writeEnv,
  async () => {
    liveFetches += 1;
    throw new Error("live network");
  },
  {
    async write(payload) {
      writes.push(payload);
    },
  }
);
check(on.response.status === 202 && on.json.synced === false && on.json.reason === "disabled", "flag on still returns the booking response");
check(writes.length === 1, "flag on calls the write client once");
check(liveFetches === 0, "the mock path makes no live network call");
const sent = writes[0];
check(sent?.job.priceAsBooked === PRICE && sent?.lead.priceAsBooked === PRICE, "job and lead keep the booked price");
check(sent?.job.unit === UNIT && sent?.lead.unit === UNIT, "job and lead keep the unit");
check(sent?.job.window === WINDOW && sent?.lead.window === WINDOW, "job and lead keep the window");
check(sent?.job.services === SERVICES && sent?.lead.services === SERVICES, "job and lead keep the services");
check(sent?.job.accessNotes === "dock pass" && sent?.lead.accessNotes === "dock pass", "job and lead keep the access notes");
check(sent?.job.priceAsBooked !== "224", "the sent price is not the intro rate applied again");
const sentLog = on.lines.map((line) => JSON.parse(line) as { jobberWrite?: string });
check(sentLog.some((line) => line.jobberWrite === "sent"), "a successful write is logged");
check(!logsHavePersonalData(on.lines), "the success log has no contact details");

const thrown = await run(lead, writeEnv, async () => {
  throw new Error("live network");
}, {
  async write() {
    throw new Error("jobber down");
  },
});
check(thrown.response.status === 202 && thrown.json.reason === "disabled", "a thrown write still confirms");
check(
  thrown.lines.some((line) => {
    const parsed = JSON.parse(line) as { jobberWrite?: string };
    return parsed.jobberWrite === "failed";
  }),
  "a thrown write is logged as failed"
);
check(!thrown.lines.some((line) => line.includes("jobber down")), "the log does not copy the exception text");
check(!logsHavePersonalData(thrown.lines), "the failure log has no contact details");

const unconfirmedWrites: JobberBookingWritePayload[] = [];
const unconfirmed = await run(
  { ...lead, status: "timeout", bookingId: null },
  writeEnv,
  async () => {
    throw new Error("live network");
  },
  {
    async write(payload) {
      unconfirmedWrites.push(payload);
    },
  }
);
check(unconfirmed.response.status === 202, "an unconfirmed booking still returns 202");
check(unconfirmedWrites.length === 0, "an unconfirmed booking does not write a job");

const networkCalls: Recorded[] = [];
const network = await run(lead, writeEnv, stubFetch(networkCalls));
check(network.response.status === 202 && network.json.reason === "disabled", "the default client still returns the booking response");
check(
  networkCalls.every((call) => call.url.startsWith("https://api.getjobber.com/")),
  "the default client only talks to the Jobber API host"
);
const networkKinds = networkCalls.map(classify);
check(networkKinds.filter((kind) => kind === "job").length === 1, "the default client sends one job");
check(networkKinds.filter((kind) => kind === "lead").length === 1, "the default client sends one lead");
const jobCall = networkCalls.find((call) => classify(call) === "job");
const jobBody = jobCall
  ? (JSON.parse(jobCall.body) as {
      variables?: { input?: { title?: string; instructions?: string; lineItems?: Array<Record<string, unknown>> } };
    })
  : null;
const jobInput = jobBody?.variables?.input;
const jobLine = jobInput?.lineItems?.[0] || {};
check(jobLine.unitPrice === 280, "the job line amount is the booked price");
check(jobLine.unitPrice !== 224, "the job line amount is not discounted");
check(jobLine.name === SERVICES, "the job line name is the booked service");
check(jobInput?.title?.includes(UNIT) === true && jobInput?.title?.includes(WINDOW) === true, "the job title has the unit and window");
check(jobInput?.instructions?.includes(`Price as booked: ${PRICE}`) === true, "the job instructions keep the booked price");
check(jobInput?.instructions?.includes(`Unit: ${UNIT}`) === true, "the job instructions keep the unit");
check(jobInput?.instructions?.includes(`Window: ${WINDOW}`) === true, "the job instructions keep the window");
const jobBlob = JSON.stringify(jobInput || {});
check(!/streetAddress|street1|postalCode|2915/.test(jobBlob), "the job payload has no street address");
const leadCall = networkCalls.find((call) => classify(call) === "lead");
const leadTitle =
  (leadCall &&
    (JSON.parse(leadCall.body) as { variables?: { input?: { title?: string } } }).variables?.input?.title) ||
  "";
check(leadTitle.includes(UNIT) && leadTitle.includes(WINDOW), "the lead title has the unit and window");
const noteCall = networkCalls.find((call) => classify(call) === "note");
const noteMessage =
  (noteCall &&
    (JSON.parse(noteCall.body) as { variables?: { input?: { message?: string } } }).variables?.input?.message) ||
  "";
check(noteMessage.includes(`Price as booked: ${PRICE}`), "the lead note keeps the booked price");
check(noteMessage.includes(`Unit: ${UNIT}`) && noteMessage.includes(`Window: ${WINDOW}`), "the lead note keeps the unit and window");
const clientCall = networkCalls.find((call) => classify(call) === "clientCreate");
const phones =
  (clientCall &&
    (JSON.parse(clientCall.body) as { variables?: { input?: { phones?: Array<{ smsAllowed?: boolean }> } } })
      .variables?.input?.phones) ||
  [];
check(phones.length > 0 && phones.every((phone) => phone.smsAllowed === false), "new clients keep SMS off");
check(
  network.lines.some((line) => (JSON.parse(line) as { jobberWrite?: string }).jobberWrite === "sent"),
  "the default client logs a sent write"
);
check(!logsHavePersonalData(network.lines), "the default client log has no contact details");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const rel of ["lib/jobberBookingWrite.ts", "lib/jobberWriteClient.ts", "docs/JOBBER-BOOKING-WRITE.md"]) {
  const text = readFileSync(join(root, rel), "utf8");
  check(!/JOBBER_(?:CLIENT_SECRET|REFRESH_TOKEN)\s*=\s*\S+/.test(text), `${rel} does not assign a secret`);
  check(!text.includes("2915"), `${rel} has no street number`);
  check(!text.includes("streetAddress"), `${rel} has no street address field`);
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("jobber booking write guard passed");

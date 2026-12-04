/**
 * First-touch lead attribution: the quote widget keeps a lead id, the quote
 * route stores it, Jobber gets a source note, and a paid invoice joins back.
 */
import { handleJobberBooking } from "../lib/jobberBooking.ts";
import { mapJobberBookingWrite } from "../lib/jobberBookingWrite.ts";
import { createJobberBookingWriteClient, visitRecord } from "../lib/jobberWriteClient.ts";
import {
  LEAD_STORAGE_KEY,
  LEAD_TOUCH_MS,
  captureLeadTouch,
  isTestAttribution,
  leadSourceLine,
  parseLeadId,
  parseLeadSourceLine,
  type LeadTouch,
} from "../lib/leadAttribution.ts";
import { createQuoteRequestMemory, handleQuoteRequest } from "../lib/quoteRequests.ts";
import { leadNoteMessages } from "../lib/v7/jobber-client.ts";
import { processJobberEvent, type JobberReader } from "../lib/v7/jobber-hook.ts";
import { createQuoteJobberRequest } from "../lib/v7/quote-pipeline.ts";
import { createMemoryStore } from "../lib/v7/store.ts";
import type { UtmStorage } from "../lib/batchUtm.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const LEAD = "11111111-1111-4111-8111-111111111111";
const LATER = "22222222-2222-4222-8222-222222222222";
const PHONE = "3055550199";
const EMAIL = "resident@example.com";
const SECRET = "service-role-secret-value-0123456789";
const nowMs = Date.parse("2026-12-04T16:00:00.000Z");
const nowIso = new Date(nowMs).toISOString();

class MemoryStorage implements UtmStorage {
  values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
}

const search =
  "?utm_source=google&utm_medium=cpc&utm_campaign=balcony&utm_content=gran&utm_term=glass&gclid=GCL.test_id&fbclid=IwAR.test_id";
const storage = new MemoryStorage();
const first = captureLeadTouch({
  search,
  referrer: "https://www.google.com/aclk?q=resident@example.com",
  storage,
  now: nowMs,
  mint: () => LEAD,
});
const emptyVisit = captureLeadTouch({
  search: "",
  referrer: "",
  storage,
  now: nowMs + 60_000,
  mint: () => LATER,
});
const otherCampaign = captureLeadTouch({
  search: "?utm_source=newsletter&utm_campaign=later",
  referrer: "https://news.example/path",
  storage,
  now: nowMs + 120_000,
  mint: () => LATER,
});
check(first.leadId === LEAD && emptyVisit.leadId === LEAD && otherCampaign.leadId === LEAD, "first touch keeps the same lead id");
check(emptyVisit.utm.utm_source === "google" && emptyVisit.utm.utm_campaign === "balcony", "a later visit without UTMs keeps the source");
check(otherCampaign.utm.utm_medium === "cpc" && otherCampaign.utm.utm_content === "gran", "a later campaign does not replace the first touch");
check(otherCampaign.utm.utm_term === "glass" && otherCampaign.utm.gclid === "GCL.test_id" && otherCampaign.utm.fbclid === "IwAR.test_id", "click ids stay with the first touch");
const storedTouch = storage.getItem(LEAD_STORAGE_KEY) ?? "";
check(emptyVisit.referrerHost === "www.google.com" && storedTouch.includes("www.google.com") && !storedTouch.includes("resident@") && !storedTouch.includes("aclk"), "the referrer is the host only");
check(storedTouch.includes(LEAD) && !storedTouch.includes(LATER), "storage keeps the first lead id");

const bareStorage = new MemoryStorage();
const bare = captureLeadTouch({ search: "", referrer: "", storage: bareStorage, now: nowMs, mint: () => LATER });
check(bare.leadId === LATER && Object.keys(bare.utm).length === 0 && bare.referrerHost === null, "missing UTMs still mint a lead id and invent nothing");
const filledLater = captureLeadTouch({
  search,
  referrer: "https://www.google.com/",
  storage: bareStorage,
  now: nowMs + 1000,
  mint: () => LEAD,
});
check(filledLater.leadId === LATER && Object.keys(filledLater.utm).length === 0, "a blank first visit stays first touch when UTMs arrive later");

const expiredStorage = new MemoryStorage();
captureLeadTouch({ search, referrer: "https://www.google.com/", storage: expiredStorage, now: nowMs, mint: () => LEAD });
const expired = captureLeadTouch({
  search: "?utm_source=newsletter&utm_campaign=fresh",
  referrer: "",
  storage: expiredStorage,
  now: nowMs + LEAD_TOUCH_MS + 1000,
  mint: () => LATER,
});
check(expired.leadId === LATER && expired.utm.utm_source === "newsletter", "a lead touch older than 30 days is replaced");
const atEdge = captureLeadTouch({
  search: "",
  referrer: "",
  storage: (() => {
    const edge = new MemoryStorage();
    captureLeadTouch({ search, referrer: "", storage: edge, now: nowMs, mint: () => LEAD });
    return edge;
  })(),
  now: nowMs + LEAD_TOUCH_MS,
  mint: () => LATER,
});
check(atEdge.leadId === LEAD && atEdge.utm.utm_campaign === "balcony", "a lead touch at exactly 30 days is still used");

check(parseLeadId("not-a-uuid") === null && parseLeadId("person@example.com") === null, "a bad lead id is not a UUID");
check(parseLeadId(LEAD.toUpperCase()) === LEAD, "a UUID lead id is kept");
const line = leadSourceLine({ leadId: LEAD, utmSource: "google", utmCampaign: "balcony" });
check(line === `Lead source: google/balcony, lead_id ${LEAD}`, "the Jobber note names the source and the lead id");
const parsedLine = parseLeadSourceLine(`Building: Tower\n${line}\nEmail: ${EMAIL}`);
check(parsedLine?.leadId === LEAD && parsedLine.utmSource === "google" && parsedLine.utmCampaign === "balcony", "the note can be read back from a longer Jobber note");
check(!line.includes("@") && !line.includes(PHONE), "the source line has no email or phone");

function quoteBody(extra: Record<string, unknown> = {}) {
  return {
    service_type: "Balcony glass",
    property_name_or_address: "Cap Tower",
    unit_number: "4",
    cadence: "Once",
    contact_value: PHONE,
    lang: "en",
    source_path: "/",
    ...extra,
  };
}

function quoteRequest(body: unknown) {
  return new Request("https://quote.preppyservices.com/api/quote-request", {
    method: "POST",
    headers: { Origin: "https://quote.preppyservices.com", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

type InsertRow = { lead_id?: unknown; referrer_host?: unknown; utm_json?: Record<string, unknown>; contact_value?: string };

async function saveQuote(body: unknown, property: string) {
  const inserts: InsertRow[] = [];
  const logs: string[] = [];
  const response = await handleQuoteRequest(
    quoteRequest({ ...(body as Record<string, unknown>), property_name_or_address: property }),
    {
      env: { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: SECRET },
      nowMs,
      memory: createQuoteRequestMemory(),
      log: (entry) => logs.push(entry),
      fetch: async (input, init) => {
        const url = String(input);
        if (url.includes("/rest/v1/quote_request_exceptions") && init?.method === "POST") {
          inserts.push(JSON.parse(String(init.body)) as InsertRow);
          return new Response("[]", { status: 201 });
        }
        if (init?.method === "POST") return new Response("[]", { status: 201 });
        return new Response("[]", { status: 200 });
      },
    }
  );
  const payload = (await response.json()) as { ok?: boolean };
  return { response, payload, inserts, logs };
}

const oldQuote = await saveQuote(quoteBody(), "Old Payload Tower");
check(oldQuote.response.status === 200 && oldQuote.payload.ok === true, "an old quote payload is still accepted");
check(oldQuote.inserts[0]?.lead_id == null && oldQuote.inserts[0]?.referrer_host == null, "an old payload stores no lead id");
check(!oldQuote.logs.join("\n").includes(PHONE) && !oldQuote.logs.join("\n").includes(SECRET), "quote logs omit the phone and the service role key");

const badQuote = await saveQuote(
  quoteBody({
    lead_id: "not-a-uuid",
    referrer_host: "https://ads.example/landing?email=person@example.com",
    utm_source: `${"a".repeat(200)}`,
    utm: { utm_medium: "person@example.com", utm_campaign: "balcony" },
  }),
  "Bad Lead Tower"
);
const badRow = badQuote.inserts[0];
const badText = JSON.stringify(badRow ?? {});
check(badQuote.response.status === 200 && badQuote.payload.ok === true, "a bad lead id does not reject the quote");
check(badRow?.lead_id == null && !badText.includes("not-a-uuid"), "a bad lead id is dropped");
check(badRow?.referrer_host === "ads.example" && !badText.includes("person@example.com"), "the referrer host drops the path and the email");
check(typeof badRow?.utm_json?.utm_source === "string" && (badRow?.utm_json?.utm_source as string).length === 80, "a long UTM value is kept short");
check(badRow?.utm_json?.utm_campaign === "balcony" && badRow?.utm_json?.utm_medium == null, "a clean campaign stays and an email medium is dropped");

const goodQuote = await saveQuote(
  quoteBody({
    lead_id: LEAD.toUpperCase(),
    referrer_host: "www.google.com",
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: "balcony",
    utm_content: "gran",
    utm_term: "glass",
    gclid: "GCL.test_id",
    fbclid: "IwAR.test_id",
  }),
  "Good Lead Tower"
);
const goodRow = goodQuote.inserts[0];
check(goodQuote.payload.ok === true && goodRow?.lead_id === LEAD, "a UUID lead id is stored on the quote");
check(goodRow?.referrer_host === "www.google.com" && goodRow?.utm_json?.utm_source === "google", "the quote stores the referrer host and the UTM source");
check(goodRow?.utm_json?.utm_campaign === "balcony" && goodRow?.utm_json?.gclid === "GCL.test_id", "the quote stores the campaign and the click id");
check(goodRow?.utm_json?.lead_id === LEAD, "the quote utm json keeps the lead id");

const jobberCalls: Array<{ query: string; variables: Record<string, unknown> }> = [];
const jobberClientId = await createQuoteJobberRequest(
  async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string; variables?: Record<string, unknown> };
    jobberCalls.push({ query: body.query ?? "", variables: body.variables ?? {} });
    if (body.query?.includes("clients(")) return Response.json({ data: { clients: { nodes: [] } } });
    if (body.query?.includes("clientCreate")) return Response.json({ data: { clientCreate: { client: { id: "C1" }, userErrors: [] } } });
    if (body.query?.includes("requestCreateNote")) {
      return Response.json({ data: { requestCreateNote: { requestNote: { id: "N1" }, userErrors: [] } } });
    }
    if (body.query?.includes("requestCreate")) {
      return Response.json({ data: { requestCreate: { request: { id: "R1" }, userErrors: [] } } });
    }
    return Response.json({ data: {} });
  },
  { JOBBER_ACCESS_TOKEN: "access-token-should-not-leak" },
  {
    requestId: "qr_test",
    lead: {
      property: "Cap Tower",
      unit: "4",
      contact: PHONE,
      contactKind: "phone",
      serviceType: "Balcony glass",
      cadence: "Once",
      utm: { utm_source: "google", utm_medium: "cpc", utm_campaign: "balcony" },
      lang: "en",
      leadId: LEAD,
      referrerHost: "www.google.com",
    },
  }
);
const noteCall = jobberCalls.find((call) => call.query.includes("requestCreateNote"));
const noteMessage = (noteCall?.variables.input as { message?: string } | undefined)?.message ?? "";
check(jobberClientId === "C1", "the quote request returns the Jobber client id");
check(noteMessage === line, "the Jobber request note is the lead source line");
check(!noteMessage.includes(PHONE) && !noteMessage.includes("@") && !JSON.stringify(noteCall).includes("access-token"), "the Jobber note has no phone, email, or token");

const bookingLogs: string[] = [];
const bookingNotes: string[] = [];
const booking = await handleJobberBooking(
  new Request("https://quote.preppyservices.com/api/booking/jobber", {
    method: "POST",
    headers: { Origin: "https://quote.preppyservices.com", "Content-Type": "application/json" },
    body: JSON.stringify({
      bookingId: "BK-100",
      status: "ok",
      start: "2026-12-05T23:00:00.000Z",
      slot: "Sat Dec 5, 6:00 PM",
      building: "Gran Paraiso",
      line: "01",
      unit: "3204",
      priceShown: "280",
      intro: true,
      services: "Balcony glass cleaning",
      name: "Ada Lovelace",
      email: EMAIL,
      phone: PHONE,
      notes: "gate code",
      lead_id: "not-a-uuid",
      lead_source: "google",
      lead_campaign: "balcony",
    }),
  }),
  {
    env: {
      JOBBER_SYNC_ENABLED: "true",
      JOBBER_CLIENT_ID: "client-id",
      JOBBER_CLIENT_SECRET: "client-secret-should-not-leak",
      JOBBER_REFRESH_TOKEN: "refresh-token-should-not-leak",
    },
    nowMs,
    log: (entry) => bookingLogs.push(entry),
    fetch: async (input, init) => {
      if (String(input).includes("/oauth/token")) return Response.json({ access_token: "access-token-should-not-leak" });
      const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string; variables?: { input?: { message?: string } } };
      if (body.query?.includes("requestCreateNote")) bookingNotes.push(body.variables?.input?.message ?? "");
      if (body.query?.includes("clients(")) return Response.json({ data: { clients: { nodes: [] } } });
      if (body.query?.includes("clientCreate")) return Response.json({ data: { clientCreate: { client: { id: "C9" }, userErrors: [] } } });
      if (body.query?.includes("requests(")) return Response.json({ data: { requests: { nodes: [] } } });
      if (body.query?.includes("requestCreateNote")) {
        return Response.json({ data: { requestCreateNote: { requestNote: { id: "N9" }, userErrors: [] } } });
      }
      if (body.query?.includes("requestCreate")) return Response.json({ data: { requestCreate: { request: { id: "R9" }, userErrors: [] } } });
      return Response.json({ data: {} });
    },
  }
);
const bookingBody = (await booking.json()) as { ok?: boolean; synced?: boolean };
const bookingNote = bookingNotes.join("\n");
check(booking.status === 200 && bookingBody.synced === true, "a booking with a bad lead id still syncs");
check(bookingNote.includes("Lead source: google/balcony") && !bookingNote.includes("not-a-uuid") && !bookingNote.includes("lead_id"), "a bad lead id is dropped and the source is still noted");
check(
  !bookingLogs.join("\n").includes(EMAIL) && !bookingLogs.join("\n").includes("refresh-token") && !bookingLogs.join("\n").includes(PHONE),
  "booking logs omit the email, phone, and refresh token"
);

const mapped = mapJobberBookingWrite({
  bookingId: "BK-100",
  status: "ok",
  building: "Gran Paraiso",
  unit: "3204",
  line: "01",
  services: "Balcony glass cleaning",
  priceShown: "280",
  slot: "Sat Dec 5, 6:00 PM",
  start: "2026-12-05T23:00:00.000Z",
  phone: PHONE,
  email: EMAIL,
  name: "Ada Lovelace",
  notes: "gate code",
  accessNotes: "dock pass",
  intro: true,
  leadId: LEAD,
  leadSource: "google",
  leadCampaign: "balcony",
});
check(visitRecord(mapped.lead).includes(line) && visitRecord(mapped.job).includes(line), "the booking write puts the lead source on the job and the request");
const writeCalls: string[] = [];
const writer = createJobberBookingWriteClient(
  async (input, init) => {
    if (String(input).includes("/oauth/token")) return Response.json({ access_token: "access-token-should-not-leak" });
    const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string; variables?: { input?: { message?: string; instructions?: string } } };
    writeCalls.push(`${body.query ?? ""} ${body.variables?.input?.message ?? ""} ${body.variables?.input?.instructions ?? ""}`);
    if (body.query?.includes("clients(")) return Response.json({ data: { clients: { nodes: [] } } });
    if (body.query?.includes("clientCreate")) return Response.json({ data: { clientCreate: { client: { id: "C2" }, userErrors: [] } } });
    if (body.query?.includes("requests(")) return Response.json({ data: { requests: { nodes: [] } } });
    if (body.query?.includes("requestCreateNote")) {
      return Response.json({ data: { requestCreateNote: { requestNote: { id: "N2" }, userErrors: [] } } });
    }
    if (body.query?.includes("requestCreate")) return Response.json({ data: { requestCreate: { request: { id: "R2" }, userErrors: [] } } });
    if (body.query?.includes("jobCreate")) return Response.json({ data: { jobCreate: { job: { id: "J2" }, userErrors: [] } } });
    return Response.json({ data: {} });
  },
  { JOBBER_CLIENT_ID: "client-id", JOBBER_CLIENT_SECRET: "client-secret", JOBBER_REFRESH_TOKEN: "refresh-token" }
);
await writer.write(mapped);
check(writeCalls.some((call) => call.includes(line)), "the booking client sends the lead source note");

const paidReader: JobberReader = {
  configured: true,
  async invoice() {
    return {
      id: "inv-1",
      status: "paid",
      total: 220,
      clientId: "C1",
      clientEmail: null,
      jobId: "job-1",
      jobStatus: "completed",
    };
  },
  async job() {
    return null;
  },
  async leadNotes(clientId) {
    check(clientId === "C1", "the paid invoice looks up notes for its Jobber client");
    return [line];
  },
};
const paidStore = createMemoryStore();
const invoiceBody = { data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: "inv-1", occurredAt: nowIso } } };
const firstPaid = await processJobberEvent(paidStore, paidReader, invoiceBody, nowIso, nowMs);
const secondPaid = await processJobberEvent(paidStore, paidReader, invoiceBody, nowIso, nowMs);
const listed = await paidStore.listRevenue();
const joined = listed[0]?.attribution_json as { lead_id?: string; utm_source?: string; utm_campaign?: string; test?: boolean } | null;
check(firstPaid.revenue === "inserted" && secondPaid.revenue === "duplicate", "the second paid delivery is a duplicate");
check(paidStore.revenue.size === 1 && listed.length === 1, "dedupe leaves one revenue row");
check(joined?.lead_id === LEAD && joined.utm_source === "google" && joined.utm_campaign === "balcony", "the revenue event joins the lead id and the UTM source");
check(listed[0]?.source === "jobber" && listed[0]?.source_event_id === "payment_received:inv-1", "dedupe stays on source plus source event id");
check(!JSON.stringify(joined).includes("@") && !JSON.stringify(joined).includes(PHONE), "revenue attribution has no email or phone");

const testInsert = await paidStore.insertRevenue({
  source: "jobber",
  source_event_id: "payment_received:test-inv",
  event_type: "payment_received",
  occurred_at: nowIso,
  contact_id: null,
  building_id: null,
  service_line: "balcony_glass",
  amount_usd: 1,
  jobber_client_id: "C1",
  jobber_job_id: null,
  jobber_invoice_id: "test-inv",
  attribution_json: { test: true, lead_id: LEAD, utm_source: "google" },
});
const testAgain = await paidStore.insertRevenue({
  source: "jobber",
  source_event_id: "payment_received:test-inv",
  event_type: "payment_received",
  occurred_at: nowIso,
  contact_id: null,
  building_id: null,
  service_line: "balcony_glass",
  amount_usd: 1,
  jobber_client_id: "C1",
  jobber_job_id: null,
  jobber_invoice_id: "test-inv",
  attribution_json: { test: true, lead_id: LEAD },
});
const afterTest = await paidStore.listRevenue();
check(testInsert === "inserted" && testAgain === "duplicate" && paidStore.revenue.size === 2, "a test revenue event is stored once");
check(afterTest.length === 1 && afterTest.every((row) => !isTestAttribution(row.attribution_json)), "events with attribution_json.test true stay excluded");

const extracted = leadNoteMessages({
  client: { requests: { nodes: [{ notes: { nodes: [{ message: line }, { message: "no source" }] } }] } },
});
check(extracted.length === 1 && extracted[0] === line, "Jobber client notes yield the lead source line");

const untouched: LeadTouch = captureLeadTouch({ search: "?utm_source=google", referrer: null, storage: null, now: nowMs, mint: () => LEAD });
check(untouched.leadId === LEAD && untouched.utm.utm_source === "google", "blocked storage still returns the lead touch for this page");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 lead attribution tests passed");

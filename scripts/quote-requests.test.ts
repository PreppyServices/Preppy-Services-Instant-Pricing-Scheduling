/**
 * Fallback quote requests: validate, dedupe, cap Grok wakes, flag stuck
 * pending_sync rows, and refuse unsafe photo uploads.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { fallbackCopy } from "../lib/fallbackQuoteCopy.ts";
import {
  buildDedupeKey,
  createQuoteRequestMemory,
  DAILY_WAKE_CAP,
  findStuckPendingSyncs,
  handleQuoteRequest,
  handleQuoteUploadUrl,
  parsePhotoUpload,
  type QuoteRequestDeps,
  type QuoteRequestEnv,
} from "../lib/quoteRequests.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nowMs = Date.parse("2026-07-16T16:00:00.000Z");
const PHONE = "3055550199";
const SECRET = "service-role-secret-value-0123456789";
const SUPABASE = "https://example.supabase.co";

const wakeEnv: QuoteRequestEnv = {
  QUOTE_REQUEST_WAKE_ENABLED: "true",
  GABY_ROUTINE_WEBHOOK_SECRET: "gaby-relay-secret",
};

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    service_type: "Balcony glass",
    property_name_or_address: "ZZZ Unlisted Tower",
    unit_number: "12B",
    cadence: "Once",
    contact_value: PHONE,
    lang: "en",
    source_path: "/",
    ...overrides,
  };
}

function quoteRequest(
  body: unknown,
  origin = "https://quote.preppyservices.com",
  url = "https://quote.preppyservices.com/api/quote-request"
) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (origin) headers.set("Origin", origin);
  return new Request(url, { method: "POST", headers, body: JSON.stringify(body) });
}

function recordingFetch(calls: string[]) {
  return async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response("ok", { status: 200 });
  };
}

async function submit(
  body: unknown,
  deps: Partial<QuoteRequestDeps> & { env?: QuoteRequestEnv } = {},
  origin?: string
) {
  const calls = deps.fetch ? null : [];
  const fetchImpl =
    deps.fetch ??
    (async (input: RequestInfo | URL) => {
      calls?.push(String(input));
      return new Response("ok", { status: 200 });
    });
  const response = await handleQuoteRequest(quoteRequest(body, origin), {
    env: deps.env ?? {},
    fetch: fetchImpl,
    nowMs: deps.nowMs ?? nowMs,
    memory: deps.memory ?? createQuoteRequestMemory(),
    log: deps.log,
    waitUntil: deps.waitUntil,
  });
  const payload = (await response.json()) as {
    ok?: boolean;
    id?: string;
    deduped?: boolean;
    syncStatus?: string;
    storageMode?: string;
    photoUploadAvailable?: boolean;
    reason?: string;
  };
  return { response, payload, calls };
}

const emptyProperty = await submit(validBody({ property_name_or_address: "   " }), { env: wakeEnv });
check(emptyProperty.response.status === 400 && emptyProperty.payload.reason === "property", "empty property is rejected");
check(emptyProperty.calls?.length === 0, "invalid property does not wake");

const badContact = await submit(validBody({ contact_value: "12345" }), { env: wakeEnv });
check(badContact.response.status === 400 && badContact.payload.reason === "contact", "short phone is rejected");

const badEmail = await submit(validBody({ contact_value: "ada@example" }), { env: wakeEnv });
check(badEmail.response.status === 400 && badEmail.payload.reason === "contact", "invalid email is rejected");

const badCadence = await submit(validBody({ cadence: "Daily" }), { env: wakeEnv });
check(badCadence.response.status === 400 && badCadence.payload.reason === "cadence", "invalid cadence is rejected");

const badService = await submit(validBody({ service_type: "Roof" }), { env: wakeEnv });
check(badService.response.status === 400 && badService.payload.reason === "service_type", "invalid service is rejected");

const foreignCalls: string[] = [];
const foreign = await handleQuoteRequest(quoteRequest(validBody(), "https://evil.example"), {
  env: wakeEnv,
  fetch: recordingFetch(foreignCalls),
  nowMs,
  memory: createQuoteRequestMemory(),
});
check(foreign.status === 403, "foreign origin is rejected");
check(foreignCalls.length === 0, "foreign origin does not wake");

const missingOrigin = await handleQuoteRequest(
  new Request("https://quote.preppyservices.com/api/quote-request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(validBody()),
  }),
  { env: wakeEnv, fetch: recordingFetch([]), nowMs, memory: createQuoteRequestMemory() }
);
check(missingOrigin.status === 403, "missing origin is rejected");

const previewOrigin =
  "https://preppy-services-instant-pricing-scheduling-abc123-preppyservices-projects.vercel.app";
const preview = await submit(validBody({ contact_value: "3055550101" }), { env: {} }, previewOrigin);
check(preview.response.status === 202 && preview.payload.ok === true, "project preview origin is allowed");

const local = await handleQuoteRequest(
  quoteRequest(validBody({ contact_value: "3055550102" }), "http://127.0.0.1:3456", "http://127.0.0.1:3456/api/quote-request"),
  { env: {}, fetch: recordingFetch([]), nowMs, memory: createQuoteRequestMemory() }
);
check(local.status === 202, "loopback Playwright origin is allowed");

const loopbackMismatch = await handleQuoteRequest(
  quoteRequest(validBody({ contact_value: "3055550104" }), "http://127.0.0.1:3456", "http://localhost:3456/api/quote-request"),
  { env: {}, fetch: recordingFetch([]), nowMs, memory: createQuoteRequestMemory() }
);
check(loopbackMismatch.status === 202, "localhost and 127.0.0.1 count as the same local origin");

const relativeLocal = await handleQuoteRequest(
  quoteRequest(validBody({ contact_value: "3055550105" }), "http://127.0.0.1:3456", "http://127.0.0.1:3456/api/quote-request"),
  { env: {}, fetch: recordingFetch([]), nowMs, memory: createQuoteRequestMemory() }
);
check(relativeLocal.status === 202, "a loopback request URL is allowed");

const dedupeMemory = createQuoteRequestMemory();
const dedupeCalls: string[] = [];
const dedupeLog: string[] = [];
const first = await submit(validBody({ contact_value: "(305) 555-0199" }), {
  env: wakeEnv,
  fetch: recordingFetch(dedupeCalls),
  memory: dedupeMemory,
  log: (line) => dedupeLog.push(line),
});
const second = await submit(validBody({ contact_value: "305.555.0199" }), {
  env: wakeEnv,
  fetch: recordingFetch(dedupeCalls),
  memory: dedupeMemory,
  log: (line) => dedupeLog.push(line),
});
check(first.response.status === 202 && first.payload.ok === true && first.payload.deduped === false, "first lead is saved");
check(first.payload.syncStatus === "pending_sync", "saved lead stays pending_sync");
check(first.payload.storageMode === "unconfigured" && first.payload.photoUploadAvailable === false, "unconfigured storage is explicit");
check(second.response.status === 202 && second.payload.deduped === true, "same day retry is deduped");
check(second.payload.id === first.payload.id, "deduped retry returns the original id");
check(dedupeCalls.length === 1, "deduped retry does not wake again");
check(!dedupeLog.join("\n").includes(PHONE), "dedupe logs omit the phone");

const keyA = buildDedupeKey({
  serviceType: "Balcony glass",
  property: "ZZZ Unlisted Tower",
  unit: "12B",
  contact: "(305) 555-0199",
  contactKind: "phone",
  day: "2026-07-16",
});
const keyB = buildDedupeKey({
  serviceType: "Balcony glass",
  property: "  zzz   unlisted tower ",
  unit: "12b",
  contact: "3055550199",
  contactKind: "phone",
  day: "2026-07-16",
});
const keyC = buildDedupeKey({
  serviceType: "Balcony glass",
  property: "ZZZ Unlisted Tower",
  unit: "12B",
  contact: "3055550199",
  contactKind: "phone",
  day: "2026-07-17",
});
check(keyA === keyB && keyA.length === 64, "dedupe key is deterministic");
check(keyA !== keyC, "dedupe key changes on the next ET day");

const nextDay = await submit(validBody(), {
  env: wakeEnv,
  fetch: recordingFetch(dedupeCalls),
  memory: dedupeMemory,
  nowMs: nowMs + 24 * 60 * 60 * 1000,
});
check(nextDay.payload.deduped === false && nextDay.payload.id !== first.payload.id, "the next ET day is a new lead");
check(dedupeCalls.length === 2, "the next ET day may wake once");

const secretOnlyCalls: string[] = [];
const secretOnly = await submit(validBody({ contact_value: "3055550103", property_name_or_address: "Quiet Tower" }), {
  env: { GABY_ROUTINE_WEBHOOK_SECRET: "gaby-relay-secret" },
  fetch: recordingFetch(secretOnlyCalls),
});
check(secretOnly.response.status === 202 && secretOnly.payload.ok === true, "a lead saves when wakes are disabled");
check(secretOnlyCalls.length === 0, "the Jobber relay secret alone does not wake");

const capCalls: string[] = [];
const capLog: string[] = [];
const capMemory = createQuoteRequestMemory();
let capSaved = 0;
for (let i = 0; i < DAILY_WAKE_CAP + 1; i += 1) {
  const result = await submit(
    validBody({
      property_name_or_address: `Tower ${i}`,
      contact_value: `305555${String(i).padStart(4, "0")}`,
      unit_number: String(i),
    }),
    {
      env: wakeEnv,
      fetch: recordingFetch(capCalls),
      memory: capMemory,
      log: (line) => capLog.push(line),
    }
  );
  if (result.payload.ok) capSaved += 1;
}
check(capSaved === DAILY_WAKE_CAP + 1, "the wake cap still saves every lead");
check(capCalls.length === DAILY_WAKE_CAP, "wakes stop at 20 in one ET day");
check(
  capLog.some((line) => line.includes("quote_request_wake_cap_reached")),
  "hitting the cap logs quote_request_wake_cap_reached"
);
check(!capLog.join("\n").includes("305555"), "cap logs are free of phone numbers");
check(!capLog.join("\n").includes("Tower"), "cap logs are free of property names");

const remoteLog: string[] = [];
let remoteInserted = false;
let remoteAuth = "";
const remoteGaby: string[] = [];
const remote = await handleQuoteRequest(quoteRequest(validBody({ contact_value: "3055550188", property_name_or_address: "Cap Tower" })), {
  env: {
    ...wakeEnv,
    SUPABASE_URL: SUPABASE,
    SUPABASE_SERVICE_ROLE_KEY: SECRET,
  },
  nowMs,
  memory: createQuoteRequestMemory(),
  log: (line) => remoteLog.push(line),
  fetch: async (input, init) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    if (url.includes(SUPABASE)) remoteAuth = auth;
    if (url.includes("api2.cursor.sh")) {
      remoteGaby.push(url);
      return new Response("ok", { status: 200 });
    }
    if (init?.method === "POST") {
      remoteInserted = true;
      return new Response("[]", { status: 201 });
    }
    if (url.includes("gaby_notified_at=gte.")) {
      return new Response("[]", { status: 200, headers: { "content-range": "*/20" } });
    }
    return new Response("[]", { status: 200 });
  },
});
const remoteBody = (await remote.json()) as { ok?: boolean; storageMode?: string; photoUploadAvailable?: boolean };
const remoteText = JSON.stringify(remoteBody);
check(remote.status === 200 && remoteBody.ok === true, "a capped remote day still saves the lead");
check(remoteInserted, "the lead is inserted before the wake decision");
check(remoteGaby.length === 0, "a remote count of 20 does not wake");
check(remoteLog.some((line) => line.includes("quote_request_wake_cap_reached")), "remote cap logs the wake event");
check(!remoteText.includes(SECRET) && !remoteLog.join("\n").includes(SECRET), "the service role key stays off the client and the logs");
check(remoteAuth === `Bearer ${SECRET}`, "Supabase is called with the service role");
check(remoteBody.storageMode === "supabase" && remoteBody.photoUploadAvailable === true, "configured storage can accept photos");

const stuckNow = Date.parse("2026-07-16T16:00:00.000Z");
const minute = 60 * 1000;
const stuck = findStuckPendingSyncs(
  [
    { id: "old", sync_status: "pending_sync", created_at: new Date(stuckNow - 15 * minute - 1).toISOString() },
    { id: "edge", sync_status: "pending_sync", created_at: new Date(stuckNow - 15 * minute).toISOString() },
    { id: "fresh", sync_status: "pending_sync", created_at: new Date(stuckNow - 15 * minute + 1000).toISOString() },
    { id: "done", sync_status: "synced", created_at: new Date(stuckNow - 60 * minute).toISOString() },
    { id: "failed", sync_status: "sync_failed", created_at: new Date(stuckNow - 60 * minute).toISOString() },
  ],
  stuckNow
);
check(stuck.length === 1 && stuck[0]?.id === "old", "pending_sync older than 15 minutes is flagged");

const requestId = `qr_${randomUUID()}`;
const maxBytes = 10 * 1024 * 1024;
check(parsePhotoUpload({ requestId, filename: "../secret.jpg", mime: "image/jpeg", size: 100 }).ok === false, "path traversal is rejected");
check(parsePhotoUpload({ requestId, filename: "foo/bar.jpg", mime: "image/jpeg", size: 100 }).ok === false, "a slash in the filename is rejected");
check(parsePhotoUpload({ requestId, filename: "..\\secret.jpg", mime: "image/jpeg", size: 100 }).ok === false, "a windows path is rejected");
const gif = parsePhotoUpload({ requestId, filename: "a.gif", mime: "image/gif", size: 100 });
check(gif.ok === false && gif.reason === "mime", "non-image mime is rejected");
const oversized = parsePhotoUpload({ requestId, filename: "a.jpg", mime: "image/jpeg", size: maxBytes + 1 });
check(oversized.ok === false && oversized.reason === "size", "files over 10MB are rejected");
const sized = parsePhotoUpload({ requestId, filename: "a.jpg", mime: "image/jpeg", size: maxBytes });
check(sized.ok === true, "a 10MB jpeg is accepted");
const heif = parsePhotoUpload({ requestId, filename: "scan.heif", mime: "image/heic", size: 100 });
check(heif.ok === true, "a heif filename can use the heic mime");

const traversalCalls: string[] = [];
const traversal = await handleQuoteUploadUrl(
  quoteRequest({ requestId, filename: "../../etc/passwd.jpg", mime: "image/jpeg", size: 100 }),
  { env: { SUPABASE_URL: SUPABASE, SUPABASE_SERVICE_ROLE_KEY: SECRET }, fetch: recordingFetch(traversalCalls), memory: createQuoteRequestMemory() }
);
check(traversal.status === 400, "upload handler rejects traversal");
check(traversalCalls.length === 0, "rejected uploads do not call storage");

const unconfiguredUpload = await handleQuoteUploadUrl(
  quoteRequest({ requestId, filename: "balcony.jpg", mime: "image/jpeg", size: 100 }),
  { env: {}, fetch: recordingFetch([]), memory: createQuoteRequestMemory() }
);
const unconfiguredUploadBody = (await unconfiguredUpload.json()) as { photoUploadAvailable?: boolean };
check(unconfiguredUpload.status === 503 && unconfiguredUploadBody.photoUploadAvailable === false, "uploads wait until storage is configured");

let signedUrl = "";
const signed = await handleQuoteUploadUrl(
  quoteRequest({ requestId, filename: "balcony.jpg", mime: "image/jpeg", size: 1200 }),
  {
    env: { SUPABASE_URL: SUPABASE, SUPABASE_SERVICE_ROLE_KEY: SECRET },
    memory: createQuoteRequestMemory(),
    fetch: async (input, init) => {
      const url = String(input);
      if (url.includes("/object/upload/sign/")) signedUrl = url;
      const auth = new Headers(init?.headers).get("authorization") ?? "";
      if (!auth.includes(SECRET)) return new Response("no", { status: 401 });
      if (url.includes("/storage/v1/object/upload/sign/")) {
        return new Response(
          JSON.stringify({
            url: `/object/upload/sign/quote-request-photos/${requestId}/balcony.jpg?token=upload-token`,
            token: "upload-token",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("id=eq.")) {
        return new Response(JSON.stringify([{ id: requestId, photo_paths: [] }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("", { status: 204 });
    },
  }
);
const signedBody = (await signed.json()) as { ok?: boolean; uploadUrl?: string; token?: string };
const signedText = JSON.stringify(signedBody);
check(signed.status === 200 && signedBody.ok === true, "a safe image receives a signed upload URL");
check(
  signedBody.uploadUrl?.startsWith(`${SUPABASE}/storage/v1/object/upload/sign/quote-request-photos/${requestId}/balcony.jpg`) === true,
  "the signed URL stays on the private bucket"
);
check(!signedUrl.includes(".."), "the storage path cannot traverse");
check(!signedText.includes(SECRET), "the signed URL response does not include the service role key");
check(signedBody.token === "upload-token", "the browser receives only the upload token");

const dash = /[\u2013\u2014]/;
for (const lang of ["en", "es"] as const) {
  const text = fallbackCopy(lang).confirmation;
  check(!dash.test(text), `${lang} confirmation contains a dash`);
  check(text.includes("305-414-0305"), `${lang} confirmation cites the phone`);
  check(text.includes("quote.preppyservices.com"), `${lang} confirmation cites the quote site`);
  check(text.includes("January 2"), `${lang} confirmation cites January 2`);
}
check(
  fallbackCopy("en").confirmation ===
    "We received your quote request. Our team will review your details and follow up with your custom quote shortly. For immediate help, call or text 305-414-0305 or visit quote.preppyservices.com. Holiday note: we are closed December 22 through January 1, with service resuming January 2.",
  "English confirmation matches the approved sentence"
);

const copyFile = readFileSync(join(root, "lib/fallbackQuoteCopy.ts"), "utf8");
const formFile = readFileSync(join(root, "components/FallbackQuoteForm.tsx"), "utf8");
const widgetFile = readFileSync(join(root, "components/PreppyLuxuryWidget.tsx"), "utf8");
check(!dash.test(copyFile) && !dash.test(formFile), "fallback copy has no em or en dash");
check(formFile.includes("fallbackCopy("), "the form renders the shared confirmation copy");
check(widgetFile.includes("FallbackQuoteForm"), "the widget mounts the fallback form");
check(!widgetFile.includes('{t("unmatched.kicker")}'), "the widget no longer renders the dead-end unmatched card");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("quote request guard passed");

/**
 * Jobber paid path: skip rows, Bridge OAuth, and replay without a second payment.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { renderHealthReport } from "../lib/v7/health-report.ts";
import { jobberReaderFromEnv, JOBBER_REDIRECT_URI } from "../lib/v7/jobber-client.ts";
import { handleJobberHook, jobberSignature, processJobberEvent, type JobberReader, type JobberSkipReason } from "../lib/v7/jobber-hook.ts";
import { handleJobberCallback, handleJobberConnect, handleJobberReplay, JOBBER_STATE_COOKIE, readJobberState } from "../lib/v7/jobber-oauth.ts";
import { handleOpsQueue } from "../lib/v7/ops-desk.ts";
import { signSession } from "../lib/v7/ops-auth.ts";
import { createMemoryStore, editorLockedFact, JOBBER_OAUTH_FACT } from "../lib/v7/store.ts";

const failures: string[] = [];
function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const nowMs = Date.parse("2026-12-04T15:00:00.000Z");
const nowIso = new Date(nowMs).toISOString();
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ownerEnv = {
  OPS_OWNER_PASSWORD: "owner-password-value",
  OPS_OWNER_SESSION_SECRET: "session-secret-value",
  JOBBER_CLIENT_ID: "bridge-client-id",
  JOBBER_WEBHOOK_SECRET: "bridge-app-secret",
  JOBBER_CLIENT_SECRET: "developer-app-secret",
  CRON_SECRET: "cron-secret",
};
const ACCESS = "access-token-should-not-leak";
const REFRESH = "refresh-token-should-not-leak";
const ROTATED = "rotated-refresh-should-not-leak";
const ENCODED = "Z2lkOi8vSm9iYmVyL0ludm9pY2UvMTgyMzM5NzY5";

function leak(value: unknown): boolean {
  const text = JSON.stringify(value);
  return text.includes(ACCESS) || text.includes(REFRESH) || text.includes(ROTATED) || text.includes("bridge-app-secret") || text.includes("developer-app-secret");
}

const skipReader = (invoice: unknown, job: unknown): JobberReader => ({
  configured: true,
  async invoice() {
    return invoice as never;
  },
  async job() {
    return job as never;
  },
});

async function skipReason(reason: JobberSkipReason, body: unknown, reader: JobberReader) {
  const store = createMemoryStore();
  const outcome = await processJobberEvent(store, reader, body, nowIso, nowMs);
  const row = store.events.find((event) => event.kind === "skip");
  const detail = row?.detail as { reason?: string; topic?: string | null; itemId?: string | null };
  check(outcome.skip?.reason === reason && row?.source === "jobber" && row.ok === false, `${reason} writes a skip row`);
  check(detail?.reason === reason && "topic" in (row?.detail ?? {}) && "itemId" in (row?.detail ?? {}), `${reason} detail has reason, topic, and itemId`);
  return { store, outcome, detail: row?.detail ?? {} };
}

const paidInvoice = {
  id: ENCODED,
  status: "paid",
  total: 220,
  clientId: null,
  clientEmail: "payer@example.com",
  jobId: "job-1",
  jobStatus: "completed",
};

const unconfigured = await skipReason("jobber_unconfigured", { data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: ENCODED } } }, { configured: false, async invoice() { return paidInvoice; }, async job() { return null; } });
check((unconfigured.detail as { itemId?: string }).itemId === ENCODED, "unconfigured skip keeps the item id");

await skipReason("no_item_id", { data: { webHookEvent: { topic: "INVOICE_UPDATE" } } }, skipReader(paidInvoice, null));

const fetched = await skipReason(
  "invoice_fetch_failed",
  { data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: ENCODED } } },
  skipReader({ ok: false, step: "stored_refresh_token", status: 401 }, null)
);
check((fetched.detail as { status?: number; step?: string }).status === 401 && (fetched.detail as { step?: string }).step === "stored_refresh_token", "invoice fetch failure records status and token step");
check(!leak(fetched.detail), "invoice fetch failure does not include a token");

const unpaid = await skipReason(
  "invoice_not_paid",
  { data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: ENCODED } } },
  skipReader({ ...paidInvoice, status: "AWAITING_PAYMENT" }, null)
);
check((unpaid.detail as { invoiceStatus?: string }).invoiceStatus === "AWAITING_PAYMENT", "unpaid skip includes invoiceStatus");

await skipReason(
  "job_fetch_failed",
  { data: { webHookEvent: { topic: "JOB_UPDATE", itemId: "job-encoded" } } },
  skipReader(null, { ok: false, step: "graphql", status: "graphql_errors" })
);

await skipReason(
  "job_not_completed",
  { data: { webHookEvent: { topic: "JOB_UPDATE", itemId: "job-encoded" } } },
  skipReader(null, { id: "job-encoded", status: "upcoming", clientId: null, clientEmail: null, total: null })
);

await skipReason(
  "unhandled_topic",
  { data: { webHookEvent: { topic: "CLIENT_CREATE", itemId: "client-encoded" } } },
  skipReader(paidInvoice, null)
);

const hookStore = createMemoryStore();
const hook = await handleJobberHook(
  new Request("https://quote.preppyservices.com/api/hooks/jobber", {
    method: "POST",
    headers: { "X-Jobber-Hmac-SHA256": "ignored" },
    body: JSON.stringify({ data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: ENCODED } } }),
  }),
  { env: { JOBBER_WEBHOOK_SECRET: "" }, store: hookStore, jobber: { configured: false, async invoice() { return paidInvoice; }, async job() { return null; } }, nowMs }
);
check(hook.status === 401, "a missing webhook secret still rejects the delivery");

const raw = Buffer.from(JSON.stringify({ data: { webHookEvent: { topic: "INVOICE_UPDATE", itemId: ENCODED, occurredAt: nowIso } } }));
const signed = await handleJobberHook(
  new Request("https://quote.preppyservices.com/api/hooks/jobber", {
    method: "POST",
    headers: { "X-Jobber-Hmac-SHA256": jobberSignature(raw, "jobber-secret") },
    body: raw,
  }),
  { env: { JOBBER_WEBHOOK_SECRET: "jobber-secret" }, store: hookStore, jobber: { configured: false, async invoice() { return paidInvoice; }, async job() { return null; } }, nowMs }
);
const delivery = hookStore.events.find((event) => event.kind === "webhook" && event.detail.status === 200);
check(signed.status === 200 && delivery?.ok === false, "a signed delivery is acknowledged");
check(JSON.stringify(delivery?.detail) !== JSON.stringify({ status: 200 }) && (delivery?.detail.skip as { reason?: string } | undefined)?.reason === "jobber_unconfigured", "the webhook row carries the processing outcome");

const session = signSession(ownerEnv.OPS_OWNER_SESSION_SECRET, nowMs, "csrf-token-value");
const oauthStore = createMemoryStore();
let tokenBody = "";
const connect = await handleJobberConnect(
  new Request("https://quote.preppyservices.com/api/ops/jobber/connect", {
    headers: { cookie: `preppy_ops_session=${session}`, "x-forwarded-proto": "https" },
  }),
  { env: ownerEnv, store: oauthStore, fetch: async () => new Response("no"), nowMs }
);
const location = connect.headers.get("location") ?? "";
const state = new URL(location).searchParams.get("state") ?? "";
check(connect.status === 302 && location.startsWith("https://api.getjobber.com/api/oauth/authorize?"), "connect redirects to Jobber");
check(location.includes("client_id=bridge-client-id") && location.includes(encodeURIComponent(JOBBER_REDIRECT_URI)), "connect sends the Bridge client id and callback");
check(!location.includes("secret"), "the authorize URL has no client secret");
check(connect.headers.get("set-cookie")?.includes(`${JOBBER_STATE_COOKIE}=`) && connect.headers.get("set-cookie")?.includes("SameSite=Lax"), "connect sets a Lax state cookie tied to the session");
check(readJobberState(state, ownerEnv.OPS_OWNER_SESSION_SECRET, nowMs)?.csrf === "csrf-token-value", "the state is signed for this session");

const callback = await handleJobberCallback(
  new Request(`https://quote.preppyservices.com/api/ops/jobber/callback?code=auth-code&state=${encodeURIComponent(state)}`, {
    headers: { cookie: `${JOBBER_STATE_COOKIE}=${state}`, "x-forwarded-proto": "https" },
  }),
  {
    env: ownerEnv,
    store: oauthStore,
    nowMs,
    fetch: async (input, init) => {
      tokenBody = String(init?.body ?? "");
      return Response.json({ access_token: ACCESS, refresh_token: REFRESH, expires_in: 3600 });
    },
  }
);
const stored = oauthStore.facts.get(JOBBER_OAUTH_FACT) as { refresh_token?: string; access_token?: string; expires_at?: string };
check(callback.status === 302 && callback.headers.get("location") === "/ops?jobber=connected", "callback returns to the desk");
check(stored?.refresh_token === REFRESH && stored.access_token === ACCESS && typeof stored.expires_at === "string", "callback stores the Bridge token");
check(tokenBody.includes("client_secret=bridge-app-secret") && !tokenBody.includes("developer-app-secret"), "token exchange prefers the Bridge secret");
check(!leak(callback.headers.get("location")) && !leak(oauthStore.events), "callback responses and ops rows omit token values");
await oauthStore.upsertUnlockedFact(JOBBER_OAUTH_FACT, "ops", { refresh_token: "edited", access_token: "edited", expires_at: nowIso }, "ui fact editor");
check((oauthStore.facts.get(JOBBER_OAUTH_FACT) as { refresh_token?: string }).refresh_token === REFRESH, "the fact editor cannot change the oauth fact");
check(editorLockedFact(JOBBER_OAUTH_FACT) && editorLockedFact("ops.sending_enabled") && !editorLockedFact("ops.gmail_history"), "the editor lock matches the send switch");
check(oauthStore.facts.get("ops.sending_enabled") === false, "connecting Jobber leaves sending off");

oauthStore.facts.set(JOBBER_OAUTH_FACT, { refresh_token: REFRESH, access_token: ACCESS, expires_at: "2020-01-01T00:00:00.000Z" });
const seenIds: string[] = [];
const rotateReader = jobberReaderFromEnv(ownerEnv, async (input, init) => {
  const url = String(input);
  if (url.includes("/api/oauth/token")) {
    return Response.json({ access_token: "rotated-access-should-not-leak", refresh_token: ROTATED, expires_in: 3600 });
  }
  const body = JSON.parse(String(init?.body ?? "{}")) as { variables?: { id?: string } };
  seenIds.push(body.variables?.id ?? "");
  return Response.json({
    data: {
      invoice: {
        id: body.variables?.id,
        invoiceStatus: "PAID",
        amounts: { total: 1 },
        client: { id: "client-1", emails: [{ address: "other@example.com", primary: false }, { address: "payer@example.com", primary: true }] },
        jobs: { nodes: [{ id: "job-1", jobStatus: "completed" }] },
      },
    },
  });
}, oauthStore);
const rotated = await rotateReader.invoice(ENCODED);
check(rotated && typeof rotated === "object" && "ok" in rotated && rotated.ok === true && rotated.value.status.toLowerCase() === "paid" && rotated.value.total === 1, "PAID and a numeric total are accepted");
check(rotated && "ok" in rotated && rotated.ok && rotated.value.clientEmail === "payer@example.com", "the primary client email is used");
check(seenIds[0] === ENCODED, "the invoice query takes the EncodedId as is");

let envRefreshCalls = 0;
const envReader = jobberReaderFromEnv(
  { ...ownerEnv, JOBBER_ACCESS_TOKEN: "env-access-token", JOBBER_REFRESH_TOKEN: "env-refresh-token" },
  async (input, init) => {
    if (String(input).includes("/api/oauth/token")) envRefreshCalls += 1;
    const auth = new Headers(init?.headers).get("authorization");
    check(auth === "Bearer env-access-token", "an env access token is sent on the invoice read");
    return Response.json({
      data: {
        invoice: {
          id: ENCODED,
          invoiceStatus: "PAID",
          amounts: { total: 1 },
          client: { emails: [{ address: "payer@example.com", primary: true }] },
          jobs: { nodes: [] },
        },
      },
    });
  },
  oauthStore
);
const envRead = await envReader.invoice(ENCODED);
check(envRefreshCalls === 0 && envRead && typeof envRead === "object" && "ok" in envRead && envRead.ok === true, "an env access token wins and does not refresh");
check((oauthStore.facts.get(JOBBER_OAUTH_FACT) as { refresh_token?: string }).refresh_token === ROTATED, "an expired access token rotates and stores the new refresh token");

const replayStore = createMemoryStore();
replayStore.facts.set("ops.sending_enabled", false);
replayStore.facts.set(JOBBER_OAUTH_FACT, {
  refresh_token: REFRESH,
  access_token: ACCESS,
  expires_at: new Date(nowMs + 30 * 60 * 1000).toISOString(),
});
const queries: string[] = [];
const replayFetch: typeof fetch = async (input, init) => {
  const url = String(input);
  if (url.includes("/api/oauth/token")) return new Response("no", { status: 500 });
  const body = JSON.parse(String(init?.body ?? "{}")) as { query?: string; variables?: { id?: string } };
  queries.push(`${body.query?.includes("paymentRecord") ? "payment" : "invoice"}:${body.variables?.id ?? ""}`);
  if (body.query?.includes("paymentRecord")) {
    return Response.json({ data: { paymentRecord: { id: body.variables?.id, invoice: { id: ENCODED } } } });
  }
  if (body.query?.includes("errors")) return Response.json({ errors: [{ message: ACCESS }] });
  return Response.json({
    data: {
      invoice: {
        id: body.variables?.id,
        invoiceStatus: "paid",
        amounts: { total: 1 },
        client: { id: "client-1", emails: [{ address: "payer@example.com", primary: true }] },
        jobs: { nodes: [{ id: "job-1", jobStatus: "requires_invoicing" }] },
      },
    },
  });
};
const replayEnv = { ...ownerEnv };
const first = await handleJobberReplay(
  new Request("https://quote.preppyservices.com/api/ops/jobber/replay", {
    method: "POST",
    headers: { Authorization: "Bearer cron-secret", "Content-Type": "application/json" },
    body: JSON.stringify({ topic: "INVOICE_UPDATE", itemId: ENCODED }),
  }),
  { env: replayEnv, store: replayStore, fetch: replayFetch, cronSecret: "cron-secret", nowMs }
);
const firstBody = await first.json();
const second = await handleJobberReplay(
  new Request("https://quote.preppyservices.com/api/ops/jobber/replay", {
    method: "POST",
    headers: { Authorization: "Bearer cron-secret", "Content-Type": "application/json" },
    body: JSON.stringify({ topic: "INVOICE_UPDATE", itemId: ENCODED }),
  }),
  { env: replayEnv, store: replayStore, fetch: replayFetch, cronSecret: "cron-secret", nowMs }
);
const secondBody = await second.json();
const reviews = [...replayStore.outbox.values()].filter((row) => row.kind === "google_review");
check(first.status === 200 && firstBody.revenue === "inserted" && replayStore.revenue.size === 1 && reviews.length === 1, "replay of a paid $1 invoice writes one revenue event and one review draft");
check(second.status === 200 && secondBody.revenue === "duplicate" && replayStore.revenue.size === 1 && reviews.length === 1, "a duplicate replay writes no new rows");
check(replayStore.facts.get("ops.sending_enabled") === false && reviews[0]?.status === "draft", "sending stays off and the review draft is not sent");
check(!leak(firstBody) && !leak(secondBody) && !leak(replayStore.events), "replay JSON and ops rows omit token values");
check(queries[0] === `invoice:${ENCODED}`, "replay sends the EncodedId to the invoice query");

const denied = await handleJobberReplay(
  new Request("https://quote.preppyservices.com/api/ops/jobber/replay", { method: "POST", body: "{}" }),
  { env: replayEnv, store: replayStore, fetch: replayFetch, cronSecret: "cron-secret", nowMs }
);
check(denied.status === 401, "replay requires the cron bearer");

const payment = await processJobberEvent(
  replayStore,
  jobberReaderFromEnv(replayEnv, replayFetch, replayStore),
  { data: { webHookEvent: { topic: "PAYMENT_CREATE", itemId: "payment-encoded", occurredAt: nowIso } } },
  nowIso,
  nowMs
);
check(payment.revenue === "duplicate" && replayStore.revenue.size === 1, "PAYMENT_CREATE resolves the invoice and does not insert a second revenue row");
check(queries.some((query) => query === "payment:payment-encoded"), "the payment query uses the webhook itemId unchanged");

const queueResponse = await handleOpsQueue(
  new Request("https://quote.preppyservices.com/api/ops/queue", { headers: { cookie: `preppy_ops_session=${session}` } }),
  { env: ownerEnv, store: oauthStore, gmail: { configured: false, async send() { return { id: "no" }; } }, nowMs }
);
const queue = await queueResponse.json();
check(queue.jobberConnected === true && !leak(queue), "the desk reports Jobber connected without the token");
const disconnected = renderHealthReport({ lastOk: {}, failures: 0, daysLeft: 3, approved: 0, sent: 0, unhandled: 0, jobberConnected: false });
const connected = renderHealthReport({ lastOk: {}, failures: 0, daysLeft: 3, approved: 0, sent: 0, unhandled: 0, jobberConnected: true });
check(disconnected.includes("Jobber not connected") && connected.includes("Jobber connected"), "the health email names the Jobber connection");
check(!disconnected.includes(REFRESH) && !connected.includes(ACCESS), "the health email has no token");
const desk = readFileSync(join(root, "app/ops/desk.tsx"), "utf8");
check(desk.includes("Jobber connected") && desk.includes("Jobber not connected") && desk.includes("Connect Jobber"), "the desk shows the connection and the connect link");
check(!desk.includes(JOBBER_OAUTH_FACT), "the desk never renders the oauth fact");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("v7 jobber paid path tests passed");

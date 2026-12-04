import type { JobberFailure, JobberInvoice, JobberJob, JobberQuote, JobberReader, JobberResult, JobberTokenStep } from "./jobber-hook";
import { JOBBER_OAUTH_FACT, type JobberOAuthFact, type V7Store } from "./store";
import type { JobberVisitRow } from "./types";

export const JOBBER_AUTHORIZE_URL = "https://api.getjobber.com/api/oauth/authorize";
export const JOBBER_TOKEN_URL = "https://api.getjobber.com/api/oauth/token";
export const JOBBER_GRAPHQL_URL = "https://api.getjobber.com/api/graphql";
export const JOBBER_REDIRECT_URI = "https://quote.preppyservices.com/api/ops/jobber/callback";
const API_VERSION = "2025-04-16";
const ACCESS_SKEW_MS = 60_000;
const DEFAULT_EXPIRES_IN = 3600;

export type JobberClientEnv = {
  JOBBER_ACCESS_TOKEN?: string;
  JOBBER_CLIENT_ID?: string;
  JOBBER_CLIENT_SECRET?: string;
  JOBBER_REFRESH_TOKEN?: string;
  JOBBER_WEBHOOK_SECRET?: string;
  JOBBER_API_VERSION?: string;
  [key: string]: string | undefined;
};

/**
 * JOBBER_CLIENT_ID is the Preppy Jobber Bridge app's client id.
 * JOBBER_WEBHOOK_SECRET is that Bridge app's client secret. Jobber signs
 * webhooks with it, so the Bridge code exchange and refresh use it too.
 * JOBBER_CLIENT_SECRET is the Jobber developer app and may be a different
 * app. It is only the fallback when the Bridge secret is unset.
 */
export function bridgeClientSecret(env: JobberClientEnv): string {
  const bridge = env.JOBBER_WEBHOOK_SECRET?.trim() ?? "";
  if (bridge) return bridge;
  return env.JOBBER_CLIENT_SECRET?.trim() ?? "";
}

export function readJobberOAuthFact(value: unknown): JobberOAuthFact | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as { refresh_token?: unknown; access_token?: unknown; expires_at?: unknown };
  if (typeof row.refresh_token !== "string" || !row.refresh_token.trim()) return null;
  if (typeof row.access_token !== "string" || !row.access_token.trim()) return null;
  if (typeof row.expires_at !== "string" || !row.expires_at.trim()) return null;
  return {
    refresh_token: row.refresh_token.trim(),
    access_token: row.access_token.trim(),
    expires_at: row.expires_at.trim(),
  };
}

export function jobberIsConnected(env: JobberClientEnv, stored: unknown): boolean {
  if (env.JOBBER_ACCESS_TOKEN?.trim()) return true;
  if (readJobberOAuthFact(stored)) return true;
  return !!(env.JOBBER_CLIENT_ID?.trim() && bridgeClientSecret(env) && env.JOBBER_REFRESH_TOKEN?.trim());
}

export function jobberConnectionLabel(connected: boolean): "Jobber connected" | "Jobber not connected" {
  return connected ? "Jobber connected" : "Jobber not connected";
}

type TokenSuccess = { ok: true; token: string; step: JobberTokenStep };
type GraphqlData = Record<string, unknown>;

export function jobberReaderFromEnv(env: JobberClientEnv, fetchImpl: typeof fetch, store?: V7Store | null): JobberReader {
  let readyPromise: Promise<boolean> | null = null;
  let cached: { token: string; expiresAtMs: number; step: JobberTokenStep } | null = null;

  async function ready(): Promise<boolean> {
    if (!readyPromise) readyPromise = computeReady();
    return readyPromise;
  }

  async function computeReady(): Promise<boolean> {
    if (env.JOBBER_ACCESS_TOKEN?.trim()) return true;
    if (store) {
      const stored = readJobberOAuthFact(await store.getFact(JOBBER_OAUTH_FACT));
      if (stored) return true;
    }
    return !!(env.JOBBER_CLIENT_ID?.trim() && bridgeClientSecret(env) && env.JOBBER_REFRESH_TOKEN?.trim());
  }

  async function persist(next: JobberOAuthFact): Promise<void> {
    if (!store) return;
    await store.upsertJobberOAuth(next);
    readyPromise = Promise.resolve(true);
  }

  async function refresh(refreshToken: string, step: JobberTokenStep): Promise<TokenSuccess | JobberFailure> {
    const clientId = env.JOBBER_CLIENT_ID?.trim() ?? "";
    const clientSecret = bridgeClientSecret(env);
    if (!clientId || !clientSecret || !refreshToken) {
      return { ok: false, step: "missing_credentials", status: "missing" };
    }
    let response: Response;
    try {
      response = await fetchImpl(JOBBER_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
        }),
      });
    } catch {
      return { ok: false, step, status: "missing" };
    }
    if (!response.ok) return { ok: false, step, status: response.status };
    const parsed = await readTokenJson(response);
    if (!parsed) return { ok: false, step, status: "missing" };
    const expiresAtMs = Date.now() + parsed.expiresIn * 1000;
    await persist({
      refresh_token: parsed.refreshToken,
      access_token: parsed.accessToken,
      expires_at: new Date(expiresAtMs).toISOString(),
    });
    cached = { token: parsed.accessToken, expiresAtMs, step };
    return { ok: true, token: parsed.accessToken, step };
  }

  async function accessToken(): Promise<TokenSuccess | JobberFailure> {
    const existing = env.JOBBER_ACCESS_TOKEN?.trim() ?? "";
    // An env access token wins. A stored Bridge refresh token wins over
    // JOBBER_REFRESH_TOKEN, because Jobber rotates refresh tokens and the
    // env var cannot be updated. Booking writers in lib/jobberBooking.ts and
    // lib/jobberWriteClient.ts keep their own env refresh and are not moved here.
    if (existing) return { ok: true, token: existing, step: "env_access_token" };
    if (cached && cached.expiresAtMs - ACCESS_SKEW_MS > Date.now()) {
      return { ok: true, token: cached.token, step: cached.step };
    }
    if (store) {
      const stored = readJobberOAuthFact(await store.getFact(JOBBER_OAUTH_FACT));
      if (stored) {
        const expiresAtMs = Date.parse(stored.expires_at);
        if (Number.isFinite(expiresAtMs) && expiresAtMs - ACCESS_SKEW_MS > Date.now()) {
          cached = { token: stored.access_token, expiresAtMs, step: "stored_access_token" };
          return { ok: true, token: stored.access_token, step: "stored_access_token" };
        }
        return refresh(stored.refresh_token, "stored_refresh_token");
      }
    }
    const envRefresh = env.JOBBER_REFRESH_TOKEN?.trim() ?? "";
    if (envRefresh) return refresh(envRefresh, "env_refresh_token");
    return { ok: false, step: "missing_credentials", status: "missing" };
  }

  async function graphql(query: string, variables: Record<string, unknown>): Promise<JobberResult<GraphqlData>> {
    const token = await accessToken();
    if (token.ok === false) return token;
    let response: Response;
    try {
      response = await fetchImpl(JOBBER_GRAPHQL_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token.token}`,
          "Content-Type": "application/json",
          "X-JOBBER-GRAPHQL-VERSION": env.JOBBER_API_VERSION?.trim() || API_VERSION,
        },
        body: JSON.stringify({ query, variables }),
      });
    } catch {
      return { ok: false, step: "graphql", status: "missing" };
    }
    if (!response.ok) return { ok: false, step: "graphql", status: response.status };
    let json: { data?: unknown; errors?: unknown };
    try {
      json = (await response.json()) as { data?: unknown; errors?: unknown };
    } catch {
      return { ok: false, step: "graphql", status: "graphql_errors" };
    }
    if (!json.data || typeof json.data !== "object" || (Array.isArray(json.errors) && json.errors.length > 0)) {
      return { ok: false, step: "graphql", status: "graphql_errors" };
    }
    return { ok: true, value: json.data as GraphqlData };
  }

  return {
    configured: !!(env.JOBBER_ACCESS_TOKEN?.trim() || (env.JOBBER_CLIENT_ID?.trim() && bridgeClientSecret(env) && env.JOBBER_REFRESH_TOKEN?.trim())),
    ready,
    invoice: async (id) => {
      const data = await graphql(INVOICE_QUERY, { id });
      if (data.ok === false) return data;
      const invoice = invoiceFrom(data.value);
      if (!invoice) return { ok: false, step: "graphql", status: "graphql_errors" };
      return { ok: true, value: invoice };
    },
    job: async (id) => {
      const data = await graphql(JOB_QUERY, { id });
      if (data.ok === false) return data;
      const job = jobFrom(data.value);
      if (!job) return { ok: false, step: "graphql", status: "graphql_errors" };
      return { ok: true, value: job };
    },
    leadNotes: async (id) => {
      const data = await graphql(LEAD_NOTES_QUERY, { id });
      if (data.ok === false) return data;
      return { ok: true, value: leadNoteMessages(data.value) };
    },
    paymentInvoiceId: async (id) => {
      const data = await graphql(PAYMENT_QUERY, { id });
      if (data.ok === false) return data;
      const payment = data.value.paymentRecord as { invoice?: { id?: unknown } } | null | undefined;
      const invoiceId = payment && typeof payment.invoice?.id === "string" ? payment.invoice.id : "";
      if (!invoiceId) return { ok: false, step: "graphql", status: "graphql_errors" };
      return { ok: true, value: invoiceId };
    },
    visits: async () => {
      const rows: JobberVisitRow[] = [];
      let after: string | null = null;
      for (let page = 0; page < 4; page += 1) {
        const data = await graphql(VISITS_QUERY, { after });
        if (data.ok === false) return page === 0 ? data : { ok: true, value: rows };
        const parsed = visitsFrom(data.value);
        rows.push(...parsed.rows);
        if (!parsed.next) break;
        after = parsed.next;
      }
      return { ok: true, value: rows };
    },
    quote: async (id) => {
      const data = await graphql(QUOTE_QUERY, { id });
      if (data.ok === false) return data;
      const quote = quoteFrom(data.value);
      if (!quote) return { ok: false, step: "graphql", status: "graphql_errors" };
      return { ok: true, value: quote };
    },
    ensureVisit: async (input) => {
      const jobId = input.jobId?.trim() ?? "";
      if (!jobId) return null;
      const current = await graphql(JOB_VISITS_QUERY, { id: jobId });
      if (current.ok) {
        const match = visitNodes(current.value).find((node) => sameInstant(node.startAt, input.start));
        if (match?.id) return { visitId: match.id, jobId, created: false };
      }
      const created = await graphql(VISIT_CREATE, {
        jobId,
        input: {
          startAt: input.start,
          endAt: input.end,
          title: "Visit",
          instructions: input.instructions,
        },
      });
      if (created.ok === false) return null;
      const payload = created.value.visitCreate as { visit?: { id?: string }; userErrors?: unknown[] } | undefined;
      if (!payload?.visit?.id || hasUserErrors(payload.userErrors)) return null;
      return { visitId: payload.visit.id, jobId, created: true };
    },
    noteOnJob: async (jobId, message) => {
      const noted = await graphql(JOB_NOTE, { jobId, input: { message } });
      if (noted.ok === false) return false;
      const payload = noted.value.jobCreateNote as { jobNote?: { id?: string }; userErrors?: unknown[] } | undefined;
      return !!payload?.jobNote?.id && !hasUserErrors(payload.userErrors);
    },
  };
}

/** Recent Jobber visits for outcome matching. A miss returns no rows and does not throw. */
export async function loadJobberVisits(
  env: JobberClientEnv | undefined,
  fetchImpl: typeof fetch,
  store?: V7Store | null
): Promise<JobberVisitRow[]> {
  if (!env) return [];
  let stored: unknown = null;
  if (store) {
    try {
      stored = await store.getFact(JOBBER_OAUTH_FACT);
    } catch {
      stored = null;
    }
  }
  if (!jobberIsConnected(env, stored)) return [];
  try {
    const reader = jobberReaderFromEnv(env, fetchImpl, store);
    if (!reader.visits) return [];
    const result = await reader.visits();
    if (Array.isArray(result)) return result;
    if (!result || result.ok === false) return [];
    return result.value;
  } catch {
    return [];
  }
}

export async function exchangeJobberCode(
  fetchImpl: typeof fetch,
  env: JobberClientEnv,
  code: string,
  nowMs = Date.now()
): Promise<{ ok: true; value: JobberOAuthFact } | { ok: false; status: number | "missing" }> {
  const clientId = env.JOBBER_CLIENT_ID?.trim() ?? "";
  const clientSecret = bridgeClientSecret(env);
  if (!clientId || !clientSecret || !code.trim()) return { ok: false, status: "missing" };
  let response: Response;
  try {
    response = await fetchImpl(JOBBER_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: JOBBER_REDIRECT_URI,
      }),
    });
  } catch {
    return { ok: false, status: "missing" };
  }
  if (!response.ok) return { ok: false, status: response.status };
  const parsed = await readTokenJson(response);
  if (!parsed) return { ok: false, status: "missing" };
  return {
    ok: true,
    value: {
      refresh_token: parsed.refreshToken,
      access_token: parsed.accessToken,
      expires_at: new Date(nowMs + parsed.expiresIn * 1000).toISOString(),
    },
  };
}

export function jobberAuthorizeUrl(clientId: string, state: string): string {
  const url = new URL(JOBBER_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", JOBBER_REDIRECT_URI);
  url.searchParams.set("state", state);
  return url.toString();
}

// Webhook itemId is an EncodedId. Pass it through unchanged.
// client.emails is a list of { address, primary }, not a connection.
// amounts.total is a number. invoiceStatus is an enum such as PAID.
const INVOICE_QUERY = `query Invoice($id: EncodedId!) {
  invoice(id: $id) {
    id
    invoiceStatus
    amounts { total }
    client { id emails { address primary } }
    jobs { nodes { id jobStatus } }
  }
}`;

const JOB_QUERY = `query Job($id: EncodedId!) {
  job(id: $id) {
    id
    jobStatus
    client { id emails { address primary } }
    total
  }
}`;

// PAYMENT_CREATE and PAYMENT_UPDATE itemId values are payment EncodedIds.
const LEAD_NOTES_QUERY = `query ClientLeadNotes($id: EncodedId!) {
  client(id: $id) {
    requests(first: 20) {
      nodes {
        notes(first: 10) {
          nodes { message }
        }
      }
    }
  }
}`;

const VISITS_QUERY = `query Visits($after: String) {
  visits(first: 25, after: $after) {
    nodes {
      id
      createdAt
      client { id emails { address primary } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

const QUOTE_QUERY = `query Quote($id: EncodedId!) {
  quote(id: $id) {
    id
    quoteStatus
    amounts { total }
    client { id emails { address primary } }
    jobs { nodes { id jobStatus } }
  }
}`;

const JOB_VISITS_QUERY = `query JobVisits($id: EncodedId!) {
  job(id: $id) {
    id
    visits(first: 20) {
      nodes { id startAt }
    }
  }
}`;

const VISIT_CREATE = `mutation VisitCreate($jobId: EncodedId!, $input: VisitCreateInput!) {
  visitCreate(jobId: $jobId, input: $input) {
    visit { id }
    userErrors { message path }
  }
}`;

const JOB_NOTE = `mutation JobNote($jobId: EncodedId!, $input: JobCreateNoteInput!) {
  jobCreateNote(jobId: $jobId, input: $input) {
    jobNote { id }
    userErrors { message path }
  }
}`;

const PAYMENT_QUERY = `query PaymentRecord($id: EncodedId!) {
  paymentRecord(id: $id) {
    id
    invoice { id }
  }
}`;

async function readTokenJson(response: Response): Promise<{ accessToken: string; refreshToken: string; expiresIn: number } | null> {
  let json: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
  try {
    json = (await response.json()) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
  } catch {
    return null;
  }
  if (typeof json.access_token !== "string" || !json.access_token) return null;
  if (typeof json.refresh_token !== "string" || !json.refresh_token) return null;
  const expiresIn = typeof json.expires_in === "number" && Number.isFinite(json.expires_in) ? json.expires_in : DEFAULT_EXPIRES_IN;
  return { accessToken: json.access_token, refreshToken: json.refresh_token, expiresIn };
}

export function leadNoteMessages(data: unknown): string[] {
  const messages: string[] = [];
  collectLeadMessages(data, messages, 0);
  return messages;
}

function collectLeadMessages(value: unknown, messages: string[], depth: number): void {
  if (depth > 8 || !value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectLeadMessages(item, messages, depth + 1);
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.message === "string" && record.message.includes("Lead source:")) messages.push(record.message);
  for (const item of Object.values(record)) collectLeadMessages(item, messages, depth + 1);
}

function invoiceFrom(data: GraphqlData): JobberInvoice | null {
  const invoice = data.invoice as {
    id?: string;
    invoiceStatus?: string;
    amounts?: { total?: number | string | null };
    client?: { id?: string; emails?: Array<{ address?: string | null; primary?: boolean | null }> };
    jobs?: { nodes?: Array<{ id?: string; jobStatus?: string }> };
  } | null;
  if (!invoice?.id) return null;
  const job = invoice.jobs?.nodes?.find((node) => node.id);
  return {
    id: invoice.id,
    status: invoice.invoiceStatus ?? "",
    total: numericAmount(invoice.amounts?.total),
    clientId: invoice.client?.id ?? null,
    clientEmail: emailFrom(invoice.client?.emails),
    jobId: job?.id ?? null,
    jobStatus: job?.jobStatus ?? null,
  };
}

function quoteFrom(data: GraphqlData): JobberQuote | null {
  const quote = data.quote as {
    id?: string;
    quoteStatus?: string;
    amounts?: { total?: number | string | null };
    client?: { id?: string; emails?: Array<{ address?: string | null; primary?: boolean | null }> };
    jobs?: { nodes?: Array<{ id?: string; jobStatus?: string }> };
  } | null;
  if (!quote?.id) return null;
  const job = quote.jobs?.nodes?.find((node) => node.id);
  return {
    id: quote.id,
    status: quote.quoteStatus ?? "",
    total: numericAmount(quote.amounts?.total),
    clientId: quote.client?.id ?? null,
    clientEmail: emailFrom(quote.client?.emails),
    jobId: job?.id ?? null,
  };
}

function visitNodes(data: GraphqlData): Array<{ id?: string; startAt?: string }> {
  const job = data.job as { visits?: { nodes?: Array<{ id?: string; startAt?: string }> } } | null;
  return job?.visits?.nodes ?? [];
}

function sameInstant(left: string | undefined, right: string): boolean {
  if (!left) return false;
  const a = Date.parse(left);
  const b = Date.parse(right);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) < 60_000;
}

function hasUserErrors(errors: unknown): boolean {
  return Array.isArray(errors) && errors.length > 0;
}

function jobFrom(data: GraphqlData): JobberJob | null {
  const job = data.job as {
    id?: string;
    jobStatus?: string;
    total?: number | string | null;
    client?: { id?: string; emails?: Array<{ address?: string | null; primary?: boolean | null }> };
  } | null;
  if (!job?.id) return null;
  return {
    id: job.id,
    status: job.jobStatus ?? "",
    clientId: job.client?.id ?? null,
    clientEmail: emailFrom(job.client?.emails),
    total: numericAmount(job.total),
  };
}

function numericAmount(value: number | string | null | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function visitsFrom(data: GraphqlData): { rows: JobberVisitRow[]; next: string | null } {
  const connection = data.visits as {
    nodes?: Array<{
      id?: string;
      createdAt?: string;
      client?: { id?: string; emails?: Array<{ address?: string | null; primary?: boolean | null }> };
    }>;
    pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
  } | null;
  const rows: JobberVisitRow[] = [];
  for (const node of connection?.nodes ?? []) {
    if (!node.id || !node.createdAt) continue;
    rows.push({
      id: node.id,
      created_at: node.createdAt,
      client_id: node.client?.id ?? null,
      email: emailFrom(node.client?.emails),
    });
  }
  const cursor = connection?.pageInfo?.endCursor;
  const next = connection?.pageInfo?.hasNextPage && cursor ? cursor : null;
  return { rows, next };
}

function emailFrom(emails: Array<{ address?: string | null; primary?: boolean | null }> | undefined): string | null {
  if (!emails) return null;
  const primary = emails.find((item) => item.primary === true && item.address);
  const any = emails.find((item) => item.address);
  return (primary ?? any)?.address ?? null;
}

import { createHash } from "node:crypto";

import { relayToGaby, scheduleRelay, type GabyRelayEnv } from "./gabyRelay";
import { leadSourceLine, readBookingLead } from "./leadAttribution";
import { isHolidayBlackoutDate, isHolidayBlackoutIso } from "./slotRules";
import {
  attemptConfirmedJobberWrite,
  jobberBookingWriteReady,
  type BookingWriteSource,
  type JobberBookingWriteClient,
} from "./jobberBookingWrite";
import { createJobberBookingWriteClient } from "./jobberWriteClient";

const QUOTE_ORIGIN = "https://quote.preppyservices.com";
const TEAM_SLUG = "preppyservices-projects";
const PROJECT_SLUG = "preppy-services-instant-pricing-scheduling";
// Vercel shortens the project name on git branch aliases. Observed alias:
// preppy-services-instant-pric-git-22b98f-preppyservices-projects.vercel.app
const BRANCH_ALIAS_PREFIX = "preppy-services-instant-pric-git-";
const TEAM_HASH_PREVIEW = new RegExp(
  `^https://${PROJECT_SLUG}-[a-z0-9]+-${TEAM_SLUG}\\.vercel\\.app$`
);
const TEAM_BRANCH_ALIAS = new RegExp(
  `^https://${BRANCH_ALIAS_PREFIX}[a-z0-9-]+-${TEAM_SLUG}\\.vercel\\.app$`
);
const MAX_BODY_BYTES = 8192;
const TOKEN_URL = "https://api.getjobber.com/api/oauth/token";
const GRAPHQL_URL = "https://api.getjobber.com/api/graphql";
const DEFAULT_API_VERSION = "2025-04-16";
const TITLE_MAX = 255;
const MAX_SYNC_ATTEMPTS = 3;
const ATTEMPT_TIMEOUT_MS = 4000;
const SYNC_BUDGET_MS = 12000;
const FALLBACK_TIMEOUT_MS = 3000;
const SYNC_BACKOFF_MS = [200, 400] as const;

const CLOSED_REQUEST_STATUSES = new Set(["archived", "completed", "converted"]);

export type BookingStatus = "ok" | "error" | "timeout";
export type JobberResult = "synced" | "failed" | "disabled";

export type JobberEnv = GabyRelayEnv & {
  JOBBER_SYNC_ENABLED?: string;
  JOBBER_BOOKING_WRITE_ENABLED?: string;
  JOBBER_CLIENT_ID?: string;
  JOBBER_CLIENT_SECRET?: string;
  JOBBER_REFRESH_TOKEN?: string;
  JOBBER_API_VERSION?: string;
  BOOKING_ALERT_WEBHOOK_URL?: string;
  BOOKING_FALLBACK_WEBHOOK_URL?: string;
  VERCEL_URL?: string;
  VERCEL_BRANCH_URL?: string;
};

export type JobberDeps = {
  env: JobberEnv;
  fetch: typeof fetch;
  log?: (line: string) => void;
  waitUntil?: (promise: Promise<unknown>) => void;
  writeClient?: JobberBookingWriteClient;
  confirm?: (booking: ParsedBooking) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  attemptTimeoutMs?: number;
  syncBudgetMs?: number;
};

type ParsedBooking = {
  bookingRef: string;
  bookingId: string | null;
  status: BookingStatus;
  start: string;
  slot: string;
  building: string;
  line: string;
  unit: string;
  priceShown: string;
  intro: boolean;
  monthly: boolean;
  interior: boolean;
  name: string;
  email: string;
  phone: string;
  notes: string;
  services: string;
  accessNotes: string;
  utm: Record<string, string>;
  leadId: string | null;
  leadSource: string | null;
  leadCampaign: string | null;
};

type ClientNode = {
  id?: string;
  isArchived?: boolean;
  emails?: Array<{ address?: string | null }>;
  phones?: Array<{ number?: string | null; normalizedPhoneNumber?: string | null }>;
};

type RequestNode = {
  id?: string;
  title?: string | null;
  requestStatus?: string | null;
};

type SyncBody = {
  ok: boolean;
  synced: boolean;
  reason?: string;
  error?: string;
  bookingRef?: string;
  attempts?: number;
  queuedFallback?: boolean;
  upstreamStatus?: number | null;
};

type SyncMeta = {
  attempts: number;
  upstreamStatus: number | null;
  error: string;
  deadline: number;
};

type PushResult = {
  ok: boolean;
  reason: string;
  attempts: number;
  upstreamStatus: number | null;
  error: string;
};

type ReadResult = { kind: "ok"; booking: ParsedBooking } | { kind: "rejected"; error: "body" | "contact" };

function json(status: number, body: SyncBody): Response {
  return Response.json(body, { status });
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function syncBackoffMs(retryIndex: number): number {
  const delay = SYNC_BACKOFF_MS[retryIndex];
  return typeof delay === "number" ? delay : SYNC_BACKOFF_MS[SYNC_BACKOFF_MS.length - 1];
}

function trimText(value: unknown, max = 500): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value).slice(0, max);
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function isBookingStatus(value: string): value is BookingStatus {
  return value === "ok" || value === "error" || value === "timeout";
}

function sanitizeRef(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
}

function refDigits(value: string): string {
  return value.replace(/\D/g, "");
}

export function resolveBookingRef(
  input: {
    bookingRef?: unknown;
    bookingId?: string | null;
    building: string;
    unit: string;
    line: string;
    services: string;
    slot: string;
    start: string;
    priceShown: string;
    intro: boolean;
    name: string;
    email: string;
    phone: string;
  },
  headerRef = ""
): string {
  const fromBody = sanitizeRef(trimText(input.bookingRef, 80));
  if (fromBody) return fromBody;
  const fromHeader = sanitizeRef(trimText(headerRef, 80));
  if (fromHeader) return fromHeader;
  const fromId = sanitizeRef(input.bookingId || "");
  if (fromId) return fromId;
  const canonical = [
    input.name,
    input.building,
    input.unit,
    input.line,
    input.services,
    input.slot,
    input.start,
    input.priceShown,
    input.intro ? "1" : "0",
    input.email.toLowerCase(),
    refDigits(input.phone),
  ].join("\n");
  return `bk_${createHash("sha256").update(canonical).digest("hex").slice(0, 16)}`;
}

function httpsOriginFromHost(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const withProtocol = /^https:\/\//i.test(trimmed)
    ? trimmed
    : /^http:\/\//i.test(trimmed)
      ? ""
      : `https://${trimmed}`;
  if (!withProtocol) return null;
  try {
    const url = new URL(withProtocol);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isAllowedBookingOrigin(
  origin: string | null,
  env: Pick<JobberEnv, "VERCEL_URL" | "VERCEL_BRANCH_URL"> = {}
): boolean {
  if (!origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.origin !== origin) return false;
  if (url.origin === QUOTE_ORIGIN) return true;
  if (TEAM_HASH_PREVIEW.test(url.origin) || TEAM_BRANCH_ALIAS.test(url.origin)) return true;
  const own = httpsOriginFromHost(env.VERCEL_URL);
  const branch = httpsOriginFromHost(env.VERCEL_BRANCH_URL);
  if (own && url.origin === own) return true;
  if (branch && url.origin === branch) return true;
  return false;
}

function syncConfigured(env: JobberEnv): boolean {
  return (
    env.JOBBER_SYNC_ENABLED === "true" &&
    !!env.JOBBER_CLIENT_ID &&
    !!env.JOBBER_CLIENT_SECRET &&
    !!env.JOBBER_REFRESH_TOKEN
  );
}

function parseBooking(data: unknown): ParsedBooking | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const raw = data as Record<string, unknown>;
  const name = trimText(raw.name, 120);
  const email = trimText(raw.email, 160);
  const phone = trimText(raw.phone, 40);
  if (!name || (!email && !phone)) return null;
  const statusRaw = trimText(raw.status, 20);
  const status: BookingStatus = isBookingStatus(statusRaw) ? statusRaw : "error";
  const bookingId = trimText(raw.bookingId, 80) || null;
  const utm: Record<string, string> = {};
  if (raw.utm && typeof raw.utm === "object") {
    for (const [key, value] of Object.entries(raw.utm as Record<string, unknown>)) {
      const cleanedKey = trimText(key, 40);
      const cleanedValue = trimText(value, 80);
      if (cleanedKey && cleanedValue) utm[cleanedKey] = cleanedValue;
    }
  }
  return {
    bookingRef: "",
    bookingId,
    status,
    start: trimText(raw.start, 80),
    slot: trimText(raw.slot, 120),
    building: trimText(raw.building, 120),
    line: trimText(raw.line, 40),
    unit: trimText(raw.unit, 40),
    priceShown: trimText(raw.priceShown, 40),
    intro: raw.intro === true,
    monthly: raw.monthly === true,
    interior: raw.interior === true,
    name,
    email,
    phone,
    notes: trimText(raw.notes, 1000),
    services: trimText(raw.services, 200),
    accessNotes: trimText(raw.accessNotes, 1000),
    utm,
    ...readBookingLead(raw),
  };
}

function readBooking(data: unknown, headerRef: string): ReadResult {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { kind: "rejected", error: "body" };
  const booking = parseBooking(data);
  if (!booking) return { kind: "rejected", error: "contact" };
  const raw = data as Record<string, unknown>;
  return {
    kind: "ok",
    booking: { ...booking, bookingRef: resolveBookingRef({ ...booking, bookingRef: raw.bookingRef }, headerRef) },
  };
}

function writeSource(booking: ParsedBooking): BookingWriteSource {
  return {
    bookingId: booking.bookingId,
    status: booking.status,
    building: booking.building,
    unit: booking.unit,
    line: booking.line,
    services: booking.services,
    priceShown: booking.priceShown,
    slot: booking.slot,
    start: booking.start,
    phone: booking.phone,
    email: booking.email,
    name: booking.name,
    notes: booking.notes,
    accessNotes: booking.accessNotes,
    intro: booking.intro,
    leadId: booking.leadId,
    leadSource: booking.leadSource,
    leadCampaign: booking.leadCampaign,
  };
}

async function writeConfirmedBooking(
  deps: JobberDeps,
  booking: ParsedBooking,
  log: (line: string) => void
): Promise<void> {
  const client = deps.writeClient
    ? deps.writeClient
    : jobberBookingWriteReady(deps.env)
      ? createJobberBookingWriteClient(deps.fetch, deps.env)
      : undefined;
  await attemptConfirmedJobberWrite(writeSource(booking), {
    env: deps.env,
    client,
    log,
  });
}

function logSync(
  log: (line: string) => void,
  booking: Pick<ParsedBooking, "bookingId" | "bookingRef" | "building" | "status">,
  jobber: JobberResult,
  reason: string
) {
  log(
    JSON.stringify({
      bookingId: booking.bookingId,
      bookingRef: booking.bookingRef,
      building: booking.building,
      status: booking.status,
      jobber,
      reason,
    })
  );
}

function serviceSummary(booking: Pick<ParsedBooking, "services" | "line">): string {
  return booking.services || booking.line;
}

function failureSummary(booking: ParsedBooking, result: PushResult) {
  return {
    level: "error" as const,
    event: "booking_jobber_sync_failed" as const,
    bookingRef: booking.bookingRef,
    attempts: result.attempts,
    upstreamStatus: result.upstreamStatus,
    error: result.error,
    building: booking.building,
    unit: booking.unit,
    service: serviceSummary(booking),
    slot: booking.slot,
    price: booking.priceShown,
  };
}

function fallbackUrls(env: JobberEnv): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const value of [env.BOOKING_FALLBACK_WEBHOOK_URL, env.BOOKING_ALERT_WEBHOOK_URL]) {
    const url = value?.trim() || "";
    if (!url || seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls;
}

async function notifySyncFailure(
  fetchImpl: typeof fetch,
  env: JobberEnv,
  booking: ParsedBooking,
  result: PushResult
): Promise<boolean> {
  const urls = fallbackUrls(env);
  if (urls.length === 0) return false;
  const body = JSON.stringify({
    ...failureSummary(booking, result),
    bookingId: booking.bookingId,
    status: booking.status,
  });
  await Promise.all(
    urls.map(async (url) => {
      try {
        await fetchImpl(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: AbortSignal.timeout(FALLBACK_TIMEOUT_MS),
        });
      } catch {
        // A missed alert must not hide the sync failure.
      }
    })
  );
  return true;
}

async function relayConfirmedIntake(deps: JobberDeps, booking: ParsedBooking): Promise<void> {
  if (booking.status !== "ok") return;
  const task = relayToGaby(deps.fetch, deps.env, {
    source: "form",
    type: "residential",
    name: booking.name,
    building: booking.building,
    contact: booking.phone || booking.email,
  });
  const pending = scheduleRelay(deps.waitUntil, task);
  if (pending) await pending;
}

async function postAlert(
  fetchImpl: typeof fetch,
  url: string | undefined,
  booking: Pick<ParsedBooking, "bookingId" | "building" | "line" | "slot" | "status">,
  jobber: JobberResult
) {
  if (!url) return;
  const body = {
    bookingId: booking.bookingId,
    building: booking.building,
    line: booking.line,
    slot: booking.slot,
    status: booking.status,
    jobber,
  };
  try {
    await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // A missed alert must not change the visitor response.
  }
}

function titlePrefix(status: BookingStatus): string {
  switch (status) {
    case "ok":
      return "";
    case "error":
    case "timeout":
      return "UNCONFIRMED ";
    default: {
      const neverStatus: never = status;
      return neverStatus;
    }
  }
}

export function buildJobberTitle(
  booking: Pick<ParsedBooking, "bookingRef" | "bookingId" | "building" | "line" | "slot" | "status">
): string {
  const base = `Widget booking ${booking.bookingId || "NO-ID"} · ${booking.building} · line ${booking.line} · ${booking.slot}`;
  const titled = `${titlePrefix(booking.status)}${base}`;
  if (booking.bookingRef && !titled.includes(booking.bookingRef)) {
    return `${titled} · ${booking.bookingRef}`.slice(0, TITLE_MAX);
  }
  return titled.slice(0, TITLE_MAX);
}

function noteMessage(booking: ParsedBooking): string {
  const utm = Object.entries(booking.utm)
    .map(([key, value]) => `${key} ${value}`)
    .join(" · ");
  return [
    `Ref: ${booking.bookingRef}`,
    `Unit: ${booking.unit}`,
    `Price shown: ${booking.priceShown}`,
    `Intro: ${booking.intro ? "yes" : "no"}`,
    `Phone: ${booking.phone}`,
    `Email: ${booking.email}`,
    `Notes: ${booking.notes}`,
    utm ? `UTM: ${utm}` : "",
    leadSourceLine({
      leadId: booking.leadId,
      utmSource: booking.leadSource,
      utmCampaign: booking.leadCampaign,
    }),
  ]
    .filter((line) => line.length > 0)
    .join("\n")
    .slice(0, 4000);
}

function titleWithDetails(title: string, booking: ParsedBooking): string {
  const tail = [
    booking.unit ? `unit ${booking.unit}` : "",
    booking.priceShown ? `price ${booking.priceShown}` : "",
    `intro ${booking.intro ? "yes" : "no"}`,
    booking.phone ? `phone ${booking.phone}` : "",
    booking.email ? `email ${booking.email}` : "",
    booking.notes ? `notes ${booking.notes}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (tail ? `${title} · ${tail}` : title).slice(0, TITLE_MAX);
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const data = (await res.json()) as unknown;
    if (!data || typeof data !== "object") return null;
    return data as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function refreshAccessToken(fetchImpl: typeof fetch, env: JobberEnv): Promise<string | null> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: env.JOBBER_CLIENT_ID || "",
    client_secret: env.JOBBER_CLIENT_SECRET || "",
    refresh_token: env.JOBBER_REFRESH_TOKEN || "",
  });
  const res = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const jsonBody = await readJson(res);
  const access = jsonBody && typeof jsonBody.access_token === "string" ? jsonBody.access_token : "";
  if (!res.ok || !access) return null;
  return access;
}

async function graphql(
  fetchImpl: typeof fetch,
  token: string,
  version: string,
  query: string,
  variables: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  const res = await fetchImpl(GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-JOBBER-GRAPHQL-VERSION": version,
    },
    body: JSON.stringify({ query, variables }),
  });
  const jsonBody = await readJson(res);
  if (!res.ok || !jsonBody || !jsonBody.data || typeof jsonBody.data !== "object") return null;
  if (Array.isArray(jsonBody.errors) && jsonBody.errors.length > 0) return null;
  return jsonBody.data as Record<string, unknown>;
}

function mutationErrors(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return true;
  const errors = (payload as { userErrors?: unknown }).userErrors;
  return Array.isArray(errors) && errors.length > 0;
}

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

function samePhone(left: string, right: string): boolean {
  const a = digits(left);
  const b = digits(right);
  if (a.length < 10 || b.length < 10) return false;
  return a.slice(-10) === b.slice(-10);
}

function clientMatches(node: ClientNode, booking: ParsedBooking, by: "email" | "phone"): boolean {
  if (node.isArchived) return false;
  if (by === "email") {
    const wanted = booking.email.toLowerCase();
    return (node.emails || []).some((item) => (item.address || "").trim().toLowerCase() === wanted);
  }
  return (node.phones || []).some((item) => samePhone(item.normalizedPhoneNumber || item.number || "", booking.phone));
}

const FIND_CLIENTS = `
  query FindClients($searchTerm: String!) {
    clients(searchTerm: $searchTerm, first: 10) {
      nodes { id isArchived emails { address } phones { number normalizedPhoneNumber } }
    }
  }
`;

async function findClient(
  fetchImpl: typeof fetch,
  token: string,
  version: string,
  booking: ParsedBooking,
  by: "email" | "phone"
): Promise<{ id: string } | { id: "" } | null> {
  const searchTerm = by === "email" ? booking.email : booking.phone;
  const data = await graphql(fetchImpl, token, version, FIND_CLIENTS, { searchTerm });
  if (!data) return null;
  const connection = data.clients as { nodes?: ClientNode[] } | undefined;
  const nodes = Array.isArray(connection?.nodes) ? connection.nodes : [];
  const match = nodes.find((node) => !!node.id && clientMatches(node, booking, by));
  return { id: match?.id || "" };
}

function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.split(/\s+/).filter(Boolean);
  const firstName = (parts[0] || name).slice(0, 80);
  const lastName = (parts.slice(1).join(" ") || firstName).slice(0, 80);
  return { firstName, lastName };
}

const CREATE_CLIENT = `
  mutation ClientCreate($input: ClientCreateInput!) {
    clientCreate(input: $input) {
      client { id }
      userErrors { message path }
    }
  }
`;

async function createClient(
  fetchImpl: typeof fetch,
  token: string,
  version: string,
  booking: ParsedBooking
): Promise<string | null> {
  const { firstName, lastName } = splitName(booking.name);
  const input: Record<string, unknown> = { firstName, lastName };
  if (booking.email) {
    input.emails = [{ description: "MAIN", primary: true, address: booking.email }];
  }
  if (booking.phone) {
    input.phones = [{ description: "MAIN", primary: true, number: booking.phone, smsAllowed: false }];
  }
  const data = await graphql(fetchImpl, token, version, CREATE_CLIENT, { input });
  const payload = data?.clientCreate as { client?: { id?: string }; userErrors?: unknown[] } | undefined;
  if (!data || mutationErrors(payload) || !payload?.client?.id) return null;
  return payload.client.id;
}

const FIND_REQUESTS = `
  query ExistingRequests($clientId: EncodedId!, $searchTerm: String!) {
    requests(searchTerm: $searchTerm, filter: { clientId: $clientId }, first: 20) {
      nodes { id title requestStatus }
    }
  }
`;

async function hasOpenDuplicate(
  fetchImpl: typeof fetch,
  token: string,
  version: string,
  clientId: string,
  bookingId: string
): Promise<boolean | null> {
  const data = await graphql(fetchImpl, token, version, FIND_REQUESTS, {
    clientId,
    searchTerm: bookingId,
  });
  if (!data) return null;
  const connection = data.requests as { nodes?: RequestNode[] } | undefined;
  const nodes = Array.isArray(connection?.nodes) ? connection.nodes : [];
  return nodes.some((node) => {
    const title = node.title || "";
    const status = node.requestStatus || "";
    return title.includes(bookingId) && !CLOSED_REQUEST_STATUSES.has(status);
  });
}

const CREATE_REQUEST = `
  mutation RequestCreate($input: RequestCreateInput!) {
    requestCreate(input: $input) {
      request { id title }
      userErrors { message path }
    }
  }
`;

const CREATE_NOTE = `
  mutation RequestNote($requestId: EncodedId!, $input: RequestCreateNoteInput!) {
    requestCreateNote(requestId: $requestId, input: $input) {
      requestNote { id }
      userErrors { message path }
    }
  }
`;

const EDIT_REQUEST = `
  mutation RequestEdit($requestId: EncodedId!, $input: RequestEditInput!) {
    requestEdit(requestId: $requestId, input: $input) {
      request { id title }
      userErrors { message path }
    }
  }
`;

async function createRequest(
  fetchImpl: typeof fetch,
  token: string,
  version: string,
  clientId: string,
  booking: ParsedBooking
): Promise<{ requestId: string; noted: boolean } | null> {
  // RequestCreateInput on the published Jobber schema (verified against the
  // 2025-01-20 introspection; the 2025-04-16 changelog does not add fields)
  // is clientId, propertyId, assessment, referringClientId, requestDetails,
  // and title. There is no source input and no note input. Details go on
  // requestCreateNote, which the same schema does allow.
  const title = buildJobberTitle(booking);
  const created = await graphql(fetchImpl, token, version, CREATE_REQUEST, {
    input: { clientId, title },
  });
  const payload = created?.requestCreate as { request?: { id?: string }; userErrors?: unknown[] } | undefined;
  const requestId = payload?.request?.id || "";
  if (!created || mutationErrors(payload) || !requestId) return null;
  const noted = await graphql(fetchImpl, token, version, CREATE_NOTE, {
    requestId,
    input: { message: noteMessage(booking) },
  });
  const notePayload = noted?.requestCreateNote as { userErrors?: unknown[] } | undefined;
  if (noted && !mutationErrors(notePayload)) return { requestId, noted: true };
  const edited = await graphql(fetchImpl, token, version, EDIT_REQUEST, {
    requestId,
    input: { title: titleWithDetails(title, booking) },
  });
  const editPayload = edited?.requestEdit as { userErrors?: unknown[] } | undefined;
  if (!edited || mutationErrors(editPayload)) return null;
  return { requestId, noted: false };
}

async function pushToJobber(
  fetchImpl: typeof fetch,
  env: JobberEnv,
  booking: ParsedBooking
): Promise<{ ok: boolean; reason: string }> {
  const version = env.JOBBER_API_VERSION || DEFAULT_API_VERSION;
  const token = await refreshAccessToken(fetchImpl, env);
  if (!token) return { ok: false, reason: "token" };

  let clientId = "";
  if (booking.email) {
    const found = await findClient(fetchImpl, token, version, booking, "email");
    if (!found) return { ok: false, reason: "search" };
    clientId = found.id;
  }
  if (!clientId && booking.phone) {
    const found = await findClient(fetchImpl, token, version, booking, "phone");
    if (!found) return { ok: false, reason: "search" };
    clientId = found.id;
  }
  if (!clientId) {
    const created = await createClient(fetchImpl, token, version, booking);
    if (!created) return { ok: false, reason: "client" };
    clientId = created;
  }

  if (booking.bookingRef) {
    const duplicate = await hasOpenDuplicate(fetchImpl, token, version, clientId, booking.bookingRef);
    if (duplicate === null) return { ok: false, reason: "search" };
    if (duplicate) return { ok: true, reason: "duplicate" };
  }

  const request = await createRequest(fetchImpl, token, version, clientId, booking);
  if (!request) return { ok: false, reason: "request" };
  return { ok: true, reason: "synced" };
}

function transientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function transientErrorCode(err: unknown): "timeout" | "network" {
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError" || err.message === "timeout") return "timeout";
  }
  return "network";
}

async function fetchUpstream(
  fetchImpl: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  meta: SyncMeta,
  sleepImpl: (ms: number) => Promise<void>,
  attemptTimeoutMs: number
): Promise<Response> {
  let lastError = "failed";
  for (let attempt = 1; attempt <= MAX_SYNC_ATTEMPTS; attempt += 1) {
    const remaining = meta.deadline - Date.now();
    if (remaining < 250) {
      meta.error = "timeout";
      meta.upstreamStatus = null;
      break;
    }
    meta.attempts = Math.max(meta.attempts, attempt);
    if (attempt > 1) await sleepImpl(syncBackoffMs(attempt - 2));
    const timeoutMs = Math.min(attemptTimeoutMs, Math.max(250, meta.deadline - Date.now()));
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const error = new Error("timeout");
      error.name = "TimeoutError";
      controller.abort(error);
    }, timeoutMs);
    try {
      const res = await fetchImpl(input, {
        ...init,
        signal: controller.signal,
      });
      if (transientStatus(res.status)) {
        meta.upstreamStatus = res.status;
        lastError = `upstream_${res.status}`;
        meta.error = lastError;
        await res.arrayBuffer().catch(() => undefined);
        continue;
      }
      meta.upstreamStatus = res.status >= 400 ? res.status : meta.upstreamStatus;
      if (res.ok) meta.error = "";
      return res;
    } catch (err) {
      lastError = transientErrorCode(err);
      meta.upstreamStatus = null;
      meta.error = lastError;
    } finally {
      clearTimeout(timer);
    }
  }
  meta.error = meta.error || lastError;
  throw new Error(meta.error);
}

function retryingFetch(
  fetchImpl: typeof fetch,
  meta: SyncMeta,
  sleepImpl: (ms: number) => Promise<void>,
  attemptTimeoutMs: number
): typeof fetch {
  return (input, init) => fetchUpstream(fetchImpl, input, init, meta, sleepImpl, attemptTimeoutMs);
}

function pushFailure(reason: string, meta: SyncMeta, upstreamStatus: number | null): PushResult {
  const status = upstreamStatus != null && upstreamStatus >= 400 ? upstreamStatus : null;
  return {
    ok: false,
    reason,
    attempts: Math.max(meta.attempts, 1),
    upstreamStatus: status,
    error: reason,
  };
}

async function pushToJobberWithRetry(
  fetchImpl: typeof fetch,
  env: JobberEnv,
  booking: ParsedBooking,
  meta: SyncMeta,
  sleepImpl: (ms: number) => Promise<void>,
  attemptTimeoutMs: number
): Promise<PushResult> {
  const upstream = retryingFetch(fetchImpl, meta, sleepImpl, attemptTimeoutMs);
  try {
    const result = await pushToJobber(upstream, env, booking);
    if (result.ok) {
      return {
        ok: true,
        reason: result.reason,
        attempts: Math.max(meta.attempts, 1),
        upstreamStatus: null,
        error: "",
      };
    }
    const status = meta.upstreamStatus != null && meta.upstreamStatus >= 400 ? meta.upstreamStatus : null;
    return pushFailure(result.reason, meta, status);
  } catch {
    return pushFailure(meta.error || "failed", meta, meta.upstreamStatus);
  }
}

const SCHEDULE_FIELDS = ["start", "slotStart", "startIso", "date", "scheduledStart", "slotDate", "slot"] as const;

function scheduleValueInHolidayBlackout(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return isHolidayBlackoutDate(trimmed);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return false;
  return isHolidayBlackoutIso(trimmed);
}

function payloadInHolidayBlackout(data: unknown): boolean {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const raw = data as Record<string, unknown>;
  for (const field of SCHEDULE_FIELDS) {
    if (scheduleValueInHolidayBlackout(raw[field])) return true;
  }
  return false;
}

export async function handleJobberBooking(request: Request, deps: JobberDeps): Promise<Response> {
  const log = deps.log ?? (() => {});
  const sleepImpl = deps.sleep ?? defaultSleep;
  const attemptTimeoutMs = deps.attemptTimeoutMs ?? ATTEMPT_TIMEOUT_MS;
  const syncBudgetMs = deps.syncBudgetMs ?? SYNC_BUDGET_MS;
  let booking: ParsedBooking | null = null;
  try {
    if (!isAllowedBookingOrigin(request.headers.get("origin"), deps.env)) {
      return json(403, { ok: false, synced: false, reason: "origin", error: "origin" });
    }
    const declared = Number(request.headers.get("content-length") || "0");
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      return json(413, { ok: false, synced: false, reason: "body", error: "body" });
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      return json(413, { ok: false, synced: false, reason: "body", error: "body" });
    }
    let data: unknown;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      return json(400, { ok: false, synced: false, reason: "body", error: "body" });
    }
    const read = readBooking(data, request.headers.get("idempotency-key") || "");
    switch (read.kind) {
      case "ok":
        booking = read.booking;
        break;
      case "rejected":
        return json(400, { ok: false, synced: false, reason: read.error, error: read.error });
      default: {
        const neverRead: never = read;
        return json(400, { ok: false, synced: false, reason: "body", error: neverRead });
      }
    }

    if (payloadInHolidayBlackout(data)) {
      return json(400, { ok: false, synced: false, reason: "closed", error: "closed" });
    }

    await writeConfirmedBooking(deps, booking, log);
    if (booking.status === "ok" && deps.confirm) {
      try {
        await deps.confirm(booking);
      } catch {
        log(JSON.stringify({ bookingRef: booking.bookingRef, confirm: "failed" }));
      }
    }

    if (!syncConfigured(deps.env)) {
      logSync(log, booking, "disabled", "disabled");
      await postAlert(deps.fetch, deps.env.BOOKING_ALERT_WEBHOOK_URL, booking, "disabled");
      await relayConfirmedIntake(deps, booking);
      return json(202, {
        ok: false,
        synced: false,
        reason: "disabled",
        bookingRef: booking.bookingRef,
        attempts: 0,
        queuedFallback: false,
      });
    }

    const meta: SyncMeta = {
      attempts: 0,
      upstreamStatus: null,
      error: "",
      deadline: Date.now() + syncBudgetMs,
    };
    const result = await pushToJobberWithRetry(deps.fetch, deps.env, booking, meta, sleepImpl, attemptTimeoutMs);
    if (result.ok) {
      logSync(log, booking, "synced", result.reason);
      await postAlert(deps.fetch, deps.env.BOOKING_ALERT_WEBHOOK_URL, booking, "synced");
      await relayConfirmedIntake(deps, booking);
      return json(200, {
        ok: true,
        synced: true,
        reason: result.reason,
        bookingRef: booking.bookingRef,
        attempts: result.attempts,
      });
    }
    log(JSON.stringify(failureSummary(booking, result)));
    const queuedFallback = await notifySyncFailure(deps.fetch, deps.env, booking, result);
    await relayConfirmedIntake(deps, booking);
    return json(502, {
      ok: false,
      synced: false,
      reason: result.reason,
      error: result.error,
      bookingRef: booking.bookingRef,
      attempts: result.attempts,
      queuedFallback,
      upstreamStatus: result.upstreamStatus,
    });
  } catch {
    if (booking) {
      const result = pushFailure("failed", { attempts: 0, upstreamStatus: null, error: "failed", deadline: 0 }, null);
      log(JSON.stringify(failureSummary(booking, result)));
      let queuedFallback = false;
      try {
        queuedFallback = await notifySyncFailure(deps.fetch, deps.env, booking, result);
      } catch {
        queuedFallback = false;
      }
      return json(502, {
        ok: false,
        synced: false,
        reason: "failed",
        error: "failed",
        bookingRef: booking.bookingRef,
        attempts: result.attempts,
        queuedFallback,
        upstreamStatus: null,
      });
    }
    return json(502, { ok: false, synced: false, reason: "failed", error: "failed", queuedFallback: false });
  }
}

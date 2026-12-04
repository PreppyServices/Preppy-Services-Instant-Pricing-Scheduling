// Network writer for a confirmed booking. Tests inject a mock instead.
// Jobber stores the lead as a request. There is no separate lead insert.
// A job needs a client. This file does not read the calendar feed.

import type { JobberBookingWriteClient, JobberVisitWrite, JobberWriteEnv } from "./jobberBookingWrite";
import { leadSourceLine } from "./leadAttribution";

const TOKEN_URL = "https://api.getjobber.com/api/oauth/token";
const GRAPHQL_URL = "https://api.getjobber.com/api/graphql";
const DEFAULT_API_VERSION = "2025-04-16";
const TITLE_MAX = 255;
const CLOSED_REQUEST_STATUSES = new Set(["archived", "completed", "converted"]);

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

export function bookedPriceNumber(price: string): number | null {
  const cleaned = price.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return value;
}

function recordLabel(record: JobberVisitWrite["record"]): string {
  switch (record) {
    case "job":
      return "Widget job";
    case "lead":
      return "Widget lead";
    default: {
      const neverRecord: never = record;
      return neverRecord;
    }
  }
}

export function visitTitle(visit: JobberVisitWrite): string {
  const id = visit.bookingId || "NO-ID";
  return `${recordLabel(visit.record)} ${id} · ${visit.building} · unit ${visit.unit} · ${visit.window}`.slice(
    0,
    TITLE_MAX
  );
}

export function visitRecord(visit: JobberVisitWrite): string {
  return [
    `Building: ${visit.building}`,
    `Unit: ${visit.unit}`,
    `Line: ${visit.line}`,
    `Services: ${visit.services}`,
    `Price as booked: ${visit.priceAsBooked}`,
    `Window: ${visit.window}`,
    `Start: ${visit.windowStart}`,
    `Phone: ${visit.phone}`,
    `Email: ${visit.email}`,
    `Name: ${visit.name}`,
    `Access notes: ${visit.accessNotes}`,
    `Intro: ${visit.intro ? "yes" : "no"}`,
    leadSourceLine({
      leadId: visit.leadId,
      utmSource: visit.leadSource,
      utmCampaign: visit.leadCampaign,
    }),
  ]
    .filter((line) => line.length > 0)
    .join("\n")
    .slice(0, 4000);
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

function clientMatches(node: ClientNode, visit: JobberVisitWrite, by: "email" | "phone"): boolean {
  if (node.isArchived) return false;
  if (by === "email") {
    const wanted = visit.email.toLowerCase();
    return (node.emails || []).some((item) => (item.address || "").trim().toLowerCase() === wanted);
  }
  return (node.phones || []).some((item) => samePhone(item.normalizedPhoneNumber || item.number || "", visit.phone));
}

function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.split(/\s+/).filter(Boolean);
  const firstName = (parts[0] || name).slice(0, 80);
  const lastName = (parts.slice(1).join(" ") || firstName).slice(0, 80);
  return { firstName, lastName };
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

function mutationErrors(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return true;
  const errors = (payload as { userErrors?: unknown }).userErrors;
  return Array.isArray(errors) && errors.length > 0;
}

async function refreshAccessToken(
  fetchImpl: typeof fetch,
  env: JobberWriteEnv
): Promise<string | null> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: env.JOBBER_CLIENT_ID?.trim() || "",
    client_secret: env.JOBBER_CLIENT_SECRET?.trim() || "",
    refresh_token: env.JOBBER_REFRESH_TOKEN?.trim() || "",
  });
  const res = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(12000),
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
    signal: AbortSignal.timeout(12000),
  });
  const jsonBody = await readJson(res);
  if (!res.ok || !jsonBody || !jsonBody.data || typeof jsonBody.data !== "object") return null;
  if (Array.isArray(jsonBody.errors) && jsonBody.errors.length > 0) return null;
  return jsonBody.data as Record<string, unknown>;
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
  visit: JobberVisitWrite,
  by: "email" | "phone"
): Promise<string | null> {
  const searchTerm = by === "email" ? visit.email : visit.phone;
  if (!searchTerm) return "";
  const data = await graphql(fetchImpl, token, version, FIND_CLIENTS, { searchTerm });
  if (!data) return null;
  const connection = data.clients as { nodes?: ClientNode[] } | undefined;
  const nodes = Array.isArray(connection?.nodes) ? connection.nodes : [];
  const match = nodes.find((node) => !!node.id && clientMatches(node, visit, by));
  return match?.id || "";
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
  visit: JobberVisitWrite
): Promise<string | null> {
  const { firstName, lastName } = splitName(visit.name);
  const input: Record<string, unknown> = { firstName, lastName };
  if (visit.email) {
    input.emails = [{ description: "MAIN", primary: true, address: visit.email }];
  }
  if (visit.phone) {
    input.phones = [{ description: "MAIN", primary: true, number: visit.phone, smsAllowed: false }];
  }
  const data = await graphql(fetchImpl, token, version, CREATE_CLIENT, { input });
  const payload = data?.clientCreate as { client?: { id?: string }; userErrors?: unknown[] } | undefined;
  if (!data || mutationErrors(payload) || !payload?.client?.id) return null;
  return payload.client.id;
}

async function clientIdFor(
  fetchImpl: typeof fetch,
  token: string,
  version: string,
  visit: JobberVisitWrite
): Promise<string | null> {
  let clientId = "";
  if (visit.email) {
    const found = await findClient(fetchImpl, token, version, visit, "email");
    if (found == null) return null;
    clientId = found;
  }
  if (!clientId && visit.phone) {
    const found = await findClient(fetchImpl, token, version, visit, "phone");
    if (found == null) return null;
    clientId = found;
  }
  if (!clientId) return createClient(fetchImpl, token, version, visit);
  return clientId;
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
  const data = await graphql(fetchImpl, token, version, FIND_REQUESTS, { clientId, searchTerm: bookingId });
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

async function createLead(
  fetchImpl: typeof fetch,
  token: string,
  version: string,
  clientId: string,
  visit: JobberVisitWrite
): Promise<boolean> {
  if (visit.bookingId) {
    const duplicate = await hasOpenDuplicate(fetchImpl, token, version, clientId, visit.bookingId);
    if (duplicate === null) return false;
    if (duplicate) return true;
  }
  const created = await graphql(fetchImpl, token, version, CREATE_REQUEST, {
    input: { clientId, title: visitTitle(visit) },
  });
  const payload = created?.requestCreate as { request?: { id?: string }; userErrors?: unknown[] } | undefined;
  const requestId = payload?.request?.id || "";
  if (!created || mutationErrors(payload) || !requestId) return false;
  const noted = await graphql(fetchImpl, token, version, CREATE_NOTE, {
    requestId,
    input: { message: visitRecord(visit) },
  });
  const notePayload = noted?.requestCreateNote as { userErrors?: unknown[] } | undefined;
  if (noted && !mutationErrors(notePayload)) return true;
  const edited = await graphql(fetchImpl, token, version, EDIT_REQUEST, {
    requestId,
    input: { title: `${visitTitle(visit)} · price ${visit.priceAsBooked}`.slice(0, TITLE_MAX) },
  });
  const editPayload = edited?.requestEdit as { userErrors?: unknown[] } | undefined;
  return !!edited && !mutationErrors(editPayload);
}

const CREATE_JOB = `
  mutation JobCreate($input: JobCreateInput!) {
    jobCreate(input: $input) {
      job { id }
      userErrors { message path }
    }
  }
`;

function jobInput(clientId: string, visit: JobberVisitWrite): Record<string, unknown> {
  const line: Record<string, unknown> = {
    name: visit.services.trim() || "Widget booking",
    quantity: 1,
  };
  const price = bookedPriceNumber(visit.priceAsBooked);
  if (price != null) line.unitPrice = price;
  if (visit.accessNotes.trim()) line.description = visit.accessNotes.slice(0, 1000);
  return {
    clientId,
    title: visitTitle(visit),
    instructions: visitRecord(visit),
    lineItems: [line],
  };
}

async function createJob(
  fetchImpl: typeof fetch,
  token: string,
  version: string,
  clientId: string,
  visit: JobberVisitWrite
): Promise<boolean> {
  const data = await graphql(fetchImpl, token, version, CREATE_JOB, {
    input: jobInput(clientId, visit),
  });
  const payload = data?.jobCreate as { job?: { id?: string }; userErrors?: unknown[] } | undefined;
  return !!data && !mutationErrors(payload) && !!payload?.job?.id;
}

export function createJobberBookingWriteClient(
  fetchImpl: typeof fetch,
  env: JobberWriteEnv
): JobberBookingWriteClient {
  const version = env.JOBBER_API_VERSION?.trim() || DEFAULT_API_VERSION;
  return {
    async write(payload) {
      const token = await refreshAccessToken(fetchImpl, env);
      if (!token) throw new Error("token");
      const clientId = await clientIdFor(fetchImpl, token, version, payload.job);
      if (!clientId) throw new Error("client");
      const leadOk = await createLead(fetchImpl, token, version, clientId, payload.lead);
      const jobOk = await createJob(fetchImpl, token, version, clientId, payload.job);
      if (!leadOk || !jobOk) throw new Error("write");
    },
  };
}

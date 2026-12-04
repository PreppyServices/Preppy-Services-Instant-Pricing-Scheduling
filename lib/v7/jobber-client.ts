import type { JobberInvoice, JobberJob, JobberReader } from "./jobber-hook";

export type JobberClientEnv = {
  JOBBER_ACCESS_TOKEN?: string;
  JOBBER_CLIENT_ID?: string;
  JOBBER_CLIENT_SECRET?: string;
  JOBBER_REFRESH_TOKEN?: string;
  JOBBER_API_VERSION?: string;
  [key: string]: string | undefined;
};

export function jobberReaderFromEnv(env: JobberClientEnv, fetchImpl: typeof fetch): JobberReader {
  const configured = !!(env.JOBBER_ACCESS_TOKEN?.trim() || (env.JOBBER_CLIENT_ID?.trim() && env.JOBBER_CLIENT_SECRET?.trim() && env.JOBBER_REFRESH_TOKEN?.trim()));
  return {
    configured,
    invoice: (id) => readInvoice(fetchImpl, env, id),
    job: (id) => readJob(fetchImpl, env, id),
  };
}

async function accessToken(fetchImpl: typeof fetch, env: JobberClientEnv): Promise<string | null> {
  const existing = env.JOBBER_ACCESS_TOKEN?.trim() ?? "";
  if (existing) return existing;
  const clientId = env.JOBBER_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.JOBBER_CLIENT_SECRET?.trim() ?? "";
  const refresh = env.JOBBER_REFRESH_TOKEN?.trim() ?? "";
  if (!clientId || !clientSecret || !refresh) return null;
  const response = await fetchImpl("https://api.getjobber.com/api/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: clientId, client_secret: clientSecret, refresh_token: refresh }),
  });
  if (!response.ok) return null;
  const json = (await response.json()) as { access_token?: unknown };
  return typeof json.access_token === "string" ? json.access_token : null;
}

async function graphql(fetchImpl: typeof fetch, env: JobberClientEnv, query: string, variables: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const token = await accessToken(fetchImpl, env);
  if (!token) return null;
  const response = await fetchImpl("https://api.getjobber.com/api/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-JOBBER-GRAPHQL-VERSION": env.JOBBER_API_VERSION?.trim() || "2025-04-16",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) return null;
  const json = (await response.json()) as { data?: unknown; errors?: unknown[] };
  if (!json.data || typeof json.data !== "object" || (Array.isArray(json.errors) && json.errors.length > 0)) return null;
  return json.data as Record<string, unknown>;
}

async function readInvoice(fetchImpl: typeof fetch, env: JobberClientEnv, id: string): Promise<JobberInvoice | null> {
  const data = await graphql(fetchImpl, env, `query Invoice($id: EncodedId!) {
    invoice(id: $id) {
      id
      invoiceStatus
      amounts { total }
      client { id emails { address } }
      jobs { nodes { id jobStatus } }
    }
  }`, { id });
  const invoice = data?.invoice as {
    id?: string;
    invoiceStatus?: string;
    amounts?: { total?: number | string | null };
    client?: { id?: string; emails?: Array<{ address?: string | null }> };
    jobs?: { nodes?: Array<{ id?: string; jobStatus?: string }> };
  } | undefined;
  if (!invoice?.id) return null;
  const total = typeof invoice.amounts?.total === "number" ? invoice.amounts.total : Number(invoice.amounts?.total);
  const job = invoice.jobs?.nodes?.find((node) => node.id);
  return {
    id: invoice.id,
    status: invoice.invoiceStatus ?? "",
    total: Number.isFinite(total) ? total : null,
    clientId: invoice.client?.id ?? null,
    clientEmail: invoice.client?.emails?.find((item) => item.address)?.address ?? null,
    jobId: job?.id ?? null,
    jobStatus: job?.jobStatus ?? null,
  };
}

async function readJob(fetchImpl: typeof fetch, env: JobberClientEnv, id: string): Promise<JobberJob | null> {
  const data = await graphql(fetchImpl, env, `query Job($id: EncodedId!) {
    job(id: $id) {
      id
      jobStatus
      client { id emails { address } }
      total
    }
  }`, { id });
  const job = data?.job as {
    id?: string;
    jobStatus?: string;
    total?: number | string | null;
    client?: { id?: string; emails?: Array<{ address?: string | null }> };
  } | undefined;
  if (!job?.id) return null;
  const total = typeof job.total === "number" ? job.total : Number(job.total);
  return {
    id: job.id,
    status: job.jobStatus ?? "",
    clientId: job.client?.id ?? null,
    clientEmail: job.client?.emails?.find((item) => item.address)?.address ?? null,
    total: Number.isFinite(total) ? total : null,
  };
}

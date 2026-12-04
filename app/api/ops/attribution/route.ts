import { handleOpsAttribution } from "../../../../lib/v7/attribution";
import { sessionFromRequest } from "../../../../lib/v7/ops-auth";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function respond(request: Request): Promise<Response> {
  if (!sessionFromRequest(request, process.env)) return Response.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  const store = createPostgrestStore(process.env, fetch);
  if (!store) return Response.json({ ok: false, reason: "store_unconfigured" }, { status: 503 });
  return handleOpsAttribution(request, { env: process.env, store, fetch });
}

export async function GET(request: Request): Promise<Response> {
  return respond(request);
}

export async function POST(request: Request): Promise<Response> {
  return respond(request);
}

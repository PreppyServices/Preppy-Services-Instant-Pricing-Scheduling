import { handleAttributionCron } from "../../../../lib/v7/attribution";
import { cronAuthorized } from "../../../../lib/v7/cron-auth";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  if (!cronAuthorized(request, process.env.CRON_SECRET)) {
    return Response.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }
  const store = createPostgrestStore(process.env, fetch);
  if (!store) return Response.json({ ok: false, reason: "store_unconfigured" }, { status: 503 });
  return handleAttributionCron(request, { env: process.env, store, fetch });
}

import { handleJobberReplay } from "../../../../../lib/v7/jobber-oauth";
import { createPostgrestStore } from "../../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const store = createPostgrestStore(process.env, fetch);
  if (!store) return Response.json({ ok: false, reason: "store_unconfigured" }, { status: 503 });
  return handleJobberReplay(request, { env: process.env, store, fetch, cronSecret: process.env.CRON_SECRET });
}

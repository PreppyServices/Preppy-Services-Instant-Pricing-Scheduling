import { cronAuthorized } from "../../../../lib/v7/cron-auth";
import { handleFollowupClock } from "../../../../lib/v7/followup-clock";
import { gmailClientFromEnv } from "../../../../lib/v7/gmail-client";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  if (!cronAuthorized(request, process.env.CRON_SECRET)) {
    return Response.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }
  const store = createPostgrestStore(process.env, fetch);
  if (!store) return Response.json({ ok: false, reason: "store_unconfigured" }, { status: 503 });
  return handleFollowupClock(request, {
    cronSecret: process.env.CRON_SECRET,
    store,
    gmail: gmailClientFromEnv(process.env, fetch),
  });
}

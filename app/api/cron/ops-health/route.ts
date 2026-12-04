import { gmailClientFromEnv } from "../../../../lib/v7/gmail-client";
import { handleOpsHealth } from "../../../../lib/v7/ops-health";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vercel cron is UTC. 13:00 UTC is 08:00 America/New_York in standard time
// and 09:00 in daylight time. The hour drifts when the US is on EDT.

export async function GET(request: Request): Promise<Response> {
  const store = createPostgrestStore(process.env, fetch);
  if (!store) return Response.json({ ok: false, reason: "store_unconfigured" }, { status: 503 });
  return handleOpsHealth(request, {
    cronSecret: process.env.CRON_SECRET,
    store,
    env: process.env,
    gmail: gmailClientFromEnv(process.env, fetch),
  });
}

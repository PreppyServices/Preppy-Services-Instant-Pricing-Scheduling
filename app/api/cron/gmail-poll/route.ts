import { gmailClientFromEnv } from "../../../../lib/v7/gmail-client";
import { handleGmailPoll } from "../../../../lib/v7/gmail-poll-cron";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const store = createPostgrestStore(process.env, fetch);
  if (!store) return Response.json({ ok: false, reason: "store_unconfigured" }, { status: 503 });
  return handleGmailPoll(request, {
    cronSecret: process.env.CRON_SECRET,
    store,
    gmail: gmailClientFromEnv(process.env, fetch),
  });
}

import { waitUntil } from "@vercel/functions";

import { gmailClientFromEnv } from "../../../../lib/v7/gmail-client";
import { authorizeGmailPush, handleGmailHook } from "../../../../lib/v7/gmail-hook";
import { fetchGoogleJwks } from "../../../../lib/v7/google-jwks";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fetchJwks = fetchGoogleJwks(fetch);

export async function POST(request: Request): Promise<Response> {
  const allowed = await authorizeGmailPush(request, {
    secret: process.env.GMAIL_PUBSUB_WEBHOOK_SECRET,
    audience: process.env.GMAIL_PUBSUB_AUDIENCE,
    serviceAccount: process.env.GMAIL_PUBSUB_SERVICE_ACCOUNT,
    fetchJwks,
  });
  if (!allowed) return new Response(null, { status: 401 });
  const store = createPostgrestStore(process.env, fetch);
  if (!store) return Response.json({ ok: false, reason: "store_unconfigured" }, { status: 503 });
  return handleGmailHook(request, {
    secret: process.env.GMAIL_PUBSUB_WEBHOOK_SECRET,
    audience: process.env.GMAIL_PUBSUB_AUDIENCE,
    serviceAccount: process.env.GMAIL_PUBSUB_SERVICE_ACCOUNT,
    fetchJwks,
    store,
    gmail: gmailClientFromEnv(process.env, fetch),
    waitUntil,
  });
}

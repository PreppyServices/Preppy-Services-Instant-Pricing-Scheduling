import { waitUntil } from "@vercel/functions";

import { jobberReaderFromEnv } from "../../../../lib/v7/jobber-client";
import { handleJobberHook, jobberSignatureMatches } from "../../../../lib/v7/jobber-hook";
import { flushRsi, recordPreflight } from "../../../../lib/v7/rsi-hook";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.JOBBER_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) return new Response(null, { status: 401 });
  const raw = Buffer.from(await request.arrayBuffer());
  const header = request.headers.get("x-jobber-hmac-sha256") ?? "";
  if (!header || !jobberSignatureMatches(raw, secret, header)) {
    const denied = createPostgrestStore(process.env, fetch);
    if (denied) {
      recordPreflight(denied, { source: "jobber", reasonCode: "bad_hmac" });
      try {
        waitUntil(flushRsi());
      } catch {
        // The 401 ack does not wait on the log.
      }
    }
    return new Response(null, { status: 401 });
  }
  const store = createPostgrestStore(process.env, fetch);
  if (!store) return Response.json({ ok: false, reason: "store_unconfigured" }, { status: 503 });
  const replay = new Request(request.url, { method: "POST", headers: request.headers, body: raw });
  return handleJobberHook(replay, {
    env: { JOBBER_WEBHOOK_SECRET: secret },
    store,
    jobber: jobberReaderFromEnv(process.env, fetch, store),
    waitUntil,
  });
}

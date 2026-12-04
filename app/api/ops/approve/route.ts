import { handleOpsApprove } from "../../../../lib/v7/ops-desk";
import { gmailClientFromEnv } from "../../../../lib/v7/gmail-client";
import { sessionFromRequest } from "../../../../lib/v7/ops-auth";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (!sessionFromRequest(request, process.env)) return Response.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  const store = createPostgrestStore(process.env, fetch);
  if (!store) return Response.json({ ok: false, reason: "store_unconfigured" }, { status: 503 });
  return handleOpsApprove(request, { env: process.env, store, gmail: gmailClientFromEnv(process.env, fetch) });
}

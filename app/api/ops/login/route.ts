import { waitUntil } from "@vercel/functions";

import { handleOpsLogin } from "../../../../lib/v7/ops-desk";
import { flushRsi } from "../../../../lib/v7/rsi-hook";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const store = createPostgrestStore(process.env, fetch);
  const response = await handleOpsLogin(request, process.env, Date.now(), store);
  try {
    waitUntil(flushRsi());
  } catch {
    // Login still returns when the log cannot be scheduled.
  }
  return response;
}

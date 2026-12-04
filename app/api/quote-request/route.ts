import { waitUntil } from "@vercel/functions";

import { recordOpsEvent } from "../../../lib/v7/ops-events";
import { createPostgrestStore } from "../../../lib/v7/store";
import { handleQuoteAvailability, handleQuoteRequest, readQuoteRequestEnv } from "../../../lib/quoteRequests";

export const runtime = "nodejs";

function deps() {
  return {
    env: readQuoteRequestEnv(process.env),
    fetch,
    waitUntil,
    log: (line: string) => {
      console.log(line);
    },
  };
}

export async function GET(request: Request): Promise<Response> {
  return handleQuoteAvailability(request, deps());
}

export async function POST(request: Request): Promise<Response> {
  const response = await handleQuoteRequest(request, deps());
  await recordOpsEvent(createPostgrestStore(process.env, fetch), {
    source: "quote-request",
    kind: "webhook",
    ok: response.ok,
    detail: { status: response.status },
  });
  return response;
}

import { waitUntil } from "@vercel/functions";

import { handleQuoteRequest, readQuoteRequestEnv } from "../../../lib/quoteRequests";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  return handleQuoteRequest(request, {
    env: readQuoteRequestEnv(process.env),
    fetch,
    waitUntil,
    log: (line) => {
      console.log(line);
    },
  });
}

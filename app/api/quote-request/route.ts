import { waitUntil } from "@vercel/functions";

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
  return handleQuoteRequest(request, deps());
}

import { waitUntil } from "@vercel/functions";

import { handleJobberWebhook } from "../../../lib/jobberWebhook";

export const runtime = "nodejs";

// App Router does not parse the body before this handler. The handler reads
// the raw bytes so the Jobber HMAC covers the exact payload.

export async function POST(request: Request): Promise<Response> {
  return handleJobberWebhook(request, {
    env: {
      JOBBER_CLIENT_SECRET: process.env.JOBBER_CLIENT_SECRET,
      GABY_ROUTINE_WEBHOOK_SECRET: process.env.GABY_ROUTINE_WEBHOOK_SECRET,
      GABY_ROUTINE_WEBHOOK_URL: process.env.GABY_ROUTINE_WEBHOOK_URL,
    },
    fetch,
    waitUntil,
  });
}

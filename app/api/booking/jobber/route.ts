import { waitUntil } from "@vercel/functions";

import { handleJobberBooking, type JobberEnv } from "../../../../lib/jobberBooking";
import { confirmWidgetBooking } from "../../../../lib/v7/booking-confirmation";
import { jobberReaderFromEnv } from "../../../../lib/v7/jobber-client";
import { createPostgrestStore } from "../../../../lib/v7/store";

export const runtime = "nodejs";

function readEnv(): JobberEnv {
  return {
    JOBBER_SYNC_ENABLED: process.env.JOBBER_SYNC_ENABLED,
    JOBBER_BOOKING_WRITE_ENABLED: process.env.JOBBER_BOOKING_WRITE_ENABLED,
    JOBBER_CLIENT_ID: process.env.JOBBER_CLIENT_ID,
    JOBBER_CLIENT_SECRET: process.env.JOBBER_CLIENT_SECRET,
    JOBBER_REFRESH_TOKEN: process.env.JOBBER_REFRESH_TOKEN,
    JOBBER_API_VERSION: process.env.JOBBER_API_VERSION,
    BOOKING_ALERT_WEBHOOK_URL: process.env.BOOKING_ALERT_WEBHOOK_URL,
    BOOKING_FALLBACK_WEBHOOK_URL: process.env.BOOKING_FALLBACK_WEBHOOK_URL,
    GABY_ROUTINE_WEBHOOK_SECRET: process.env.GABY_ROUTINE_WEBHOOK_SECRET,
    GABY_ROUTINE_WEBHOOK_URL: process.env.GABY_ROUTINE_WEBHOOK_URL,
    VERCEL_URL: process.env.VERCEL_URL,
    VERCEL_BRANCH_URL: process.env.VERCEL_BRANCH_URL,
  };
}

export async function POST(request: Request): Promise<Response> {
  const store = createPostgrestStore(process.env, fetch);
  const jobber = jobberReaderFromEnv(process.env, fetch, store);
  return handleJobberBooking(request, {
    env: readEnv(),
    fetch,
    waitUntil,
    log: (line) => {
      console.log(line);
    },
    confirm: store
      ? async (booking) => {
          await confirmWidgetBooking(store, jobber, booking, Date.now());
        }
      : undefined,
  });
}

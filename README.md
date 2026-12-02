# Preppy Services instant pricing

Quote widget for balcony glass cleaning. Visitors pick a building, see a price, and book a time. The booking is stored by the Apps Script scheduling engine.

## Booking pipeline

The widget still books through the Apps Script `/exec` URL. That write is the primary store. After Apps Script answers, the widget also posts the same booking to `/api/booking/jobber`. The visitor is never shown the result of that post.

Jobber sync does nothing until it is configured. This repository does not create the variables below in Vercel. Set them in the project dashboard only when the Jobber app is ready.

| Variable | Required to sync | Purpose |
| --- | --- | --- |
| `JOBBER_SYNC_ENABLED` | Yes. Must be the string `true`. | Turns the sync on. Any other value, including unset, returns `{ synced: false, reason: "disabled" }`. |
| `JOBBER_CLIENT_ID` | Yes | Jobber app client id. Used only to refresh an access token. |
| `JOBBER_CLIENT_SECRET` | Yes | Jobber app client secret. Used only to refresh an access token. |
| `JOBBER_REFRESH_TOKEN` | Yes | Jobber OAuth refresh token. The route does not write a rotated token back anywhere. |
| `JOBBER_API_VERSION` | No | Sent as `X-JOBBER-GRAPHQL-VERSION`. Defaults to `2025-04-16`. |
| `BOOKING_ALERT_WEBHOOK_URL` | No | If set, the route POSTs `{ bookingId, building, line, slot, status, jobber }` after a disabled or successful sync. The body has no contact details. On a failed sync this same URL receives the failure payload below when `BOOKING_FALLBACK_WEBHOOK_URL` is unset, and also receives it when both are set. Unset means that alert is skipped. |
| `BOOKING_FALLBACK_WEBHOOK_URL` | No | Optional. On a failed Jobber sync only, the route POSTs `{ event: "booking_jobber_sync_failed", bookingRef, attempts, upstreamStatus, error, building, unit, service, slot, price, bookingId, status }`. No name, phone, email, notes, or secrets. Unset falls through to `BOOKING_ALERT_WEBHOOK_URL` when that is set. |
| `GABY_ROUTINE_WEBHOOK_SECRET` | No | Bearer token for the routine notify. Read only on the server. Unset means the notify is skipped. Do not commit it. |
| `GABY_ROUTINE_WEBHOOK_URL` | No | Override for the routine URL. Defaults to `https://api2.cursor.sh/automations/webhook/64a6f7c2-ce75-5c1b-b156-612f10b594a7`. |

When sync is disabled, or a required Jobber variable is missing, the route returns HTTP 202 `{ ok: false, synced: false, reason: "disabled", bookingRef, attempts: 0, queuedFallback: false }` and logs one JSON line with `bookingId`, `bookingRef`, `building`, and `status`. It does not call Jobber.

When sync is on, the route refreshes an access token, finds the client by email and then by phone, creates the client when neither matches, and creates a request. The request title is `Widget booking {bookingId or NO-ID} · {building} · line {line} · {slot}`. If Apps Script did not confirm the booking, the title starts with `UNCONFIRMED`. Unit, price, intro flag, phone, email, notes, and UTM go on a request note, along with the booking ref. The published Jobber `RequestCreateInput` has no `source` field and no note field, so those details are not sent as `source: EXTERNAL`. An open request whose title already contains the same booking ref is left as is.

The booking ref is the body's `bookingRef`, otherwise the `Idempotency-Key` header, otherwise `bookingId`, otherwise a deterministic `bk_` hash of the visit (name, building, unit, line, services, slot, start, price, intro flag, email, and phone). The same visit posted again uses the same ref, so the duplicate check does not create a second request.

Each Jobber token or GraphQL call waits at most 4 seconds. HTTP 429, HTTP 5xx, a network error, or a timeout is tried up to 3 times (the first try plus 2 retries) with 200 ms and then 400 ms of backoff. The whole sync stops after 12 seconds. A 4xx other than 429 is not retried. A successful sync returns HTTP 200 `{ ok: true, synced: true, bookingRef, attempts, reason }`. `attempts` is how many tries the busiest upstream call needed.

A failed sync is not reported as success. The route logs one JSON line `{ level: "error", event: "booking_jobber_sync_failed", bookingRef, attempts, upstreamStatus, error, building, unit, service, slot, price }` and returns HTTP 502 `{ ok: false, synced: false, queuedFallback, bookingRef, error, reason, attempts, upstreamStatus }`. `queuedFallback` is true when a fallback URL was configured and the notification was attempted. A missed webhook still leaves the 502 in place. The visitor never sees this response: the widget books through Apps Script first, then posts here without reading the result. Tokens, secrets, and contact details are not logged.

The route accepts `https://quote.preppyservices.com`, this team's preview hosts (`preppy-services-instant-pricing-scheduling-<hash>-preppyservices-projects.vercel.app` and the shortened git alias `preppy-services-instant-pric-git-<branch>-preppyservices-projects.vercel.app`), and the deployment that is actually serving the request when its origin is `https://${VERCEL_URL}` or `https://${VERCEL_BRANCH_URL}`. Vercel sets those two host variables. This repo does not create them. A lookalike host without that team suffix is rejected. The JSON body is capped at 8 KB. A name plus a phone or an email is required. New clients are created with SMS permission off.

When Apps Script has confirmed the booking (`status` is `ok`), the same route also POSTs `{ source: "form", type: "residential", name, building, contact }` to the routine URL. `contact` is the phone, or the email when the phone is empty. The request uses `Authorization: Bearer` and `GABY_ROUTINE_WEBHOOK_SECRET`. The browser never receives that secret. The notify times out after 3 seconds. A failure, a timeout, or an unset secret does not change the response.

## Confirmed visit write

Creating a Jobber job and a lead request is a separate switch. It stays off unless `JOBBER_BOOKING_WRITE_ENABLED` is the string `true` and `JOBBER_CLIENT_ID`, `JOBBER_CLIENT_SECRET`, and `JOBBER_REFRESH_TOKEN` are set. Anything else, including a missing secret, skips the write and does not call Jobber for it. The booking response and the sync above stay as they are. A failed write is logged with `bookingId` and `building` only, and the resident still gets the same response. Details are in `docs/JOBBER-BOOKING-WRITE.md`. Do not turn the switch on until Joe approves Jobber credentials through Gaby and Geoffrey.

## Jobber webhooks

`POST /api/jobber-webhook` checks `X-Jobber-Hmac-SHA256` against the base64 HMAC-SHA256 of the raw body, keyed with `JOBBER_CLIENT_SECRET`. A missing or invalid signature returns 401. A valid signature returns 200, then POSTs `{ source: "jobber", topic, itemId, occurredAt }` to the same routine URL. Fields that are absent are sent as null. Apps that still send `occuredAt` fill `occurredAt` from that value. The notify uses the same secret, timeout, and skip rules as the form notify. This repo does not set the variables in Vercel.

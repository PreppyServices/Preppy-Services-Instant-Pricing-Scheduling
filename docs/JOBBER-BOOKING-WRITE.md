# Jobber booking write

When a widget booking is confirmed, create a Jobber job for that visit and a lead row. The lead row is a Jobber request. This stays off until Joe says yes through Gaby, and Geoffrey agrees, and someone sets the credentials outside this repo.

The resident confirmation does not change. There is no customer facing line about Jobber.

## What Jobber stores

Jobber keeps a job and a request as different records. A client can also be marked as a lead. The published API this route already uses has no separate lead insert. This write therefore sends:

1. A job for the confirmed visit.
2. A request for the same visit. That request is the lead row.

`JOBBER_SYNC_ENABLED` already creates a request when that older switch is on. Leave it as it is. Do not turn both switches on until Geoffrey says so. Both would insert a request.

PR 27 reads a Jobber calendar and hides overlapping slots. It stays off until its feed link is set. This write does not change that feed parser, that slot filter, or that flag.

PR 36 collects building access on the public confirmation. The resident agrees to notify the building, and the card shows the visit. This write does not change that card. Access notes are the notes already posted with the booking. An `accessNotes` string is copied when the body includes one.

## Field mapping

The booked price is copied. Nothing here recomputes it, discounts it, or picks a different tier.

| Field | Where it is copied from |
| --- | --- |
| Building | `building` |
| Unit | `unit` |
| Line | `line` |
| Services | `services` when the body sends it, otherwise blank |
| Price as booked | `priceShown` as text |
| Window | `slot` for the label, `start` for the instant |
| Phone | `phone` |
| Email | `email` |
| Name | `name` |
| Access notes | `accessNotes` when sent, otherwise `notes` |

The widget does not send `services` today. PR 36 shows the service summary on the confirmation card and does not post it. This write leaves services blank rather than guessing a service. A later change can post `services` after PR 36 and PR 37 land. The price string is still the amount the resident booked.

No street address is sent. The booking has a building name and a unit only. If Jobber rejects a job that has no property, the resident still sees the confirmation and the failure is logged. This write does not invent a street to satisfy that.

The job line amount is that same price when the text is a plain number. The intro flag is copied beside it and is not applied again.

## When it runs

Only a confirmed booking (`status` ok) is written. An error or a timeout does not create a job.

If the flag is missing, set to anything other than the string true, or any credential below is missing or blank, the route does not call Jobber for this write. Booking then behaves as it does today.

If this write returns an error, the resident still gets the sync response already in use. With sync disabled that response is HTTP 202. A failed Jobber sync, when sync is enabled, is HTTP 502 and is not reported as synced. The write log line is `bookingId`, `building`, and `jobberWrite` set to failed. The log line does not include the name, phone, email, unit, notes, or price.

## Env vars

Names only. Do not commit values. Do not put them in the repo.

| Name | Ship state |
| --- | --- |
| `JOBBER_BOOKING_WRITE_ENABLED` | Off. Example: `JOBBER_BOOKING_WRITE_ENABLED=false`. Only the string `true` enables the write. |
| `JOBBER_CLIENT_ID` | Placeholder. Required before a write. Same name the booking route already reads. |
| `JOBBER_CLIENT_SECRET` | Placeholder. Required before a write. Not committed. |
| `JOBBER_REFRESH_TOKEN` | Placeholder. Required before a write. Not committed. |
| `JOBBER_API_VERSION` | Optional. Unset keeps the version the booking route already sends. |

Do not open Test in GraphiQL on the Jobber app for this change. Do not create a live job from a preview or a test.

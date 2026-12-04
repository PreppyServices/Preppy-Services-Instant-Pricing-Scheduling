# Attribution
Owner: Penny
Version: 1.0.0
Last verified: 2026-12-04

RULE penny.attribution.quote-utm | hits 0 | added 2026-12-04 | test t-quote-utm
Must persist gclid, fbclid, and utm values on the quote. Never put a unit number or a contact in the URL.

RULE penny.attribution.lead-event | hits 0 | added 2026-12-03 | test t-meta-lead-event
Must fire Lead only after a quote is durably saved. Never fire Lead for an open widget or a failed submit.

FACT penny.attribution.event-id | verified 2026-12-04 | source lib/v7/attribution.ts
Use one event id for the pixel and the Conversions API so Meta can dedupe. Payment ids use the economic transaction id.

FACT penny.attribution.dry-run | verified 2026-12-04 | source docs/V7-WEBHOOK-ENV-CHECKLIST.md
Missing ad tokens stay in dry run. They never fall back to the legacy upload.

TEMPLATE penny.attribution.export | paid attribution columns | file lib/v7/types.ts

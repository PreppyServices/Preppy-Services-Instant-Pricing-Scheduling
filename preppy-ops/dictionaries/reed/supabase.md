# Supabase
Owner: Reed
Version: 1.0.0
Last verified: 2026-12-04

RULE supabase.no-new-tables | hits 0 | added 2026-12-04 | test t-rsi-no-new-table
Must keep the core V7 schema frozen. Never add a table for RSI logs.

RULE supabase.no-pii-in-logs | hits 0 | added 2026-12-04 | test t-rsi-pii-scrub
Must scrub emails, unit numbers, and phones other than 305-414-0305 before any RSI log. Never write secrets into preppy_exceptions.

FACT supabase.free-no-backups | verified 2026-12-04 | source https://supabase.com/docs/guides/platform/backups
Supabase Free does not include automatic backups or point in time restore.

FACT supabase.service-role | verified 2026-12-04 | source lib/v7/store.ts
Writers use the service role on the server. The browser never receives that key.

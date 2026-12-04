# Gmail push
Owner: Reed
Version: 1.0.0
Last verified: 2026-12-04

RULE reed.gmail.daily-watch | hits 0 | added 2026-12-04 | test t-gmail-watch-daily
Must renew users.watch every day once, on users/me for the info mailbox. gaby@preppyservices.com is a send-as alias on that seat, not a second watch. Never watch info@preprock.com as a second mailbox.

RULE reed.gmail.first-push | hits 0 | added 2026-12-04 | test t-gmail-first-push
Must store the history cursor on the first push. Never backfill old mail from that first notice.

QUIRK gmail.watch-expiry | hits 0 | added 2026-12-03
Symptom: push stops after about a week. Fix: the daily cron renews users.watch.

FACT reed.gmail.cron | verified 2026-12-04 | source vercel.json
Gmail watch cron runs daily at 07:30 UTC.

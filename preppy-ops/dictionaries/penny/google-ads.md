# Google Ads
Owner: Penny
Version: 1.0.0
Last verified: 2026-12-04

RULE penny.google.data-manager | hits 0 | added 2026-12-04 | test t-google-data-manager
Must upload offline conversions through the Data Manager API. Never call the legacy offline conversion upload.

RULE penny.google.no-raw-pii | hits 0 | added 2026-12-04 | test t-ads-no-raw-pii
Must send hashed identifiers only. Never put a raw email or phone in an ads payload.

FACT penny.google.cutoff | verified 2026-12-04 | source https://support.google.com/google-ads/answer/14274408
Legacy Google Ads offline conversion uploads stop accepting new jobs after 2026-06-15. The live path is events:ingest.

FACT penny.google.hash | verified 2026-12-04 | source lib/v7/hashes.ts
Google email hash strips dots on gmail.com. The phone hash is SHA-256 of E.164 including the plus.

# Meta ads
Owner: Penny
Version: 1.0.0
Last verified: 2026-12-04

RULE penny.meta.api-version | hits 0 | added 2026-12-04 | test t-meta-api-version
Must send conversions with META_API_VERSION when it matches vN.N, otherwise v24.0. Never keep a hardcoded v21.0 path.

RULE penny.meta.no-pm-brand | hits 0 | added 2026-12-03 | test t-meta-no-pm-brand
Must not name a property management brand in ad copy. Never name a building in the ad.

FACT penny.meta.hash | verified 2026-12-04 | source lib/v7/hashes.ts
Meta email hash keeps gmail dots. Meta phone hash is SHA-256 of the E.164 digits without the plus.

FACT penny.meta.version-sunset | verified 2026-12-04 | source docs/V7-WEBHOOK-ENV-CHECKLIST.md
Graph API v21.0 retires on 2027-01-21. The default version is v24.0.

FACT penny.meta.housing | verified 2026-12-03 | source plans/CHATGPT-RSI-AND-SALT-HAZE-SPOT-01-2026-12-03.txt
Glass cleaning is not a Housing special ad category. A variant about repairs outside glass cleaning must be rechecked before launch.

FACT penny.meta.safe-zone | verified 2026-12-03 | source plans/CLAUDE-RSI-AND-SALT-HAZE-SPOT-01-2026-12-03.pdf
Reels safe zone is about 270 px at the top, 672 px at the bottom, and 65 px on each side of a 1080 by 1920 frame.

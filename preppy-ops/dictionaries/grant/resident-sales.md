# Resident sales
Owner: Grant
Version: 1.0.0
Last verified: 2026-12-04

RULE grant.resident.legacy-parity | hits 0 | added 2026-12-03 | test t-legacy-parity
Must give an existing recurring client the lower of the 2027 founding rate and the grandfathered rate. Never let a newer member pay less for the same service.

RULE grant.resident.price-table | hits 0 | added 2026-12-03 | test t-price-floor
Must take every price from the pricing table. Never type a one off price into a draft.

RULE grant.resident.no-founding-for-legacy | hits 0 | added 2026-12-04 | test t-legacy-no-founding-draft
Must skip the Founding Member draft when legacy parity is active. Never cold message a do not contact legacy client.

FACT grant.resident.floor | verified 2026-12-03 | source preppy_facts:pricing.floor
Regular floor is 150 dollars. First service floor is 120. When flyer and widget disagree, the higher price wins.

TEMPLATE grant.resident.founding | founding member drafts | file lib/v7/copy.ts

# Storefront sales
Owner: Grant
Version: 1.0.0
Last verified: 2026-12-03

RULE grant.storefront.price-table | hits 0 | added 2026-12-03 | test t-storefront-price-table
Must price storefronts from pricing.storefront_v5. Never type a price into the draft.

RULE grant.storefront.cadence-words | hits 0 | added 2026-12-03 | test t-copy-every-2-weeks
Must say every 2 weeks. Never use the banned cadence spellings in customer copy.

FACT grant.storefront.small | verified 2026-12-03 | source preppy_facts:pricing.storefront_v5
Small interior glass is the small band in the pricing table. The 2026-12-03 brief treats small as under about 22 ft of glass.

FACT grant.storefront.interior | verified 2026-12-03 | source preppy_facts:pricing.storefront_v5
Optional interior glass is 100 percent of the weekly exterior visit rate.

TEMPLATE grant.storefront.opener-v5 | reply rate tracked | file lib/storefrontCopy.ts

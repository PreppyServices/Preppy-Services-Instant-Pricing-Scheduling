# Next Insurance COI
Owner: Geoffrey
Version: 1.0.0
Last verified: 2026-12-03

RULE coi.next.skip-auto-hold | hits 0 | added 2026-12-03 | test t-coi-next-auto
Must not hold a certificate for Auto or HNOA unless the building asks for it. Never invent an owned auto policy.

RULE coi.next.unverified-coverage | hits 0 | added 2026-12-03 | test t-coi-coverage
Must refuse to authorize a service whose coverage is unverified. Never guess a missing endorsement.

RULE coi.next.holder-reissue | hits 0 | added 2026-12-03 | test t-coi-holder
Must ask the issuer to reissue a wrong certificate holder. Never edit an issued PDF.

FACT coi.next.gl-policy | verified 2026-12-03 | source preppy_facts:insurance.gl
Next Insurance US Company GL policy NXT93LYQJY-00-GL, term 2026-11-12 to 2027-11-12. Do not use superseded NXTJF77JHK-00-GL.

FACT coi.next.umbrella-gap | verified 2026-12-03 | source preppy_facts:insurance.umbrella
Umbrella follows GL only at 2000000. The policy number is not recorded. Must not fabricate it.

FACT coi.next.auto-null | verified 2026-12-03 | source preppy_facts:insurance.auto
auto_policy and hnoa_policy are null. Owned vehicles are 0.

# AmTrust workers comp
Owner: Geoffrey
Version: 1.0.0
Last verified: 2026-12-03

RULE coi.amtrust.no-pie | hits 0 | added 2026-12-03 | test t-coi-no-pie
Must keep Pie workers comp off every certificate and email. Never list the superseded Pie policy.

RULE coi.amtrust.current-wc | hits 0 | added 2026-12-03 | test t-coi-amtrust-wc
Must use the AmTrust workers comp packet that is in force. Never substitute an older carrier on a COI.

FACT coi.amtrust.wc-policy | verified 2026-12-03 | source preppy_facts:insurance.workers_comp
Technology Insurance Company, Inc. (AmTrust) policy TWC4912515, term 2026-12-02 to 2027-12-02. NAIC 42376.

FACT coi.amtrust.waiver | verified 2026-12-03 | source preppy_facts:insurance.workers_comp
Waiver of subrogation is blanket, endorsement WC 00 03 13.

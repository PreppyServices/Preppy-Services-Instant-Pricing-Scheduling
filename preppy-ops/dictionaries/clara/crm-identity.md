# CRM identity
Owner: Clara
Version: 1.0.0
Last verified: 2026-12-04

RULE clara.crm.no-building-gate | hits 0 | added 2026-12-03 | test t-resident-no-building
Must gate resident outreach when the contact has no building. Never stage a cold draft for that resident.

RULE clara.crm.suppression-survives-merge | hits 0 | added 2026-12-03 | test t-suppression-survives-merge
Must keep suppressed_at and suppressed_reason when a contact is updated. Never clear STOP during a merge.

QUIRK clara.crm.soft-bounce | hits 0 | added 2026-12-03
Symptom: a soft bounce was treated like an opt out. Fix: retry a soft bounce in 30 days and do not add a suppression code.

FACT clara.crm.safe-view | verified 2026-12-04 | source lib/v7/types.ts
Ops reads preppy_contacts_safe. The internal suppression note is stripped before it leaves the server.

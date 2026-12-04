# Approvals
Owner: Gaby
Version: 1.0.0
Last verified: 2026-12-04

RULE gaby.approvals.owner-session | hits 0 | added 2026-12-04 | test t-ops-forged-approver
Must set approved_by to joe from the signed session. Never accept approved_by from the request body.

RULE gaby.approvals.sending-fail-closed | hits 0 | added 2026-12-03 | test t-ops-sending-disabled
Must leave ops.sending_enabled false until Joe unlocks it. Never send from approve alone.

RULE gaby.approvals.preflight-gate | hits 0 | added 2026-12-04 | test t-ops-preflight-block
Must block approve when preflight fails. Never approve a draft that has a violation.

RULE gaby.approvals.no-autosend | hits 0 | added 2026-12-04 | test t-no-autosend
Must require an authenticated send of one already approved outbox id. Never auto-send queued drafts when sending is flipped on.

QUIRK gaby.approvals.optional-edit | hits 0 | added 2026-12-04
Symptom: older approve payloads omit edited_body. Fix: treat edited_body and edited_subject as optional and keep the stored draft.

FACT gaby.approvals.desk | verified 2026-12-04 | source app/ops/desk.tsx
The phone desk approves and sends as two steps. Sending stays off while the fact is false.

TEMPLATE gaby.approvals.hold-copy | coi hold drafts | file lib/v7/copy.ts

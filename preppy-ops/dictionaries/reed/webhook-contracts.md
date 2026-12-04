# Webhook contracts
Owner: Reed
Version: 1.0.0
Last verified: 2026-12-04

RULE webhook.duplicate-ack | hits 0 | added 2026-12-03 | test t-webhook-duplicate
Must acknowledge a repeated provider event. Never repeat its business action.

RULE webhook.economic-id | hits 0 | added 2026-12-03 | test t-jobber-007
Must reconcile a payment by the economic transaction id. Never treat a webhook delivery id as the payment id.

RULE webhook.timeout-inspect | hits 0 | added 2026-12-03 | test t-webhook-timeout
Must inspect provider state after an external write times out. Never retry creation blindly.

RULE webhook.owner-authority | hits 0 | added 2026-12-04 | test t-ops-forged-approver
Must reject owner authorization from an ordinary worker. Never trust approved_by in a payload.

FACT webhook.jobber-hmac | verified 2026-12-04 | source lib/v7/jobber-hook.ts
Jobber signs the raw body with X-Jobber-Hmac-SHA256.

# Jobber API
Owner: Reed
Version: 1.0.0
Last verified: 2026-12-04

RULE jobber.invoice-double-fire | hits 0 | added 2026-12-03 | test t-jobber-007
Must dedupe INVOICE_UPDATE by item id and read the invoice status.
Never insert a second payment_received row for the same invoice.

RULE jobber.ack-1s | hits 0 | added 2026-12-04 | test t-jobber-ack
Must acknowledge Jobber within about 1 second, then fetch the item by id. Never do the provider read before the ack.

QUIRK jobber.hmac-header | hits 0 | added 2026-12-04
Symptom: a bad signature still looks like a delivery. Fix: reject X-Jobber-Hmac-SHA256 mismatches with 401 and skip the business action.

FACT jobber.no-invoice-paid-topic | verified 2026-12-04 | source docs/V7-WEBHOOK-ENV-CHECKLIST.md
Jobber lists INVOICE_UPDATE. There is no assumed INVOICE_PAID topic.

FACT jobber.encoded-id | verified 2026-12-04 | source https://developer.getjobber.com/docs/
Webhook itemId is an EncodedId. invoice(id:) and paymentRecord(id:) take that value unchanged.

FACT jobber.payment-topics | verified 2026-12-04 | source https://developer.getjobber.com/docs/using_jobbers_api/setting_up_webhooks/
A cash or manual payment fires INVOICE_UPDATE, often twice, and can also fire PAYMENT_CREATE. PAYMENT_CREATE and PAYMENT_UPDATE load paymentRecord and then the same paid invoice path.

FACT jobber.invoice-shape | verified 2026-12-04 | source https://developer.getjobber.com/docs/
invoiceStatus is an enum such as PAID. Compare it without case. amounts.total is a number. Client email is client.emails, and the primary address wins.

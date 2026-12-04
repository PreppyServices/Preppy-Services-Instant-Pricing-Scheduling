# Gmail
Owner: Gaby
Version: 1.0.0
Last verified: 2026-12-03

RULE gaby.gmail.no-signoff | hits 0 | added 2026-12-03 | test t-gmail-no-signoff
Must never type a sign off. Gmail adds the signature.

RULE gaby.gmail.zero-dash | hits 0 | added 2026-12-03 | test t-copy-zero-dash
Must allow a hyphen only in 305-414-0305 or an exact verified policy id. Never use an em dash, en dash, or a double hyphen in customer copy.

RULE gaby.gmail.business-phone | hits 0 | added 2026-12-03 | test t-copy-business-phone
Must use 305-414-0305 as the only customer phone. Never print a retired number.

QUIRK gaby.gmail.info-alias | hits 0 | added 2026-12-04
Symptom: info@preprock.com looks like a second inbox. Fix: it is an alias of info@preppyservices.com and must not get its own watch.

FACT gaby.gmail.signature | verified 2026-12-03 | source preppy_facts:compliance.copy_rules
gmail_signature_is_automatic is true. Do not add a street address or an unsubscribe footer.

TEMPLATE gaby.gmail.reply-drafts | reply drafts by intent | file lib/v7/copy.ts

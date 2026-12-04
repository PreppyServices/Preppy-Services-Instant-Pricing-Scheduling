# Suppression rules
Owner: Clara
Version: 1.0.0
Last verified: 2026-12-04

RULE clara.suppression.explicit-only | hits 0 | added 2026-12-03 | test t-gmail-stop-by
Must require explicit opt out intent. Never treat an ordinary "stop by" sentence as STOP.

RULE clara.suppression.merge-codes | hits 0 | added 2026-12-04 | test t-suppression-merge-codes
Must append a new suppression code to the existing list. Never replace blacklist or do_not_contact.

FACT clara.suppression.keywords | verified 2026-12-03 | source preppy_facts:compliance.reply_handling
Explicit phrases and messages of 4 words or fewer with a whole word keyword count. A longer ordinary sentence does not.

FACT clara.suppression.blocking-codes | verified 2026-12-04 | source lib/v7/suppression.ts
Blocking codes include stop, unsubscribe, opt out, blacklist, and do_not_contact.

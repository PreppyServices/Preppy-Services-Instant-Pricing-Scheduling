# Buildings
Owner: Geoffrey
Version: 1.0.0
Last verified: 2026-12-04

RULE geoffrey.vendor-status-evidence | hits 0 | added 2026-12-03 | test t-vendor-evidence
Must change vendor_status only when an evidence file id is on the packet. Never mark a building approved from a note alone.

RULE geoffrey.coi-hold | hits 0 | added 2026-12-04 | test t-coi-hold
Must hold scheduling when vendor_status is not approved. Never promise a service date on that hold.

QUIRK geoffrey.portal-files-empty | hits 0 | added 2026-12-03
Symptom: carrier portal files start empty. Fix: the first dictionary entries come from this week's COI requests, not from a guessed packet.

FACT geoffrey.vendor-enum | verified 2026-12-04 | source preppy_buildings.vendor_status
Allowed values are not_started, packet_sent, pending, approved, rejected, and paused.

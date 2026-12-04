# Brand content
Owner: Cheeky
Version: 1.0.0
Last verified: 2026-12-03

RULE cheeky.brand.no-gold-on-cream | hits 0 | added 2026-12-03 | test t-brand-no-gold
Must keep gold text off cream. Never use gold as the type color on an ivory field.

RULE cheeky.brand.palette | hits 0 | added 2026-12-03 | test t-brand-palette
Must use Club Navy and ivory as the dominant colors. Never let crimson dominate an ad.

RULE cheeky.brand.neutral-review | hits 0 | added 2026-12-04 | test t-review-neutral
Must invite an honest review in neutral words. Never ask for a star count, a price cut, or a gift.

FACT cheeky.brand.colors | verified 2026-12-03 | source plans/CHATGPT-RSI-AND-SALT-HAZE-SPOT-01-2026-12-03.txt
Club Navy is #102542, ivory is #F4EFE6, and crimson is #9B1B30.

FACT cheeky.brand.safe-zone | verified 2026-12-03 | source plans/CLAUDE-RSI-AND-SALT-HAZE-SPOT-01-2026-12-03.pdf
Keep Reels text out of the top 14 percent, the bottom 35 percent, and 6 percent on each side.

TEMPLATE cheeky.brand.lockup | brand lockup | file components/BrandLockup.tsx

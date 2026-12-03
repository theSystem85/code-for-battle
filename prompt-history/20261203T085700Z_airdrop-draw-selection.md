# Airdrop draw order, selection lock, and Galaxy HUD

- UTC timestamp: 2026-12-03T08:57:00Z
- Model: Grok 4.7
- Harness: Cursor Grok 4.7 cloud agent
- Token counts and elapsed time were not available to record

## Prompt

Fix only these C-5 Galaxy issues on latest origin/dev: cargo must spawn from the tail and draw behind the aircraft during an airdrop; units with a parachute drop or boarding animation must not be selectable or commandable until the animation ends; scale the Galaxy selection HUD with the same mechanism ships use; draw larger parachute canopies and suspension lines above the cargo. Do not change parking-bay reservation or the stale production docs. Add tests, a release note, and a user-manual note for the selection rule. Push straight to origin/dev.

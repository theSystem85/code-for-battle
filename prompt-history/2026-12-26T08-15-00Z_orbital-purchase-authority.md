# Orbital purchase authority

- UTC start: 2026-12-26 08:15:00 (measured start of local implementation after initial audit).
- Request: Make the four existing in-game satellite purchases available in multiplayer under equal per-faction research rules. Keep the current abstract purchases separate from any map placement or operational effects.
- Candidate: Isolated deterministic owner-bound queue and wallet transaction with private projection. No runtime transport or availability changes; full integration remains constrained by authoritative shared guest building-lane tracking, save migration and real host/guest testing.
- Harness: ChatGPT Dot delegated coding task. Exact model/version and token counts unavailable.
- Dev deployment: pending; local candidate only.
- UTC end: 2026-12-26T08:23:34Z (measured; approximately eight minutes elapsed including tool/test waits and overlap with preparation of the separately requested perk authorization fix; active coding duration not independently measured).
- Verification: isolated candidate 14 focused tests green; initial baseline 35 existing orbital tests green; final full 531 files / 6,907 tests green in 73.55s (first full attempt had a version mismatch because the release note was added mid-run; final exact rerun succeeded). Lint and test IDs passed. No live multiplayer integration or hardware acceptance asserted.

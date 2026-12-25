# Oil diagonal smooth track

pi coding agent using Qwen4-35B-A3B (Splash), exact id `unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M` (provider splash), harness pi. Broker wall time 2026-12-25 01:38:12–01:42:27 UTC, 4m15s measured, low reasoning. Active compute and token counts unavailable.

User requirement (English summary): Draw the oil trail as one smooth diagonal-compatible track, like dirt/sand tracks, retaining dark ink and the existing decorative flame overlay.

## Outcome

- `src/rendering/oilTrailRenderer.js`: connector stamps replaced by one bounded centre-to-centre stroke path per visible mark (≤4 round-capped segments, dark ink `rgba(12, 11, 19, 0.83)` matching the old `#0c0b13d4` stamp plus a faint sheen line). Same connectivity rules, same fog/tree/building/culling behaviour, identical lit/unlit base ink, flame overlay untouched. Prepared atlas loses its unused connector row (3→2 rows). No shared path interpolator module existed; the renderer draws segments directly like `trackMarksRenderer.js`.
- Tests: `tests/unit/oilTrailArtwork.test.js` U09921, U09929, U09930, U09931 (all pass); `tests/e2e/oilTrailArtwork.test.js` E09926 (continuity probes + attached evidence for horizontal/vertical/diagonal/turn + scroll shift) and E09927 (flame overlay unchanged). Browser run BLOCKED in this sandbox: no system Chromium (`command -v chromium` empty) and `npx playwright install chromium` download failed (CDN blocked); E2E evidence is pending on a machine with a browser.
- Docs: `docs/changes/2026-12-25-oil-diagonal-smooth-track.md`, spec section in `specs/oil-trail-arcade-status.md`, release note `features/unreleased/improvements/2026-12-25-oil-diagonal-smooth-track.json`.
- Canonical ticket IMP-6b8dce91b2744f5fa7171525c30b058f reconciled to IMPLEMENTED via `node scripts/todo.mjs apply`; `node scripts/todo.mjs validate` passes.
- `npm run lint` and `npm run test:ids` pass (6674 declarations, unique IDs). No commits, no pushes: clean candidate left for root review.
Independent Mac Studio verification: 4 unit tests, E09921/E09926/E09927 (1.6 s), strict fresh-context RGBA equality, lint and 6677 IDs. A/B render microbenchmark documented separately.

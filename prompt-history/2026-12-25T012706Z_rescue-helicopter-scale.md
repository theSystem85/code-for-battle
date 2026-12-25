# Rescue helicopter map scale

pi coding agent using Qwen4-35B-A3B-GGUF:UD-Q4_K_M (provider splash, reasoning low) took 8m31s of broker wall time (2026-12-25T01:26:53Z → 2026-12-25T01:35:24Z). Exact input/visible-output/reasoning token counts are not exposed by this harness and are omitted rather than estimated.

User requirement (English summary): Make the unarmed medical Rescue Helicopter map artwork at least 30% larger, preserve rotor alignment and keep the build button artwork unchanged. Verify with a matched-zoom visual comparison.

## Outcome

- `src/rendering/rescueHelicopterVisual.js` exports `RESCUE_HELICOPTER_MAP_RENDER_SCALE = 1.32`; `src/rendering/unitRenderer.js` `renderRescueHelicopter` multiplies the body and rotor draw scale (and the neutral fallback and selected allotment chip offset) by it. Pose scale, lift, shadow, selection anchoring, hit radius, collision, service, movement and combat are untouched; no image asset added or regenerated; build button artwork unchanged.
- Tests: `tests/unit/rescueHelicopterMapScale.test.js` (U09924–U09927), `tests/unit/unitHitTest.test.js` (U09928), E2E `tests/e2e/rescueHelicopter.test.js` (E09925) + `tests/fixtures/dev-scenarios/manifest.json` scenario alias.
- Docs: `docs/changes/2026-12-25-rescue-helicopter-map-scale.md` with matched-zoom before/after evidence (`docs/changes/assets/rescue-helicopter-map-{before,after}.webp`, generated with `sharp` from the shipped `@3x` sprites), `specs/rescue-helicopter-support.md` section, and `features/unreleased/improvements/2026-12-25-rescue-helicopter-map-scale.json`.
- Canonical ticket reconciled to IMPLEMENTED (revision 1) via `node scripts/todo.mjs apply`; validation passes.
- Independent Mac Studio browser verification: E09925 passed (6.4 s); five targeted unit assertions passed (0.612 s).

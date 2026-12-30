# Optional biome sheets and clustered ruins

Version: 0.62.0 (originally 0.56.0, renumbered on the 2026-10-17 and 2026-10-18 rebases). Follow-up to PR #688.

- Keep the seven main sprite sheets in their original order in the default registry and index.
- Offer all five dtv2 sheets as optional custom sheets in Map Settings and SSE. Do not select them automatically.
- Preserve explicit empty selections across settings reload and saved games. Empty custom mode must use the default tile, decoration and procedural-ground paths.
- Expose `ruins` in editor tags and preferred tags. Tag entire propLayout footprints whose ids contain `ruin`, plus `soil_collapsed_shed` and `universal_rubble_pile`. Preserve existing tags and exclude adobe huts.
- Prepare 2–4 deterministic cluster centers on eligible land, scaled by map area. Use radius 8 and minimum anchor distance 4. Match the biome and keep full footprints within one biome. Other decoration selection keeps its existing intervals.
- Seed ruin sampling from the map seed. Sampling and catalog filtering happen at layout preparation, outside the frame loop.

## Validation

Run `npm run test:unit`, `npm run lint:fix:changed`, `npm run lint`, and `npm run test:e2e -- tests/e2e/emptyCustomSheets.test.js --project=chromium --reporter=line`.

Unit coverage checks default registry/index equality, restored storage eligibility, optional sheets, clustering, repeatability, minimum spacing, empty selection tile/decoration parity, and renderer procedural-water choices for both checkbox states.

The renderer change reads the prepared active-mode boolean once per frame, rather than the settings intent. This is constant work at 75 calls/second, independent of entity count and DPR, with no new raster work, state allocation, resizing or draw calls. Layout sampling runs only when preparing a new layout.

Qualifying-hardware performance acceptance remains outstanding: this sandbox cannot bind a development-server port (`listen EPERM`), and cannot certify 75 presented FPS. Before acceptance, follow `performance_improvement.md`: compare cold traversal, repeated full-map scrolling, selected layered units, firing, movement and procedural water at realistic entity counts and unchanged fidelity. Record backend/DPR, FPS, p95/p99/max frame times, missed 13.333 ms deadlines, CPU update/render time, GPU time where available and memory/GC evidence.

Sandbox results (2026-10-16): `npm run lint:fix:changed` and `npm run lint` passed. `npm run test:unit -- --maxWorkers=2` passed all 5,035 tests in 279 files (118.89 seconds). An earlier unrestricted run hit an unrelated flow-field setup timeout; the bounded-worker run required no weakened assertions or increased timeouts. The E2E command could not start its Vite server; a direct `npm run dev -- --host 127.0.0.1` confirmed `listen EPERM: operation not permitted 127.0.0.1:5173`. No live benchmark metrics or canvas-pixel equivalence are claimed.

## Strict snow placement (0.62.0)
- On snow tiles only vegetation with an explicit `snow` tag is placed. Universal groups tagged as vegetation (`VEGETATION_TAGS` in `decorationLayout.js`) never enter the snow pools; universal non-vegetation props still do.
- The organic fallback details (summer vegetation) are never drawn on snow tiles.
- Any additional bundled `dtv<N>_<name>.webp` + `.json` pair is registered as an optional sheet automatically (for example a snow-tagged winter vegetation sheet).
- `dtv3_winter` (lossless WebP + JSON, 6x8 @ 64 px) is the first snow vegetation sheet: 2x2 bare trees and 1x1 pines (impassable), 1x1 shrubs, tufts and reeds (passable). Tags are limited to `decorative`, `snow`, `passable`/`impassable` and `group_N`. It is optional, off by default and absent from `index.json`.

Audit evidence: [Qwen batch 9](../docs/spec-audit-qwen-batch9.md) rows 16–18 sampled ruin clustering, strict snow placement and sheet availability against `src/rendering/decorationLayout.js`, `src/ui/spriteSheetRegistry.js`, U01201 and U04084–U04089 at commit `f4302bc6dd6bc25ddb573f0d83dee5eee3affcf4`. Status: partial for clustering/snow placement; spec-gap for sheet availability — ruin determinism, biome matching and minimum spacing are asserted (source only); the snow-placement bodies were not inspected; the concrete radius/minimum-distance defaults are not asserted; the optional-dtv2 and bundled-`dtv3_winter` availability clauses are superseded by the registry's retired-sheet list (recorded; prose not rewritten). The qualifying-hardware performance acceptance remains outstanding per this spec. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report. Independent review: The retired-sheet registry contradicts the described bundled availability.

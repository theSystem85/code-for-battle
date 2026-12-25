# One-pixel black terrain page seam fix

- [x] **Harden cached terrain page boundaries against black one-pixel lines** — native-resolution trailing edge bleed, verified with focused pixel tests. [ ] Owner reproduction confirmation pending.

TODO: #1417 `BUG-49a6d11da6814285a1da05031574f83e`.

## Problem

The owner reported one-pixel black horizontal/vertical lines along cached terrain-page boundaries on ordinary grass and beach/road maps (vertical lines exactly 512 px apart, one 16-tile chunk), worst on load/reload and intermittent while scrolling. Ground pages carry a transparent padding ring; the flat fallback tile art keeps its own one-pixel overlap, but prepared organic/textured ground fills tiles at exactly `TILE_SIZE`, so two pages meet only at their exact content boundary. Any subpixel rounding of a page draw in a real browser (fractional camera, DPR, GPU page rects) can then leave a one-pixel band of uncovered black background.

## Fix

`MapRenderer.bleedTerrainPageEdges` runs once per page bake (never per frame) in `updateChunkCache`: it duplicates the outermost opaque ground column/row into the first right/bottom padding column/row with native-resolution `drawImage` self-copy (right column first so the corner is covered). No synchronous pixel readback. Left/top padding stays transparent, so a page never paints over its neighbour's content and the decoration pass still composites above every ground page. In the covered case the neighbouring page's opaque content is drawn over the bleed, so ordinary pixels are unchanged: no jitter, no resampling, no masking, no resolution/quality change, and no simulation/gameplay/network/asset impact.

## Evidence

- Unit: U11280–U11283 in `tests/unit/terrainPageSeamBleed.test.js` — the padding/bleed contract at DPR 1 and 2, ordinary-compositing neutrality (the street column still decides the boundary pixel), and full boundary coverage under hostile per-page texel rounding, with a control proving the unbled raster fails the same composite.
- Full suites: `npm run test:unit` (515 files, 6772 tests) passed; related rendering suites (`mapRendererTerrainCache`, `staticTerrainGpuPages`, `terrainWarmQueue`, `staticPagePreparation`, `rendering`, `rendererLayering`) passed (83 tests with the new file).
- Lint: `npm run lint` clean (6871 test declarations, IDs unique). `node scripts/todo.mjs validate`: 1416 records valid.
- Reproduction: a Node scratch harness (node-canvas, not committed) with 25 tests over synthetic neutral terrain — CPU render path plus GLSL-equivalent page compositing at DPR 1–3, fractional scroll, large world coordinates and reload simulation — could not force the black gap without a real browser. The diagnosis is code-based and the fix is a generic hardening.

## Parent browser review (2026-12-26)

- The original readback-based candidate repeatedly failed the real Chromium terrain edit pixel-parity test E00083 on a clean baseline that passed. Replaced readback with native-resolution source-over self-copy, preserving transparent padding and existing overlaps. No asynchronous GPU-to-CPU readback or per-frame work.
- Four actual Chrome tests passed on the Mac Studio: E00083 (terrain edit parity), E00251 WebGL and WebGPU (native-DPR raster parity), E11280 (40 ordinary terrain coverage combinations across DPR 1/1.5/2/2.5/3, fractional scroll and page rebuild). No transparent pixels in E11280.
- Focused cache and bleed tests passed (30 tests), lint and unique ID check passed. The screenshot-specific intermittent symptom has not been independently reproduced on the actual owner map, so keep owner verification pending. No performance benchmark was performed.
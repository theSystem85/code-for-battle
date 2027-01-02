# Sulfur crystal sprite rendering and atlas budget

- **Started (UTC, measured from session record):** 2027-01-01T22:22:39Z
- **Ended (UTC, measured at wrap-up):** 2027-01-01T22:40:30Z
- **Elapsed wall duration (approximate):** 18 minutes
- **Active coding vs waits:** all work ran sequentially in one session; no parallel tasks; test runs (unit suite ~4 min, build ~1 min) are included in the elapsed time
- **Harness:** pi coding agent
- **Model:** Qwen4 35B-A3B (Splash), exact id `unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M`, reasoning level high
- **Token counts:** unavailable in this harness
- **Quota:** unavailable in this harness

## Task

`fix(render): draw sulfur fields with the yellow crystal sprites` — a three-part task tracked as TODO `BUG-c3687811b4874f8d9e793c70646b5efd`.

- **Part A (rendering):** sulfur tiles must render with the existing yellow-tagged cells of the crystal sprite sheet, varied per tile and density-aware exactly like ore, in every render path ore uses, with a colour-matched yellow glow and the flat-colour fill only as a fallback when the sheet is unavailable.
- **Part B (atlas):** the prepared gameplay atlas build filtered crystal groups down to `ore`/`red` tags, so the 16 existing yellow cells never reached the game and sulfur always fell back. Include the yellow cells in the filter (no new artwork), regenerate the prepared atlas, keep ore/red selection unchanged, and test against the real prepared atlas JSON.
- **Part C (iPhone memory budget):** with 48 sprites the decoded final crystal atlas would grow to 836,352 bytes, above the 600,000-byte limit asserted by E2E E00316 (the limit itself must not change). Owner decision: shrink all crystal sprites evenly in the atlas build step so all 48 fit under 600,000 bytes decoded with a target of at most 580,000, keeping the on-map drawn size identical and checking the coarse tier.

## Implementation notes

- `src/rendering/mapRenderer.js`: `getResourceSprite` gained a sulfur branch selecting `['yellow', 'density_N']` cells; `drawSulfurOverlay` now mirrors `drawOreOverlay` (sprite via `drawIntegratedTileImage`, flat fill as fallback) and all three call sites (resource overlays, SOT second pass, oil mask) pass tile coordinates. Sulfur tiles join the prepared-terrain sprite prefetch, and sulfur receives `drawCrystalGlow` in the two live paths, matching ore ordering. Harvested tiles (`tile.sulfur = false`) render nothing, the same way depleted ore does; the resource mutation domain already tracks `sulfur`/`sulfurDensity`.
- `src/rendering/crystalGlow.js`: added `sulfur: '#f4e04d'` to `CRYSTAL_GLOW_COLORS`, so the existing glow/sparkle pipeline gives sulfur a yellow glow matched to the crystal art.
- `scripts/lib/mapSpriteBuild/build.mjs`: the crystal filter now includes `yellow`; a per-sheet `SHEET_CELL_SCALES` entry prepares `crystals_q90_1024x1024` at 80 % backing resolution (50 px final cells, 25 px coarse cells). Resizing now triggers whenever the target size differs from the source cell, so the full-resolution fast path is untouched for other sheets. `drawIntegratedTileImage` scales each cell to `TILE_SIZE + 1` at draw time, so the on-map drawn size is unchanged and no sprite was dropped.
- Regenerated atlases: final page 1296×108 = 559,872 decoded bytes (under the 580,000 target and the 600,000 E00316 limit), coarse page 1392×29 = 161,472 decoded bytes. The manifest keeps 48 sprites (16 ore + 16 red + 16 yellow); the 32 existing ore/red sprites keep their ids, tags and relative order (verified against the previous manifest). Only the crystal files and `catalog.json` changed in `public/images/prepared-map-sprites/`; the rebuild was proven byte-reproducible before the change.
- Minimap untouched: it never drew sulfur and keeps its ore-only resource layer.

## Verification

- New unit tests U12008–U12013 (yellow-tagged selection with per-tile variation, sprite draw + harvest no-op, flat-fill fallback, real atlas contents 16/16/16 with yellow densities 1–5, decoded budget < 600,000 and ≤ 580,000 for both tiers, selection against the real prepared atlas): all pass. `node scripts/test-ids.mjs check`: 7635 declarations, all IDs present and unique.
- `npm run lint`: clean (ESLint + test-ID check).
- `npm run test:unit`: 7338 passed, 13 failed. The same failures reproduce on a clean tree without these changes (verified by stashing): enemyPowerDisplay U01382/U01383, inputHandler U02128, oilTrails U09872, quadcopterBattery U07934, terrainWarmQueue, advancedResearchBuildings U07335, the gameLoop suite load error, and defaultDtvPlacementCoverage U01221 (dtv5_city_snow_medium placement, unrelated to crystals).
- `npm run test:integration`: 86 passed.
- `npm run build:map-sprite-tiers` and `npm run check:map-sprite-tiers`: pass; `npm run build`: passes (prepared sprites verified inside the production build).
- `node scripts/todo.mjs validate`: 1473 records valid.
- E2E E00316 (`tests/e2e/iphoneTerrainStartup.test.js`, decoded crystal atlas < 600,000 bytes) could not run here: this environment has no browser. **The reviewer must run E00316** (and the smoke suite) on a machine with Chromium; the decoded size was verified offline as 1296×108×4 = 559,872 bytes.
- GPU / 60 FPS acceptance: pending. No hardware GPU or browser is available in this environment; per the performance gate this is left for Patrick on `dev` or a deploy preview. The sulfur overlay swaps two `fillRect` calls for one `drawImage` plus one glow blit when glow is enabled, which is in the same cost class as the existing ore path.
- Dev deploy verification: pending until the change lands on `dev`.

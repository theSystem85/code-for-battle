# Terraced, directional cliff terrain

## Request and visual diagnosis

The supplied first screenshot repeats a complete narrow ridge inside every rock cell. Thick clusters consequently look like parallel fences. The second screenshot instead shows a single elevated landmass, perimeter faces, and higher nested terraces in broad regions. Implement that topology with generated rock artwork, at least five variations per piece, transparent biome blending, and a single quality-85 WebP atlas with the existing JSON sprite-sheet schema.

## Implementation

`cliffTerrain.js` computes a capped Chebyshev distance to non-rock terrain with two linear sweeps over a chunk-local padded patch. Contours at distances 1, 3 and 5 produce up to three visual elevation levels as formations widen. Tile types, pathfinding, occupancy, collision, save formats, and minimap data are never changed. This is visual elevation, not gameplay elevation or a traversable plateau system.

Marching squares connects tile centres. NW/NE/SE/SW are bits 1/2/4/8. All 16 masks are represented, including the two diagonal saddle cases. Masks 0 and 15 have no face; the 14 boundary cases have eight stone-pattern and palette variants each. Reversed masks reverse the high/low side. Corners curve through common boundary midpoints with matching tangents. Only plateau-qualified rock participates in this topology; isolated and narrow rocks use boulders.

The offline compiler curves and textures the generated rock material, varies internal fracture patterns, and fixes common endpoint texture strips. Upper-left lighting makes west/north rims shallower and brighter, and east/south faces taller and darker. Baked translucent contact/cast shadows fall on the lower side, strongly toward the right and bottom. Clear plateau interiors reveal the underlying terrain material, including integrated biome textures; no grass-colored mat is baked into the stone art. Additional sparse transparent plateau details break up large tops.

The runtime selects deterministic variants by coordinate and terrace level. It paints terraces from low to high during chunk baking, with no faces on solid interiors. The current terrain material supplies plateau ground. Existing artwork remains the load-failure fallback.

### Plateau eligibility and tile ownership

A rock formation must contain a solid 3x3 rock footprint before it can render as a plateau. The qualifying core expands by one tile only through existing rock cells, so the complete minimum footprint owns its perimeter. Every non-plateau formation, including long cardinal chains, diagonal fragments, bends, pairs, and isolated rocks, uses ordinary boulders. This classification is visual and does not alter tile types.

The renderer derives every face from qualifying rock topology while allowing the irregular rim, debris, and alpha shadow fringe to blend onto immediately adjacent low terrain. Plateau ground details remain clipped to qualifying rock-tile rectangles. One deterministic tile in ten receives one of five transparent crack-and-stone overlays on its biome ground. These details render at twice the tile footprint so fractures span neighboring plateau tiles, while the complete pass remains clipped to the qualifying plateau mask and cannot spill onto lower ground. Details are painted before cliff faces, so they belong only to the plateau top material (such as snow) and cannot cover cliff-wall texture. Non-qualifying rock tiles receive one of the existing six boulder sprites.

Generated rock lines now have a minimum requested thickness of three tiles, with broader lines at higher rock percentages. This makes plateau-capable 3x3 areas a normal output of map generation. Later water, roads, and protected base clearing may carve those formations without leaving stale visual eligibility because classification reads the final map grid during chunk baking.

## Assets and reproducibility

- `public/images/terrain/terraced-cliffs.webp`: the single runtime sprite sheet, 4096x5376 pixels. Its top section contains 17 columns by eight rows of 160px short cells, the middle packs 128 variable-size macro sprites, and the final section contains eight rows of 16 224px tall contour cells. At the game's 32px tiles this provides 2x source sampling for DPR 2.
- `public/images/terrain/terraced-cliffs.json`: schemaVersion 3, alpha blend mode, exact source rectangles, rock/cliff tags, eight variants, corner-bit layout, contour definitions, all macro rectangles, and all tall contour rectangles. The runtime reads matching fixed layout constants to avoid an extra metadata request; tests cover the dimensions and coordinates.
- `assets-src/terrain/terraced-cliffs.webp`: quality-85 WebP source sheet. Generated row orientations were not sufficiently dependable for direct tiling, so the compiler uses solid frontal stone samples and deterministic directional geometry to guarantee topology and lighting.
- `source/plateau-details.webp`: five generated transparent crack/chip patterns. `source/terraced-cliffs-canyon.webp` supplies the new warm and canyon material families. `source/terraced-cliffs-prompts.md` records all complete generation prompts.
- `scripts/build-terraced-cliffs.mjs`: offline Sharp compiler; rebuild with `node scripts/build-terraced-cliffs.mjs`. No API key needed to rebuild. WebP `quality: 85` means the encoder quality setting, not an 85% reduction in bytes. Alpha uses `alphaQuality: 100`.

## Performance gate and invalidation

Frequency identified before implementation: distance transforms, variant selection, and contour drawing execute only on chunk creation/invalidation. With a typical 16x16 chunk plus overlap, this is a bounded patch of approximately 30x30 cells, two distance sweeps, then three contour passes; it does not multiply by unit count. Cached rendering still blits approximately nine visible chunks per frame. At 60 FPS that is approximately 540 cached blits/second; a 1440x1000 viewport at DPR 2 has 5.76 million backing pixels/frame. No new full-screen alpha pass, runtime shadow/filter, or per-entity allocation is introduced.

A seven-cell topology-signature halo includes deepest-terrace dependencies and overlapping sprites. Existing neighboring-chunk dirty invalidation covers this distance because it is smaller than a 16-cell chunk. The depth array is allocated once per bake, never in a cached-frame or entity loop. No persistent per-grid mutable elevation cache can become stale after edits.

## Validation

Commands:

```sh
npm run test:unit
npm run lint:fix:changed
CLIFF_BENCHMARK=1 CLIFF_BASELINE_FPS=60 TERRAIN_BENCHMARK=1 TERRAIN_BASELINE_FPS=38.93 npx playwright test tests/e2e/terracedCliffs.test.js tests/e2e/organicTerrain.test.js --workers=1 --reporter=line
npm run build
```

The focused benchmark uses an isolated live page to avoid rendering a second game canvas underneath the test scene: 100x100 cells, 6,153 rock cells, 1440x1000 viewport, DPR 2, 240 frames, scrolling 4px/2px each frame, first 30 frames excluded. Baseline: 60.00 FPS, 4.83ms mean terrain render CPU, 6ms maximum, zero frames over 34ms, reported heap samples 18.41MiB. Browser heap reporting is coarse; identical samples are not proof that no GC occurred.

The independent existing combat benchmark uses seed 4, 100x100 terrain, four parties, approximately 35 units/83 buildings, firing effects and 300 smoke particles, scrolling, and DPR 2. Baseline: 38.93 FPS, 2.78ms update, 7.00ms render, 5.77ms terrain, 61.04MiB ending heap, four slow CPU-work frames. This headless combat baseline already misses 60 FPS; the focused terrain budget is 60 FPS and the existing combat test enforces its established 30 FPS floor plus no more than 20% regression. Physical device performance is not inferred from headless Chromium.

Final results are recorded below after visual refinement.


## Final measured results (2026-09-12, Chromium 145)

- Dense cliffs: 60.00 -> 59.99 FPS; mean terrain render 4.83 -> 4.73ms; max 6.00 -> 5.20ms; zero frames over 34ms in both runs; coarse heap samples 18.41MiB in both runs. The isolated terrain scene has no simulation update workload.
- Combat: 38.93 -> 37.48 FPS (3.7% decrease); update 2.78 -> 2.87ms; render 7.00 -> 7.93ms; terrain 5.77 -> 6.74ms; ending heap 61.04 -> 54.17MiB; four slow CPU-work frames in both runs. No direct tile passes, nine cached chunk hits at the final sample. These single-run headless measurements establish the regression gate, not device-independent timing or absence of GC.
- A run overlapping the full unit suite was discarded because CPU contention contaminated combat timing. The final comparisons ran with no concurrent build or unit suite.
- 160 unit files / 3,883 tests passed. Six browser tests passed, including byte-for-byte direct/chunk RGBA equivalence before and after a deep-terrace boundary edit, all 15 nonempty artwork types having five distinct variants, alpha coverage, water compatibility, and both performance gates.
- Required changed-file lint, production build, and `git diff --check` passed. Build emitted the existing large-bundle advisory. Build-generated version metadata was restored to avoid unrelated changes.
- Final preview: `assets/terraced-cliffs-preview.webp`. Artwork follows the reference's plateau/terrace structure; it is not a pixel reproduction of the supplied image.

## Rock-tile ownership follow-up (2026-09-13)

- A solid 3x3 footprint now gates plateau rendering; thinner rock formations use the six ordinary boulder variants.
- One chunk-local clipping path contains faces, rims, shadows, and top decals within plateau-eligible rock tiles. A browser pixel test renders a 3x3 plateau onto transparency and confirms zero alpha on every land tile while confirming detail pixels on the centre top tile.
- Generated plateau tops now receive one of five coordinate-stable crack/stone overlays on every eligible tile.
- Procedural rock lines now request at least three tiles of thickness. Unit coverage verifies the seeded 100x100 generator retains at least one solid 3x3 rock footprint after water, roads, and base protection are applied.
- Final focused result: 60.00 FPS, 4.38ms mean terrain render, 5.10ms maximum, zero frames over 34ms, and coarse heap samples of 18.41MiB. The previous implementation measured 59.99 FPS and 4.73ms in the same test.
- Final combat result: 34.90 FPS, 3.59ms update, 8.05ms render, 6.55ms terrain, 57.51MiB ending heap, and five slow CPU-work frames. This variable combat scene remains above its 30 FPS fixed floor and above the 80% regression threshold against the previous 37.48 FPS run.
- Required verification passed: 160 unit files / 3,886 tests, seven Chromium tests, changed-file lint, production build, and `git diff --check`. The build retained its existing large-bundle advisory.

## Full-depth edges and narrow escarpments (superseded)

The supplied follow-up screenshot showed that the outside north/west contour was nearly truncated while interior south/east faces retained their height. The compiler's minimum source-face depth was only four pixels before the runtime's 0.5 scale, and most wall pixels extended toward the low tile where rock ownership clipping removed them. Every direction now starts at 16 source pixels; lower/right directional terms add up to 46 more. The complete wall body extends into the contour's high-ground rock footprint, while its shadow remains on the low side. Upper and rear edges remain brighter and shallower than front faces, but they keep a clearly readable rock wall after clipping.

An intermediate implementation promoted long cardinal chains without a 3x3 footprint into one-sided escarpments. The current plateau-only rule supersedes that behavior: all such chains render as boulders and receive no cliff face or plateau-top decal.

At five-percent rock coverage, generated lines can now vary between three and five tiles wide rather than remaining fixed at three. Higher settings continue to increase the maximum. This produces a mix of boulder formations, complete plateaus, broader faces, and nested terraces while retaining the requested terrain percentage as the generation stopping target.

### Follow-up verification (2026-09-13)

- Dense cliffs: 60.00 FPS baseline -> 60.00 FPS; mean render 5.49 -> 5.53ms; maximum 5.80 -> 5.90ms; zero frames over 34ms in both runs. Eight sampled heap readings stayed at 18.41MiB, so the benchmark observed no heap growth or collection sawtooth.
- Combat: 39.62 FPS baseline -> 36.15 FPS (8.8% decrease, within the 20% gate); final update 2.80ms, render 8.11ms, terrain 6.95ms, ending heap 64.85MiB, and five slow CPU-work frames. The scenario retained 12 cached chunk hits and zero direct tile passes at its final sample.
- 160 unit files / 3,887 tests passed. Eight Chromium tests passed, including rock-only alpha ownership, broad north-face atlas coverage, five distinct variants for every nonempty topology, one-sided narrow escarpments, and both performance gates.
- Changed-file lint, the production build, and `git diff --check` passed. The build emitted its existing large-chunk and mixed static/dynamic import advisories; generated version metadata was restored after verification.

## Organic silhouettes and macro cliff blocks

The renderer preserves the generated sprites' irregular transparent perimeter instead of cutting outer faces against rectangular tile clips. Logical rock topology remains the source of every cliff, but faces and their soft fringe may overlap the immediately adjacent low biome as part of the cliff sprite. Plateau top decals remain contained to rock ground.

The atlas includes two-tile-thick macro cliff blocks with 1x2, 2x2, 3x2, 4x2, 2x1, 2x3, and 2x4 image footprints. Each block is selected only on a qualifying plateau contour when the matching rock support exists and is reserved once during chunk baking. Outer plateau edges use the full-depth silhouette; inner terrace steps use the same broad artwork at their short perspective depth. Eight deterministic material variants span gray limestone, taupe, ochre, muted rust, and layered red/brown canyon palettes. Generation seeds 35 percent of requested rock coverage with four-grid-aligned 2x2/2x3/2x4 stamps, then joins and broadens them with the existing continuous terrain lines; only resulting areas with a solid 3x3 footprint qualify visually as plateaus.

### Macro-cliff verification (2026-09-14)

- The original macro pass produced a 3600x3584 transparent WebP at encoder quality 85 with 112 short contour faces, eight plateau-detail cells, and 96 macro faces. The current schema-version-3 atlas extends that result with the tall contour pool described below.
- The browser preview includes a dedicated compact plateau and broad runs using continuous silhouettes. Adjacent-biome alpha tests confirm that the irregular rim/fringe crosses only into the immediate neighboring tile; distant land stays untouched and plateau-ground decals remain on rock.
- Direct rendering and four cached 16x16 chunks are byte-identical across every RGBA channel before and after an edited deep-terrace boundary. Macro and contour placement uses deterministic source rectangles and integer-aligned destinations at the standard 32-pixel tile size.
- Dense cliffs measured 57.82 FPS against 60.00 FPS baseline (3.6% decrease), 3.83ms mean render time, 4.80ms maximum, five frames over 34ms, and flat 18.41MiB heap samples. Combat measured 32.23 FPS against 36.15 FPS baseline (10.8% decrease), 3.90ms update, 9.05ms render, 7.43ms terrain, 61.04MiB ending heap, and seven slow CPU-work frames. Both remain inside the 20% regression gate and the project fixed floors.

## Plateau-only cliffs, perspective and height continuity

Cliff art is now exclusive to a qualifying plateau with a solid 3x3 rock footprint. Cardinal or diagonal lines, bends, pairs, and isolated rocks that cannot contain that footprint use the ordinary six-boulder pool. The former narrow-chain escarpment promotion was removed, including its cliff faces and plateau-top decals.

The atlas has separate short and tall contour pools. Every outer boundary of every qualifying plateau uses the two-tile height class, including corners and irregular segments; its straight 1-4-cell runs use the matching macro pool at full depth. Spatially separate nested terrace contours use the same macro material at short perspective depth, retaining short contour sprites only for corners and topology transitions. Height is selected from the complete contour level rather than per sprite, preventing a tall run from joining a short face.

Camera perspective is baked into both pools and the macros. A south-facing wall exposes the largest and darkest rock face, north-facing rock collapses into a bright self-occluded rim, and east/west faces use intermediate depth with upper-left directional light. Curved tall faces sample strata in screen space so bends keep layered vertical rock structure instead of radial texture fans.

Palette choice uses deterministic 256-tile irregular Voronoi geology regions. All terrace levels at a coordinate share the exact material variant. This replaces 16x16 square palette blocks, making gray, ochre, rust and canyon-red families occur in broad coherent clusters with far fewer changes along a connected cliff line.

The schema-version-3 sprite sheet is 4096x5376 pixels. It retains 112 short contour faces, eight top-detail cells and 112 visible tall contour faces plus the empty masks for each material. Its macro pool contains 128 faces: four directions × four lengths × eight materials. The runtime still performs only bounded work while baking or invalidating terrain chunks; no per-unit or simulation-tick work was added.

### Plateau-only verification (2026-09-14)

- 160 unit files / 3,893 tests passed. Focused tests cover 3x3 plateau eligibility, boulder-only cardinal, diagonal, and L-shaped clusters, complete outer height-class continuity, separate short inner tiers, tall atlas coordinates, and broad geology stability.
- Eight Chromium tests passed, including byte-identical direct/chunk rasterization, boulder-only narrow formations, short/macro/tall variant hashes, rock-contained plateau details, alpha fringe bounds, and directional opacity showing the south face at more than twice the north face.
- Dense cliffs measured 58.92 FPS against the 57.82 FPS pre-change baseline, with 5.29ms mean render, 5.80ms maximum, four slow frames, and eight flat 18.41MiB heap samples. Combat measured 40.11 FPS against the 32.23 FPS pre-change baseline, with 2.47ms update, 7.66ms render, 6.48ms terrain, 64.85MiB ending heap, and three slow CPU-work frames. Both clear the fixed budget and 20% regression gate.

## Unified non-condensed straight cliffs

Every straight cardinal cliff segment now uses the broad macro construction that previously appeared only on aligned runs of two to four cells. The atlas adds one-cell remainder blocks in all four directions and all eight materials. Runtime grouping partitions world coordinates into deterministic four-cell slots, choosing the longest available 1-4-cell block without crossing a slot boundary. This gives neighboring chunks the same source rectangles while eliminating the narrow per-cell straight fallback that caused dense repeated columns.

Macro claims are allocated for every visible terrace level. Outer tall walls draw the macro at full perspective depth; inner terrace steps draw the same material and spacing at their short depth. Specialized contour cells remain only for curves, diagonal saddles, corners, and topology transitions where a straight block does not apply.

### Unified-cliff verification (2026-09-14)

- 160 unit files / 3,894 tests passed. Focused coverage checks all 128 macro rectangles, unaligned one-cell remainders, and the absence of condensed straight-cell draws across every terrace level.
- Eight Chromium tests passed, including byte-identical direct/chunk RGBA output, all eight variants for every 1-4-cell macro topology, alpha ownership, boulder-only narrow rocks, and both DPR-2 performance scenes.
- Dense cliffs measured 58.92 FPS against the 58.92 FPS baseline, with 5.46ms mean render, 6.10ms maximum, five slow frames, and eight flat 18.41MiB heap samples. Combat measured 39.37 FPS against the 40.11 FPS baseline, with 2.62ms update, 7.93ms render, 6.72ms terrain, 68.86MiB ending heap, and four slow CPU-work frames. The 1.8% combat decrease and effectively unchanged dense result remain comfortably inside the 20% gate.
- Required verification passed: 160 unit files / 3,894 tests, eight Chromium rendering and performance tests, changed-file lint, production build, and `git diff --check`. The build retained its existing large-chunk and mixed-import advisories; generated version metadata was restored afterward.

## Coastal plateau biome ownership follow-up (2026-09-15)

Snow-enabled plateau ground now covers every rock tile that belongs to a solid 3x3 footprint, including the north and west-facing surface edges that previously retained the lower biome texture. Rock-owned shoreline transitions treat the rock as transparent terrain over its underlying sand, so a snow plateau still receives a sand coastline at adjacent water tiles. The derived shoreline source is included in save/load state and chunk signatures.

Focused coverage verifies all 25 tiles of a 5x5 plateau, rock-owned sand SOT selection, and the browser-rendered north-edge scenario. No gameplay rock types, passability, occupancy, or cliff elevation data are changed.

## Cliff texture density follow-up (2026-09-15)

Directional cliff faces are normalized toward the preferred south-facing horizontal macro texture density. The compiler keeps the same topology masks and material variants while avoiding compressed wall bodies for north/east/west and corner faces. Runtime draw rectangles and short-macro perspective scaling remain unchanged, so this visual correction does not alter gameplay geometry or cache behavior.

## Diagonal texture density and north perspective follow-up (2026-09-15)

Diagonal contour faces sample their rock material along the contour path rather than repeating a screen-space X strip at every tile. Directional depth is now interpolated from the south-facing reference: north-facing faces are shorter, side faces are intermediate, and diagonal north-facing faces retain the shorter projected depth.

## Transition layer ordering (2026-09-15)

Organic shoreline transition tiles are drawn immediately after water/base terrain and before cliffs, rock artwork, decorations, and tile decals. Buildings and units remain later renderer passes. The same ordering is used when the GPU supplies the base terrain and the CPU renders remaining overlays.

## South-facing cliff shadow follow-up (2026-09-15)

Cliff cast shadows are ground-only artwork. The compiler now omits shadows on the north-facing side, including the opposite north horizontal macro face (mask 12), and omits cast shadows from east/west macro faces. South-facing horizontal cliffs (mask 3) use a 44px source shadow instead of 22px, while curved/diagonal contours scale their shadow length from the positive south-facing normal up to 30px. This enlarges the shadow visible on the ground before south-facing cliffs without changing gameplay geometry, terrain ownership, cache behavior, or runtime draw count.

The atlas must be rebuilt after changing these baked values:

```sh
node scripts/build-terraced-cliffs.mjs
```

## 2026-12-16 · IMP-18cc3a34151f4a6b8861ccb947089972 · layered rock pilot

The former compiler cross-faded every strip to stone variant zero at its ends. In light geology that introduced regular dark bars. Sample two overlapping windows of the same stone instead. Stabilize the last texels, bend the material on corners, and bake folded bedding and a narrow, highlighted joint into straight faces. Keep the existing silhouette, orientation and shadow conventions for each atlas piece. The runtime varies strip boundaries, so individual outlines along a long run can change.

Partition straight runs in world space into eleven-cell bands containing two four-cell strips and one three-cell strip. The cross coordinate, level and face choose the short strip. Partial bands and corners still check the original masks, depth and underlying rock. Maximum length stays four. No tile, occupancy, path, save, water or elevation changes. Biome-specific foot and rim details are still open.

Run `node scripts/build-terraced-cliffs.mjs` then `node scripts/measure-cliff-joins.mjs public/images/terrain/terraced-cliffs.webp`. Mean premultiplied channel jump was 1.679, maximum 45 across 10,752 samples. The WebP at quality 85 grew from 1,217,550 to 1,308,882 bytes. Dimensions remain 4096 × 5376. No new texture or per-frame pass. Run selection adds one hash per straight section during terrain baking. The fixture draw counts changed from 141 to 143 and 137 to 140 per complete bake, independent of DPR.

### Visual and performance checks

Compared Chrome canvas bakes at DPR 1 and 2 using 34 × 17 fixtures at world origins (11,7) and (37,21). Fill rock at y=2…14 and x=2+max(0,y−7)…31, remove x=19…23 above y=8, set water below y=14. Compare a whole bake to eight-tile chunks, then repeat after turning (16,9) into water. All eight final comparisons had zero differing channels. Unit U07514 covers deterministic horizontal placements across split boundaries.

Short diagnostic on Apple M5 Ultra Metal, headed Chrome, WebGPU. Serve with `npm run dev`, open `/?tutorial=0&seed=11&size=100&players=4&heavyBattle=1&battleUnits=320&benchmarkDurationMs=30000` at 1440 × 1000. Wait for the loop and WebGPU, enable the frame limiter, clear heavyBattleCamera and sample 420 consecutive animation intervals while moving the scroll offset to (10 × abs(i modulo 400 − 200), 5 × i). Compare the previous atlas and macroRunLength from 517e63b7 with this revision. Sample heap every 30 frames.

| DPR and version | p99 ms | max ms | intervals above 1000/60 | peak sampled JS heap MB |
| --- | ---: | ---: | ---: | ---: |
| 1 previous | 100.1 | 233.3 | 250 | 142.3 |
| 1 new | 18.5 | 99.9 | 253 | 135.5 |
| 2 previous | 17.6 | 116.6 | 255 | 131.2 |
| 2 new | 18.5 | 99.9 | 252 | 134.7 |

One run per configuration. Rounded 16.7 ms intervals exceed the strict threshold. Counts are not dropped-present counts. No causal speedup inferred. Stable 60 Hz presentation, repeat trials and mobile visual QA remain pending.

### Full terrain sampling

E00083 also compares the road and cliff composites in a mixed-biome map. Nearest-neighbor sampling at exact half texels gave 64,270 different channel values on the prior revision and 74,546 with the new artwork. Removing cliffs left 1,038 differences in both. Removing roads as well eliminated the mismatch. Enable linear sampling only while painting these organic layers and restore the incoming setting in a finally block. The test now compares equal before and after the edit. The table above includes this change. It does not change canvas density or the cached-page presentation filter.

## Gameplay update, December 16

The original visual-only scope above describes the first implementation. Newly generated maps now support [walkable plateau interiors and open ramps](plateau-access.md). Both rock and elevated land participate in the rendered footprint. Existing saves preserve their recorded terrain.

## Superseded short-wall experiment for #1316 (IMP-18cc3a34151f4a6b8861ccb947089972)

Preserve the playable rock footprint and all ramp openings. Fresh maps inherit their local biome on top unless plateau snow is enabled. Explicit stored choices and host settings take precedence. Outer projected depths at straight anchors are 45, 29 and 21 atlas pixels for south, side and north. Inner tiers use half depth. Both contour families use four fracture layouts per material, with texture variation fading at shared ends. Transparent chips and scree reveal the underlying biome. Choose layouts by world coordinates during chunk baking, including separate top detail choices. No extra frame pass.

### Local comparison on December 16

Chrome on Metal 3 at 1110 × 800. River enabled, four players, 120 tiles, eight ore fields and plateau snow off. Compared the previous atlas with the revised one on the same maps. After 60 warmup callbacks, pan ±220 CSS pixels horizontally for 359 intervals. These are browser callback intervals and single JS heap readings, not GPU timings or total memory.

| Seed, tile, scale | Atlas | p99 / max ms | >16.67 ms | Heap MB |
| --- | --- | --- | --- | --- |
| 301, (84,69), 1× | Previous | 15.0 / 20.6 | 3 | 84.9 |
| 301, (84,69), 1× | Revised | 14.3 / 15.2 | 0 | 88.3 |
| 17, (43,16), 2×, 25% rock | Previous | 15.0 / 16.2 | 0 | 97.2 |
| 17, (43,16), 2×, 25% rock | Revised | 15.2 / 16.4 | 0 | 97.7 |

Full-map cliff layer hashes matched after reload for both seeds. The WebP shrank from 1,308,882 to 951,154 bytes at the same decoded dimensions. E00120 with CLIFF_BENCHMARK=1 in headed Chrome measured 209 intervals, p99 13.8 ms, max 14.3 ms and zero over budget. These short runs do not establish worst-case behavior under combat or on mobile. Diagonals still follow tile contours.

## Restored cliff height for #1316

Keep the original 108 south, 92 side and 64 north atlas pixel depths at straight anchors. Use the tall wall artwork and regional material selection from 38fee097. Retain the varied top details, optional snow and benchmark readiness fix. The atlas is again 1,308,882 bytes. The earlier measurements describe the experiment. Future texture work should preserve this height and show both reference maps before replacing the faces.

Audit evidence: [Qwen batch 3](../docs/spec-audit-qwen-batch3.md) row 4 sampled the cliffTerrain topology reference, the 4096x5376 quality-85 atlas header, schemaVersion 3 and the offline compiler scripts at commit `11a71a7b8718170f87de3d69f604243d08c01ec6`; [batch 4](../docs/spec-audit-qwen-batch4.md) re-verified the cited references unchanged at `9501dfcbee05237a753df191861a0e9a4018848d`. Non-normative evidence snapshot: the row remains partial (atlas layout constants not cross-checked cell by cell; FPS figures historical; hardware acceptance pending); no tests were run for it and no manual QA is claimed.

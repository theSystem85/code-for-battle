# Terrain cache recovery

Previously loaded terrain must not be treated as a cache hit after its backing canvas loses its context. Context loss invalidates raster readiness; restoration invalidates it again and reacquires the 2D context. Until restoration, render the same base terrain directly with the existing water-layer options. Do not mark a lost context ready during background warming. Released pages must also become unrendered.

Before preparing any visible page, protect every page in the current viewport from eviction, including pages later in draw order. Keep byte budgets and normal offscreen LRU eviction.

## Hot-path audit

`renderTiles` runs once per rendered frame, independent of entity count. The added viewport pin pass performs one key/Set insertion per visible chunk, replacing insertions in the draw pass and reusing the existing Set. Context availability adds one optional native query per visible chunk and per cache update; event closures are allocated only when creating a page. No added raster overdraw on healthy frames and no change to DPR, source imagery, resolution, water animation, or visual detail. Direct fallback uses the existing tile path only while a cached context is unavailable.

## Validation

`npm run test:unit` and `npm run test` cover mocked canvas recovery and cache pressure. Focused command: `npx vitest run tests/unit/mapRendererTerrainCache.test.js` (U07003–U07005).

Validation results: `npm run lint:fix:changed`, `npm run lint`, and `npm run build` passed. The full unit run reported 353 passing files and the combined unit/integration run 355 passing files. Both runs reported six failures across two files: two terrain assertions used a transform snapshot from before the final source edits made during the long-running suites, and four existing release tests hit sandbox `spawnSync git EPERM`. After the source was committed, `npx vitest run tests/unit/mapRendererTerrainCache.test.js tests/unit/releaseScript.test.js` with subprocess permissions passed all 16 tests in both files (including all six failed cases). No assertions were weakened.

Hardware GPU acceptance is pending; no hardware GPU is exposed in this environment. GPU rendering E2E and performance benchmarks are deferred under AGENTS.md rule 14. On an iPhone and qualifying desktop GPU, scroll quickly through land, streets, and shores in both directions, revisit terrain after eviction, and verify no black gaps. Also check cold traversal, repeated full-map scrolling, selected layered units, firing effects, movement, and procedural water with realistic entity counts at unchanged settings. Record FPS, frame-time p95/p99/max, missed 13.333 ms deadlines, CPU/GPU timing, DPR/backend, and memory/GC as required by `performance_improvement.md`; require at least 75 FPS on qualifying reference hardware.

## Staging contention recovery (2026-10-28)

Incremental decoration work can retain the single-page `terrainStaging` reservation between animation frames. Foreground terrain must preempt that unpublished work before reserving staging; it must not throw, display an empty page, or keep drawing every cold page directly because staging is permanently occupied. Cancelled work releases its staging token and backing canvas. The last published decoration canvas and its resident reservation remain valid throughout replacement preparation. Only a complete replacement moves from staging to resident ownership; capacity failure leaves the last published page intact. Resident admission failure uses the existing full-quality direct terrain path without increasing byte limits. Background cache trimming protects the current viewport.

Reproduction: on current dev before this fix, start `processDecorativeWarmQueue` with a deadline permitting one tile, then call `renderTiles` with another cold chunk visible. `terrainStaging byte budget exceeded` escapes after the game canvas clear; `GameLoop.animate` does not reach its next scheduling call. U07037 reproduces this with ordinary default budgets; U07041 checks published/staged ownership and cancelled backing-store release. U07038–U07040 cover bounded resident pressure, viewport preservation, and released readiness. E00244 uses real browser 2D canvases, partial decoration preparation, camera jumps/reversals, and opaque terrain samples. It is a functional correctness test, not a GPU/performance benchmark.

Hot-path audit: admission/preemption runs on raster cache misses, once per chunk preparation rather than per entity or pixel. It scans at most the bounded 12-entry decoration queue only if staging is occupied. Cache-hit frames retain their existing draw path; published decoration detail, DPR, resolution, and animation settings are unchanged. No staging/resident budget is enlarged. Hardware 75 FPS acceptance remains pending under the protocol above.

Validation for the staging fix: `npm run lint:fix:changed`, `npm run lint`, `npm run build`, and `npm run test:integration` (86 tests) passed. The required `npm run test:unit` ran in the restricted sandbox: 358 files passed and two subprocess-based files failed five checks; all nine checks in those files then passed with subprocess/network permissions. The final `npm run test` with those permissions passed all 362 files / 5,800 tests. E00244 passed in system Chromium via `PLAYWRIGHT_SKIP_WEB_SERVER=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 npx playwright test tests/e2e/terrainCachePressure.test.js --config=/tmp/scroll-playwright.config.mjs --project=chromium --reporter=line`; that temporary config only extends the repository config to set `/usr/bin/chromium` and the absolute test directory. The normal installed-browser command is `npx playwright test tests/e2e/terrainCachePressure.test.js --project=chromium`. No GPU/performance benchmark was run.

## iOS startup and canvas resets

The battlefield overlay uses the registered canvas pixel ratio at the start of each frame. If the browser resets the 2D drawing state, ground and entities still share the GPU water layer's logical coordinate system and camera offset.

Limit a complete iOS static terrain generation to 96 MiB. Large generations use the existing world-pixel GPU terrain path when available, or the bounded terrain cache. A lost or unavailable raster context cancels the incomplete generation and releases its pages. Missing biome masks leave the base terrain visible. A failed initial GPU upload leaves the completed CPU pages available. During playback, an unavailable terrain raster triggers CPU fallback for that frame.

The transform costs one canvas state call per rendered frame, independent of entity count and DPR. The new context checks run when a page needs a raster bake, and the WebGL error check runs once per initial terrain upload. The fixed display density, textures, and animation cadence stay in effect. Physical iPhone verification and the 60 FPS hardware check remain pending. E00272 verifies terrain coverage and the full building footprint on real browser 2D canvases after a simulated backing-store reset, and U07272 verifies that failed page allocation releases the entire incomplete generation.

Verification passed with `npm run lint:fix:changed`, `npm run lint`, and `npm run build`. The four affected Vitest files passed 37 checks. Targeted Chromium passed E00272, E00244 and E00259 on the Vite server. It also passed the normal and missing-metadata startup cases of E00059 against the production build. The unrelated browser suite and hardware GPU checks are outside this verification.

## iPhone startup recovery for BUG-fd1b1fff6e614f6686711ab875adace1 and BUG-da071d657337a561dbd42af597f03459

Retry each failed terrain source once and retry the bundled crystal sheet before publishing textures. Keep sprite misses out of the tile cache. During page baking, a failed blend invalidates the page including any shoreline composite that depends on it. Recycle up to 32 canvases per iOS pool (16 on low-memory devices). Check one land pixel per prepared iOS page before publication and fall back to live drawing for a transparent or black sample. Open water can be transparent.

At 16 × 16 tiles the bake checks at most 256 tile results per page. The startup readback is one physical pixel independent of DPR or entity count. Neither runs on unchanged pages. E00316 interrupts both image requests and checks the first prepared page and crystal overlays. WebKit with iPhone 14 Pro Max emulation passed the interrupted-download scenario. Physical iPhone and hardware frame-rate acceptance remain pending.

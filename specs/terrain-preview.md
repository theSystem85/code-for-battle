# Vehicle lean and terrain drawing fixture

Related visual study FEAT-0a09eb999bf5412eae0003d7b348e245

Harvesters, ambulances and tanker trucks lean on slopes. Selecting one keeps its usual indicators. Land relief adds no live contour or change to service distance or visibility.

## Isolated test fixture

The drawing tests supply abstract radii in tiles. Pale blue denotes the baseline, mint a larger radius and orange a smaller one. Sample the land at 64 equally spaced points on the original rim. Add a quarter tile for each level the centre is above the sample and subtract a quarter for each level below. Cap the change at one tile or a quarter of the starting radius, whichever is smaller. Join the resulting points with midpoint quadratic arcs. The curve smooths abrupt tile transitions and does not trace exact tile borders. Unknown or absent samples keep the nominal radius. Under fog both visibility and discovery are required. Suppress the preview if the origin is unknown.

## Live rendering

Only the three prepared or legacy vehicle images lean, by at most 0.09 radians about their existing centre, using a local three-by-three quadratic gradient. No tilt during air transport. Shadows, selection, movement, heading data and occupancy stay unchanged. No new state, timers, simulation, AI, production, replay, network, tech tree or migration work applies. Schema stays at 30.

## Verification

Run `node_modules/.bin/vitest run tests/unit/terrainSelection.test.js tests/unit/terrainPreview.test.js tests/unit/landRelief.test.js`. Build with `CFB_LIVE_UPDATE=1 npm run build` and serve the preview on port 4179. Run `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4179 node_modules/.bin/playwright test tests/e2e/terrainPreview.test.js tests/e2e/landRelief.test.js tests/e2e/productionStartup.test.js --project=chromium --workers=1`. The neutral Chrome fixture loads the source drawing module directly and checks 360 directions, interior transparency, colours and hidden-level invariance. Startup and editor checks use the compiled game.

At 60 frames per second, 100 eligible sprites cost up to 54,000 local level reads per second. The live contour costs zero reads and strokes. DPR 2 multiplies sprite raster area by four with no extra sprite draws. Hardware acceptance remains pending. On verified hardware follow performance_improvement.md during cold and repeated scrolling with 100 eligible sprites on mixed relief and a single selected harvester.

Audit evidence: [Qwen batch 3](../docs/spec-audit-qwen-batch3.md) row 6 sampled the isolated drawing fixture, the 0.09-radian live lean clamp and schema version 30 at commit `11a71a7b8718170f87de3d69f604243d08c01ec6`; [batch 4](../docs/spec-audit-qwen-batch4.md) re-verified the cited references unchanged at `9501dfcbee05237a753df191861a0e9a4018848d`. Non-normative evidence snapshot: the row remains partial (64-point sampling/arcs and the three-image selection not traced symbol by symbol); no tests were run for it and no manual QA is claimed.

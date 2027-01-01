# Land relief

In Map Settings, choose Land flattening and apply the settings to regenerate the map. Fresh preferences start at 70%. Zero generates the most relief and 100% generates none. Highest land and Deepest land independently allow 0–10 steps, initially one each. Zero disables that direction.

Select Terrain elevation to enter paused Map Edit. Choose a square from 1×1 to 5×5 tiles. Click or drag to raise once per tile per stroke. Hold Shift or select Lower land to lower. Undo reverses the last eligible stroke. On portrait touch screens, Draw on map collapses the sidebar and exposes the floating controls.

## Map and saves

- A separate seeded stream reserves signed land before rocks, roads and waterways. Mandatory routes and shores take precedence. Clear incompatible terrain and the one-tile water margin. Dev’s fivefold woodland defaults remain 400 single trees and 50 woods.
- Elevation is independent of cliffs and passability for movement. Combined relief and terrace height affect ground combat range per `relief-combat-range.md`. Every tile of an ordinary construction footprint must have the same level. On nonzero land the eight neighbors must also match, so the perimeter facing the slope is unavailable. The brush protects structures and their margins.
- Schema 30 stores optional signed integer landLevel on map tiles and the three generation settings on gameState. Legacy Dev saves keep their existing map and default to flat generation. Dev 21 and 22 use their own migrations. Terrain-bearing saves at those versions are rejected as ambiguous. There is no cross-fork importer.
- Regeneration snapshots carry all three settings. Existing editor locks apply. No new timers, production rules, moving entities, unlocks or replay commands are introduced. Save the edited map to retain strokes. Live peer and replay behavior remains unverified.

## Rendering and acceptance

Use a continuous cubic surface with shared backing-pixel boundaries. Prepare shades during generation, load, density preparation and edits. The reuse cache holds 1024 tiles per density (4 MiB at 1× and 16 MiB at 2× excluding active map references). Each rendered map pass checks at most about 2,100 visible tiles for a 1920×1080 viewport at 32 CSS pixels per tile plus partial edges. Each shaded tile draws once, covering 4096 pixels at DPR 2, independently of entity count. The brush adds one outline. No sprite transforms are needed.

Run `node_modules/.bin/vitest run tests/unit/landRelief.test.js` for generation, migration, placement and seams. Build with `CFB_LIVE_UPDATE=1 npm run build` and serve dist on port 4179. Run `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4179 node_modules/.bin/playwright test tests/e2e/landRelief.test.js tests/e2e/productionStartup.test.js --project=chromium --workers=1` against that preview.

Hardware acceptance is pending. On verified hardware follow performance_improvement.md with 0% flattening, both limits at ten, cold and repeated traversal and the five-tile brush. No GPU measurements were made here.

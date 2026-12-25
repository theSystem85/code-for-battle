# Terrain elevation visual fixture on the actual map

- [x] **Opt-in decorative raised/recessed terrain patches on the real map** — a pure visual test fixture renders hand-authored elevation patches over ordinary terrain for local single-player review; no gameplay, simulation or state changes. Spec: [specs/terrain-elevation-visual-fixture.md](../../specs/terrain-elevation-visual-fixture.md)

TODO: #1398 `FEAT-4876a677595045ad8d7b27d0f6b36866` (primary), #1397 `FEAT-0a09eb999bf5412eae0003d7b348e245` (dependency).

The fixture builds on the isolated artwork study (`public/docs/terrain-study-20261225/`) and delivers it on the actual map behind the explicit `?terrainElevationTest` query parameter, using the deterministic fixture map (`?seed=212&size=64&players=2`). It draws one continuous signed-field overlay per patch between the terrain ground pages and the decoration pass, so roads, water, rock, buildings and decorative sprites stay in front; non-land tiles are punched out with a nine-pixel smooth feather, light comes from the upper left, and the overlay is world-anchored (never a fixed screen overlay). While another human is connected the fixture stays hidden. Baked overlays are bounded (1.25 MiB per patch, 6 MiB total) and cached per patch with topology-generation invalidation; the disabled path allocates nothing.

## Evidence

- Unit: U11250–U11263, U11266–U11267 in `tests/unit/elevationFixture.test.js`; U11264–U11265 in `tests/unit/elevationFixtureRendererHook.test.js`. Focused command: `npx vitest run tests/unit/elevationFixture.test.js tests/unit/elevationFixtureRendererHook.test.js` (18 tests included in final suite).
- Full suites: `npm run test:unit` (513 files, 6758 tests) and `npm run test:integration` (2 files, 86 tests) passed after the change.
- Browser E2E: E11250–E11254 all passed in isolated actual Chrome on the Mac Studio (48.8 s final suite). Desktop 1280 and phone 390 px, pan/culling and no-query baseline screenshots reviewed. Corrected screen-space culling and softened the transition near non-land surfaces. No 60 FPS benchmark was performed.

This is a visual test only. It does not add elevation, damage, range, cover, attack, weapons, pathfinding, collision or any simulation behavior, and it does not edit user saves. Canonical TODOs remain partial: an opt-in visual study, not game elevation or production-ready artwork.

# Terrain elevation visual fixture (actual map)

TODO: #1398 `FEAT-4876a677595045ad8d7b27d0f6b36866` (primary), #1397 `FEAT-0a09eb999bf5412eae0003d7b348e245` (dependency).

## Purpose

A purely decorative, opt-in visual fixture that shows manually authored raised and depressed patches of **ordinary terrain** on the **actual game map**, building on the isolated terrain art study at `public/docs/terrain-study-20261225/`. It is a presentation-only test harness for reviewing elevation artwork in the real map renderer. It is **not** a terrain, elevation, or gameplay feature.

The study established the shading vocabulary (soft banks, directional light from the upper left, warm/cool tints, continuous boundary fields). This fixture re-uses that vocabulary as an overlay on the live map so the art can be judged against ordinary surrounding assets, roads, buildings and decoration.

## Scope and hard guarantees

- **Opt-in only.** The fixture renders only when the URL carries the `terrainElevationTest` query parameter (same concept as the existing `civilianLaunchTest`). Without the parameter the module is inert and publishes nothing.
- **No gameplay state is read or written.** Nothing here touches simulation, elevation, occupancy, damage events, hit chance, range, cover, weapons, pathfinding, collision, or any other gameplay system. The overlay is a draw-only layer.
- **Foreground stays in front.** The overlay is composited **after** the terrain ground pages and **before** the decoration pass, and below the entity/building passes. Roads, water, rock, buildings and decorative sprites always remain above the fixture.
- **No seams or cracks.** Each patch is a single continuous signed field, so mixed tile boundaries never crack. Tiles that are not ordinary land (`street`, `water`, `rock`) are punched out of the overlay (alpha 0) with a bounded nine-pixel smooth feather on the land side, keeping the existing ground art untouched.
- **Consistent light.** Light comes from the upper left, matching the terrain study and the game's existing shadow direction, for both raised and recessed patches.
- **No fixed screen overlay.** The overlay is anchored to world coordinates and scrolls with the camera. It is not pinned to the viewport.
- **Local single-player view only.** While another human is connected (mirroring the single-player scope of `isMultiplayerActive` in `src/pwa/liveUpdate.js`, without importing that PWA module), the fixture stays hidden. There is no network, hidden data, audio, or model/service interaction.
- **Bounded and cached.** Every baked overlay canvas is capped by an explicit byte budget (1.25 MiB per patch, 6 MiB total) and cached per patch. Per-frame work is a handful of `drawImage` calls; the disabled path performs no allocation.

## Presentation seam

The existing actual-map rendering has a safely separable presentation seam: `MapRenderer.renderTiles` composites cached terrain ground pages first and then composites every decoration. The fixture inserts one call between those two passes (`drawElevationFixtureLayer`), plus equivalent calls on the direct-tile fallback path and the GPU-ground `renderSOTOverlays` path. This keeps the change additive and does not alter chunk caching, water, SOT, decoration, or any existing draw order.

## Authoring model

Patches live in `TERRAIN_ELEVATION_FIXTURE_PATCHES` (`src/rendering/elevationFixture.js`) as frozen, hand-authored literals: tile-unit center and radii, a `raised`/`recessed` kind, a bank fraction, angular boundary harmonics, and a deterministic grain seed. The authored set targets the deterministic fixture map (seed 212, 64×64, 2 players) and covers ordinary land, a road crossing, a rock-cluster boundary, a lone street tile, and the human construction-yard edge.

## Access procedure (manual review)

1. Start the app on a build that includes this commit (`npm run dev`).
2. Open `/?terrainElevationTest&seed=212&size=64&players=2` in a local single-player browser. The world generates deterministically; no user save is created or edited.
3. Pan/scroll the camera to the south-east quadrant (roughly tiles x 6–45, y 38–61). The authored patches appear over ordinary terrain; roads, the construction yard, rock clusters and decoration remain in front.
4. Light comes from the upper left. Raised patches show lit north-west banks and shadowed south-east banks; recessed patches invert that relationship and darken their floors.
5. Remove the `terrainElevationTest` parameter (or open `/?seed=212&size=64&players=2`) to confirm the map is completely unchanged.

## Verification

- Unit: `tests/unit/elevationFixture.test.js` (U11250–U11263, U11266) and `tests/unit/elevationFixtureRendererHook.test.js` (U11264–U11265) cover immutability, opt-in gating, field continuity, light direction, punch-out, determinism, cache identity/invalidation, culling, byte budgets, state non-mutation, fixture-map placement, channel ranges, import hygiene, diagnostics, and the multiplayer guard.
- Browser: `tests/e2e/terrainElevationFixture.test.js` (E11250–E11254) loads the deterministic fixture map, verifies the overlay at fixed zoom on desktop (1280×844) and phone (390×844), confirms world-anchored panning across chunk boundaries, confirms culling off-screen, and confirms inertness without the parameter. It writes screenshots for desktop and 390 px review.
- Run: `npx vitest run tests/unit/elevationFixture.test.js tests/unit/elevationFixtureRendererHook.test.js` and `npx playwright test tests/e2e/terrainElevationFixture.test.js --project=chromium`.

## Limitations

- This is a visual test fixture, not shipped elevation gameplay. It does not implement tile height, movement cost, line of sight, cover, or any tactical effect, and it is not generated by weapon or damage events.
- The parent executed all five browser tests on the Mac Studio in isolated Chrome; desktop/mobile screenshots, pan/culling and a no-query baseline were reviewed. Frame-time/60 FPS hardware acceptance was not measured.
- Canonical TODO status remains partial while this is a manually authored opt-in visual fixture, not general terrain elevation or production-ready artwork.

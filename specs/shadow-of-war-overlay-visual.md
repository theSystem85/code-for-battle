# Shadow of War overlay visual refinement (CFB-FOG-VISUAL-2612)

Cosmetic-only improvement to the main-map fog/shroud composite. Gameplay visibility semantics, exploration state, scouting, combat targeting and hidden-information gates remain unchanged.

Canonical TODO: `FEAT-d4bf66c8f9ec430ab73cf03c367cc5a4`.

## Behavior

- The map draws a cached overlay derived solely from `visibilityMap` (`discovered` / `visible`).
- Observed interior tiles stay clear at 0% overlay opacity.
- Explored-but-unobserved territory sits at about 50% opacity (`FOG_OVERLAY_ALPHA = 0.5`) with a uniform tint and no per-tile seams.
- Undiscovered territory stays fully opaque `#111111` (100%).
- Sight and shroud boundaries still feather, with plateau locking so the 0% / 50% / 100% bands stay visually dominant.
- Incremental dirty-tile baking updates only changed sight regions and the visible window. Unchanged interiors stay cached.
- The overlay rebakes when visibility hashes, replacement cells, or pending off-window dirt enter the camera.

## Non-goals

- No changes to `shadowOfWar.js`, AI fog filters, entity render culling or network sync.
- No revelation of entities that fail the existing visibility checks.

## Verification

- Unit: `tests/unit/shadowOfWarOverlay.test.js` (gradient monotonicity, 50% fog interior, cache invalidation, shroud color, opacity plateaus, incremental rebuild match).
- Browser: `tests/e2e/shadowOfWarVisual.test.js` desktop + phone screenshots and canvas pixel probes.
- CPU bake measurements on this agent VM, warmed 100×100 map, one moving sight circle, viewport window: idle overlay update ~0.04 ms; steady sight-only rebake p50 ~0.8 ms. The previous full-map rebake on `dev` measured ~35 ms p50 for the same 100×100 move.
- Hardware 60 FPS acceptance remains pending on reference GPU per `AGENTS.md` rule 14. This environment has no verified hardware GPU, so no software FPS benchmark was run.

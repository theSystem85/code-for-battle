# Shadow of War overlay visual refinement (CFB-FOG-VISUAL-2612)

Cosmetic-only improvement to the main-map fog/shroud composite. Gameplay visibility semantics, exploration state, scouting, combat targeting and hidden-information gates remain unchanged.

## Behavior

- The map draws a cached, supersampled overlay texture derived solely from `visibilityMap` (`discovered` / `visible`).
- Visible interior tiles stay clear (0% overlay opacity at the center of sight).
- Opacity feathers smoothly across roughly six screen pixels at sight boundaries.
- Explored-but-currently-hidden territory uses a uniform fog tint without per-tile seams.
- Undiscovered territory keeps the legacy `#111111` shroud, feathered where it meets discovered map.
- The overlay rebakes only when the visibility map reference or hashed `discovered` / `visible` fields change.

## Non-goals

- No changes to `shadowOfWar.js`, AI fog filters, entity render culling or network sync.
- No revelation of entities that fail the existing visibility checks.

## Verification

- Unit: `tests/unit/shadowOfWarOverlay.test.js` (gradient monotonicity, fog interior variance, cache invalidation, shroud color).
- Browser: `tests/e2e/shadowOfWarVisual.test.js` desktop + phone screenshots and canvas pixel probes.
- Hardware 60 FPS acceptance remains pending on reference GPU per `AGENTS.md` rule 14.
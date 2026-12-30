# Spec 017: Startup Map Initialization Bugfix

## Problem
On fresh load, the game can immediately show **DEFEAT** and the map appears ungenerated.

## Root Cause
`gameState.mapGrid` and `gameState.factories` are assigned to the exported module-level arrays in `src/main.js`:

- `gameState.mapGrid = mapGrid`
- `gameState.factories = factories`

Later, startup/reset code attempted to "sync" state by doing:

- `gameState.mapGrid.length = 0; gameState.mapGrid.push(...mapGrid)`
- `gameState.factories.length = 0; gameState.factories.push(...factories)`

Because these are the **same references**, clearing `gameState.mapGrid` clears `mapGrid` (and similarly for factories), wiping out the just-generated map and factories.

This leads to:
- empty `mapGrid` => map render has nothing to draw
- empty `factories` and no player buildings => `checkGameEndConditions()` marks the player defeated

## Fix
When `gameState.mapGrid` and `gameState.factories` already reference the module arrays, do **not** clear/push to sync.

Implementation:
- Remove the destructive sync blocks in `src/main.js` in:
  - `setupGameWorld()`
  - `resetGameWithNewMap()`
  - `resetGame()`
  - `regenerateMapForClient()`

## Acceptance Criteria
- On initial load, the random map is present (non-empty grid).
- The player starts with at least one factory/building.
- No immediate DEFEAT screen appears on startup.
- Multiplayer client map regeneration still produces a non-empty map.

Audit evidence: [Qwen batch 4](../docs/spec-audit-qwen-batch4.md) row 9 sampled the removed destructive sync against `src/game/gameOrchestrator.js` (`setupGameWorld`, `resetGameWithNewMap`, `resetGame`, `regenerateMapForClient`) and the startup smoke/integrated-sheets test sources at commit `9501dfcbee05237a753df191861a0e9a4018848d`. Status: partial. Open findings: the spec still attributes the logic to `src/main.js` after the module split, has no Verification section, and acceptance criteria 3-4 (no immediate DEFEAT; non-empty multiplayer regeneration) lack behavior-level test evidence; the spec was not weakened. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed.

# Ordinary service vehicle overlap

- [x] Correct stale collision positions for same-owner routine service vehicles.
- [ ] Owner verification in deployed game.

TODO #1426 `BUG-0bcfe18078a545ecb6dbbfc67882ca34` (index may change during integration).

The original frame-start position cache missed a service vehicle's new position after it moved in the current tick. The corrected narrow scope uses the existing live movement index for same-owner harvesters, ambulances, fire engines, and ordinary fuel trucks. The collision check still uses legacy geometry for every other pair, including special modes. Self-exclusion, occupancy, terrain checks, orders, route selection and existing contact response are preserved. No new gameplay mechanics.

Five deterministic unit regressions cover the already-stepped mover, an already-stepped neighbor, and three routine service crossing/passing fixtures. They require both vehicles to make progress, actually encounter each other, and stay above the previous minimum separation tolerance. Four fail on the original Dev baseline; all five pass with the correction. Automated browser/physical owner-map verification is not claimed. No hardware FPS benchmark is claimed.

## Manual test
Start a normal game with two owned service vehicles (e.g. ambulances) on an open road. Give them opposite destinations, then repeat with a crossing harvester and fuel truck. Verify they remain distinct and continue moving. Repeat after reloading the same scene.

Independent full unit suite: 522 files / 6811 tests passed. Lint and unique test IDs passed (6918 declarations); TODO validation passed (1426 records).

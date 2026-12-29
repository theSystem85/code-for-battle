# Retractable wall gates

TODO: FEAT-4f46b6f964d54549ab85d7c88c2084b2

The game provides a three-cell horizontal and vertical wall-gate variant in the building sidebar. Both use the selected concept-3 photo and the existing concrete wall tile artwork so adjacent sprites remain aligned at the original perspective. A narrow, muted yellow accent differentiates the gate. The gate sprite descends into a fixed ground slot rather than sliding laterally.

Ordinary in-game ground traffic owned by the gate's party or allied with it can pass. The game simulation determines the visual lowering progress, holds a partially lowered gate while a unit occupies its cells, and raises the gate after nearby traffic clears. Path planning can include the friendly gate while ordinary physical contact still respects its fully lowered state. Neutral/unavailable gates remain closed by default. Placement occupancy is not deleted when the gate opens. This feature adds no strategic or combat automation.

State is included in local saves and snapshots. Older states lacking gate fields default to closed. A fixed-size spatial query around each gate limits update work to nearby entities; renderer reuses prepared existing wall sprites. No measured qualifying-hardware FPS or connected multiplayer acceptance is claimed.

Manual check: place either orientation alongside concrete walls, send a friendly ordinary supply truck across, observe lowering, passage, and raising. Save/reload mid-animation and verify the same gate shapes and state. Local tests: U98410–U98411, E98410–E98411. Dev deployment pending independent release verification.

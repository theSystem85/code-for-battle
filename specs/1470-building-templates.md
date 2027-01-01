# Ordinary building templates

FEAT-37511bb9c7d647cabdae05ddf5f37108 (#1470)

## Player workflow

1. Open Buildings → Templates. Pick New template or an existing layout. Enter a unique name (1–40 trimmed characters). Add or remove rows, choose building types and enter integer X and Y offsets between −64 and 64 tiles. Positive X points right and positive Y points down. A layout has 2–16 rows. The initial pair is two Power Plants four tiles apart.
2. Save creates or replaces the selected layout, including renaming. Delete requires confirmation. Store only names, types and offsets in the browser's game settings store under `rts_building_templates_v1`. Ignore corrupt entries. Layouts are reusable across matches and reloads. Previewing a draft does not save it.
3. Preview opens on the viewport center. Click or tap a map tile to set the origin, or use the arrow keys to adjust one tile at a time. Show each actual footprint with its name. Mark blocked members with a red dashed outline and ×. Display total cost and a reason when submission is unavailable. Back returns to editing. Escape and Cancel close without purchasing.
4. Queue all checks the whole layout again at the current origin. A rejected request creates no plans, charges and queue entries. A successful request sends one ordinary map blueprint per row in order. Use Sell on queued footprints for ordinary cancellation, including the usual warning when later buildings depend on a plan.

## Construction rules

Use the shared ordinary civilian registry (Power Plant, Ore Refinery, Vehicle Factory, Vehicle Workshop, Hospital, Gas Station and Fire Department). A saved layout grants no unlocks. Require a live operational Construction Yard, manual local control, an active unpaused game, available sidebar buttons, ownership prerequisites, outstanding limits and funds covering the current total. No admission during editor, replay, transition, guest or individual placement modes. An earlier row can extend normal construction range but cannot grant a prerequisite.

Apply normal placement checks including terrain, map boundaries, center-based unit occupancy, existing buildings and existing plans. Check full rectangles against other rows, refinery borders and service exit rows. Do not mutate world state during validation. No separate debit, batch entity, timer, AI production path, network command or replay format. The existing queue owns incremental charges, pause, completion, save/load, command recording and cancellation. The UI refreshes only during preview for moving blockers and camera changes. Individual construction and the simulation render loop stay unchanged.

## Verification

U71470–U71473 cover normalization, cost, prerequisites and spatial conflicts. E71470 reuses the E09277 normal save through the Dev scenario loader. Verify the two-plant layout survives reload, identifies the occupied yard, exits without spending, queues both plants in order and cancels an individual plan.

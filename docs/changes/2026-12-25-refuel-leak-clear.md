# Refuelling clears the oil-leak status

- [x] **Clear the generic leak status on successful refuelling** (IMP-69c026f4cdcc463fbd1549c9810fba19). Ordinary gas-station service and tanker-truck service now clear an existing generic vehicle resource-leak status as soon as a successful fuel replenishment occurs; the existing full-repair clearance remains. Spec: [Oil trail arcade status](../../specs/oil-trail-arcade-status.md)

`src/game/oilTrails.js` gains the shared ordinary-service helper
`clearOilLeakOnFuelService(unit)`: it resets the same bounded leak fields the
existing full-repair clearance uses (leak flag, spill accumulator, last
occupied tile) and returns whether it cleared anything. It is called from
`src/game/gasStationLogic.js` only after an actual positive station transfer
(into the unit's `gas`, or into a tanker truck's `supplyGas`) and from
`src/game/tankerTruckLogic.js` only after an actual positive tanker transfer
(`give > 0`). A mere service request, a full tank, a unit outside the service
area, a zero-length frame or an empty tanker supply transfers nothing and
clears nothing.

The operation never restores HP, never removes or alters existing decorative
oil marks, and never alters other unit statuses (finite burn badge,
emergency-fuel flags and the rest are untouched). Leak triggers and rates are
unchanged: `observeOilLeak` still starts a leak from a damage roll and a later
damage roll can start a new leak after service clearance. No combat, weapon,
targeting, ignition, damage, pathfinding or movement code changed, and no new
persisted state was added, so saves, host snapshots, replays and the network
hash keep their existing shape.

## Verification

- Nine independent ordinary-service unit tests pass (0.449 s), using pre-seeded generic leak status on unarmed resource vehicles, silent audio test doubles, and existing decorative-mark fixtures. Station and tanker positive transfers clear the status; denied/no/zero transfers do not. HP and existing marks stay unchanged, repair clearance preserved.
- `npm run lint`, unique IDs (6686), canonical TODO validation and diff check passed. No gameplay browser or full-suite claim for this review. Manual QA pending.
- Qwen broker execution measured 02:48:50–02:59:21 CET (10m31s wall time, active compute not separately measured).

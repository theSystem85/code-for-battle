# Crew-independent ground vehicles

Tracking: FEAT-1ff7f4cea45b4e94b68f91c367c72815

## Scope and player flow

The existing Drone Factory adds a retrofit service for existing, owned, crew-bearing ground vehicles. Select one or more eligible ground vehicles and use the existing Move-In interaction on an owned Drone Factory. The selected vehicles approach and enter a deterministic queue. A factory handles one vehicle at a time, starting only when it is within the retrofit area; use five simulation seconds for an uninterrupted retrofit. A Drone Factory can have a rally point like a Vehicle Factory. On completing an online retrofit, send the unit to its rally point or to unoccupied nearby parking if none is set. Offline units do not drive away on their own and must not obstruct the entire work queue. The unit HUD and factory show the same authoritative progress. No separate credit cost is introduced for the first iteration.

After completion, use the existing AI robot badge centered at the top of the selected unit HUD in place of its four crew markers. Cross the badge out explicitly while the vehicle is offline. The vehicle remains the same unit: position, type, owner, health, ammunition and identity are preserved. When online it no longer rolls crew casualties or depends on crew roles, but ordinary damage, resource and other non-crew mechanics still apply. A vehicle already unable to drive does not gain free movement on the way to the factory.

## Capacity and lifecycle

One operational owned AI Center provides ten control slots. Additional AI Centers may be built at normal costs and power requirements, adding ten active slots each. The existing veterancy bonus does not stack. The existing veterancy bonus and factory support-assembly bonus remain intact. A retrofit does not require existing control capacity. Installation works with zero centers and beyond the current control cap; ten is the number of online vehicles per operational center, not the queue limit. Maintain a deterministic assignment without double-booking; cancel invalid or lost factory work, and release assignments on unit removal or ownership change. Factories, owners and operational status must be revalidated.

When a center is lost, keep completed upgrades installed. Deterministically reassign to available own capacity; excess completed units stay offline instead of losing the upgrade or spawning a crew. Restore control when capacity returns. Vehicles completed with no capacity cannot move, fire, or accept ordinary active orders until a slot is assigned. Notify the affected local player on an offline transition with a HUD notice and a short announcer line, coalescing affected units and repeated transitions. Show used capacity and waiting assignments on the AI Center and list assigned units using the existing contextual interaction; selection jumps to the actual in-game unit. No external AI service, new art, aircraft/ship conversion, wingman, or quadcopter production is in scope. An on-map appearance change is a separate open design task. Direct control remains with the owning player.

## Verification

- Check order eligibility, multiselect queue order, arrival, rally/fallback parking, simulation-time progress, and offline installation with zero control capacity.
- Show a matching progress indicator at the factory and unit, then the existing robot icon; no stale crew display.
- Confirm checkable decisions across replay, mid-retrofit save/load, multiplayer ownership and synchronization. Existing saves without retrofit fields load normally.
- Record the QA steps in the TODO and update the Manual and cheat sheet where relevant.

# Rescue helicopter Hospital pad alignment

Partial implementation of FEAT-24685948e7fb409f9b3ee0270f2db0ee for the unarmed medical support helicopter only. Its existing refill visit now grounds it exactly on the circular Hospital roof pad rather than on a neighboring tile. Other aircraft and general movement, service rules, and state schema are unchanged.

## Artwork and renderer evidence

The approved `public/images/map/buildings/hospital.webp` (192×192) clearly depicts a circular pad on the left upper roof, visually centered at approximately image pixel (55,43). The prepared sprite manifest has a logical extent of 96×96 and the building renderer draws the complete image into its footprint. The correct world offset is therefore (+27.5,+21.5), not (+48,+48). The helicopter's existing center convention is top-left plus half a tile. The new anchor scales with artwork footprint, assigns the center-based tile, and preserves fixed occupancy while releasing the previous movable occupancy before changing positions.

Actual E10002 game-canvas screenshots at the same camera framing and zoom, without art regeneration:

| Existing roof pad | Landed rescue helicopter |
| --- | --- |
| ![Existing Hospital roof pad](./assets/hospital-pad-20261225-before.png) | ![Rescue helicopter centered on upper-left Hospital pad](./assets/hospital-pad-20261225-landed.png) |

A different movable occupant causes a wait rather than overlap; invalid/non-operational/non-owned hospitals do not replenish. The existing one-second refill remains. A full idle rescue stays visibly parked until another empty friendly rescue requests that Hospital; it then uses the existing adjacent-parking helper and normal idle movement, clearing the single pad. The ordinary designated Helipad and Vehicle Workshop repair portions remain open: the older proposal used an adjacent tile rather than the designated Helipad pad, and sharing the pad safely cannot be guaranteed by changing only this unarmed unit. No such integration or repair-stop fields were added. Explicit click-to-land on a Hospital was not added; the verified path is the existing automatic refill visit.

## Verification

- Focused Vitest: ten checks across `hospitalLandingUtils` and existing `rescueSupport`, including new U10005–U10009 (normalized artwork anchor, invalid footprint rejection, one-step occupancy handoff, occupied/foreign pad rejection, and two-rescue sequential refill without starvation).
- Actual isolated Chrome E08952 (original ordered medical service, save/resume and recorded replay), E08953 (mixed ground/airborne medical service queues), and E10002 (exact pad and screenshot): 3/3 pass, 46.2 seconds; audio requests blocked.
- Targeted ESLint, diff checks and 6,699 unique test declarations pass.

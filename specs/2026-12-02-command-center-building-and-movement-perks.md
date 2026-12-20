# Command Center building maintenance and ground maneuvers

Tracked by FEAT-0f2b9118d06849818c7b817a77f6c720.

- Economy Blueprints, included with Base Planner, unlocks the CFBL actions `repairBuilding(buildingType=any)` and `sellBuilding(buildingType=powerPlant)`. Each order applies to one owned building. Sale requires a named type and uses the ordinary sale value and animation.
- Auto Repair Any Building costs three stars and has no prerequisite perk. Its switch appears under Base automations and starts off. It starts paid repairs for every eligible owned structure on the first simulation update after both the 10-second post-attack cooldown and any building fire have cleared. The switch works independently of the custom Base automation switch.
- Move While Under Attack and Move While Attacking cost two stars each and follow Patrol Routes in sequence. Mobile ground units sidestep incoming fire when terrain and occupancy permit. Armed ground units with an in-range target steer around it near the edge of their effective weapon range, keeping the target and weapon aim while driving. Aircraft and water units are excluded.
- When the last owned Command Center is destroyed or begins its sell animation, its perks pause. Rebuilding restores purchased perks, active automation settings and patrol routes during the same match. Technology Research Center perks continue to use their separate research requirements.

The authoritative simulation indexes living Command Centers once per tick. The two movement perks share one owner-capability pass and at most one projectile pass per tick. Each maneuver checks at most two movement directions with the existing tile and physics collision system. The repair toggle adds one buildings pass per tick only when enabled. These costs scale linearly with units, projectiles and buildings at the simulation tick rate, with no additional render or DPR work. Hardware verification of the 75 FPS target is pending.

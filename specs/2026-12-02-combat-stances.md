# Combat stances

Tracked by FEAT-be65cfdb9069419b815d92076238a293.

Combat Stances costs two stars after Move While Attacking in Unit Control. With the perk active, hold on or right-click an owned combat unit to open the circle menu and choose **Stance**. An unselected unit receives the choice individually. A selected unit applies the choice to all selected owned combat units.

| Stance | Autonomous response |
|---|---|
| Passive | Ignore attacks and nearby enemies. |
| Flee to base on attack | Move toward a friendly base or a suitable landing or naval facility when attacked. |
| Hold position and fire back | Fire at an attacker within weapon range while holding position. |
| Fire back and chase attacker | Pursue and fire at the attacker. |
| Attack enemies in range | Acquire nearby enemies and fire while holding position. |
| Attack enemies in range and chase | Acquire nearby enemies and pursue them if they leave weapon range. |

The stance survives move and attack orders, saves, and loss of the Command Center. Direct orders remain available. Ground, air and naval combat units use the normal targeting and weapon rules for their class. When the Command Center returns, the saved stance becomes active again.

The authoritative simulation checks units once per tick with no render or DPR work. Idle stance acquisition uses the existing unit quadtree and an indexed structure lookup at most every 350 ms per unit. Structure indexes reuse their storage between refreshes. Hardware verification of the 75 FPS target is pending.

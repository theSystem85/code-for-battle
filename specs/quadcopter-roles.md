# Drone Factory quadcopters

TODO ID: `FEAT-1cd54ae1f99b4359ab7f2c23bc5641f4`

Each quadcopter is a distinct aircraft unit with its own standard production card and map art. A completed, owned and operating Drone Factory is the only producer; existing research requirements and the factory's support-vehicle production bonus are unchanged. The factory uses the regular air queue and supports rally points. A quadcopter does not block ground tiles, taxi, consume movement fuel, carry units, repair, or transfer crew.

| In-game unit | Price | Role |
|---|---:|---|
| Recon Quadcopter | $200 | Move across any terrain and reveal the normal owner fog radius of nine tiles. No other action. |
| Supply Quadcopter | $200 | Hold on an eligible friendly unit and choose **Supply fuel** or **Supply ammo**. A new task supersedes the first. Finite stock: 700 fuel, 60 ammo. Hover idle over your completed Drone Factory to replenish stock. |
| Strike Quadcopter | $200 | Click a hostile ground unit using the regular attack command. Resolves one arcade strike for 60 game health points, consuming the unit. It cannot strike friendly, air, naval or building entities, and never fires projectiles. |

Supply and Strike provide only the normal close-range utility visibility. The Recon does not grant scouting vision to an opponent. Aircraft remain valid game anti-air targets. Orders are cancellable by normal stop or move and all progress uses simulation elapsed time. The Supply uses existing recipient fuel/ammo inventories and cannot overfill. Targets are revalidated on the host as an order executes. Multiplayer commands and replay entries follow existing order paths, and an in-progress order stores only its target identity and resource. Classic AI can research the same prerequisites, build the factory and variants, send Recon to map lookouts, supply units low on stock and issue a single-use strike at an eligible ground unit seen nearby or by Recon.

## Flight charge and speed

A full battery supports 200 tiles' worth of actual horizontal travel (a diagonal consumes more than one axis step). A stationary hover consumes no battery. An explicit move that would use the remaining charge over water or other blocked terrain instead diverts to reachable dry ground, using that same battery budget. It descends there and remains an inactive selectable entity without blocking normal movement. Only when no legal ground is reachable does it descend in place as a last resort. No flight, reconnaissance or delivery/strike order is available once depleted. Use **Recharge battery** in the map action menu on an owned completed Drone Factory or Vehicle Workshop. A drone flies to a free neighboring tile, lands, recharges in four simulation seconds and lifts back into hover. A depleted drone already down on a legal neighboring tile can recharge at an active site, but a stranded drone cannot fly there on an empty battery. Airstrips, Plane Factories and Helipads do not recharge it. The Supply variant's transferable fuel/ammo cargo remains independent.

At full health on plain terrain, all three quadcopters cruise at approximately 3.60 tiles per simulation second, versus 1.69 for baseline ground movement and 7.50 for Apache cruise. The ambulance's explicit road-only bonus is not part of this flat-terrain comparison.

## Verification

| ID | Area | Steps | Expected result | Unit tests | E2E tests |
|---|---|---|---|---|---|
| T01 | Production | After researching Autonomous Systems, construct a Drone Factory; allow it to finish; open Units and queue one of each quadcopter. | Three distinct cards, a prepared aircraft sprite per variant, and the aircraft follow the factory rally. A Plane Factory cannot build any of them. | 2: U07339, U07569 | 2: E00323, E00325 |
| T02 | Recon | Fly Recon over water or rock with fog on. | The target area is revealed; Recon has no delivery or strike action. | 2: U07570, U07571 | 1: E00325 |
| T03 | Supply | Select Supply and hold on a friendly unit low on resources. Choose fuel, then ammo. Later hover over the Drone Factory. | Only one resource changes at a time; the matching stock declines and recharges only at the factory. | 1: U07572 | 1: E00325 |
| T04 | Strike | Command a Strike unit against a hostile ground unit; try an ineligible target first. | Valid order affects only the intended target once and consumes the Strike unit. | 1: U07573 | 1: E00325 |
| T05 | Persistence | Record production and a delivery, then restore a checkpoint saved while the order was active. | Production and delivery replay correctly; the saved delivery continues to the same result. | 0 | 1: E00328 |
| T06 | AI | In a long skirmish, or after seeding the opposing AI a Drone Factory, observe that side's builds and orders. | The AI can build all three and uses each for its role. | 1: U07574 | 0 |

| T07 | Battery and price | Verify $200 debited for each card. Compare a new battery to a drone whose charge runs out over water. | Diverts to reachable land within the battery budget, stays grounded after loading and has no abilities. | 8: U07930–U07937 | 1: E00331 |

Prepared rendering uses one centered 16-canvas-pixel aircraft sprite at cruise (half the representative 32-pixel tank width), scaling between 90% on the ground and 100% in flight as lift changes, with assets prepared at 1×/2×/3× DPR. Nearby airborne quadcopters are separated visually; selection and pointer hit testing use the same presentation offsets, without changing simulation positions. An eligible visible enemy shows the Strike attack cursor; a friendly recipient that can be supplied shows the Supply move-in cursor. Destroyed drones leave no recoverable wreck. Idle units do constant-time work; moving quadcopters use direct tile coordinates. A live target lookup reuses the already built movement index only while an order is active; visibility uses the existing sparse fog marking pass. No hot-loop source resizing, new large blended overlays, or entity-wide scans per quadcopter. Headless checks do not qualify for the 60 FPS presentation gate; verify on reference GPU at unchanged settings.

The M2 light tank may engage hostile quadcopters through its existing cannon, not other airborne aircraft. The three quadcopters have no added armor; confirmed direct rocket hits destroy them. Ordinary splash retains its normal falloff.
 M2 counter rounds take half of a quadcopter’s maximum HP per confirmed hit. A Strike impact takes 90% of maximum HP from an in-game target and disables its crew roles.

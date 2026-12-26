# Strike quadcopter Wait and Attack

TODO ID: `FEAT-2375873f3ab54ae1849a2532417e9d68`

Select a Strike Quadcopter (combat drone), open the map action menu on a legal landing tile, and choose **Wait and Attack here**. The aircraft flies to that tile, lands, and holds while monitoring hostile ground units. Before an approachee enters its weapon range, the drone takes off and executes the normal single-use arcade strike on that target.

Manual move, attack, stop, park, recharge and other quadcopter orders cancel Wait and Attack. Invalid or blocked landing tiles reject the order. State round-trips through local save/load, replay, and authoritative multiplayer snapshots.

## Verification

| ID | Area | Steps | Expected result | Unit tests | E2E tests |
|---|---|---|---|---|---|
| T01 | Order | Issue Wait and Attack on a legal tile | Drone flies, lands, and enters holding phase | 1: U15217 | 1: E15219 |
| T02 | Safety margin | Place tanks at varied ranges | Takeoff triggers outside weapon range, including long-range rocket tanks | 1: U15218 | 0 |
| T03 | Engagement | Allow a threat inside the trigger band | Drone lifts off and strikes using normal strike behaviour | 1: U15219 | 1: E15219 |
| T04 | Menu | Long-press map menu with Strike selected | **Wait and Attack here** appears on desktop and touch | 1: U15220 | 1: E15220 |
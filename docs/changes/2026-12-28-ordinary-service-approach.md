# Ordinary service approach completion

Recovery, fuel and medical service commands previously accepted a pathfinder-adjusted destination or partial path while retaining the requested destination. A final waypoint could also be consumed by the ordinary arrival tolerance even when the recipient was still outside the service radius. Repair approach move targets used world pixels rather than tile coordinates.

Existing medical, refueling and repair approach candidates now require an exact reachable unoccupied destination, validate the actual sub-tile recipient location, and use consistent tile coordinates. A final ordinary service waypoint with a stationary recipient inside its planned service radius is not consumed before actual serving distance is reached. Service radius, transfer quantities, towing, and other vehicle systems are unchanged.

Verification: U99851–U99853 plus E99851–E99853 (four diagonal cases per service, near-side orthogonal positions obstructed). All three browser cases failed against the unchanged Dev baseline and passed after the fix; the existing straight medical approach case passed before and after. These tests run actual movement and service update functions in Chrome on an isolated map; they do not certify every unit type, moving-recipient behavior, full multiplayer execution or manual UI input.

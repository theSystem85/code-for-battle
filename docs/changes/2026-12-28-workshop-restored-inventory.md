# Empty restored vehicle inventories

A completed wreck restoration used the normal full-stock unit constructor. It now restores hull health without providing free consumable stock: existing refillable game inventories start empty, retaining their capacities. Crew and own fuel already started empty and remain unchanged. The ordinary supply routes, production, live-unit repair and game mechanics remain unchanged. Specialized inventory without an existing refill route is outside this change.

Verification: U99871/U99872 and E99871 exercise restoration completion, preserved capacities, empty supplies and unchanged fresh production inventory. The new browser case failed on the previous Dev baseline.

The existing E15203 workshop save/cancel case fails identically on unchanged Dev and this candidate; no change to the live-unit repair path is included here. The other existing lift cases pass.

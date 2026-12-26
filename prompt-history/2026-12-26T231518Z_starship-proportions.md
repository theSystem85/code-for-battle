# Starship animation proportions

Request (2026-12-26 23:15:18 UTC): the Starship upper stage looks roughly one third too short. Increase the visual length without changing the existing map animation or scene anchors.

The original atlas already contains the full silhouette. The map layer was compressed to 27 logical pixels; increasing its height to 40.5 restores approximately one third of the resulting length. The booster width, joint overlap and catch anchor remain unchanged. Prepared density tiers are still built before the animation.

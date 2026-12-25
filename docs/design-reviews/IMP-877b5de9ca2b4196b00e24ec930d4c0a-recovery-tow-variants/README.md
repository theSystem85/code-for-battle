# Recovery tow presentation — static design review

TODO: `IMP-877b5de9ca2b4196b00e24ec930d4c0a` (Graphics and Rendering)
Date: 2026-12-25 · **Variant B selected by Patrick; cosmetic renderer candidate.**

The three static alternatives and their overview were delivered to the project owner on December 25.
Patrick selected **B — flexible cable/strap** at 11:27 Berlin time. The cosmetic candidate replaces
the centre-to-centre black line with olive-grey webbing, shadow, curved sag, and loop endpoints.
It uses only existing display centres, with no simulation, spacing, collision, routing or recovery changes.
The existing ordinary recovery centre spacing is 0.8 tiles, or 25.6 px. A compact tapered strap still renders
at this spacing, but the art can overlap, and physical separation remains outside this cosmetic candidate.
Coincident positions are skipped.

## Existing comparisons

- [Overview](tow-variants-overview.html): the existing plain line and A, B and C side by side
  at matched angle and scale.
- [A — short tow bar](variant-a-short-tow-bar.html): rigid illustrated connection.
- [B — cable/strap](variant-b-cable-strap.html): softer illustrated connection.
- [C — ring coupling](variant-c-ring-coupling.html): jointed illustrated connection.

All four pages are static SVG illustrations referencing the existing map sprites unchanged:
`public/images/map/units/recovery_tank.webp` and
`public/images/map/units/tanker_truck.webp`. Their common overhead angle matches the game's
presentation, and the rear-to-front illustrated attachment is visually separated by a gap.
The displayed spacing is a mockup dimension, not a proposed runtime value. No separate
oblique perspective was necessary for this overhead comparison. These comparison files remain static; the renderer candidate uses separate code and no new imagery.

Open the overview file directly in a browser. If local image loading is blocked, serve the
repository root locally and open the same relative page. There are no external asset
requests or scripts.

The comparison and selection are complete. The ticket remains partial pending actual in-game spacing verification and any separately scoped changes.

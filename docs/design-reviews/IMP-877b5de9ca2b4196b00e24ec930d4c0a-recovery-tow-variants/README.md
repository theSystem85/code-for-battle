# Recovery tow presentation — static design review

TODO: `IMP-877b5de9ca2b4196b00e24ec930d4c0a` (Graphics and Rendering)
Date: 2026-12-25 · **Comparison prepared and delivered; selection pending.**

The three static alternatives and their overview were delivered to the project owner on December 25.
No variant has been selected. This is a comparison-only deliverable, not an implemented
renderer or animation. Keep the explicit selection gate: do not implement final visuals,
movement or attachment behavior before the project owner chooses.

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
oblique perspective was necessary for this overhead comparison. Nothing in these files
runs in the game and no new imagery is generated.

Open the overview file directly in a browser. If local image loading is blocked, serve the
repository root locally and open the same relative page. There are no external asset
requests or scripts.

The comparison stage is complete; the ticket is recorded as partial solely to retain the
pending selection and prevent any final implementation from being inferred.

# Rescue helicopter map artwork scale

- [x] **Enlarge the rescue helicopter map body and rotor by 32%** (IMP-64c22f17a8dc47d9b06e74eb64cee375). Render-only visual scale for the unarmed medical helicopter's map body and its independent rotor; the rotor pivot, shadow and selection presentation stay aligned and the build button artwork is unchanged. Spec: specs/rescue-helicopter-support.md

`renderRescueHelicopter` now multiplies the body and rotor draw scale by
`RESCUE_HELICOPTER_MAP_RENDER_SCALE` (1.32), so both layers grow together around the shared
pivot. The pose scale, lift transition, ground shadow, selection presentation, hit radius,
collision, service, movement and combat logic keep their previous values, and no image asset was
added or regenerated. The selected allotment chip offset scales with the body so it keeps its
previous relative position under the larger artwork.

## Matched-zoom before/after evidence

Both panels use the same 260×260 canvas and the same native `@3x` sprite art
(`body@3x.webp`, `rotor@3x.webp`) composited concentrically, so the only difference is the render
scale: before at pose scale 1.0 (body 144 px), after at ×1.32 (body 190 px).

| Before (scale 1.0) | After (scale 1.32) |
|---|---|
| ![Rescue helicopter map before](./assets/rescue-helicopter-map-before.webp) | ![Rescue helicopter map after](./assets/rescue-helicopter-map-after.webp) |

Measured visible extents: before 121×126 px, after 158×166 px → linear growth 1.306× (width) and
1.317× (height), both above the required 1.30×, with ≤1.5 px center drift. The renderer itself
draws the body at exactly 1.32× its 48 px logical size.

## Verification

- Unit: `tests/unit/rescueHelicopterMapScale.test.js` (U09924–U09927) covers the ≥1.30× body and
  rotor scale, the shared scale factor, the proportional rotor pivot, the unchanged lift anchor and
  the scaled neutral fallback / allotment chip. `tests/unit/unitHitTest.test.js` (U09928) pins the
  pointer hit radius to its previous tile-based value, independent of the artwork.
- Independent verification on Mac Studio: five focused unit assertions passed (0.612 s). The actual
  Chrome browser E2E E09925 passed (6.4 s), loading the fixture through Dev Release Notes and measuring
  the renderer's body/rotor scale, pivot alignment and unchanged lift anchor. Matched-zoom images above
  were inspected. No frame-rate improvement is claimed; a separate GPU/load benchmark was not run.
- Qwen broker runtime: 02:26:53–02:35:24 CET (8m31s wall time, not measured active compute).

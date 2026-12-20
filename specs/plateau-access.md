# Playable terraces and lake refresh

## Ground movement

FEAT-625588329f874b449e6f4cd0bd7c24c4

New generated maps derive playable terraces from the existing cliff contours once, after roads, ore and biome assignment. Each four-connected interior needs an opening onto dry land, a street or a previously opened lower tier. A long formation can have a second entrance at least six Manhattan steps away. Narrow ridges, surrounded formations without a valid approach and the rest of the rim stay impassable.

The grid stores ordinary land for the surface and for access ramps. Whole cliffLevel values are terraces. Half values mark the ramp through the corresponding face. The renderer includes these cells in its original rock footprint, then omits face segments at openings during chunk baking. No new sprites or per-frame contour searches are required. The approach and ramp stay clear of generated props and building placement. A saved grid preserves its elevations. Legacy grids do not acquire new paths on load. Painting over an elevated cell removes its elevation. Editor-painted rock does not automatically carve new routes.

## Relative range

One map tile represents 10 m. A tier represents 5 m of elevation and a ramp midpoint represents 2.5 m. Each relative tier changes upgraded ground range by one tile. A half-tier ramp contributes half a tile. A nine-tile range becomes ten downhill and eight uphill for a one-tier difference. The modifier scales through all three tiers. Selected units show only the added area in yellow at 20% opacity. The ring compares against the current target or level zero when idle. Equal heights, aircraft and naval attackers keep their existing ranges. Minimum ranges are unchanged. Movement, firing, guard, alert, stance and patrol checks use the same relative height rule.

For seed 301 at 120 × 120 with four players, eight ore fields, 10% water and rock, default shores and the winding river, inspect the gap at zero-based (84, 68). Move a ground unit from (84, 65) to (84, 69) and back. Check the facing rock is still impassable, save and reload, then repeat. The generated grid is the authority for multiplayer. Use matching builds.

## Lake refresh

BUG-9a60c2ef2e3d447abdd37df6f28f9dd6

The preparation pass and drawing pass can ask for the same water revision. Clearing the list of changed chunks on the second request used to leave old geometry on the GPU while marking the new revision uploaded. Preserve pending chunks until upload. If the device missed multiple revisions, refresh the whole retained water buffer once. Unchanged scrolling frames skip uploads.

Tests reproduce missing uploads on WebGPU and WebGL, then check a 64 × 64 composited lake patch after applying Big Center Lake to a dry map of unchanged dimensions. The local Apple M5 Ultra WebGPU check classified all 4096 pixels as water. The original black-water report did not include a seed, backend or screenshot. Check that specific configuration again if available.

## Art review

The September 12 Codex request described a continuous elevated surface with nested terraces, directional shadows and transparent biome transitions. Its target attachment ends in a9341d56-b95c-49c6-b245-ff9a33ff5741.png. Patrick reattached the desired example on December 16. Use continuous biome ground up to irregular chipped rims, stacked horizontal stone layers, sparse talus, narrow cracks and directional shadows. Compare against the supplied reference in #1316 before replacing the atlas.

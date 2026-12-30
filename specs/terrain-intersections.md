# Terrain intersection benchmark

IMP-027cac2c840949d78fd217a73e208ee2
TEST-4e4a06ea930a4759b0888bb50716b31d
IMP-18cc3a34151f4a6b8861ccb947089972
FEAT-a9fb1efbbe2b453daed726b690d3ec0c

Run the Vite dev server on port 5173 and use installed hardware Chrome. Override PERF_BASE_URL for another local port.

```sh
node scripts/performance/terrainIntersections.mjs /tmp/terrain
PERF_DPR=2 node scripts/performance/terrainIntersections.mjs /tmp/terrain-2x
```

Open the PNG at native resolution. Each panel gives the map seed and center tile. These are twelve camera crops of the actual game, assembled at native scale. Both 120 × 120 maps use four players, eight ore fields and the river option. Camera drift, missing terrain features, inactive play and unverified WebGPU fail the capture. The JSON retains 31 rAF intervals per camera move, including the first after the jump. Loading, tile preparation and capture can affect timing. Use the sustained benchmark for performance decisions. Animated water and decorations can differ between runs.

## Visual review

| Panels | Before | Change and check |
| --- | --- | --- |
| 1–4 | One pier had a bright ring. The contact shadow ended abruptly and diagonals of asphalt extended over water at deck entrances. | Ground the supports symmetrically, fade the shadow within the gutter, lengthen the deck fade and restrict asphalt triangles at the bridge. Check both orientations. |
| 5–8 | The experimental cliff treatment lost the preferred stone appearance. | Compare the ramp and exposed wall with the original 2d54a112 stone faces. Keep the original atlas and ramp shoulders. Review any future corner changes separately. |
| 8–10 | The diagonal shoulder was smoother and darker than the full asphalt. Water showed through dry corners. | Sample the same atlas interior at the road scale. Continue the natural bank through transparent approach corners. Keep open water under raised spans. |
| 10–12 | A solid strip of grass or sand interrupted the blend along the shore. | Project adjacent corner weights onto the wet side before applying the shoreline alpha. Check the left bank in panel 11 and the three-way blend in panel 12. |

Terrain changes are offline or during chunk and bridge preparation. No additional per-frame draws or entity loops. Rebuild the shipped atlases with `node scripts/build-terrain-details.mjs` and `node scripts/build-terraced-cliffs.mjs`. Verify strip joins using `node scripts/measure-cliff-joins.mjs public/images/terrain/terraced-cliffs.webp`.

## Desktop observations, December 17

Chrome 159 on Apple hardware reported WebGPU water with composited terrain. The initial experiment’s 1× and 2× captures each included 372 callback intervals. P99 was 18.7 and 18.6 ms, with 208 and 227 intervals above 1000/60 ms. The longest intervals were 350 and 116 ms during these diagnostic runs with other browser checks active. These numbers include camera jumps and do not measure physical presentation. Mobile validation is still open.

For 10,752 premultiplied channel comparisons at four-tile vertical strip joins, mean difference went from 1.68 to 1.64 and maximum from 45 to 47. The existing thresholds are 3 and 60. The two compressed atlases together grew by about 174 KiB. Texture dimensions are unchanged. Explicit shoreline materials take precedence over plateau snow.

After visual review, the original cliff atlas and generator were restored. The restored strip joins measured 1.68 mean and 45 maximum across 10,752 samples. Repeat the 1× capture and compare panels 5 and 6 against the original. Water and vegetation can vary.

Audit evidence: [Qwen batch 3](../docs/spec-audit-qwen-batch3.md) row 7 sampled the benchmark, atlas rebuild and cliff-join measurement scripts and the twelve-panel review workflow at commit `11a71a7b8718170f87de3d69f604243d08c01ec6`; [batch 4](../docs/spec-audit-qwen-batch4.md) re-verified the cited references unchanged at `9501dfcbee05237a753df191861a0e9a4018848d`. Non-normative evidence snapshot: the row remains partial (script existence only; captures and December observations are historical claims); no tests were run for it and no manual QA is claimed.

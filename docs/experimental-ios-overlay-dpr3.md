# Experimental native iOS entity-overlay resolution

TODO: `IMP-1b420c56e7814d0baaba1aaed99ec94d`

The current iOS default remains DPR2. To test a **session-only** native DPR3 entity/UI overlay on a DPR3 iPhone, append `?iosOverlayDpr3=1` to the game URL. Remove the parameter and reload to return to the existing behavior. No persistent preference is changed. Terrain, minimap and terrain cache budgets remain on their existing DPR2-or-lower caps.

The opt-in is evaluated against the logical game viewport, two terrain canvases, one 3× overlay canvas, a 96 MiB terrain-resident allowance, 5 MiB terrain-staging allowance, 44 MiB prepared-sprite allowance and 48 MiB other/cache/transition reserve, against the existing 224 MiB planning budget. Oversized or unmeasured viewports and reported low-memory devices fall back to the existing cap. These are conservative accounting assumptions, **not a memory guarantee on physical WebKit**. The manifest regression test checks actual nominal DPR3 prepared-sprite bytes against the allowance.

## Hardware raster and performance experiment

Isolated Chromium on Apple M5 Ultra (actual ANGLE Metal renderer; GPU 2D canvas, compositing and rasterization enabled), emulated iPhone 428×926 CSS viewport/DPR3. Static fixture used the actual prepared sprite registry and a synthetic scrolling tiled background plus 140 civilian visual sprites, rotating decorative rescue rotors and UI labels. No game simulation or physical iPhone test.

| Setting | Overlay backing size | Terrain backing size | 48-CSS-pixel body |
|---|---:|---:|---:|
| Default | 856×1852 | 856×1852 | 96×96 prepared pixels |
| Opt-in | 1284×2778 | 856×1852 | 144×144 prepared pixels |

Apache source art is 256×256; the separately staged rescue helicopter fixture source body and rotor are 512×512, with its rotor tier 69×69 at DPR2 and 104×104 at DPR3. DPR3 body sprites use true higher-resolution prepared art, not a 96→144 bitmap upscale. Some older unrelated assets have lower-resolution source art; increasing backing density cannot invent source detail.

ABBA sequence, five measured seconds per run after 1.5 s warmup, same scene and viewport. Both baseline runs and both candidate runs were 60.00 FPS (display refresh-limited), 1% low 59.52 FPS, p95 16.7 ms and p99 16.8 ms. JavaScript drawing p95 across runs was 0.7–0.8 ms baseline and 0.3–0.8 ms candidate; not an isolated GPU work-duration measure. No detectable regression in this short synthetic Mac hardware experiment. This does **not** establish sustainable iPhone FPS, memory behavior, or game-world performance.

At 428×926, the two 2× terrain and one 3× overlay buffers total about 25.7 MiB versus 18.1 MiB for all three at 2×. The full prepared registry nominal allocation is approximately 17.1 MiB at 2× and 38.6 MiB at 3×. Decoded source atlases, other caches, browser overhead, and transient allocations may differ; observed GPU and process memory vary by browser. Keep the experiment opt-in until physical-device soak, orientation, scrolling, reload and memory-pressure checks pass.

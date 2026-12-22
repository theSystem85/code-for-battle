# Background satellite minimap

The final satellite terrain raster formerly ran at the 99% loading step.
Startup, reset, save restore and network-map preparation must not wait on it.
The existing schematic minimap remains available until the current-generation
satellite image is ready. The satellite toggle and current fog/entity overlay
behavior are unchanged.

Use one visual job per current map. On replacement, terminate its worker and
cancel scheduled work, discard stale results, and close released ImageBitmaps
or shrink obsolete Canvas stores. Do not copy game state or simulation data to
the worker; only compact terrain-image patches are transferred.

Existing map terrain art relies on the main-thread texture manager and DOM-backed
image resources. Rather than duplicate the large texture atlas or change visual
quality, reuse its base/decorative renderer at the original final raster scale,
in clipped 8x8 tile patches with a two-tile overlap halo. Capture the water
frame once for the generation. Rasterization of these patches is still on the
main thread, in idle slices with a four-millisecond idle target where available.
A dedicated worker owns the final OffscreenCanvas composition, one transferred
minimap-scale bitmap in flight. If unsupported or failed, compose the same
clipped patches directly into a main-thread canvas in idle slices. No per-frame
sprite resizing or changes to the game rendering loop. Both the temporary
scratch and final images are capped at 1024x1024; no full-world canvas.

Game startup behavior is local visual state only; no new gameplay state,
simulation effects, opponent AI, save or replay schema, or multiplayer protocol
fields. A newly restored grid gets a new visual generation.

## Verification

Focused lifecycle/patch coverage and hardware measurement are documented in the
task report. Hardware results must be reported separately from functional
coverage; a desktop GPU test is not a physical iPhone test.

### Hardware run (Mac Studio, 2026-12-22)

Chrome 159 headed, Apple M5 Ultra ANGLE Metal hardware raster enabled, WebGPU
terrain, DPR 2, viewport 1280×720, fixed seed 11. Run the clean baseline and
candidate local-only Vite servers on loopback 4277 and 4278. Run
`node scripts/performance/benchmark-satellite-minimap.mjs`, which refuses
software GPU adapters and cycles fresh browser contexts. Run
`node scripts/performance/check-satellite-minimap.mjs` to verify actual worker
ImageBitmap and worker-failure Canvas fallback, both after interactive startup.

Repeat, matched first 10-second playing window:

| Map | Metric | Baseline | Candidate |
|---|---|---:|---:|
| 100×100 | Interactive (ms) | 2456 | 2322 |
| 100×100 | FPS / p95 / p99 / 1% low | 74.20 / 13.8 / 14.3 / 36.36 | 74.20 / 13.6 / 14.2 / 36.61 |
| 200×200 | Interactive (ms) | 4283 | 3885 |
| 200×200 | FPS / p95 / p99 / 1% low | 74.29 / 13.8 / 14.3 / 38.52 | 74.30 / 13.4 / 14.2 / 38.70 |

Candidate satellite appears 2.45s and 8.59s after interactive. The candidate
100 and 200 early long tasks (92ms and 104ms) finished before the first
satellite patch; baseline repeat showed corresponding 132ms and 152ms tasks.
No >50ms long tasks occurred while assembling patches on either repeat.
169 patches at 100: max 20.1ms once, other 168 ≤1.8ms; no >33.4ms frame at
that patch. 625 at 200: max 3.4ms, next highest 2ms. After generation ~75fps
with no >33.4ms frames in repeat. GC attribution is unverified, and early
startup dips remain; this is not a blanket 60fps certificate.

Output pixel comparison of same renderer with frozen water frame, unchanged
460×276 raster: 100 mean max-channel difference 0.606/255 (399 of 126,960
pixels >12); 200 mean 1.283/255 (2,204 pixels >12). Native-size paired
images visually show the same terrain with no evident seams. Not exact pixel
parity; no resolution reduction.

Focused unit coverage: satellite scheduler, existing schematic minimap cache,
and terrain preparation, 19 tests. Vite build emitted the dedicated worker
asset and PWA precache. Whole-repo merge gates remain separate.

TODO: IMP-f70d02dca7db49ef8fc38919f863344c.

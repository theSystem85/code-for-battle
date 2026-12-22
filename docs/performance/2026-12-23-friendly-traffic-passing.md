# Ordinary friendly traffic: matched hardware benchmark

IMP-ab7df47fa02b4fc39c3aed71722df959. Baseline `d39da766`; candidate changes only the ordinary local collision force pass. Actual M5 Ultra hardware acceleration confirmed (ANGLE Metal, GPU rasterization/compositing and 2D canvas enabled). Separate Chromium contexts and local servers; no live game. 100×100 and 200×200 maps, DPR2, 80 moving ordinary harvester/ambulance sprites and camera scrolling. Synthetic local traffic movements were advanced through the existing force function; the actual game rendered those records. 45 warmup frames and 240 measured intervals per A/B/A run.

| Map | Baseline A/B/A CPU mean (ms) | Candidate CPU mean (ms) | FPS all runs | 1% lows all runs |
| --- | ---: | ---: | ---: | ---: |
| 100×100 | 0.072 / 0.050 | 0.071 | ~60.0 | 59.52 |
| 200×200 | 0.033 / 0.059 | 0.056 | ~60.0 | 59.52 |

All six runs had p99 ~16.8ms and no intervals >33.4ms; path request counter delta zero and all synthetic route records unchanged. Paired neutral head-on force fixture: baseline minimum center separation 10.11 logical px before exact fallback and did not pass within 60 ticks; candidate 24.63 logical px, passed, no lateral sign reversals. These are synthetic force-kernel measurements, not a replacement for existing exact collision response or proof of all real gameplay situations. At the 60 FPS headless cap no performance regression is detected; no M1 claim.

The actual E09276 normal-save scenario checks real generic path-following movement with two fire engines, pre-contact side separation and preservation of old collision fallback tolerance. It deliberately avoids unrelated autonomous resource collection and nonordinary movement. Existing routes may consume their normal suffix but are not replaced; path requests remain zero.

Actual E09276 A/B with the identical normal save: baseline did not pass within 240 fixed ticks, minimum gap 22.43px, pre-contact reciprocal side displacement 0px, zero route requests and unchanged route suffix. Candidate passed, minimum gap 23.77px, measurable pre-contact reciprocal displacement 3.16px, zero route requests and unchanged route suffix. Candidate test passed (5.4s); baseline failed the passing assertion as expected. The min gap remains within the existing 95% fallback tolerance and does not prove zero contact in every case.

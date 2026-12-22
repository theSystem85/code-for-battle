# Ship wakes and bridge ripples

FEAT-366f99f2b5ce4ea1835dddf38daba3cf

Run the muted visual regression check against a local Vite server.

```sh
node scripts/performance/shipWaves.mjs /tmp/ship-waves.png
```

The nine panels use the real wake emitter, destroyer hull, bridge artwork and effects pass on a controlled water background. Positions are sampled 90 ms apart. The background keeps pixel checks independent of ocean animation.

- Panels 1–3 show bow and stern motion, rotation and decay after stopping.
- Panels 4–6 check both deck orientations with a nonzero camera offset. First prove an unmasked wake intersects each deck. Require zero foam on intact decks and visible foam in the collapsed opening.
- Panels 7–9 compare two simulation times and disabled ripples without ships. The setting is stored locally. Existing profiles default to on. Run Playwright E00315 to verify the actual Graphics checkbox across a reload.

In a live match, steer through a crossing, turn in open water and stop. Check that the wake fades on each side and the road stays clear. Toggle Graphics → Bridge Pillar Waves and verify ship wakes remain independent.

## Render cost

Only visible wake samples get foam strokes and deck proximity checks. At the 90 ms emitter cadence a moving ship has at most 13 stern and 8 bow samples. Ten moving ships near 32 spans would require at most 6,720 span checks per frame. Only overlapping samples create local clips. At 2× density a 52 logical pixel wake radius covers a 208 by 208 backing pixel square. Each visible wet support draws two expanding half ellipses with a soft edge and a bright crest. No new simulation objects or full-screen effect layers are required.

Desktop Chrome passed the nine-panel check and the preference reload check. Frame pacing under fleet load and mobile hardware remain unmeasured.

### Prepared bridge art regression (BUG-154e30e0172e4450832eb831e827e59c)
The foam pass resolves prepared artwork by map-grid identity and the span's geometry variant, not span object identity. Normal restored bridge spans therefore retain the same existing wet-support animation. E09236 uses a shared normal river-map save to verify frame differences, save-identity replacement and the graphics toggle.

Hardware verification (2026-12-22): DPR2 on an actual Apple M5 Ultra Metal GPU; matched baseline/candidate A/B/B/A. Visible isolated foam pixels change from zero to 1128/1178 at different animation phases. The display is capped at 60 FPS and all four measured runs showed no frames over 33.4 ms; no whole-game performance claim.

- [x] **Improvement: truthful, atomic compatible single-player live updates**
  Offer Load for compatible JavaScript updates with seamless updates enabled. Stage only changed registered modules and inactive stylesheets, preserve game state, and publish the new version only after successful between-frame activation. Decline incompatible schemas, defer if a player joins, and retain the saved reload fallback.
  TODO: `IMP-a47b059d3c7f4de3a9648a7faad01119`
  Spec: none

  Existing background reload staging reuses exact Workbox and revision-stamped entries (U07550); no broad cache changes. The registry currently supports only the update-notice module, not arbitrary core changes. E09302 is a synthetic browser UI fixture, not a map-dependent scenario. GPU performance acceptance pending; no new per-frame scan or renderer work.

  Integrated-base review also rejects a missing core signature rather than treating two absent signatures as compatible (U09309).

  Isolated real-browser QA: E09302, E00200 and the three background checkpoint/handoff regressions passed (5/5, 17.6 s). Hardware: `node scripts/performance/benchmark-compatible-live-update.mjs`, headed Chromium, ANGLE Metal Apple M5 Ultra, DPR 1, 1030×800 game canvas. A neutral 100×100 game with bounded camera pan and no player orders was sampled for 5.5 seconds before and during a synthetic compatible update (600 ms stylesheet delay and 3 s registered module delay): 60.00 → 59.99 FPS, p95 17.8 → 18.0 ms, p99 18.3 → 18.4 ms, max 18.6 → 18.6 ms, zero frames >33.4 ms and long tasks in both samples; simulation time advanced 5.517 s in each. The actual game-loop safe point applied the new version and stylesheet without a reload or pause. This short display-capped sample shows no measured additional frame-time regression; it does not certify performance on a physical mobile device, heavy game scenario, or full incompatible-build asset download.

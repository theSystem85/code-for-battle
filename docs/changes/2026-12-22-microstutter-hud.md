- [x] **Improvement: rolling microstutter count in the performance HUD**
  Show the number of active gameplay frame intervals above 33.4 ms in the preceding ten seconds, refreshed with the existing P-key HUD. Exclude loading, paused, covered and hidden/resumed intervals; use a fixed-size timestamp ring without additional per-frame DOM work.
  TODO: `IMP-bc847059a358410b86b22bac8823de71`
  Spec: none

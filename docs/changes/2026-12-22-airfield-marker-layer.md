- [x] **Bugfix: landing dots underneath aircraft artwork**
  Draw existing helipad and airfield landing markers above structure bases but underneath unit artwork; retain the existing deck marker and movement indicator order. No availability, selection, input, or simulation changes.
  TODO: `BUG-afc6d88f387a4cc2b68d289e38006fd8`
  Spec: none

  Graphical test uses synthetic Canvas rectangles and cached display markers rather than a gameplay save; no specialized map state or unit behavior is necessary. Real M5 Ultra ANGLE Metal A/B/A/B at 64 synthetic markers and DPR2: 60 FPS capped, p99 16.8 ms, zero frames over 33.4 ms. Covered marker pixel correctly becomes sprite [32,64,128,255]; free marker remains unchanged.

- [x] **Improvement: smooth ordinary ground movement route scheduling**
  Limit spontaneous ordinary route requests to a fair per-tick budget, retain valid routes, start with static occupancy only, and retry with movable occupancy after five simulation seconds of genuine local blockage without significant movement. Explicit group navigation retains immediate command feedback.
  TODO: `PERF-13843f8c851e48f28e95debe837c1bd0`, `PERF-41dc77aabcfe4c108485872819631483`
  Spec: [Ordinary navigation](../../specs/2026-12-22-ordinary-navigation.md)

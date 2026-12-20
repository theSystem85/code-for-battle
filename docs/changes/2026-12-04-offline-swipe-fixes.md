- [x] **Bug: complete offline assets**
  Retry sync after the loading overlay clears, include unseen unit and prepared sprite images in offline sync, and download lazy audio catalogue chunks instead of expecting them in the boot cache. Spec: none
- [x] **Improvement: swipe-to-code completion**
  Accept Finish on thumb release after dragging, center Save and Cancel with a swipe icon at right, and suggest an action-based name unless edited. Spec: none

Validation: production build and lint pass; 41 focused regression tests and all 12 automation Chromium E2E tests pass. Final full unit/integration suite passes: 6,252 tests in 421 files, with subprocess permissions. The added startup regression also passes. Reassigned four existing duplicate test IDs so the required ID lint check passes. Hardware GPU performance acceptance pending; no render hot loops changed.

Production browser verification: 926/926 bulk assets synchronized automatically; all 926 were fetched with networking disabled and eight source unit images decoded successfully offline.

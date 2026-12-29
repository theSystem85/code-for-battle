# Unique building queue

- Started: 2026-12-29 02:27:48 UTC (measured message timestamp).
- Harness: Dot.

Ensure that buildings which can only be built once do not appear in the build menu once built and have a stack count limited to one. Existing duplicate orders must not block the entire building queue.

Added the shared limit at queue admission and deterministic recovery at queue transitions, building changes and restore. New unit tests U99993–96 and browser test E99993.

- Candidate completed: 2026-12-29 02:35:42 UTC (measured clock); elapsed 7m54s including browser fixture runs and concurrent tasks, not pure coding time.
- Verification: U99993–96 and E99993 passed, including map placement and recovery of a previously paid duplicate on restore; targeted production suites, existing E15222, integration and compiled E15221 passed. Full unit suite reproduces the same 22 baseline failures and two runtime errors (prior baseline log); full lint retains two unrelated ESLint findings plus three known baseline test-ID findings. Changed-file lint and TODO validation pass. Dev deployment status pending at commit time.

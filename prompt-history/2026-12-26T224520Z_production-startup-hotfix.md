# Dev production startup hotfix

Request (2026-12-26 22:45:20 UTC): Dev no longer loads; console reports `Game startup failed ReferenceError: Cannot access 'Ln' before initialization` in the compiled saveGame chunk.

Reproduced on the public Dev site in a fresh Chrome context. Replaced the two broad lazy module boundaries with narrow callable adapters; no game rules or storage schema changes. Production-style Dev build passed, one new browser startup regression passed, and existing update-handoff unit tests passed. Changed-file lint and test IDs passed; full lint reported one pre-existing newline error outside the hotfix. Full unrelated gameplay suites not run. Deployment verification pending.

# Tutorial visibility during benchmarks

BUG-c6ebf897db664e56b9905f5f3ea9df9c

No overlay, dock or narration during benchmark setup or measurement. Delayed starts and manual restarts cannot reopen the tutorial during the run. Normal onboarding still works afterwards. Stop the current tutorial without changing saved preferences or progress. Release the guard on success, failure and cancellation. The player can restart the tutorial manually afterwards.

Dedicated heavy battle and iOS benchmark URLs and the graphics measurement frame skip tutorial initialization. Browser benchmark scripts should request tutorial=0 on ordinary game URLs. Verify with tests/unit/tutorialOnboardingFlow.test.js and the manual checks in the linked TODO.

# Ordinary multiplayer orbital purchase integration

Started 2026-12-26 08:49:42 UTC. Keep ordinary single-player and unsupported resumable builds separate. No operational effects or NPC tactical planning. Validate genuine host+guest Buildings cards and retirement/reinvite, not synthetic DOM event shortcuts.

Verification and iteration: first actual UI run found a paused-lane queue deadlock (fixed); next ordinary rejoin retained exact ledger but the retired page was still open and the pointer click on new page was not dispatched. Closed retired page, used visible normal locator click on the foreground page; real default ordinary rejoin passed. A final run also found a stale sidebar availability-cache race; fixed reconstruction of only the four verified own orbital blueprints, retaining all required facilities and host validation. Final combined E13860 and E13861 passed in 53.8s. Existing first-failure evidence retained in local isolated test logs; no remote ref moved.

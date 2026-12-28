# Ordinary service requests after recipient movement

A manually queued medical, fuel or repair request used to keep the provider parked at the recipient's original location if the recipient moved before service started. The player received no completed service even though the recorded queue remained active.

Explicit ordinary service requests now wait for a moving recipient to finish its movement and, if the provider's approach has ended outside the existing service radius, plan another exact, reachable, unoccupied destination. The provider does not serve a moving recipient, and unsuccessful retries are rate-limited in simulation time. A later explicit movement order cancels the outstanding ordinary service request.

Verification:
- U99861–U99864 cover deferred approach, simulation-time retry, automatic assignment exclusion, and later movement cancellation.
- E99861–E99863 issue real service queues against actual game units and advance the full game loop over cardinal and diagonal approaches. Tested harvester, fire engine, tanker, ambulance, recovery and hovercraft for healing/repair; fire engine has no fuel capacity, so five types were tested for refueling. All 17 compatible combinations passed.
- E99864–E99866 issue a user service queue and actual movement order against a recipient, then run real movement and service updates in Chrome. All three failed on the unchanged Dev baseline with the provider at its old destination; all passed after the change.
- No changes to service radius, service transfer quantities, automated target selection, naval weapon mechanics, ammunition, or combat. No claim of every vehicle, multiplayer, or actual mobile hardware coverage.

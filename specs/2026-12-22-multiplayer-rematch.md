# Connected multiplayer rematch

TODO: FEAT-243d554ff3144ef29ad66c5926e1091e

A connected host may apply map settings or restart without asking clients to rejoin. The host pauses, proposes a new round through every already-connected peer channel, and waits for each explicit OK or Leave. A decline uses the existing departure/party-release lifecycle. Accepting preserves the connection and party ID. Player count remains fixed while guests are connected.

The host then regenerates the selected map, keeps time paused, resets the previous round's generic lockstep session state and sends the compact authoritative map snapshot over the existing channel. The guest invalidates its previous map synchronization mark, installs the map, waits for the existing prepared-rendering publication, centers on its own base and acknowledges readiness. The host starts a fresh lockstep epoch and releases its pause only after all accepting participants have acknowledged. The shared logical epoch begins at zero; physical display latency varies across devices. A response without the matching round ID and peer identity is ignored. A concurrent proposal is rejected. Missing responses time out after 60 seconds; before replacement the previous pause state is restored, after replacement the game stays paused so the host may retry. The ordinary single-player map-change path is unchanged.

Verification: unit cases U09234–U09237; functional two-context browser test E09228 (isolated signaling only). No performance claim. Run the dedicated headless multiplayer suite with `npm run test:e2e:multiplayer:headless -- --grep E09228` when its local port is free.

## Verification, 2026-12-22

- Actual local browser E09228 passed (15.7 s): two isolated Chromium contexts using the existing loopback in-memory signaling helper; the host applied seed 12 and a 40×40 map after starting from seed 4 and 32×32. The guest saw the consent prompt, accepted, kept its original connected timestamp and party ID, and both entered the unpaused new map. A second restart was accepted by the host while the guest chose Leave; the guest disconnected and the host resumed. The test did not issue game orders.
- The full unit suite passed (6,387 tests / 460 files); lint and stable-ID checking passed. This was a functional browser run, not GPU performance certification or a physical cross-device acceptance run. The dedicated real-Netlify-function test configuration is wired for future headless multiplayer checks; the local isolated in-memory test is the actual run reported here.

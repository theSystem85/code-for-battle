# Local Code for Battle UI MCP pilot

TODO: FEAT-e00288922c92435bb8b1956bad0864da. Follow-up to the separate supervised voice-call exploration TEST-15946799da5a4c3daf983805729bbaa3.

The optional local stdio process launches a new game and disposable Chrome context against a Vite server bound to 127.0.0.1:4307. It never attaches to an existing browser, uses a personal profile, accepts an arbitrary URL or forwards hosted API credentials. All non-origin and signaling requests are blocked, and no MCP HTTP listener, WebRTC relay, invite generation or external model service is exposed. There is no remote or multiplayer game-control capability in this initial pilot. The browser checks that the original fresh instance, map and local role remain valid on each call.

## Tool contract

| Tool | Scope |
| --- | --- |
| game_status | Version, fresh local role, ready/paused flags; no player names, tokens or opponent information. |
| open_panel | Fixed buildings, multiplayer, map settings or notification panel. It only opens the panel, and does not click an already-active Buildings tab, because that would place ready buildings. No invitations or settings changes. |
| own_yard_viewport | Own construction yard existence, visibility and viewport dimensions; no map coordinates or other parties. |
| civilian_selection | Aggregate selected own harvester, ambulance, fire engine and rescue helicopter counts; no IDs, locations, routes, resource details or other types. |
| power_plant_status | Own Power Plant button availability, queue/ready and placement mode, pause and an allowlisted visible error category. |
| neutral_notifications | Only exact fixed neutral construction codes from the visible notification history; open that panel first. Raw text is never returned. |
| queue_one_power_plant | Only with explicit process startup flag `--allow-civilian-build`. One ordinary button click in the disposable game, then no retries. It does not choose a location, place a building or queue other items. |

The normal game UI now displays a neutral `Power Plant placement blocked.` notice on an invalid ordinary power-plant placement, instead of only playing an error sound. The user can perform placement manually in the headed disposable browser; the MCP can report the fixed error category via the notification panel. No map-placement computation, arbitrary clicks, arbitrary evaluation, file or command operations, attack or guidance capabilities are exposed.

## Run locally

After normal project dependencies and Chrome are installed, register a local MCP stdio process in your own client (example TOML syntax):

```toml
[mcp_servers.cfb-local-ui]
command = "node"
args = ["/absolute/path/to/code-for-battle/scripts/mcp-cfb-local.mjs"]
```

Append `--allow-civilian-build` only if you explicitly want the single opt-in queue action. Default is a headed disposable browser; `--headless` is available for functional checking. Run Node directly, not through an npm wrapper that writes banners to stdout. Protocol supports the classic MCP initialize/list/call lifecycle (tested revision 2025-11-25); modern SDKs may use their documented legacy fallback, not a pinned 2026 stateless discovery protocol. Shut down the local client/subprocess to close the disposable browser and loopback server. Do not configure shared remote access, an existing LAN game, or a public endpoint.

References: [official MCP stdio server guide](https://ts.sdk.modelcontextprotocol.io/server), [SDK protocol-version fallback](https://ts.sdk.modelcontextprotocol.io/v2/protocol-versions).

## Verification

- `node scripts/mcp/smoke-local.mjs`: actual JSON-RPC stdio client starts the isolated local bridge, verifies six default capabilities plus the explicitly enabled seventh tool, reads local status and own yard viewport, opens the multiplayer and building panels, reads zero selected civilian figures, queues one Power Plant, waits for ready=1, confirms an already-active Buildings panel does not place it and repeat queue is rejected, reads only neutral readiness/placement codes, rejects unknown tools and URL arguments, and closes the process cleanly.
- E09300: actual normal browser, fresh default map, ordinary Power Plant queue then click on already occupied own yard; blocked notification appears and ready building remains awaiting placement. No particular prepared map/save is required.
- U09340–U09342: protocol negotiation, capability opt-in, extra argument and arbitrary tool rejection, and error redaction. No hardware FPS claim.

On December 22, 2026, the actual headless stdio/browser smoke returned version 0.125.183, a visible own yard within a 1030×800 CSS viewport, and ready=1 after precisely one opt-in normal production click. E09300 passed in 5.3 s. Full unit suite: 6,386/6,386 across 460 files; lint and ID validation passed. The pilot has not been registered in a personal MCP client or exercised against the live LAN session.

## Supervised session: observations and next iteration (2026-12-22)

A separate supervised LAN game exposed practical UI limitations. This was Computer Use, not the MCP pilot above. The game ended after a connection interruption; the observations below are requirements for a future narrowly scoped extension, not evidence that the present bridge controlled a connected game. No session identifiers, participant identities, addresses, private messages or opponent information are retained.

| Observation | Existing pilot | Next safe iteration / check |
| --- | --- | --- |
| The initial camera framed a different area; the own construction yard was difficult to locate. | `own_yard_viewport` reports own yard presence/visibility. | Expose a stable own-yard visibility/focus affordance. Prefer the normal camera shortcut/action, confirm the correct local role and verify the resulting image through Computer Use. Never reveal other parties or remote world state. |
| A placement preview appeared green, yet the click did not place the building. A visual success indication was insufficient. | `power_plant_status` and an allowlisted neutral blocked notice report readiness/one failure category; no placement automation. | Provide read-only authoritative UI status such as ready, preview, rejected or placement completed, with neutral allowlisted rejection reasons. Distinguish preview from confirmed placement; do not infer acceptance from color. Keep placement manual and visual. |
| The two halves of the production control behaved differently at a zero stack; clicking without understanding the hit area was unreliable. | Optional `queue_one_power_plant` uses one existing production control click. | Read the currently relevant UI affordance, queued/ready counts, whether the control is available and why it is disabled. Document the two halves and verify against normal UI behavior before any new action. Avoid speculative clicks and duplicate queue requests. |
| Production, readiness and the eventual build are separate events; checking screenshots repeatedly was slow. | Pilot reports Power Plant availability, status and ready count; one bounded queue request; neutral notification history. | Expose owner-visible, read-only production status: accepted/refused, known own costs/resource balance/power prerequisites, queue count, completion. Prefer a small typed event stream or bounded event history with cursor, deduplication and explicit completion over repeated screenshot polling. These owner-facing values are pending, not current exports. |
| During ordinary service play, two refuel completions were confirmed by the host; one expected completion was missed. | `civilian_selection` reports only aggregate counts for the existing allowlisted civilian figures. It does not expose fuel or control other service units. | Read owner-visible fuel/status for selected own civilian/service figures, ordinary service queue acceptance and completion, and AGF confirmation as a read-only outcome of manual multi-target selection. Return bounded neutral statuses, not unit IDs, routes or positions. Do not retry an uncertain service action merely because a completion notice was missed. |
| A host/guest ICE interruption ended the session. Reconnect and actual readiness need explicit indications. | `game_status` is local-disposable only; it rejects unsupported sessions. | Keep host/guest connection, interrupted, reconnecting and resumed states distinct, without tokens or private network details. Treat logical session recovery as a separate capability subject to design and explicit consent; never infer readiness from a previously opened tab, nor automate network access. |

### Follow-up QA and workflow

1. Start a newly isolated local browser, negotiate the fixed capability list and verify the local role and build. Open the required normal panel and check that opening an active panel does not trigger a side effect.
2. Locate the own yard using owner-visible read-only status, then use Computer Use for the actual visual verification; screenshots complement typed feedback, not replace it.
3. For the one existing opt-in civilian Power Plant action, verify queue acceptance, ready count and no accidental repeat. A green preview is not a completion receipt; placement remains manual. Confirm a blocked placement preserves the ready item.
4. Future owner-only read extensions should use fixed neutral event categories, a bounded history, explicit unknown/pending state, and tests for missed/duplicate notifications; ordinary service and AGF completion are observations only. Do not expand this prototype into an unbounded controller.
5. The current bridge rejects any connected/remote session. Before a separate approved session-status feature is considered, test read-only connection-state transitions with synthetic states; the ICE interruption in the supervised match is not a validated reconnect regression for this local MCP pilot.

No arbitrary command bridge, general game automation, existing-browser attachment, broader data export, remote listener, or new action is authorized by these notes. The priority is reducing redundant UI polling, not enlarging the process's privileges. Keep the existing opt-in action bounded and inspect the next candidate scope independently.

### Integrated-base recheck

On the production-stack Dev base (0.127.184), the same isolated stdio smoke passed again: own yard visible, exactly one permitted Power Plant queue accepted and ready, duplicate rejected, neutral notice history returned, and the disposable process shut down. E09300 passed in 5.7 s in isolated Chrome. No connected game, additional capability or GPU performance claim was tested.

One initial launch on the status-initialization-repaired base returned the existing fail-closed `UNSUPPORTED_SESSION` result during startup; a fresh retry succeeded. The pilot now waits up to the existing 60-second initialization deadline for the complete original local scope and captures the instance identity from that readiness result. Subsequent tool calls retain the exact scope check. Three successive fresh isolated stdio smoke runs passed on 0.127.185, each with a single bounded queue action and clean shutdown. This does not auto-retry a production action or permit a different game.

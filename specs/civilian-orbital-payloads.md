# Civilian orbital payloads (solar array and compute station)

FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405, civilian solar array)
FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406, civilian compute station)
FEAT-e011701c0c9e413aa30ac08afd441cd1 (#1404, completion feed prerequisite)

This spec replaces the rejected ground-building candidate (branch
`agent/cfb-civilian-orbital-prerequisite-1226`, commit `f45e356b`, preserved
but never merged). Civilian orbital infrastructure is **not** a satellite-shaped
ground building: each payload is an ordinary fictional **orbit purchase** that
builds through the normal Buildings production queue and is displayed as an
abstract owned count. Nothing is ever placed on the map.

## Unlocks

Two separate Research Center perks under Orbital Engineering (`tc.orbit`),
each unlocked individually with its own 2-star purchase:

| Perk | Name | Unlocks | Badge |
|---|---|---|---|
| `tc.orbit.solar` | Civilian Solar Array | `civilianSolarArray` Buildings entry | reuses `images/perks/tc.orbit.webp` |
| `tc.orbit.compute` | Civilian Compute Station | `civilianComputeStation` Buildings entry | reuses `images/perks/tc.orbit.webp` |

Both entries also require the ordinary civilian prerequisites as an AND gate
(`operationalPrerequisiteAll`): an operational **Rocket Launch Base** and
**Spaceship Factory** (the existing Spacecraft/Spaceship Factory), plus the
Technology Research Center required by every perk-gated building.

## Build flow and pricing

- Both entries appear in the **Buildings tab** using the existing original
  sidebar artwork (`orbital_solar_array_sidebar.webp`,
  `orbital_compute_station_sidebar.webp`). Button artwork is never copied into
  map sprites; there are no map sprites.
- Clicking a button queues the payload through the ordinary production queue
  (`productionQueue.addItem`). There is **no placement mode**, no
  ready-for-placement state, no map building, no drag-and-drop placement, no
  map-editor brush and no sell/refund path for payloads.
- Pricing uses the original generic volume helper
  (`src/game/civilianVolumePricing.js`): start 2000, ×0.8 per additional
  committed purchase of the same category, floor 500. The solar and compute
  ladders are independent. Menu quotes include owned completions plus queued items. The active purchase price uses only the completed owned count, never queued future purchases.
  Each queue item carries a unique `civilianPurchaseKey` so completion
  recording is exactly once, even across save/load and pause/resume.
- The price snapshot is taken when production starts
  (`currentBuilding.civilianPrice`) and drives payment and duration.
- On real completion the owned count increments once, one presentation-only
  completion event is emitted (below), a notification shows, and the button
  label refreshes to the next volume quote and the abstract owned display
  (`1 owned · 100 abstract power units` / `25 abstract compute units`).

## Completion feed (#1404 prerequisite)

`src/game/civilianOrbitalCompletionEvents.js` provides one narrowly gated,
presentation-only feed:

- `recordCivilianOrbitalPayloadCompletionEvent` is called by the authoritative
  production completion path only, and only when the owned-count ledger actually
  recorded the purchase (exactly-once per purchase key).
- Each event references the owner's **existing own** Rocket Launch Base at
  completion time (`findOwnCivilianLaunchBase`: first living, non-selling base;
  `null` when none exists).
- The feed is bounded to 16 recent events, frozen, and subscribable. It never
  fires for saves, loads or replayed state. The event changes no gameplay state. The map-art playback subscribes to this feed, queues the existing own-base civilian visual sequence on completion, and clears stale playback when the map changes.

## Persistence and scope

- Owned counts live in `gameState.civilianOrbitalHoldings`
  (scope `civilianOrbitalHoldingsV1`, owner-restricted), following the
  `scopedProductionLedger` owner-storage contract via the restricted `isCivilianOrbitalLocalScope` gate, which accepts idle ordinary AI-seat invitation metadata without modifying the shared ledger scope or invitation state.
- Ordinary local games that predate the ledger (old saves, built-in missions)
  lazily start an empty ledger on the first recorded purchase, so every
  ordinary local path can own purchases without silent divergence. Corrupt or
  foreign ledgers are never overwritten.
- Saves carry the ledger (`saveGame.js`); old saves restore `null`.
  `GAME_STATE_SCHEMA_VERSION` is 22: version 21 belongs to the ground-unit
  cover feature that landed on dev in parallel, so the civilian ledger
  migration is `migrations[22]` defaulting `civilianOrbitalHoldings` to
  `null`, keeping every version advancing one step at a time.
- Sessions that cannot own the counts are **explicitly gated**: another human
  connected (`isMultiplayerActive`) blocks queuing with a notification and a
  disabled-button reason; replay/editor/automation modes are explicitly gated. In-flight ordinary purchases pause while an actual guest is connected and resume without extra charge after the local scope returns.
- No linkage to real power systems, combat, surveillance, reconnaissance,
  drones, weapons, tactical decisions, targeting, guidance or flight
  engineering. Capacity numbers are display-only fiction.

## Tests

Unit:

- `tests/unit/civilianOrbitalPayloads.test.js` — U13022–U13035: registry,
  independent ladders, committed-count quotes, exactly-once recording, scope
  gating, serialization/restore validation, lazy ledger, display.
- `tests/unit/civilianOrbitalCompletionEvents.test.js` — U13016–U13021: event
  contract, launch-base lookup, bounded feed, subscriptions.
- `tests/unit/civilianOrbitalBuildFlow.test.js` — U13007–U13015: real queue
  timing and completion, individual perk gates, prerequisite AND gate,
  multiplayer/replay gates, volume discount across purchases, pause/resume
  exactly-once, serializable queue round-trip, no map placement.
- Existing suites updated for the two non-map registry entries:
  U07220 (graphics tuner opening camera) and U02958 (Full Base Test locked
  base) exclude abstract payloads from map-building completeness; the Full
  Base Test mission save lists both types in `availableBuildingTypes`.

E2E (real Research Center UI, real queue timing, desktop + 390px):

- `tests/e2e/civilianOrbitalPayloads.test.js` — E11281 (desktop 1280px),
  E11282 (390px phone). Loads the locked Full Base Test fixture, grants
  research stars (transparent fixture, same pattern as the Research Center
  E2E), unlocks perks through the real hold-to-unlock UI, builds through the
  real queue, asserts locked/unlocked button states, original artwork, no
  placement artifacts, exactly one completion event referencing the own launch
  base, volume pricing across purchases, and save/reload/load persistence.

**Parent review:** actual Mac Studio Chromium desktop and phone-width E11281/E11282 passed. Full local unit/lint verification also passed; no physical phone or production deployment claim. Abstract counters are not yet connected to a game power grid or usable compute service.

## Manual test plan

1. Start a single-player game; build a Technology Research Center, Radar
   Station, Command Center, Rocket Launch Base and Spaceship Factory.
2. Open Research Perks on the Research Center. Under Orbital Engineering both
   "Civilian Solar Array" and "Civilian Compute Station" appear, each locked
   until `tc.orbit` is owned; hold-to-unlock each individually.
3. In the Buildings tab, the unlocked payload button shows its original
   sidebar artwork, a `$2000` price and `0 owned · …` display. The locked
   perk's button stays hidden.
4. Click the unlocked button: it queues like any building. No placement mode
   starts, nothing can be placed on the map.
5. After real completion: notification, owned display `1 owned · …`, next
   price `$1600`. Buy again: `$1280`, then `$1024`, floor `$500`.
6. Save, reload, load: owned counts and the next price persist.
7. In a session with another human connected, both buttons are disabled with
   the single-player notice and queuing is refused.
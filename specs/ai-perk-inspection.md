# Read-only AI perk inspection

## Behaviour

- A stationary right-click or existing long-press gesture on a living AI-owned Command Center / Technology Research Center opens **View AI Automation Perks** / **View AI Research Perks**, respectively, while Shadow of War is explicitly disabled. Existing selected ground-unit interactions retain priority. The normal player-owned menu remains unchanged.
- Reuse the established perk tree and its dependency connections, tooltip details, star costs and owned/available/locked states. Clearly label the inspected AI owner and read-only state; suppress all hold-to-purchase bindings, hints and progress rings. The local player's own tree remains purchasable as before.
- Read existing local or host-provided game state without creating an absent ledger or transmitting any new data. Only an explicitly AI-owned and AI-active opponent party may be inspected; own, human-controlled, unknown, replay, spectator and editor contexts are not eligible. Revalidate at menu activation and before rendering. If eligibility changes with the dialog visible, close before the next paint; settings and party ownership events also close immediately.
- No gameplay, research-purchase rules, AI decisions, visibility mechanics, simulation clocks, replay commands or network state shape change. No new or altered image assets. No per-entity work or canvas rendering; the open inspection watches eligibility once per animation frame and stops when closed. The party list contains at most four records. Qualifying 60 FPS reference hardware was not measured; no performance claim.

## Verification

- Unit U13980–U13983: own/AI ledger isolation, read-only gestures, absent ledger nonmutation, fog/human/unknown/own gating, ownership change, own purchase tree re-opening and actual radial menu event gating.
- Playwright E13982/E13983: actual desktop right-click and 390×844 mobile touchscreen hold and selection through the existing game canvas and radial menu, real perk dialog, no purchase, immediate revocation. No actual connected remote guest test; this is a display-only change using previously synchronized state, not a network rollout.

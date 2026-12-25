# Rescue helicopter (fictional game support)
TODO: FEAT-a01662e901494939b64e1253646f4d20

An unarmed game support unit, produced by an operational Helipad with an operational owned Hospital as prerequisite. Initial fictional balance values: 1,200 credits, one crew allotment. The helicopter does not participate in combat. Use normal selection and click a friendly owned ground unit that has missing crew slots, or drag an AGF box over multiple such units. The resulting order queues each recipient once; each service replenishes all missing crew slots of exactly one recipient, then consumes the allotment. Land and wait one simulation second beside the recipient; return beside an owned operational Hospital and land for one simulation second to replenish before the next queued recipient. If a valid Hospital is unavailable, the empty unit waits. Skip recipients no longer eligible.

Autonomous support is off by default; enable or disable via the unit's radial context menu after Logistics Protocols in the Command Center. Manual orders retain priority. Save/load, replay and state synchronization record the queue, allotment, auto flag and current service state. A removal uses a render-only descent animation; no ground wreck is created. Rotor animation and scale/lift transition are visual-only and simulation-time driven.

Visual art: owner-approved local FLUX3 image candidates revised near-vertical Body E, larger Rotor D and reference-conditioned Build Button Edit A; model black-forest-labs/flux-3-image-klein revision 3b767ff9b5261d71645e2ec49d87d298d955238d, mflux 0.24.0, q8 1024², 16 steps, seed 729 for rotor and reference-conditioned Build Button Edit A, revised Body E chosen in a second local generation. Approved Button Edit A source SHA256: 2b7743eee4fd733667ef9a8667dc10a5013a9cf6685c4502d6e373530d11b996. Separate transparent south-facing map body and decorative rotor; prepared sprite tiers, photorealistic sidebar panel. Visual transitions must not alter gameplay state.

## Mixed AGF service selection
TODO: BUG-1541cb0fc75d4c9e972d7038e38d58bb

AGF is a recipient drag box, not merely a multi-selection. A mixed selection of helicopters and ambulances allocates each eligible crew resource request once. Prefer the least-loaded eligible helper, using existing game path planning cost and stable provider identifiers for ties. Preserve recipient order within each queue. Independent resource requests for the same recipient remain distinct. Persist the remaining queues, resuming their current incomplete jobs after a saved load, and record explicit assignments for replay.

## Continuous visual heading

The rescue helicopter body and its rotor pivot turn continuously toward the logical heading along the shortest angular arc (half a turn in 500 ms of simulation time). The pose is local presentation state only, shares the existing weakly-held visual cache, and freezes when simulation time is paused. The flight path and authoritative game state are unchanged.

## Enlarged map artwork
TODO: IMP-64c22f17a8dc47d9b06e74eb64cee375

The unarmed medical rescue helicopter's map body and its independent rotor render at a fixed 1.32× visual scale (`RESCUE_HELICOPTER_MAP_RENDER_SCALE`), at least 30% larger than before, growing together around the shared rotor pivot. The enlargement is renderer-only: the pose scale, lift transition, ground shadow, selection presentation, pointer hit radius, collision, service, flight and combat rules are unchanged, and the build button artwork is unchanged. No image asset is added or regenerated; the existing prepared body and rotor sprites are drawn larger. The selected rescue-allotment chip offset scales with the body so it keeps its previous relative position. See `docs/changes/2026-12-25-rescue-helicopter-map-scale.md` for the matched-zoom before/after evidence and the E09925 scenario.

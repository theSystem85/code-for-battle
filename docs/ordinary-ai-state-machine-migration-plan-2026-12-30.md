# Code for Battle — Ordinary deterministic AI visualization and CFBL migration plan

**Revised architecture and feasibility plan · Astra 6.3**

| | |
|---|---|
| Baseline | Dev `cf1c477320e73e17acd8b37361e31981e82b1333` |
| Tree | `e1f7e8af` |
| Evidence | Seven supplied curated source and specification files |
| First priority | Graphical, in-game, read-only state-machine explorer |
| Subsequent priority | Verified, incremental migration to explicit CFBL-backed workflows |
| Status | Planning only |

---

## 1. Executive recommendation

**Make existing ordinary deterministic behavior visible before changing how it executes.**

The first production batch should deliver an in-game graphical explorer that presents verified ordinary workflows as hierarchical state machines. Players and developers should be able to inspect their structure, follow transitions, drill into subordinate workflows and understand which existing conditions govern their progression.

The explorer must accurately distinguish between behavior derived from existing source, behavior that remains unrepresented, declarative candidates undergoing comparison and genuinely active CFBL execution.

The proposed migration sequence is:

1. Inventory safe ordinary behavior and deliver its graphical representation.
2. Establish exactly which ordinary semantics existing CFBL can represent.
3. Introduce side-effect-free declarative shadow evaluation.
4. Incrementally activate verified workflows with reversible integration.
5. Remove duplicated high-level ordinary implementations after demonstrated parity and a rollback window.
6. Consider editing and authoring separately.

This ordering provides immediate inspection value while preserving existing gameplay and avoiding premature assumptions about CFBL runtime capabilities.

### Feasibility assessment

| Objective | Assessment |
|---|---|
| Static graphical representation of evidenced ordinary behavior | Feasible |
| Hierarchical navigation and source provenance | Feasible |
| Live indication of existing reservation metadata | Feasible subject to authorized runtime access |
| Complete live ordinary AI visualization | Insufficient evidence |
| CFBL representation of reservation lifecycle | Strong candidate, language verification required |
| CFBL representation of resource and service decisions | Conditional on additional approved ordinary evidence |
| Deterministic execution migration | Conditional on evaluator and integration contracts |
| Connected experimental reservation execution | Blocked by existing authority gaps |
| Full replacement of ordinary deterministic code | Premature |

The recommended destination remains a hybrid architecture in which declarative workflows express verified high-level ordinary behavior and existing bounded engine primitives retain responsibility for validation and simulation effects.

---

## 2. Scope and non-negotiable boundaries

### 2.1 Included

- Existing local deterministic ordinary economic behavior.
- Civilian construction planning and reservations.
- Existing ordinary resource workflows.
- Existing noncombat service workflows.
- Existing ordinary queue admission, completion and receipt information.
- Graphical representation of verified workflow states and conditions.
- Deterministic timing, stable ordering and compatible persistence.
- Existing manual planning interfaces and independent model-role boundaries.

Resource and service workflows are included as intended migration categories. Their actual behavior must be established before representing them as known state machines.

### 2.2 Explicit exclusions

The following remain opaque and untouched:

- Combat and tactical AI.
- Weapon-specific routines.
- Attack units, drones, targeting, guidance and fire control.
- Their behavior, conditions, internal states and control flow.
- Generalized command dispatch or arbitrary CFBL execution.
- Changes to external model reasoning, prompts, model selection or decision behavior.

The explorer must not inventory, infer, expose or reconstruct excluded routines, including through a supposedly generic workflow discovery mechanism.

The scope boundary applies equally to source analysis, visualization, runtime observation, persistence, implementation and testing.

### 2.3 Evidence boundary

The supplied snapshot is a limited foundation. It contains neither a complete ordinary AI implementation nor the CFBL runtime.

Accordingly:

- Source-derived findings are identified explicitly.
- Specification descriptions remain distinguishable from verified implementation.
- Proposed architecture is identified as proposed.
- Missing ordinary behavior remains unknown.
- No repository-wide coverage percentage is claimed.

Any later work requiring additional source evidence must use a separately approved, ordinary-only evidence set.

---

## 3. Evidence inventory and initial capability coverage

### 3.1 Supplied evidence

| Evidence | Established capability | Limitation |
|---|---|---|
| `automationDraft.js` | CFBL parsing, printing, conversion, draft operations, diagnostics and revision-aware saving | Evaluator and language implementation absent |
| `automationIdentity.js` | Structural state, transition and ELSE identity reconciliation | Runtime workflow identity unverified |
| `ordinaryBlueprintPolicy.js` | Versioned civilian reservation eligibility | Does not establish broader workflow eligibility |
| `ordinaryBlueprintReservation.js` | Creation checks, overlap, blockage, timeout, retry, serialization and mode eligibility | Complete production integration absent |
| `ownEconomyHistory.js` | Scoped local pilot receipts and exact-item completion observation | Pilot-specific observation assumptions |
| `2026-12-23-ordinary-blueprint-reservation.md` | Intended reservation lifecycle, integration descriptions and unresolved requirements | Contains multiple development stages |
| `jev-ordinary-queue-receipts.md` | Existing user-visible receipt contract and reported validation | Underlying tests and UI implementation absent |

### 3.2 Quantifiable safe coverage

The supplied evidence establishes the following limited counts:

| Observable scope | Count |
|---|---:|
| Supplied source files | 5 |
| Supplied specifications | 2 |
| Explicit civilian reservation building types | 7 |
| Existing pilot receipt building types | 4 |
| Reservation policy versions shown | 1 |
| Reservation evaluator result categories | 4 |
| Maximum retained local pilot receipt rows | 20 |
| Continuous blockage timeout | 10,000 simulation ms |
| Complete ordinary resource decision implementations supplied | 0 |
| Complete noncombat service decision implementations supplied | 0 |
| CFBL evaluator implementations supplied | 0 |
| Executable test files supplied | 0 |

The reservation evaluator categories are `not_reserved`, `ready`, `waiting` and `blocked_timeout`.

These counts describe the supplied evidence only. They are unsuitable as estimates of overall game coverage.

### 3.3 Initial ordinary workflow inventory

| Workflow | Evidence status | Explorer eligibility |
|---|---|---|
| Civilian reservation eligibility | Direct source | Detailed condition view |
| Reservation creation | Direct source | Detailed condition view |
| Footprint overlap checks | Direct source | Nested validation view |
| Continuous blockage evaluation | Direct source | Detailed state graph |
| Explicit retry | Direct source | Detailed transition |
| Reservation serialization | Direct source | Persistence annotation |
| Local reservation mode eligibility | Direct source | Availability annotation |
| Production queue retention | Specification | Documented lifecycle boundary |
| Existing cancellation and refunds | Specification | Documented external outcome |
| Placement confirmation | Partial specification | Explicit unresolved boundary |
| Pilot request attribution | Direct source | Separate observational view |
| Pilot queue result and completion | Direct source | Separate receipt graph |
| Ordinary resource decisions | Unknown | Unrepresented category |
| Noncombat service decisions | Unknown | Unrepresented category |

The pilot receipt graph belongs to the existing model-interface observation domain. It must remain visually and semantically separate from the local deterministic AI.

---

## 4. First priority — Graphical in-game state-machine explorer

### 4.1 Product objective

Provide a read-only in-game view through which a user can answer:

- Which existing ordinary workflow am I inspecting?
- Where does it sit in the workflow hierarchy?
- Which states and transitions are established by source evidence?
- What conditions govern those transitions?
- Which state is currently observable?
- Which parts remain hardcoded?
- Which parts have a declarative representation?
- Which implementation currently owns execution?
- Where is the evidence incomplete?

The interface must remain useful before any production workflow is converted to CFBL.

### 4.2 Proposed hierarchy

The following is an information architecture for the explorer. It does not assert that these parent machines already exist in executable form.

```text
Ordinary deterministic workflows
│
├── Economy and resources
│   └── Existing resource workflows
│       └── Unrepresented pending ordinary evidence
│
├── Civilian construction
│   ├── Reservation eligibility
│   ├── Reservation creation
│   │   └── Footprint validation
│   ├── Production lifecycle
│   │   └── Documented integration boundary
│   ├── Blocked reservation lifecycle
│   │   ├── Waiting
│   │   ├── Timeout
│   │   └── Explicit retry
│   └── Save and restore metadata
│
└── Noncombat services
    └── Existing service workflows
        └── Unrepresented pending ordinary evidence

Separate observation view
└── Own ordinary pilot receipts
    ├── Request attribution
    ├── Queue outcome
    └── Production completion
```

The explorer should distinguish organizational folders, source-derived machines, nested condition views and actual runtime state machines.

A category folder must not appear to be a running parent machine.

### 4.3 Proposed in-game layout

```text
┌───────────────────────────────────────────────────────────────────┐
│ Ordinary workflows  ›  Construction  ›  Reservation blockage      │
├─────────────────┬───────────────────────────────┬─────────────────┤
│ WORKFLOWS       │ STATE GRAPH                   │ INSPECTOR       │
│                 │                               │                 │
│ ▾ Construction  │       Evaluation              │ Waiting         │
│   Eligibility   │         ◇                     │                 │
│   Creation      │        / \                    │ Derived view    │
│ ▾ Reservation   │       /   \                   │ Legacy logic    │
│   Blockage      │    Ready  Waiting             │                 │
│   Retry         │              │                │ Condition       │
│                 │        10,000 sim ms          │ Blocked below   │
│ Resource        │              ▼                │ timeout         │
│   Unknown       │        Timed out              │                 │
│                 │              │                │ Evidence        │
│ Services        │        Explicit retry         │ Source symbol   │
│   Unknown       │                               │ Policy version  │
├─────────────────┴───────────────────────────────┴─────────────────┤
│ Source-derived representation · Existing implementation active   │
└───────────────────────────────────────────────────────────────────┘
```

This layout is illustrative. The final implementation should follow existing game visual conventions after those conventions are available for approved review.

### 4.4 Navigation requirements

The explorer should support:

- Hierarchical workflow tree.
- Expandable parent and subordinate workflow nodes.
- Graphical nodes and directed transitions.
- Visible transition condition labels.
- Drill-down into an evidenced subordinate workflow.
- Drill-up to the immediate parent.
- Clickable breadcrumbs.
- Back and forward navigation.
- Pan, zoom and fit-to-view.
- Selection of nodes and transitions.
- Read-only condition and provenance inspection.
- Search within the approved ordinary inventory.
- Keyboard-accessible navigation.
- A readable textual alternative to graphical transitions.

Navigation state should be independent of simulation state.

Selecting, expanding or inspecting a node must never initiate a gameplay operation.

### 4.5 No editing or activation

The first explorer release contains no:

- Transition editing.
- Node creation or deletion.
- Condition editing.
- Workflow replacement.
- Execution or activation controls.
- Retry or cancellation buttons.
- Queue submission controls.
- Model invocation controls.
- Source import or executable text entry.

Existing user operations continue through their existing interfaces.

The explorer may display that an explicit retry is required, while leaving the actual retry operation exclusively in its existing authorized interface.

---

## 5. Representation truthfulness

This is the most important architectural constraint for the explorer.

### 5.1 Separate representation and execution status

Use independent dimensions for what is displayed and what actually executes.

| Representation | Meaning |
|---|---|
| **Derived** | Observational graph reconstructed from verified existing ordinary source |
| **Documented** | Behavior described by an approved specification without complete implementation evidence |
| **Unrepresented** | Known ordinary category whose internal behavior has not been established |
| **CFBL candidate** | Reviewed declarative definition prepared for comparison |
| **CFBL verified** | Declarative definition that has passed the applicable capability and parity checks |

| Execution status | Meaning |
|---|---|
| **Legacy active** | Existing direct ordinary implementation owns behavior |
| **Shadow only** | Candidate evaluates without producing simulation effects |
| **CFBL active** | Verified declarative implementation owns that workflow's execution |
| **Unavailable** | Current execution ownership cannot be established |
| **Inactive** | Workflow is known to have no current active instance |

A source-derived graph can be complete for its narrow scope while the existing direct implementation remains active.

The presence of canonical CFBL text must never automatically produce a CFBL-active badge.

### 5.2 Visual conventions

Use redundant visual encoding so status remains understandable without relying on color.

| Element | Suggested presentation |
|---|---|
| Source-derived state | Solid neutral outline and `Derived` badge |
| Documented outcome | Dashed outline and `Documented` badge |
| Unrepresented ordinary category | Muted placeholder with explicit evidence gap |
| Nested workflow | Expandable node with subordinate-machine indicator |
| Observed current state | Distinct ring and `Observed` label |
| Shadow candidate | Separate comparison layer with `Shadow` label |
| Active CFBL workflow | Explicit execution-owner badge |
| Unknown runtime state | No active highlight and `Unavailable` label |

The graph must distinguish a selected node from an observed current state.

### 5.3 Current-state indication

Display a current-state marker only when existing authorized state genuinely supports it.

Examples from the reservation implementation:

| Available evidence | Permitted indication |
|---|---|
| Explicit timed-out reservation metadata | Timed out |
| Verified current blocked evaluation below threshold | Waiting |
| Verified current successful placement evaluation | Ready |
| Recognized reservation without sufficient current evaluation | Reservation present, current state unavailable |
| Untagged native blueprint | Outside this reservation lifecycle |
| Missing authorized observation | Current state unavailable |

A historical timestamp alone is insufficient to establish the current obstruction condition.

Likewise, an accepted pilot receipt establishes an observed queue admission outcome. It does not establish subsequent placement, present queue membership or current production progress.

For multiple simultaneous reservations, show individually authorized instances or an explicitly qualified aggregate. Do not select an arbitrary instance and present its state as the global AI state.

---

## 6. Initial source-derived graph specification

### 6.1 Reservation eligibility and creation

The supplied source supports a graphical condition view covering:

- Membership in the existing civilian reservation allowlist.
- Safe, nonnegative integer coordinates.
- Existing footprint overlap checks.
- Existing placement callback result.
- Creation of versioned reservation metadata on success.

The allowed civilian types are:

- Power plant
- Ore refinery
- Hospital
- Gas station
- Vehicle factory
- Vehicle workshop
- Fire department

The explorer should represent the existing validation dependencies without reproducing their implementation.

The placement callback's internal checks remain an opaque dependency unless separately evidenced within the approved ordinary scope.

The specification's additional ownership, resource and queue-admission requirements must be labelled as documented integration requirements wherever direct implementation evidence is missing.

### 6.2 Blocked reservation lifecycle

The supplied reservation evaluator provides a strong initial graphical example.

```text
                 Reservation evaluation
                          │
                Recognized reservation?
                   /             \
                 No               Yes
                 │                 │
           Not reserved     Already timed out?
                              /           \
                            Yes            No
                             │              │
                         Timed out     Can place now?
                                        /         \
                                      Yes          No
                                       │            │
                                     Ready    Continuous blockage
                                              reaches 10,000 ms?
                                                /          \
                                              No            Yes
                                               │             │
                                            Waiting      Timed out
                                                             │
                                                      Explicit retry
                                                             │
                                                   Reset blockage data
                                                             │
                                                    Later evaluation
```

This is a derived representation of evaluation logic. It is not evidence that an executable CFBL machine already exists.

The graph and inspector must preserve the actual evaluation precedence:

1. Determine whether the reservation policy applies.
2. Preserve an existing timeout.
3. Return ready when placement is currently permitted.
4. Otherwise evaluate continuous blockage using simulation time.
5. Return waiting or timeout according to the threshold.

A previously timed-out reservation remains held even if the obstruction disappears.

The documented placement, queue removal and cancellation outcomes should appear at the verified lifecycle boundary rather than as invented internal transitions.

### 6.3 Time and persistence annotations

The inspector should explain:

- Simulation time governs blockage.
- Pause and game-speed scaling apply according to the existing documented clock.
- The threshold is inclusive at 10,000 simulation milliseconds.
- An existing timeout persists until explicit retry or an existing authorized lifecycle operation.
- Retry resets blockage metadata.
- Serialization preserves recognized versioned metadata.
- Untagged legacy plans retain their existing representation.

The explorer must not independently advance timers or update reservation metadata.

### 6.4 Ordinary pilot receipts

A separate observation view may represent the source-backed receipt lifecycle:

```text
Recognized pilot activation
             │
    Existing queue observation
         /           \
     Rejected       Accepted
                        │
              Exact observed item
                        │
              Production completed
```

The inspector must additionally disclose the existing observation restrictions:

- Recognized pilot types only.
- Eligible local ledger.
- Matching request type.
- Existing queue-item and button correlation.
- Applicable owner checks.
- Finite simulation timestamps.
- Exact-item completion association.
- History bounded to 20 rows.
- Receipt invalidation across ledger replacement.

Unobservable or suppressed outcomes must remain unobservable. They must not be reclassified as rejection.

---

## 7. Explorer architecture and provenance

### 7.1 Proposed architecture

```text
Approved ordinary source evidence
               │
               ▼
Reviewed ordinary representation catalog
               │
               ├── Hierarchy and stable identities
               ├── States and transition conditions
               ├── Evidence and coverage annotations
               └── Representation classification
               │
               ▼
Read-only graphical explorer
               ▲
               │
Authorized ordinary observations
               │
Existing simulation and receipt data
```

The presentation layer receives narrowly selected information. It should have no dependency on gameplay execution capabilities.

A curated representation catalog is preferable to automatic repository-wide function discovery.

### 7.2 Source provenance

Each represented workflow, node and transition should carry:

- Stable representation identifier.
- Human-readable name.
- Parent workflow identifier.
- Evidence category.
- Approved source component and symbol.
- Baseline revision.
- Source location where reliably established.
- Relevant policy or language version.
- Verified condition summary.
- Runtime observability classification.
- Associated test evidence, when available.
- Known evidence gaps.

A source reference should identify the approved component and relevant symbol without exposing private filesystem locations or unrelated source contents.

The explorer should allow users to distinguish source-backed behavior from documentation and proposed migration candidates.

### 7.3 Stable identities

Maintain distinct identities for:

| Identity | Responsibility |
|---|---|
| Explorer workflow ID | Stable navigation and hierarchy |
| Explorer node ID | Stable graphical selection |
| Explorer transition ID | Provenance and comparison |
| CFBL definition identity | Declarative definition continuity |
| Runtime instance identity | Individual active ordinary workflow |
| Queue item identity | Exact accepted production item |
| Reservation identity | Exact owned plan |
| Temporary display reference | Authorized user-visible observation |

Do not derive stable explorer identity solely from display text, graph position, array index or source line number.

The existing automation identity reconciliation is relevant to future CFBL representation, but its structural matching excludes fields such as transition destinations and names. It cannot alone guarantee semantic continuity or runtime correlation.

### 7.4 Coverage reporting

The explorer should report coverage only against an explicitly reviewed safe ordinary inventory.

Useful future metrics include:

- Approved ordinary workflows inventoried.
- Source-derived graphs available.
- Documented-only workflow boundaries.
- Workflows with observable current state.
- Workflows with complete provenance.
- Workflows with verified CFBL representation.
- Workflows under shadow comparison.
- Workflows executing through CFBL.

Unknown ordinary categories should remain visible as gaps.

Excluded behavior must not be counted, categorized or exposed in the denominator.

---

## 8. CFBL capability assessment and migration architecture

The second major implementation batch should determine whether existing CFBL can faithfully express the verified ordinary graphs.

### 8.1 Initial capability gap table

| Required capability | Current evidence | Gap or decision |
|---|---|---|
| Language version 1 parsing | Draft invokes parser | Verify actual grammar |
| Canonical printing | Draft invokes printer | Verify semantic round-trip |
| Machine conversion | Conversion interfaces visible | Verify supported ordinary constructs |
| State identity | Structural reconciliation supplied | Verify persistence and ambiguity handling |
| Ordered transition representation | Ordered transition collections visible | Confirm evaluator precedence |
| Conditional and ELSE transitions | Draft editing support visible | Confirm execution semantics |
| Hierarchical state machines | No direct evidence | Keep graphical hierarchy independent of runtime support |
| Ordinary bounded conditions | No implementation supplied | Verify individually |
| Simulation-time comparisons | Reservation helper exists | Verify CFBL compatibility |
| Continuous timeout state | Existing reservation metadata | Reuse existing domain authority |
| Ordinary queue acceptance outcomes | Receipt evidence available | Verify bounded engine integration |
| Exact-item completion | Pilot-specific observation exists | Verify durable ordinary identity |
| Cancellation and refund outcomes | Specification evidence | Verify specific existing interfaces |
| Save/load continuity | Partial reservation serialization | Verify runtime restoration |
| Side-effect-free evaluation | No evaluator evidence | Mandatory before shadow comparison |
| Deterministic evaluation scheduling | No evaluator evidence | Mandatory before activation |
| Existing validation preservation | Domain helpers visible | Verify all integration boundaries |
| Connected authority | Specification identifies gap | Preserve existing restrictions |

The capability assessment must remain confined to fixed ordinary observations and individual existing queue transitions.

An inability to represent a workflow faithfully is a valid assessment result.

### 8.2 Recommended execution architecture

```text
Local deterministic ordinary workflows
                  │
                  ▼
Reviewed ordinary CFBL definitions
                  │
                  ▼
Verified deterministic evaluation
                  │
                  ▼
Specific approved ordinary integrations
                  │
                  ▼
Existing validation and queue operations
                  │
                  ▼
Authoritative simulation outcomes
                  │
                  ├── Workflow reconciliation
                  └── Read-only explorer observations
```

The existing engine retains responsibility for:

- Resource expenditure.
- Queue admission and capacity.
- Placement eligibility.
- Ownership and visibility.
- Production progression.
- Reservation metadata.
- Cancellation and refunds.
- Existing noncombat service validation.
- Authoritative simulation changes.

A declarative transition must not claim success until the corresponding authoritative result is established.

### 8.3 Fixed ordinary integration boundaries

A narrowly bounded ordinary integration is preferable to an extensible execution interface.

Requirements:

- Individually approved ordinary workflow operations.
- Existing validator reuse.
- Existing engine authority.
- Explicitly defined ordinary input and outcome types.
- No arbitrary command strings.
- No executable expressions supplied through the explorer.
- No dynamic function resolution.
- No generalized action registry.
- No unrestricted game-state access.
- Unsupported definitions rejected before activation.

Where the existing CFBL implementation cannot satisfy these restrictions, retain the direct ordinary implementation.

### 8.4 Migration options

| Option | Advantages | Disadvantages | Decision |
|---|---|---|---|
| Retain direct implementation | Lowest immediate regression risk | Limited explicit representation | Preserve as baseline |
| Derived graphical explorer | Immediate transparency without gameplay changes | Representation requires maintenance | First production priority |
| CFBL shadow candidate | Establishes semantic parity | Temporary duplication | Recommended |
| CFBL with fixed ordinary integration | Explicit high-level behavior with existing validation | Requires careful identity and timing contracts | Preferred destination |
| Replace underlying ordinary engine primitives | Large compatibility risk | Duplicates established domain responsibilities | Reject |
| Generalized automation execution | Outside scope | Unacceptable capability expansion | Exclude |

---

## 9. Determinism and behavioral parity

The graphical representation must describe existing behavior accurately. Later execution migration must preserve its observable results.

### 9.1 Determinism contract

| Concern | Required behavior |
|---|---|
| Evaluation frequency | Match existing simulation update points |
| Workflow ordering | Preserve verified existing iteration order |
| Transition priority | Preserve actual condition precedence |
| Simultaneous conditions | Match existing arbitration |
| Resource competition | Preserve existing calculation and expenditure order |
| Queue handling | Preserve admission, production and completion ordering |
| Time | Use existing simulation timestamps |
| Multiple transitions per update | Preserve verified existing behavior |
| Save/load | Resume without repeating accepted work |
| Repeated observations | Prevent duplicate reconciliation |
| Explorer navigation | Produce no simulation effects |
| External inference | Never required for local deterministic progression |

Do not introduce a new scheduling order merely to simplify graph rendering or declarative evaluation.

The future baseline must establish whether workflows observe a shared snapshot or see mutations made earlier in the same update. That distinction can materially affect ordinary economic behavior.

### 9.2 Shadow evaluation

Shadow candidates should receive only the approved ordinary observations necessary for comparison.

They must never:

- Submit production requests.
- Change resources.
- Alter reservations.
- Initiate placement.
- Modify service state.
- Update authoritative simulation data.
- Generate genuine pilot receipts.

Compare candidate outcomes against the existing direct workflow at equivalent simulation points.

The explorer may display discrepancies in a separate diagnostic layer, clearly labelled as comparison results.

### 9.3 Parity evidence

For each approved workflow, compare applicable observations:

- State progression.
- Condition results.
- Existing priority outcomes.
- Simulation timestamps.
- Queue admission and rejection.
- Exact-item correlations.
- Resource balances.
- Reservation metadata.
- Completion outcomes.
- Cancellation outcomes.
- Existing authorized display information.

Any unexplained difference blocks production activation of that workflow.

---

## 10. Persistence, compatibility and rollback

### 10.1 Explorer persistence

The initial explorer must not require changes to game saves.

Navigation preferences such as expanded categories or zoom level may be retained separately as optional presentation preferences.

Do not serialize:

- Graph selection into authoritative game state.
- Temporary display references.
- Pilot attribution history.
- Shadow diagnostic data.
- External model information.
- Derived graph objects as active simulation state.

### 10.2 Runtime migration persistence

For later execution migration, reconstruct declarative runtime state from authoritative existing data wherever reliable.

Persist additional workflow state only when required to preserve behavior that cannot otherwise be reconstructed.

Any necessary extension should be:

- Minimal.
- Versioned.
- Validated during restore.
- Compatible with existing saves.
- Independent of temporary UI references.
- Restricted to approved ordinary workflows.

Preserve recognized reservation metadata, including `blockedSince` and `timedOut`.

The supplied blueprint serializer selects specific known fields. Additional runtime data cannot be assumed to survive restoration automatically.

Exact active-item association is a production blocker if it cannot be recovered reliably.

### 10.3 Reversible migration

Maintain distinct rollout stages:

| Stage | Execution owner | Explorer representation |
|---|---|---|
| Baseline | Existing direct workflow | Derived or unrepresented |
| Visualization | Existing direct workflow | Source-backed graph |
| Shadow | Existing direct workflow | Derived graph and shadow candidate |
| Limited cutover | Verified CFBL workflow | Active CFBL badge |
| Stabilization | Verified CFBL workflow | Active graph with retained rollback |
| Consolidation | Verified CFBL workflow | Active graph with reviewed provenance |

Only one implementation may affect gameplay for a given workflow.

Rollback must preserve existing accepted production, paid reservations and completed work.

A runtime failure must never cause immediate duplicate execution through a fallback path.

### 10.4 Later removal of duplicated code

Retire a duplicated high-level ordinary implementation only after:

- Its declarative replacement is fully verified.
- Save/load continuity has passed.
- Relevant supported environments have passed.
- A defined rollback window has elapsed.
- Recovery has been demonstrated.
- Regression fixtures have been retained.
- A separate removal review has approved the change.

Keep existing low-level domain primitives where they remain authoritative and useful.

The migration should reduce duplicated high-level decision logic without duplicating engine validation or replacing established ordinary mechanics.

---

## 11. Offline, online and replay semantics

| Environment | Explorer policy | Execution migration policy |
|---|---|---|
| Local ordinary gameplay | Authorized read-only observation | Eligible following parity |
| Experimental local reservations | Respect existing availability | Preserve existing eligibility guards |
| Manual construction | Preserve authorized presentation | Preserve native behavior |
| Connected multiplayer | Existing permitted own observations only | Retain existing supported authority |
| Connecting or invited sessions | No additional availability or disclosures | Preserve existing restrictions |
| Replay recording or playback | Existing authorized observable information only | Preserve existing restrictions |
| Save/resume | Reconstruct valid observations | Require verified runtime restoration |

The reservation specification identifies unresolved host confirmation and deterministic replay requirements.

Consequently, a graphical representation does not authorize expansion of experimental reservations into multiplayer or replay.

The supplied specification also describes an earlier foundation and a later local integration follow-up. Future implementation must establish which stages are actually available before representing their activation status.

Existing working online ordinary behavior must remain on its established path until independently verified.

---

## 12. Existing UI and model-role compatibility

### 12.1 Manual planning and receipts

Preserve existing user-visible distinctions where genuine data exists:

- Planned work.
- Queue acceptance.
- Queue rejection.
- Production completion.
- Placement outcome.
- Existing reservation blockage.
- Existing timeout information.

The explorer complements existing planning interfaces. It must not replace their authority or alter how manual actions are performed.

### 12.2 Existing JEV receipt behavior

Preserve:

- Last 20 own requests.
- Genuine pilot attribution.
- Existing simulation timestamps.
- Exact-item production completion association.
- Current ledger and match isolation.
- Existing clearing behavior on reload.
- Existing provider and model display restrictions.
- Explicit unavailable states for missing feeds.

Do not attribute manual orders or local deterministic activity to JEV.

The pilot allowlist remains narrower than the civilian reservation allowlist. Their separate meanings must remain visible.

### 12.3 Independent role interfaces

| Component | Responsibility |
|---|---|
| Local deterministic ordinary AI | Existing local behavior, progressively represented and verified |
| External economy pilot | Existing optional model-driven behavior |
| Other model roles | Existing independent behavior, unchanged |
| Manual player | Existing direct interactions |
| Ordinary engine | Existing validation and authoritative outcomes |
| Explorer | Authorized read-only representation and inspection |

The local deterministic workflow must remain independent of model availability, external inference and pilot activation receipts.

The explorer must never synthesize model plans, expose hidden information or interpret missing model data as deterministic workflow state.

---

## 12A. Mandatory performance parity and computational complexity gate

### 1. Performance requirement

Performance parity is a mandatory feasibility and production release requirement for migrating existing deterministic ordinary economy, construction, resource and noncombat service workflows to CFBL.

The migration may introduce a small, measured, bounded overhead for hierarchical state-machine orchestration. It must preserve the existing computational complexity class and avoid any meaningful degradation of simulation throughput, frame stability or responsiveness.

A clearer graphical representation or more maintainable declarative implementation does not justify a significant runtime regression.

No ordinary workflow may enter production CFBL execution until its behavioral equivalence and performance characteristics have both been demonstrated.

### 2. Static feasibility assessment

The supplied evidence supports several favorable architectural observations:

- Reservation evaluation uses bounded metadata and straightforward condition checks.
- Continuous blockage timing relies on existing simulation timestamps.
- Existing receipt associations use object identity and bounded local history.
- Reservation and receipt responsibilities are already separable from their presentation.
- CFBL drafting, canonicalization and identity reconciliation are conceptually separable from simulation execution.

These characteristics make efficient declarative orchestration plausible.

However, the supplied evidence does not establish the computational complexity or practical performance of the CFBL evaluator, existing ordinary scheduling, resource management, service processing, queue integration or complete simulation update.

The following remain unverified:

- Current ordinary work-item counts and evaluation frequencies.
- Existing lookup and iteration costs.
- CFBL transition-selection complexity.
- Runtime memory allocation and garbage collection behavior.
- Hierarchical evaluation overhead.
- Available frame-time headroom on representative hardware.

Consequently, performance feasibility is conditional. Static inspection can establish whether an architecture introduces additional scaling work, but measured runtime parity requires controlled benchmarking.

### 3. Computational complexity contract

The declarative implementation must process the same number and shape of ordinary work items as the existing implementation, at equivalent simulation update points.

| Existing characteristic | Required migration property |
|---|---|
| Constant-time ordinary state lookup | Preserve constant-time lookup |
| Processing of affected ordinary items | Process only the corresponding affected items |
| Existing linear ordinary queue traversal | Preserve its existing complexity and traversal frequency |
| Existing indexed lookup | Retain equivalent indexing |
| Existing simulation-time evaluation | Reuse the established evaluation schedule |
| Existing domain validation | Invoke the same approved primitives without redundant evaluation |

For example, where an existing ordinary update processes *N* relevant items in linear time, the migrated implementation must remain linear in *N*. Introducing an additional scan across every machine, state or transition for each item would violate the complexity requirement.

A hierarchical representation is acceptable when hierarchy depth and orchestration costs are demonstrably bounded independently of ordinary workload size.

Required architectural constraints include:

- Use indexed routing of approved ordinary observations to relevant workflow instances.
- Avoid additional per-tick polling, global machine scans and complete graph traversal.
- Evaluate only the relevant active states and applicable transitions.
- Compile and cache validated definitions, transition metadata, hierarchy relationships and lookup indexes outside the simulation hot path.
- Keep parsing, canonical printing, structural identity reconciliation and graphical layout outside ordinary runtime evaluation.
- Avoid per-event temporary object creation, repeated serialization and unnecessary collection copying.
- Bound hierarchical traversal and transition chaining to prevent recursion growth or uncontrolled evaluation loops.
- Retain the existing low-level ordinary engine primitives and their validation responsibilities.

Indexed observation routing must remain restricted to explicitly approved ordinary workflows. It provides no generalized command interface or arbitrary execution capability.

Each candidate requires a documented comparison of baseline and proposed time complexity, auxiliary memory complexity, evaluation frequency and maximum orchestration depth.

### 4. Explorer performance isolation

The graphical explorer requires separate performance budgets for closed and open operation.

**Explorer closed**

- No graph rendering, layout recalculation or graphical state traversal.
- No explorer-driven simulation polling.
- No continuous construction of diagnostic snapshots.
- No retained update subscriptions performing unnecessary work.
- No additional gameplay evaluation solely for visualization.

Any unavoidable resident metadata or integration overhead must be measured and disclosed. Zero runtime cost must not be assumed without evidence.

**Explorer open**

- Update displayed state from existing authorized observations.
- Refresh only affected visible nodes, transitions and inspector fields.
- Cache graph layout and static provenance information.
- Avoid rebuilding the complete hierarchy on routine simulation updates.
- Coalesce presentation refreshes where necessary without altering simulation timing.
- Keep graphical navigation independent of simulation progress.

Benchmark closed, open-idle and actively navigated explorer configurations separately. Opening the explorer must never change authoritative gameplay results.

### 5. Baseline instrumentation and paired benchmark design

Establish the performance baseline before implementing the graphical explorer or converting ordinary execution.

Use paired comparisons covering:

1. Existing ordinary implementation.
2. Existing implementation with the explorer installed and closed.
3. Existing implementation with the explorer open.
4. Existing implementation with shadow comparison enabled.
5. Isolated candidate execution under controlled comparison.
6. Limited production candidate with the explorer closed and open.

Use identical initial simulation state, deterministic seed where supported, ordinary input sequence, simulation duration, game-speed settings and workload composition.

Keep hardware, operating environment, browser or runtime version, build configuration, display settings and timing methodology consistent.

Scale approved ordinary workloads across representative small, typical, large and stress-level counts, including:

- Civilian construction queues and reservations.
- Simultaneous ordinary resource demands where evidenced.
- Waiting and timed-out reservations.
- Ordinary queue admission and completion observations.
- Verified noncombat service workloads.
- Multiple concurrent ordinary workflow instances.

Record warmup separately, repeat measured trials, alternate baseline and candidate run order, and report measurement variability. Instrumentation must be equivalent across compared configurations, with its own overhead characterized.

| Metric | Required evidence |
|---|---|
| Ordinary update CPU time | p50, p95 and p99 |
| Ordinary update wall time | p50, p95 and p99 |
| Allocation rate | Objects and bytes per ordinary update or event |
| Garbage collection | Frequency, total duration and pause distribution |
| Memory | Steady-state usage, peak usage and growth over time |
| Frame time | p50, p95 and p99, including missed frame budgets |
| FPS | Sustained performance and frame stability |
| Scaling | Runtime and memory growth across workload counts |
| Correctness | Matching deterministic ordinary-state hashes and behavioral traces |

Correctness hashes should cover equivalent authoritative ordinary data using stable ordering and exclude presentation metadata, temporary references and diagnostic instrumentation.

Shadow mode intentionally performs additional comparison work. Its combined cost must be reported separately from estimated replacement cost. Measure candidate evaluation independently in a controlled environment before drawing conclusions about production performance.

### 6. Proposed acceptance thresholds

The following numerical targets are **discussion proposals requiring Patrick's approval** before becoming binding release criteria.

| Criterion | Proposed acceptance target |
|---|---|
| Asymptotic complexity regression | None permitted |
| p95 ordinary update overhead | At most 5% relative to baseline |
| p99 latency | No meaningful sustained deterioration |
| 75 FPS performance | No meaningful regression on qualifying hardware where the baseline sustains 75 FPS |
| Allocation and GC | No material new sustained pressure or recurring pause spikes |
| Memory | Bounded additional metadata with no uncontrolled growth |
| Behavioral correctness | Zero unexplained ordinary-state or trace differences |

At 75 FPS, the nominal complete frame budget is approximately 13.33 milliseconds. Ordinary orchestration must preserve the available frame-time headroom within the complete application.

Establish baseline variance from repeated baseline-versus-baseline trials. Report paired differences, confidence intervals and absolute timing changes alongside relative percentages.

Where measurement uncertainty overlaps the agreed acceptance boundary, classify the result as inconclusive and repeat the benchmark. Inconclusive evidence cannot qualify a workflow for production conversion.

### 7. Integration into implementation batches

| Stage | Mandatory performance gate |
|---|---|
| Before Batch 1 | Document baseline complexity, establish instrumentation and capture representative ordinary performance measurements |
| Batch 1 — Explorer | Demonstrate closed-state inactivity and acceptable open-state rendering overhead |
| Batch 2 — CFBL feasibility | Produce workflow-specific complexity arguments, bounded hierarchy analysis and allocation assessment |
| Batch 3 — Shadow comparison | Measure shadow overhead and isolated candidate cost, verify scaling and matched behavioral traces |
| Batch 4 — Cutover | Require approved performance thresholds, demonstrated correctness and reversible activation |
| Batch 5 — Consolidation | Repeat benchmarks after stabilization and before removing duplicated high-level ordinary code |

Any asymptotic regression, meaningful sustained performance degradation, unexplained allocation growth or failed correctness comparison blocks activation. Regressions discovered after limited activation require rollback to the established ordinary implementation while preserving authoritative simulation state.

All analysis and benchmarks remain restricted to approved ordinary noncombat workloads. Weapon-specific, attack and tactical behavior remains opaque, untouched and excluded from benchmarking.

**Release principle:** CFBL migration is acceptable only when it improves representation and maintainability while preserving existing ordinary computational efficiency within a small, explicitly measured and approved orchestration overhead.

---

# 13. Ordered implementation batches

The following are proposed future implementation prompts. They are deliberately grouped into substantial batches with explicit review gates.

No implementation is requested by this document. Each future implementation prompt incorporates the mandatory performance gate in section 12A; do not activate any migration before scoped parity, complexity and measured performance gates pass.

## Batch 1 — Safe ordinary inventory and graphical read-only explorer

**Priority:** First production delivery.

**Dependencies:** Approved ordinary evidence, existing in-game presentation integration information and access to the relevant ordinary test surfaces when separately authorized.

### Implementation prompt

> Establish a traceable inventory of the explicitly approved existing ordinary economy, civilian construction, resource and noncombat service workflows. Classify each entry by source evidence, specification evidence, runtime observability, test coverage and unresolved gaps. Use stable workflow, node and transition identities with approved source-symbol provenance. Deliver an in-game read-only graphical explorer with an expandable parent/sub-workflow hierarchy, visible state nodes, labelled transition conditions, drill-down, drill-up, breadcrumbs, selection, zoom, accessible navigation and a read-only evidence inspector. Begin with the existing reservation eligibility, creation, overlap, blockage, timeout and retry behavior supported by the supplied evidence. Present existing pilot receipts in a distinct observational category. Show current-state indicators only where genuine authorized runtime information establishes them. Mark unknown ordinary paths and documented integration boundaries explicitly. Keep source-derived representation separate from active execution status. Preserve existing simulation, saves, queue behavior, manual planning UI, model attribution and session restrictions. Include no editing, activation or execution controls. Establish focused ordinary unit and browser acceptance evidence demonstrating graph accuracy, stable navigation, truthful runtime indicators, evidence gaps and absence of gameplay side effects.

### Deliverables

- Approved ordinary inventory and coverage report.
- Versioned source-derived representation catalog.
- In-game hierarchical graphical explorer.
- Source and condition inspector.
- Evidence-backed current-state indication where available.
- Separate ordinary pilot receipt observation.
- Visual and behavioral regression fixtures.
- Explicit unrepresented ordinary categories.

### Acceptance evidence

- Every represented transition traces to approved evidence.
- Every graph identity remains stable across equivalent reloads.
- Drill-down and breadcrumbs preserve hierarchy.
- Unknown workflows have no fabricated graphs.
- Source-derived behavior is never labelled active CFBL.
- Inspection produces no queue, resource or simulation changes.
- Existing manual and pilot receipt behavior remains unchanged.

**Review gate A — Visualization approval and baseline performance**

Approve the explorer independently of execution migration. Require truthful coverage, correct provenance, reliable navigation and demonstrably read-only behavior. Establish the paired baseline and measure closed/open UI cost before approval; the performance gate in section 12A applies to every batch.

---

## Batch 2 — CFBL capability gaps and bounded ordinary integration assessment

**Dependencies:** Gate A approval and separately approved access to the relevant CFBL and ordinary integration components.

### Implementation prompt

> Using the reviewed ordinary explorer inventory, establish an explicit CFBL capability matrix for each represented workflow. Verify parsing, canonical printing, machine conversion, identity continuity, ordered conditions, ELSE behavior, hierarchy limitations, simulation-time semantics, bounded ordinary observations, exact queue outcomes, deterministic scheduling and persistence. Determine which existing ordinary conditions and queue transitions can be represented directly, which require narrowly scoped integration and which must retain their current implementation. Preserve all existing domain validation and engine authority. Prepare reviewed declarative candidates for the strongest verified ordinary workflows without activating them. Keep graphical hierarchy independent from execution capabilities where native hierarchy is unavailable. Establish focused conversion, identity, diagnostics and unsupported-definition tests. Provide a workflow-specific feasibility decision and a minimal integration proposal for each eligible candidate.

### Deliverables

- Completed capability gap table.
- Workflow-by-workflow migration eligibility.
- Reviewed ordinary declarative candidates.
- Explicit unsupported semantics.
- Defined existing validation dependencies.
- Candidate-versus-derived graphical distinction.

### Acceptance evidence

- Verified CFBL round-trip for supported ordinary definitions.
- Stable identity and transition ordering.
- Clear treatment of unsupported constructs.
- No execution or gameplay changes.
- No generalized execution mechanism.

**Review gate B — Representation approval**

Approve only candidates that faithfully represent the verified ordinary semantics within the allowed integration boundary.

---

## Batch 3 — Shadow evaluation, deterministic parity and restoration

**Dependencies:** Gate B approval and verified side-effect-free evaluation.

### Implementation prompt

> Introduce opt-in, side-effect-free shadow evaluation for the approved ordinary declarative candidates, beginning with the verified civilian reservation lifecycle. Evaluate candidates at the existing simulation update points with the same authorized ordinary observations and ordering semantics. Compare proposed state progression and outcomes against the existing direct implementation while retaining that implementation as the sole gameplay authority. Establish exact runtime identity reconciliation, deterministic trace comparison, legacy-save compatibility and restoration of active ordinary work. Surface bounded comparison information in a clearly labelled explorer diagnostic layer. Cover simultaneous conditions, continuous blockage, pause, speed scaling, timeout boundaries, explicit retry, exact-item completion, cancellation, reload and repeated observations. Preserve existing manual UI, pilot receipts and availability restrictions. Ensure that enabling or disabling comparison cannot change simulation results.

### Deliverables

- Shadow comparison mode.
- Deterministic ordinary trace fixtures.
- Candidate discrepancy reporting.
- Restoration and identity assessment.
- Explicit explorer shadow status.
- Verified comparison disablement.

### Acceptance evidence

- No additional queue admissions or resource changes.
- Equivalent ordinary state and timing outcomes.
- No double counting or duplicate completion.
- Stable identity across supported restoration.
- Zero unexplained discrepancies in the approved fixture corpus.

**Review gate C — Behavioral parity approval**

Block activation wherever timing, exact identity, restoration or authoritative outcomes remain ambiguous.

---

## Batch 4 — Incremental reversible ordinary execution cutover

**Dependencies:** Gate C approval and demonstrated rollback capability.

### Implementation prompt

> Activate verified ordinary declarative workflows incrementally through independently reversible rollout controls, beginning with the narrowest approved civilian construction lifecycle. Connect each approved transition only to its existing specific ordinary engine integration. Preserve native validation, queue accounting, ownership, visibility, reservation timing, placement, cancellation and existing resource or service rules. Ensure exclusive execution ownership and reconcile genuine engine outcomes before reporting successful transitions. Update the explorer to display actual per-workflow execution ownership and version information. Extend the same staged approach to individually verified resource and noncombat service workflows while retaining direct implementations for unsupported cases. Verify active-work migration, rollback, legacy saves, duplicate ordinary building types, simultaneous resource demand, manual interactions and supported session boundaries. Keep all external model behavior unchanged.

### Deliverables

- Limited active CFBL execution for approved workflows.
- Per-workflow execution ownership.
- Independent rollback controls outside the read-only explorer.
- Verified compatibility and restoration.
- Retained legacy fallback paths.
- Updated coverage and activation report.

### Acceptance evidence

- Equivalent simulation outcomes and ordering.
- Existing validation remains authoritative.
- No duplicate resource expenditure or placement.
- Successful rollback with accepted work present.
- Explorer accurately distinguishes active and legacy workflows.
- No unsupported environment activation.

**Review gate D — Production activation approval**

Approve each workflow independently. A partial migration is acceptable and preferable wherever evidence remains incomplete.

---

## Batch 5 — Stabilization and removal of duplicated high-level ordinary code

**Dependencies:** Gate D approval, successful production stabilization and completion of an agreed rollback window.

### Implementation prompt

> Review the approved active ordinary CFBL workflows against retained baseline evidence and production compatibility results. Confirm deterministic behavior, stable identities, persistence, authorized observation, manual UI compatibility and rollback history. Remove duplicated high-level ordinary implementations only where the declarative replacement has demonstrated full behavioral equivalence and the agreed recovery window has completed. Retain the existing low-level ordinary engine primitives, validators, queue accounting, placement operations and service integrations. Preserve unsupported direct workflows and existing environment restrictions. Retain regression fixtures, migration compatibility information and recovery documentation. Update explorer provenance and coverage so removed legacy implementations cannot appear active. Produce a final reviewed inventory of migrated, retained and unrepresented ordinary workflows.

### Deliverables

- Reduced duplication of verified high-level ordinary logic.
- Retained domain-specific engine authority.
- Updated graphical provenance.
- Retained regression and migration fixtures.
- Release and recovery assessment.

**Review gate E — Consolidation approval**

Require explicit approval before removing any established fallback implementation.

---

## Later independent project — Editing and authoring

Editing should be planned only after the read-only explorer and ordinary representation contracts are stable.

The existing draft and identity components provide potential foundations for:

- Source-backed editing.
- Graphical authoring.
- Diagnostics.
- Revision handling.
- Undo and redo.
- Ownership checks.

Their suitability requires separate verification.

Editing must remain a distinct product and authorization decision. It is excluded from the initial explorer and is not required for deterministic ordinary execution migration.

---

# 14. Revised acceptance matrix

The following tests are proposed future acceptance requirements. None have been executed for this assessment.

| Area | Focused unit acceptance | Browser/E2E acceptance | Earliest batch |
|---|---|---|---|
| Inventory | Approved source-to-workflow mapping | Only reviewed ordinary categories appear | 1 |
| Graph hierarchy | Correct parent and child relationships | Drill-down, drill-up and breadcrumbs | 1 |
| Stable identity | IDs survive equivalent reconstruction | Selection remains consistent after reopening | 1 |
| Provenance | Every represented condition has evidence | Inspector displays correct source classification | 1 |
| Graph conditions | Exact reservation evaluation precedence | Visible labels match existing behavior | 1 |
| Unknown coverage | Missing behavior produces no invented transitions | Unrepresented categories clearly marked | 1 |
| Read-only operation | Navigation cannot mutate simulation state | Opening and exploring leaves gameplay unchanged | 1 |
| Execution status | Derived status independent of execution ownership | No false active CFBL indicator | 1 |
| Current-state indication | Highlight requires sufficient observation | Unknown state remains unhighlighted | 1 |
| Multiple reservations | Exact authorized instance association | Switching instances shows correct state | 1 |
| Manual planning | Existing order attribution preserved | Manual work remains outside pilot history | 1 |
| Pilot receipts | Exact-item correlation and 20-row retention | Existing panel and reload behavior preserved | 1 |
| Accessibility | Textual graph equivalent and stable labels | Keyboard navigation and readable graph | 1 |
| CFBL conversion | Parse, print and conversion equivalence | Candidate clearly separated from active state | 2 |
| CFBL identity | Similar states, reordering and ELSE continuity | Stable candidate inspection | 2 |
| Unsupported semantics | Explicit diagnostics | Unsupported workflow remains legacy | 2 |
| Deterministic ordering | Existing precedence and simultaneous observations | Equivalent ordinary queue ordering | 3 |
| Shadow isolation | No authoritative mutations | Candidate comparison leaves gameplay unchanged | 3 |
| Timeout | 9,999 ms, 10,000 ms and later observations | Timeout persists after obstruction clears | 3 |
| Simulation clock | Pause and speed-scaled timing | Matching visible progression | 3 |
| Retry | Existing explicit reset behavior | Existing retry interface remains authoritative | 3 |
| Resource accounting | Existing expense and rejection outcomes | Equivalent visible balances | 3–4 |
| Cancellation | Exact plan and existing refund behavior | Same-type reservations remain distinguishable | 3–4 |
| Persistence | Legacy and current save restoration | Reload during waiting and timeout | 3–4 |
| Active ownership | Exactly one active implementation | Explorer shows genuine execution owner | 4 |
| Service workflows | Individually verified existing lifecycle | Equivalent authorized service outcomes | 4 |
| Session restrictions | Existing availability guards | Unsupported activation remains unavailable | 4 |
| Rollback | No repeated accepted work | Disable migration during supported active work | 4 |
| Consolidation | Retained primitives and regression fixtures | Existing ordinary scenarios continue to pass | 5 |

All acceptance evidence must remain confined to approved ordinary noncombat UI and data. The performance metrics and proposed thresholds in section 12A are additional acceptance gates, not measurements or claims of approval.

---

## 15. Principal risks and open questions

| Priority | Risk or question | Resolution |
|---|---|---|
| Critical | Graphical representation could imply conversion that has not occurred | Separate representation, observation and execution badges |
| Critical | Actual ordinary workflow coverage is unknown | Establish a reviewed safe inventory without broader discovery |
| Critical | Current-state information may be incomplete | Require genuine authorized observations |
| Critical | CFBL evaluator semantics are absent | Complete the capability assessment before shadow execution |
| Critical | Exact queue-item identity may not survive restoration | Verify duplicate-type and active-work restoration |
| Critical | Simulation ordering may change economic outcomes | Establish baseline update and priority semantics |
| High | Hierarchical CFBL execution may be unsupported | Keep explorer hierarchy independent of runtime hierarchy |
| High | Derived graphs may drift from source | Version provenance and maintain source-linked regression fixtures |
| High | Structural identity matching may be ambiguous | Validate equivalent and similar-state edits separately |
| High | Reservation availability descriptions cover different integration stages | Verify actual supported activation status |
| High | Existing online authority remains incomplete | Retain current restrictions |
| High | Shadow evaluation could introduce unintended side effects | Require demonstrated observation-only evaluation |
| Medium | Large graphs may become difficult to navigate | Use nested views, breadcrumbs and compact condition labels |
| Medium | Existing pilot receipts may be mistaken for deterministic decisions | Keep independent observation categories |
| Medium | Legacy removal could eliminate recovery options prematurely | Require a documented stabilization and rollback window |

### Decisions to resolve before later execution migration

1. Which additional ordinary-only components can be approved for inventory and baseline verification?
2. Which current ordinary runtime observations are already authorized and available to the existing UI?
3. Does CFBL support the exact condition precedence and evaluation timing required?
4. Which existing queue and reservation identities remain durable across restoration?
5. Which ordinary workflows can be reconstructed entirely from existing saved state?
6. Which workflows should remain direct implementations because declarative representation would introduce unnecessary complexity?
7. What stabilization period and rollback evidence are required before removing duplicated high-level code?

None of these questions needs to delay a narrowly scoped, truthful explorer based on the currently established source evidence, provided the necessary in-game presentation integration is separately available.

---

## 16. Recommended first production batch

**Deliver Batch 1 as a complete graphical, read-only ordinary state-machine explorer.**

Its initial release should prioritize:

- A traceable inventory of approved ordinary workflows.
- Hierarchical graphical navigation.
- Source-backed conditions and transitions.
- Stable identities and provenance.
- The existing civilian reservation lifecycle.
- Genuine current-state indication where available.
- Explicit ordinary coverage gaps.
- Clear separation of deterministic behavior and pilot receipts.
- Accurate distinction between legacy execution and declarative representation.

The first release should deliver inspection value without requiring CFBL runtime activation, economic behavior changes, save-format changes or new gameplay controls. Capture baseline performance before the first release and compare inspector closed/open costs; no runtime cutover without measured parity.

The second release should establish the CFBL capability gap table. Only after that assessment should shadow execution and eventual production cutover proceed.

### Final scope limitation

This plan is based exclusively on the seven previously supplied curated files at the specified baseline. It does not establish complete ordinary AI coverage, existing CFBL runtime support or the availability of omitted engine integrations.

No additional source was accessed, no code was written or modified, no tests were executed, and no external sources or other models were used.

**Final recommendation:** Approve visualization first, prove declarative equivalence second, and migrate execution incrementally. Retain established low-level ordinary engine primitives and remove duplicated high-level ordinary code only after verified parity and reversible production stabilization.

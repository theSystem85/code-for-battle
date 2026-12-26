# Orbital purchase authority (isolated candidate)

## Scope

Four existing abstract in-game orbital purchase entries, each keeping its own current research requirement and price policy. This is a pure accounting/production transaction candidate, not an enabled multiplayer feature. It has no map placement, operational satellite effects, AI behavior, external connectivity, or visibility changes.

## Transaction contract

- The host-side caller supplies the authenticated match and party identity independently of the untrusted command. The command carries only its operation, owner, match, monotonic sequence, and the known type or existing item sequence when appropriate. Client price, balance, progress, time, or extra fields are rejected.
- Both factions share the same researched-perk metadata, owner-specific operational facilities, existing volume/fixed pricing and construction duration helper. The host supplies authoritative research, buildings, power modifier, and shared building-lane availability. Missing data fails closed.
- A single immutable result contains the next owner account and ordinary wallet. The active purchase records exact paid currency, progress, original price, and duration. A complete item creates one abstract count and one receipt. Pauses, insufficient funds, disconnected facilities, unavailable building lane or invalid phase cannot progress or debit. Cancel refunds only recorded paid currency. No separate map object is produced.
- Commands consume sequential request IDs, including authenticated business-rule rejections. Gaps and duplicates do not mutate anything. Persisted active/queue state, last command, and last processed host tick preserve exactly-once accounting after reconnect or restore. Replay with the same trusted inputs/ticks is deterministic.
- Projection contains only the matching recipient's own purchase account, without wallet or other party information. Existing multiplayer and replay gates remain unchanged.
- Legacy migration accepts only existing completed counts owned by that exact party. Migrating a live local production queue is intentionally not claimed by this isolated function.

## Runtime integration gates (not implemented)

1. Existing ordinary guest Buildings production is simulated in the guest browser. The host receives placement requests later; no authoritative host-side record of that guest's ordinary building lane or progress exists. Enabling a second independent orbital lane changes parity and cannot establish the required shared lane availability. The existing map placement path must continue to reject abstract payloads.
2. The existing WebRTC receive callback supplies trusted session party identity, and existing owner repair snapshots demonstrate a recipient-specific projection. A dedicated purchase command may reuse these boundaries, but must never broadcast private counts or accept browser-computed progress/price. The guest research purchase path also needs trusted session-party binding before relying on research state for spending.
3. The host must atomically publish the returned account **and** the actual existing faction wallet, derive each faction's ordinary construction/power modifier, integrate the lifecycle with authoritatively tracked ordinary building production, and migrate/reconcile local in-flight items rather than grant or charge twice.
4. Add schema migration, account+wallet persistence, authoritative simulation/replay dispatch, reconnect and exactly-once receipt handling, and actual two-browser host/guest checks (including pause/cancel and mismatched-owner rejection). No multiplayer availability change until these pass.

## Verification

Focused reducer and existing orbital tests cover transaction invariants and unchanged single-player/guest blocking. No actual host/guest browser integration, runtime save migration, or Dev deployment is claimed. No hot-loop code was modified.

## Host adapter candidate (separate stage)

The host adapter binds a fresh account set to the match, migrates only existing completed legacy holdings, and refuses activation while there are partly paid or queued legacy orbital orders. It does not silently cancel them. After activation it keeps the dedicated lane for every faction across peer disconnects. Wallet mutations use the existing host `money` and guest-owned factory `budget`, not a parallel currency ledger; the account and wallet are installed in the same synchronous transaction. Ordinary per-owner power modifiers are computed without changing power behavior. Host account state and tick are validated for serialization; recipient projection is validated against host/guest roles and the guest's instance and never alters money. Trusted replay submission is separated from live remote requests. Existing runtime availability is not enabled by these adapters alone.

Next integration: dedicated actor-bound command and owner-only snapshot projection; call the adapter from the authoritative fixed simulation step; persist/restore the actual runtime and wallet in the existing save schema, recording activation and accepted/rejected consumed commands for replay; route only the four orbital buttons to the separately labelled dedicated lane, with correct progress, cancellation and pending receipts. A real anonymous guest cannot act as another faction or charge/control its wallet. Existing ordinary queues, map placement, visibility and game effects remain untouched. Validate fresh multiplayer, previously completed local holdings, legacy in-flight guard, reconnect/save/replay, and actual host/guest purchase progression before removing any availability gate.

## Transport integration stage (test opt-in only)

The stage wires a dedicated owner-bound command into the existing invite transport without broadcasting it, sends only recipient's own purchase account in the already recipient-specific snapshot branch, and advances the host adapter on the existing fixed simulation step. The stage is disabled by default; the isolated browser test explicitly opts in on the test host. Schema 25 persists validated authority state with the existing actual wallets and refuses incompatible legacy queued orders; replay activation and consumed order commands are recorded and applied through trusted replay dispatch. Host-local presentation receipt remains separate. Guest presentation receipt, all-four sidebar routing, normal activation, transition/reconnect and full actual save/replay gameplay scenarios remain open before the user-facing availability gate is removed.

### Gated sidebar candidate

The existing orbital Buildings buttons may use the separate owner lane only when its validated own account/view exists. Upper click enqueues or resumes; lower click pauses or cancels an active order; the existing cancellation gestures use the same owner-bound command. Progress, price, count and refund reflect authoritative state, not the browser's ordinary construction queue. Canceling an active paused item clears the pause so future orders cannot remain invisible and permanently blocked. Legacy local production and disabled-mode multiplayer behavior remain unchanged. Actual NPC ordering, live reconnect validation and guest launch presentation are separate unfinished acceptance criteria; no launch/real-world satellite functionality is added by this stage.

### Ordinary invitation release candidate

The default lane is enabled for verified ordinary host/guest multiplayer only; builds configured with `VITE_CFB_RESUMABLE_MULTIPLAYER=1` remain excluded, including unsupported persisted-runtime loads. The normal single-player lane is unchanged. Current active open WebRTC seat identity is additionally required for each orbital request; replaced/kicked/closed peers cannot issue a late command. Ordinary removal/reinvite uses a fresh invitation and retains the same owner's existing ledger, in-flight paid amount, paused progress and command sequence. No duplicate completed/cancelled purchase may debit/refund again. NPC purchase automation and guest-specific launch animation remain separate open work.

### Classic NPC nominal procurement followup

For the ordinary multiplayer authority only, an existing classic AI-owned faction with a free ordinary building slot may procure the first of each nominal orbital entry in catalog order. The same authoritative own perk, operational prerequisite, completed facility, existing budget and production timing checks apply; no separate subsidy or autonomous facility/research changes. Repeated inquiries leave the existing account unchanged while an order is pending or once each eligible type has one purchase. Replay records the accepted existing economy command and does not choose again. A human seat, LLM or local automation never uses this rule. Singleplayer NPC procurement remains outside this small candidate.

Individual nominal research is now available through the existing ordinary perk purchase transaction only when the corresponding first purchase is affordable, all required owned facilities are operational, the existing parent prerequisites are owned, and the NPC has earned sufficient unspent stars. The existing ordinary classic NPC parent research and research infrastructure fallback already provide the parent chain and facility blueprints, so they are not duplicated or altered. Accepted perk spends are recorded before the nominal purchase command. The real ordinary multiplayer fixture starts the NPC with no orbital perks, verifies no purchase, then supplies a scenario earned-star balance only; the live ordinary AI and shared research transaction purchase the parent and individual perks normally. No perk ownership is granted by the fixture.

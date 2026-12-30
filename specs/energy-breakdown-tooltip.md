# Energy breakdown tooltip

The sidebar energy bar opens a read-only popover on hover or keyboard focus. Separate named generation rows show active/total count and actual MW; rows include construction yards, power plants and completed Icarus satellites. Offline sources remain counted with zero generation; a disconnected receiver does not multiply or produce orbital power. Display current generation, consumption and surplus/deficit. Exclude other owners. When a remote guest lacks a matching owner grid receipt or its source data does not reconcile to the total, indicate missing details rather than inventing counts.

Read existing effective building and satellite grid values only while the tooltip is open; refresh on the existing one-second energy bar cadence or immediate power updates. No simulation, save format, multiplayer protocol, production timing, or render-loop changes. Existing popover CSS remains shared, with a constrained viewport width.

Regression: U99998, U99999, U99894 and E99996. Hardware-specific and physical mobile visual acceptance pending.

Follow-up: the real save serializer and multiplayer building snapshot omitted runtime MW and disconnect state. Restore missing non-yard power from canonical building data, preserve explicit power/zero and disconnection, and avoid a second default yard contribution. Known source rows remain visible during an unreconciled grid snapshot, with an explicit pending-data message. Real browser save/export → legacy metadata omission → reload → snapshot regression E99997 and U99895–96 cover the correction; actual separate peer and physical devices were not tested.

## Audit evidence

Audit evidence: [Qwen batch 5](../docs/spec-audit-qwen-batch5.md) row 1 sampled the hover/focus popover, owner-only source rows, zero-generation offline counts, no orbital duplication on disconnect, the unreconciled-snapshot flag and the one-second refresh cadence against `src/ui/energyBreakdownTooltip.js`, `src/ui/energyBreakdown.js`, the `src/game/gameLoop.js` energy-bar throttle and the power-disconnect immediate refresh, plus the energyBreakdown unit/E2E test sources (U99998, U99999, U99894, E99996, E99997) at commit `87a5b8b7d052bb5ba1e40dc95b9f1560e07a05e5`. Status: partial. Independent review: Keyboard-focus and Escape behavior are source-traced; the cited UI assertion concerns hover. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; hardware and physical-device acceptance remain pending per the spec itself.

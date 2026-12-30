# Harvester emergency fuel recovery

TODO BUG-213611f251f549a38bf508eb5b531d4d

A fuel-depleted harvester retains its cargo and manual movement intent and re-registers the existing emergency request when transient state is missing (including after a legacy save). It remains unable to move until an eligible ordinary tanker transfers real fuel. A tanker must not replace an active emergency with a later harvester request; waiting harvesters remain eligible for sequential service.

Verification: U99884–U99887 and E99884 cover the existing request, finite fuel transfer, no free movement, and normal movement after legitimate service. The ordinary workshop regressions E99911/E15203 and compiled startup E15221 also passed.

## Audit evidence

Audit evidence: [Qwen batch 5](../docs/spec-audit-qwen-batch5.md) row 10 sampled the emergency-request re-registration, cargo/move-order retention and sequential tanker service against the BUG-213611f251f549a38bf508eb5b531d4d guard in `src/game/harvesterLogic.js` and `src/game/tankerTruckLogic.js` with U99884–U99887 and E99884 at commit `87a5b8b7d052bb5ba1e40dc95b9f1560e07a05e5`. Status: source-aligned; the cited canonical ID is demonstrably linked in the source guard. The verification sentence remains a historical claim (E99911/E15203/E15221 exist; their assertions were not inspected). Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed.

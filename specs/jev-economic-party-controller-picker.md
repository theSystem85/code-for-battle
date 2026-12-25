# JEV economic model identity in per-party controller picker

## Goal
Expose configured JEV ordinary economic model identities alongside human, local/native AI, and strategic LLM choices in the existing multiplayer party sidebar. This slice is **display and selection state only** for the ordinary economic/service pilot.

## In scope (this change)
- IndexedDB-backed `rts_jev_settings` with local endpoint metadata and an economic model pool (display names + supported ordinary modes).
- Map Settings subsection to configure JEV models without exposing secrets in the repository.
- Party controller `<select>` options prefixed with `🏭 JEV` and values `jev:<provider:model>`.
- Per-party `jevEconomicModelKey` / `jevEconomicPilotDisplayOnly` fields and a compact status line with model identity and supported modes.

## Out of scope (hard constraints)
- No JEV endpoint calls, no economic planner activation, and no changes to strategic LLM combat control, targeting, hidden opponent state, game commands, or network permissions.
- Selecting JEV does not enable `llmControlled` or new AI decision loops.

## Validation
- Unit tests for settings normalization and picker value/display helpers.
- Playwright desktop and iPhone-width flows with synthetic `rts_jev_settings` in browser storage.
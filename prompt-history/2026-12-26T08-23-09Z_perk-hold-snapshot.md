# Perk hold snapshot regression

- UTC start: 2026-12-26 08:23:09Z (measured).
- Harness: OpenAI Dot subagent, exact model/version and token metrics unavailable.
- Context: integrating Patrick's existing request for multiplayer perk access. The ordinary guest UI regression was identified during an actual two-browser run: unchanged host snapshots repeatedly recreated the panel and cancelled the two-second unlock hold.
- Fix only perk-panel rendering and input continuity. Preserve an unchanged displayed owner, tree, ledger, center availability and match/permission context, cancel on actual changes, and recheck context at expiry. Keep AI inspection read-only and fog-gated. No network or purchase authority change.
- Local coding complete at approximately 08:25:30Z (2m21s elapsed, includes tool and focused test waits; exclusive active coding time not measured). Focused unit/DOM: 37 passed (2.45s). Real guest and full integrated regression checks delegated to the multiplayer integration agent; local candidate not pushed.

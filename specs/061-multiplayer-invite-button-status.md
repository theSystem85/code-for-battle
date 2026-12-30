# 061 - Multiplayer invite status on button

## Summary
Remove redundant per-player `Invite ready` sidebar labels and communicate invite lifecycle state directly on each party invite button.

## Requirements
- Multiplayer party status text must no longer show `Invite ready`, `Generating invite...`, or `Copied!`.
- Invite status feedback must be shown on the invite button text itself:
  - `Invite` when no invite token exists.
  - `Generating…` while invite creation is in progress.
  - `Copied!` immediately after invite generation and clipboard copy attempt.
- Party rows must not render defeated status text labels; defeated state is represented on the invite button itself for invite-capable rows.
- Defeated parties must show `Defeated` on their invite button, and that invite button must be disabled.
- Existing non-invite status text behavior (for example `Reconnecting`, `Invite failed`, `Available`) must remain unchanged.
- Multiplayer party owner labels must be rendered inside the colored badge (left-side bubble) instead of as separate text to save horizontal space.
- Party badges with yellow-like backgrounds must use dark text for contrast.
- Party badges with green backgrounds must also use dark text for contrast.
- Owner badge width must be content-driven (no fixed minimum badge width), while preserving overflow safety for very long names.
- Party info block should include right-side spacing consistent with nearby row elements.
- Multiplayer colored owner badges (party bubbles) must render without any outline/border stroke.

## Validation
- Unit/manual: render multiplayer sidebar with no invite token and verify invite button label is `Invite`.
- Unit/manual: trigger invite generation and verify button label progression to `Generating…` then `Copied!` then `Invite`.
- Unit/manual: mark a party as defeated and verify that party invite button label is `Defeated` and button is disabled.
- Unit/manual: verify party status text no longer displays `Invite ready` or `Defeated` and still shows `Reconnecting`/`Invite failed` as applicable.
- Unit/manual: verify each row shows owner text inside the colored party badge and no separate owner text label beside the badge.
- Unit/manual: verify yellow party badges render dark (black-ish) text instead of white.
- Unit/manual: verify green party badges render dark (black-ish) text instead of white.
- Unit/manual: verify short owner names produce compact badges sized to text content (not wide fixed badges), and long names still truncate safely.
- Unit/manual: verify right-side spacing between party-info block and controls matches neighboring row spacing conventions.
- Unit/manual: verify multiplayer colored badges render as flat fills with no visible border/outline.

Audit evidence: [Qwen batch 11](../docs/spec-audit-qwen-batch11.md) rows 4–5 sampled the invite-button status text and the party-badge presentation against `src/ui/sidebarMultiplayer.js` (`formatInviteButtonText`, `updateInviteButtonState`, `formatStatusText`, `getPartyBadgeTextColor`) and `styles/base.css` (`.multiplayer-party-dot`, `.multiplayer-party-info`) with E00076 at commit `569de9094a1f8bf2bb458f2d230bb60a502bf106`. Status: partial — the defeated `Defeated`/disabled/empty-status clause is behavior-asserted (inspected, test not run); the `Invite → Generating… → Copied!` progression and the badge contrast/width/border surface are source-only. Observation recorded: the host notification string `Invite ready for <label>` still exists in `src/network/multiplayerStore.js` outside the status-text surface this spec governs. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; invite token/credential handling was out of scope; open findings stay in the report.

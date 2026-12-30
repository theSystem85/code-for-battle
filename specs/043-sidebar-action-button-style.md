# Spec 043: Expanded Sidebar Action Button Style Alignment

## Summary
Align expanded sidebar action buttons with the settings-button visual language by removing button borders, enforcing square dimensions, and spacing buttons inside a flex container with visible separation.

## Requirements
- Expanded sidebar action buttons must render without visible borders.
- Expanded sidebar action buttons must be square (equal width/height).
- The expanded sidebar actions row must use a flex layout with spacing between buttons.
- Hover behavior should not reintroduce border-like outlines.
- Expanded sidebar `Repair` and `Sell` active states must remain clearly visible, using the same green highlight language as condensed sidebar actions.

## Implementation Notes
- Apply style updates in mobile portrait expanded sidebar selectors (`body.mobile-portrait #actions` and `body.mobile-portrait #actions .action-button.icon-button`).
- The original expanded styling rules apply within the space available. The following portrait fit rule also applies to the condensed row.

## Portrait fit and playback (BUG-0b1baf8d54934ea08a2de7bfcbe29198)

Hide Zen in portrait. Let buttons shrink with the available row width and keep pause visible without overlap or horizontal overflow at 320, 390 and 430 CSS pixels. Preserve desktop and landscape Zen access. Within the 20px toolbar icon grid, draw a white 13×16px CSS playback shape. Paused shows play with the accessible name “Resume game” and running shows pause with “Pause game”. Preserve legacy state text without relying on platform emoji rendering.

## Audit evidence

Audit evidence: [Qwen batch 1](../docs/spec-audit-qwen-batch1.md) row 32 re-checked the base borderless/square/flex/hover requirements against `styles/sidebar.css` and `styles/base.css` sources at commit `c088e34c3435bf4b9e30fbe655f28a10f80df6bb`; the portrait fit above (BUG-0b1baf8d54934ea08a2de7bfcbe29198) was covered by the earlier audit. Non-normative evidence snapshot: CSS was not rendered, no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

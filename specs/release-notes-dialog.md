# Full release notes dialog

## Goal

Make the complete, bundled release history available from the bottom of the left sidebar without creating a second changelog source.

## Requirements

- Use the merged `releaseEntries` data shared by loading and live-update release digests.
- Present keyboard-accessible Index and Releases tabs in a responsive modal.
- Index every release and its categorized entries with stable local anchors.
- Selecting an index entry switches to Releases and scrolls the matching section into view.
- Close on the close control, backdrop click, or Escape; contain focus while open and restore it on close.

## Performance acceptance

The archive DOM is built once during deferred UI startup and performs no work in simulation or rendering loops. Hardware-GPU FPS verification remains pending for Patrick on `dev`; no GPU benchmark was run in this environment.

Audit evidence: [Qwen batch 4](../docs/spec-audit-qwen-batch4.md) row 5 sampled the shared digest data, tabs/anchors, close paths and focus behavior against `src/ui/releaseNotes.js`, the index.html modal markup, the deferred-startup wiring in `src/game/gameOrchestrator.js` and the releaseNotes unit sources (U06995-U06997) at commit `9501dfcbee05237a753df191861a0e9a4018848d`. Status: partial. Open finding: the "built once during deferred UI startup" wording predates the lazy first-open content build asserted by U06997; no explicit superseding acceptance was found and the spec was not weakened. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed.

# Production stack controls

- First lower-half activation pauses every queued item for that button, preserving its count and any paid progress.
- Repeated lower-half activations on that paused stack remove one queued item at a time and refund any paid progress when its interrupted item is removed.
- A lane immediately continues its next unpaused stack. Multiple stacks may stay paused; a lane with only paused stacks stays idle.
- Upper-half activation resumes a paused stack without adding an item, taking priority in its production lane. Subsequent upper-half activations add items as usual.
- Unit factory lanes remain independent. Paused stacks and interrupted progress survive save/load and replay commands.
- Paused buttons display a pause icon. Desktop hover over the bottom name label opens the information sheet; hovering elsewhere does not. The label and sheet have square corners. Keyboard focus retains access to the sheet.
- Desktop hover shows a wide white arrow at 25% opacity: up over the upper half, down over the lower half including the label.

Performance: no work added to simulation ticks or entity rendering. Hardware 75 FPS acceptance is pending on dev; no hardware GPU was verified in the cloud environment.

## Audit evidence

Audit evidence: [Qwen batch 5](../docs/spec-audit-qwen-batch5.md) rows 3–4 sampled the stack pause/remove/resume queue mechanics against `src/productionQueue.js` `setStackPaused`/`refundSuspendedProduction`/`restoreSuspendedProduction` and `src/ui/productionControllerButtonSetup.js` with U05420/U05421 (partial: replay/lane assertions incomplete), and the pause icon, bottom-label hover sheet, keyboard focus access and 25% white hover arrow against `styles/sidebar.css` and `src/ui/productionHoverCard.js` with only content-level sheet coverage (U03481 inspected; partial). Open findings at commit `87a5b8b7d052bb5ba1e40dc95b9f1560e07a05e5`: the `production_stack_pause` replay persistence and the icon/arrow presentation have no inspected assertion. Independent review: Replay persistence and lane independence lack separate inspected assertions. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed.

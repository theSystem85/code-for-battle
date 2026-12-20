# Experimental Swipe to Code

The Automation modal offers Swipe to Code below the Buttons and CFBL tabs. Both tabs use the current automation draft and its available commands. Buttons displays the staged field values and newly created states. CFBL displays the generated source. **Done** applies the staged edits to the modal draft. **Save automation** saves that draft. **Cancel swipe** or Escape restores the draft from before the swipe session.

- A default session starts at **State 1 · action**. New drafts use Continuous and Blank automation. Use **Back** to revisit the template and execution settings. A Buttons session opens at the focused field when available. Use **Start at field…** to jump directly to a field. Automation and state names use defaults or existing values. Edit a state name in Buttons after the session. Named states appear in CFBL as `state 2 "Reserve production" {`, and references still use state numbers.
- The first list starts on the right on touch devices and on the left on desktop. A 500 ms hover or hold reveals the next list on the opposite side. Move across the shared edge to select the highlighted option. A touch swipe can also cross before the preview appears. Only the active list highlights a selection.
- Each list shows up to four scrolling options and a pinned **Back** row. The first list shows **Exit** in that row. Numbers use an increase/decrease control with the field's range and step. Tap or click any available option to select it. Desktop also supports wheel scrolling, arrow keys and Enter. Backspace returns to the previous choice.
- Choose **if** or **if not** in a single step when editing an IF expression. To add or edit an ELSE branch, start a fresh session from **Add ELSE** or its target in Buttons. Existing rules and unrelated ELSE targets are preserved.

## One-handed authoring

TODO ID `IMP-38742fb963cc4ad7b48ecf8f51274e98`

- The opaque panels share an edge. On phones they sit above the bottom-right mini lists with a 16 px gap. They occupy at most half the viewport height. Each list is at most half the available width, capped at 184 px on phones and 246 px on desktop.
- Click or tap a part of the live rule sentence to revisit its field. Buttons keeps the sentence above the scrolling form. During swipe mode the sentence sits above the panels. A transition names the destination before its action, for example “then go to state 2 to build a new Power plant and wait for completion.” ELSE branches appear on their own lines.
- Single-answer steps apply automatically until the next choice that needs input. New states retain the current start state. The state’s next-step list offers **Add IF rule**, **Add state**, and **Finish** together, subject to availability. **Finish** applies the draft and **Exit** cancels the session directly.

- While the swipe picker is open, the editor behind it transitions to a 5 px blur over one second. Closing the picker or choosing a field reverses the transition. The picker stays sharp, and questions and choices have no native hover tooltips.

## Mobile mini lists

TODO ID `IMP-ce38a88ea8564f479e9d077611eae70d`

The mini lists mirror both full-size panels, including their visible options, navigation row, highlight, and next-list preview. The thumb can move across both mini lists in one gesture. The 40 px circle on the full-size lists shows the corresponding position and fades after release. Hold near a scrolling edge to browse, swipe across the shared edge to continue, or tap a mini option to select it. The same actions work directly on the full-size lists. **Swipe to Code Mini List Scale** in Settings sets the width and height multiplier. The advanced Runtime Configuration dialog also lists it under **Controls**. It defaults to 0.5, supports 0.25–1.0, and applies the next time the picker opens.

TODO ID `BUG-b4affa28c0d74aa1b043103cf9f3e4eb`

Safari text selection and touch callouts are disabled during gestures on both list surfaces.

## Verification

Chromium tests exercise direct touch, mini list mirroring, the virtual fingertip and the scale setting, pinned navigation, active-only selection, the setup steps, merged IF choices, and editing a number and an ELSE target before inspecting the generated CFBL. The 60 FPS hardware acceptance check is pending on a device with a verified GPU. Pointer events update one DOM cursor while the thumb is on the mini lists. The mirrored rows update only when the picker state changes.

## Desktop input and touch startup

BUG-832946a26a444e8fb263b178872e98a5 · BUG-61a3c475fd1547af8994e680fa15de08

A desktop mouse highlights the row under the pointer. The game camera does not receive arrow keys sent to the picker. The mobile editor opens with its Swipe to Code button focused, so opening the editor doesn't focus a text entry field and invite iOS AutoFill. On touch layouts a scrim dims the editor during Swipe to Code without sampling a full-screen backdrop. The touch picker keeps the editor form and summary synchronized without scrolling the background field into view on each selection.

The original white-flash reload still needs confirmation on the physical iPhone 13 Pro Max. JavaScript errors observed before a reload can be inspected with the [Browser error report](browser-error-report.md).

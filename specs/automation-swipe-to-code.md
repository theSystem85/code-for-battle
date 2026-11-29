# Experimental Swipe to Code

The Automation modal offers Swipe to Code below the Buttons and CFBL tabs. Both tabs use the current automation draft and its available commands. Buttons displays the staged field values and newly created states. CFBL displays the generated source. **Done** applies the staged edits to the modal draft. **Save automation** saves that draft. **Cancel swipe** or Escape restores the draft from before the swipe session.

- Fields follow the Buttons form in reading order. A Buttons session starts at the focused field when available. Use **Back** to reach earlier questions, or use **Start at field…** to jump directly to a field. Automation and state names use defaults or existing values. Edit a state name in Buttons after the session. Named states appear in CFBL as `state 2 "Reserve production" {`, and references still use state numbers.
- The first list starts on the right on phones and on the left on desktop, with the selected choice centered. Each list shows at most five rows. Vertical pointer distance from the center controls scrolling speed. Only the visible rows are rendered. A 500 ms dwell reveals the next list on the opposite side. Crossing into that list selects the choice and immediately closes the previous list. The incoming list aligns its starting row with the previous selection's vertical position.
- Each list ends with **Back**. Numbers use an increase/decrease control with the field's range and step. Desktop users can also click options, scroll with a wheel, or use arrow keys and Enter. Backspace returns to the previous choice.
- Swipe authoring creates IF rules. To add or edit an ELSE branch, start a fresh session from **Add ELSE** or its target in Buttons. Existing rules and unrelated ELSE targets are preserved.

## One-handed authoring

TODO ID `IMP-38742fb963cc4ad7b48ecf8f51274e98`

- The opaque panels share an edge. On phones they sit in the bottom-right corner and occupy at most half the viewport height. A list grows to fit its choices, up to half the available width and 184 px on phones or 246 px on desktop.
- Click or tap a part of the live rule sentence to revisit its field. Buttons keeps the sentence above the scrolling form. During swipe mode the sentence sits above the panels. ELSE branches appear on their own lines.
- Single-answer steps apply automatically until the next choice that needs input. New states retain the current start state. If continuing would finish the draft, the current list offers **Finish** directly. Crossing after dwelling on **Finish** applies the draft without another choice list.

- While the swipe picker is open, the editor behind it transitions to a 5 px blur over one second. Closing the picker or choosing a field reverses the transition. The picker stays sharp, and questions and choices have no native hover tooltips.

## Verification

Chromium tests exercise a continuous phone touch across alternating panels, and editing an action, a number, and an ELSE target in Buttons before inspecting the generated CFBL. The 60 FPS hardware acceptance check is pending on a device with a verified GPU.

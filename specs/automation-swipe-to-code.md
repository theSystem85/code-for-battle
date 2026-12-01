# Experimental Swipe to Code

The Automation modal offers Swipe to Code below the Buttons and CFBL tabs. Both tabs use the current automation draft and its available commands. Buttons displays the staged field values and newly created states. CFBL displays the generated source. **Done** applies the staged edits to the modal draft. **Save automation** saves that draft. **Cancel swipe** or Escape restores the draft from before the swipe session.

- A default session starts at **State 1 · action**. New drafts use Continuous and Blank automation. Use **Back** to revisit the template and execution settings. A Buttons session opens at the focused field when available. Use **Start at field…** to jump directly to a field. Automation and state names use defaults or existing values. Edit a state name in Buttons after the session. Named states appear in CFBL as `state 2 "Reserve production" {`, and references still use state numbers.
- The first list starts on the right on touch devices and on the left on desktop. A 500 ms hover reveals the next list on the opposite side. Cross into that list to select the option. On touch devices, the stick below the lists moves a fingertip cursor. Deflection sets its speed through a dead zone and a gentle curve, and the cursor stays inside the picker. Hovering a row highlights it, a tap on the stick selects it, and moving into the revealed list swipes. Only the active list highlights a selection.
- Each list shows up to four scrolling options and a pinned **Back** row. The first list shows **Exit** in that row. Numbers use an increase/decrease control with the field's range and step. Desktop users can also click options, scroll with a wheel, or use arrow keys and Enter. Backspace returns to the previous choice.
- Choose **if** or **if not** in a single step when editing an IF expression. To add or edit an ELSE branch, start a fresh session from **Add ELSE** or its target in Buttons. Existing rules and unrelated ELSE targets are preserved.

## One-handed authoring

TODO ID `IMP-38742fb963cc4ad7b48ecf8f51274e98`

- The opaque panels share an edge. On phones they sit above the bottom-right navigation stick with a 16 px gap. They occupy at most half the viewport height. Each list is at most half the available width, capped at 184 px on phones and 246 px on desktop.
- Click or tap a part of the live rule sentence to revisit its field. Buttons keeps the sentence above the scrolling form. During swipe mode the sentence sits above the panels. A transition names the destination before its action, for example “then go to state 2 to build a new Power plant and wait for completion.” ELSE branches appear on their own lines.
- Single-answer steps apply automatically until the next choice that needs input. New states retain the current start state. The state’s next-step list offers **Add IF rule**, **Add state**, and **Finish** together, subject to availability. **Finish** applies the draft and **Exit** cancels the session directly.

- While the swipe picker is open, the editor behind it transitions to a 5 px blur over one second. Closing the picker or choosing a field reverses the transition. The picker stays sharp, and questions and choices have no native hover tooltips.

## Mobile stick selection

TODO ID `IMP-ce38a88ea8564f479e9d077611eae70d`

The stick does not map up, down, left, or right directly onto the highlight. While it is held, a 40 px semi-transparent circle shows the virtual finger. Releasing the stick without leaving the dead zone clicks the control under the finger. Moving while it is held feeds the same row highlight and cross-list swipe as a pointer over the lists. The circle fades out after a short idle period. A real touch on the lists is unchanged.

TODO ID `BUG-b4affa28c0d74aa1b043103cf9f3e4eb`

Safari text selection and touch callouts are disabled on the mobile stick.

## Verification

Chromium tests exercise the mobile virtual finger, pinned navigation, active-only selection, the setup steps, merged IF choices, and editing a number and an ELSE target before inspecting the generated CFBL. The 75 FPS hardware acceptance check is pending on a device with a verified GPU. The finger is one DOM cursor updated only while the stick is held.

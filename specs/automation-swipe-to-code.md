# Experimental Swipe to Code

The Automation modal offers Swipe to Code below the Buttons and CFBL tabs. Both tabs use the current automation draft and its available commands. Buttons displays the staged field values and newly created states. CFBL displays the generated source. **Done** applies the staged edits to the modal draft. **Save automation** saves that draft. **Cancel swipe** or Escape restores the draft from before the swipe session.

- Fields follow the Buttons form in reading order. A Buttons session can restart at any selectable field with **Start at field…**. Automation and state names use defaults or existing values. Edit a state name in Buttons after the session. Named states appear in CFBL as `state 2 "Reserve production" {`, and references still use state numbers.
- One list starts on the left with its selected choice centered. Each list shows at most five rows. Vertical pointer distance from the center controls scrolling speed. Only the visible rows are rendered. A 500 ms dwell reveals the next list on the opposite side. Crossing into that list selects the choice and immediately closes the previous list. The incoming list aligns its starting row with the previous selection's vertical position.
- Each list ends with **Back**. Numbers use an increase/decrease control with the field's range and step. Desktop users can also click options, scroll with a wheel, or use arrow keys and Enter. Backspace returns to the previous choice.
- Swipe authoring creates IF rules. To add or edit an ELSE branch, start a fresh session from **Add ELSE** or its target in Buttons. Existing rules and unrelated ELSE targets are preserved.

## Verification

Chromium tests exercise a continuous phone touch across alternating panels, and editing an action, a number, and an ELSE target in Buttons before inspecting the generated CFBL. The 75 FPS hardware acceptance check is pending on a device with a verified GPU.

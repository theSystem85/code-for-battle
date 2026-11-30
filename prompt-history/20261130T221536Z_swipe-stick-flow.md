# 2026-11-30T22:15:36Z

Codex using GPT-6

Improve Swipe to Code mode by ensuring that

1. Merge the “not” step before an IF expression into one list showing only “if not” and “if”.
2. Start the default swipe flow at the State 1 action by assuming Continuous and Blank automation. Keep both skipped steps reachable by going back.
3. Keep the Back button visible at the bottom of the options list and scroll only the other options.
4. Show Exit in the first list in place of Back and the extra “swipe here to exit” screen. Show Finish in the last list in place of Continue and the extra “swipe here to finish” screen.
5. On mobile, navigate with a virtual stick that reuses the unit remote-control UI. Support four directions and a center hold. Use up/down deflection to control scrolling speed. Show the selected option only in the active list, even when the next list is previewed. Put the stick in the bottom-right of a portrait phone, with the lists ending above it and a protective gap.
6. Combine Add IF rule, Add state, and Finish into one list.
7. Phrase the transition as “In State 1, if power surplus < 0, then go to state 2 to build a new Power plant and wait for completion.”

Ask if anything is unclear. Otherwise implement and push to dev when ready.

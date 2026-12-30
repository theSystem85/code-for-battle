# Resizable expanded build grid

BUG-80e927190a094298a3b4d4eeeda2f756
IMP-eaab16dc029948799de15b959100d415

## Summary

On a phone, the expanded sidebar build list is a nested scroller. A swipe that starts on a build button was captured by that list and never reached the sidebar, so Speed, the accordions, and Statistics stayed below the fold. The list still scrolls on its own. At its top or bottom edge the same gesture continues through the rest of the sidebar.

The list's lower edge is a drag handle. The player sets how tall the list may grow. The choice is stored in the game IndexedDB settings and applied again on the next visit. A shorter or rotated viewport clamps the visible height without forgetting the stored choice.

## Behavior

1. The default cap is three rows, the same cap as before this change.
2. The minimum cap is one row of buttons. The maximum cap leaves the drag handle and at least 72px of the following sidebar content inside the sidebar scrollport when the list is aligned to the top of that scrollport.
3. The handle looks like a thin divider across the list, with a small rounded knob and three thin grip strokes in the center. The painted control is slim. The hit target stays 32px tall so a finger can grab it. Pointer and touch dragging use pointer capture. The handle sets `touch-action: none` and cancels the touch move so the page does not scroll during the drag.
4. The stored value is the player's chosen height. Orientation and viewport changes re-clamp the displayed height. Returning to a larger viewport restores the stored height when it fits.
5. Portrait condensed mode does not show the handle. The horizontal build bar is unchanged.

## Performance

No simulation tick, animation frame, or entity render path changed. Work runs on pointer, touch, wheel, and resize events. Resize handling only writes one CSS variable. This change does not certify 60 FPS. No hardware GPU was available for that check.

Audit evidence: [Qwen batch 6](../docs/spec-audit-qwen-batch6.md) row 9 sampled behaviors 1–5 against source and test sources at commit `0e86c8df53619cf56254c928dfb46448f638dad0`. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; the cap, handle styling and IndexedDB persistence clauses are partial (U07427/U07429 bodies inspected, U07423–U07430 titles), the portrait-condensed hide clause was only partially traced, and open findings stay in the report. Independent review: The 72px reserve and reclamp/restore assertions were not inspected, and the portrait rule remains unverified.

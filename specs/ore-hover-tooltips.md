# Ore hover tooltips

Hovering a visible ore tile shows its crystal level, the value of the next harvest, and the total remaining value on that tile. The total includes each harvest from the current density down to level one, at 1,000 credits per level at the time of each harvest.

Hovering a seed crystal shows the seed level and total remaining harvest value of its current field. The field follows cardinal connections through ore and other seed crystals. It counts each ore tile once and gives the seeds themselves no harvest value.

The tooltip follows the mouse and refreshes during harvesting, ore growth and camera movement. It hides when the pointer leaves the canvas or moves off the ore, while dragging, and when the window loses focus.

Audit evidence: [Qwen batch 6](../docs/spec-audit-qwen-batch6.md) row 14 sampled the tooltip requirements against source and test sources at commit `0e86c8df53619cf56254c928dfb46448f638dad0`. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; the content, value math and depleted-tile refresh clauses are source-aligned (U07307/U07308 bodies inspected), while the mouse-follow, camera/growth refresh and hide conditions are source-only, and open findings stay in the report.

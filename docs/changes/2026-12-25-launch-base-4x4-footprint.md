# Civilian launch-base artwork — matched-size review (partial)

IMP-bb5338e1c7074ca49f00db9e9b3e6969. The original, approved 192×192 spacecraft factory and launch-base map artwork has been inspected directly. A neutral Chrome Canvas [side-by-side preview](2026-12-25-launch-base-4x4-scale-preview.html) draws both original sheets at the exact 32 px tile scale, then at an equal 2× enlargement. The factory remains 3×3. The second panel is only a hypothetical 4×4 display; it is not an implemented construction change.

![Actual Chrome 1× and 2× matched-size comparison](assets/civilian-launch-scale-20261225.webp)

Actual decoded Canvas artwork bounds (alpha >16, at 1×):

| Image | Display rectangle | Content width × height |
| --- | --- | --- |
| Factory, current | 96×96 px | 76×90 px |
| Launch base, current | 96×96 px | 52×90 px |
| Launch base, hypothetical 4×4 | 128×128 px | 70×120 px |

Visual inspection shows the depicted factory spacecraft is shorter and broader, while the launch-base spacecraft is taller and narrower. Enlarging the entire launch-base image would bring its width closer to the factory's visible presence, but increases the height difference. Uniform scaling cannot make the spacecraft proportions identical. Both neutral layout rectangles are separate and do not clip the artwork. This review does not certify actual 4×4 game placement or legal collision behaviour.

## Why no runtime footprint or sprite variant change was applied

The existing base's dimensions are not an isolated presentation property: the game consumes them outside generic civilian construction layout, including shared visibility. The candidate's 3×3 → 4×4 runtime placement change was therefore not adopted. No visibility, fog, construction, gameplay or simulation code or data was changed. No existing save dimensions or migration changed. The 3×3 runtime dimensions and all approved original artwork, prepared tiers and manifest remain exactly as at the base commit. No 4×4 footprint or new launch art was deployed.

## Verification

- Actual isolated local Chrome E10020–21: two passed (1.5 s), using only neutral artwork presentation. Source images decoded at 192×192. Browser Canvas display widths 288/288/576/576 (exact 1×/2×), non-overlapping rectangles and fully contained artwork at 96/128 px. Existing prepared variants decoded at 96/192/288, logical 96×96, anchor (48,48).
- Visual screenshot reviewed at 1× and 2×. Focused lint, diff and unique test IDs verified. No broad suite, game simulation, GPU benchmark or live-save test performed; exact unchanged data means no new save compatibility assumption is required.

Status remains `PARTIALLY_IMPLEMENTED`: matched-scale review and evidence are complete; the actual scale/layout request remains unresolved.

# Unit command history

PERF-c0414d27fdd1413eb5c2ef826e85dea9

Keep history for every unit. At 320 units and 60 ticks per second the observer can run 19,200 times per second. Compare path length and the first two coordinate pairs against the existing copied snapshot. Equivalent replacements and empty paths reuse the snapshot. Changes during cooldown still advance the snapshot. Continue recording target and retreat changes independently, retaining the ten-entry limit. No new fields enter saved state.

## Verification

20,000 successive histories matched the previous observer across path edits, advancement, replacement, ownership, attack and retreat changes. In Node, 320 units × 1800 observations on unchanged three-point paths took a median 59.90 ms before and 22.82 ms after over eleven alternating paired runs after warmup.

Muted headed Chrome on M5 Ultra with hardware WebGPU water, seed 11, DPR 2, 320 starting units, 60-second traversal and callback tracing enabled. Before and after p99 was 14.4 ms. Max went from 93.3 to 106.7 ms, intervals above 16.67 ms from four to five, long tasks from two to one and peak sampled JS heap from 183.7 to 182.4 MB. The earlier baseline overlapped browser tests. These single runs cannot establish a frame pacing improvement or physical presentation acceptance.

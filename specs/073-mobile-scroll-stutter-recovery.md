# Mobile scroll stutter recovery

## Requirement
Map panning on touch devices, specifically iPhone 13 Pro Max, must remain smooth during normal scrolling and during combat-heavy scenes with bullets, animations, and explosions.

## Implementation notes
- Mobile terrain chunks use the same 16-tile chunk span as desktop to reduce per-frame chunk count and draw calls while retaining a larger mobile cache to avoid edge eviction during pans.
- Chunk render-state checks use an incremental numeric hash instead of array collection plus joined strings, preserving mutation detection with lower allocation and GC pressure.
- The mobile frame watchdog is a stall-only fallback and is disabled during active scroll and visible combat effects so it cannot compete with native `requestAnimationFrame` pacing.

## Verification
- Required unit suite: `npm run test:unit`.
- Required changed-file lint autofix: `npm run lint:fix:changed`.

Audit evidence: [Qwen batch 6](../docs/spec-audit-qwen-batch6.md) row 13 sampled the implementation notes against source and test sources at commit `0e86c8df53619cf56254c928dfb46448f638dad0`; the combat-heavy-scene smoothness clause was skipped per the audit scope. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; the 16-tile chunk span and watchdog gating are source-only, the incremental numeric hash clause was not located, and open findings stay in the report.

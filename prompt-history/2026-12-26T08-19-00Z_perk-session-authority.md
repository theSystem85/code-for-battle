# Perk session authority

- UTC start: approximately 2026-12-26 08:19:00, following the orbital multiplayer audit.
- Request: Apply the same researched-perk requirements to all factions. Fix the independently identified multiplayer purchase authorization gap, without making orbital purchases available prematurely.
- Scope: Only existing perk purchase receive-handler and its authorization tests. Use the actual authenticated session party, reject attempts to act as another faction or as the host, and reject live peer requests during replay. Legitimate guest, host and recorded replay behavior remains.
- Harness: ChatGPT Dot delegated coding task. Exact model/version and token counts unavailable.
- Deployment: local candidate only; Dev pending independent integration.
- UTC end: 2026-12-26T08:25:15Z (measured; approximately six minutes elapsed including full test and local WebRTC waits; overlapping orbital candidate verification and no independently measured active-coding time).
- Verification: before fix two new focused regressions failed (cross-party charge and remote replay mutation); after fix 87 focused tests green, full unit 530 files/6,896 tests (85.47s) and integration 2 files/86 tests (5.05s) green. Real isolated host/guest test exposed the existing snapshot-driven UI hold cancellation; E2E is kept separate pending the coordinated UI correction. No hosted deployment claimed.

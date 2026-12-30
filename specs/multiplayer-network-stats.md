# Multiplayer Network Stats Overlay

## Context
- Date: 2025-11-26
- Prompt Source: Continue iteration request ("Continue to iterate?")
- LLM: GPT-5.1-Codex (Preview)

## Requirements
1. **Data Collection**
   - Track bytes sent/received on both host (`webrtcSession.js`) and client (`remoteConnection.js`) WebRTC data channels.
   - Maintain cumulative totals and rolling-per-second rates (resettable counters + totals).

2. **Presentation**
   - Extend existing FPS/performance overlay (`fpsDisplay.js`) to show:
     - Upstream (send) rate in B/s and human-readable units.
     - Downstream (receive) rate in B/s.
     - Total bytes sent/received (KB/MB units) since session start.
   - Only reveal stats block when any network traffic has occurred; keep UI hidden otherwise.

3. **Rendering & UX**
   - Display stats within FPS overlay container (top-right) separated by a divider line.
   - Update values at most once per second to avoid DOM spam; reuse existing FPS throttling logic.

4. **Interpolation Integration**
   - Ensure bullet interpolation updates run alongside unit interpolation on remote clients for smooth visuals whenever network snapshots arrive.

## Open Tasks
- Wire stats tracking to every `send`/`message` handler on host/client data channels.
- Surface computed rates/totals via `networkStats` object exported from `gameCommandSync.js` (note: state sync functionality now in `stateSync.js` module).
- Invoke `updateBulletInterpolation()` with the same cadence as unit interpolation to keep projectile visuals smooth for clients.

Audit evidence: [Qwen batch 9](../docs/spec-audit-qwen-batch9.md) rows 11–12 sampled the byte counters and the overlay presentation against `src/network/networkStats.js`, `src/network/gameCommandSync.js`, `src/network/webrtcSession.js`, `src/network/remoteConnection.js`, `src/ui/fpsDisplay.js` and U00926/U00962 at commit `f4302bc6dd6bc25ddb573f0d83dee5eee3affcf4`. Status: partial for data collection and the one-second rates; partial for the overlay presentation (source-only, no inspected assertion; the once-per-second DOM cadence was not traced to a throttle constant). The bullet-interpolation requirement was outside the audit scope. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report. Independent review: Completeness across every send/message handler remains unverified.

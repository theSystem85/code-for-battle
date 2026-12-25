# Own ordinary oil-maintenance status notice

Partial progress for FEAT-beb962fd14f443d5bfc78eb710d7019d. The client now displays the short English text **“I’m leaking oil!”** for a newly observed oil-leak status on an owned ordinary unarmed ground-support vehicle (Harvester, Ambulance or Fire Engine). No other vehicle type or owner receives this new notice.

A UI-only 750 ms observer reads the existing `oilLeakActive` flag, not its source or any simulation rule. Only a false-to-true transition on a previously observed live entity creates a toast and a single labeled notification-history row. A clear status rearms it; new/imported/replaced entities and new maps establish a baseline. Replay, remote sessions, spectator/editor and ended games do not run the observer. It does not create MCP/network event metadata. A history click uses the existing camera-focus helper after re-validating the live entity, match and owner; stale references do nothing. No game command, selection, fuel/repair calculation or simulation state is modified by this observer.

## Verification

- Focused Vitest U10040–U10044: transition/dedup/rearm, owner and ordinary-type filtering (including unreadable unrelated status getters), loaded/replaced baseline, blocked scopes and stale click reference.
- Actual isolated Chrome E10013: paused shared unarmed medical-service fixture, explicitly seeded ordinary existing status flag, one toast/history event, no repeated row while unchanged, one new event after clear/reactivate, actionable live vehicle camera reference. Audio requests blocked; no simulation or media generation.
- Targeted ESLint, diff and unique test IDs checked. The canonical ticket remains **partially implemented**: this adds text only, not the separate fire status/audio, ambience, voice assets or delivery requirements. No new audio files or rights claims.

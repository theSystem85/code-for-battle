# Ordinary oil-maintenance status voice (spec)

Canonical TODO: **FEAT-beb962fd14f443d5bfc78eb710d7019d** (#1389), subsystem “Audio and Voice”. This spec covers the **local voice read-aloud of the already deployed own ordinary oil-maintenance text notice** only. The separate fire status notice, fire ambience and any licensed/recorded voice assets remain open under the same TODO and are explicitly out of scope here.

## Scope

- Applies only to the existing client-only observer in `src/ui/ordinaryOilStatusNotifications.js`: an owned, live, ordinary unarmed service vehicle (Harvester, Tanker Truck, Ambulance, Fire Engine — the same set the oil-trail renderer uses) whose `oilLeakActive` flag is observed flipping from false to true on the same live entity.
- The voice is an **audible layer of the existing text notice**, not a second notification: it is triggered at the exact point where the “I’m leaking oil!” toast and the single notification-history row are created. Same transition, same dedup, same rearm-on-clear, same replay/remote/spectator/editor/terminal scope blocks, same clickable own-unit reference.
- Spoken text is the notice text itself: **“I’m leaking oil!”**, English, first person, short.
- The tanker truck was added to the notice’s `LABELS` set so the text notice and the voice cover the whole ordinary fleet named by the request.

## Implementation

`src/audio/ordinaryStatusVoice.js` exports `speakOrdinaryStatusNotice(text)`. It uses the browser’s **local speech synthesis only** — no audio file, no network request, no external voice API, no game-state or schema change, no simulation involvement. It returns `true` only when an utterance was queued and never throws, so the text notice is unaffected by voice failures.

Gates, in order (all read-only, all existing user preferences):

1. `window.speechSynthesis` and `SpeechSynthesisUtterance` must exist; otherwise stay silent.
2. `isHeadlessAudioMuted()` — the same automation guard the tutorial narration uses (spec 027), so headless/automation runs never queue speech.
3. The player’s existing voice toggle: `speechEnabled` from the stored `rts_tutorial_settings` (the “Enable tutorial voice” checkbox in Settings and the tutorial Voice button), read through the existing `readFromStorage` helper with the existing default (on). This is the game’s only persisted voice switch; the tutorial label is the known semantic limitation (see below).
4. Master volume via `getMasterVolume()`: `0` (sidebar Volume slider at 0, or benchmark mute) stays silent; any positive level is applied to `utterance.volume`, so the existing Volume slider scales the voice. The stored tutorial voice selection (`selectedVoice`) is applied only when it resolves to an English voice explicitly marked `localService`. Otherwise choose another explicitly local English voice, or stay silent.

Existing speech is never canceled or queued behind; when synthesis is busy, the text notice remains visible and the spoken version is skipped.

No new autoplay or permission change: speech is only ever triggered by the existing notification transition during an active local match, and browsers that block gesture-less speech simply do not play it (graceful degradation).

## Non-goals / forbidden in this change

- No gameplay damage, fuel, fire-propagation, ignition, combat/weapon or hidden-state logic change; the observer reads the existing flag and writes nothing.
- No fire-status notice, fire ambience or mix-cap work (separate part of #1389).
- No recorded/licensed voice assets, no ElevenLabs or other external voice API calls, no secret keys, no new audio files (so no audio-catalogue or sound-mapping entries are required).
- No game-state schema change, no save/replay/network format change, no MCP/network event metadata.

## Verification

- Unit (mocked speech): `tests/unit/ordinaryStatusVoice.test.js` U11270–U11275 and U11278–U11279 — speak-once with English lang and master volume; voice-toggle off; master volume 0 / slider level; headless automation mute; missing speech support or empty text; stored voice selection and stale index. `tests/unit/ordinaryOilStatusNotifications.test.js` U11276–U11277 — the observer calls the voice exactly once per transition, never duplicates while unchanged, rearms after clear, and the fleet set includes the tanker truck.
- E2E: `tests/e2e/ordinaryStatusVoice.test.js` E11270 — real game entry point on the shared rescue fixture: one history row per transition, no duplicate, clickable own-unit camera reference, and the recorded speech stub receives nothing while automation keeps its silent state (speech toggle off, volume 0) even after the player enables voice through the real settings checkbox and volume slider. Independent actual Chrome E2E on the Mac Studio passed (10.4 s), using the correct Runtime Config tab. Physical audible QA remains pending.
- Manual QA: pending (only a user result can mark PASSED/FAILED on the TODO record).

## Known limitations

- The voice toggle reused is the tutorial-scoped “Enable tutorial voice” preference; it is the only persisted voice switch in the game, and the E2E/automation conventions already treat it as the TTS switch. A dedicated gameplay-voice toggle would be a new setting and is out of this scope.
- Headless automation never queues speech by design (spec 027); the positive speech path is covered by mocked unit tests, not by the standard E2E environment.
- Only explicitly local English voices are used; if one is not available the notice remains text-only. Voice quality depends on installed local voices.

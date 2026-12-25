# 2026-12-25 — Ordinary oil-maintenance status voice

## Feature

- [x] **Speak the own ordinary oil-maintenance notice with the local browser voice** — the already deployed “I’m leaking oil!” text notice (owned ordinary unarmed service vehicle leaking oil) now also reads the same short English line aloud through local speech synthesis, as an audible layer of the exact same notice: same observed transition, same single toast and single notification-history row, same rearm-on-clear, same replay/remote/spectator/editor/terminal scope blocks and the same clickable own-unit reference. No duplicate notice, no second observer.
  - Spec: [specs/ordinary-oil-status-voice.md](../../specs/ordinary-oil-status-voice.md)
  - TODO: FEAT-beb962fd14f443d5bfc78eb710d7019d (#1389), still partially implemented — the fire status notice, fire ambience and licensed/recorded voice delivery remain separate open parts of that ticket.

## Details

- New `src/audio/ordinaryStatusVoice.js` (`speakOrdinaryStatusNotice`): local `speechSynthesis` only. No audio file, no network request, no external voice API, no secret key, no game-state/schema change, no simulation or damage/fuel/fire/ignition/combat logic change. It never throws, so a failing voice cannot affect the text notice.
- Gates (all existing user preferences, read-only): speech synthesis support present; `isHeadlessAudioMuted()` automation guard (same as tutorial narration, spec 027); the player's existing persisted voice toggle `speechEnabled` from `rts_tutorial_settings` (Settings “Enable tutorial voice” checkbox / tutorial Voice button, existing default on); master volume — silent at 0 (sidebar Volume slider at 0 or benchmark mute), otherwise the slider level scales the utterance. The stored tutorial voice selection is applied when it still resolves.
- `src/ui/ordinaryOilStatusNotifications.js`: the tanker truck joins the notice's `LABELS`, so text and voice now cover the whole ordinary fleet named by the request (Harvester, Tanker Truck, Ambulance, Fire Engine — identical to the oil-trail renderer set). The voice call sits at the single point where the text notice fires.
- No new autoplay or permission change: speech is only triggered by the existing notification transition in an active local match; browsers that block gesture-less speech degrade silently.

## Verification

- Unit (mocked speech): U11270–U11275 in `tests/unit/ordinaryStatusVoice.test.js` (speak-once with English lang + master volume; voice toggle off; volume 0 / level follows slider; headless automation mute; missing speech support / empty text; stored voice selection and stale index). U11276–U11277 in `tests/unit/ordinaryOilStatusNotifications.test.js` (observer calls the voice exactly once per transition, no duplicate while unchanged, rearm after clear, tanker truck covered). All 15 focused tests pass, including U11278–U11279 for explicit local English voices and preserving existing speech.
- E2E: E11270 in `tests/e2e/ordinaryStatusVoice.test.js` drives the real game entry point on the shared rescue fixture (one history row per transition, no duplicate, clickable own-unit camera reference, recorded speech stub stays empty while automation is silent even after enabling voice through the real settings checkbox and volume slider). Parent ran actual isolated Chrome E11270 successfully (10.4 s) with the correct settings tab. Audible QA is not claimed.
- `npm run test:unit`, `npm run lint`, `npm run test:ids` and `node scripts/todo.mjs validate` were run for this change set (results in the prompt-history entry). Manual QA on a real browser is pending; only a user result may mark the TODO verification PASSED/FAILED.
Independent review: only explicitly local English voices, no global speech cancellation or speech backlog. 6750 unit and 86 integration tests passed.

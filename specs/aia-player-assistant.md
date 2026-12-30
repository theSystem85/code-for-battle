# AIA — opt-in in-game player assistant (private local models)

Canonical TODO FEAT-13b637dcecd34cd18c1e5dcdd363d411. Core implementation
originated in the completed local Pi/Qwen job cfb-aia-20261229-0501,
commit 18a327be; reviewed integration preserves its isolated AIA catalog,
local composer, overlay, settings, session/unlock gates, controller and tests.
No private prompt history or unrelated source changes are imported.

AIA is for the current human's ordinary economy and service facts in a
supported local single-player session. It is not a party-AI controller, a
weapon/attack feature, a generic chat proxy or an automation editor.

## User flow
- Settings → Runtime → AIA Player Assistant. Off by default. Choose Qwen
  ordinary review, JEV typed ordinary review, or qualified Pack-of-Pups
  factual narration through the existing fixed localhost CFB gateway. Enter
  its owner-supplied session key in local model settings; the key remains
  memory-only. No AIA endpoint, key or other secret is stored. The model
  service must already be qualified/running; AIA cannot start or swap models.
- The panel is locked until the player owns a living, completed, connected
  AI Center and the own electricity grid supplies it. Deficit, destruction,
  sale or disconnect re-locks it. Existing AI Center behavior is untouched.
- The bottom-left panel has history, status, minimize/close/reopen and an
  explicit Ask AIA now button. The normal check is interval-limited
  30–600 simulation seconds, at most 1–4 requests/game minute and one
  in-flight request. Manual ask bypasses only the interval.
- Model requests are gated on enabled, unlocked, normal local host/human
  scope and visible active simulation. Pause, hidden page, disabling,
  model/key revision, closing the panel, match change and center loss invalidate pending
  results. The pause view updates without initiating inference.
- AIA projects only the existing gateway numeric schema: own credits,
  gross generation/consumption, six whitelisted ordinary building counts
  and three service-vehicle counts. No owner IDs, coordinates, queue/current
  entity IDs, raw game state, prompts, other-party data or action envelopes are
  sent. Local context may additionally summarize ordinary own service
  availability and progress, but remains in the browser.
- Qwen/JEV select one fixed ordinary review category through
  `/v1/cfb/economy`; Pack chooses a finite factual topic through
  `/v1/cfb/commentary`. The client locally composes all displayed text,
  never displays arbitrary model wording and never runs model-generated
  instructions. Invalid/unavailable model responses degrade only to explicitly
  labelled local verified facts (no alternate model).
- Suggestions are finite own-only local UI options. The player must click;
  enabled, unlock, session, ownership, ordinary facility/service eligibility,
  funds, button state and queue acceptance are revalidated. Queue actions
  use existing ordinary Power Plant/Ore Refinery production controls.
  Service suggestions are restricted to ordinary own service vehicles, existing
  native workshop/refuel handlers, and are only executed on a user click.
  Benign camera focus is independent of targeting and does not issue orders.
  No automatic placement, combat, weapon or opponent control exists.
- Optional TTS is browser-local English voice only: no remote/default voice
  fallback; effective effects/master mute and volume, stale/duplicate guards,
  do not interrupt unrelated narration. Pausing/disabling cancels active AIA
  speech. Standard headless automation stays silent.
- The bottom-left panel also carries one explicit, accessible Economy draft
  entry button. It opens the existing validated economy review dialog
  (specs/economy-draft.md) with its own configured JEV draft-model selection
  — never the AIA commentary/narration model and never the CFB gateway. The
  player opens the dialog explicitly, types or enables and starts the
  microphone, reviews the transcript, sends explicitly, reviews the valid
  editable draft and copies it manually; no new grammar, actions, model
  endpoint, permissions or automation paths exist. The entry is usable only while the AIA is visible and unlocked by its powered AI Center in a supported session. The standalone Automation editor entry remains independent. A missing draft model is reported as a clear
  actionable status on the entry and inside the dialog. Losing availability
  (re-lock, unsupported or hidden session, disabling), hiding, closing,
  resetting or a match change cancels recognition and any pending draft
  request; repeated opens never stack a second dialog. Pausing keeps the
  player-driven dialog alive. The Automation editor path is unchanged.

## Verification

The AIA draft entry was separately checked on the current Dev candidate: seven new unit cases (U99986–U99992) and Chromium E99999 passed with mocked provider responses. It is disabled while locked/offline/unavailable; no actual microphone or provider was used.

Focused AIA tests cover finite gateway projection and validation, unlock,
settings isolation, lifecycle/rate/visibility, local composition, ordinary
click actions, speech gating and the Economy draft entry lifecycle
(U99986–U99992 plus the mocked E99999, which intercepts the draft endpoint
and verifies that only ordinary commentary uses the gateway). The six Qwen-origin browser E2Es exercise
the real panel and native building placement/queue UI in isolated ordinary
local single-player fixtures with mocked private gateway replies, not actual
model traffic. The model gateway health and model capacity are separately
qualified; actual AIA live inference remains pending real browser access and
ready model services. No user game saves, remote credentials, prompt archives
or unrelated combat tests are part of this fixture.

Audit evidence: [Qwen batch 10](../docs/spec-audit-qwen-batch10.md) rows 4–6 sampled the opt-in/unlock gating and presentation requirements against `src/aia/aiaSettings.js` (disabled default), `src/aia/aiaUnlock.js` (`evaluateAiaUnlock`), `src/aia/aiaController.js` (request gating/rate limit), `src/aia/aiaComposer.js` (local composition), `src/aia/aiaOverlay.js` and `src/aia/aiaSpeech.js` (`en-US`, own-speech-only cancel) with inspected bodies U11461, U11472–U11474, U11477–U11480, U11440, U11444, U11433, U11450–U11454, U11456–U11457 and U11470 at commit `6178cbe6efe4b3d99613e14f8a9f45e70d5472dc`. Status: gating (row 4) and presentation (row 5) partial (inspected assertions, tests not run); the economy draft entry lifecycle (row 6, U99986–U99992/E99999) is partial — titles inspected only. No speech quality, live inference or model reachability is claimed. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report. Independent review: Controller lifecycle assertions beyond the specific enabled/unlock/rate tests were only title-level. Labelled degradation and independent narration/cancellation behavior were not assertion-inspected.

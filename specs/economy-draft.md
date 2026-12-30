# Economy draft assistant

In Settings → Runtime Config → LLM Strategic AI, add an ordinary economy model and choose it separately for automation editor mapping. The default is off. Removing the selected model clears the choice. Open Automations → build unit → Economy draft.

## Input and consent

Type up to 500 characters or enable dictation and press Start microphone. Enabling alone never starts capture. Speech uses the English locale from the shared language pack. The browser handles permission and may process audio. Opening the assistant stops live voice commands. One final utterance replaces the input. Stop, disable, window blur, hiding the page, closing or a recognition error ends capture. Typing remains available without speech support.

Only Send for draft sends the visible request and a fixed mapping instruction to the displayed JEV Ollama endpoint and model. The request omits credentials and rejects redirects. A 30-second wall-clock timeout bounds the UI wait independently of the paused simulation. Discard cancels pending work and clears the fields.

## Review boundary

Request one fixed minimum total of 1–20 own harvesters, ambulances or tanker trucks. For example, ask to keep four harvesters in total or replace a missing ambulance. CFBL compares a count with a literal. Four harvesters per refinery cannot track a changing number of refineries here. Choose a fixed total yourself. Ask for different service types separately.

Only a vehicle token and integer are accepted from the model. Local code builds a two-state continuous CFBL draft using the same vehicle for the own count and single factory production, waiting for production with ordinary factory rally delivery. Both the exact template and existing CFBL parser, including perk checks, must accept the draft. Edited text is rechecked on input. Review the interpretation manually, since syntax checks cannot confirm intent.

This separate dialog has no connection to the editor controller, save or activation actions. Use Copy validated draft to copy only a currently valid draft, then manually paste it into the editor. If clipboard access is unavailable the text is selected for manual copy. No simulation, AI, replay, multiplayer, save schema, placement, rendering or production behavior changes.

## AIA overlay entry point

The bottom-left AIA assistant panel (specs/aia-player-assistant.md) offers the same dialog through one explicit, accessible Economy draft button. It reuses this module and its configured JEV draft-model selection unchanged — same bounded 1–20 fixed own harvester/ambulance/tankerTruck totals, same exact local validation, template and parser, same consent, dictation and manual-copy flow; no new grammar, actions, model endpoint or credentials. The AIA entry is gated by its powered AI Center and supported session. The standalone Automation editor remains independent. The entry shows a clear actionable status while no draft model is configured, and the dialog re-checks the provider on every open. Opening from the overlay stops live voice commands like the editor path. When AIA loses availability (re-lock, unsupported or hidden session, disabling), hides, resets or closes, the dialog is dismissed and recognition plus any pending request are cancelled; pausing keeps it alive; repeated opens never stack a second dialog. The Automation editor path (Automations → build unit → Economy draft) is unchanged.

## Verification

- Run `node_modules/.bin/vitest run tests/unit/economyDraft.test.js` for U99700–U99705.
- The AIA overlay entry point is covered by tests/unit/aiaOverlay.test.js (U99987–U99991), tests/unit/aiaController.test.js (U99986) and one mocked E2E (tests/e2e/aiaAssistant.test.js, E99999) that intercepts the JEV endpoint and asserts the dialog never contacts the AIA gateway.
- Run `CFB_LIVE_UPDATE=1 npm run build` and serve dist on 127.0.0.1 port 4192. Use `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4192 PLAYWRIGHT_SKIP_WEB_SERVER=1 PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node_modules/.bin/playwright test tests/e2e/economyDraft.test.js --workers=1 --reporter=line` for E99700–E99702.
- The Chrome tests use fake recognition and intercept the provider call in the page. Verify startup, consent, stop and fallback, invalid edits, failed responses and isolation from the original form. Real speech and model quality remain unverified.

Audit evidence: [Qwen batch 10](../docs/spec-audit-qwen-batch10.md) row 7 sampled the consent/review-boundary requirements against `src/automation/economyDraft.js` (`draftProvider`, `reviewIssue` 1–20 totals, `mapReply`), `src/ai/localModelEndpoint.js` (`redirect: 'error'`) and `src/ui/policies/economyReview.js` (30 s abort at :114) with inspected bodies U99702–U99705 at commit `6178cbe6efe4b3d99613e14f8a9f45e70d5472dc`. Status: partial — reply-validation, edited-draft recheck, endpoint-consent and dictation-exclusivity clauses are assertion-verified (source only, tests not run); the 30 s timeout and redirect rejection are source-only, and the settings default-off/removal-clears clause has no inspected assertion. Real speech and model quality remain unverified. Non-normative evidence snapshot: no tests were run and no manual QA is claimed.

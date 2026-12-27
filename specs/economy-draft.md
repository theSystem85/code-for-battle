# Economy draft assistant

In Settings → Runtime Config → LLM Strategic AI, add an ordinary economy model and choose it separately for automation editor mapping. The default is off. Removing the selected model clears the choice. Open Automations → build unit → Economy draft.

## Input and consent

Type up to 500 characters or enable dictation and press Start microphone. Enabling alone never starts capture. Speech uses the English locale from the shared language pack. The browser handles permission and may process audio. Opening the assistant stops live voice commands. One final utterance replaces the input. Stop, disable, window blur, hiding the page, closing or a recognition error ends capture. Typing remains available without speech support.

Only Send for draft sends the visible request and a fixed mapping instruction to the displayed JEV Ollama endpoint and model. The request omits credentials and rejects redirects. A 30-second wall-clock timeout bounds the UI wait independently of the paused simulation. Discard cancels pending work and clears the fields.

## Review boundary

Request one fixed minimum total of 1–20 own harvesters, ambulances or tanker trucks. For example, ask to keep four harvesters in total or replace a missing ambulance. CFBL compares a count with a literal. Four harvesters per refinery cannot track a changing number of refineries here. Choose a fixed total yourself. Ask for different service types separately.

Only a vehicle token and integer are accepted from the model. Local code builds a two-state continuous CFBL draft using the same vehicle for the own count and single factory production, waiting for production with ordinary factory rally delivery. Both the exact template and existing CFBL parser, including perk checks, must accept the draft. Edited text is rechecked on input. Review the interpretation manually, since syntax checks cannot confirm intent.

This separate dialog has no connection to the editor controller, save or activation actions. Use Copy validated draft to copy only a currently valid draft, then manually paste it into the editor. If clipboard access is unavailable the text is selected for manual copy. No simulation, AI, replay, multiplayer, save schema, placement, rendering or production behavior changes.

## Verification

- Run `node_modules/.bin/vitest run tests/unit/economyDraft.test.js` for U99700–U99705.
- Run `CFB_LIVE_UPDATE=1 npm run build` and serve dist on 127.0.0.1 port 4192. Use `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4192 PLAYWRIGHT_SKIP_WEB_SERVER=1 PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node_modules/.bin/playwright test tests/e2e/economyDraft.test.js --workers=1 --reporter=line` for E99700–E99702.
- The Chrome tests use fake recognition and intercept the provider call in the page. Verify startup, consent, stop and fallback, invalid edits, failed responses and isolation from the original form. Real speech and model quality remain unverified.

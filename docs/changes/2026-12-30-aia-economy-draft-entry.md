# AIA Economy draft entry point

- [x] **Reach the validated CFBL Economy draft from the AIA in-game assistant** — an explicit, accessible Economy draft button in the bottom-left AIA overlay opens the existing shared economy review dialog with its configured JEV draft-model selection (not the AIA commentary/narration model), keeping the bounded 1–20 fixed own harvester/ambulance/tankerTruck totals, the exact local validation/template/parser, consent, dictation and manual-copy rules, and cancelling the dialog plus recognition/pending request when AIA loses availability, hides, resets or closes; nothing is inserted, saved, activated or turned into game commands.
  - Spec: specs/aia-player-assistant.md, specs/economy-draft.md

- Related AIA requirement: FEAT-13b637dcecd34cd18c1e5dcdd363d411. Entry requires a powered AI Center; existing CFBL perk validation is unchanged.
- Verification: seven new unit cases and one new isolated Chromium E2E (E99999) passed on the candidate. Provider response was mocked; native speech and actual model integration are not claimed.

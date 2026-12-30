# 015 - Autosave and resume paused PWA sessions

## Requirements
- Maintain a dedicated `lastGame` checkpoint under `rts_save_lastGame` through the [browser storage adapter](070-indexeddb-browser-storage.md), with [storage compression](browser-save-storage-compression.md). Replace it on each checkpoint.
- Save the current game automatically at least once every 60 seconds whenever an eligible game is active, even if it is paused. During [guided Dev demos](dev-feature-demos.md), keep the recovery checkpoint intact and block named saves until the original session returns.
- When the player pauses, immediately write a `lastGame` save and mark the session for auto-resume so a suspended PWA can return to that spot.
- Save the session when the page is hidden or being unloaded to protect against iOS PWA eviction.
- On startup/resume, if the auto-resume flag is set and `lastGame` exists, load it automatically so a paused session returns without manual input, then clear the flag.

## Audit evidence

Audit evidence: [Qwen batch 1](../docs/spec-audit-qwen-batch1.md) rows 1–5 re-checked these requirements against source and test sources at commit `c088e34c3435bf4b9e30fbe655f28a10f80df6bb`. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

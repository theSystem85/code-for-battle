# Save Game Editor file compatibility

- Import .cfbz, legacy .cfb and legacy .json directly into the in-game editor as drafts. Use the same bounded, digest-validated CFBZ decoder as ordinary save imports. Corrupt or invalid files show an error and retain the prior editor draft.
- Existing browser saves continue to open through the decoded storage adapter, including compressed IndexedDB and localStorage fallback records.
- The JSON tab shows the editable state immediately; map tile data stays protected as before. Preserve the source's map records (including legacy map-grid and ore-position keys) and untouched envelope/state metadata; do not activate or modify the running match.
- Export the current validated edited JSON directly as .json or CFBZ without first writing it into browser storage. CFBZ wraps the same complete JSON without lossy conversion, using the native browser codec or the existing pako envelope fallback.
- Save as new persists the full edited snapshot through the compressed browser-storage adapter, with verified durable storage. Overwrite is only available for an actual opened browser save and retains its explicit confirmation.
- Existing table and strategic preview tabs remain available. No game simulation or entity behavior changes.

## Verification

- Three new Unit tests U99971–U99973: legacy source/map preservation, compact source, direct JSON and malformed data rejection. Existing save and compact format Unit suites pass.
- Two new Chrome End-to-End tests E99971–E99972: real editor file picker, JSON edits, actual CFBZ download and reimport, exact JSON download, corrupt-envelope rejection without losing the draft, compact CFB and CFB2-in-CFBZ import, verified new browser-save persistence, and correct CFBZ fallback export with native compression disabled.
- Screenshot reviewed on desktop. Native Safari/iOS testing and public Dev deployment are pending integration.

Audit evidence: [Qwen batch 1](../docs/spec-audit-qwen-batch1.md) row 23 (export without a browser-storage write; save-as-new through the compressed adapter) was deferred as unverified at commit `c088e34c3435bf4b9e30fbe655f28a10f80df6bb`; the code paths were not traced in that sample. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

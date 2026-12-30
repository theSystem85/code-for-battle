# Spec 051: Sidebar Save Game Import/Export

## Goal
Enable players to share efficient compact saves while retaining legacy JSON conversion for debugging.

## Requirements
1. Add an import icon button next to the existing save button in the sidebar Save/Load section.
2. The native picker accepts JSON, CFB and CFBZ. Detect the format from content.
3. Validate imported saves before persistence through the [browser storage adapter](070-indexeddb-browser-storage.md).
4. The same import button also accepts exported replay JSON files and persists them into replay storage.
5. In the save list rows, replace the old load/play button with an export icon button for non-mission saves.
6. Download metadata and state in the selected format. See [compressed files](compressed-save-files.md) for lossless wrapping and fallback.
7. Export filename includes save label and save date/time.
8. Save label in each row becomes the load trigger (clickable control) and loads the save.
9. Built-in mission rows remain non-exportable/non-deletable but can still be loaded from label click.
10. Export and import icons render correctly (no fallback glyph boxes).
11. Import file picker allows selecting multiple supported files in one action.
12. Single-file save import auto-loads the imported save immediately.
13. Single-file replay import auto-loads the imported replay immediately.
14. Multi-file import imports all selected save/replay files and does not auto-load any entry.
15. The import button tooltip reads "Import save game or replay".
16. Export filename order is timestamp first, then save label.
17. Save-game exports and replay baselines must include the full loaded map settings and static resource-tile state so later import/load cannot inherit ore layout or map configuration from another session.
18. New browser saves use the versioned, whitespace-minimal `CFB2` relational format by default; CFB files contain no JSON envelope or repeated per-row property names.
19. CFB emits one schema line per entity type followed by compact rows, grouping units by unit type and covering buildings, wrecks, decals/map palette entries, ore, mines, and every other serialized dynamic collection.
20. Compact maps store a tile palette table plus row-major run lengths and omit the redundant `mapGridTypes` and `orePositions`; loading reconstructs all three legacy views.
21. The sidebar remembers the export choice. Compressed CFBZ is the initial default alongside compact CFB and legacy JSON. This choice is independent of [storage compression](browser-save-storage-compression.md) and the CFB2 text in requirement 18.
22. Import accepts `.cfbz` envelopes, `.cfb` compact saves, version-one compact JSON saves, and legacy `.json` saves/replays.
23. A representative 200×200 uniform-map compact serialization must be under one tenth of the corresponding legacy serialization.
24. Unit rows preserve paths, current/queued user commands, primary and attack targets, and multi-target command IDs; planning blueprints and production build stacks remain serialized.
25. Map Settings opens a separate Save Game Editor modal with editable JSON and relational-table views, a read-only map boundary, file byte/character/line metrics, and confirmed overwrite or save-as-new actions.
26. The editor includes a Strategic LLM Preview tab showing the filtered, tabular context shape that would be transferred to a strategic model.
27. The Save Game Editor must visually match the Settings modal: dark overlay, dark panel and workspace, gradient header, blue active-tab/primary-action accents, consistent typography, fields, focus states, spacing, borders, and responsive mobile layout.
28. Enter in the name field prevents the default form action and invokes the same trimmed-label, quota-aware save path as the Save button (IMP-97086881d3fed2926c55e37568fc3ab8).
29. For editor draft import, protected map fields and file export, follow [editor compatibility](save-editor-cfbz.md) (FEAT-c0cc6a693958452e9bd4cf5d8a24e335). Requirements 2–6 and 21–22 reflect IMP-6fc64af92bf44843bcf4811ba80c0894.

## Validation
- E2E covers create save -> export -> delete -> import -> load from label behavior.
- Lint and changed-file checks pass.

Audit evidence: [Qwen batch 1](../docs/spec-audit-qwen-batch1.md) rows 6–12 re-checked the import/export requirements (including the IMP-6fc64af92bf44843bcf4811ba80c0894 range cited above) against source and test sources at commit `c088e34c3435bf4b9e30fbe655f28a10f80df6bb`. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

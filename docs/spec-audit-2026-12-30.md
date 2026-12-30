# Ordinary feature evidence at fa9b05556e39fa0405d4edf095c68026540a8b3a

The audit inventories 370 tracked Markdown paths under specs at the baseline.
It samples save workflows, settings, sidebar controls and release descriptions.
It is not a full implementation review of every spec. Read-only JSONL filtering
of shards 0 through 5 found 1,003 IMPLEMENTED rows out of 1,091. The selection
below used title terms for those UI and persistence areas and checked source,
tests and later superseding specs. The remaining shards are outside this dated sample. No historical list, queue, credentials, issue data or source enters the
benchmark package.

The To-Do List skill distinguishes implementation from revision-specific user
verification. Implement Approved TODOs describes an authenticated scheduled
queue, outside this audit. Its linked evidence principle applies here. No
record mutations or manual status changes. Art and release skills require
different deliverables and were excluded. The [benchmark spec](../benchmark/SPEC.md)
tracks the generic guidance reused.

**Baseline classifications** apply to the stated observation. Covered means
an aligned written requirement, code and relevant test exist. Gap means
missing or contradictory prose. Partial means only some of the path is
specified or exercised. Unverified means the available evidence cannot settle
the outcome. The last column records candidate action or residual uncertainty.
U numbers below passed in the scoped run. E numbers identify existing test
source only. Paths for tests are relative to tests/unit or tests/e2e with
the suffix .test.js. All numbered records below are IMPLEMENTED. #1081 has
NOT_APPLICABLE verification and the other numbered records have NOT_TESTED.
None establishes manual acceptance.

| Baseline | Requirement and canonical reference | Evidence at baseline | Reconciliation |
| --- | --- | --- | --- |
| Gap | #1444 IMP-6fc64af92bf44843bcf4811ba80c0894, [051](../specs/051-save-game-import-export.md) 2–6, 11, 21–22 vs [compressed files](../specs/compressed-save-files.md) | index.html importSaveInput and saveFileFormatSelect, src/saveGame.js getSelectedExportFormat, downloadSaveObject and importSaveDataFromFile, saveEnvelope E99902, saveGameImportExport E00102 | Removed JSON-only picker and download claims. CFBZ is the initial download choice, subject to fallback. Browser flow unrun. |
| Covered | #1444 [browser compression](../specs/browser-save-storage-compression.md), [070](../specs/070-indexeddb-browser-storage.md), 051 §18 | src/saveGame.js saveGame calls encodeCompactSave, src/storage/saveRecordCodec.js, saveRecordCodec U99961–66 | Preserved CFB2 named-save text and distinguished its optional storage envelope. |
| Covered | #1445 FEAT-c0cc6a693958452e9bd4cf5d8a24e335, [editor](../specs/save-editor-cfbz.md) | src/ui/saveEditorFormat.js buildEditedSave, saveEditorFormat U99971–73, saveEditorFormats E99971–72 | Linked 051 to existing editor contract. Unit evidence covers map preservation and invalid input, not full UI. |
| Partial | #1081 IMP-97086881d3fed2926c55e37568fc3ab8, [051](../specs/051-save-game-import-export.md) new §28 | src/saveGame.js keydown and click both call performSave. saveGame U03873 checks only that an input exists | Added Enter behavior. Actual key dispatch and durable result remain unverified. |
| Gap | #1468 BUG-a5391d955eec4eefa8ee3f08b10d337c, [066](../specs/066-savegame-storage-dnd.md) §1 | src/game/gameOrchestrator.js calls initMapSaveFileDropHandlers early. src/saveGame.js guards duplicate registration and calls loadDroppedFilesWithoutPersisting. saveGame U99002 checks repeated initialization without error | Specified early registration and first valid save. A startup drop event was not exercised. |
| Partial | [066](../specs/066-savegame-storage-dnd.md) §§2–4 vs [overview](../specs/save-overview.md) | src/ui/saveOverviewPopover.js uses formatSaveBytes in src/ui/saveOverview.js, saveOverview U99941–44. src/saveGame.js performSave and downloadSaveObject | Replaced MB-only sizing and JSON-only direct download. Quota recovery after a failed write remains unverified. |
| Gap | [Global audio](../specs/000-global-specs.md), AGENTS rule 22 | src/ui/settingsModal.js syncAudioCatalogue, src/audio/soundVersionPreference.js, audioCatalogue U07254–55 and soundVersionPreference U07259–61 | Added lazy panel, inventory and per-file preferences. Preview shutdown inspected only. |
| Gap | #1432 BUG-8d0b6ceed1c149b1bf50244d49e6a562, [Global audio](../specs/000-global-specs.md) | src/ui/audioCatalogue.css vertical scroll, src/ui/voiceInput.css flex sizing, voiceInputLayout E99991–92 check geometry and reachability | Added panel ordering and viewport cases. Browser rendering unverified. |
| Partial | #1466 BUG-0b1baf8d54934ea08a2de7bfcbe29198, [043](../specs/043-sidebar-action-button-style.md) | styles/base.css portrait flex and Zen rules, styles/sidebar.css playback shape, src/ui/pauseButtonIcon.js, pauseButtonIcon U98405, mobilePortraitActions E98405 and sidebarIconScale E98422 | Scoped earlier expanded-row guidance and added portrait fit, playback labels and dimensions. No phone checks. |
| Covered | #1415 BUG-86200b4f9e4c4f5580fc3aa612fa2d94, [release descriptions](../specs/dev-release-descriptions.md) | scripts/dev-release-descriptions.mjs fillMissingDeploymentDescriptions, src/ui/releaseDigest.js, devReleaseDescriptions U11200–04 | Kept existing fallback and empty-category rules. No deployment queried. |
| Unverified | #1440 IMP-f14e589a95734b6491a0c6cf381fcfb9, [settings disclosures](../specs/local-ai-ordinary-economy-and-commentary.md) | index.html independent details elements, src/ui/settingsModal.js clears open flags, localAiModelSettings E99941 narrow layout | Existing text retained. Full keyboard operation and reopen behavior were not run. |

## Local evidence limits

The focused Vitest run selected only the IDs above via npm run test:unit,
--configLoader runner, an eight-file allowlist through --exclude, and -t.
26 passed, 59 other tests in those files skipped. The initial Vite temporary
config write was blocked, then the runner loader succeeded. No full game suite,
browser, performance, hardware, device or Dev checks were made. Full suites
would include excluded areas. The audit makes no claim about those areas.

Use the file and ID together. At this baseline npm run lint passed ESLint
then reported 18 duplicate and three missing test IDs in unchanged suites.
For example saveOverview and localAiModelSettings share E99941. No ID was
reassigned. npm run lint:fix:changed found no applicable JavaScript edits.

## Whole-tree triage for Civic Works v2

The initial table is the first manual sample. The following inventory covers
the complete **baseline** tree, before candidate corrections. The reviewed
[benchmark contract](../benchmark/SPEC.md) is in this repository. Historical
trace lookup runs only on the controller, never inside generation.

```sh
cd benchmark
python3 -B audit.py --write
python3 -B audit.py
python3 -B audit.py --item 1438
python3 -B audit.py --resolve S239
```

The first command recreates two ignored tables. The second compares their
bytes with a fresh scan. Use --item with a permitted index for its ID, category,
status and available reference paths, or --resolve with a spec key or a
16-character source/test path digest. Do not feed the inventories to a model.

- **Spec denominator** — Git lists 372 paths under specs at the pinned commit.
  All receive keys in sorted path order and SHA-256 path prefixes. Of 370
  Markdown documents, 215 receive an ordinary topic, 108 need scope review
  and 47 are conservatively excluded. Two supporting files are counted
  separately. Topic matches include 50 terrain, 41 shell, 35 quality, 21
  lifecycle, 20 platform, 17 works, 14 archive, 9 logistics, 5 traffic and
  3 settings. Folder plans and follow-ups are counted as files, not as
  independent shipped features. Path triage is not a content review.
- **Record denominator** — The canonical query/get semantics are narrowed
  locally to exact IMPLEMENTED status via Git show on shards 0 through 5
  only. No global query, queue or legacy list is read.
  Every one of the 1,003 distinct matching IDs receives a row with shard and
  short index. Title then subsystem keyword triage assigns 682 ordinary
  candidates, 40 needs-scope-review and 281 excluded. These buckets are
  conservative estimates. Short titles and mixed topics can be misclassified.
  No titles, descriptions, acceptance criteria or record bodies are exported.
- **Trace method** — Match existing paths in references and implementationRefs
  plus exact canonical IDs found by Git grep in topic-filtered baseline specs,
  source, styles, scripts and tests. Twelve selected rows add manually
  inspected file links from the tables here. Excluded rows have no links.
  A link records file existence or an ID occurrence, never proof of behavior.
  The coarse pass found links to 95 distinct spec paths, including links
  from scope-review rows. A plan or superseded reference may be among them.
- **Ordinary candidates** — 389 unmapped (no eligible spec link), 255
  needs-code-evidence (spec but no retained implementation path), 8 partial
  (spec and implementation path without a retained test), 30 linked-unverified
  (all three). These sum to 682. No individual row is automatically marked
  covered. Unmapped does not establish a missing spec. Direct links can be
  sparse, stale, generic, or filtered out. No eligibility or QA conclusion
  is drawn for unavailable records. The narrower manual classifications
  above and below take precedence for the specific observations described.

Expected SHA-256 values for the generated inventory tables

| Ignored table under benchmark/tmp | SHA-256 |
| --- | --- |
| spec-inventory-2026-12-30.csv | c753028a42f39cff9109557d8784a17f768b458d6f319a40250515bbdabd4853 |
| implemented-inventory-2026-12-30.csv | 4e956fff018faf6b6c1bcf4ae87ac722bd4675cc03820cff4a7fbe58d2fd0924 |

## Additional manual cross-checks

Tests in this table were inspected as source only. No production tests were
run for the expansion. Historical verification text in existing specs is
preserved without renewal.

| Baseline | Spec and observed scope | Shipped evidence | Action or limit |
| --- | --- | --- | --- |
| Gap | [015](../specs/015-autosave-resume.md) calls the checkpoint localStorage-only | src/saveGame.js LAST_GAME_STORAGE_KEY, setStoredItem and demoCheckpoint guards, src/storage/checkpointEncoder.js, checkpointPipeline U07060–62 | Link storage adapter and document protected demo slot. Worker tests do not establish device recovery. |
| Partial | [021](../specs/021-tutorial-system.md) vs [110](../specs/110-input-method-controls-and-onboarding.md) | src/ui/tutorialSystem.js constructor, tutorialSystem/storage.js and progress.js migrateTutorialProgress, tutorialInputMethods U04490–96 | Replace device-only hints and old storage description. Include chooser, stable IDs and migration. |
| Partial | [136](../specs/136-map-settings-apply-button.md) promises disable after every apply | src/ui/mapSettingsApply.js apply captures values before awaiting, mapSettingsApply U02714–15 | Specify refusal and pending edits during regeneration. |
| Gap | #1447 [Zen](../specs/zen-mode.md) vs portrait rule #1466 | src/ui/zenMode.js syncControls, styles/base.css portrait selector, zenMode U99921–22, mobilePortraitActions E98405 | Scope visibility and pressed state. No hardware evidence. |
| Gap | #1438 empty [global production section](../specs/000-global-specs.md), covered in [rate spec](../specs/2026-12-29-production-power-deficit.md) | src/buildings.js productionRateByOwner, src/production/timing.js gridProductionRate and syncProductionClock, src/productionQueue.js, productionPowerRate U09994–95 | Add owner rate and retained progress to global index. No new economic behavior. |
| Covered | #1407 FEAT-9c1a1d9c6dbf45d3a0682e876792488a [power disconnect](../specs/2026-12-25-building-power-disconnect.md) | src/game/buildingPowerDisconnect.js, buildingPowerDisconnect U11284–87 | Existing ownership, service gating and serialized flags retained. |
| Covered | #632 FEAT-687757e6f6c6b2d892b11313b785f2d4 [offline mode](../specs/095-offline-mode.md) | src/pwa/offlineController.js uses localStorage by default, offlineState.js computeEffectiveOffline, offlineMode U03171–74 | Retained the localStorage exception. Save adapter changes do not imply this preference migrated. |
| Covered | [Terrain topology](../specs/organic-terrain.md) | src/rendering/organicTerrain.js normalizeBlobMask and terrainHash, organicTerrain U03198–U03200 | Retained topology. Benchmark uses a simpler cardinal mask. |
| Covered | [Ordinary navigation](../specs/2026-12-22-ordinary-navigation.md) | src/game/ordinaryNavigation.js and pathfinding.js, routeSchedulerDiagnostic U08941–43, ownOccupancyRegression U13400–02 | Kept pacing and collision concerns separate. No live movement or frame evidence. |
| Partial | [Blueprint reservations](../specs/2026-12-23-ordinary-blueprint-reservation.md) | src/planning/ordinaryBlueprintReservation.js, ordinaryBlueprintReservation U09755–57 and U09761 | Local foundation does not prove connected-session activation. No promotion to complete. |
| Covered | [Reload handoff](../specs/reload-worker.md) | src/pwa/updateWorker.js activateWaitingServiceWorker, updateWorker U99951–54 | Retain shared deadline and interrupted-install checks. No live update performed. |
| Unverified | [Native installation](../specs/capacitor.md) | vite.native.config.js, scripts/native-assets.mjs, nativeAssets U98420 | Font packaging evidence cannot certify installed offline startup. |
| Partial | [Guided demos](../specs/dev-feature-demos.md) | src/saveGame.js captures and restores paused state, featureDemos U98981–85 | Offer mapping and handoff tests do not establish complete interactive restoration. |

## Priorities for the next manual audit

The v3 browser benchmark adds no evidence of completion in the shipped
game. Keep the 682 ordinary candidates and the unresolved buckets above
as the original snapshot. Work in the following order.

1. Review the 40 ambiguous records for scope before extending any feature
   set. For the 389 unmapped rows, start with archive, lifecycle and
   settings. Look up the current owner spec and any superseding document,
   then link the exact requirement or leave it unmapped. Keep ambiguous
   matches separate from confirmed gaps.
2. For the 255 rows without retained code evidence, begin with durable
   saves, import failure recovery, settings migrations and offline startup.
   Trace a UI event through the adapter to the resulting persisted or
   restored state. Record file, symbol, revision and any contrary evidence.
3. For the eight partial rows, identify a behavior-level assertion covering
   the transition, including failure or interruption. For the 30 linked
   rows, inspect whether the test actually asserts the linked outcome.
   Keep historical results separate from a current run and user acceptance.

From benchmark/ run `python3 -B audit.py --write` and filter the ignored
implemented inventory by area and status. Resolve each candidate with
`python3 -B audit.py --item INDEX`. This is a review queue only.

## Incremental reconciliation and existing source of truth

The repository already has canonical TODO records with implementation status,
revision-specific manual verification and `references` / `implementationRefs`.
Follow [the current TODO schema and workflow](../specs/repository-todo-management.md)
and the repository's existing reconciliation rules. Do not maintain a second
backlog or infer a manual QA result from source inspection.

- [Qwen evidence batch 1](spec-audit-qwen-batch1.md) records 33 sampled
  requirements at Dev commit `c088e34c`: after the batch-2 correction,
  17 source-aligned, 9 partial, 3 spec gaps and 4 unverified. It includes the
  independent review correction of E00102 and cross-batch Stones default finding. It is an evidence snapshot, not an acceptance test run.
- [Qwen evidence batch 2](spec-audit-qwen-batch2.md) records 23 sampled
  requirements across 10 ordinary UI/map-decoration/preferences/
  render-performance specs at commit `bb00b65e`: 16 source-aligned, 4 partial
  and 3 spec gaps (findings recorded, no spec prose weakened); no TODO records
  were read or changed. The same commit adds durable, non-normative evidence
  links to the batch-1 specs. It is an evidence snapshot, not an acceptance
  test run.
- [Qwen evidence batch 3](spec-audit-qwen-batch3.md) re-verifies the batch-2
  references at commit `11a71a7b` (unchanged; only AIA files moved since),
  adds the evidence links to the ten batch-2 specs and samples 8 further
  ordinary renderer/cache/terrain-visual/tutorial-UI specs. It reconciles two
  findings with explicit acceptance evidence (decoration woodland/tree
  defaults 400/50 per `bb56a63b`; spec 136 Stones scaled default 1 vs full
  reference 40 per `c81371d5` and the 2026-10-25 decoration spec) and records
  the rest as open. It is an evidence snapshot, not an acceptance test run.
- [Qwen evidence batch 4](spec-audit-qwen-batch4.md) records 10 sampled
  ordinary update-reliability/app-shell requirements at commit `9501dfcb`:
  2 source-aligned and 8 partial (findings recorded, no spec prose weakened;
  no spec gaps or unverified rows). It lands the deferred evidence links on
  the eight batch-3 specs after confirming via `git diff --stat` that no
  source or test file changed since `11a71a7b`, and adds evidence links to
  the ten batch-4 specs. No TODO records were read or changed. It is an
  evidence snapshot, not an acceptance test run.
- [Qwen evidence batch 5](spec-audit-qwen-batch5.md) records 12 sampled
  ordinary resource/power/noncombat-production-UI requirements across 10
  specs at commit `87a5b8b7`: 3 source-aligned and 9 partial (findings
  recorded, no spec prose weakened; no spec gaps or unverified rows). None of
  these specs was sampled in an earlier batch. It reuses the already
  source-linked BUG-213611f2 emergency-fuel ID without touching records, and
  records open findings on stack-controls replay/presentation assertions, the
  spawn-progress explicit-pause bar discrepancy, and the 060 stagnation
  recovery plus an embedded external prompt-history fragment in that spec.
  No TODO records were read or changed. It is an evidence snapshot, not an
  acceptance test run.
- [Qwen evidence batch 6](spec-audit-qwen-batch6.md) records 15 sampled
  ordinary interface/layout/interaction/resource-tooltip/performance-UI
  requirements across 9 specs at commit `0e86c8df`: 1 source-aligned, 13
  partial and 1 unverified (findings recorded, no spec prose weakened; no
  spec gaps). None of these specs was sampled in an earlier batch. It adds
  durable, non-normative evidence links to the nine batch-6 specs and
  records open findings on the source-only 068 bottleneck overlay and 038
  widget placement clauses, the untested 041 font-fit fallback, the
  unlocated 073 incremental-hash clause and the unverified
  `mobileCanvasPixelRatioCap` layer separation. No TODO records were read
  or changed. It is an evidence snapshot, not an acceptance test run.
- [Qwen evidence batch 7](spec-audit-qwen-batch7.md) records 18 sampled
  ordinary camera/scroll-performance, font, scenery/map-asset, map-editor,
  sprite-sheet-editor and graphics-settings requirements across 9 specs at
  commit `d65c8d5b`: 1 source-aligned, 16 partial and 1 spec gap (the 016
  pipette/eraser binding mapping contradicts the shipped editor bindings;
  the finding is recorded and the spec prose was not weakened). None of these
  specs was sampled in an earlier batch. It adds durable, non-normative
  evidence links to the nine batch-7 specs and records open findings on the
  assertion-free 030 edge auto-scroll path, the unasserted 040 14px
  minimum, the untraced 137 per-frame bound clauses, the title-level
  scrolling-stall worker clauses, the untraced tuner tooltip/Apply path and
  the title-level large-nature placement and SSE clear-mode bodies. No TODO
  records were read or changed. It is an evidence snapshot, not an
  acceptance test run.
- [Qwen evidence batch 8](spec-audit-qwen-batch8.md) records 18 sampled
  ordinary loading-UX, public landing-page, sprite-sheet-editor,
  sprite-streaming/lifecycle, street, shoreline, ore and river-layout
  requirements across 9 specs at commit `81e1a980`: 4 source-aligned and 14
  partial (findings recorded, no spec prose weakened; no spec gaps).
  None of these specs was sampled in an earlier batch. It adds durable,
  non-normative evidence links to the nine batch-8 specs and records open
  findings on the unasserted 080 500 ms/reduced-motion clauses, the
  title-level 090 parallax clauses, the source-only 047 ignored water flag
  and title-level migration/pooling bodies, the source-only 138 protocol
  contract, the title-level 051 SOT-fill/underlay clauses, the title-level
  081 biome-turn clause and the untraced rock/snow shoreline clauses, and
  the title-level 2026-11-04 U07074–U07078 bodies. No TODO records were
  read or changed. It is an evidence snapshot, not an acceptance test run.
- [Qwen evidence batch 9](spec-audit-qwen-batch9.md) records 18 sampled
  generic test-runner configuration/test-ID metadata, Dev
  workflow/versioning, generic config-search UI, keyboard camera movement,
  transport numeric diagnostics, serialization compression envelope,
  multiplayer participant/rejoin metadata and scenery visual-eligibility
  requirements across 9 specs at commit `f4302bc6`: 1 source-aligned, 11 partial and 6 spec gaps (findings recorded, no spec prose weakened). None of
  these specs was sampled in an earlier batch. It adds durable, non-normative
  evidence links to the nine batch-9 specs and records open findings on the
  stale 023 JSON-coverage-reporter and `HTMLMediaElement` mock claims, the
  027 video-timing/`test:e2e:file` drift and the source-only headless
  mute-policy clauses, the dev-branch Netlify-preview wording contradicted by
  the shipped ignore tests (all PR previews build without a GitHub lookup),
  the savegame-compression evaluation since adopted as runtime
  `src/saveEnvelope.js` code (its experiment path no longer exists), the
  source-only network-stats overlay presentation, the title-level 131
  snow-placement bodies and the 131 sheet-availability clauses superseded by
  the retired-sheet registry. No TODO records were read or changed. It is an
  evidence snapshot, not an acceptance test run.
- [Qwen evidence batch 10](spec-audit-qwen-batch10.md) records 16 sampled
  generic FPS-overlay number display, replay file UI metadata, local model
  configuration/reachability, AIA presentation and powered unlock/opt-in
  gating, ordinary own-economy draft preview/history, numeric token stats and
  speech opt-in/privacy/settings requirements across 9 specs at commit
  `6178cbe6`: 2 source-aligned, 12 partial, 1 spec gap and 1 unverified
  (prospective voice-self-hosted-STT backlog spec with no shipped adapter).
  None of these specs was sampled in an earlier batch (the baseline index's
  IMP-f14e589a settings-disclosure row covers different requirements). It
  adds durable, non-normative evidence links to the nine batch-10 specs and
  records open findings on the source-only 039 overlay row gate and 056
  replay list metadata, the title-level AIA draft-entry suite (U99986–
  U99992/E99999), the source-only economy-draft 30 s timeout/redirect
  clauses, the source/title-level token-statistics cap and owner-display
  clauses, the source-only voice-input stop/preview handlers, the
  title-level local-AI accordion/remember-key/pilot-preview clauses and the
  mocked-endpoint scope of the reachability assertions. No TODO records were
  read or changed. It is an evidence snapshot, not an acceptance test run.
- [Qwen evidence batch 11](spec-audit-qwen-batch11.md) records 19 sampled
  generic multiplayer heartbeat/pause status, invite-button visual status and
  party-badge, rematch consent lifecycle, scenery mixed-biome generation,
  SSE image-converter UI/format metadata, automation view-toggle/text-view
  accessibility and phone-modal, and generic `.cfbl` import/export
  validation/UI requirements across 9 specs at commit `569de909`: 1
  source-aligned, 18 partial and no spec gaps or unverified rows (findings
  recorded, no spec prose weakened). None of these specs was sampled in an
  earlier batch. It adds durable, non-normative evidence links to the nine
  batch-11 specs and records open findings on the source-only 034 reconnect
  timer labels and kick-timer clause, the unasserted 061 invite progression
  and badge contrast/width/border surface (the `Invite ready` host
  notification survives outside the governed status text), the fully
  untested 064 converter, the source-only 075 distribution modes,
  plateau-snow bodies, camera-preserving regeneration and stateSync restore,
  the title-level 103 focus-indicator clause, the unasserted 104
  keyboard-dispatch path and escape-behavior body, the title-level 105
  focus-trap/teardown clauses, the source-only rematch timeout/concurrent-
  proposal/pause-restore branches and the source-only CFBL import sidebar
  notification/subscription wiring. No TODO records were read or changed. It
  is an evidence snapshot, not an acceptance test run.
- [Qwen evidence batch 12](spec-audit-qwen-batch12.md) records 13 sampled
  requirements across 8 specs at commit `8f847cfd`: in-game user documentation
  navigation/presentation (page, open paths, iframe close behavior, portrait
  inset/full-width, layering, sidebar row order), the changed-files lint-fix
  workflow, mobile initial landscape layout stability (sidebar collapse
  fallback, initial + deferred safe-area sync passes, bell top-left placement
  for all landscape sizes, portrait canvas inset extent), the grouped
  historical Netlify lockfile-install declarations (081/085/086 with per-PR
  failure records preserved), tutorial visibility gating during benchmarks
  (guard lifecycle, overlay/dock suppression, dedicated URL and `tutorial=0`
  skips) and the iPad A9X native-rendering research paper status: 1
  source-aligned, 11 partial, 1 spec gap and no unverified rows (findings
  recorded, no spec prose weakened). None of these specs was sampled in an
  earlier batch. It adds durable, non-normative evidence links to the eight
  batch-12 specs and records open findings on the unasserted 032 Escape/
  click-out handlers, 📖 toggle button, portrait CSS and row ordering, the
  fully unasserted 033 `lint-changed.js` surface, the source-only 044 collapse
  fallback, sync passes, bell position and canvas first-load extent, the stale
  `test:smoke` clause in the grouped 081/085/086 command (deliberately removed
  by the nightly-workflow change and pinned by U07479's negative assertion;
  the lockfile core remains aligned), the source-only benchmark-tutorial
  runner-level releases, narration-mute hook and graphics-tuner-frame skip
  clause, and the two research-paper rows whose test-assertion class does not
  apply (repository-state verification only). No TODO records were read or
  changed. It is an evidence snapshot, not an acceptance test run.
- [Qwen evidence batch 13](spec-audit-qwen-batch13.md) records 11 sampled
  requirement rows across 10 specs at commit `dccaedba`: the CSS stylesheet
  split and cascade order, the CI PR-check workflow configuration, README
  structure/links/presentation, legal-page routes/placement/discoverability
  (plus the stale 2026-04-13 back-link follow-up), the SSE transparent
  extraction, rectangular group tags, drop-import parity, extend-sheet
  controller and isolation/compact editors (ordinary display and metadata
  only) and the in-world status-bar gradient (cosmetic UI): 0 source-aligned,
  8 partial, 3 spec gaps and no unverified rows (findings recorded, no spec
  prose weakened). None of these specs was sampled in an earlier batch. It
  adds durable, non-normative evidence links to the ten batch-13 specs and
  records open findings on the stale 023 layout list and nonexistent
  `public/sw.js` reference, the source-only 024 step list, the unmeasured
  035 WebP quality clause, the 056 "Back to game" follow-up contradicted by
  the December 2026 re-addition pinned by E00306, the source-only 065
  group-paint workflow, the stale `createBlankSheet` 8x4 defaults in the
  extend-sheet spec (shipped 18/18), the title-level extend/controller/compact
  assertions and the source-only runtime black-key/cache-signature chain. No
  TODO records were read or changed. It is an evidence snapshot, not an
  acceptance test run.
- [Qwen evidence batch 14](spec-audit-qwen-batch14.md) records 22 sampled
  requirement rows across 10 ordinary scenery/visual-data, topology-cache,
  shoreline, decoration-cache, gyro-state, gamepad-shell and iOS-harness
  specs at commit `af743f50`: 3 source-aligned, 15 partial, 4 spec gaps
  and no unverified rows (findings recorded, no spec prose weakened). None of
  these specs was sampled in an earlier batch. It adds durable, non-normative
  evidence links to the ten batch-14 specs and records open findings on the
  stale 120 research-hypothesis symbols and superseded dtv1 sheet/packer
  record, the 121 roadside-ring supersession by its own 0.62.0 section, the
  unrecorded forest/city spacing exceptions against the blanket six-tile
  identity rule, the vestigial 1/40 ground-detail density versus the budget
  `groundDetailCount` placement, the stale 133 four-tile shore pass and the removed `shoreTags.mjs` reference,
  the source-only 134 SSE-collection/legacy-fingerprint clauses, the
  source-only 135 rotation performance declarations, the 2026-11-12
  21-versus-22 sheet-count drift, the source-only gyro permission/status/
  blur handlers, the descriptive 092 "indexes 0–3" poller clause, the
  source-only 092 tab layout and `applyCoopCamera` integration, and the
  source-inspected-only E00053–E00055 harness assertions (no device, browser
  or benchmark run). No TODO records were read or changed. It is an evidence
  snapshot, not an acceptance test run.
- For a requirement with a canonical TODO ID, reuse that ID; link the spec,
  implementation and relevant test in the existing record and relevant spec
  rather than duplicating the item. Existing implementation and QA statuses
  are authoritative for their stated revision.
- For older spec-only requirements without a confirmed ID, add a concise
  source/test evidence reference to the existing spec when reviewed. Do not
  invent an ID or mark the requirement implemented from a filename match.
  Distinguish a missing specification link from missing implementation.
- Keep evidence snapshots committed in Git; when revisiting a requirement,
  compare the referenced spec, source and test paths against the reviewed
  commit. Unchanged references can reuse the previous source review; changes,
  missing references or insufficient evidence require a focused recheck.
  Never mark source-aligned findings as manually QA-passed.
- New or changed implementation must use the existing reconciliation rule
  in AGENTS.md as part of the same change; record the actual tested scope and
  maintain a short playable manual test plan when relevant.

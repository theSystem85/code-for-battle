# Compressed save files

Patrick approved adoption after the [prototype evaluation](savegame-compression-evaluation.md). This specification supersedes its proposed rollout. The file wrapper leaves gameplay schema 30, simulation, replay commands, clocks, rendering, AI, production, controls and networking unchanged. Gameplay checklist items outside file persistence do not apply.

## Player workflow

Use Download Save or a named save’s export button. Compressed CFBZ is the default unless an export preference is already stored. Select Legacy compact CFB or Legacy JSON in the sidebar for older clients. Import detects content independently of the filename. A single import automatically loads, multiple files are listed, and dropping a save onto the map opens it without naming it in storage. Replay files still use Import.

Fresh downloads wrap the full UTF-8 snapshot JSON so the table encoder cannot discard redundant indexes or unknown fields. Named exports wrap the existing string directly. Explicit compact conversion retains the historical CFB2 rules, including reconstructed map indexes. Choose JSON for sharing complete snapshots with older readers. Named saves and checkpoints still use the existing synchronous string cache. Imports retain valid inner text, supplying legacy defaults for missing metadata. Browser persistence is separately described in [Browser save storage compression](browser-save-storage-compression.md); no bulk rewrite or deletion of previous records is involved.

Browsers with CompressionStream gzip and Blob streams use native compression. Missing or failing compression falls back to the original JSON or CFB text. Explicit legacy downloads trigger the anchor in the click task. Async compression can outlive transient activation on some browsers. If the browser blocks it, select legacy JSON and click again. Chrome was verified with real downloads. Physical iPadOS 16 Safari, WKWebView, Android WebView, file sharing, memory pressure and offline installation still need device checks. IndexedDB compression is covered by the separate browser storage specification, with readback and rollback checks.

## Format and recovery

CFBZ v1 contains ASCII CFBZ, byte 1, big-endian uint32 original byte count, gzip data and a 32-byte SHA-256 digest covering all preceding bytes. The digest detects corruption and offers no authentication. The bundled pako inflater and @noble/hashes support synchronous mission reads and offline imports without native gzip or Web Crypto. The reader checks magic before UTF-8 decoding and never retries a recognized damaged envelope as text. It checks size, version and hash before inflation, counts 32 KiB output chunks against the declaration, requires exact completion and rejects malformed UTF-8. Import checks state structure, depth, dimensions and schema migrations before changing bindings or storage.

Limits are 65 MiB per wrapper and 64 MiB per decoded or plain input. Maps allow up to 1,024 per axis, compact palette expansion up to 64 Mi serialized characters, and nesting up to 128. These are acceptance limits, not peak memory estimates. Oversize downloads remain available as legacy text but files exceeding import limits require a compatible reader. Preserve the original. To extract exact bytes offline in a checkout with dependencies, use a fresh destination and Node 22.12+ from the repository root.

~~~sh
node --input-type=module -e "import {readAsset} from './scripts/saveAsset.mjs'; import {writeFileSync} from 'node:fs'; writeFileSync(process.argv[2],readAsset(process.argv[1]),{flag:'wx'})" input.cfbz recovered.txt
~~~

For rollback keep the reader, switch new writes to legacy JSON, and restore old asset paths and loaders together from the prototype base. Never roll back player data.

## Asset provenance and verification

[Receipts](../tests/fixtures/save-migration.json) record original Git paths, stored and decoded byte counts, SHA-256 and source schema. Original mission bytes mean JSON.stringify of the complete exported object, including localized metadata and the untouched state string. Source JS hashes are separate. Locale files and registry order are unchanged. Each scenario embeds its original gzip bytes directly. Source records were read back independently from Git at 4473e2d6 and all 16 decoded outputs matched byte for byte.

| Corpus | Original physical bytes | Decoded JSON bytes | CFBZ bytes |
|---|---:|---:|---:|
| Three missions, schema 1 | 1,023,253 | 1,022,953 | 18,643 |
| Thirteen Dev fixtures, schema 19 | 2,511,690 | 65,287,368 | 2,512,223 |

Mission generators write verified assets through scripts/saveAsset.mjs. Vite inlines mission data in the save module in web and native builds. Dev scenario aliases share emitted files by SHA-256. Production and native bundles exclude QA files. The offline manifest includes the mission module and Dev scenario assets. A separate minimal v1 fixture protects the old reader.

Run the following checks with local Chrome and Vite. E99901 and E99902 remain opt-in for the original experiment. E99904–E99908 exercise the default download, exact persistence, corrupt inputs, fallback, missions, replay routing, every unique scenario and nonpersistent drop. U99904–U99906 verify receipts, migration parity and malformed input. No frame benchmark is part of these file checks. Hardware acceptance and the Dev deployment remain pending.

~~~sh
npx vitest run tests/unit/save* tests/unit/missions tests/unit/devTestScenarios.test.js tests/unit/releaseScenarios.test.js
CFB_SAVE_EXPERIMENT=1 PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' PLAYWRIGHT_BASE_URL=http://localhost:5293 PLAYWRIGHT_WEB_SERVER_COMMAND='VITE_HEADLESS_E2E_MUTE_AUDIO=1 npm run dev -- --port 5293 --strictPort' npx playwright test tests/e2e/saveContainer.test.js tests/e2e/saveEnvelope.test.js tests/e2e/saveGameImportExport.test.js tests/e2e/passiveContactScenario.test.js --workers=2 --reporter=list
~~~

### End-to-end load latency (Mac Studio, Chrome 159)

Opt-in `E99909`: generated 100×100 two-player save, identical source bytes, warm same-page local browser, six alternating rounds with first excluded. Median in milliseconds for original JSON versus CFBZ: file read/decode 6.2 / 25.6; parse 13.1 / 12.9; validated import 21.3 / 41.3; entire import and playable-map preparation 664.2 / 655.1. Sizes 5,774,334 / 210,773 bytes (96.35% reduction). Transfer time is not included; on this machine reconstruction dominates and local end-to-end difference is within normal variation. Physical Safari/iPad and network-constrained devices remain unmeasured.

Audit evidence: [Qwen batch 1](../docs/spec-audit-qwen-batch1.md) rows 20–22 re-checked the wrapper/decode limits, the CFBZ v1 header and the migration receipts/checks against source and test sources at commit `c088e34c3435bf4b9e30fbe655f28a10f80df6bb`. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.

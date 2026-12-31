# Engineering Refactoring Backlog

**Developer-only work queue.** Not part of the player-visible To-do. Do not implement from candidate claims without first reproducing the issue or verifying the maintenance benefit. No runtime or asset changes have been made.

## Audit and scope

- Baseline: Dev `b60d6f126457`, reviewed tree `8b4c1c47e6b8`; local Qwen4 35B-A3B UD-Q4_K_M via Splash, 2026-12-31.
- 103/103 screened files, 14,921/14,921 screened lines reviewed; 16 files conservatively excluded. This is a deep ordinary UI/persistence/tooling/media review, not a whole-game or combat-specific audit.
- 242 distinct candidates (34 high, 160 medium, 48 low); 13 unsupported claims rejected. Initial request transport failures were recovered by a bounded retry.
- Consolidated into 155 proposed packages in eight coherent domain batches. Each RF evidence ID is referenced exactly once.
- Audit: 38 model-request attempts; successful-response usage 265,183 input, 107,896 thinking, 63,215 output tokens. Consolidation: 18 successful domain blocks, 46,571 input, 43,671 thinking, 26,384 output tokens.
- Both audit and consolidation finished and drained. No gameplay or source changes and no runtime test claims. See [individual evidence, proposals and verification steps](REFACTORING_EVIDENCE.md).

## Execution rules

Work by coherent domain batch, not one prompt per checklist item. Revalidate each proposal against the current Dev head; record the observed failure or measured benefit, implement compatible changes, add focused tests, and record commit/test evidence before marking complete. Deferred items require investigation first. Preserve existing behavior and performance. Maintain IDs when results are revised; add new IDs only for new findings. Do not import this document into the in-game list.

## Batch overview

| Batch | Proposed packages | Evidence candidates |
|---|---:|---:|
| [B01 · Asset loading & caches](#batch-b01) | 14 | 20 |
| [B02 · Boot & release presentation](#batch-b02) | 21 | 34 |
| [B03 · Diagnostics & forms](#batch-b03) | 23 | 40 |
| [B04 · Generic networking & storage](#batch-b04) | 25 | 37 |
| [B05 · Input, layout & accessibility](#batch-b05) | 21 | 38 |
| [B06 · Release & build tooling](#batch-b06) | 9 | 14 |
| [B07 · Sprite editor UI](#batch-b07) | 30 | 45 |
| [B08 · Storage & lifecycle](#batch-b08) | 12 | 14 |

## Work packages

Qwen package triage: 46 high, 80 medium, 24 low, 5 deferred. These priorities reflect screening, not verified severity.

<a id="batch-b01"></a>

### B01 · Asset loading & caches

#### REF-001 · Idle asset queue: release cancelled generation keys

**Proposed** · High · [RF-001](REFACTORING_EVIDENCE.md#rf-001)

- Scope: Bound the cancelled-generation bookkeeping in the idle asset queue so a cancelled generation no longer permanently blocks a later request for the same asset/map/density key, and the tracking structure does not grow without bound over a long session. Existing cancel semantics and pump ordering are preserved.
- Verification: Unit tests: request an id for a generation, cancel that generation, then request the same id/generation again and assert the promise resolves after pump; assert the cancelled-key collection size stays bounded across many cancel/request cycles; re-run the existing idle asset queue tests to confirm unchanged scheduling and rejection behavior for genuinely cancelled work.

#### REF-002 · Sprite streaming scheduler: validate generations snapshot on update

**Proposed** · High · [RF-002](REFACTORING_EVIDENCE.md#rf-002)

- Scope: Validate or default the generations argument at the entry of the scheduler update path so a snapshot without generations is rejected before any state mutation, rather than throwing on the property read or storing undefined demand. Rejection rules should match the existing generation key handling.
- Verification: Unit tests: update with a valid generations object succeeds; update with generations omitted returns false, does not throw, and leaves desired state unchanged; malformed triples are rejected consistently with the existing key rules; full existing scheduler test suite passes.

#### REF-003 · Decorative orientation cache: assert canvas release on dispose

**Proposed** · High · [RF-003](REFACTORING_EVIDENCE.md#rf-003)

- Scope: Test-only strengthening of the dispose coverage for the decorative orientation cache so its memory-release contract is observable; no production behavior change is claimed by this package.
- Verification: Extend the fixture canvases with an observable release signal (released flag or zeroed dimensions); assert every allocated canvas is released exactly once and that repeated dispose does not double-release; mutation-check by making dispose only flip a flag and confirming the new assertion fails, then passes once canvases are actually cleared.

#### REF-004 · Music controls: tracked tooltip timer and returned teardown

**Proposed** · High · [RF-039](REFACTORING_EVIDENCE.md#rf-039), [RF-040](REFACTORING_EVIDENCE.md#rf-040)

- Scope: Track the long-press auto-hide timer and re-evaluate the active anchor when it fires so a pending hide cannot dismiss a newly shown tooltip, and return a dispose function that removes the listeners attached during setup and unsubscribes the music track subscription so re-initializing the module does not stack handlers or subscriptions. Single-setup behavior stays the same.
- Verification: Fake-timer test: long-press button A, release, focus button B within the hide window, advance past the timer, and assert the tip remains visible showing B's text; test calling setup twice on the same fake document, disposing the first handle, then dispatching one click and asserting the toggle action fires exactly once; assert the track subscription count returns to baseline after dispose.

#### REF-005 · Sound version preference: memoize parsed storage document

**Proposed** · Medium · [RF-035](REFACTORING_EVIDENCE.md#rf-035)

- Scope: Parse the stored sound version preference once and invalidate the memo on setSoundVersion (and any storage-change hook) so repeated lookups during asset path resolution and config document export stop re-reading and re-parsing storage. Returned preference values must be identical to current behavior.
- Verification: Unit test stubbing the storage read with a call counter, asserting a single read across a batch of asset path resolutions and one for the config document export; throughput measurement of asset path resolution over 500 paths before and after; tests covering memo invalidation after setSoundVersion and handling of missing or invalid stored data.

#### REF-006 · Prepared asset loading: propagate timeouts to decode and offline sprite fill

**Proposed** · Medium · [RF-036](REFACTORING_EVIDENCE.md#rf-036), [RF-037](REFACTORING_EVIDENCE.md#rf-037)

- Scope: Make the prepared-image decode deadline configurable and forward the caller's timeout from the load path, keeping the current value only as the default, and give the offline sprite derivative fill an optional timeout/abort signal using the existing timeout helper so a stalled response cannot block the remaining entries. Caching and fill ordering semantics are unchanged.
- Verification: Unit tests with fake image and fetch implementations that never settle: assert the load path rejects at the configured deadline rather than the hardcoded default and still uses the existing default when none is supplied; assert the offline sprite fill rejects on timeout with a short deadline and that a subsequent call can start a new fill; existing asset loading timeout tests continue to pass.

#### REF-007 · Music tooltip: expose track title to assistive technology

**Proposed** · Medium · [RF-038](REFACTORING_EVIDENCE.md#rf-038)

- Scope: Keep the tooltip as a visual layer but expose the current track title through an accessible relationship on the music buttons or an assertive live region updated when the tip is shown or refreshed, without altering the visual presentation.
- Verification: Accessibility-tree assertion (axe or DOM snapshot) that the music buttons reference the tip element or that a live region carries the title; snapshot test confirming visual markup is otherwise unchanged; manual screen-reader pass confirming the title is announced on focus and on track change.

#### REF-008 · Asset metadata fetch: make cache mode an explicit option

**Proposed** · Medium · [RF-041](REFACTORING_EVIDENCE.md#rf-041)

- Scope: Introduce a cache-mode option in the asset metadata loader defaulting to the browser default, with 'no-cache' requested only by callers that genuinely need freshness, instead of always bypassing the HTTP cache for content-hashed URLs.
- Verification: Test with a stub fetch implementation recording the init object: assert the default call uses the default cache mode and an explicit option still yields 'no-cache'; verify callers requiring freshness still pass the option; measure repeat-load and offline-reload request counts/latency before and after.

#### REF-009 · Idle asset queue: bounded idle rescheduling and backlog-only capacity accounting

**Proposed** · Medium · [RF-042](REFACTORING_EVIDENCE.md#rf-042), [RF-043](REFACTORING_EVIDENCE.md#rf-043)

- Scope: In src/utils/idleAssetQueue.js, bound consecutive no-work idle turns so the pump cannot re-arm another idle callback without making progress, and make the capacity limit compare against the queued backlog only (or track queued and running counts separately) so in-flight jobs are not counted against queued slots. Existing scheduling, priority displacement and concurrency behavior otherwise unchanged.
- Verification: Fake-scheduler test with a deadline stub always returning timeRemaining() 0 and didTimeout false: assert the number of scheduled callbacks per simulated frame stays bounded. Unit test: fill the queue to maxQueued with concurrency=1 so one job is running, request one more id and assert it is accepted; also assert the 'capacity exceeded' rejection still fires when the queued backlog alone is full.

#### REF-010 · Sprite sheet metadata: one shared definition of 'has tagged tiles'

**Proposed** · Medium · [RF-044](REFACTORING_EVIDENCE.md#rf-044)

- Scope: In src/utils/spriteSheetMetadata.js, derive hasTaggedSpriteSheetTiles from the same tag and col/row filtering used by expandCompactSpriteSheetMetadata (or from its expanded result) so the predicate and the expansion cannot disagree about whether a sheet has usable tiles. Expanded metadata shape and existing callers unchanged.
- Verification: Unit test with tileEntries whose tag indexes are out of range: assert expandCompactSpriteSheetMetadata yields zero tiles and hasTaggedSpriteSheetTiles returns false. Add cases for unparseable col/row entries and for a sheet with valid tagged entries returning true; confirm existing expansion output snapshots are unchanged.

#### REF-011 · Decorative orientation cache: factory failure-path and angleCount validation coverage

**Proposed** · Medium · [RF-045](REFACTORING_EVIDENCE.md#rf-045), [RF-198](REFACTORING_EVIDENCE.md#rf-198)

- Scope: In tests/unit/decorativeOrientationCache.test.js, parameterize the canvas fixture so the created canvas can yield a null or throwing getContext, and split the bundled index-mapping test into a pure decorativeOrientationIndex test plus a factory angleCount test that includes rejection of an invalid angleCount before any allocation. Production code untouched.
- Verification: Add fixture variants returning getContext: () => null and a throwing getContext; assert the factory raises one documented error type and that the createCanvas call count stays at 1 (no further allocation). Run the two split tests separately and confirm each fails independently when the corresponding source behavior is broken.

#### REF-012 · Decorative orientation cache: derive expected geometry and byte estimates in assertions

**Proposed** · Low · [RF-046](REFACTORING_EVIDENCE.md#rf-046), [RF-197](REFACTORING_EVIDENCE.md#rf-197), [RF-199](REFACTORING_EVIDENCE.md#rf-199)

- Scope: In tests/unit/decorativeOrientationCache.test.js, compute expected estimatedBytes and the fitted diagonal from the options actually passed to the factory and from a named inset/margin constant instead of duplicated literals, and replace the ten-iteration identical draw loop with a single draw assertion (or vary angle/size per iteration if repeated-draw stability is the intent). No production change.
- Verification: Add a pixelSize: 32, angleCount: 32 case and confirm estimatedBytes scales linearly; change the default pixelSize and confirm only option-derived assertions need updating. Adjust the named margin constant and confirm the diagonal assertion tracks it while the fitted width/height still satisfy the 2:1 aspect check. Re-run the suite and confirm cache.draw coverage and the createCanvas call-count assertion are unchanged.

#### REF-013 · Decoded sound cache: encapsulate the in-flight pending map

**Proposed** · Low · [RF-195](REFACTORING_EVIDENCE.md#rf-195)

- Scope: In src/audio/decodedSoundCache.js, keep the pending map private and expose narrow take/settle operations used by shareInflightDecode so all pending-state mutation has a single owner. Decode results, keying and deduplication behavior unchanged.
- Verification: Refactor test asserting cache.pending is no longer writable or clearable from outside, plus a test that two concurrent loads of the same key still resolve through a single loader call and that pending entries are removed on both the success and failure paths.

#### REF-014 · Image preparation: cover loadPreparedImage abort paths

**Proposed** · Low · [RF-196](REFACTORING_EVIDENCE.md#rf-196)

- Scope: In tests/unit/assetLoading.test.js, add coverage for loadPreparedImage driven by an AbortController signal: aborted before the call, aborted while the image is pending, and aborted during decode, asserting AbortError rejection and removal of the load/error listeners. No production change.
- Verification: New vitest cases run against imagePreparation.js; confirm the suite fails if the signal?.addEventListener registration is removed or if an already-aborted signal does not reject, and that the existing timeout, load and error cases still pass.

<a id="batch-b02"></a>

### B02 · Boot & release presentation

#### REF-015 · Loading screen root construction and render write path

**Proposed** · High · [RF-004](REFACTORING_EVIDENCE.md#rf-004), [RF-055](REFACTORING_EVIDENCE.md#rf-055)

- Scope: Make ensureRoot() build or validate the full loading-screen panel structure and return the panel element (or null) so render() never dereferences an unverified querySelector result, and cache element references there so frames with unchanged phase, detail and rounded percentage skip redundant DOM writes. Existing markup, attributes and visible output are unchanged.
- Verification: Unit test injecting a bare <div id="loadingScreen"> then calling showLoadingScreen with a boot digest: assert no exception and expected attributes. Add a write-count test over a simulated boot with repeated identical progress samples asserting writes drop to near zero for unchanged frames, plus a check that a full-structure boot renders the same markup and version text as before.

#### REF-016 · Release version comparison and merge correctness

**Proposed** · High · [RF-005](REFACTORING_EVIDENCE.md#rf-005)

- Scope: Give compareVersions an explicit numeric guard per segment, compare the full segment count, and add a deterministic tiebreak for prerelease suffixes so mergeReleaseEntries stops collapsing distinct builds and getReleaseDigest/getReleaseDelta filter the intended range. Public signatures and ordering direction stay the same.
- Verification: Table-driven tests for compareVersions('1.0.0-beta','1.0.0'), ('1.0.0.1','1.0.0') and equal versions; mergeReleaseEntries test with two entries differing only in a fourth segment asserting they stay separate; digest/delta tests asserting the selected version range is unchanged for well-formed inputs.

#### REF-017 · Persisted release digest shape validation

**Proposed** · High · [RF-006](REFACTORING_EVIDENCE.md#rf-006)

- Scope: Validate or normalize any digest read from storage into the full {features, improvements, bugfixes, todoIds} shape before it reaches the component, and have the component treat missing category arrays as empty. Well-formed digests keep rendering all three categories exactly as today.
- Verification: Seed localStorage['cfb-last-update-digest'] with '{}' and with '3', call getManualReleaseDigest()/createReleaseDigest() and assert no throw plus an empty-category render; add a regression test that a well-formed stored digest still renders all three categories with the same counts.

#### REF-018 · Docs modal keyboard scoping and focus containment

**Proposed** · High · [RF-068](REFACTORING_EVIDENCE.md#rf-068)

- Scope: In src/ui/userDocs.js, stop capturing keydown document-wide while the modal is open: scope the handler to events originating inside the dialog (or check the active element is within it) and add explicit focus containment for the open dialog, leaving unrelated key handling untouched.
- Verification: jsdom test dispatches keydown on an element outside the modal while it is open and asserts other registered keydown listeners still fire, plus a Tab-cycle check confirming focus stays within the dialog while open and normal handling resumes after close.

#### REF-019 · Boot phase model: single duration source and backend parameter

**Proposed** · Medium · [RF-047](REFACTORING_EVIDENCE.md#rf-047), [RF-048](REFACTORING_EVIDENCE.md#rf-048)

- Scope: Derive part expectations from the frozen phase tables (or the phase total from its parts) so weighting and sub-part progress share one source of truth, and let beginBootProgress accept a backend parameter defaulting to the detected renderer so the webgl profile is reachable from the public entry point. Phase order, labels and default webgpu behaviour stay the same.
- Verification: Test asserting each phase's expectedMs equals the max/sum of its parts' expectedMs for both backend profiles; test beginBootProgress('webgl') asserting the model has no 'backend' phase and a non-smooth 'present' phase after applyWebGLProfile(); snapshot test that the default call still yields the current webgpu phase list.

#### REF-020 · Boot progress paint gating for label and ARIA updates

**Proposed** · Medium · [RF-049](REFACTORING_EVIDENCE.md#rf-049)

- Scope: Compare phase id and detail string alongside the integer percent so detail text, root dataset phase and aria-valuenow/aria-valuetext update whenever either changes, independent of the width write. Bar width behaviour and the existing early-return optimisation for fully unchanged frames are preserved.
- Verification: Test sampling at a fixed high progress, calling start('map'), then painting again and asserting the detail element text and aria-valuetext reflect the new phase; add a test that a fully unchanged sample still performs no writes.

#### REF-021 · Boot phase waiter lifecycle and timeout outcome

**Proposed** · Medium · [RF-050](REFACTORING_EVIDENCE.md#rf-050), [RF-051](REFACTORING_EVIDENCE.md#rf-051)

- Scope: Have the timeout callback and rAF tick operate only on the captured boot instance and bail out when the module-level instance differs, and resolve the waiter with an explicit outcome when the timeout path fires so callers can distinguish a completed phase from a stalled one. Normal completion path and default timeout duration are unchanged.
- Verification: Unit test: create progress A, start waitForBootPhase('assets'), call beginBootProgress() to create B, fire the timeout, then assert B.isPhaseDone('assets') is false and A resolves. Second test with a never-finished phase and short timeout asserting the resolved value signals timeout and no success-only side effects occur.

#### REF-022 · Loading screen live-region announcement strategy

**Proposed** · Medium · [RF-052](REFACTORING_EVIDENCE.md#rf-052)

- Scope: Pick one announcement strategy for the loading screen: either keep a single polite live region for the detail text and drop the contradictory role/aria-live pair on the container, or make the container the only live region and remove the nested one, and give the progressbar a valid initial aria-valuenow. Visible text and layout are unchanged.
- Verification: Automated axe scan plus a screen-reader spot check confirming exactly one announcement per phase change and a valid progressbar state in both determinate and indeterminate modes; DOM assertion test that the container and detail no longer declare conflicting live attributes.

#### REF-023 · Loading screen lifecycle state teardown and test reset

**Proposed** · Medium · [RF-053](REFACTORING_EVIDENCE.md#rf-053), [RF-054](REFACTORING_EVIDENCE.md#rf-054)

- Scope: Move digestTimer clearing and digestComponent detachment into a teardown helper invoked unconditionally rather than only after the session guard, and extract the module-scoped boot state (state, activeSession, bootCompleted, digestTimer, stopBootPaint) into a factory or add an internal reset hook so each session or test starts from the initial state. Session-guard behaviour for hide calls is preserved.
- Verification: Test calling showLoadingScreen, then runWithLoadingScreen, then showLoadingScreen again and assert window.setInterval/clearInterval call counts balance after the task settles; two sequential tests asserting a first boot and a second boot render identical version text once state is reset between them.

#### REF-024 · Muted autoplay retry rejection handling

**Proposed** · Medium · [RF-058](REFACTORING_EVIDENCE.md#rf-058)

- Scope: Wrap the fallback muted play() inside the catch block so both outcomes return the same result shape, including a distinct flag for a failed muted retry, and document the element state each branch leaves behind. Successful first-attempt playback and the existing blockedByAutoplay/playingMuted signals are unchanged.
- Verification: Test with a playImpl rejecting with NotAllowedError on the first call and rejecting again on the second: assert a resolved result object is returned (no unhandled rejection), the distinct failed-retry flag is set, and the reported mute state matches the element; add a test that a first-call rejection followed by a successful retry still reports playingMuted.

#### REF-025 · Milestone video presentation safe defaults

**Proposed** · Medium · [RF-059](REFACTORING_EVIDENCE.md#rf-059), [RF-060](REFACTORING_EVIDENCE.md#rf-060)

- Scope: Give --safe-area-bottom and --mobile-action-size explicit fallback lengths in the collapsed portrait constant, matching the pattern already used for the condensed top value and keeping both placement strings in one shared helper, and invert the reduced-motion default so an unavailable or throwing matchMedia yields motion disabled with callers opting back in explicitly. Placement values and animation behaviour are otherwise unchanged.
- Verification: Render the collapsed portrait overlay with --safe-area-bottom and --mobile-action-size removed and assert computed bottom is a resolved pixel value, not auto; unit test with a stub window whose matchMedia throws and with matchMedia undefined, both asserting false, plus a check that a normal matchMedia result still drives the glitch animation.

#### REF-026 · Release digest shape and component contract

**Proposed** · Medium · [RF-061](REFACTORING_EVIDENCE.md#rf-061), [RF-062](REFACTORING_EVIDENCE.md#rf-062)

- Scope: In src/ui/releaseDigest.js, build the flattenNotes accumulator from the exported RELEASE_CATEGORIES list so bucket shape and iteration cannot drift, and make createReleaseDigest return one consistent component shape (root plus a callable update, no-op on static variants) across compact, full and historyUnavailable branches.
- Verification: Unit tests: flattenNotes over a fixture list containing an extra category returns notes for every category; createReleaseDigest returns an object with a callable update for compact, full and historyUnavailable digests, and update(0) is a no-op on the static variants. Existing digest rendering snapshots unchanged.

#### REF-027 · Single-source UI copy and category label constants

**Proposed** · Medium · [RF-063](REFACTORING_EVIDENCE.md#rf-063), [RF-202](REFACTORING_EVIDENCE.md#rf-202)

- Scope: Export one category-label map and shared message constants from the release data module and import them in src/ui/releaseNotes.js and src/ui/releaseDigest.js; define the loading screen kicker/detail defaults once as named constants referenced by the initial state, render fallbacks and showLoadingScreen.
- Verification: Grep confirms one definition each for the category labels, the two duplicated release messages and the loading defaults; tests assert the digest heading and index link label match the shared label map per category, and a render test with empty options shows the shared default loading text.

#### REF-028 · Release notes modal DOM guards and accessible category naming

**Proposed** · Medium · [RF-064](REFACTORING_EVIDENCE.md#rf-064), [RF-065](REFACTORING_EVIDENCE.md#rf-065)

- Scope: In src/ui/releaseNotes.js, resolve all required child elements up front and bail out without setting the bound flag when one is absent, guarding the lazy panel appends; include each index entry's category in the accessible name instead of relying on a styling-only data attribute.
- Verification: DOM test renders the modal with tablist, close control and index panel removed and asserts initReleaseNotes returns without throwing and that a later call after restoring markup still binds; accessibility-tree snapshot or axe check confirms each index link's accessible name contains its category label.

#### REF-029 · Docs iframe load flag and link navigation handling

**Proposed** · Medium · [RF-066](REFACTORING_EVIDENCE.md#rf-066), [RF-067](REFACTORING_EVIDENCE.md#rf-067), [RF-207](REFACTORING_EVIDENCE.md#rf-207)

- Scope: In src/ui/userDocs.js, set the iframe loaded flag only after a successful load (or reset it on error/timeout), extract one shared link-classification helper used by both the iframe and document handlers with the extra target and '/docs/' conditions passed as options, and guard the click handler against non-element targets and unparseable hrefs.
- Verification: jsdom test stubs a failing first iframe load, reopens the modal and asserts the digest injection path is attempted again; unit tests over the shared helper cover same-origin, cross-origin, root, '/docs/' and target='_blank' cases asserted from both call sites; click tests with a non-element target and an unparseable href assert no exception propagates and close-on-root-link behaviour is preserved.

#### REF-030 · Milestone clip identity single source

**Proposed** · Low · [RF-056](REFACTORING_EVIDENCE.md#rf-056)

- Scope: Move the six clip identifiers into one module that exports both the crop table and the per-clip audio-mode flag, and export a single filename-normalization helper replacing the duplicated .mp4 suffix stripping. Clip keys, crop values and resolved audio modes stay identical.
- Verification: Test iterating MILESTONE_VIDEO_CROPS keys asserting each clip's audio mode resolves without falling through to the default branch; equality test that the shared normalization helper returns the same base names as the previous per-module implementations for representative filenames.

#### REF-031 · Boot timing instrumentation purity and error marks

**Proposed** · Low · [RF-200](REFACTORING_EVIDENCE.md#rf-200), [RF-201](REFACTORING_EVIDENCE.md#rf-201)

- Scope: In src/ui/bootProgress.js, read the displayed progress through a pure getter for diagnostics instead of the mutating sample() and cap or reset the sample buffer; in src/ui/bootTiming.js, wrap the synchronous call in bootSpan so a thrown error emits the error mark before rethrowing, mirroring the rejection handler.
- Verification: With recording enabled and disabled, run the same sprite report sequence and assert identical painted percentages and a bounded sample buffer; bootSpan test with a function that throws asserts marks contain both the start and error entries and the error still propagates.

#### REF-032 · Milestone video crop detection cost and revalidation

**Proposed** · Low · [RF-203](REFACTORING_EVIDENCE.md#rf-203), [RF-204](REFACTORING_EVIDENCE.md#rf-204)

- Scope: In src/ui/milestoneVideoCrop.js, avoid the synchronous full-resolution pixel read on the per-frame path (downscaled offscreen read or deferred detection with a full-frame fallback), and record the media time or readyState used for detection so an unrepresentative first sample can be re-detected instead of cached for the session.
- Verification: Measure the first writeMilestoneVideoSourceRect call for an unconfigured clip against steady-state call duration; stub video whose first sampled frame is fully dark and later frame has bars, asserting the rect changes after re-detection rather than staying null, and that a representative first frame is not re-sampled.

#### REF-033 · Boot storage snapshot bounding and write-failure visibility

**Proposed** · Low · [RF-205](REFACTORING_EVIDENCE.md#rf-205)

- Scope: In src/ui/releaseDigest.js, store only the fields the digest comparison needs (version plus category note arrays), cap the number of retained releases, and surface or log a storage-write failure instead of silently swallowing quota errors during completeBoot.
- Verification: Measure completeBoot duration and stored payload size with a synthetic 200-release entry list, assert the snapshot stays bounded across repeated boots, and assert the digest path still resolves after a simulated setItem quota failure with the failure logged.

#### REF-034 · Docs modal close-time state restore and explicit opener API

**Proposed** · Low · [RF-206](REFACTORING_EVIDENCE.md#rf-206), [RF-208](REFACTORING_EVIDENCE.md#rf-208)

- Scope: Make the docs modal pause transition explicit and symmetric (restore pause state and icon on close, or document the owning module that resumes it), and replace the implicit window.openUserDocs assignment with an exported module API or small named registry that is safe to re-initialize.
- Verification: Test opens and closes the docs modal and asserts pause state and icon match pre-open values or the documented owner restores them; grep for window.openUserDocs consumers plus a test calling initUserDocs twice asserting the registered opener still targets the current modal instance.

#### REF-035 · Deferred validation: milestone audio mode result shape

**Deferred investigation** · Deferred · [RF-057](REFACTORING_EVIDENCE.md#rf-057)

- Scope: Hypothesis only, pending confirmation of intent: the mode object carries two fields that never vary and the same two literals are restated in both return paths of playMilestoneVideoWithAudioPolicy. If confirmed as leftovers rather than policy, reduce the result to the value that varies or derive the fields in one place. No behaviour change is asserted until intent is confirmed.
- Verification: Search for useEmbeddedAudio and muteVideo literals and confirm each appears in exactly one module after any change; shape test asserting the resolved mode object matches the agreed contract, plus a playback test asserting both return paths report the same audio policy values as today.

<a id="batch-b03"></a>

### B03 · Diagnostics & forms

#### REF-036 · Graphics tuner report: unknown feature keys and multi-variant cells

**Proposed** · High · [RF-007](REFACTORING_EVIDENCE.md#rf-007), [RF-069](REFACTORING_EVIDENCE.md#rf-069)

- Scope: Harden showGraphicsTunerReport rendering: resolve ranking keys to labels through one shared helper (also used by graphicsTunerSettings.js) that falls back to the raw key or skips the row when GRAPHICS_TUNER_FEATURES has no entry, and render each measured variant as its own element in the cell instead of newline-joined text. Keep table structure and output unchanged for well-formed reports.
- Verification: Unit tests: a report whose ranking includes an unknown key still renders the table with a fallback label and throws nothing; a multi-variant ranking yields one child element per variant with no reliance on literal newlines; snapshot of a well-formed report is unchanged.

#### REF-037 · Notification history list/badge update path: safe attributes, incremental rows, accessible count

**Proposed** · High · [RF-008](REFACTORING_EVIDENCE.md#rf-008), [RF-075](REFACTORING_EVIDENCE.md#rf-075), [RF-076](REFACTORING_EVIDENCE.md#rf-076)

- Scope: Rework the notification row and badge update path: build the color indicator as an element with a validated color instead of interpolating values into a quoted style attribute, prepend one row per notification with delegated activation handlers rather than rebuilding the whole list per push, and keep the unread count in the badge's accessible name alongside the visual text. Preserve MAX_HISTORY trimming and existing row activation behavior.
- Verification: Unit tests: llmColor values containing double quote, single quote, or a CSS payload produce exactly one element with no injected attributes and a rejected or unchanged style; 100 pushes with the panel open show constant per-push node replacement and handler-binding counts; accessibility snapshot of #notificationHistoryBadge after three pushes includes the unread count; history still caps at MAX_HISTORY rows.

#### REF-038 · Swipe form: bounded forced-step traversal and explicit numeric bounds

**Proposed** · High · [RF-009](REFACTORING_EVIDENCE.md#rf-009), [RF-010](REFACTORING_EVIDENCE.md#rf-010)

- Scope: Treat absent or empty min/max as unbounded instead of 0 so only explicitly present and equal bounds mark a numeric step forced, and bound the forced-step skip loop with an iteration cap or visited-stage set plus a guard on the returned stage. Keep existing forced-choice behavior for genuinely bounded, equal-bound fields.
- Verification: Unit tests: a number input with value 7 and no min/max yields no forced choice and unbounded numeric bounds; a min-only field is not forced; a stub advance returning the same stage returns within the cap instead of hanging; an advance returning undefined produces a predictable error or return rather than a TypeError.

#### REF-039 · Swipe picker: complete listener teardown on dispose

**Proposed** · High · [RF-011](REFACTORING_EVIDENCE.md#rf-011)

- Scope: Record every listener registered during setup (element, type, handler) and remove all of them in the returned disposer alongside the existing timer and scroll cleanup, so retained external bank/mini elements stop receiving events after the picker is disposed.
- Verification: Open and dispose the picker, then dispatch pointerdown/pointermove/wheel on the retained bank element and assert no state mutation, no new animation frames and no errors; repeat mount/dispose 20 times and assert listener count via a spy returns to baseline.

#### REF-040 · Swipe summary: guard missing state card and parameter nodes

**Proposed** · High · [RF-012](REFACTORING_EVIDENCE.md#rf-012)

- Scope: Guard the state card lookup and validate that the expected parameter nodes exist before destructuring, falling back to plain text when the DOM shape does not match, so a missing or partial card degrades instead of aborting the whole summary render.
- Verification: Unit tests calling renderSwipeSummary with a form missing the state card and with a buildUnits card containing only one parameter node: no exception thrown and a sentence is still rendered; unchanged output for a well-formed form.

#### REF-041 · Notification history panel CSS: real closed-state hiding and safe-area fallbacks

**Proposed** · High · [RF-013](REFACTORING_EVIDENCE.md#rf-013), [RF-014](REFACTORING_EVIDENCE.md#rf-014)

- Scope: Hide the closed panel with a mechanism that removes it from tab order and the accessibility tree (visibility, hidden attribute, or inert) in addition to the open class, and give every --safe-area-top/--safe-area-left use a consistent fallback or a single :root default so mobile positioning resolves identically when the variables are unset.
- Verification: Keyboard-walk the page with the panel closed and assert focus never enters #notificationHistoryPanel, re-checked after one open/close cycle; assert computed top/left on .notif-badge and .notif-history in portrait and landscape with the safe-area variables unset, then set.

#### REF-042 · swipeForm field enumeration: stable keys and safe DOM lookups

**Proposed** · High · [RF-081](REFACTORING_EVIDENCE.md#rf-081), [RF-082](REFACTORING_EVIDENCE.md#rf-082)

- Scope: In src/ui/policies/swipeForm.js, separate the pure field enumeration from the DOM write that stamps swipeKey, and derive stage/field identity from stable identifiers instead of rendered label text plus document order. Make the ancestor/control lookups in the field-building loop tolerate a missing wrapper or missing negation input (optional chaining with a documented fallback, or one up-front shape validation returning a descriptive typed error) so a single odd control cannot abort the whole call. Preserve existing field ordering and resume-at-field semantics.
- Verification: Unit tests: (a) renaming a control's label or swapping two controls' order leaves the remaining controls' keys unchanged; (b) the enumeration entry point leaves the document unmodified (no dataset attributes written); (c) a fixture with an add-rule control outside [data-swipe-state] and an IF rule lacking .policy-cond__not input returns fields or a typed error rather than throwing; (d) resume-at-field round-trip test still lands on the same field after an unrelated label edit.

#### REF-043 · Scope swipe picker key and context-menu interception to gesture surfaces

**Proposed** · High · [RF-086](REFACTORING_EVIDENCE.md#rf-086), [RF-211](REFACTORING_EVIDENCE.md#rf-211)

- Scope: In src/ui/policies/swipePicker.js, move the panel-containment check above the Arrow-key preventDefault/stopPropagation and only act when the key value is a string, so other focusable descendants of the layer keep default arrow behaviour. Narrow the blanket context-menu suppression to the gesture surfaces that need it (bank/mini rows) instead of the whole layer, leaving status and summary text natively inspectable.
- Verification: Keyboard test: focus a non-panel control inside the layer and press ArrowUp/ArrowDown, asserting the default action occurs and outer handlers receive the event, while in-panel arrow navigation still moves selection; pointer test: right-click inside a row suppresses the menu, right-click on summary/status text opens the native menu.

#### REF-044 · swipeSummary sentence generation: pure builder, model-derived text, null-root guard

**Proposed** · High · [RF-087](REFACTORING_EVIDENCE.md#rf-087), [RF-088](REFACTORING_EVIDENCE.md#rf-088), [RF-212](REFACTORING_EVIDENCE.md#rf-212)

- Scope: In src/ui/policies/swipeSummary.js, extract a pure sentence builder that takes the policy/form data plus an edit-key resolver and returns sentence parts, leaving the exported entry point as a thin DOM adapter that keeps focus/edit lookups and scroll restoration. Remove the label-scraping regex and CSS class-name coupling for wording, and resolve the until-condition root once so a missing .policy-rule__until .policy-cond node yields an empty part list instead of being passed into the traversal helper.
- Verification: Unit tests against the pure builder for representative policies with no DOM fixture; snapshot sentences that stay green after renaming option labels or toggling the lock indicator; a fixture with `until` set but the until-condition node removed renders a sentence without the until clause and does not throw; grep confirms no '— needs' literal remains in UI code.

#### REF-045 · Graphics tuner tip: scoped Escape handling and coalesced reposition

**Proposed** · Medium · [RF-070](REFACTORING_EVIDENCE.md#rf-070), [RF-071](REFACTORING_EVIDENCE.md#rf-071)

- Scope: Scope the document-level capture keydown listener so Escape dismissal applies to the active tip without suppressing other keydown handlers, and coalesce the scroll-driven reposition check into a single requestAnimationFrame per scroll burst while a tip is pinned. Leave global key routing and tip anchoring behavior otherwise intact.
- Verification: Test that with a tip pinned, Escape hides the tip and an unrelated document keydown handler registered afterwards still fires; profile forced-reflow/long-task counts during a scripted scroll with a tip open before and after; confirm the tip remains anchored to its target after scroll and resize.

#### REF-046 · Graphics tuner apply: rollback failures must not mask the original error

**Proposed** · Medium · [RF-072](REFACTORING_EVIDENCE.md#rf-072)

- Scope: Make the recovery steps inside the apply catch path best-effort: record or aggregate their failures and always rethrow the original error, keeping the reverted-settings state observable to the caller.
- Verification: Test applyGraphicsTunerSettings where the initial prepare fails and the recovery prepare also fails; assert the thrown error is the original one and the recovery failure is surfaced; add a case where recovery succeeds and settings are reverted as before.

#### REF-047 · Notification history module init: re-entrant projections and non-secure-context ids

**Proposed** · Medium · [RF-073](REFACTORING_EVIDENCE.md#rf-073), [RF-074](REFACTORING_EVIDENCE.md#rf-074)

- Scope: Make repeated or partial initialization safe: define the window projections so they can be reinstalled (or guard each name individually), add a reset/dispose helper that clears the log, unread count and refs and removes the appended panel and badge, and feature-detect crypto.randomUUID with a monotonic counter fallback that keeps the same id shape.
- Verification: Call initNotificationHistory twice in a fresh jsdom document and assert no throw plus exactly one badge and one panel element; call projectOwnNotifications with crypto.randomUUID stubbed as undefined and assert unique stable refs and no exception; verify the reset helper removes appended nodes and clears state.

#### REF-048 · Performance dialog: in-place table refresh, visibility pause, lazy container init

**Proposed** · Medium · [RF-077](REFACTORING_EVIDENCE.md#rf-077), [RF-078](REFACTORING_EVIDENCE.md#rf-078)

- Scope: Reuse existing profiler rows and cells and update their text in place instead of rebuilding the table each tick, pause the refresh interval while the document or container is hidden, and resolve the container lazily on first toggle (exposing a factory or init function) so importing before the element exists no longer leaves the dialog permanently inert.
- Verification: Measure long-task and animation-frame counts over 10 s with the dialog open before and after; test that the interval is cleared when the document becomes hidden and resumed when visible; test that constructing before the container exists, then inserting it and calling toggle, renders rows and starts the refresh interval.

#### REF-049 · Swipe form: validated route parsing and consistent programmatic events

**Proposed** · Medium · [RF-079](REFACTORING_EVIDENCE.md#rf-079), [RF-080](REFACTORING_EVIDENCE.md#rf-080)

- Scope: Parse and validate route waypoint strings once (dropping non-finite pairs, rejecting empty input, clamping waypoint count to at least 1, guarding the resize branch on an empty source array), and dispatch a consistent event sequence for programmatic value writes across number, select, checkbox and radio controls so typed and swipe-driven edits behave the same for listeners.
- Verification: Unit tests for routeFields with '', 'abc', '1,2;' and an apply with value 0: no NaN bounds, no thrown error; a harness attaching both input and change listeners to a number and a select control asserts both fire once per programmatic write.

#### REF-050 · swipePicker.css scrim dedupe, :has() fallback, mini-scale defaults

**Proposed** · Medium · [RF-083](REFACTORING_EVIDENCE.md#rf-083), [RF-084](REFACTORING_EVIDENCE.md#rf-084), [RF-210](REFACTORING_EVIDENCE.md#rf-210)

- Scope: In src/ui/policies/swipePicker.css, collapse the duplicated scrim declarations shared by the .automation-phone and (pointer: coarse) paths into one authoritative rule, add a class-based scrim state toggled when the picker mounts so opacity/backdrop still apply where :has() is unavailable (keeping :has() as progressive enhancement), and declare a default --swipe-mini-scale on the picker root with fallbacks in its calc()/min()/divisor usages so the mini preview has defined geometry before any script assigns the scale.
- Verification: Visual diff of the scrim before/after at both breakpoints plus a grep confirming the scrim colour literal appears once; with :has() disabled (or a build-time selector check) assert the scrim reaches opacity 1 while open and returns to 0 after close; render the mini picker with --swipe-mini-scale unset and with 0 and assert a non-zero, correctly scaled bounding box.

#### REF-051 · Unify swipe picker panel construction across preview and confirm paths

**Proposed** · Medium · [RF-085](REFACTORING_EVIDENCE.md#rf-085)

- Scope: In src/ui/policies/swipePicker.js, route both the dwell-preview and confirm call sites through a single helper that derives side, history flag and selected row from one source, so a committed panel is built identically to the panel that was previewed. No change to the picker's visible flow.
- Verification: Unit test comparing the panel descriptor produced by the preview path and the confirm path across a matrix of stage/history states (no back choice, single history entry, multiple entries); assert identical selected row and back affordance in every case.

#### REF-052 · swipeSummary live-region announcement

**Proposed** · Medium · [RF-089](REFACTORING_EVIDENCE.md#rf-089)

- Scope: Mark the summary container in src/ui/policies/swipeSummary.js as a polite live region (or status role) with a visible heading/accessible name so rebuilt summaries are announced, while keeping the existing child-replacement and scroll-restoration behaviour unchanged.
- Verification: Automated axe scan of the container reports no naming/role violations; manual screen-reader pass confirms the new summary is announced after editing a condition; regression test that scroll position is still restored after replacement.

#### REF-053 · Long-press tracker: multi-touch press handling and cancel() return shape

**Proposed** · Medium · [RF-090](REFACTORING_EVIDENCE.md#rf-090)

- Scope: In src/ui/radialMenu/longPressTracker.js, stop pointerDown from unconditionally overwriting in-flight press state (reject or explicitly reset the existing press) so a second pointer cannot cause the first pointer's pointerUp to resolve the wrong snapshot, and give cancel() the same {action} return shape as the other methods so callers can branch uniformly.
- Verification: Unit test of a two-pointer sequence (down, down, up) asserting exactly one release/short action is emitted and no action is attributed to the discarded press; assertion that cancel() returns an action object with action 'cancel'; existing single-pointer long-press and short-tap tests still pass.

#### REF-054 · radialMenu.css focus indicator and duplicate rule consolidation

**Proposed** · Medium · [RF-091](REFACTORING_EVIDENCE.md#rf-091), [RF-092](REFACTORING_EVIDENCE.md#rf-092)

- Scope: In src/ui/radialMenu/radialMenu.css, add an explicit :focus-visible treatment for .radial-menu__button alongside the existing highlight style and note that activation is container-driven given the pointer-events: none routing. Fold the later duplicate .radial-menu__button, .has-text and .is-highlighted overrides back into their original blocks so each selector/property has one authoritative declaration.
- Verification: Style test asserting a computed focus ring on a focused button; open the menu and tab through items confirming a visible ring; CSS duplicate-declaration lint over the file reports zero conflicts; visual comparison of highlighted and text-button states before/after.

#### REF-055 · Debug logger flag evaluated lazily

**Proposed** · Medium · [RF-093](REFACTORING_EVIDENCE.md#rf-093)

- Scope: In src/utils/debugLogger.js, stop freezing the debug flag at module evaluation so a later ?debug addition (SPA navigation, query/hash rewrite, or a test that sets the URL after import) is reflected by isEnabled() and by log output; keep any memoisation behind an explicit reset hook.
- Verification: Test imports the module, then changes window.location.search to include debug, and asserts isEnabled() flips to true and logger() emits output; companion test asserts logging stays off when the parameter is absent or removed.

#### REF-056 · notificationHistory.css duplicate portrait blocks and dead landscape query

**Proposed** · Medium · [RF-094](REFACTORING_EVIDENCE.md#rf-094), [RF-095](REFACTORING_EVIDENCE.md#rf-095)

- Scope: In styles/notificationHistory.css, merge the two identical @media (orientation: portrait) and (max-width: 900px) blocks and the duplicated body.mobile-portrait .notification rules into one, replacing the blanket !important usage with a single higher-specificity selector or dedicated modifier class, and delete the @media (orientation: landscape) and (max-width: 900px) block that only restates the unconditional body.mobile-landscape .notif-badge rule, keeping one documented badge-placement rule.
- Verification: Grep confirms one media block and one rule per selector and a single source for .notif-badge placement; snapshot-compare rendered notification geometry in portrait and badge position in landscape above and below 900px before/after; confirm no other stylesheet override is newly blocked or newly winning.

#### REF-057 · Notification owner classification decoupled from message copy

**Proposed** · Low · [RF-209](REFACTORING_EVIDENCE.md#rf-209)

- Scope: In src/ui/notificationHistory.js, stop resolving owner metadata by matching literal message text in NEUTRAL_CODES: have the producer pass a stable event kind/code through pushNotification options with the message kept as display text only. If the lookup table must remain temporarily, make its coupling to emit sites test-enforced.
- Verification: Test pushes each NEUTRAL_CODES message and asserts ownerMetadata returns a non-null event with the mapped kind, so any copy change fails the suite; dedupe, MCP projection and focusLatestOwnNotification regression tests still pass with the code-based path.

#### REF-058 · Deferred validation: headless audio mute configuration surface

**Deferred investigation** · Deferred · [RF-213](REFACTORING_EVIDENCE.md#rf-213)

- Scope: Hypothesis pending a configuration decision: src/utils/headlessAudioMute.js currently decides muting from a build-time env var, a global test hook, navigator.webdriver and gameplay/benchmark query parameters, so the test-only branches are not reachable from configuration and a user URL carrying one of those parameters could silence audio. Proposed direction is to gate test-only branches behind an explicit build flag or single injected configuration object and document the query-parameter rule as non-user-facing; treat as unconfirmed until that contract is chosen.
- Verification: Once the flag surface is agreed: unit tests covering each branch (env var, global boolean, webdriver, query string) and a production build without the flag asserting the mute decision is false for all inputs; manual check that a normal user URL yields audible output.

<a id="batch-b04"></a>

### B04 · Generic networking & storage

#### REF-059 · multiplayerStats: derive Lua presence scripts from exported constants

**Proposed** · High · [RF-015](REFACTORING_EVIDENCE.md#rf-015)

- Scope: Remove the duplicated presence status list and TTL literals embedded in PRESENCE_LUA/CLAIM_LUA so the exported JS constants (PRESENCE_STATUSES, PRESENCE_KEY_TTL_MS, OPEN_HOST_TTL_MS, CLAIMED_TOKEN_TTL_MS) are the single source of truth; emitted script semantics stay the same.
- Verification: Unit test asserting every PRESENCE_STATUSES entry appears in the generated PRESENCE_LUA text and that the returned counts array length equals the status list length; test that changing each TTL constant changes the emitted script; re-run existing presence/claim tests unchanged.

#### REF-060 · multiplayerStats: bounded-concurrency presence and claim reads

**Proposed** · High · [RF-016](REFACTORING_EVIDENCE.md#rf-016)

- Scope: Replace the sequential awaited per-key store.get/delete loops in the presence aggregation and blobsClaim paths with bounded-concurrency (or batch) fetches and a single deletion pass; response shape and expiry semantics unchanged.
- Verification: Fake-store test counting in-flight gets and total awaits for 200 presence keys, asserting fewer serialized round trips with identical results; before/after latency measurement on a seeded store; existing presence and claim tests pass.

#### REF-061 · qrCode: report capacity overflow instead of zero-filling

**Proposed** · High · [RF-017](REFACTORING_EVIDENCE.md#rf-017)

- Scope: Have the encoder report required capacity and make generateQRMatrix signal a typed error (or failure result) when payload plus error correction exceeds module capacity, instead of padding with white modules inside the bit loop.
- Verification: Unit test that an over-capacity string is rejected with the typed error and that a payload exactly at capacity still yields a matrix whose decoded bit count matches the input; regression run over existing version/error-correction fixtures.

#### REF-062 · remoteInviteLanding: kicked modal focus handling and element guards

**Proposed** · High · [RF-018](REFACTORING_EVIDENCE.md#rf-018), [RF-019](REFACTORING_EVIDENCE.md#rf-019)

- Scope: Add focus move, Tab containment and focus restoration around the kicked modal open/hide path, and extend the startRemoteInvite element guard to cover tokenText so a missing DOM node fails soft rather than throwing before the overlay shows.
- Verification: Keyboard/axe pass on the kicked state: focus lands inside #kickedModal on open, Tab cycles within it, and focus returns to the invoking element after either button or dismissal; DOM-stub test without #remoteInviteTokenText asserting startRemoteInvite returns without throwing and leaves the overlay hidden.

#### REF-063 · multiplayerStats HTTP response contract and error boundary

**Proposed** · High · [RF-100](REFACTORING_EVIDENCE.md#rf-100), [RF-102](REFACTORING_EVIDENCE.md#rf-102), [RF-103](REFACTORING_EVIDENCE.md#rf-103)

- Scope: Tighten the multiplayerStats handler's response surface: make diagnostic backend/storage/redis/handler fields opt-in only, normalize the claim interpreter so every path returns the same key set (rateLimited, inviteToken, storage) including malformed pipeline results, and move route/URL resolution inside the existing error handling so bad request URLs produce the standard sanitized error response instead of a rejected promise.
- Verification: Handler-level regression tests: (1) request with no CONTEXT env and no statsDebug flag returns only documented stats keys, while statsDebug=true still includes diagnostics; (2) unit tests for interpretClaimEval with undefined and non-array inputs assert the returned object always contains rateLimited, inviteToken and storage; (3) invoke the request handler with empty and relative url values and assert it resolves to a 4xx/5xx JSON response rather than rejecting; (4) snapshot the documented success response body to confirm no field drift.

#### REF-064 · resumableVault connection lifecycle and retryable key establishment

**Proposed** · High · [RF-106](REFACTORING_EVIDENCE.md#rf-106), [RF-107](REFACTORING_EVIDENCE.md#rf-107)

- Scope: Make vault resource and promise lifecycles recoverable: track the opened IndexedDB handle and expose a close operation, treat a blocked upgrade as a retryable condition rather than a terminal cached failure, and clear the memoized key promise when key generation or ensureKey rejects so later seal/read calls can retry.
- Verification: Instrumented tests with a fake indexedDB and fake store: (1) fire onblocked then onsuccess and assert a subsequent operation either retries or reports a distinct retryable error instead of the same permanent rejection; (2) ensureKey rejects on first call and succeeds afterwards, then assert the second putCredential succeeds; (3) assert close() releases the handle and that a later operation reopens or reports a clear closed-state error; (4) confirm normal seal/read round-trip behavior is unchanged.

#### REF-065 · Presence UI setup/teardown lifecycle hardening

**Proposed** · High · [RF-114](REFACTORING_EVIDENCE.md#rf-114), [RF-115](REFACTORING_EVIDENCE.md#rf-115)

- Scope: Make presence setup fail-safe and teardown idempotent: resolve the scheduler once, guard the start call like the other optional uses (or fail before registering anything), return the teardown only after all setup steps succeed, and make cleanup run at most once without mutating the captured scheduler binding.
- Verification: Unit tests with a null/absent scheduler asserting no addEventListener/setInterval/subscription side effects remain after the failed setup; and a test invoking the returned cleanup twice asserting each unsubscribe spy fires exactly once with no exception. Spy-based counts on addEventListener, removeEventListener, setInterval and clearInterval.

#### REF-066 · QR matrix correctness: alignment patterns, format bits, version validation

**Proposed** · High · [RF-116](REFACTORING_EVIDENCE.md#rf-116), [RF-117](REFACTORING_EVIDENCE.md#rf-117), [RF-118](REFACTORING_EVIDENCE.md#rf-118)

- Scope: Derive alignment-pattern coordinates per version instead of one hard-coded corner, compute the 15 format bits from the error-correction level and mask index in a pure helper with the mask passed explicitly through generation, and validate the resolved version and input length up front with a descriptive error instead of a deep TypeError.
- Verification: Golden-matrix comparison for several versions against a reference encoder; assertion that every alignment-pattern module is unchanged after masking; table-driven check of computed format bits per EC level/mask pair against published values plus a test that changing the mask changes both matrix and format region; tests with empty string and over-length input asserting the specific error type.

#### REF-067 · Remote invite landing: bind form and modal handlers once

**Proposed** · High · [RF-121](REFACTORING_EVIDENCE.md#rf-121), [RF-122](REFACTORING_EVIDENCE.md#rf-122)

- Scope: Ensure the kicked-modal and invite-form listeners are attached once (or previous handlers removed before re-adding) with an initialisation guard or returned dispose, and align listener lifetime with modal visibility so repeated init or repeated kicked messages do not stack handlers.
- Verification: jsdom tests dispatching two kicked messages then clicking the continue button once, asserting the standalone-host conversion runs exactly once; and calling the landing init twice then submitting the form once, asserting one submit handler and one connection attempt.

#### REF-068 · resumableSqliteStore: injectable database handle for tests

**Proposed** · Medium · [RF-096](REFACTORING_EVIDENCE.md#rf-096)

- Scope: Accept an optional pre-opened database (or factory) in the store options while keeping the current mkdir/permission/open defaults, so quota and fencing logic can be exercised without filesystem side effects.
- Verification: Test constructing the store with an injected in-memory database and asserting quota reset after WINDOW and onlyIfMatch fencing with no filesystem access; existing filesystem-path tests unchanged and still assert private-mode behavior.

#### REF-069 · iceSummary: distinguish malformed ICE config from empty config

**Proposed** · Medium · [RF-097](REFACTORING_EVIDENCE.md#rf-097)

- Scope: Return a structured result carrying a parse-error flag (or emit through an injected logger) when the configured ICE value cannot be parsed, so callers can surface a configuration problem instead of silently proceeding with an empty server list.
- Verification: Unit test passing a truncated JSON string and asserting the returned diagnostics report a parse failure; test that a valid config still yields the normalized server list; caller test showing the warning path is reachable.

#### REF-070 · inviteCodes: default short codes to platform CSPRNG

**Proposed** · Medium · [RF-098](REFACTORING_EVIDENCE.md#rf-098)

- Scope: Default the random source used by allocateShortCode and issueStoredInviteCode to the platform CSPRNG, keeping Math.random only as an explicit fallback and preserving the injectable parameter for tests.
- Verification: Unit test stubbing globalThis.crypto and asserting the default generator consumes it; uniformity/chi-square check over generated codes and assertion that every character is within SHORT_CODE_ALPHABET; existing code-format tests pass.

#### REF-071 · Blob-backed store error semantics and rate-limit key lifecycle

**Proposed** · Medium · [RF-101](REFACTORING_EVIDENCE.md#rf-101), [RF-104](REFACTORING_EVIDENCE.md#rf-104)

- Scope: Align the blob storage adapter with the in-memory path: distinguish read failures from genuine misses so callers can surface an unavailable state instead of treating errors as empty data, and bound blob rate-limit key growth by attaching expiry to counters and reusing the existing purge behavior so both backends expire keys the same way.
- Verification: Fake-store tests: (1) a store whose get always throws makes the handler return the unavailable response rather than a 200 with zeroed counts, and stale-presence lookups are not reported as absent; (2) a store that returns null still yields normal miss handling; (3) drive many distinct sessionIds under simulated time and assert the fake store's key set stays bounded and expired rate-limit keys are removed, with equivalent behavior asserted for the in-memory backend.

#### REF-072 · networkStats accumulator input sanitization and reset

**Proposed** · Medium · [RF-105](REFACTORING_EVIDENCE.md#rf-105)

- Scope: Harden the module-level network stat accumulator so non-finite, non-numeric or negative inputs cannot poison totals and derived send/receive rates, and add a reset entry point so the singleton can be cleared between sessions or tests.
- Verification: Unit tests: update with NaN, undefined, Infinity and negative values then assert getNetworkStats reports finite, non-negative bytesSent/bytesReceived and finite derived rates; add a reset test asserting totals and rates return to zero; confirm existing valid-input accumulation and rate derivation are unchanged via a golden-value test.

#### REF-073 · resumableVault read error classification

**Proposed** · Medium · [RF-108](REFACTORING_EVIDENCE.md#rf-108)

- Scope: Separate 'record absent' from 'record unreadable' in the vault read path: return null only for genuinely missing or version-mismatched envelopes, and surface corrupt-envelope, decryption and transaction failures as a distinct error type so callers such as getCredential, readSaveBinding and bindSave can log or report the real cause.
- Verification: Fake-store tests: (1) tampered ciphertext yields a decryption-specific error rather than a null credential; (2) a throwing transaction yields a storage-error result rather than 'no record'; (3) a truly absent key and a version-mismatched envelope still return null; (4) assert bindSave's message differs for absent binding versus unreadable storage, and add a regression test that a valid stored credential still reads back unchanged.

#### REF-074 · Resumable vault methods independent of receiver

**Proposed** · Medium · [RF-109](REFACTORING_EVIDENCE.md#rf-109)

- Scope: Remove this-based sibling calls inside the vault factory so all returned methods behave identically when destructured or passed as callbacks, keeping existing domain error semantics unchanged.
- Verification: Unit test destructuring bindSave and readSaveBinding from the factory and invoking both, asserting they resolve/reject with the expected domain errors rather than throwing TypeError; repeat for the credential and clearSaveBinding methods.

#### REF-075 · Storage key prefix module: shared env reader and symmetric list un-prefixing

**Proposed** · Medium · [RF-110](REFACTORING_EVIDENCE.md#rf-110), [RF-111](REFACTORING_EVIDENCE.md#rf-111)

- Scope: Extract one ordered runtime env lookup helper used by both storageKeyPrefix.js and multiplayerStats.js so runtime support fixes apply once, and normalize prefixBlobStore.list so array-shaped and page-shaped results both have the key prefix stripped identically.
- Verification: Shared-helper tests with stubbed globalThis.Netlify, globalThis.Deno and process objects asserting identical resolution order and empty-string fallback for both consumers; prefixBlobStore tests against two fake stores (array list and { blobs: [...] }) asserting every returned key equals the unprefixed key originally written.

#### REF-076 · Presence session id generation fallback

**Proposed** · Medium · [RF-112](REFACTORING_EVIDENCE.md#rf-112)

- Scope: Replace the silent catch around crypto.randomUUID with a deterministic fallback id generator and surface a status/diagnostic when session id creation fails, so presence and quick match do not silently disappear in non-secure or older contexts.
- Verification: Tests with a generator that throws and with crypto removed from globalThis, asserting a valid non-empty id is produced, or that a visible status message is set; assert dispose remains a callable no-op.

#### REF-077 · Presence change detection: replace hidden-tab polling

**Proposed** · Medium · [RF-113](REFACTORING_EVIDENCE.md#rf-113)

- Scope: Prefer an event-driven snapshot change notification over the 1s signature-comparison timer; if polling must remain, pause it while the document is hidden and extract the period into a named constant.
- Verification: Fake-clock measurement of timer callbacks per minute with document.visibilityState hidden (expect zero while hidden), plus a test that a snapshot change triggers notifyPresenceChange without waiting for a tick.

#### REF-078 · QR canvas accessible name and text alternative

**Proposed** · Medium · [RF-119](REFACTORING_EVIDENCE.md#rf-119)

- Scope: Give the generated QR canvas an optional label, an accessible role/name, and fallback text content (or expose the encoded URL alongside) so the invite link is obtainable non-visually, without altering the drawn matrix.
- Verification: Accessibility-tree or DOM snapshot assertion that the canvas exposes an accessible name and that its text content contains the encoded URL; regression check that the rendered matrix is unchanged.

#### REF-079 · Consistent guarded logging in remote invite landing

**Proposed** · Medium · [RF-120](REFACTORING_EVIDENCE.md#rf-120)

- Scope: Route all module logging through one guarded helper that checks for the logger and the specific method before calling, replacing the mixed plain-call and .warn usage so a logging failure cannot mask the original parse error.
- Verification: Test getInviteTokenFromUrl with a stubbed window whose logger lacks warn, and with no logger at all, asserting it returns null and does not throw; assert the original failure path still completes.

#### REF-080 · Single offline-state application path in presence UI

**Proposed** · Medium · [RF-217](REFACTORING_EVIDENCE.md#rf-217), [RF-218](REFACTORING_EVIDENCE.md#rf-218)

- Scope: Route both the initial offline evaluation and the offline subscription callback through one shared helper that sets quick-match enabled and the host button hidden state from the current offline value in both directions, so initial and updated states cannot diverge and the hidden state is restored when connectivity returns.
- Verification: Unit tests asserting quick-match flag and becomeHost.hidden after setup and after offline->online snapshot events, comparing both paths produce identical state; DOM assertion that hidden is false again after the second snapshot.

#### REF-081 · Resumable SQLite store: expiry maintenance and corrupt payload handling

**Proposed** · Low · [RF-214](REFACTORING_EVIDENCE.md#rf-214), [RF-215](REFACTORING_EVIDENCE.md#rf-215)

- Scope: Decouple expired-session deletion from the quota-window reset by running it as a bounded periodic maintenance step, and treat an unparseable stored payload as a missing/expired session (optionally removing the row) instead of rejecting with a parse error.
- Verification: Insert rows with past expires_at and call allowCreate repeatedly with an injected clock, measuring that the sessions row count stays bounded; seed a row with invalid JSON via SQL and assert getWithMetadata resolves to null rather than rejecting.

#### REF-082 · ICE candidate private-address classification split by IP family

**Proposed** · Low · [RF-216](REFACTORING_EVIDENCE.md#rf-216)

- Scope: Separate IPv4 and IPv6 private/loopback/link-local detection and return an unknown classification for inputs neither parser recognises, rather than defaulting everything non-dotted-quad to public in the candidate summary.
- Verification: Table-driven unit test over IPv4 and IPv6 literals (private, loopback, link-local, documentation such as 2001:db8::/32, public) plus a non-IP hostname, asserting the expected classification and that summarizeIceCandidate reports the unknown case distinctly.

#### REF-083 · Deferred validation: invite code allocation race under concurrent issuance

**Deferred investigation** · Deferred · [RF-099](REFACTORING_EVIDENCE.md#rf-099)

- Scope: Treat the reported check-then-set window between storage.getCode and storage.setCode as an unconfirmed hypothesis; first build a reproduction harness, then, if confirmed, scope an atomic/conditional write with retry or a post-write re-read in the storage layer.
- Verification: Concurrency test with a storage double whose getCode is delayed, issuing two codes in parallel and asserting distinct shortCode values with each getCode resolving to its own partyId; record whether the race reproduces before committing to any allocation change.

<a id="batch-b05"></a>

### B05 · Input, layout & accessibility

#### REF-084 · Mobile control group: keyboard activation and rebindable initialization

**Proposed** · High · [RF-020](REFACTORING_EVIDENCE.md#rf-020), [RF-123](REFACTORING_EVIDENCE.md#rf-123), [RF-124](REFACTORING_EVIDENCE.md#rf-124)

- Scope: In the mobile control-group module, make the group select/assign action reachable through the native click/keyboard activation path in addition to the existing long-press pointer path, and replace the single module-wide initialization latch with per-element attachment tracking plus an explicit bootstrap/reset seam so replaced nodes can be rebound. Behavior of the existing pointer interaction is unchanged.
- Verification: Automated tests that dispatch keyboard activation and click on a group button and assert the selection/assignment handlers fire exactly once (no duplicate from the pointer path); a test that replaces the panel and buttons in the DOM, re-runs the initializer, and asserts a pointerdown on a new button triggers the group action; two unit tests in one process that each build fresh DOM and pass independently; manual keyboard-only tab-through of the panel.

#### REF-085 · Sidebar toggle exposure, modal focus containment, and ARIA sync

**Proposed** · High · [RF-021](REFACTORING_EVIDENCE.md#rf-021), [RF-022](REFACTORING_EVIDENCE.md#rf-022), [RF-126](REFACTORING_EVIDENCE.md#rf-126)

- Scope: In the mobile layout module, keep the sidebar toggle present in the accessibility tree and tab order in the landscape/collapsed state, add focus containment and focus restore for the sidebar modal (record invoking element on open, return focus on close, confine Tab/Shift+Tab while visible), and route toggle aria-expanded/aria-label updates through one shared helper called from both the collapsed and condensed state setters.
- Verification: Landscape mobile viewport with sidebar collapsed: tab walk plus accessibility-tree snapshot showing a named, reachable control that opens the sidebar; test that after open then close document.activeElement is the sidebar menu button and repeated Tab presses never leave the modal while visible; test that setSidebarCondensed(true) in portrait yields toggle aria-expanded/aria-label matching the condensed state.

#### REF-086 · Viewport lock: restore user zoom and add teardown

**Proposed** · High · [RF-023](REFACTORING_EVIDENCE.md#rf-023), [RF-131](REFACTORING_EVIDENCE.md#rf-131)

- Scope: In the mobile viewport lock module, remove the zoom-blocking directives from the locked meta content while keeping width/initial-scale/viewport-fit, and return a teardown closure that removes every registered listener, cancels any pending frame/timeout reset, and clears the module-level initialized flag so a re-mounted view can re-initialize cleanly.
- Verification: Unit test asserting the locked viewport content string contains no zoom-disabling directives; manual pinch-zoom check on a touch device after initialization; test that calling the returned teardown twice removes all registered listeners (spy on removeEventListener) and leaves no pending frame callback, and that re-initialization after teardown re-registers exactly once.

#### REF-087 · Sidebar accordion: authoritative hidden state, icon semantics, reduced motion

**Proposed** · High · [RF-024](REFACTORING_EVIDENCE.md#rf-024), [RF-134](REFACTORING_EVIDENCE.md#rf-134), [RF-135](REFACTORING_EVIDENCE.md#rf-135)

- Scope: In the sidebar accordion module, drive a single authoritative hidden/inert state from the open setter with the CSS class kept only for animation, mark the decorative arrow indicator as hidden from assistive tech (or render it as a styled shape) so open/closed semantics live solely in aria-expanded, and honor prefers-reduced-motion for the scroll while tracking and cancelling the pending scroll timeout on rebind or teardown.
- Verification: Accessibility-tree snapshot after closing an accordion asserting the panel is absent and its focusable descendants are skipped in a tab-order walk; DOM test asserting the toggle's accessible name equals its label text only and the icon element carries aria-hidden; stubbed matchMedia test asserting instant scroll behavior under reduced motion, plus a test that unmounting before the delay fires does not invoke the scroll callback.

#### REF-088 · Status arc canvas context state restoration

**Proposed** · High · [RF-025](REFACTORING_EVIDENCE.md#rf-025)

- Scope: In the status bar gradient utility, capture and restore the canvas stroke style alongside the already-saved line cap and line width in the arc painter, matching the save/restore pattern used by the rail-arc painter, so the shared overlay context is not left with a stale color for subsequent drawing.
- Verification: Unit tests with a stub 2D context: set a sentinel stroke style, call each arc painter, assert the stroke style equals the sentinel afterwards and that line width/line cap are also unchanged; a rendering snapshot of a HUD frame with a label or ring drawn after an arc to confirm the color is not inherited.

#### REF-089 · Status bar gradient: deterministic color parsing and paint fallback

**Proposed** · High · [RF-140](REFACTORING_EVIDENCE.md#rf-140), [RF-142](REFACTORING_EVIDENCE.md#rf-142)

- Scope: Unify the CSS color parse path so malformed numeric tokens are rejected instead of silently clamping (non-finite channels to black, non-finite alpha to opaque), and make the no-sprite fallback paint an explicit exported default color rather than assigning the raw string to fillStyle, which canvas ignores when unparseable.
- Verification: Table-driven unit tests over 'rgba(0,0,0,.)', 'rgba(..,0,0)', '#ggg', 'rgb(1.2.3,0,0)' asserting the parser returns null; a stub-context test that presets fillStyle, calls the fill path with 'rebeccapurple' and 'rgb(10 20 30)', and asserts the recorded fillStyle equals the documented default rather than the preset value.

#### REF-090 · Status bar energy updater as an explicit dependency

**Proposed** · Medium · [RF-125](REFACTORING_EVIDENCE.md#rf-125)

- Scope: In the mobile layout module, accept the energy updater as an explicit parameter or import it as a module dependency instead of resolving an ambient global, and surface a warning when it is unavailable so a missing updater is not silently masked by the initial placeholder text.
- Verification: Unit test with a stubbed updater asserting the energy readout text updates; a case with no updater asserting a warning is emitted and the readout is left in a known state; existing status-bar rendering tests continue to pass unchanged.

#### REF-091 · Touch handling: scoped listeners and opt-in interactive allowlist

**Proposed** · Medium · [RF-127](REFACTORING_EVIDENCE.md#rf-127), [RF-130](REFACTORING_EVIDENCE.md#rf-130)

- Scope: Reduce document-wide touch work by scoping the move/end listeners to the sidebar or edge zone (or using pointer events there) and locating the tracked touch without rebuilding an array per event, and replace the hardcoded interactive-element selector in the viewport module with a generic form-control check plus a markup opt-in attribute so feature modules own their own double-tap behavior.
- Verification: Profile touchmove handling cost and scroll frame timing over the game area with handlers enabled, confirming no scroll jank and unchanged vertical scrolling; grep to confirm no module depends on the removed enumerated class/ID names; test that a newly added button without the opt-in attribute is treated as non-interactive by the double-tap path.

#### REF-092 · Sidebar condensed reparent/restore dedup and aria-hidden correctness

**Proposed** · Medium · [RF-128](REFACTORING_EVIDENCE.md#rf-128), [RF-129](REFACTORING_EVIDENCE.md#rf-129)

- Scope: In the mobile layout module, replace the five near-identical reparent-or-append restore helpers with one shared helper taking the node plus its stored original parent and next sibling, and only apply the container aria-hidden attribute once all reparented children have actually been restored, so visible content is never excluded from the accessibility tree.
- Verification: DOM tests that move each of the five elements into the mobile container and back, asserting original parent and sibling position are restored for all; unit test that clears the stored original parent, runs the condensed-layout clear routine, and asserts the container carries no aria-hidden while the production area is still its child.

#### REF-093 · Input guards for pointer scroll rate and portrait metrics

**Proposed** · Medium · [RF-132](REFACTORING_EVIDENCE.md#rf-132), [RF-133](REFACTORING_EVIDENCE.md#rf-133)

- Scope: Clamp the dead-zone parameter into a documented safe range at the top of the pointer scroll rate calculation so degenerate values cannot yield NaN or a sign-flipped rate, and guard the body and default-view lookups in the portrait joystick metrics reader so it returns a neutral, well-shaped metrics object instead of throwing when they are unavailable, matching the defensive style of the shared layout utilities.
- Verification: Table-driven unit test over dead-zone values 0, 0.5, 1 and 1.5 asserting a finite result with the expected sign; unit tests calling the metrics reader with stub documents where body is null and defaultView is undefined, asserting no exception and a well-shaped result; existing layout metric tests unchanged.

#### REF-094 · Offline accordion toggle reflects availability on the control

**Proposed** · Medium · [RF-136](REFACTORING_EVIDENCE.md#rf-136)

- Scope: Move the offline availability decision out of the click handler to bind time and express it on the control itself (disabled or aria-disabled with a stated reason), so a focusable, keyboard-operable toggle no longer exists that silently does nothing and never updates aria-expanded.
- Verification: Unit test binding a toggle inside the offline settings container asserting the disabled/aria-disabled state and reason are present and that activation produces no state change; keyboard and screen-reader spot check that the control is announced as unavailable.

#### REF-095 · Shared safe-area inset reader across layout modules

**Proposed** · Medium · [RF-138](REFACTORING_EVIDENCE.md#rf-138)

- Scope: Collapse the duplicated --safe-area-* parsing (layoutMetrics reader, portrait remote-control reader, and the extra parseFloat wrapper) into one px parser plus one function that reads the four insets from body computed style, with a single documented fallback, and have both modules import it.
- Verification: Shared unit test with a stubbed computed style containing empty, non-numeric and valid px values asserting both former call sites return identical inset values and identical fallbacks; manual check that canvas sizing and portrait remote layout are visually unchanged on a notched viewport profile.

#### REF-096 · Status bar gradient: single source for ramp endpoints

**Proposed** · Medium · [RF-141](REFACTORING_EVIDENCE.md#rf-141)

- Scope: Remove the inline darkened-start/lightened-end computation in the rectangular fill sprite path so both stops come from the existing ramp sampler at t=0 and t=1, leaving one function as the only definition of the ramp shape shared by fill, gloss and arc paths.
- Verification: Unit test asserting the start and end stops recorded by the ramp painter equal the sampler output at t=0 and t=1 for several palette colors, plus a pixel-comparison snapshot of the fill sprite before and after the change to confirm rendering is unchanged.

#### REF-097 · Mobile status bar e2e: real safe-area mapping and accessible names

**Proposed** · Medium · [RF-143](REFACTORING_EVIDENCE.md#rf-143), [RF-146](REFACTORING_EVIDENCE.md#rf-146)

- Scope: Stop injecting the final --safe-area-bottom value with !important: split into a test that the app maps the platform safe-area variable onto the custom property (including the touch-class gate) and a geometry-only test given a known inset; add accessible name and role assertions for the money and energy readouts and their tracks alongside the existing centering check.
- Verification: Temporarily break the app's safe-area mapping and confirm the mapping test fails while the geometry test still passes; remove a label/aria attribute from one readout in a scratch branch and confirm the new assertion fails; run both on the portrait device profile in CI.

#### REF-098 · Layout expectations from shared constants and rendered layout

**Proposed** · Medium · [RF-145](REFACTORING_EVIDENCE.md#rf-145), [RF-147](REFACTORING_EVIDENCE.md#rf-147)

- Scope: Replace duplicated pixel literals and exact CSS-text comparisons with named constants (or reads of the CSS custom properties) and browser-rendered computed-style assertions; resolve the stylesheet path relative to the test file instead of the working directory so the suite describes rendered layout rather than source formatting.
- Verification: Reformat the stylesheet (reorder declarations, join lines, split a shorthand) and confirm the suite still passes; change one spacing token and confirm a single named-constant update restores green; confirm computed-style assertions fail only when the rendered height actually changes.

#### REF-099 · Mobile layout: consistent element re-caching, focus-safe perk reparent, shared music ordering

**Proposed** · Medium · [RF-220](REFACTORING_EVIDENCE.md#rf-220), [RF-221](REFACTORING_EVIDENCE.md#rf-221), [RF-222](REFACTORING_EVIDENCE.md#rf-222)

- Scope: Align the save/load menu and stats section blocks with the isConnected re-query condition used by the surrounding blocks, route the perk flyout force-close through its existing close routine (or move focus to the perk chip) before reparenting between status row and portrait HUD, and extract one helper for positioning the music button's next sibling used by both landscape and portrait branches.
- Verification: Unit tests: replacing the save/load and stats nodes in the DOM causes re-caching of the connected elements; opening the perk menu, focusing an inner item, switching to condensed layout leaves document.activeElement on the perk chip with aria-expanded false; musicButton.nextSibling is the music-next button after layout application in both orientations.

#### REF-100 · Voice badge stacking uses the z-index token registry

**Proposed** · Low · [RF-137](REFACTORING_EVIDENCE.md#rf-137)

- Scope: Replace the raw z-index literal on the voice badge with the existing --z-* token (or a dedicated badge token added to the registry) so its relation to the modal/popover and loading layers is declared in one place instead of an untracked magic number.
- Verification: Stylesheet scan for numeric z-index literals outside the token definitions returning only the registry entries, plus a computed-style test asserting the badge stacks below the loading overlay and below open modals.

#### REF-101 · Mobile status bar e2e: diagnostics, boot timing, landscape coverage

**Proposed** · Low · [RF-144](REFACTORING_EVIDENCE.md#rf-144), [RF-224](REFACTORING_EVIDENCE.md#rf-224), [RF-225](REFACTORING_EVIDENCE.md#rf-225)

- Scope: Make the in-page measurement helper return null for a missing node and assert presence of each required id before measuring; reduce the boot wait to the smallest reliable value and split the boot precondition into a reusable setup step so geometry assertions can run in the fast lane; add a landscape counterpart that rotates the viewport and asserts the landscape class and orientation attribute, sharing the geometry helper.
- Verification: Rename one id in a scratch branch and confirm the run names the missing element instead of a raw evaluate error; record median duration over ten CI runs before and after the timeout change; run the new landscape case and confirm it fails when the landscape orientation branch is altered.

#### REF-102 · Mobile control group selection reports unavailable state

**Proposed** · Low · [RF-219](REFACTORING_EVIDENCE.md#rf-219)

- Scope: Give the group-select path a returned status and surface the same notification (or a consistent warning) already used by the assign path when the keyboard handler or map grid is unavailable, so a tap that cannot take effect is observable and symmetric with the assign path.
- Verification: Test with an empty map grid asserting that tapping a group button produces the expected notification or logged reason instead of a silent return, and that the normal selection path emits no notification.

#### REF-103 · Portrait actions e2e: settle-based wait and visible action count

**Proposed** · Low · [RF-223](REFACTORING_EVIDENCE.md#rf-223)

- Scope: Replace the fixed 350 ms pause-toggle round-trip wait with an expectation on the settled icon state/attribute, and assert the expected visible action-button count (including the pause button) in the existing object match so a hidden control fails the check instead of being computed and discarded.
- Verification: Run the test ten times under CPU throttling and confirm deterministic passes; hide one action button and confirm the count assertion fails.

#### REF-104 · Deferred validation: status bar sprite and color cache growth

**Deferred investigation** · Deferred · [RF-139](REFACTORING_EVIDENCE.md#rf-139)

- Scope: Hypothesis only, not a confirmed defect: the module-level sprite and arc-color maps are unbounded and retain canvas elements. Measure whether real callers actually pass varying color strings before choosing between a bounded cache, a normalized key with an explicit teardown clear hook, or documented fixed-palette usage.
- Verification: Instrument cache size across a normal session and a stress loop of 5000 distinct color strings; record peak entries and retained canvas count, then decide the mitigation from the measurements rather than assuming unbounded growth occurs.

<a id="batch-b06"></a>

### B06 · Release & build tooling

#### REF-105 · Lazy, root-relative native font CSS load

**Proposed** · High · [RF-026](REFACTORING_EVIDENCE.md#rf-026)

- Scope: In scripts/native-assets.mjs, stop reading the Rajdhani font CSS at module evaluation from a process.cwd()-relative path; expose it through a lazy accessor/factory that reuses the existing root parameter of nativeFontAssetsPlugin so importing the module never depends on the working directory or on font assets being needed.
- Verification: Import the module from a temporary working directory and assert it resolves without throwing; then call the accessor with the repo root and assert the CSS text is returned; confirm the Vite plugin still injects the same font CSS in a normal build.

#### REF-106 · Single shared commit-identifier validator for release scripts

**Proposed** · Medium · [RF-148](REFACTORING_EVIDENCE.md#rf-148)

- Scope: Replace the duplicated 7-40 hex commit pattern in scripts/dev-release-scope.mjs and the strict 40-character variant in scripts/dev-release-history.mjs with one exported validator (plus an explicit full-length variant) imported by both scripts, so the accepted commit format is defined once.
- Verification: Unit-test the shared validator against the short and long SHA samples currently used by both scripts, asserting identical accept/reject results; grep the scripts directory to confirm no inline commit regex remains.

#### REF-107 · Dev release history: bounded git reads and defined empty state

**Proposed** · Medium · [RF-149](REFACTORING_EVIDENCE.md#rf-149), [RF-226](REFACTORING_EVIDENCE.md#rf-226)

- Scope: In scripts/dev-release-history.mjs, give the bootstrap git invocations explicit maxBuffer/stdio options matching the scope module, parse each release file independently so one malformed JSON does not discard the whole bootstrap, log the caught failure reason before returning null, and make the virtual module's default history a defined empty shape (or a clear build error) so the emitted source is never the literal string null.
- Verification: Unit-test readVerifiedBootstrap against a fixture repository containing one malformed release JSON and assert the remaining releases are returned with a warning emitted; build with devReleaseHistoryPlugin() instantiated without prepareDevReleaseHistory and assert the emitted module source parses to an array rather than null.

#### REF-108 · Changed-file lint: cover tooling paths and add check-only mode

**Proposed** · Medium · [RF-150](REFACTORING_EVIDENCE.md#rf-150), [RF-151](REFACTORING_EVIDENCE.md#rf-151)

- Scope: In scripts/lint-changed.js, widen the lintable set so tooling directories such as scripts/ are covered (derived from the ESLint config's covered globs or an extended allowlist) with skipped paths logged, and split auto-fix from checking so CI runs a non-mutating check while auto-fix stays an explicit opt-in; invoke the locally installed ESLint entry point directly instead of a bare npx executable.
- Verification: Stage a deliberate lint error in a scripts/*.mjs file and assert a non-zero exit with an ESLint diagnostic instead of the 'no changed lintable files' message; run check-only mode on a branch with one auto-fixable violation and assert git diff --exit-code reports an unchanged tree; confirm the opt-in fix mode still repairs it.

#### REF-109 · Release-history fetch tests: failure paths and environment-independent URL

**Proposed** · Medium · [RF-152](REFACTORING_EVIDENCE.md#rf-152), [RF-153](REFACTORING_EVIDENCE.md#rf-153)

- Scope: In tests/unit/devReleaseHistory.test.js, add coverage for the build-time history fetch failure paths (non-ok response, rejecting fetch, malformed JSON) with the expected outcome defined in one place, and remove the hardcoded production deploy host from the expected snapshot URL by asserting against a shared/exported URL builder or matching on path and query only.
- Verification: Extend the suite with the three failure cases and assert the returned value plus that no partial history is emitted; change the base URL constant in one place and confirm both the build script and the test follow without further edits.

#### REF-110 · Release-scope tests: isolated git fixture and data-shape assertions

**Proposed** · Medium · [RF-154](REFACTORING_EVIDENCE.md#rf-154), [RF-229](REFACTORING_EVIDENCE.md#rf-229)

- Scope: In tests/unit/devReleaseScope.test.js, move the dense inline git fixture setup into a shared, formatted test utility that passes explicit per-invocation config overrides and skips with a clear message when git is unavailable, and replace the exact record-count assertion on dev-release-exclusions.json with shape validation (commit-like keys, unique values) plus the specific pair under test.
- Verification: Run the suite with commit.gpgsign=true and a non-default init.defaultBranch in global config, and once without git installed, expecting stable results or a clear skip; add one temporary entry to the exclusions JSON and confirm the suite still passes while malformed keys are still rejected.

#### REF-111 · Cwd-independent test fixtures for build-info and native assets

**Proposed** · Medium · [RF-155](REFACTORING_EVIDENCE.md#rf-155), [RF-230](REFACTORING_EVIDENCE.md#rf-230)

- Scope: Remove working-directory dependence from tests/unit/liveUpdateBuildInfo.test.js by injecting a deterministic fixture root (temp directory with fixed unreleased release-note files) instead of process.cwd(), and in tests/unit/nativeAssets.test.js resolve the favicon fixture from the test module location and assert existence before dereferencing assets.find(...) results.
- Verification: Run both suites from a different working directory and, for build-info, from a clean checkout with no unreleased notes, expecting identical passes; rename the favicon temporarily and assert the failure names the missing asset rather than surfacing ENOENT or a TypeError.

#### REF-112 · Native template restore: path filtering and target directory checks

**Proposed** · Low · [RF-227](REFACTORING_EVIDENCE.md#rf-227)

- Scope: In scripts/native-sync.mjs, filter tar-listed members to normalized relative paths inside the target directory before extraction, rejecting '..' segments and absolute paths, and verify the platform target directory exists before extraction so sync fails with an explicit message instead of an opaque tar error.
- Verification: Run the sync step in a checkout with the ios/ directory removed and against a fixture archive containing a '../' entry, asserting a clear error message and that no file is written outside the platform directory.

#### REF-113 · Release-notes rendering: accessible structure assertions

**Proposed** · Low · [RF-228](REFACTORING_EVIDENCE.md#rf-228)

- Scope: Extend the release-notes index and archive rendering coverage in tests/unit/devReleaseHistory.test.js beyond textContent and hash equality to assert accessible names on links, heading hierarchy, and list/section semantics produced by the same helpers.
- Verification: Add accessible-name and heading-level assertions for the index and archive nodes (or an automated axe check over the rendered host element) and confirm the suite fails when a link's accessible name or heading level is deliberately regressed.

<a id="batch-b07"></a>

### B07 · Sprite editor UI

#### REF-114 · Guard sprite detection and tile coordinate inputs

**Proposed** · High · [RF-027](REFACTORING_EVIDENCE.md#rf-027), [RF-028](REFACTORING_EVIDENCE.md#rf-028)

- Scope: Add one shared input guard for detectSprites (positive-integer width/height and data length matching width*height*4) alongside the existing options validation, and validate active sheet data plus non-zero tile metrics before tileAt computes coordinates, routing pointer-handler failures through the existing guard/status reporting path instead of silent empty results or uncaught exceptions.
- Verification: Unit tests calling detectSprites with undefined, zero, negative and non-integer dimensions and with a truncated data array, asserting a thrown Error rather than an empty component list, plus a happy-path test returning the expected components; a test dispatching pointerdown on canvasWrap in clear mode with state.image set and state.activeData null, asserting no exception escapes and the status element receives a message.

#### REF-115 · Move sheet occupancy scan off the interaction path

**Proposed** · High · [RF-029](REFACTORING_EVIDENCE.md#rf-029)

- Scope: Refactor the full-image getImageData and per-pixel occupancy scan used to build the target so it no longer runs synchronously inside the pointer interaction: process in row chunks with yields or in a worker, and cache results per sheet plus dimensions, preserving the current occupancy output.
- Verification: Measure currentTarget duration for a 4096x4096 sheet before and after and record the longest main-thread task via PerformanceObserver; compare occupancy results against the pre-refactor baseline for a set of sample sheets to confirm identical output.

#### REF-116 · Commit sprite edit and isolation mutations atomically

**Proposed** · High · [RF-030](REFACTORING_EVIDENCE.md#rf-030), [RF-031](REFACTORING_EVIDENCE.md#rf-031)

- Scope: Reorder editSprite so the update is validated and the new state computed before tile entries, occupied keys and canvas pixels are changed, with a snapshot/restore path on failure; and in the isolation flow push the import and run sync before emitting 'isolated', 'sheet-grown' and 'packed' so listeners observe one consistent post-mutation state.
- Verification: Test editSprite with an update that fails downstream validation and assert target.data.tiles, target.occupied and the canvas pixels are unchanged afterwards; test the isolation flow with a stubbed emit that records target.imports.length at emit time and assert the new sprite id is already present when 'isolated' fires.

#### REF-117 · Unify sprite image cache invalidation on placement changes

**Proposed** · High · [RF-032](REFACTORING_EVIDENCE.md#rf-032)

- Scope: Route compact() and clearTiles() through a single helper that rebuilds or clears the spriteImages entries keyed by sheet path and sprite id for the affected target, so placement rewrites and tile clearing share one invalidation path.
- Verification: Unit test: import two sprites, capture their cached images, run api.compact(), then assert the cache entries for those ids are absent or reflect the new placedAt values; re-run the existing clearTiles cache test to confirm unchanged behaviour.

#### REF-118 · Selection status layer: marker diffing and live-region announcement

**Proposed** · High · [RF-161](REFACTORING_EVIDENCE.md#rf-161), [RF-162](REFACTORING_EVIDENCE.md#rf-162)

- Scope: Rework the selection status rendering path in src/ui/sseExtend.js so the marker set is reconciled against existing children and coalesced to at most one update per animation frame, and so the status text is exposed with polite live-region semantics. Resolve the panel status element once with a null check instead of re-querying and assuming presence on every update. Keep the existing selection-changed event and visible count text unchanged.
- Verification: DOM test that drag-selects a 50x50 tile range and counts mutations on the status container with a MutationObserver, plus frame-time profile before/after; accessibility tree snapshot asserting the status element carries aria-live/role and that its text content updates when the selection changes; test that renders the panel without the status element and asserts no exception is thrown.

#### REF-119 · Keyboard and touch parity for tile selection and sprite activation

**Proposed** · High · [RF-163](REFACTORING_EVIDENCE.md#rf-163), [RF-170](REFACTORING_EVIDENCE.md#rf-170)

- Scope: Add non-pointer paths that reuse the existing selection and sprite-isolation logic: keyboard range selection on the tile grid plus a touch-compatible or explicit select control for multi-tile selection, and a focusable, key-activatable alternative (with a text/list control) for isolating or toggling a source sprite. Pointer handlers remain as convenience paths; no change to the underlying selection or isolation semantics.
- Verification: Automated tests dispatching keyboard events and touch pointer events that assert the selection-changed event fires with the expected tile set; keyboard-only walkthrough of the extend panel confirming a sprite can be isolated without a pointer device and that the alternative control appears in tab order.

#### REF-120 · Single sheet-growth path with target-consistent budget accounting

**Proposed** · High · [RF-165](REFACTORING_EVIDENCE.md#rf-165), [RF-166](REFACTORING_EVIDENCE.md#rf-166)

- Scope: Extract one growSheet(target, rows) helper in src/ui/sseExtend.js used by both the placeComponent and resizeSprite growth sequences, including the budget check, so background fill, drawImage of the old sheet, and target.image/target.rows bookkeeping live in one place. Within that helper and placeComponent, resolve the sheet path from the passed target consistently rather than mixing in state.activeData, or drop the parameter and resolve the target once at the top.
- Verification: Existing pack/resize tests pass unchanged; new cases grow the sheet from both call sites and assert identical canvas dimensions, background fill, and target.rows; a case calling placeComponent with a non-active target asserts the budget callback receives that target's sheetPath.

#### REF-121 · Guard source pane caption measurement in addSourceImage

**Proposed** · High · [RF-171](REFACTORING_EVIDENCE.md#rf-171)

- Scope: In src/ui/sseExtend.js, stop dereferencing the result of sourcePane.querySelector('p') during the fit-to-pane calculation: cache the caption element when the pane is built and fall back to a finite offset when it is absent, so the scale computation cannot throw after the canvas is appended.
- Verification: Harness/jsdom test renders the source pane without the caption element, calls api.addSourceImage with a small data URL, and asserts the call resolves and the applied scale is a finite number; also re-run the existing load path with the caption present to confirm unchanged scaling.

#### REF-122 · Viewport transform hardening and shared pinch geometry

**Proposed** · High · [RF-177](REFACTORING_EVIDENCE.md#rf-177), [RF-178](REFACTORING_EVIDENCE.md#rf-178)

- Scope: In src/ui/sseViewport.js, validate and clamp the incoming view scale and resulting x/y in zoomSseView so non-finite input returns the unchanged view, and consolidate the duplicated two-point midpoint/distance math and the parallel touch/pointer gesture state into one shared geometry helper and gesture-state module, keeping only per-input event translation.
- Verification: Table-driven unit tests calling zoomSseView with view.scale of 0, NaN and undefined asserting all returned numbers are finite; refactor test driving synthetic pointer and touch pinch sequences through the shared helper and asserting identical resulting view transforms and click-suppression behaviour.

#### REF-123 · clearTargetTiles key round-trip and background validation

**Proposed** · High · [RF-232](REFACTORING_EVIDENCE.md#rf-232), [RF-233](REFACTORING_EVIDENCE.md#rf-233)

- Scope: Keep validated {col,row} values alongside the key set (or shared encode/parse helpers) so the tile key format is built and parsed in one place, and validate the background argument before touching the canvas context so an invalid colour fails loudly instead of silently repainting tiles while entries are deleted.
- Verification: Unit test that clearTargetTiles returns the same cell list it was given for valid input; round-trip test on the shared key helpers; test with background 'not-a-color' expecting a descriptive thrown error and no tile deletion, and with null and '#000' expecting cleared and filled pixels respectively; confirm export metadata and painted pixels agree.

#### REF-124 · Controller lifecycle teardown and API surface ownership

**Proposed** · High · [RF-237](REFACTORING_EVIDENCE.md#rf-237), [RF-238](REFACTORING_EVIDENCE.md#rf-238)

- Scope: Clear the long-press origin and pending timer on gesture cancel, expose a teardown that releases listeners and timers with the panel, stop publishing the live controller on a global by default, and have the controller receive menu callbacks through an injected handler instead of the view writing onto it; user-visible gesture behaviour unchanged.
- Verification: Simulate pointerdown/pointerup then pointermove and assert no timer is scheduled and no stale origin comparison occurs; call the teardown and assert the sprite menu is not invoked afterwards; assert the global controller handle is absent after init when the debug flag is off; construct the controller in a unit test without importing the UI module and run view/controller tests in both orders.

#### REF-125 · Add teardown for viewport binding

**Proposed** · Medium · [RF-033](REFACTORING_EVIDENCE.md#rf-033)

- Scope: Have bindSseViewport record the wheel, pointer, touch and gesture listeners it adds and the inline style it mutates, and return a dispose function that removes them and restores the original style, with callers invoking it on teardown so re-mounts do not stack handlers.
- Verification: Unit test with a stub element: bind twice, dispatch one wheel event and assert the transform is applied once; after dispose, dispatch again and assert no transform change and that no listeners remain registered.

#### REF-126 · Centralize sheet dimension and pixel limits

**Proposed** · Medium · [RF-157](REFACTORING_EVIDENCE.md#rf-157)

- Scope: Export the maximum dimension and maximum pixel budget from one constants module and import them in both sseExport.js and sseExtend.js, removing the duplicated literals so the export path and the canvas guard share a single source of truth.
- Verification: Search the source for the literals 16383 and 16777216 and confirm only the single definition remains; add a test asserting encodeLosslessWebP and the sseExtend canvas guard reject the same oversized inputs and accept the same in-budget inputs.

#### REF-127 · Fail fast on missing panel mount points

**Proposed** · Medium · [RF-158](REFACTORING_EVIDENCE.md#rf-158)

- Scope: Resolve the required mount points once at the start of initSseExtend and raise a single descriptive Error naming the missing element (or skip mounting with a logged warning) before any DOM mutation, replacing the mixed direct dereference and optional-chaining style at the panel and workspace lookups.
- Verification: Call initSseExtend against fixture roots lacking the aside and lacking the workspace element, asserting a named error is thrown in each case and that no partial nodes remain in the document.

#### REF-128 · spriteImages cache lifecycle on target change and sprite replacement

**Proposed** · Medium · [RF-164](REFACTORING_EVIDENCE.md#rf-164)

- Scope: Give the spriteImages canvas cache a bounded lifecycle in src/ui/sseExtend.js: scope or clear entries belonging to a previous sheetPath when the target changes, and drop entries when a sprite is replaced or removed. Cache keys and lookup behavior for the current sheet stay the same.
- Verification: Instrument spriteImages.size across repeated sprite edits, sprite replacements, and target switches; assert the size stays bounded by the current sheet's import count and that previously cached sheets no longer contribute entries. Confirm rendering of the active sheet is unchanged after eviction.

#### REF-129 · Programmatic control updates notify bound listeners

**Proposed** · Medium · [RF-167](REFACTORING_EVIDENCE.md#rf-167)

- Scope: Route the programmatic writes in setAnchor, setSpriteAnchor, and setSizeRatio through a small shared helper that sets the input value and dispatches the corresponding input/change event, or bind those controls to the model through a single render function, so listeners and validation bound to those events run when the API is driven programmatically.
- Verification: DOM test attaching change/input listeners to the anchor and size-ratio inputs, calling each API method, and asserting the listener fires and the input value matches the state returned by the method; regression check that user typing still produces one model update per interaction.

#### REF-130 · newSheet shares the guard wrapper and error contract

**Proposed** · Medium · [RF-169](REFACTORING_EVIDENCE.md#rf-169)

- Scope: Wrap newSheet in the same guard helper used by the other mutating API methods in src/ui/sseExtend.js and normalize its option mapping (cols/rows/tileSize) in one place so validation failures reach the shared error reporting/emit path instead of escaping as raw rejections.
- Verification: Call api.newSheet with invalid dimensions and assert the error is surfaced through the status/emit path identically to api.createBlankSheet; assert callers that attach a no-op catch still observe the reported error; verify valid newSheet calls produce the same sheet as before.

#### REF-131 · Assistive-tech focus and value semantics for editor chrome

**Proposed** · Medium · [RF-172](REFACTORING_EVIDENCE.md#rf-172), [RF-174](REFACTORING_EVIDENCE.md#rf-174), [RF-179](REFACTORING_EVIDENCE.md#rf-179)

- Scope: Make collapsed/hidden interactive chrome consistently leave the focus and accessibility tree and expose correct semantics: pair the inert assignment on the collapsed extend panel with a supported fallback, add keyboard-openable entry plus focus containment and focus return for the resize dialog, and give the split divider a role supporting value semantics with explicit min/max (or an equivalent accessible description).
- Verification: Keyboard-only walkthrough tests: tab through the document with the panel closed and assert focus never enters sseExtendContent (repeat in a build without inert support); open the resize menu by keyboard, Tab within it, press Escape and assert focus lands on a visible element outside any hidden subtree; accessibility-tree snapshot asserting the divider exposes a value-supporting role with min/max and an updated value after an ArrowDown keypress.

#### REF-132 · Report mutating UI action failures instead of empty catches

**Proposed** · Medium · [RF-173](REFACTORING_EVIDENCE.md#rf-173)

- Scope: In src/ui/sseExtend.js, route rejections from setSizeRatio, selectSprite, removeSprite, resizeSprite and openSpriteMenu through the existing handleUiError/status reporter used by the file-loading paths, leaving empty catches only where the controller already reports.
- Verification: Stub each of the five controller calls to reject and assert exactly one error message appears in the UI status region per failed action; confirm successful calls still produce no message and that file-loading error handling is unchanged.

#### REF-133 · Single shared sprite hit-test helper

**Proposed** · Medium · [RF-175](REFACTORING_EVIDENCE.md#rf-175)

- Scope: Extract the duplicated bounding-box containment test into one exported helper (e.g. spriteAtCell(imports, col, row)) in a shared module and call it from the click handler and spriteAt in src/ui/sseExtend.js and from toggleSpriteTag in src/ui/sseTags.js, preserving current placement semantics.
- Verification: Unit tests for the helper against a fixture with adjacent and overlapping spans asserting the same cell resolves identically for click selection and tag toggling; repository search confirming no remaining inline placedAt.column containment expressions.

#### REF-134 · Single-pass interior flood fill for copyComponentOnly

**Proposed** · Medium · [RF-176](REFACTORING_EVIDENCE.md#rf-176)

- Scope: In src/ui/sseIsolate.js, have the interior flood-fill routine return both the outside mask and the hole count so copyComponentOnly reuses one traversal instead of invoking copyComponentWithInterior and re-running the edge-seeded fill over a second pair of bbox-sized buffers.
- Verification: Golden-output comparison of isolateComponent on a fixed fixture asserting identical {bbox, pixels, area, holes} before and after; timing/allocation measurement on a 2048x2048 fixture showing reduced buffer allocations and traversal count.

#### REF-135 · Editor CSS: dynamic viewport units and visible focus ring

**Proposed** · Medium · [RF-180](REFACTORING_EVIDENCE.md#rf-180), [RF-181](REFACTORING_EVIDENCE.md#rf-181)

- Scope: In styles/spriteSheetEditor.css, standardise the editor dialog and popover on dynamic viewport units with a vh fallback so they match styles/sseStandalone.css, and keep a visible :focus-visible ring on the 16x16 sheet-info button instead of suppressing the outline.
- Verification: Mobile-emulated viewport test with browser chrome measuring document scrollHeight against the visible viewport height and confirming no clipped sidebar controls; screenshot check that tabbing to the info button shows a visible focus ring and that the popover still opens on keyboard focus.

#### REF-136 · Selection and active-state cues independent of colour and :has()

**Proposed** · Medium · [RF-182](REFACTORING_EVIDENCE.md#rf-182), [RF-239](REFACTORING_EVIDENCE.md#rf-239)

- Scope: Add a non-colour indicator for the active mode tab and mirror the selected tag-row highlight with a class-based (or sibling) fallback so both states stay perceivable without colour discrimination or :has() support; existing colour treatment and selection behaviour unchanged.
- Verification: Greyscale render of the tab bar and tag list confirming the active tab and selected row remain identifiable; automated check that the tab exposes an accessible selected state and the selected row carries the fallback class; re-run existing selection tests to confirm the same row/tab is selected as before.

#### REF-137 · Single token declaration for popover stacking

**Proposed** · Medium · [RF-183](REFACTORING_EVIDENCE.md#rf-183)

- Scope: Remove the literal z-index override so the popover resolves to the shared stacking token from one declaration; intended layering is otherwise unchanged.
- Verification: Stylesheet scan for z-index literals on the popover rule; computed-style check that the popover's z-index equals the token value; open the popover over another modal layer and record stacking order before and after the change.

#### REF-138 · sse:* event dispatch through one helper with mutation-ordered emission

**Proposed** · Medium · [RF-234](REFACTORING_EVIDENCE.md#rf-234), [RF-235](REFACTORING_EVIDENCE.md#rf-235)

- Scope: Route the setClearMode, setSelectedCells and setExportOptions dispatches through the existing emit helper with a single event-name/detail contract, and emit 'sheet-grown' immediately after the row count changes so event order matches the order of state mutations.
- Verification: Module scan for inline CustomEvent construction; integration test asserting existing listeners still receive each sse:* event with unchanged detail shape; recorded event-sequence test asserting 'sheet-grown' is delivered before any event produced by the awaited selection step and that listeners observe the updated row count.

#### REF-139 · Declarative superseded-layout version table

**Proposed** · Low · [RF-156](REFACTORING_EVIDENCE.md#rf-156)

- Scope: Replace the chained conditional that embeds each sheet family and its required layoutVersion with a declarative map from sheet path to required layoutVersion plus a single lookup, keeping the existing function as a thin wrapper over that table.
- Verification: Data-driven test iterating the table asserting each listed path returns true for a mismatched layoutVersion and false for the required one; snapshot the function's outputs for the current sheet list before and after the refactor and assert equality.

#### REF-140 · Single-source-of-truth cleanups: shadowed drawSource bindings and duplicated cell traversal

**Proposed** · Low · [RF-160](REFACTORING_EVIDENCE.md#rf-160), [RF-168](REFACTORING_EVIDENCE.md#rf-168)

- Scope: No-behavior-change hygiene in src/ui/sseExtend.js. Rename the loop-local source/sourceCanvas bindings inside drawSource so they no longer shadow the module-scope declarations that drive pane visibility, and remove the unused outer declaration if nothing assigns it. Extract a spriteCells(sprite) helper (plus an offset variant for compact) and have selectSprite, removeSprite, and the compact traversals consume it, so tileSpan/placedAt to grid-coordinate mapping exists in one place.
- Verification: Lint with no-shadow enabled passes; existing selection/removal/compact tests pass unchanged; new test asserting selectSprite and removeSprite derive the same cell list for a multi-tile sprite; manual check that toggling the accordion still hides and shows the source pane after a source is added.

#### REF-141 · Replace duplicated constant literals with exported sources

**Proposed** · Low · [RF-231](REFACTORING_EVIDENCE.md#rf-231), [RF-236](REFACTORING_EVIDENCE.md#rf-236)

- Scope: Reference the exported legacy storage key constant in the purge routine and derive the pixel-budget error text from MAX_SSE_PIXELS with the doubled allowance named, so each limit lives in exactly one place; purge behaviour and message wording otherwise unchanged.
- Verification: Grep for the inline storage-key literal and the hardcoded megapixel string; unit test stubbing storage under the constant's value asserting the legacy selection entry is rewritten; test build with a changed MAX_SSE_PIXELS asserting the thrown message reports the updated limit.

#### REF-142 · Scope canvas viewport compositing hint to active pan/zoom

**Proposed** · Low · [RF-240](REFACTORING_EVIDENCE.md#rf-240)

- Scope: Apply the transform compositing hint only while a pan/zoom interaction is active rather than for the whole editor session; pan/zoom behaviour and tile rendering unchanged.
- Verification: Devtools layer count and GPU memory measurement with the editor idle versus mid-pan, before and after; confirm pan and zoom remain smooth and no visual regression in tile rendering.

#### REF-143 · Confirm accordion open-state contract for extend panel

**Deferred investigation** · Deferred · [RF-159](REFACTORING_EVIDENCE.md#rf-159)

- Scope: Hypothesis to verify, not a confirmed defect: whether the external accordion module sets an open property or dispatches toggle on the panel element created as a div, and whether more than one toggle listener is registered. If confirmed, consolidate to a single open-state source consumed here that updates the source pane hidden state and the workspace class together.
- Verification: Instrumented UI test clicking #sseExtendToggle that records toggle events received by the panel element and the number of registered listeners, then asserts the source pane hidden state and the workspace 'sse-has-source' class change together in both directions; retain findings as a follow-up ticket only if the external contract is confirmed.

<a id="batch-b08"></a>

### B08 · Storage & lifecycle

#### REF-144 · Checkpoint encoding worker: explicit replies for unmatched messages and id-less failures

**Proposed** · High · [RF-034](REFACTORING_EVIDENCE.md#rf-034), [RF-186](REFACTORING_EVIDENCE.md#rf-186)

- Scope: Make the encoding worker's message contract total: every inbound message either produces a correlated reply or an explicit typed failure, including unknown message types, generation mismatches, and failures raised while handling messages that carry no request id. Have the encoder treat those replies as ordinary failures so queued jobs fail or fall back immediately instead of waiting for the timeout, and so stale rows/configuration state is not silently retained.
- Verification: Unit tests with a fake worker: (1) dispatch an encode with no matching 'reset' and assert the promise rejects or falls back well before timeoutMs and that a second queued job is not left pending; (2) send a 'reset' with an invalid height and assert the encoder surfaces an error or disposes rather than leaving pending jobs unresolved; (3) send an unknown message type and assert a reply is received. Measure that no job settles only via the timeout path.

#### REF-145 · Save overview popover listener lifecycle and reposition cost

**Proposed** · High · [RF-191](REFACTORING_EVIDENCE.md#rf-191), [RF-193](REFACTORING_EVIDENCE.md#rf-193)

- Scope: In src/ui/saveOverviewPopover.js, make the global document/window listeners and the per-row pointer/focus/click handlers explicitly detachable (dispose returned from attach, module-level teardown when the last row detaches, current/panel state cleared), and coalesce panel repositioning into a single animation frame with an early return when the popover is hidden. Behavior of show/hide and positioning stays the same; only listener lifetime and event cost change.
- Verification: Unit test that attaches, detaches, then dispatches pointerenter/pointerleave/focus/blur/click/pointerdown/keydown/scroll/resize and asserts each show/hide side effect fires at most once, using spies on addEventListener/removeEventListener to confirm counts return to baseline after teardown. Performance check: record long-task/forced-reflow counts (Performance API or browser tracing) while scrolling with the popover open, before and after, and confirm a reduction with unchanged final panel position.

#### REF-146 · Native shell lifecycle listener teardown and idempotent start

**Proposed** · Medium · [RF-184](REFACTORING_EVIDENCE.md#rf-184)

- Scope: Give the native shell startup a defined lifecycle: return a teardown that removes the visibilitychange and pagehide handlers, or make startup idempotent with a module-level initialized guard consistent with the existing device lifecycle pattern, so repeated calls cannot register duplicate pause handlers.
- Verification: jsdom test that calls startup twice, fires visibilitychange with document.hidden true, and asserts the pause handler runs exactly once; then invokes the returned teardown and asserts no further invocations on subsequent visibility/pagehide events.

#### REF-147 · Encoder worker lifecycle: separate job cancellation from permanent destruction

**Proposed** · Medium · [RF-185](REFACTORING_EVIDENCE.md#rf-185)

- Scope: Clarify and separate 'cancel in-flight jobs' from 'destroy the encoder' so a transient worker error, postMessage throw, or timeout does not permanently pin the instance to the synchronous main-thread fallback. Either allow lazy re-creation of the worker on the next encode or expose an explicit reset that re-invokes the worker factory; if permanent fallback is the intended contract, document and assert it.
- Verification: Test that injects a failing workerFactory result, triggers dispose, then asserts a subsequent encode either recreates a worker via the factory or deterministically uses the documented fallback; instrument factory invocation counts and measure that the fallback path is not used after a successful recovery.

#### REF-148 · Coalesce safe-area inset syncing on resize and reuse a single probe element

**Proposed** · Medium · [RF-187](REFACTORING_EVIDENCE.md#rf-187)

- Scope: Bound the work performed per resize burst: coalesce safe-area inset syncing behind a single pending flag or animation-frame/throttle window and reuse one persistent probe element instead of inserting and removing a node with a synchronous computed-style read on every resize, pageshow, and visualViewport event.
- Verification: Instrument sync call counts and probe insertions while dispatching 60 synthetic resize events; assert the count is bounded (for example at most one per animation frame), that the four CSS custom properties still end at the correct values, and that no timers or animation frames remain pending afterwards.

#### REF-149 · Scope multi-touch gesture suppression away from the whole document

**Proposed** · Medium · [RF-189](REFACTORING_EVIDENCE.md#rf-189)

- Scope: Narrow the non-passive touchstart suppression so it applies only to the intended interactive surface (for example the game canvas or a specific container) or rely on touch-action alone, restoring pinch-zoom and other multi-touch input on the rest of the page while preserving the existing in-canvas behavior.
- Verification: Dispatch a synthetic two-finger touchstart on a non-canvas element and assert defaultPrevented is false, and on the canvas element and assert it is true; add a manual check that pinch-zoom works on a scrollable content area and that in-canvas gestures remain suppressed.

#### REF-150 · Shared own-property check for save editor modules

**Proposed** · Medium · [RF-190](REFACTORING_EVIDENCE.md#rf-190)

- Scope: Route own-property checks in src/ui/saveEditorFormat.js through one shared helper (Object.prototype.hasOwnProperty.call) consistent with the module's existing older-browser fallbacks, so the compatibility surface is defined in a single place. Detection semantics are unchanged.
- Verification: Unit test that temporarily removes Object.hasOwn and runs parseSaveEditorSource/buildEditedSave, asserting wrapper detection and protected-key rejection behave identically to the baseline; add a lint rule or grep check preventing direct Object.hasOwn usage in the save modules.

#### REF-151 · Keyed row addressing for save overview popover cells

**Proposed** · Medium · [RF-192](REFACTORING_EVIDENCE.md#rf-192)

- Scope: Replace positional indexing of the row array in src/ui/saveOverviewPopover.js (stored-size cell at index 0, download-size cell at last index) with lookup by a stable key/handle supplied by saveOverviewRows, so the popover no longer depends on producer ordering. Rendered output and labels are unchanged.
- Verification: Unit test that reorders and inserts rows in the producer output, then asserts each placeholder and result value still lands on its own labelled row; add a case where the stored-size row is not first and the download-size row is not last.

#### REF-152 · Tutorial storage write failure reporting

**Proposed** · Medium · [RF-194](REFACTORING_EVIDENCE.md#rf-194)

- Scope: In src/ui/tutorialSystem/storage.js, give writeToStorage an explicit success/failure signal (boolean or typed error) instead of returning undefined after logging, and log unconditionally rather than through an optional logger, so the tutorial UI can surface a visible status when a step is not persisted. Read paths and stored key format are unchanged.
- Verification: Unit test with setStoredItem stubbed to throw, asserting writeToStorage reports failure and the tutorial UI renders a visible warning; a second test with a working stub asserting the success path shows no warning and that progress survives a simulated reload.

#### REF-153 · Single source of truth for standalone display detection

**Proposed** · Low · [RF-188](REFACTORING_EVIDENCE.md#rf-188)

- Scope: Remove the duplicated standalone detection by reusing the existing guarded helper from the PWA persistent storage module in the device lifecycle path, deleting the local matchMedia/navigator.standalone duplication so both paths cannot disagree and the unguarded calls degrade instead of throwing in locked-down webviews.
- Verification: Unit test both modules against a window whose matchMedia throws and against a window reporting navigator.standalone true, asserting identical results from both paths and no exception escaping the lifecycle path; confirm the standalone class is applied/omitted consistently.

#### REF-154 · Payload-derived corruption in save editor e2e test

**Proposed** · Low · [RF-241](REFACTORING_EVIDENCE.md#rf-241)

- Scope: In tests/e2e/saveEditorFormats.test.js, derive the corrupted byte from decoded save payload content (for example after unpackBytes, or the final payload byte) instead of a hard-coded offset into the exported CFBZ buffer, so the 'Could not import save' assertion always targets save content rather than a fixed envelope position.
- Verification: Run the test against a deliberately re-framed envelope with a different header length and confirm it still fails on payload corruption and still passes on valid files; confirm the assertion message identifies the import failure path.

#### REF-155 · deviceLifecycle test isolation and viewport helper

**Proposed** · Low · [RF-242](REFACTORING_EVIDENCE.md#rf-242)

- Scope: In tests/unit/deviceLifecycle.test.js, extract a setViewport(width, height) helper to replace the duplicated innerWidth/innerHeight defineProperty blocks and add an afterEach that restores the original window.matchMedia and viewport descriptors, plus a case where visualViewport is a non-null object. Production code is untouched.
- Verification: Run the unit suite with a follow-up test asserting window.matchMedia and the viewport descriptors are the original implementations after the suite; confirm the visualViewport branch is exercised and coverage for that file increases.


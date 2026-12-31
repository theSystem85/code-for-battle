# Engineering Refactoring Evidence

**Detailed evidence for [the engineering backlog](REFACTORING_BACKLOG.md).** This is not a game To-do source. No source or asset changes are implied.

## Audit baseline

- Dev commit: `b60d6f126457` (reviewed tree `8b4c1c47e6b8`).
- Local model: `unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M` via read-only direct Splash requests, 2026-12-31.
- 103 of 103 candidate files received a successful review; 103 fully covered; 14,921 of 14,921 candidate lines.
- 16 files conservatively screened out; scope limited to ordinary UI, persistence, release/build tooling, editor and media presentation. No combat-specific/runtime decisions audited.
- 242 distinct candidate improvements (34 high, 160 medium, 48 low); 13 unsupported or invalid candidate claims rejected before publication.
- 38 actual model-request attempts; successful-response usage: 265,183 prompt, 107,896 thinking, 63,215 final output tokens (partial if failed requests have no usage receipt).

All items are screening-derived proposals. Each accepted evidence quote is checked against the exact cited source; a proposal is not an independently proven bug, design change, or passing regression test. Review each before implementation, keep behavior compatible, and add focused checks. Avoid broad refactors without measured benefit.

## Candidate work, prioritized

| Priority | Open candidates |
|---|---:|
| High | 34 |
| Medium | 160 |
| Low | 48 |

<a id="rf-001"></a>

### RF-001: Cancelled generation keys are never released, permanently blocking re-requests

**Status:** Proposed · **Priority:** High · **Domain:** asset-loading-caches · **Type:** reliability

- Evidence: [src/utils/idleAssetQueue.js:163–165](../../src/utils/idleAssetQueue.js#L163) — `cancelledGenerations.add(key)`.
- Risk: Keys added by cancelGeneration are never removed, so any later request carrying the same generations object is selected in pump and immediately rejected at lines 106-109; the Set also grows without bound across a long session.
- Refactor: Track cancelled generations with a bounded structure (e.g. keep only the latest cancelled generation per asset/map/density triple, or prune entries once no job references them) instead of an append-only Set.
- Verification: Unit test: request an id for generation {asset:1,map:1,density:1}, cancelGeneration for it, then request the same id/generation again and assert the promise resolves after pump; also assert the internal cancelled set size stays bounded over many cancel cycles.

<a id="rf-002"></a>

### RF-002: Scheduler update() dereferences generations without validating it

**Status:** Proposed · **Priority:** High · **Domain:** asset-loading-caches · **Type:** reliability

- Evidence: [src/utils/spriteStreamingScheduler.js:37–41](../../src/utils/spriteStreamingScheduler.js#L37) — `if (currentGenerations && (currentGenerations.asset !== generations.asset`.
- Risk: generations has no default in the update() parameter list, so a snapshot without generations throws a TypeError on the property read once currentGenerations is set, and line 41 then stores undefined, silently mixing keyed and unkeyed demand.
- Refactor: Validate or default generations at the top of update() (reject non-safe-integer triples the same way generationKey does) and return false for an invalid snapshot before any state mutation.
- Verification: Unit test: call update() with a valid generations object, then call update() with generations omitted and assert it returns false without throwing and leaves desired state unchanged.

<a id="rf-003"></a>

### RF-003: Dispose test never asserts canvas memory is released

**Status:** Proposed · **Priority:** High · **Domain:** asset-loading-caches · **Type:** testability

- Evidence: [tests/unit/decorativeOrientationCache.test.js:62–73](../../tests/unit/decorativeOrientationCache.test.js#L62) — `cache.dispose()`.
- Risk: The only post-dispose assertion is that draw returns false; nothing checks that the prebuilt canvases are cleared, resized to zero, or dereferenced. An implementation whose dispose merely flips a flag would pass this suite while retaining up to 32 full-size canvases, so the cache's memory-release contract is unverified.
- Refactor: Extend the fixture canvases with an observable release signal (e.g. a width/height setter or a released flag) and assert in the dispose test that every allocated canvas is released exactly once and that repeated dispose does not double-release.
- Verification: Run the unit test after mutating the cache so dispose only sets a flag; the new assertion must fail, and pass again once canvases are cleared.

<a id="rf-004"></a>

### RF-004: Unguarded querySelector on pre-existing #loadingScreen markup

**Status:** Proposed · **Priority:** High · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/loadingScreen.js:104–108](../../src/ui/loadingScreen.js#L104) — `root.querySelector('.loading-screen__panel').appendChild(digestComponent.root)`.
- Risk: ensureRoot() returns any existing element with id 'loadingScreen' (lines 44-45) without verifying its internal structure, so if that element came from static HTML or another builder and lacks '.loading-screen__panel', render() throws a TypeError while a release digest is present, aborting the whole paint path.
- Refactor: Have ensureRoot() build or validate the full panel structure and return the panel element (or null) so render() never dereferences an unverified querySelector result.
- Verification: Unit test that injects a bare &lt;div id="loadingScreen"&gt; into the DOM, calls showLoadingScreen with a boot digest, and asserts no exception plus expected attributes.

<a id="rf-005"></a>

### RF-005: compareVersions treats non-numeric and 4th-segment versions as equal

**Status:** Proposed · **Priority:** High · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/releaseData.js:3–11](../../src/ui/releaseData.js#L3) — `const diff = (left[i] || 0) - (right[i] || 0)`.
- Risk: Number('beta') is NaN and NaN || 0 becomes 0, so '1.0.0-beta' compares equal to '1.0.0'; segments beyond index 2 are ignored entirely. mergeReleaseEntries (line 36) matches on compareVersions(...) === 0, so distinct builds can be silently merged into one release entry and getReleaseDigest/getReleaseDelta can filter the wrong version range.
- Refactor: Parse each segment with an explicit numeric guard (treat non-numeric as 0 only after recording it) and compare the full segment count, returning a deterministic tiebreak for prerelease suffixes.
- Verification: Table-driven tests for compareVersions('1.0.0-beta','1.0.0'), ('1.0.0.1','1.0.0'), and mergeReleaseEntries with two versions differing only in a fourth segment.

<a id="rf-006"></a>

### RF-006: Persisted digest read from localStorage is used without shape validation

**Status:** Proposed · **Priority:** High · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/releaseDigest.js:133–137](../../src/ui/releaseDigest.js#L133) — `[digest.features.length, 'new feature', 'new features'],`.
- Risk: getManualReleaseDigest (line 81) can return readJson(PREVIOUS_DIGEST_KEY), i.e. arbitrary JSON parsed from localStorage, and createReleaseDigest then dereferences digest.features.length / digest[category].length (lines 134, 157) unconditionally. A stored value that is not a digest object (for example {} or a scalar left by an older build) raises a TypeError while rendering the release UI. Line 120 already uses digest[category]?.length, so defensiveness is inconsistent inside the same function.
- Refactor: Validate any digest obtained from storage (or normalize it into a full {features, improvements, bugfixes, todoIds} shape) before it reaches the component, and make the component treat missing category arrays as empty.
- Verification: Unit test: seed localStorage['cfb-last-update-digest'] with '{}' and with '3', call getManualReleaseDigest()/createReleaseDigest() and assert no throw and an empty-category render; add a test that a well-formed digest still renders all three categories.

<a id="rf-007"></a>

### RF-007: Unguarded feature lookup crashes report rendering

**Status:** Proposed · **Priority:** High · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/graphicsTunerReport.js:35–36](../../src/ui/graphicsTunerReport.js#L35) — `const label = GRAPHICS_TUNER_FEATURES.find(feature => feature.key === key).label`.
- Risk: If a stored report contains a ranking key that GRAPHICS_TUNER_FEATURES does not define, find() returns undefined and reading .label throws a TypeError, aborting showGraphicsTunerReport before the table or modal is shown. Line 46 already anticipates schema drift in the opposite direction, so key mismatch is a plausible state.
- Refactor: Resolve the label through a helper that falls back to the raw key (or skips the row) when no matching feature exists, and centralize key-to-label resolution shared with graphicsTunerSettings.js.
- Verification: Unit test showGraphicsTunerReport with a report whose ranking includes an unknown key and assert the table still renders with a fallback label and no exception.

<a id="rf-008"></a>

### RF-008: escapeHtml does not escape quotes; color injected into style attribute

**Status:** Proposed · **Priority:** High · **Domain:** general-diagnostics-and-forms · **Type:** security

- Evidence: [src/ui/notificationHistory.js:186–194](../../src/ui/notificationHistory.js#L186) — `style="background-color: ${escapeHtml(entry.llmColor || '#FF0000')}"`.
- Risk: escapeHtml (lines 211-215) relies on textContent/innerHTML, which escapes & &lt; &gt; but not " or '. entry.llmColor is interpolated inside a double-quoted style attribute, so a value containing a quote can terminate the attribute and inject additional attributes or CSS into the rendered row.
- Refactor: Do not build markup by string interpolation for attribute values: create the indicator element with createElement and assign the color through a validated CSS color parse (or a fixed palette lookup), and keep escaping out of attribute contexts entirely.
- Verification: Unit test renderList with llmColor values containing '"', "'", 'red; background:url(x)' and assert the resulting DOM has exactly one element with no injected attributes and the style value is unchanged or rejected.

<a id="rf-009"></a>

### RF-009: Number fields without min/max collapse to min=max=0 and get auto-forced

**Status:** Proposed · **Priority:** High · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipeForm.js:11–13](../../src/ui/policies/swipeForm.js#L11) — `return { numeric: { value: Number(value), min: Number(min), max: Number(max), step: Number(step) } }`.
- Risk: DOM \`input.min\`/\`input.max\` are empty strings when the attributes are absent, and \`Number('')\` is 0, so line 121 builds numeric {min:0,max:0}; \`forcedSwipeChoice\` (lines 151-154) then treats min===max as a forced choice and returns {value: 0}, auto-applying 0 to any unbounded number field instead of leaving it editable.
- Refactor: Normalize empty/absent min/max to null (or Infinity/-Infinity) before building the numeric descriptor, and only mark a numeric step forced when both bounds are explicitly present and equal.
- Verification: Unit test: build a form with \`&lt;input type="number" value="7"&gt;\` (no min/max), run swipeFields, assert the field has no forced choice and swipeStep().numeric bounds are unbounded; add a case with min="1" only.

<a id="rf-010"></a>

### RF-010: skipForcedSwipeSteps loops without an iteration bound

**Status:** Proposed · **Priority:** High · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipeForm.js:158–162](../../src/ui/policies/swipeForm.js#L158) — `while ((choice = forcedSwipeChoice(stage.step))) stage = advance(stage, choice)`.
- Risk: If \`advance\` returns a stage whose step is again forced (self-referential stage, or an advance that ignores the choice), the loop never terminates and blocks the main thread; \`stage.step\` is also read without a guard, so an advance returning undefined throws a TypeError.
- Refactor: Add a maximum iteration count (or a visited-stage set) and bail out returning the current stage, plus a null check on the returned stage before reading \`.step\`.
- Verification: Test with a stub \`advance\` that returns the same stage: assert the function returns within the cap instead of hanging; test with \`advance\` returning undefined and assert a predictable error/return.

<a id="rf-011"></a>

### RF-011: Teardown leaves pointer/wheel/keydown listeners attached

**Status:** Proposed · **Priority:** High · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipePicker.js:446–451](../../src/ui/policies/swipePicker.js#L446) — `clearTimeout(fingerTimer) stopScroll() discardPreview() layer.remove()`.
- Risk: The returned disposer removes the layer node but never removes the listeners registered on \`bank\`, \`mini\` (lines 381-393) or \`layer\` (lines 395-422). \`bank\`/\`mini\` are optional external elements (\`[bank, mini].filter(Boolean)\`), so they survive \`layer.remove()\` and keep firing \`pointerdown\`/\`pointerup\` handlers that mutate the already-torn-down picker state.
- Refactor: Collect every registered listener (element, type, handler) in an array during setup and remove all of them in the returned disposer, alongside the existing timer/scroll cleanup.
- Verification: Open the picker, dispose it, then dispatch pointerdown/pointermove/wheel on the retained \`bank\` element and assert no state mutation, no new rAF frames, and no errors; repeat mount/dispose 20x and check listener count via getEventListeners or a spy.

<a id="rf-012"></a>

### RF-012: actionParts dereferences possibly-missing card and params

**Status:** Proposed · **Priority:** High · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipeSummary.js:68–78](../../src/ui/policies/swipeSummary.js#L68) — `const [unit, quantity, delivery] = params.splice(0, 3)`.
- Risk: \`card\` is only optional-chained on line 66 but used unguarded on line 68, and the destructured \`unit\`/\`quantity\`/\`delivery\` are read (\`.value\`) without checks. If a state card is absent from the form or has fewer \`.policy-state__param\` nodes than expected, rendering throws a TypeError and the whole summary fails to render.
- Refactor: Guard the card lookup and validate that the expected parameter nodes exist before destructuring; fall back to plain text when the DOM shape does not match.
- Verification: Unit test that calls renderSwipeSummary with a form missing a state card and with a buildUnits card containing only one param node, asserting no exception and a rendered sentence.

<a id="rf-013"></a>

### RF-013: Closed panel stays in tab order while aria-hidden

**Status:** Proposed · **Priority:** High · **Domain:** general-diagnostics-and-forms · **Type:** accessibility

- Evidence: [styles/notificationHistory.css:85–96](../../styles/notificationHistory.css#L85) — `pointer-events: none;`.
- Risk: The closed panel is hidden only with opacity/transform/pointer-events, so its Clear and Close buttons remain focusable. toggleNotificationPanel sets aria-hidden="true" (js lines 264-265) while those controls are still reachable, so keyboard focus lands on invisible elements and aria-hidden content is exposed to assistive tech.
- Refactor: Toggle a real hiding mechanism (visibility:hidden, the hidden attribute, or inert on the panel) together with the open class, and move focus to the badge when the panel closes.
- Verification: Keyboard-walk the page with the panel closed and assert focus never enters #notificationHistoryPanel; re-assert after opening and closing once.

<a id="rf-014"></a>

### RF-014: Safe-area custom properties used without fallback in mobile positioning

**Status:** Proposed · **Priority:** High · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [styles/notificationHistory.css:295–320](../../styles/notificationHistory.css#L295) — `top: calc(var(--safe-area-top) + 10px);`.
- Risk: Line 269 supplies a fallback (\`var(--safe-area-top, 0px)\`), but lines 297, 301-302, 308-309, 317-318 use \`--safe-area-top\`/\`--safe-area-left\` with no fallback. If those custom properties are not set, the \`calc()\` is invalid at computed-value time and \`top\`/\`left\` revert to their initial value, so the badge and history panel lose their intended fixed offsets on mobile portrait/landscape.
- Refactor: Use a single fallback form for every safe-area variable (or define \`--safe-area-top\`/\`--safe-area-left\` defaults once at \`:root\`) so all mobile positioning rules resolve identically.
- Verification: Load the page with the safe-area variables unset and assert computed \`top\`/\`left\` on \`.notif-badge\` and \`.notif-history\` in portrait and landscape; then set the variables and re-assert.

<a id="rf-015"></a>

### RF-015: Lua scripts hardcode values already exported as JS constants

**Status:** Proposed · **Priority:** High · **Domain:** generic-network-storage · **Type:** maintainability

- Evidence: [src/network/multiplayerStats.js:45–55](../../src/network/multiplayerStats.js#L45) — `local statuses = {"menu","single-player","mp-host","mp-client","looking-for-match"}`.
- Risk: PRESENCE_STATUSES (lines 3-9), PRESENCE_KEY_TTL_MS (line 12), OPEN_HOST_TTL_MS (line 13) and CLAIMED_TOKEN_TTL_MS (line 14) are duplicated as literals inside PRESENCE_LUA/CLAIM_LUA (lines 45, 55, 66, 68, 106). Editing a JS constant has no effect on the script, so status lists and TTLs can silently diverge; a status added only to PRESENCE_STATUSES would never be ZADD/ZREM'd and its ZCARD would be missing from the returned array.
- Refactor: Build the Lua source from the exported constants (interpolate the status list and TTL seconds) or pass them as ARGV, and keep a single exported definition of each value.
- Verification: Unit test that asserts every entry of PRESENCE_STATUSES appears in the generated PRESENCE_LUA text and that changing a TTL constant changes the emitted script; add a check that the returned counts array length equals the status list length.

<a id="rf-016"></a>

### RF-016: Presence aggregation does sequential per-key blob reads

**Status:** Proposed · **Priority:** High · **Domain:** generic-network-storage · **Type:** performance

- Evidence: [src/network/multiplayerStats.js:435–443](../../src/network/multiplayerStats.js#L435) — `for (const key of keys) { const row = await store.get(key)`.
- Risk: Each presence request issues one awaited store.get per listed key (plus awaited deletes), so response latency grows linearly with the number of stored session keys; blobsClaim repeats the same pattern at lines 474-485.
- Refactor: Fetch candidate rows with bounded concurrency (or a batch/mget-style call when the store supports it) and collect deletions into a single pass instead of awaiting each key in series.
- Verification: Unit test with a fake store that counts concurrent in-flight gets and total awaits for 200 presence keys; assert total round trips drop and results are unchanged.

<a id="rf-017"></a>

### RF-017: Data placement silently zero-fills missing bytes

**Status:** Proposed · **Priority:** High · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/qrCode.js:184–188](../../src/ui/qrCode.js#L184) — `const bit = byteIdx < allData.length ? ((allData[byteIdx] >> bitPos) & 1) === 1 : false`.
- Risk: When the payload plus error correction exceeds the available module capacity, placement continues and pads with white modules instead of failing, so an oversized input renders a QR code that decodes to truncated or wrong content with no error surfaced to the caller.
- Refactor: Have the encoder report required capacity and make generateQRMatrix throw a typed error (or return a failure result) when the payload does not fit, instead of padding inside the bit loop.
- Verification: Unit test that generateQRMatrix rejects a string longer than the selected version's capacity and that a payload exactly at capacity still produces a matrix whose decoded bit count matches the input.

<a id="rf-018"></a>

### RF-018: Kicked modal opens without focus management or dismissal

**Status:** Proposed · **Priority:** High · **Domain:** generic-network-storage · **Type:** accessibility

- Evidence: [src/ui/remoteInviteLanding.js:393–396](../../src/ui/remoteInviteLanding.js#L393) — `modal.classList.add('kicked-modal--open')`.
- Risk: Opening only toggles a class, aria-hidden and a body class: focus is never moved into the dialog, no Escape/role handling is registered here, and hideKickedModal (441-448) sets aria-hidden='true' without restoring focus, so keyboard and screen-reader users can stay focused on background controls behind an aria-hidden container.
- Refactor: Move focus to the primary modal button on open, trap Tab within the dialog, handle Escape via the existing handlers, and return focus to the invoking element on hide.
- Verification: Keyboard/axe pass on the kicked state: assert focus lands inside #kickedModal on open, Tab cycles within it, and focus is restored after either button is used.

<a id="rf-019"></a>

### RF-019: Unguarded tokenText dereference in startRemoteInvite

**Status:** Proposed · **Priority:** High · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/remoteInviteLanding.js:557–575](../../src/ui/remoteInviteLanding.js#L557) — `tokenText.textContent = inviteToken`.
- Risk: The early-return guard at line 564 checks overlay, form, aliasInput, statusElement, submitButton and inviteToken, but not tokenText; if the element id 'remoteInviteTokenText' is absent from the page, line 575 throws a TypeError before showOverlay runs, leaving the invite flow silently dead.
- Refactor: Add tokenText to the guard list or null-check it before assignment, matching the pattern already used for cancelButton.
- Verification: Unit test that stubs the DOM without #remoteInviteTokenText and asserts startRemoteInvite returns without throwing and without leaving the overlay visible.

<a id="rf-020"></a>

### RF-020: Control-group buttons are pointer-only and block default activation

**Status:** Proposed · **Priority:** High · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/mobileControlGroups.js:143–152](../../src/ui/mobileControlGroups.js#L143) — `button.addEventListener('pointerdown', (event) => { event.preventDefault()`.
- Risk: Group buttons act only on pointerdown and preventDefault suppresses the native click/focus path, so keyboard activation (Enter/Space) and assistive-technology activation never reach handleGroupButtonPress; select and assign are unreachable without a pointing device.
- Refactor: Keep the long-press pointer path but add a keyboard/click activation path (or a click handler guarded against pointer-driven duplicates) so the same select/assign action is reachable by keyboard and AT.
- Verification: Automated test that dispatches keyboard activation (or click) on a group button and asserts handleControlGroupSelection/handleControlGroupAssignment is called; manual keyboard-only tab-through of the panel.

<a id="rf-021"></a>

### RF-021: Sidebar toggle removed from AT tree and tab order in landscape

**Status:** Proposed · **Priority:** High · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/mobileLayout.js:468–475](../../src/ui/mobileLayout.js#L468) — `toggleButton.setAttribute('aria-hidden', hideToggle ? 'true' : 'false')`.
- Risk: When body has 'mobile-landscape' (or portrait with sidebar open), the only sidebar control is marked aria-hidden and given tabindex='-1'. Screen-reader and keyboard users then have no exposed control to open the collapsed sidebar, since the only remaining path is the touch-only swipe handlers.
- Refactor: Keep the toggle in the accessibility tree and tab order (e.g. visually hidden but focusable) or expose an equivalent accessible control for the landscape state instead of hiding it.
- Verification: In a landscape mobile viewport with the sidebar collapsed, tab through the page and run an accessibility-tree snapshot; assert a named, reachable control that opens the sidebar exists.

<a id="rf-022"></a>

### RF-022: Sidebar modal has no focus containment or focus restore

**Status:** Proposed · **Priority:** High · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/mobileLayout.js:929–931](../../src/ui/mobileLayout.js#L929) — `export function closeMobileSidebarModal() { setMobileSidebarModalVisible(false)`.
- Risk: openMobileSidebarModal moves focus into the modal (lines 918-926) but close only toggles visibility, so focus stays on a now-hidden control and Tab is not confined to the modal; keyboard users lose their position after closing.
- Refactor: Record the invoking element when opening, return focus to it on close, and confine Tab/Shift+Tab within the modal while it is visible.
- Verification: Test that after open then close, document.activeElement is the sidebar menu button, and that repeated Tab presses never move focus outside the modal while visible.

<a id="rf-023"></a>

### RF-023: Viewport lock disables user zoom on touch devices

**Status:** Proposed · **Priority:** High · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/mobileViewportLock.js:2–9](../../src/ui/mobileViewportLock.js#L2) — `'maximum-scale=1.0', 'user-scalable=no',`.
- Risk: The applied meta content sets maximum-scale=1.0 and user-scalable=no, which prevents pinch-zoom and text enlargement for low-vision users on every touch-capable device once initializeMobileViewportLock runs.
- Refactor: Drop the maximum-scale/user-scalable directives from the locked content string and keep only width/initial-scale/viewport-fit, letting the OS and browser zoom remain available.
- Verification: Unit test asserting LOCKED_VIEWPORT_CONTENT contains no 'user-scalable=no' or 'maximum-scale'; manual check that pinch-zoom still works on a touch device after initialization.

<a id="rf-024"></a>

### RF-024: Accordion open state has no hidden/inert counterpart

**Status:** Proposed · **Priority:** High · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/sidebarAccordion.js:8–14](../../src/ui/sidebarAccordion.js#L8) — `content.classList.toggle('is-open', open)`.
- Risk: Collapse is expressed only by a CSS class plus \`content.style.display = ''\`; nothing sets \`hidden\`, \`inert\`, or \`aria-hidden\` on the panel, so any collapsed content that CSS does not fully remove from layout stays in the accessibility tree and remains reachable by keyboard/AT while \`aria-expanded="false"\` claims it is closed.
- Refactor: Have the setter drive a single authoritative hidden state (e.g. toggle the \`hidden\` attribute or \`inert\` alongside the class) and keep the class purely for animation, so visibility and ARIA state cannot diverge.
- Verification: Accessibility-tree snapshot test: after \`setSidebarAccordionOpen(toggle, content, icon, false)\`, assert the panel is absent from the a11y tree and that its focusable descendants are skipped in a tab-order walk.

<a id="rf-025"></a>

### RF-025: strokeStatusArc leaks strokeStyle to the caller's context

**Status:** Proposed · **Priority:** High · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [src/utils/statusBarGradient.js:377–391](../../src/utils/statusBarGradient.js#L377) — `ctx.strokeStyle = colors[index]`.
- Risk: The function saves and restores lineCap and lineWidth but never saves or restores ctx.strokeStyle, so after it returns the shared 2D overlay context keeps the last arc segment color. Any caller that strokes afterwards (labels, selection rings, other HUD arcs) draws in that leftover color until it sets its own style.
- Refactor: Capture ctx.strokeStyle at entry and restore it alongside lineWidth and lineCap, matching the save/restore pattern already used in strokeStatusRailArc; consider a shared save/restore helper for all arc painters.
- Verification: Unit test with a stub context: set strokeStyle to a sentinel, call strokeStatusArc, assert strokeStyle equals the sentinel; repeat for strokeStatusRailArc.

<a id="rf-026"></a>

### RF-026: Font CSS read at import time from CWD-relative path

**Status:** Proposed · **Priority:** High · **Domain:** release-and-build · **Type:** reliability

- Evidence: [scripts/native-assets.mjs:10–11](../../scripts/native-assets.mjs#L10) — `export const nativeFontCss = readFileSync(resolve(fontDirectory, 'rajdhani.css'), 'utf8')`.
- Risk: \`resolve('native-assets/fonts/rajdhani.css')\` is resolved against process.cwd() and executed as a module side effect, so importing this module from any working directory other than the repo root throws ENOENT before any plugin or function runs, even when native font assets are not needed.
- Refactor: Export a lazy accessor or factory that takes the same \`root\` parameter already used by \`nativeFontAssetsPlugin\` and reads the CSS on first call instead of at module evaluation.
- Verification: Run a Node one-liner that imports the module with cwd set to a temporary directory and assert it resolves without throwing; then assert \`nativeFontCss\` content is returned when cwd is the repo root.

<a id="rf-027"></a>

### RF-027: detectSprites silently returns [] for invalid dimensions or short pixel data

**Status:** Proposed · **Priority:** High · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseDetect.js:6–12](../../src/ui/sseDetect.js#L6) — `const mask = new Uint8Array(width * height)`.
- Risk: Options are validated (lines 7-9) but width, height and data are not. With non-integer or missing dimensions, width * height is NaN, so the mask and queue are allocated with length 0 and the function returns an empty component list; with a data buffer shorter than width*height*4, data[i*4+3] is undefined and every mask cell evaluates false, again yielding []. Callers cannot distinguish 'no sprites' from bad input.
- Refactor: Validate width/height as positive integers and data.length === width * height * 4 at the top of detectSprites, throwing the same style of Error already used for options, and keep the option validation in one shared guard.
- Verification: Unit tests calling detectSprites with width/height undefined, zero, negative, non-integer, and with a truncated data array; assert a thrown Error rather than an empty array, plus a happy-path test returning expected components.

<a id="rf-028"></a>

### RF-028: tileAt dereferences state.activeData without a guard

**Status:** Proposed · **Priority:** High · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:235–247](../../src/ui/sseExtend.js#L235) — `if (!panel.querySelector('#sseClearMode').checked || !state.image || event.button !== 0) return`.
- Risk: The pointerdown gate checks only state.image, but tileAt reads state.activeData.tileSize/rowHeight. When an image is loaded and activeData is null (or tileSize is 0), the handler throws a TypeError or yields NaN/Infinity coordinates inside a DOM event listener, so no user-visible report is produced and the interaction aborts.
- Refactor: Validate the active sheet data (and non-zero tile metrics) before computing tile coordinates, and route pointer handlers through the existing guard/report path so failures surface in the status element instead of as uncaught exceptions.
- Verification: Unit test that dispatches a pointerdown on canvasWrap with clear mode checked, state.image set and state.activeData null, asserting no exception escapes and the status element receives a message.

<a id="rf-029"></a>

### RF-029: Synchronous full-image pixel scan blocks the main thread

**Status:** Proposed · **Priority:** High · **Domain:** sprite-editor-ui · **Type:** performance

- Evidence: [src/ui/sseExtend.js:311–325](../../src/ui/sseExtend.js#L311) — `for (let y = 0; y < image.height; y++) {`.
- Risk: currentTarget allocates a full-size canvas, calls getImageData for the whole sheet, then iterates every pixel in JS. Cost grows with width*height, so large sprite sheets freeze rendering and input for the duration of target construction.
- Refactor: Move occupancy detection off the interaction path: downsample or scan in row chunks with yields/requestIdleCallback, or compute occupancy in a worker, and cache results per sheet+dimensions.
- Verification: Measure currentTarget duration for a 4096x4096 sheet before/after and record longest main-thread task via PerformanceObserver.

<a id="rf-030"></a>

### RF-030: editSprite mutates tiles and canvas before the update is applied

**Status:** Proposed · **Priority:** High · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:389–403](../../src/ui/sseExtend.js#L389) — `delete target.data.tiles[key]`.
- Risk: The function deletes tile entries, removes occupied keys and clears the canvas region (390-402) before \`Object.assign(sprite, next, ...)\` at 403 and before any validation of \`update\`. If the update is rejected or a later step throws, the sheet is left with cleared pixels and dropped tile tags while the sprite still points at the old span, and no redraw/sync occurs to repair it.
- Refactor: Validate and compute the new state first, apply the sprite/tile/occupied changes as one committed step, and only then clear and redraw; or snapshot the previous state and restore it on failure.
- Verification: Test that calls editSprite with an update that fails downstream validation and asserts \`target.data.tiles\`, \`target.occupied\` and the canvas pixels are unchanged afterwards.

<a id="rf-031"></a>

### RF-031: 'isolated' event emitted before the sprite is added to target.imports

**Status:** Proposed · **Priority:** High · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:462–467](../../src/ui/sseExtend.js#L462) — `emit('isolated', result)`.
- Risk: Line 465 emits 'isolated' while \`target.imports.push(result)\` only runs at line 462... actually after the emit, so any listener that reacts to 'isolated' by reading \`target.imports\` (counts, selection, re-render) observes a target that does not yet contain the new sprite; \`sync(target)\` at 463 also runs before the emit, so the emitted state and the synced state disagree.
- Refactor: Push the import and call sync first, then emit 'isolated', 'sheet-grown' and 'packed' as the final step, so all listeners see one consistent post-mutation state.
- Verification: Unit test with a stubbed emit that records \`target.imports.length\` at emit time; assert the length already includes the new sprite id when 'isolated' fires.

<a id="rf-032"></a>

### RF-032: compact() rewrites placements without invalidating spriteImages cache

**Status:** Proposed · **Priority:** High · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:629–637](../../src/ui/sseExtend.js#L629) — `target.image = image`.
- Risk: compact() replaces target.image and rewrites every placement in target.imports, but unlike clearTiles (line 666) it never deletes stale \`spriteImages\` entries keyed by \`${sheetPath}:${id}\`. Cached per-sprite bitmaps produced before compaction therefore describe the old tile positions, so any consumer reading that cache after a compaction renders sprites at superseded coordinates.
- Refactor: Route both mutations through one helper that rebuilds or clears the sprite image cache for the target sheet, so placement changes and tile clearing share a single invalidation path.
- Verification: Unit test: import two sprites, capture their cached images, run api.compact(), then assert the cache entries for those ids are absent or match the new placedAt values.

<a id="rf-033"></a>

### RF-033: bindSseViewport has no teardown; listeners and inline style persist

**Status:** Proposed · **Priority:** High · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseViewport.js:22–46](../../src/ui/sseViewport.js#L22) — `element.style.touchAction = 'none'`.
- Risk: The function registers wheel, pointer, touch and gesture listeners and mutates inline style, but returns nothing and never removes them. Calling it again on the same element (re-mount, editor re-open) stacks duplicate handlers, so one gesture applies the transform multiple times and old closures keep the element alive.
- Refactor: Collect the added listeners and the original inline style, return a dispose function that removes them and restores the style, and have callers invoke it on teardown.
- Verification: Unit test with a stub element: bind twice, dispatch one wheel event, assert the transform is applied once; after dispose, dispatch again and assert no change and no listeners remain.

<a id="rf-034"></a>

### RF-034: Worker silently drops messages, stalling encode jobs until timeout

**Status:** Proposed · **Priority:** High · **Domain:** storage-and-lifecycle · **Type:** reliability

- Evidence: [src/storage/checkpointEncoding.worker.js:14–26](../../src/storage/checkpointEncoding.worker.js#L14) — `} else if (data.generation === generation && data.type === 'encode') {`.
- Risk: Any message whose type is unknown or whose generation does not match the worker's current generation falls through every branch and produces no postMessage reply. A queued encode job in CheckpointEncoder therefore receives no response and only settles when its 15000 ms timer fires, which then terminates the worker and rejects all other pending jobs.
- Refactor: Add an explicit else branch that replies with an error for unmatched generation or unknown message types, and have the encoder treat that reply like any other failure so it can fall back immediately instead of waiting for the timeout.
- Verification: Unit test with a fake worker that never receives a matching 'reset': dispatch an encode and assert the promise rejects (or falls back) well before timeoutMs, and that a second queued job is not left pending.

<a id="rf-035"></a>

### RF-035: Sound version preference is re-read and re-parsed from storage on every lookup

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** performance

- Evidence: [src/audio/soundVersionPreference.js:36–38](../../src/audio/soundVersionPreference.js#L36) — `return readStored()[fileName] === 'new'`.
- Risk: Every call to prefersNewSound performs a full getStoredItem read plus JSON.parse (lines 20-29). resolveSoundAssetPath calls it per asset path (line 55, 62) and soundVersionConfigDocument calls it once per registered pair (lines 84-86), so asset-path resolution cost scales with the number of sounds and the config export does N reads for N pairs.
- Refactor: Parse the stored document once into a module-level memo invalidated by setSoundVersion (and by an explicit storage-change hook), and have prefersNewSound/soundVersionConfigDocument read the memo instead of re-reading storage.
- Verification: Unit test that stubs getStoredItem with a call counter and asserts one read for a batch of resolveSoundAssetPath calls plus one for soundVersionConfigDocument; measure resolveSoundAssetPath throughput over 500 paths before/after.

<a id="rf-036"></a>

### RF-036: Image load timeout option does not bound the decode stage

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** reliability

- Evidence: [src/rendering/prepared/imagePreparation.js:12–23](../../src/rendering/prepared/imagePreparation.js#L12) — `await withTimeout(image.decode(), 10000, 'Image decode')`.
- Risk: decodePreparedImage hardcodes a 10000 ms deadline while loadPreparedImage exposes a configurable timeoutMs (line 29) that is never forwarded. A caller raising timeoutMs for slow networks still fails at 10 s during decode, and a caller lowering it gets a decode window ten times longer than the load budget it configured.
- Refactor: Add a timeoutMs/decodeTimeoutMs parameter to decodePreparedImage and pass the caller's value through from loadPreparedImage, keeping the current 10000 only as the default.
- Verification: Unit test with a fake image whose decode never settles, calling loadPreparedImage with timeoutMs: 50 and asserting rejection occurs at the configured deadline rather than 10000 ms.

<a id="rf-037"></a>

### RF-037: Sprite derivative download has no timeout or abort signal

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** reliability

- Evidence: [src/rendering/prepared/mapSpriteOfflineCache.js:30–36](../../src/rendering/prepared/mapSpriteOfflineCache.js#L30) — `const response = await fetchImpl(entry.url, { credentials: 'same-origin' })`.
- Risk: The offline fill fetch passes no signal and no deadline, unlike the bounded asset operations elsewhere in this repo (withTimeout is exercised in tests/unit/assetLoading.test.js lines 9-15). A stalled response leaves cacheActiveMapSpriteRepresentations awaiting indefinitely, blocking the remaining entries in the loop.
- Refactor: Accept an optional signal/timeout in cacheActiveMapSpriteRepresentations, wrap the fetch with the existing withTimeout helper, and let the caller cancel an in-progress offline fill.
- Verification: Unit test with a fetchImpl that returns a never-settling promise and a short timeout, asserting the returned promise rejects and that a subsequent call can start a new fill.

<a id="rf-038"></a>

### RF-038: Custom tooltip removes the native title with no accessible-name or live-region equivalent

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** accessibility

- Evidence: [src/ui/musicControls.js:44–54](../../src/ui/musicControls.js#L44) — `button.removeAttribute('title')`.
- Risk: The native title fallback is stripped and the song title is only written into a visual #musicTrackTip element (lines 27, 39). Nothing links the tip to the buttons (no aria-describedby) and nothing announces it on change, so assistive technology users never receive the current track title that sighted users get on hover, focus, or long-press.
- Refactor: Keep the tip as a visual layer but expose the same text through an accessible relationship on the buttons (aria-describedby pointing at the tip) or an assertive live region updated in showTip/refresh.
- Verification: Accessibility-tree assertion (e.g. axe or a DOM snapshot test) that the music buttons reference the tip element, plus a manual screen-reader pass confirming the title is announced on focus.

<a id="rf-039"></a>

### RF-039: Long-press tooltip auto-hide timer is untracked and can hide a newly shown tooltip

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** reliability

- Evidence: [src/ui/musicControls.js:65–70](../../src/ui/musicControls.js#L65) — `if (activeAnchor === button) setTimeout(hideTip, 1200)`.
- Risk: The 1200 ms hide timer is not stored, so hideTip's clearTimeout(pressTimer) cannot cancel it. The activeAnchor guard is evaluated when the timer is scheduled, not when it fires: if the user moves to another button within 1200 ms, the pending callback still runs hideTip and clears activeAnchor for the newly shown tooltip.
- Refactor: Store the auto-hide timeout in a tracked variable cleared by showTip/hideTip, and re-check the anchor inside the callback (or pass the anchor and compare at fire time) before hiding.
- Verification: Fake-timer test: long-press button A, release, then within 1200 ms focus button B; advance past 1200 ms and assert the tip element is still visible and shows B's text.

<a id="rf-040"></a>

### RF-040: Music tooltip teardown is not returned, so repeated setup leaks listeners and track subscriptions

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** reliability

- Evidence: [src/ui/musicControls.js:86–90](../../src/ui/musicControls.js#L86) — `onMusicTrackChange(refresh)`.
- Risk: setupMusicControls attaches pointer/focus/click listeners (lines 47-83) and subscribes via onMusicTrackChange, but the returned object exposes only refresh/showTip/hideTip. Calling setup again on the same document adds a second set of handlers and a second track subscription with no way to remove them, so clicks run the action twice and refresh runs per stale subscription.
- Refactor: Capture the unsubscribe returned by onMusicTrackChange and return a dispose function that also removes the listeners added in wire(), so callers can tear the module down before re-initializing.
- Verification: Test that calls setupMusicControls twice on the same fake document, disposes the first handle, then dispatches one click on #musicControl and asserts the toggle action fired exactly once.

<a id="rf-041"></a>

### RF-041: Asset JSON fetches always bypass the HTTP cache

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** performance

- Evidence: [src/utils/assetLoading.js:15–19](../../src/utils/assetLoading.js#L15) — `const response = await fetchImpl(url, { signal: controller.signal, cache: 'no-cache' })`.
- Risk: Every asset metadata request issues a revalidating network round trip even for content-hashed URLs, adding latency and server load on repeat loads and offline reloads.
- Refactor: Make the cache mode an option defaulting to the browser default, and pass 'no-cache' only from callers that genuinely need freshness.
- Verification: Test with a stub fetchImpl recording the init object: assert the default call uses the default cache mode and an explicit option still yields 'no-cache'.

<a id="rf-042"></a>

### RF-042: Idle pump can reschedule itself without doing work

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** performance

- Evidence: [src/utils/idleAssetQueue.js:93–101](../../src/utils/idleAssetQueue.js#L93) — `if (!canUseTurn(deadline)) { kick() return }`.
- Risk: When the deadline reports less than minIdleMs of remaining time and didTimeout is false, the turn counter is still advanced and kick() re-arms another idle callback in the same frame, so the queue can spin idle callbacks while making no progress.
- Refactor: Add a bounded backoff (skip re-arming after N consecutive no-work turns, or defer to a timer) so an uncooperative deadline cannot produce a callback loop.
- Verification: Instrumented test with a fake schedule and a deadline stub always returning timeRemaining() 0 and didTimeout false: assert the number of scheduled callbacks per simulated frame stays bounded.

<a id="rf-043"></a>

### RF-043: Queue capacity accounting counts in-flight jobs against queued slots

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** reliability

- Evidence: [src/utils/idleAssetQueue.js:139–148](../../src/utils/idleAssetQueue.js#L139) — `if (jobs.size >= maxQueued) {`.
- Risk: jobs holds both queued and running entries while displacement only scans the priority queues, so with concurrency busy the queue can reject with 'Idle asset queue capacity exceeded' even when no queued job exists to displace.
- Refactor: Compare against the sum of queue sizes (or track queued and running counts separately) so the capacity limit describes the backlog it actually controls.
- Verification: Unit test: fill the queue to maxQueued with concurrency=1 so one job is running, then request one more id and assert it is accepted rather than rejected.

<a id="rf-044"></a>

### RF-044: hasTaggedSpriteSheetTiles disagrees with the compact expansion result

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** reliability

- Evidence: [src/utils/spriteSheetMetadata.js:56–60](../../src/utils/spriteSheetMetadata.js#L56) — `if (Array.isArray(metadata.tileEntries) && metadata.tileEntries.length > 0) return true`.
- Risk: Expansion drops entries with no resolved tags (line 31) and entries with unparseable col/row (line 25), yet the predicate returns true for any non-empty tileEntries array, so callers can believe a sheet has usable tiles when expandCompactSpriteSheetMetadata produced an empty tiles map.
- Refactor: Make the predicate derive its answer from the expanded metadata (or apply the same tag/coordinate filters) so both functions share one definition of 'has tagged tiles'.
- Verification: Unit test with tileEntries containing only entries whose tag indexes are out of range: assert expandCompactSpriteSheetMetadata yields zero tiles and hasTaggedSpriteSheetTiles returns false.

<a id="rf-045"></a>

### RF-045: Fixture cannot simulate an unavailable 2D context

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** reliability

- Evidence: [tests/unit/decorativeOrientationCache.test.js:6–11](../../tests/unit/decorativeOrientationCache.test.js#L6) — `const canvas = { width: size, height: size, getContext: () => ctx, ctx }`.
- Risk: getContext ignores its argument and always returns a fully working context, so no test covers browsers where getContext returns null or throws (canvas exhaustion, hardened/private modes). The failure path of cache construction is therefore unexercised and its error type is unspecified.
- Refactor: Parameterize the fixture so createCanvas can return a canvas whose getContext yields null or throws, and assert the factory raises a single predictable error type before allocating further variants.
- Verification: Add a fixture variant returning getContext: () =&gt; null and assert the factory throws the documented error and stops allocating (createCanvas call count stays at 1).

<a id="rf-046"></a>

### RF-046: Byte-estimate assertion hardcodes default pixel size and RGBA factor

**Status:** Proposed · **Priority:** Medium · **Domain:** asset-loading-caches · **Type:** maintainability

- Evidence: [tests/unit/decorativeOrientationCache.test.js:17–19](../../tests/unit/decorativeOrientationCache.test.js#L17) — `expect(cache.estimatedBytes).toBe(16 * 64 * 64 * 4)`.
- Risk: The expected value duplicates implementation constants (default 64px tile, 4 bytes/pixel) inside the test. Changing the default tile size or the estimate formula breaks this test for reasons unrelated to caching behavior, and the estimate is never checked for a non-default pixelSize or angleCount.
- Refactor: Derive the expectation from the options actually passed to the factory (angleCount, pixelSize, bytes-per-pixel constant exported or declared once in the test) and add a case asserting estimatedBytes for a non-default pixelSize/angleCount combination.
- Verification: Change the default pixelSize in the cache and confirm only the option-derived assertions need updating; add a pixelSize: 32, angleCount: 32 case and confirm the estimate scales linearly.

<a id="rf-047"></a>

### RF-047: Phase and part durations are duplicated literals that can diverge

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** maintainability

- Evidence: [src/ui/bootProgress.js:104–117](../../src/ui/bootProgress.js#L104) — `{ id: 'sprites', expectedMs: 1950 },`.
- Risk: The frozen tables (assets 2050, present 1860) and the inline part values (1950/1840, 1860/470) are independent numbers. \`compute\` weights a phase by \`phase.expectedMs\` while \`phaseInner\` normalizes parts by the max part duration, so retuning one table without the other silently changes bar weighting and part progress.
- Refactor: Derive part expectations from the frozen tables (or derive the phase total from its parts) so a single source of truth drives both weighting and sub-part progress.
- Verification: Add a test asserting each phase's expectedMs equals the max/sum of its parts' expectedMs for both backend profiles.

<a id="rf-048"></a>

### RF-048: Backend selection is hardcoded, leaving the WebGL profile unreachable via the entry point

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** maintainability

- Evidence: [src/ui/bootProgress.js:318–331](../../src/ui/bootProgress.js#L318) — `activeBootProgress = createBootProgress(bootPhasesForBackend('webgpu'), {`.
- Risk: beginBootProgress always builds the WebGPU phase list; the 'webgl' branch of bootPhasesForBackend and applyWebGLProfile can only be reached by callers that construct the model themselves, so the two profiles can drift without the shipped path exercising either.
- Refactor: Accept the backend as a parameter (defaulting to the detected renderer) and pass it through, so both profiles are reachable from the public entry point.
- Verification: Test beginBootProgress('webgl') and assert the resulting model has no 'backend' phase and a non-smooth 'present' phase after applyWebGLProfile().

<a id="rf-049"></a>

### RF-049: Detail text and ARIA values only repaint when the integer percent changes

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** accessibility

- Evidence: [src/ui/bootProgress.js:361–379](../../src/ui/bootProgress.js#L361) — `if (whole === lastBootPaintPercent) return`.
- Risk: The early return gates every DOM write, including \`detail.textContent\`, \`root.dataset.phase\`, \`aria-valuenow\` and \`aria-valuetext\`. When the bar advances by less than one whole percent (near the completion cap, or during a long phase), a phase transition leaves the visible detail label and the assistive-tech value text stale until the next integer change.
- Refactor: Compare the phase id and detail string alongside the percent, and update label/ARIA attributes whenever either changes, independent of the width write.
- Verification: Test: sample at a fixed high progress, call start('map'), then paint again and assert the detail element text and aria-valuetext reflect the new phase.

<a id="rf-050"></a>

### RF-050: Boot waiters mutate the module-level progress instead of the captured instance

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/bootProgress.js:420–445](../../src/ui/bootProgress.js#L420) — `activeBootProgress?.finish(id)`.
- Risk: waitForBootPhase captures \`boot\` at entry but both the timeout callback and the rAF tick read the module-level \`activeBootProgress\`. If a new boot begins while a waiter is pending, the stale waiter force-finishes a phase on the new progress object, and the tick loop can exit against a different instance than the one it was created for.
- Refactor: Have the timer and tick closures operate only on the captured \`boot\` reference, and bail out when the module-level instance is no longer the same object.
- Verification: Unit test: create progress A, start waitForBootPhase('assets'), call beginBootProgress() to create B, fire the timeout, then assert B.isPhaseDone('assets') is false and A resolves.

<a id="rf-051"></a>

### RF-051: Phase timeout silently reports success for a stalled boot phase

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/bootProgress.js:423–439](../../src/ui/bootProgress.js#L423) — `activeBootProgress?.finish(id) resolve()`.
- Risk: On timeout the waiter marks the phase done and resolves normally, so callers cannot distinguish a completed phase from one that stalled for 20s; the loading screen then advances as if the phase succeeded.
- Refactor: Resolve with an explicit outcome (or reject/emit a diagnostic) when the timeout path fires, and let the caller decide whether to show an error state.
- Verification: Test with a phase never finished and a short timeout: assert the resolved value signals timeout and that no success-only side effects occur.

<a id="rf-052"></a>

### RF-052: role=status root declares aria-live=off with nested live region

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** accessibility

- Evidence: [src/ui/loadingScreen.js:50–65](../../src/ui/loadingScreen.js#L50) — `root.setAttribute('aria-live', 'off')`.
- Risk: The container is given role="status" (which implies polite live behaviour) while explicitly setting aria-live="off", and its descendant #loadingScreenDetail is separately aria-live="polite". Screen readers may announce nothing for phase changes or announce detail twice, and the progressbar has no initial aria-valuenow, so assistive tech users get no reliable boot status.
- Refactor: Pick one announcement strategy: keep a single polite live region for the detail text and drop the contradictory role/aria-live pair on the container, or make the container the only live region and remove the nested one.
- Verification: Manual/automated axe and screen-reader spot check confirming exactly one announcement per phase change and a valid progressbar state in both determinate and indeterminate modes.

<a id="rf-053"></a>

### RF-053: Digest interval survives a skipped hide due to session mismatch

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/loadingScreen.js:182–192](../../src/ui/loadingScreen.js#L182) — `if (sessionId != null && sessionId !== activeSession) return`.
- Risk: digestTimer is only cleared inside hideLoadingScreen after the session guard. performLoadingTask's finally block calls hideLoadingScreen(session) (line 222); if any other caller invokes showLoadingScreen and increments activeSession first, the guard returns early and the 100ms setInterval started at line 110 keeps running with its digestComponent attached to the DOM.
- Refactor: Clear digestTimer and detach digestComponent in a dedicated teardown helper invoked unconditionally (or on every showLoadingScreen), independent of the session guard.
- Verification: Test that calls showLoadingScreen, then runWithLoadingScreen, then showLoadingScreen again, and asserts window.setInterval/clearInterval call counts balance after the task settles.

<a id="rf-054"></a>

### RF-054: Module-level singleton state has no reset path for tests

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** testability

- Evidence: [src/ui/loadingScreen.js:185–192](../../src/ui/loadingScreen.js#L185) — `bootCompleted = true`.
- Risk: state, activeSession, bootCompleted, digestTimer and stopBootPaint are module-scoped and bootCompleted latches to true permanently after the first ready hide, so any test or later session observes different version text (line 103) and digest behaviour than a fresh boot; there is no exported reset to isolate cases.
- Refactor: Extract the mutable boot state into a factory or add an internal reset hook used by the test harness so each case starts from the initial state object.
- Verification: Two sequential tests asserting the rendered version string for a first boot versus a second boot produce identical output once state is reset between them.

<a id="rf-055"></a>

### RF-055: Full DOM re-query and attribute writes on every animation frame

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** performance

- Evidence: [src/ui/loadingScreen.js:232–243](../../src/ui/loadingScreen.js#L232) — `frame = requestAnimationFrame(tick)`.
- Risk: Each boot frame calls updateLoadingScreen -&gt; render(), which performs seven getElementById lookups, classList toggles, setAttribute/removeAttribute calls, a querySelector for the digest panel, and a style.width write even when phase, detail and progress are unchanged, adding avoidable layout/style work during startup.
- Refactor: Cache element references once in ensureRoot() and skip writes when the computed phase, detail, and rounded percentage are unchanged from the previous render.
- Verification: Measure render() invocation count and DOM write count over a 2-second simulated boot with repeated identical progress samples; assert writes drop to near zero for unchanged frames.

<a id="rf-056"></a>

### RF-056: Clip name lists duplicated across two modules

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** maintainability

- Evidence: [src/ui/milestoneAudioMode.js:10–14](../../src/ui/milestoneAudioMode.js#L10) — `const EMBEDDED_AUDIO_ONLY_CLIPS = Object.freeze(['first_factory', 'radar_station', 'ten_buildings', 'harvester_unlocked', 'recovery_tank_unlocked', 'heavy_tank_unlocked'])`.
- Risk: The same six clip identifiers are also keys of MILESTONE_VIDEO_CROPS in src/ui/milestoneVideoCrop.js (lines 49-56). Adding a milestone clip requires editing two unrelated frozen lists with no shared source, and nothing detects drift. The \`.mp4\` suffix stripping is likewise reimplemented here (line 23) and in milestoneBaseFromVideo (milestoneVideoCrop.js line 75).
- Refactor: Move clip identity into one module that exports both the crop table and the audio-mode flag per clip, and export a single filename-normalization helper used by both.
- Verification: Add a test that iterates MILESTONE_VIDEO_CROPS keys and asserts each clip's audio mode resolves without falling through to the default branch.

<a id="rf-057"></a>

### RF-057: Audio mode result carries constant fields duplicated at call sites

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** maintainability

- Evidence: [src/ui/milestoneAudioMode.js:41–48](../../src/ui/milestoneAudioMode.js#L41) — `useEmbeddedAudio: true, muteVideo: false`.
- Risk: resolveMilestoneAudioMode returns two fields that never vary with its input, and playMilestoneVideoWithAudioPolicy hardcodes the same two literals again in both of its return objects (lines 101-106 and 111-116). A reader cannot tell whether these are policy decisions or leftovers, and any future change must be made in three places.
- Refactor: Reduce the mode object to the single value that actually varies, or derive the result fields from it in one place instead of restating literals in each return path.
- Verification: Grep for \`useEmbeddedAudio\` and \`muteVideo\` literals; confirm each appears in exactly one module and add a test asserting the mode object shape.

<a id="rf-058"></a>

### RF-058: Muted autoplay retry rejection is unhandled

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/milestoneAudioMode.js:107–117](../../src/ui/milestoneAudioMode.js#L107) — `applyMilestoneVideoAudioState(video, true, 0) await play(video)`.
- Risk: The fallback play() inside the catch block is not wrapped, so a second rejection escapes as a raw error with no blockedByAutoplay/playingMuted signal, while the element has already been left muted. Callers cannot distinguish 'blocked twice' from other failures and cannot know the element state.
- Refactor: Wrap the retry so both outcomes return the same result shape, including a distinct flag for a failed muted retry, and document the element state each branch leaves behind.
- Verification: Test with a playImpl that rejects with NotAllowedError on the first call and rejects again on the second; assert a resolved result object is returned and the mute state is reported.

<a id="rf-059"></a>

### RF-059: Portrait collapsed placement omits var() fallbacks

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/milestoneVideoPresentation.js:33–34](../../src/ui/milestoneVideoPresentation.js#L33) — `'calc(var(--safe-area-bottom) + var(--mobile-action-size) + 24px)'`.
- Risk: If --safe-area-bottom or --mobile-action-size is not defined, the whole calc() is invalid at computed-value time and \`bottom\` falls back to auto, so the collapsed clip is not anchored. The condensed constant at lines 30-31 does supply fallbacks, so the two placements behave differently under the same missing-variable condition.
- Refactor: Give both custom properties explicit fallback lengths in the collapsed constant, matching the pattern already used for the condensed top value, and keep both placement strings in one shared helper.
- Verification: Render the collapsed portrait overlay with --safe-area-bottom and --mobile-action-size removed and assert the computed \`bottom\` is a resolved pixel value, not auto.

<a id="rf-060"></a>

### RF-060: Reduced-motion check fails open

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** accessibility

- Evidence: [src/ui/milestoneVideoPresentation.js:96–103](../../src/ui/milestoneVideoPresentation.js#L96) — `if (!win || typeof win.matchMedia !== 'function') return true`.
- Risk: When matchMedia is absent or throws, the function reports motion as enabled, so the signal-acquire glitch animation runs for users whose environment cannot report the preference. The failure direction is the unsafe one for motion sensitivity.
- Refactor: Invert the default so an unavailable or throwing matchMedia yields motion disabled, and let callers opt back in explicitly.
- Verification: Unit test with a stub window whose matchMedia throws and with matchMedia undefined; both must return false.

<a id="rf-061"></a>

### RF-061: flattenNotes hardcodes category keys instead of deriving from RELEASE_CATEGORIES

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** maintainability

- Evidence: [src/ui/releaseDigest.js:47–53](../../src/ui/releaseDigest.js#L47) — `const flattened = { version: '0.0.0', features: [], improvements: [], bugfixes: [] }`.
- Risk: The accumulator literal lists the three categories explicitly while the loop iterates RELEASE_CATEGORIES (line 49). If a category is added to RELEASE_CATEGORIES, its notes are iterated but appended into a missing bucket, so the boot delta silently omits them with no error.
- Refactor: Build the empty accumulator from RELEASE_CATEGORIES (e.g. reduce over the exported list) so the shape and the iteration can never drift apart.
- Verification: Test flattenNotes with a temporarily extended RELEASE_CATEGORIES list (or a fixture entry containing an extra category) and assert every category's notes appear in the flattened result.

<a id="rf-062"></a>

### RF-062: createReleaseDigest returns an inconsistent component contract

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/releaseDigest.js:126–131](../../src/ui/releaseDigest.js#L126) — `return { root, update() {} }`.
- Risk: The historyUnavailable branch returns { root, update() {} } (line 130), the compact branch returns { root, update } (line 154), and the full branch returns { root } only (line 171). A caller that drives highlights by calling update() on a non-compact digest gets 'update is not a function', and the failure depends on which digest/flag combination was passed.
- Refactor: Always return the same shape (root plus a no-op update when the surface is static) so callers can rely on one component interface.
- Verification: Test that createReleaseDigest returns an object with a callable update for compact, full, and historyUnavailable digests, and that calling update(0) is a no-op on the static variants.

<a id="rf-063"></a>

### RF-063: Category labels and repeated UI copy are duplicated across modules

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** maintainability

- Evidence: [src/ui/releaseNotes.js:6–10](../../src/ui/releaseNotes.js#L6) — `const CATEGORY_LABELS = {`.
- Risk: The same three labels are hardcoded a second time as an inline object literal in src/ui/releaseDigest.js line 159, and the strings 'Previous Dev deployment details unavailable.' (releaseDigest.js:128, releaseNotes.js:107) and 'This deployment has no recorded categorized change details.' (releaseNotes.js:49, 89) each appear twice. Adding or rewording a category or message requires editing several places and can silently diverge between the digest and the archive/index.
- Refactor: Export a single category-label map and shared message constants from the release data module and import them in both UI files.
- Verification: Grep for the literal strings and label keys to confirm one definition each; add a test asserting the digest heading and the index link label for each category are identical.

<a id="rf-064"></a>

### RF-064: Release index conveys entry category only through a data attribute

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** accessibility

- Evidence: [src/ui/releaseNotes.js:92–102](../../src/ui/releaseNotes.js#L92) — `link.dataset.category = CATEGORY_LABELS[category]`.
- Risk: In createReleaseIndex the link text is only the change description; the category is attached as dataset.category, which assistive technology does not announce. A screen-reader user moving through the index list hears undifferentiated change sentences with no indication of whether an item is a new feature, improvement, or bugfix.
- Refactor: Include the category in the accessible name (visible text or an sr-only span / aria-label) rather than relying on a styling-only data attribute.
- Verification: Accessibility-tree snapshot or axe check of the index panel confirming each entry link's accessible name contains its category label.

<a id="rf-065"></a>

### RF-065: initReleaseNotes assumes optional DOM nodes exist before use

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/releaseNotes.js:132–132](../../src/ui/releaseNotes.js#L132) — `modal.querySelector('[role="tablist"]').append(tab)`.
- Risk: Only modal and openButton are null-checked (line 118). The tablist lookup (132), the close control (203), and indexPanel/releasesPanel (178-179, 212) are dereferenced directly, so a page variant missing any of these throws during init and leaves the modal permanently marked dataset.bound = 'true' (line 119), blocking any later re-initialization.
- Refactor: Resolve all required child elements up front, bail out (without setting the bound flag) when one is absent, and guard the lazy panel appends.
- Verification: Render the modal markup with the tablist, close button, and index panel removed in a DOM test; assert initReleaseNotes returns without throwing and that a second call after restoring the markup still binds.

<a id="rf-066"></a>

### RF-066: Iframe load flag set before load completes

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/userDocs.js:28–51](../../src/ui/userDocs.js#L28) — `iframe.dataset.loaded = 'true'`.
- Risk: The flag is written immediately after attaching the 'load' listener, so if the first navigation fails or is aborted the listener never runs and every later open is skipped by the guard, leaving the release digest permanently un-injected for the session.
- Refactor: Set the loaded flag only after a successful load inside the handler, or reset it on error/timeout so a later open can rebind.
- Verification: jsdom test that stubs a failing first iframe load, then reopens the modal and asserts the digest injection path is attempted again.

<a id="rf-067"></a>

### RF-067: Duplicated same-origin link interception with divergent rules

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** maintainability

- Evidence: [src/ui/userDocs.js:81–90](../../src/ui/userDocs.js#L81) — `if (link.target !== '_blank' && !url.pathname.startsWith('/docs/')) return`.
- Risk: The document-level interceptor repeats the anchor lookup, origin comparison and root-path check already implemented for the iframe document at lines 36-42, but adds extra target and '/docs/' conditions, so the two navigation policies can drift apart unnoticed.
- Refactor: Extract one shared link-classification helper used by both the iframe and document handlers, with the extra conditions passed as options.
- Verification: Unit tests over the shared helper covering same-origin, cross-origin, root, '/docs/' and target='_blank' cases, asserted from both call sites.

<a id="rf-068"></a>

### RF-068: Global keydown capture swallows all keys while modal is open

**Status:** Proposed · **Priority:** Medium · **Domain:** boot-and-release-presentation · **Type:** accessibility

- Evidence: [src/ui/userDocs.js:101–105](../../src/ui/userDocs.js#L101) — `event.stopImmediatePropagation()`.
- Risk: Any keydown anywhere in the document is stopped in the capture phase whenever the modal is not hidden, so unrelated components and assistive-technology key handling receive no events, and nothing confines focus to the dialog while it is open.
- Refactor: Scope the handler to events originating inside the modal (or check modal.contains(document.activeElement)) and add explicit focus containment for the open dialog.
- Verification: jsdom test dispatching keydown on an element outside the modal while it is open, asserting other registered keydown listeners still fire, plus a Tab-cycle check inside the dialog.

<a id="rf-069"></a>

### RF-069: Newline-joined variant list collapses in table cell

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** accessibility

- Evidence: [src/ui/graphicsTunerReport.js:40–41](../../src/ui/graphicsTunerReport.js#L40) — `const measurements = variants.map(variant => ʼ${formatGraphicsValue(variant.value)} · ${describeMetrics(variant)}ʼ).join('\n')`.
- Risk: The joined string is assigned via textContent, and HTML collapses whitespace, so multiple measured variants render as one run-on line with no visual or programmatic separation for sighted and assistive-technology users.
- Refactor: Build one element (or list item) per variant inside the cell instead of relying on newline characters in text.
- Verification: Render a report with a multi-variant ranking and assert the cell contains one child element per variant and that computed white-space does not depend on literal newlines.

<a id="rf-070"></a>

### RF-070: Capture-phase Escape handler stops all other keydown listeners

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/graphicsTunerSettings.js:60–64](../../src/ui/graphicsTunerSettings.js#L60) — `event.stopImmediatePropagation()`.
- Risk: The document-level capture listener suppresses every other keydown handler app-wide whenever a graphics tip is open, so Escape handling in modals, dialogs, or the benchmark UI is silently skipped while activeInfo is set.
- Refactor: Drop stopImmediatePropagation and instead scope dismissal to the active tip (or use a non-capture listener on the tip/button), leaving global key routing untouched.
- Verification: Test that with a tip pinned, pressing Escape both hides the tip and still triggers an unrelated document keydown handler registered afterwards.

<a id="rf-071"></a>

### RF-071: Unthrottled scroll handler forces layout via elementFromPoint

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** performance

- Evidence: [src/ui/graphicsTunerSettings.js:65–71](../../src/ui/graphicsTunerSettings.js#L65) — `const visible = activeInfo.contains(document.elementFromPoint(left + width / 2, top + height / 2))`.
- Risk: A capture-phase document scroll listener calls getBoundingClientRect and document.elementFromPoint on every scroll event, forcing synchronous layout repeatedly during scrolling while a tip is open.
- Refactor: Coalesce the reposition check into a single requestAnimationFrame per scroll burst, or reposition on rAF only while the tip is pinned.
- Verification: Profile forced-reflow counts during a scripted scroll with a tip open, before and after the change.

<a id="rf-072"></a>

### RF-072: Rollback path can throw and mask the original failure

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/graphicsTunerSettings.js:144–150](../../src/ui/graphicsTunerSettings.js#L144) — `setGraphicsTunerOptions(previous, { persist: false, notify: false })`.
- Risk: Inside the catch block, prepareDensity() and publishPreparedRuntimeMap() are awaited without protection; if either rejects, the original error is replaced and the caller sees a failure whose cause is unrelated to the initial apply error, while settings may already be reverted.
- Refactor: Wrap the recovery steps so their failures are recorded (or aggregated) and always rethrow the original error, keeping rollback best-effort and observable.
- Verification: Test applyGraphicsTunerSettings with a density change where the first prepare fails and the recovery prepare also fails, asserting the thrown error is the original one.

<a id="rf-073"></a>

### RF-073: crypto.randomUUID used without secure-context fallback

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/notificationHistory.js:74–74](../../src/ui/notificationHistory.js#L74) — `notificationRefs.set(key, 'n' + globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 24))`.
- Risk: crypto.randomUUID is only defined in secure contexts and modern engines; on an http origin or older browser this line throws a TypeError inside projectOwnNotifications, so the whole notification projection fails instead of degrading.
- Refactor: Feature-detect the generator once at module load and fall back to a monotonic counter-based reference id, keeping the same 'n' + token shape.
- Verification: Call projectOwnNotifications with globalThis.crypto.randomUUID stubbed as undefined and assert it returns rows with stable, unique refs and does not throw.

<a id="rf-074"></a>

### RF-074: Non-configurable window projections cannot be reinstalled

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** testability

- Evidence: [src/ui/notificationHistory.js:98–104](../../src/ui/notificationHistory.js#L98) — `configurable: false, value: () => projectOwnRepairs(page.gameState, page.__CFB_SUPERVISED_READ_CONSENT__)`.
- Risk: The guard only checks __CFB_OWN_NOTIFICATIONS__, while __CFB_OWN_REPAIRS__ and __CFB_OWN_TERMINAL_RECEIPT__ are defined as non-configurable. Any partial or repeated initialization (test harness, module re-evaluation) throws an uncaught 'Cannot redefine property' TypeError, and the whole module keeps mutable singleton state (notificationLog, panelEl, badgeEl) with no reset or teardown export.
- Refactor: Define the projections with configurable: true (or guard each name individually), and export a reset/dispose helper that clears the log, unread count, refs and removes the appended panel and badge.
- Verification: Call initNotificationHistory twice in a fresh jsdom document and assert no throw and exactly one #notificationHistoryBadge / #notificationHistoryPanel element exists.

<a id="rf-075"></a>

### RF-075: Unread count invisible to assistive technology

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** accessibility

- Evidence: [src/ui/notificationHistory.js:151–158](../../src/ui/notificationHistory.js#L151) — `<span class="notif-badge__count" aria-hidden="true">0</span>`.
- Risk: The badge's accessible name is the static 'Notification history' and the count element is aria-hidden, so updateBadge (lines 217-224) changes only visual text; screen reader users never learn how many notifications are unread.
- Refactor: Include the unread count in the badge's accessible name (or expose a polite status region) and update it from updateBadge alongside the visual text.
- Verification: Accessibility snapshot of #notificationHistoryBadge after three pushes with the panel closed; assert the accessible name contains the unread count.

<a id="rf-076"></a>

### RF-076: Whole list re-rendered and listeners reattached on every notification

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** performance

- Evidence: [src/ui/notificationHistory.js:181–208](../../src/ui/notificationHistory.js#L181) — `list.innerHTML = entries`.
- Risk: pushNotification calls renderList for each new message while the panel is open (line 249). With MAX_HISTORY = 100 this rebuilds up to 100 rows, creates a detached div per escapeHtml call, and re-binds click/keydown/keyup handlers on every push, so cost grows linearly with history size on a hot path.
- Refactor: Render rows incrementally (prepend one node per notification, drop nodes past MAX_HISTORY) and bind activation handlers once per row via delegation on the list container.
- Verification: Benchmark 100 pushNotification calls with the panel open and count list child-node replacements / handler bindings; assert it stays constant per push rather than proportional to history length.

<a id="rf-077"></a>

### RF-077: Profiler table is fully rebuilt every 250 ms with no hidden-tab pause

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** performance

- Evidence: [src/ui/performanceDialog.js:60–64](../../src/ui/performanceDialog.js#L60) — `this.intervalId = setInterval(() => this.render(), REFRESH_INTERVAL_MS)`.
- Risk: render() discards and recreates the whole table (lines 106-136) four times per second, and the interval keeps firing while the tab is backgrounded, adding continuous DOM churn and GC pressure on top of the workload being measured.
- Refactor: Reuse existing rows/cells and update textContent in place, and pause the interval on document visibilitychange (or when the container is not visible).
- Verification: Measure long-task/animation-frame counts over 10 s with the dialog open, before and after; add a test asserting the interval is cleared when the document becomes hidden.

<a id="rf-078"></a>

### RF-078: Performance dialog singleton is bound once at import time

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/performanceDialog.js:140–140](../../src/ui/performanceDialog.js#L140) — `export const performanceDialog = new PerformanceDialog()`.
- Risk: The constructor resolves #performanceDialog immediately and returns early when it is absent (line 17), leaving container null forever; every method then no-ops, so the dialog is silently inert with no re-initialization path if the module is imported before that element exists.
- Refactor: Export a factory or lazy init function that resolves the container on first toggle, and keep the eager instance only as an optional convenience.
- Verification: Test that constructing before the container exists and then inserting the element and calling toggle() still renders and starts the refresh interval.

<a id="rf-079"></a>

### RF-079: Route waypoint fields parse control.value without validation

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipeForm.js:15–34](../../src/ui/policies/swipeForm.js#L15) — `const points = control.value.split(';').map(pair => pair.split(',').map(Number))`.
- Risk: Malformed or empty route strings yield NaN coordinates (Number('abc')) or a single [0,0] point for an empty value, which propagate into numberField bounds via Math.max(NaN, ...) (line 26); additionally \`resized.at(-1)\` on line 21 is undefined when the requested count is 0, so spreading it throws a TypeError.
- Refactor: Parse and validate the route string once (filter non-finite pairs, reject empty input), clamp the waypoint count to at least 1, and guard the resize branch when the source array is empty.
- Verification: Unit tests for routeFields with values '', 'abc', '1,2;', and an apply({value: 0}) call; assert no NaN bounds and no thrown error.

<a id="rf-080"></a>

### RF-080: Programmatic value writes dispatch inconsistent event types

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipeForm.js:37–41](../../src/ui/policies/swipeForm.js#L37) — `control.dispatchEvent(new Event(control.type === 'text' && !control.dataset.swipeRoute ? 'input' : 'change', { bubbles: true }))`.
- Risk: Only text inputs emit 'input'; number, select, checkbox and radio writes emit only 'change', so any listener bound to 'input' (the usual pattern for live validation and derived-state updates) does not run for those controls after a swipe applies a value.
- Refactor: Dispatch 'input' followed by 'change' for every programmatic write (or emit both consistently) so downstream listeners behave the same for typed and swipe-driven edits.
- Verification: Test harness attaching both 'input' and 'change' listeners to a number and a select control; assert both fire once per applyControlValue call.

<a id="rf-081"></a>

### RF-081: swipeControls mutates the DOM and derives identity from label text

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** maintainability

- Evidence: [src/ui/policies/swipeForm.js:43–57](../../src/ui/policies/swipeForm.js#L43) — `const keyBase = JSON.stringify([stateId, rule, label, action])`.
- Risk: A query function writes \`control.dataset.swipeKey\` into the document, and keys are built from visible label text plus document order, so any label edit, reordering, or locale change renumbers keys; since keys are used as stage/field identity (explicitStart, startAlias, nextByStage caching), stale keys silently break resume-at-field behavior.
- Refactor: Separate the pure enumeration from the DOM write, and derive keys from stable identifiers (data attributes or a per-form id counter) rather than rendered label text.
- Verification: Test that renaming a control's label or swapping two controls' order yields unchanged keys for the remaining controls, and that swipeControls leaves the DOM unmodified.

<a id="rf-082"></a>

### RF-082: Non-optional DOM lookups can throw during field building

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipeForm.js:78–94](../../src/ui/policies/swipeForm.js#L78) — `choices.push({ ...NEXT, label: ʼContinue to ${nextState.control.closest('[data-swipe-state]').dataset.swipeStateName}ʼ })`.
- Risk: Line 47 reads the same ancestor with optional chaining, implying it can be missing, yet lines 78, 89 and 91 dereference \`closest(...)\` and \`querySelector(...)\` results directly; a control outside \`[data-swipe-state]\`, or an IF rule without \`.policy-cond__not input\`, aborts the whole swipeFields call with a TypeError.
- Refactor: Use optional chaining with a fallback label/skip for these lookups, or validate the expected DOM shape once and return a descriptive error instead of throwing deep inside the loop.
- Verification: Unit test with a form containing an add-rule control not wrapped in [data-swipe-state] and an IF rule lacking the negation input; assert swipeFields returns fields (or a typed error) rather than throwing.

<a id="rf-083"></a>

### RF-083: Duplicated scrim rules across phone and coarse-pointer blocks

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** maintainability

- Evidence: [src/ui/policies/swipePicker.css:17–41](../../src/ui/policies/swipePicker.css#L17) — `.automation-phone .policy-editor::after { background: #101923bb; opacity: 0; transition: opacity 1s ease-in-out; }`.
- Risk: Lines 22-30 and 35-40 declare identical \`background\`, \`opacity\`, \`transition\` and \`backdrop-filter\` values for two different selectors, so any scrim tweak must be made twice and the two paths can silently drift.
- Refactor: Extract the shared scrim declarations into a single selector list (or a custom-property/mixin block) referenced by both the \`.automation-phone\` and \`(pointer: coarse)\` cases.
- Verification: Visual diff of the scrim before/after refactor at both breakpoints, plus a grep confirming \`#101923bb\` appears once.

<a id="rf-084"></a>

### RF-084: Scrim depends entirely on :has() with no fallback

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipePicker.css:28–40](../../src/ui/policies/swipePicker.css#L28) — `.automation-phone .policy-editor:has(> .swipe-picker)::after { opacity: 1; }`.
- Risk: The only rules that raise the scrim opacity are \`:has()\` selectors (also lines 13, 18, 34, 40). In a browser without \`:has()\` support the base rule keeps \`opacity: 0\` and \`backdrop-filter: none\`, so the picker renders over an unscrimmed editor with no visual separation, and the failure is silent.
- Refactor: Add a class-based fallback (e.g. a state class toggled on \`.policy-editor\` when the picker mounts) that carries the same opacity/backdrop declarations, keeping \`:has()\` as a progressive enhancement.
- Verification: Disable \`:has()\` support (or use a build-time selector check) and assert the scrim reaches opacity 1 while the picker is open; also assert it returns to 0 after close.

<a id="rf-085"></a>

### RF-085: makePanel called with inconsistent arguments in two paths

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipePicker.js:216–217](../../src/ui/policies/swipePicker.js#L216) — `replace(pending?.panel || makePanel(next, side, Boolean(history.length)), focus)`.
- Risk: The preview path builds panels as \`makePanel(next, side, hasHistory, selectedRow(active))\` (line 184) with \`hasHistory = !choice.back || history.length &gt; 1\` (line 183), while the confirm path passes only three arguments and a different history flag. When no preview exists, the committed panel is constructed with different selection/back-state inputs than the one the user just saw.
- Refactor: Route both call sites through one helper that derives the side, history flag and selected row from a single source, so preview and committed panels are built identically.
- Verification: Unit test comparing the panel descriptor produced by the dwell-preview path and the confirm path for the same stage/history state; assert identical selected row and back affordance.

<a id="rf-086"></a>

### RF-086: Arrow keys swallowed before panel containment check

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** accessibility

- Evidence: [src/ui/policies/swipePicker.js:423–428](../../src/ui/policies/swipePicker.js#L423) — `if (event.key.startsWith('Arrow')) { event.stopPropagation() event.preventDefault() } if (!active.panel.contains(event.target)) return`.
- Risk: preventDefault/stopPropagation run for every Arrow keydown that bubbles to \`layer\`, before the code verifies the event target is inside \`active.panel\`. Arrow keys therefore stop working for any other focusable descendant of the layer (summary region, status area, any embedded control), and \`event.key.startsWith\` also assumes \`key\` is always a string.
- Refactor: Move the containment guard above the Arrow-key interception, and guard the key read (e.g. only act when \`typeof event.key === 'string'\`).
- Verification: Keyboard test: focus a non-panel control inside the layer and press ArrowUp/ArrowDown; assert the default action still occurs and the event reaches outer handlers, while arrow navigation inside the panel still works.

<a id="rf-087"></a>

### RF-087: Summary text is reconstructed by scraping rendered DOM

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** maintainability

- Evidence: [src/ui/policies/swipeSummary.js:5–5](../../src/ui/policies/swipeSummary.js#L5) — `const label = control => control?.selectedOptions?.[0]?.textContent.replace(/^🔒 | — needs .+$/g, '') || control?.value || ''`.
- Risk: Sentence generation depends on CSS class names and on stripping presentation text (lock emoji, "— needs …" suffix) out of option labels. Any change to option text, icons, or class names silently changes or corrupts the summary, and the mapping is duplicated from the policy model already available as \`policy\`/\`form\`.
- Refactor: Derive the summary from the policy/form data model and keep DOM lookups only for focus/edit keys, removing the label-stripping regex and class-name coupling.
- Verification: Snapshot tests of generated sentences that stay green after renaming option labels or toggling the lock indicator, plus a grep confirming no \`— needs\` string literal remains in UI code.

<a id="rf-088"></a>

### RF-088: conditionParts called with a possibly-null root element

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipeSummary.js:112–112](../../src/ui/policies/swipeSummary.js#L112) — `conditionParts(rule.until, block.querySelector('.policy-rule__until .policy-cond'))`.
- Risk: The selector result is passed straight into \`conditionParts\`, whose first statement is \`root.querySelectorAll('.policy-cond__row')\` (line 22). When a rule has \`until\` but the until-condition block is not rendered, this throws instead of degrading.
- Refactor: Resolve the root once, and return an empty part list (or a placeholder) when the element is missing, rather than passing null into the traversal helper.
- Verification: Test rendering a rule with \`until\` set while the \`.policy-rule__until .policy-cond\` node is removed from the fixture DOM; expect no throw and a sentence without the until clause.

<a id="rf-089"></a>

### RF-089: Summary replacement has no live-region announcement

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** accessibility

- Evidence: [src/ui/policies/swipeSummary.js:120–121](../../src/ui/policies/swipeSummary.js#L120) — `container.replaceChildren(...sentences)`.
- Risk: The summary is rebuilt by wholesale child replacement with no \`aria-live\`/\`role="status"\` on the container and no accessible name, so assistive technology users get no notification that the plain-language summary changed after an edit.
- Refactor: Mark the container as a polite live region (or status role) with a visible heading/label, and keep the existing scroll restoration behaviour.
- Verification: Automated axe check on the container plus a manual screen-reader pass confirming the new summary is announced after editing a condition.

<a id="rf-090"></a>

### RF-090: Long-press tracker silently replaces an in-flight press and cancel() returns nothing

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/radialMenu/longPressTracker.js:13–53](../../src/ui/radialMenu/longPressTracker.js#L13) — `cancel() { state = null }`.
- Risk: \`pointerDown\` overwrites \`state\` unconditionally, so a second pointer (multi-touch) discards the first press and the first pointer's \`pointerUp\` then resolves the second press's snapshot. \`cancel()\` returns \`undefined\` while every other method returns an \`{action}\` object, so callers cannot branch on cancellation the same way.
- Refactor: Reject or explicitly reset an existing press on a new \`pointerDown\`, and give \`cancel()\` the same \`{action: 'cancel'}\` return shape as the other methods.
- Verification: Unit-test a two-pointer sequence (down, down, up) and assert only one \`release\`/\`short\` is emitted; assert \`cancel()\` returns an action object.

<a id="rf-091"></a>

### RF-091: Radial menu buttons are pointer-inert with no keyboard focus styling

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** accessibility

- Evidence: [src/ui/radialMenu/radialMenu.css:17–36](../../src/ui/radialMenu/radialMenu.css#L17) — `pointer-events: none;`.
- Risk: The container sets \`pointer-events: none\` (line 6) and each \`.radial-menu__button\` also sets \`pointer-events: none\` (line 30), so all interaction is routed through the container. The stylesheet defines no \`:focus\`/\`:focus-visible\` treatment for the buttons, so there is no visible keyboard focus indicator for menu items in this component's CSS.
- Refactor: Add an explicit \`:focus-visible\` outline rule for \`.radial-menu__button\` alongside the existing highlight style, and document that activation is container-driven.
- Verification: Open the menu and tab through items, asserting a visible focus ring is computed on the focused button; add a style test for the \`:focus-visible\` selector.

<a id="rf-092"></a>

### RF-092: Conflicting duplicate radial button rules leave dead declarations

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** maintainability

- Evidence: [src/ui/radialMenu/radialMenu.css:112–127](../../src/ui/radialMenu/radialMenu.css#L112) — `.radial-menu__button.is-highlighted {`.
- Risk: \`.radial-menu__button\` is redeclared at 112-116 after the main block at 17-36, \`.has-text\` background is overridden at 118-120 after 92-97, and \`.is-highlighted\` is declared twice with different values (\`border-color: #ffffff\` at 69 vs \`#baf9e7\` at 125). The earlier declarations are unreachable, so edits to the first copies have no visible effect.
- Refactor: Fold the later overrides into the original rule blocks so each selector and property has one authoritative declaration.
- Verification: Run a CSS duplicate-declaration lint over the file and confirm zero conflicts; visually compare highlighted and text-button states before/after.

<a id="rf-093"></a>

### RF-093: Debug flag frozen at module load

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/utils/debugLogger.js:23–24](../../src/utils/debugLogger.js#L23) — `const DEBUG_ENABLED = isDebugEnabled()`.
- Risk: The flag is captured once when the module is first evaluated, so adding \`?debug\` later (SPA navigation, hash/query rewrite, or a test that sets the URL after import) never enables logging, and \`logger.isEnabled()\` reports a stale value.
- Refactor: Evaluate the query parameter lazily per call (optionally memoised with an explicit reset hook) so the reported state matches the current URL.
- Verification: Test that imports the module, then changes \`window.location.search\` to include \`debug\`, and asserts \`logger.isEnabled()\` and \`logger()\` output reflect the new state.

<a id="rf-094"></a>

### RF-094: Duplicate portrait media blocks and !important-heavy notification overrides

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** maintainability

- Evidence: [styles/notificationHistory.css:265–293](../../styles/notificationHistory.css#L265) — `body.mobile-portrait .notification {`.
- Risk: The identical query \`@media (orientation: portrait) and (max-width: 900px)\` appears twice (265 and 295), and \`body.mobile-portrait .notification\` is declared twice (266 and 283). Nearly every declaration in the first block carries \`!important\`, so any future non-important override from another stylesheet cannot win, and the two same-selector blocks are easy to edit inconsistently.
- Refactor: Merge the two media blocks and the two same-selector rules into one, and replace blanket \`!important\` with a single higher-specificity selector or a dedicated modifier class.
- Verification: Confirm one media block and one rule per selector; snapshot-compare rendered notification geometry in portrait before and after the merge.

<a id="rf-095"></a>

### RF-095: Unconditional landscape rule makes the matching media query dead code

**Status:** Proposed · **Priority:** Medium · **Domain:** general-diagnostics-and-forms · **Type:** maintainability

- Evidence: [styles/notificationHistory.css:306–320](../../styles/notificationHistory.css#L306) — `@media (orientation: landscape) and (max-width: 900px) {`.
- Risk: The \`@media (orientation: landscape) and (max-width: 900px)\` block (306-312) declares exactly the same three properties as the unconditional \`body.mobile-landscape .notif-badge\` rule (316-320), which the comment says intentionally covers wider viewports. The media query can never change the outcome, so it is dead code that will silently drift from the live rule.
- Refactor: Delete the redundant media-query block and keep one documented rule for the mobile-landscape badge placement.
- Verification: Grep for \`.notif-badge\` placement rules and confirm a single source; visually verify badge position at landscape widths above and below 900px.

<a id="rf-096"></a>

### RF-096: SQLite store cannot be tested without touching the real filesystem

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** testability

- Evidence: [scripts/lib/resumableSqliteStore.mjs:18–29](../../scripts/lib/resumableSqliteStore.mjs#L18) — `const db = new DatabaseSync(path)`.
- Risk: The factory performs \`mkdirSync\`, file creation, permission assertions and \`new DatabaseSync(path)\` at construction time with no injection point for the database handle, so unit tests of \`allowCreate\`, \`getWithMetadata\` and \`setJSON\` must create real directories and files and depend on POSIX mode/uid semantics from \`assertPrivate\`.
- Refactor: Accept an optional pre-opened database (or a factory function) in the options object, keeping the current filesystem setup as the default path, so quota and fencing logic can be exercised against an in-memory database.
- Verification: Add a test that constructs the store with an injected in-memory \`DatabaseSync\` and asserts quota reset after WINDOW and \`onlyIfMatch\` fencing behaviour without any filesystem access.

<a id="rf-097"></a>

### RF-097: Malformed ICE configuration silently becomes an empty server list

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/iceSummary.js:15–23](../../src/network/iceSummary.js#L15) — `} catch { return [] }`.
- Risk: A JSON syntax error in the configured value is swallowed and parseIceServersConfig returns [], indistinguishable from 'no servers configured'. Callers then build a peer connection with no TURN servers and the failure surfaces only as a generic connection timeout, with no indication that the config was unreadable.
- Refactor: Return a structured result carrying a parse-error flag (or emit a warning through an injected logger) so callers can surface a configuration problem instead of proceeding silently.
- Verification: Unit test passing a truncated JSON string and asserting the returned diagnostics report a parse failure, plus a test that a valid config still yields the normalized server list.

<a id="rf-098"></a>

### RF-098: Invite short codes default to non-cryptographic randomness

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** security

- Evidence: [src/network/inviteCodes.js:19–25](../../src/network/inviteCodes.js#L19) — `export function generateShortCode(random = Math.random) {`.
- Risk: Codes that gate party access are produced from Math.random by default (also the default in allocateShortCode line 52 and issueStoredInviteCode line 80). Math.random is not a cryptographically secure source, so issued codes are predictable from observed output rather than from the 31^6 search space the design implies.
- Refactor: Default the random source to the platform CSPRNG (crypto.getRandomValues / crypto.randomBytes) with Math.random only as an explicit fallback, and keep the injectable parameter for tests.
- Verification: Unit test that stubs globalThis.crypto and asserts the default generator consumes it; add a chi-square/uniformity check over generated codes and assert no code contains a character outside SHORT_CODE_ALPHABET.

<a id="rf-099"></a>

### RF-099: Invite code allocation is check-then-set without atomicity

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/inviteCodes.js:95–110](../../src/network/inviteCodes.js#L95) — `shortCode = await allocateShortCode(async(candidate) => {`.
- Risk: allocateShortCode only reads storage.getCode to test availability, and the winning record is written later by storage.setCode (line 109). Two concurrent issueStoredInviteCode calls can both observe the same candidate as free and both write it, so one party's stored code is overwritten while its party index entry (line 110) still points at the shared code.
- Refactor: Make allocation atomic in the storage layer (conditional/unique write that fails on collision) and retry on conflict, or re-read the key after writing and regenerate if it no longer matches.
- Verification: Concurrency test using a storage double whose getCode is delayed, issuing two codes in parallel, and asserting the two returned records have different shortCode values and that getCode of each resolves to its own partyId.

<a id="rf-100"></a>

### RF-100: Debug response fields are enabled by default when CONTEXT is unset

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** security

- Evidence: [src/network/multiplayerStats.js:204–210](../../src/network/multiplayerStats.js#L204) — `return deployContext(env) !== 'production'`.
- Risk: Any deployment that does not set CONTEXT (or sets it to an unexpected value) is treated as non-production, so outcomeResponse (lines 621-629) adds \`backend\`, \`storage\`, \`redisConfigured\` and \`handler\` names to public HTTP responses.
- Refactor: Invert the default so diagnostics are only emitted on an explicit opt-in flag, keeping the implicit-context fallback for local development only.
- Verification: Test that a request with no env and no statsDebug flag returns a body containing only the documented stats keys, and that statsDebug=true still includes them.

<a id="rf-101"></a>

### RF-101: Blob rate-limit keys are written without expiry or cleanup

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** performance

- Evidence: [src/network/multiplayerStats.js:410–419](../../src/network/multiplayerStats.js#L410) — `await store.set(key, { count: 1, windowStart: now })`.
- Risk: Every distinct sessionId creates an \`mp-stats:rl:*\` blob that is never deleted or given a TTL, so key count grows without bound across sessions; the in-memory path does purge counters (lines 295-297), so the two backends diverge.
- Refactor: Store an expiry alongside the counter and delete/ignore expired entries, or reuse the existing purge routine for blob-backed counters so both backends bound key growth the same way.
- Verification: Test that drives many distinct sessionIds over simulated time and asserts the fake store's key set stays bounded and old rate keys are removed.

<a id="rf-102"></a>

### RF-102: Malformed claim result yields an incomplete response object

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/multiplayerStats.js:524–530](../../src/network/multiplayerStats.js#L524) — `return { rateLimited: result?.[0] === 'rate' }`.
- Risk: When the pipeline result is not an array, this returns \`{ rateLimited: false }\` with no \`inviteToken\` or \`storage\`, while every other claim path returns those fields; outcomeResponse then serializes an empty \`{}\` with status 200, unlike interpretPresenceEval which treats a non-array as rate-limited.
- Refactor: Normalize both interpreters on one result shape (explicit inviteToken/storage defaults, or a shared error outcome) so callers never receive a partially populated object.
- Verification: Unit test interpretClaimEval(undefined) and interpretClaimEval('x') and assert the returned object always contains rateLimited, inviteToken and storage keys.

<a id="rf-103"></a>

### RF-103: URL parsing happens outside the request error boundary

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/multiplayerStats.js:633–637](../../src/network/multiplayerStats.js#L633) — `const route = statsRoute(new URL(request.url).pathname)`.
- Risk: If \`request.url\` is missing or not an absolute URL, \`new URL\` throws before the try/catch at line 650, so the handler rejects instead of returning the sanitized 503/400 responses used everywhere else.
- Refactor: Move route resolution inside the existing try/catch, or wrap the URL parse in its own guard that returns the standard error response.
- Verification: Call handleMultiplayerStatsRequest with a request whose url is an empty/relative string and assert it resolves to a 4xx/5xx JSON response rather than rejecting.

<a id="rf-104"></a>

### RF-104: Blob adapter converts all storage errors into "missing"

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/multiplayerStats.js:681–690](../../src/network/multiplayerStats.js#L681) — `} catch { return null }`.
- Risk: A failing store.get is indistinguishable from an absent key, so rate-limit counters silently reset and stale-presence rows are treated as nonexistent; an outage looks like normal empty state with no signal to the caller.
- Refactor: Let read errors propagate to the handler's existing catch (which already maps failures to 503), or return a distinguishable error result that callers can log, reserving null for genuine misses.
- Verification: Test with a store whose get always throws and assert the handler returns the unavailable response instead of a 200 with zeroed counts.

<a id="rf-105"></a>

### RF-105: Network stat accumulation accepts non-numeric input

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/networkStats.js:30–35](../../src/network/networkStats.js#L30) — `networkStats.bytesSent += sent networkStats.bytesReceived += received`.
- Risk: A single NaN, undefined or negative argument permanently poisons the module-level totals and the derived send/receive rates, and the state is never reset, so the corrupted values persist for the whole page session.
- Refactor: Coerce and clamp inputs to finite non-negative numbers before accumulating, and expose a reset function so the singleton can be cleared between sessions or tests.
- Verification: Call updateNetworkStats(NaN, 5) then getNetworkStats() and assert bytesSent stays finite; add a reset test asserting totals return to zero.

<a id="rf-106"></a>

### RF-106: IndexedDB connection is never closed and blocked upgrade is unrecoverable

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/resumableVault.js:17–36](../../src/network/resumableVault.js#L17) — `request.onblocked = () => reject(new Error('Private session storage blocked'))`.
- Risk: \`openRecordStore\` opens a database connection that no exported API can close, so the connection is held for the whole page lifetime; after \`onblocked\` rejects, the promise stays rejected even if the upgrade later succeeds, and every subsequent \`operation()\` rejects with the same message.
- Refactor: Track the resolved database handle and expose a \`close()\` on the vault that closes it, and treat \`onblocked\` as a retryable condition (reset the cached promise) instead of a terminal failure.
- Verification: Instrumented test with a fake indexedDB that fires \`onblocked\` then \`onsuccess\`; assert a subsequent operation either retries or reports a distinct retryable error, and that \`close()\` releases the handle.

<a id="rf-107"></a>

### RF-107: Key promise caches a rejection permanently

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/resumableVault.js:58–64](../../src/network/resumableVault.js#L58) — `keyPromise ||= crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']).then(candidate => store.ensureKey(candidate))`.
- Risk: If key generation or \`store.ensureKey\` rejects (transient IndexedDB failure, blocked upgrade, quota error), the rejected promise is memoized in \`keyPromise\` and every later \`seal\`/\`read\` fails forever for the lifetime of the module instance, with no reset path.
- Refactor: Clear \`keyPromise\` when the chained promise rejects (e.g. attach a catch that resets it and rethrows) so a later call can retry key establishment.
- Verification: Test with a fake store whose \`ensureKey\` rejects on the first call and succeeds afterwards; assert the second \`putCredential\` succeeds after the first failure.

<a id="rf-108"></a>

### RF-108: All read errors are swallowed and reported as 'no record'

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/resumableVault.js:70–77](../../src/network/resumableVault.js#L70) — `} catch { return null }`.
- Risk: \`read\` returns null for missing records, corrupt envelopes, decryption failures and storage transaction failures alike. Callers such as \`getCredential\` and \`readSaveBinding\` therefore cannot distinguish 'credential absent' from 'stored data unreadable', and \`bindSave\` reports 'Authorized host binding required' for what may be a storage fault.
- Refactor: Return null only for a genuinely absent or version-mismatched envelope, and let decrypt/transaction failures propagate as a distinct error type so callers can log or surface them.
- Verification: Test with a fake store returning an envelope whose ciphertext is tampered with; assert the caller receives a decryption-specific error rather than a null credential.

<a id="rf-109"></a>

### RF-109: Vault methods depend on \`this\`, breaking destructured use

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/resumableVault.js:102–114](../../src/network/resumableVault.js#L102) — `const owner = await this.getCredential(locator, 'owner', hostParty)`.
- Risk: \`bindSave\` and \`readSaveBinding\` call sibling methods through \`this\`, while \`putCredential\`, \`getCredential\`, \`removeCredential\` and \`clearSaveBinding\` do not. Any caller that destructures the returned object (or passes a method as a callback) loses the receiver and throws a TypeError instead of a domain error.
- Refactor: Define the internal helpers as module/closure functions and have the returned object call them directly, or return a frozen object whose methods never reference \`this\`.
- Verification: Unit test that destructures \`const { bindSave, readSaveBinding } = createResumableVault({records: fakeStore})\` and invokes both; assert they resolve/reject with domain errors rather than throwing TypeError.

<a id="rf-110"></a>

### RF-110: Runtime environment probing duplicated in two modules

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** maintainability

- Evidence: [src/network/storageKeyPrefix.js:17–42](../../src/network/storageKeyPrefix.js#L17) — `const netlify = globalThis.Netlify`.
- Risk: readRuntimeValue here re-implements the Netlify.env / Deno.env / process.env lookup that multiplayerStats.js repeats in readNetlifyEnvKey (lines 140-159) and readDenoEnvKey (lines 161-169). The two copies differ (only this one reads process.env; only the other falls back to netlify.env.toObject), so a runtime support fix applied in one file will not apply to the other.
- Refactor: Extract one shared readEnvValue(key) helper with an ordered list of runtime adapters and have both modules call it.
- Verification: Test the shared helper with stubbed globalThis.Netlify, globalThis.Deno and process objects, asserting identical resolution order and empty-string fallback for both modules' consumers.

<a id="rf-111"></a>

### RF-111: prefixBlobStore strips prefixes asymmetrically in list()

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/storageKeyPrefix.js:67–76](../../src/network/storageKeyPrefix.js#L67) — `return Array.isArray(keys) ? keys.map(strip) : keys`.
- Risk: The string-prefix branch only un-prefixes when the underlying list resolves to a plain array; any page-shaped result is returned untouched, so blob keys keep the 'dev:' prefix. The object branch (line 75) does strip blob keys. The same store therefore returns differently shaped key names depending on the adapter, and callers comparing listed keys against keys they passed to get/set will mismatch.
- Refactor: Normalize both branches to one shape: detect a page object versus an array and apply the same key-stripping routine in each case.
- Verification: Test prefixBlobStore against two fake stores, one whose list returns an array and one returning { blobs: [...] }, asserting every returned key equals the unprefixed key originally written.

<a id="rf-112"></a>

### RF-112: Presence session id depends on crypto.randomUUID with silent fallback

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/multiplayerPresenceUi.js:27–32](../../src/ui/multiplayerPresenceUi.js#L27) — `}, () => crypto.randomUUID())`.
- Risk: crypto.randomUUID is unavailable in non-secure contexts and older browsers; when it throws, the catch at lines 95-100 hides the presence line and returns a no-op dispose, so quick match and presence silently disappear with no diagnostic.
- Refactor: Provide a deterministic fallback id generator (e.g. getRandomValues-based) and log or surface a status message when session id creation fails.
- Verification: Test sessionId with a generator that throws and with crypto removed from globalThis, asserting a valid id is produced or a visible status is set.

<a id="rf-113"></a>

### RF-113: 1s polling loop to detect snapshot changes, runs while tab hidden

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** performance

- Evidence: [src/ui/multiplayerPresenceUi.js:199–205](../../src/ui/multiplayerPresenceUi.js#L199) — `}, 1000)`.
- Risk: Presence changes are detected by comparing a string signature every 1000ms instead of by event. The interval is never paused on \`visibilitychange\` (only \`scheduler.setHidden\` is called), so it keeps waking the page and calling \`currentSnapshot()\` in background tabs, and change detection latency is up to one second.
- Refactor: Emit a change event from the snapshot source (or reuse the existing subscription pattern) and drop the timer; if polling must remain, pause it when \`document.visibilityState === 'hidden'\` and extract the period as a named constant.
- Verification: Measure timer callbacks per minute with a fake clock while the document is hidden, and assert a snapshot change triggers \`notifyPresenceChange\` without waiting for a tick.

<a id="rf-114"></a>

### RF-114: Unguarded scheduler.start() amid optional-chained scheduler uses

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/multiplayerPresenceUi.js:207–207](../../src/ui/multiplayerPresenceUi.js#L207) — `scheduler.start()`.
- Risk: Lines 184, 190 and 216 treat \`scheduler\` as possibly null (\`scheduler?.\`), but line 207 calls \`.start()\` unconditionally. If \`scheduler\` is null at setup time, a TypeError is thrown before the teardown closure is returned, leaving the REFRESH_EVENT listener, visibilitychange listener, both subscriptions and the 1s interval registered with no way to remove them.
- Refactor: Resolve the scheduler once at the top of setup, guard the start call the same way as the other uses (or fail fast before any listener/subscription is registered), and return the teardown only after all setup steps succeed.
- Verification: Unit test that invokes setup with a null/absent scheduler and asserts no listeners or timers remain registered (e.g. spy on addEventListener/setInterval and on the returned cleanup path).

<a id="rf-115"></a>

### RF-115: Teardown is not idempotent and nulls captured scheduler

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/multiplayerPresenceUi.js:210–218](../../src/ui/multiplayerPresenceUi.js#L210) — `scheduler = null`.
- Risk: The returned cleanup unconditionally calls \`unsubscribeOffline()\` and \`unsubscribeListing()\` and reassigns the outer \`scheduler\` binding to null. Calling the cleanup twice (common on hot reload or double unmount) re-invokes those unsubscribers and mutates shared state, so behavior depends on how many times teardown runs.
- Refactor: Make teardown idempotent with a \`disposed\` flag that returns early, and avoid mutating the outer \`scheduler\` binding; keep the instance in the setup closure only.
- Verification: Test that calls the returned cleanup twice and asserts each unsubscribe spy was invoked exactly once and no exception is thrown.

<a id="rf-116"></a>

### RF-116: Only one alignment pattern excluded from data modules

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/qrCode.js:220–224](../../src/ui/qrCode.js#L220) — `if (size > 21) { const pos = size - 7`.
- Risk: isDataModule excludes a single 5x5 region at (size-7, size-7). QR symbols of version 2 and above place alignment patterns at additional coordinate pairs, so those modules are classified as data and get flipped by applyMask and overwritten by format placement, producing a symbol that may not decode.
- Refactor: Derive the full alignment-pattern coordinate list per version from a table (or the version info object) and test membership against that list rather than a single hard-coded corner.
- Verification: Golden-matrix test comparing generated matrices for several versions against a reference QR encoder, plus a test asserting every alignment-pattern module is unchanged after applyMask.

<a id="rf-117"></a>

### RF-117: Format info hard-coded to one EC level and mask

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** maintainability

- Evidence: [src/ui/qrCode.js:229–238](../../src/ui/qrCode.js#L229) — `const formatBits = 0x77c4 // Pre-calculated for L and mask 0`.
- Risk: The 15 format bits are a magic constant tied to EC level L and mask 0, while applyMask (lines 196-209) only implements mask 0. Any change to error-correction level or mask selection silently emits format bits that disagree with the actual symbol, and the coupling is not expressed in code.
- Refactor: Compute format bits from the EC level and mask index (BCH + mask constant) in a small pure helper, and pass the chosen mask explicitly through generateQRMatrix so mask and format stay in sync.
- Verification: Table-driven test asserting computed format bits for each EC level/mask pair match published values, and a test that changing the mask parameter changes both the matrix and the format region.

<a id="rf-118"></a>

### RF-118: No validation of resolved QR version before use

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/qrCode.js:261–268](../../src/ui/qrCode.js#L261) — `const info = QR_VERSIONS[version] const data = encodeData(text, version) const ecData = rsEncode(data, info.ecBytes)`.
- Risk: generateQRMatrix dereferences info.ecBytes without checking that getVersion returned a key present in QR_VERSIONS, so an unsupported or empty input length raises a TypeError deep in the pipeline instead of a clear, catchable error at the boundary.
- Refactor: Validate the resolved version and text length up front and throw a descriptive error (or return null) before calling encodeData/rsEncode.
- Verification: Tests calling generateQRMatrix with empty string and with a length beyond the largest supported version, asserting a specific error type rather than a TypeError on undefined.

<a id="rf-119"></a>

### RF-119: Generated QR canvas has no text alternative

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** accessibility

- Evidence: [src/ui/qrCode.js:326–330](../../src/ui/qrCode.js#L326) — `const canvas = document.createElement('canvas') renderQRCode(canvas, url, { size })`.
- Risk: createQRCodeCanvas returns a bare canvas with no accessible name, role, or fallback content, so assistive technology users receive nothing for the encoded invite link and cannot obtain the URL from the QR element.
- Refactor: Accept an optional label, set role/aria-label on the canvas, and add fallback text content (or expose the encoded URL alongside) so the information is available non-visually.
- Verification: Accessibility-tree assertion (e.g. axe or a DOM snapshot test) that the returned canvas exposes an accessible name and that its text content contains the encoded URL.

<a id="rf-120"></a>

### RF-120: Inconsistent logger API can throw inside error handler

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/remoteInviteLanding.js:239–246](../../src/ui/remoteInviteLanding.js#L239) — `window.logger.warn('Failed to parse invite token:', err)`.
- Risk: This catch block calls window.logger.warn while other paths in the same module call window.logger as a plain function (line 111) and guard window existence (line 105). If logger is a function without a warn property, the catch handler throws a TypeError and the original parse failure is lost, and the null return never happens.
- Refactor: Route all logging through one guarded helper that checks for the logger and the method before calling, and use it consistently across the module.
- Verification: Test getInviteTokenFromUrl with a stubbed window whose logger lacks warn, asserting it returns null and does not throw.

<a id="rf-121"></a>

### RF-121: Kicked modal listeners accumulate across repeated shows

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/remoteInviteLanding.js:428–435](../../src/ui/remoteInviteLanding.js#L428) — `if (continueBtn) continueBtn.addEventListener('click', handleContinue)`.
- Risk: showKickedModal is invoked from handleKickedFromSession (line 364) for every 'kicked' payload; each call creates new closures and adds listeners, while cleanup only runs inside a click handler, so repeated messages stack handlers and one click can run convertToStandaloneHost and cleanup multiple times.
- Refactor: Attach the handlers once during init (or remove any previous handlers before adding) and call cleanup from hideKickedModal so listener lifetime matches modal visibility.
- Verification: Test that dispatches two 'kicked' messages then clicks #kickedContinueBtn once, asserting convertToStandaloneHost is called exactly once.

<a id="rf-122"></a>

### RF-122: Invite form listeners are re-attached with no teardown or re-entry guard

**Status:** Proposed · **Priority:** Medium · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/remoteInviteLanding.js:592–600](../../src/ui/remoteInviteLanding.js#L592) — `aliasInput.addEventListener('input', (e) => {`.
- Risk: startRemoteInvite adds an input listener here plus a cancel listener (616) and an async submit listener (756) on every call, and nothing removes them or marks the flow as already initialised, so a second invocation (for example initRemoteInviteLanding running again, or resolveShortInviteCode reaching startRemoteInvite at line 543) stacks handlers that each write storage and each attempt a connection.
- Refactor: Guard initialisation with a module-level flag or returned dispose function, and bind the form handlers once instead of per call.
- Verification: Call initRemoteInviteLanding twice in a jsdom test and assert one submit handler and one connection attempt per form submission.

<a id="rf-123"></a>

### RF-123: Initialization flag blocks handler rebinding after DOM replacement

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [src/ui/mobileControlGroups.js:189–195](../../src/ui/mobileControlGroups.js#L189) — `if (controlGroupsState.initialized || typeof document === 'undefined') return`.
- Risk: ensureElements re-queries panel/button/toggle when the cached nodes are no longer connected (lines 17-33), but initializeMobileControlGroups returns early once initialized is true, so freshly inserted nodes never receive pointer or toggle handlers and the controls become inert.
- Refactor: Track attachment per element (the existing dataset marker) and allow re-initialization when cached nodes are replaced, instead of a single module-wide initialized latch.
- Verification: Test that replaces the panel and group buttons in the DOM, calls initializeMobileControlGroups again, and asserts a pointerdown on a new button triggers the group action.

<a id="rf-124"></a>

### RF-124: Module auto-initializes on import with no test reset hook

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** testability

- Evidence: [src/ui/mobileControlGroups.js:197–203](../../src/ui/mobileControlGroups.js#L197) — `if (document.readyState === 'loading') {`.
- Risk: Importing the module performs DOM initialization as a side effect and controlGroupsState is not exported, so tests cannot reset the initialized flag or cached nodes between cases and results depend on import order and prior DOM state.
- Refactor: Move the auto-init behind an explicit bootstrap call from the app entry point and export a reset/teardown helper for tests, keeping the module import side-effect free.
- Verification: Run two unit tests in one process that each build fresh DOM and call the exported initializer; both should pass independently without shared-state leakage.

<a id="rf-125"></a>

### RF-125: Energy bar update depends on an ambient global function

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** testability

- Evidence: [src/ui/mobileLayout.js:433–435](../../src/ui/mobileLayout.js#L433) — `if (typeof updateEnergyBar === 'function') {`.
- Risk: ensureMobileStatusBar refreshes money locally but delegates energy to a globally resolved updateEnergyBar. If that global is absent or renamed, the energy readout silently keeps its initial '0 MW' text with no error, log, or fallback, and the module cannot be exercised with an injected dependency.
- Refactor: Accept the energy updater as an explicit parameter or import it as a module dependency, and surface a warning when it is unavailable.
- Verification: Unit test with a stubbed updater asserting mobileEnergyValue text changes, plus a case with no updater asserting a warning is emitted.

<a id="rf-126"></a>

### RF-126: setSidebarCondensed never syncs toggle aria-expanded/aria-label

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/mobileLayout.js:487–520](../../src/ui/mobileLayout.js#L487) — `document.dispatchEvent(new CustomEvent('sidebar-condensed-changed', {`.
- Risk: Only setSidebarCollapsed updates the toggle's aria-expanded and aria-label (lines 465-466). Condensing via setSidebarCondensed or the 'condense' swipe leaves the toggle announcing the previous expanded/collapsed state, so assistive tech reports stale sidebar state.
- Refactor: Extract the toggle ARIA sync into one helper and call it from both setSidebarCollapsed and setSidebarCondensed after class changes.
- Verification: Test: call setSidebarCondensed(true) in portrait, then read the toggle's aria-expanded/aria-label and assert they match the condensed state.

<a id="rf-127"></a>

### RF-127: Document-wide non-passive touchmove listener with per-event allocation

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** performance

- Evidence: [src/ui/mobileLayout.js:724–727](../../src/ui/mobileLayout.js#L724) — `document.addEventListener('touchmove', handleTouchMove, { passive: false })`.
- Risk: While handlers are enabled, every touchmove anywhere in the document runs JS before scrolling can proceed, and the handler allocates a new array per event via Array.from(event.touches) (line 662). This adds avoidable main-thread work and scroll latency on low-end mobile devices.
- Refactor: Scope the move/end listeners to the sidebar or edge zone element (or use pointer events on that element) and locate the tracked touch without rebuilding an array on each event.
- Verification: Profile touchmove handling cost and scroll frame timing over the game area with handlers enabled; confirm no scroll jank and that vertical scrolling is unaffected.

<a id="rf-128"></a>

### RF-128: Five duplicated reparent-or-append restore helpers

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** maintainability

- Evidence: [src/ui/mobileLayout.js:738–765](../../src/ui/mobileLayout.js#L738) — `originalParent.insertBefore(productionArea, originalNextSibling)`.
- Risk: restoreProductionArea (738-751), restoreMinimap (753-765), restoreActions (834-847), restoreUtilityButton (849-861) and restoreSidebarSection (863-875) repeat the same null-guard, parentNode check and insert-before/append fallback. Any fix to ordering or detach behaviour must be applied five times.
- Refactor: Replace them with one shared helper taking (node, originalParent, originalNextSibling) and have each caller pass its stored references.
- Verification: After refactor, run DOM tests that move each element into a mobile container and back, asserting the original parent and sibling position are restored for all five elements.

<a id="rf-129"></a>

### RF-129: Portrait condensed layout can hide visible production area from assistive tech

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/mobileLayout.js:819–832](../../src/ui/mobileLayout.js#L819) — `mobileContainer.setAttribute('aria-hidden', 'true')`.
- Risk: clearPortraitCondensedLayout unconditionally sets aria-hidden='true' on mobileContainer, but restoreProductionArea returns early when originalParent is missing (lines 739-742), leaving productionArea still inside mobileContainer. The content stays rendered on screen while excluded from the accessibility tree.
- Refactor: Only set aria-hidden after confirming all reparented children were restored, or skip the attribute when a restore step bailed out.
- Verification: Unit test: clear mobileLayoutState.originalParent, call clearPortraitCondensedLayout, then assert mobileContainer has no aria-hidden while productionArea is still its child.

<a id="rf-130"></a>

### RF-130: Interactive-element allowlist hardcoded in touch handler

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** maintainability

- Evidence: [src/ui/mobileViewportLock.js:74–74](../../src/ui/mobileViewportLock.js#L74) — `const interactive = target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], .graphics-tuner-info, .release-notes__dialog, #featureDemos button, .feature-demo button, #configSettingsModal `.
- Risk: This single selector string encodes feature-specific IDs and classes from unrelated screens inside a generic viewport module; any new interactive surface must be added here or double-tap handling will fire on it, and the coupling is invisible to the owning components.
- Refactor: Replace the enumerated selector with a generic check (e.g. closest on form controls plus a data attribute such as [data-allow-double-tap]) and let feature modules opt in via markup.
- Verification: Grep for the removed class/ID names to confirm no module depends on this list; add a test that a newly added button without the opt-in attribute is treated as non-interactive.

<a id="rf-131"></a>

### RF-131: Viewport lock registers listeners and timers with no teardown

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [src/ui/mobileViewportLock.js:110–123](../../src/ui/mobileViewportLock.js#L110) — `window.addEventListener('orientationchange', handleOrientationChange)`.
- Risk: initializeMobileViewportLock adds orientation, resize/visualViewport, gesturestart and touchend listeners but exposes no dispose function, and the module-level \`initialized\` flag blocks re-initialization, so a torn-down or re-mounted view keeps stale handlers and the pending rAF/timeout reset can never be cancelled.
- Refactor: Return a teardown closure that removes each listener and cancels any pending requestAnimationFrame/setTimeout handle, and reset the \`initialized\` flag inside it.
- Verification: Test that calling the returned teardown twice removes all four listeners (spy on removeEventListener) and leaves no pending frame callback.

<a id="rf-132"></a>

### RF-132: pointerScrollRate can return NaN for degenerate deadZone

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [src/ui/pointerScroll.js:2–5](../../src/ui/pointerScroll.js#L2) — `const edge = Math.max(0, Math.min(1, (Math.abs(relativePosition) - deadZone) / (1 - deadZone)))`.
- Risk: The divisor (1 - deadZone) is unvalidated: with deadZone === 1 and |relativePosition| === 1 the expression is 0/0 producing NaN, and with deadZone &gt; 1 the divisor is negative so the returned rate flips sign, silently inverting scroll direction instead of failing predictably.
- Refactor: Clamp deadZone into a safe range (for example Math.min(0.99, Math.max(0, deadZone))) at the top of the function and document the accepted range.
- Verification: Table-driven unit test over deadZone values 0, 0.5, 1, 1.5 asserting the result is always a finite number with the expected sign.

<a id="rf-133"></a>

### RF-133: Viewport metrics read without body/defaultView guards

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [src/ui/portraitRemoteControlLayout.js:215–222](../../src/ui/portraitRemoteControlLayout.js#L215) — `const view = doc.defaultView || window`.
- Risk: \`readPortraitJoystickMetrics\` accepts an injectable \`doc\` but dereferences \`doc.body.classList\` and \`view.getComputedStyle\` unguarded, so a document without a default view or without a body (detached document, non-browser test double) throws instead of returning metrics, unlike the guarded helpers in \`src/utils/layoutMetrics.js\` lines 45-65.
- Refactor: Guard the body and view lookups and return a neutral metrics object (zero insets, default sidebar mode) when they are unavailable, matching the defensive style used elsewhere in the layout utilities.
- Verification: Unit test calling \`readPortraitJoystickMetrics\` with stub documents where \`body\` is null and \`defaultView\` is undefined, asserting no exception and a well-shaped result.

<a id="rf-134"></a>

### RF-134: Decorative arrow glyphs injected as toggle text

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/sidebarAccordion.js:11–13](../../src/ui/sidebarAccordion.js#L11) — `if (icon) icon.textContent = open ? '▲' : '▼'`.
- Risk: The indicator is written as literal glyph characters into the toggle's subtree with no \`aria-hidden\` handling, so assistive tech may read the arrow as part of the control's content, and the glyph rendering depends on font coverage rather than a styled shape.
- Refactor: Render the indicator as a CSS-drawn shape (or mark the icon element \`aria-hidden="true"\`) and keep the open/closed semantics solely in \`aria-expanded\`.
- Verification: Assert the toggle's computed accessible name equals its label text only, and that the icon element carries \`aria-hidden\` in a DOM test.

<a id="rf-135"></a>

### RF-135: Smooth scroll ignores reduced-motion and untracked timer

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/sidebarAccordion.js:28–32](../../src/ui/sidebarAccordion.js#L28) — `behavior: 'smooth'`.
- Risk: The scroll always animates with no \`prefers-reduced-motion\` check, and the 50 ms \`setTimeout\` at line 48 is never stored or cleared, so the callback can run after the toggle or sidebar is removed from the DOM.
- Refactor: Query the reduced-motion media query and fall back to instant scrolling, and track/cancel the pending timeout when the accordion is rebound or torn down.
- Verification: Stub \`matchMedia\` to report reduced motion and assert \`scrollTo\` receives \`behavior: 'auto'\`; add a test that unmounting the sidebar before the delay fires does not invoke the scroll callback.

<a id="rf-136"></a>

### RF-136: Offline accordion toggle is inert but still exposed as actionable

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/sidebarAccordion.js:43–46](../../src/ui/sidebarAccordion.js#L43) — `if (toggle.closest('.multiplayer-settings--offline')) return`.
- Risk: The click handler silently returns for toggles inside \`.multiplayer-settings--offline\`, leaving a focusable, keyboard-operable button that never changes \`aria-expanded\`; screen-reader and keyboard users get no indication that the control is unavailable.
- Refactor: Decide availability at bind time and reflect it on the control (\`disabled\` or \`aria-disabled="true"\` plus a reason), instead of branching inside the event handler.
- Verification: Unit test binding a toggle inside \`.multiplayer-settings--offline\` and asserting \`aria-disabled\`/\`disabled\` is set and that clicking produces no state change.

<a id="rf-137"></a>

### RF-137: Voice badge hardcodes a z-index outside the layer registry

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** maintainability

- Evidence: [src/ui/voiceInput.css:8–9](../../src/ui/voiceInput.css#L8) — `z-index: 9999;`.
- Risk: \`src/ui/zIndexLayers.js\` lines 1-21 document that stacking numbers are mirrored by \`--z-*\` custom properties, but this rule uses a raw literal that sits between \`modalPopover\` (5400) and \`loading\` (14000), so the badge's relation to modals and the loading overlay is decided by an untracked magic number.
- Refactor: Reference the existing \`--z-*\` token (or add a dedicated badge token to the registry) instead of a literal, keeping all stacking decisions in one place.
- Verification: Grep the stylesheets for numeric \`z-index\` literals outside the token definitions, and add a computed-style test asserting the badge stacks below the loading layer.

<a id="rf-138"></a>

### RF-138: Safe-area pixel parsing duplicated across modules

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** maintainability

- Evidence: [src/utils/layoutMetrics.js:76–82](../../src/utils/layoutMetrics.js#L76) — `return parsePixelValue(bodyStyle.getPropertyValue(ʼ--safe-area-${side}ʼ))`.
- Risk: The same \`--safe-area-*\` body custom properties are parsed by \`getSafeAreaInset\` here and again by \`readCssPx\` in \`src/ui/portraitRemoteControlLayout.js\` lines 210-213, with a third \`parseFloat\` wrapper at lines 34-43; the two paths differ in fallback behaviour (default 0 vs. no guard), so inset handling can drift between canvas sizing and joystick placement.
- Refactor: Extract one shared safe-area reader (single px parser plus one place that reads the four insets from body computed style) and have both modules import it.
- Verification: Shared unit test asserting both readers return identical inset values for a stubbed computed style containing empty, non-numeric, and valid px values.

<a id="rf-139"></a>

### RF-139: Sprite and color caches are unbounded module-level maps

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** performance

- Evidence: [src/utils/statusBarGradient.js:23–30](../../src/utils/statusBarGradient.js#L23) — `const sprites = {`.
- Risk: Four sprite maps plus arcColors are keyed by arbitrary color strings and never evicted; each entry retains an HTMLCanvasElement (cachedSprite stores whatever create() returns, including canvases). Any caller that varies the color string per frame or per entity grows these maps and retained canvas memory for the lifetime of the page.
- Refactor: Bound the caches (e.g. LRU with a fixed entry cap) or key them by a normalized color plus direction with an explicit clear hook invoked on scene teardown, and document that callers must pass a small fixed palette.
- Verification: Loop 5000 distinct color strings through getStatusBarFillSprite and arcSegmentColors, then assert cache size stays at or below the configured cap and that resetStatusBarGradientCacheForTests returns it to zero.

<a id="rf-140"></a>

### RF-140: Non-finite clamp defaults are inconsistent between channels and alpha

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [src/utils/statusBarGradient.js:33–41](../../src/utils/statusBarGradient.js#L33) — `if (!Number.isFinite(value)) return 1`.
- Risk: clampByte maps non-finite input to 0 (black) while clamp01 maps it to 1 (fully opaque). The rgb() regex accepts dot-only tokens such as 'rgba(0,0,0,.)', so a malformed alpha parses to NaN and becomes fully opaque, and malformed channels become solid black, instead of the string being rejected as unparseable.
- Refactor: Tighten the numeric token pattern to a real number form and make both clamp helpers signal invalid input the same way (return null / reject the parse) so callers get one consistent failure mode.
- Verification: Table-driven unit test over 'rgba(0,0,0,.)', 'rgba(..,0,0)', '#ggg', 'rgb(1.2.3,0,0)' asserting parseCssColor returns null for each.

<a id="rf-141"></a>

### RF-141: Ramp endpoints duplicated instead of reusing sampleStatusBarFill

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** maintainability

- Evidence: [src/utils/statusBarGradient.js:154–157](../../src/utils/statusBarGradient.js#L154) — `const start = parsed ? colorToCss(mixTowardBlack(parsed, STATUS_BAR_START_BLACK_MIX)) : color`.
- Risk: createFillSprite recomputes the darkened start and lightened end inline, while the gloss and arc paths obtain the same endpoints through sampleStatusBarFill at t=0 and t=1. The two expressions must stay numerically identical by hand; changing a mix constant or the sampling curve in one place silently desynchronizes the rectangular fill from the gloss line and donut arc.
- Refactor: Have createFillSprite derive both stops from sampleStatusBarFill(color, 0) and sampleStatusBarFill(color, 1) so a single sampling function is the only source of the ramp shape.
- Verification: Test that colorToCss(sampleStatusBarFill(c, 0)) equals the start stop recorded by paintRamp for the same color, and likewise for t=1.

<a id="rf-142"></a>

### RF-142: Invalid color input renders with the previously set fillStyle

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [src/utils/statusBarGradient.js:296–301](../../src/utils/statusBarGradient.js#L296) — `ctx.fillStyle = color`.
- Risk: When no sprite is available the fallback assigns the raw color string to fillStyle. Canvas ignores assignments it cannot parse, so an unsupported or malformed color (named color, rgb() with spaces or percentages, empty string) leaves the bar painted in whatever fillStyle the caller last set, producing a silently wrong-colored bar instead of a visible failure.
- Refactor: Normalize the color through parseCssColor before painting and fall back to an explicit exported default color constant when parsing fails, so the rendered color is always deterministic and independent of prior context state.
- Verification: Call fillStatusBar with 'rebeccapurple' and 'rgb(10 20 30)' on a stub context whose fillStyle was preset, and assert the recorded fillStyle equals the documented default rather than the preset value.

<a id="rf-143"></a>

### RF-143: Safe-area inset is faked by injected CSS, so real inset handling is untested

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** testability

- Evidence: [tests/e2e/mobileStatusBarFullHeight.test.js:16–17](../../tests/e2e/mobileStatusBarFullHeight.test.js#L16) — `await page.addStyleTag({ content: 'body.is-touch{--safe-area-bottom:34px !important;}' })`.
- Risk: The test overrides --safe-area-bottom after load, so it verifies arithmetic against a value the test itself supplies; a regression in how the app derives the inset from env(safe-area-inset-bottom) or in the body.is-touch class gate would still pass.
- Refactor: Split into two tests: one asserting the app maps the platform safe-area variable onto --safe-area-bottom (driven by a controllable viewport/inset source), and one asserting bar geometry given a known inset, instead of injecting the final value with !important.
- Verification: Temporarily break the app's safe-area mapping and confirm the new test fails while the geometry-only test still passes; run both in CI on the portrait device profile.

<a id="rf-144"></a>

### RF-144: Unguarded getElementById in evaluate yields opaque failure on missing element

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [tests/e2e/mobileStatusBarFullHeight.test.js:24–27](../../tests/e2e/mobileStatusBarFullHeight.test.js#L24) — `const rect = document.getElementById(id).getBoundingClientRect()`.
- Risk: If any of the five ids is renamed or not rendered, the in-page helper throws a TypeError inside page.evaluate, surfacing as a generic evaluation error rather than naming the missing element.
- Refactor: Have the helper return null for a missing node and assert presence of each id with locator assertions before measuring, so failures identify the specific element.
- Verification: Rename one id in a scratch branch and confirm the run reports which element is missing instead of a raw evaluate error.

<a id="rf-145"></a>

### RF-145: Layout expectations hardcode pixel constants with no shared source of truth

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** maintainability

- Evidence: [tests/e2e/mobileStatusBarFullHeight.test.js:37–43](../../tests/e2e/mobileStatusBarFullHeight.test.js#L37) — `expect(track.top - boxes.bar.top).toBeCloseTo(3, 0)`.
- Risk: The values 34, 3, 13 and 18 are duplicated between this test and the stylesheet; any intentional spacing change requires editing both, and the comment on line 39 is the only documentation of how they relate.
- Refactor: Extract the bar height, top padding, home-indicator reserve and track height into named constants (or read them from the CSS custom properties) and derive the assertions from those names.
- Verification: Change one spacing token in the stylesheet and confirm a single named constant update makes the suite green again.

<a id="rf-146"></a>

### RF-146: Status bar text checked for geometry only, never for accessible name or role

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [tests/e2e/mobileStatusBarFullHeight.test.js:44–46](../../tests/e2e/mobileStatusBarFullHeight.test.js#L44) — `expect((text.top + text.bottom) / 2).toBeCloseTo((track.top + track.bottom) / 2, 0)`.
- Risk: The money and energy readouts are validated purely by vertical centering, so a change that strips a label, aria-label or role from #mobileMoneyValue/#mobileEnergyValue leaves the suite passing while assistive tech loses the resource information.
- Refactor: Add assertions on the accessible name and role of the two value elements (and of their tracks) alongside the existing centering check.
- Verification: Remove the label/aria attribute from one readout in a scratch branch and confirm the new assertion fails.

<a id="rf-147"></a>

### RF-147: Layout tests assert raw CSS text rather than rendered layout

**Status:** Proposed · **Priority:** Medium · **Domain:** input-layout-and-accessibility · **Type:** testability

- Evidence: [tests/unit/mobileStatusBarHeight.test.js:13–18](../../tests/unit/mobileStatusBarHeight.test.js#L13) — `return css.match(new RegExp(ʼ(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}ʼ))`.
- Risk: The helper requires each rule to start on its own line and the assertions compare exact declaration strings (for example the padding shorthand on line 27). Reordering declarations, splitting a shorthand, or emitting a minified/bundled stylesheet breaks these tests even when the computed layout is unchanged, and the file is located via process.cwd() so the suite depends on the runner's working directory.
- Refactor: Resolve the stylesheet path relative to the test file, and move the layout expectations into a browser-rendered assertion (computed style of the track and row elements) so the tests describe behavior instead of source formatting.
- Verification: Reformat styles/base.css (reorder declarations, join lines) and confirm the suite still passes, or confirm the new computed-style assertions fail only when the rendered height actually changes.

<a id="rf-148"></a>

### RF-148: Commit SHA validation regex duplicated across release scripts

**Status:** Proposed · **Priority:** Medium · **Domain:** release-and-build · **Type:** maintainability

- Evidence: [scripts/dev-release-history.mjs:13–15](../../scripts/dev-release-history.mjs#L13) — `const validCommit = value => typeof value === 'string' && /^[a-f0-9]{7,40}$/.test(value)`.
- Risk: The same 7-40 hex commit pattern is redefined in \`scripts/dev-release-scope.mjs\` line 7 and again as a strict 40-character variant at line 42 of this file, so a change to the accepted commit format must be applied in three places or the history and scope modules will disagree about which commits are valid.
- Refactor: Export a single commit-identifier validator (with an explicit full-length variant) from one shared module and import it in both release scripts.
- Verification: Add a unit test asserting the shared validator accepts and rejects the same short/long SHA samples used by both scripts, and grep to confirm no inline SHA regex remains.

<a id="rf-149"></a>

### RF-149: Bootstrap git reads have no output size bound and fail silently

**Status:** Proposed · **Priority:** Medium · **Domain:** release-and-build · **Type:** reliability

- Evidence: [scripts/dev-release-history.mjs:100–123](../../scripts/dev-release-history.mjs#L100) — `const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' })`.
- Risk: Unlike \`changedPaths\` in \`scripts/dev-release-scope.mjs\` line 21, these git invocations set no \`maxBuffer\` or \`stdio\` options, and the surrounding \`catch { return null }\` discards every failure mode (missing git, oversized output, one malformed release JSON at line 114) with no diagnostic, so a build silently loses the verified bootstrap and falls back to the seed.
- Refactor: Pass explicit \`maxBuffer\` and \`stdio\` options matching the scope module, parse each file independently so one bad JSON does not discard the whole bootstrap, and log the caught error reason before returning null.
- Verification: Unit-test \`readVerifiedBootstrap\` against a fixture repository containing one malformed release JSON and assert the remaining releases are still returned and a warning is emitted.

<a id="rf-150"></a>

### RF-150: Changed-file lint silently skips scripts/ and other tooling paths

**Status:** Proposed · **Priority:** Medium · **Domain:** release-and-build · **Type:** testability

- Evidence: [scripts/lint-changed.js:46–51](../../scripts/lint-changed.js#L46) — `return isRootJavaScriptFile || isSrcOrTestJavaScriptFile;`.
- Risk: Only root-level and \`src/\`/\`tests/\` JavaScript files are linted, so edits under \`scripts/\` (including the release and build tooling in this audit) and any other top-level directory are reported as "No changed lintable files detected." and exit 0 without being checked.
- Refactor: Derive the lintable set from the ESLint configuration's covered globs, or extend the allowlist to include \`scripts/\` and other tooling directories, and log which paths were skipped.
- Verification: Stage a deliberate lint error in a \`scripts/*.mjs\` file, run the script, and assert a non-zero exit and an ESLint diagnostic instead of the "no changed lintable files" message.

<a id="rf-151"></a>

### RF-151: Lint check mutates the working tree and shells out via npx

**Status:** Proposed · **Priority:** Medium · **Domain:** release-and-build · **Type:** reliability

- Evidence: [scripts/lint-changed.js:61–64](../../scripts/lint-changed.js#L61) — `const lintResult = spawnSync('npx', ['eslint', '--fix', ...uniqueFiles], {`.
- Risk: A verification command rewrites source files in place, so a CI run can pass while leaving uncommitted auto-fixes behind, and the exit status reflects post-fix state rather than what was committed. Invoking \`npx\` as a bare executable also depends on it being resolvable as a direct binary on the host.
- Refactor: Add a check-only mode (no \`--fix\`) for CI and keep auto-fix as an explicit opt-in flag, and invoke the locally installed ESLint entry point directly instead of through \`npx\`.
- Verification: Run the script on a branch containing one auto-fixable violation with \`git diff --exit-code\` afterwards and assert the tree is unchanged in check-only mode.

<a id="rf-152"></a>

### RF-152: Dev release-history manifest fetch has no failure-path coverage

**Status:** Proposed · **Priority:** Medium · **Domain:** release-and-build · **Type:** testability

- Evidence: [tests/unit/devReleaseHistory.test.js:50–57](../../tests/unit/devReleaseHistory.test.js#L50) — `const fetchManifest = vi.fn(async() => ({ ok: true, json: async() => before }))`.
- Risk: Only the successful response is exercised. A non-ok response, a rejecting fetch, or malformed JSON during the build-time history fetch is untested, so error handling in prepareDevReleaseHistory can regress silently and break branch deploys.
- Refactor: Add cases for ok:false, a rejecting fetch, and invalid JSON, and define the expected outcome (null history plus a warning) in one place.
- Verification: Extend this suite with the three failure cases and assert the returned value and that no partial history is emitted.

<a id="rf-153"></a>

### RF-153: Hardcoded production deploy host asserted in unit test

**Status:** Proposed · **Priority:** Medium · **Domain:** release-and-build · **Type:** maintainability

- Evidence: [tests/unit/devReleaseHistory.test.js:55–57](../../tests/unit/devReleaseHistory.test.js#L55) — `expect(fetchManifest.mock.calls[0][0]).toMatch(/^https:\/\/dev--code-for-battle.netlify.app\/build-info.json\?history=/)`.
- Risk: The expected snapshot URL is a literal production host baked into the test. Any change of site slug, custom domain, or environment naming fails the test even though the fetch logic is unchanged, and the same literal is duplicated in the build script.
- Refactor: Export the snapshot URL builder (or its base) from the script and assert against that shared value, or match on path and query only.
- Verification: Change the base URL constant in one place and confirm both the script and this test follow without further edits.

<a id="rf-154"></a>

### RF-154: Git fixture helper is unreadable and not isolated from global git config

**Status:** Proposed · **Priority:** Medium · **Domain:** release-and-build · **Type:** reliability

- Evidence: [tests/unit/devReleaseScope.test.js:12–12](../../tests/unit/devReleaseScope.test.js#L12) — `const gitRepo = async fn => {const dir = mkdtempSync(join(tmpdir(),'release-scope-')); const git = args => execFileSync('git',args,{ cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe'] }).trim();`.
- Risk: A single dense line sets up init, config, commit and rev-parse. It only sets user.name/user.email locally, so global settings such as commit.gpgsign, core.autocrlf or init.defaultBranch still apply, and there is no guard when git is absent, making results machine-dependent and hard to review.
- Refactor: Move the helper into a shared test utility module, format it, pass explicit per-invocation config overrides, and skip the suite with a clear message when git is unavailable.
- Verification: Run the suite with commit.gpgsign=true and a non-default init.defaultBranch in global config, and once in an environment without git; results should be stable or a clear skip.

<a id="rf-155"></a>

### RF-155: Build-info plugin tests depend on process.cwd() and live repo release data

**Status:** Proposed · **Priority:** Medium · **Domain:** release-and-build · **Type:** reliability

- Evidence: [tests/unit/liveUpdateBuildInfo.test.js:27–32](../../tests/unit/liveUpdateBuildInfo.test.js#L27) — `const plugin = liveUpdateBuildInfoPlugin({ root: process.cwd(), version: '0.65.0', enabled: false, stateSchemaVersion: 1 })`.
- Risk: The plugin is constructed with the runner's working directory, and assertions read whatever release-note files exist there (\`manifest.releases.length\` &gt; 0, an entry for '0.65.0'). Running the suite from another directory or after release-note data changes produces failures unrelated to the code under test.
- Refactor: Inject a deterministic fixture root (temp directory with fixed unreleased release-note files) instead of process.cwd(), and assert against that fixture's contents.
- Verification: Run the vitest suite from a different working directory and from a clean checkout with no unreleased notes; both runs should pass identically.

<a id="rf-156"></a>

### RF-156: Superseded-layout rules are hard-coded in chained conditionals

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/spriteSheetRegistry.js:142–148](../../src/ui/spriteSheetRegistry.js#L142) — `export function isSupersededSheetMetadata(metadata) {`.
- Risk: Each sheet family and its required layoutVersion is embedded in a long boolean chain with inline array building. Adding or changing a repacked sheet requires editing nested expressions, and the mapping between sheet name and version is not inspectable or reusable elsewhere.
- Refactor: Replace the chain with a declarative map from sheet path to required layoutVersion and a single lookup, keeping the function as a thin wrapper over that table.
- Verification: Data-driven test iterating the table asserting each listed path returns true for a mismatched layoutVersion and false for the required one.

<a id="rf-157"></a>

### RF-157: Pixel-limit constants duplicated and inconsistent across modules

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/sseExport.js:4–4](../../src/ui/sseExport.js#L4) — `width > 16383 || height > 16383 || width * height > 16777216`.
- Risk: The 16383 dimension cap and the 16777216 pixel cap are hardcoded here, while src/ui/sseExtend.js line 9 enforces the same limits through the imported MAX_SSE_PIXELS from ssePack.js. Two sources of truth for one limit means a future change to the budget updates one path and silently diverges in the other.
- Refactor: Export the dimension and pixel limits from a single constants module (or from ssePack.js) and import them in both sseExport.js and sseExtend.js instead of repeating literals.
- Verification: Grep for the literals 16383 and 16777216 to confirm a single definition remains; add a test asserting encodeLosslessWebP and the sseExtend canvas() guard reject the same oversized inputs.

<a id="rf-158"></a>

### RF-158: Unguarded querySelector results during panel mounting

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:100–100](../../src/ui/sseExtend.js#L100) — `state.root.querySelector('aside').appendChild(panel)`.
- Risk: Line 100 and line 116 dereference querySelector results directly, while line 148 uses optional chaining for state.zoomValueEl. If the host markup lacks an &lt;aside&gt; or the workspace element, initSseExtend throws a TypeError partway through, leaving the panel half-attached and the module in an inconsistent state with no diagnostic message.
- Refactor: Resolve the required mount points once at the start of initSseExtend and throw a single descriptive Error naming the missing element, or skip mounting with a logged warning, so failure is predictable and reported before any DOM mutation.
- Verification: Call initSseExtend against a fixture root without an &lt;aside&gt; and without .sprite-sheet-editor__workspace; assert a named error is thrown and no partial nodes remain in the document.

<a id="rf-159"></a>

### RF-159: Accordion open state read from a plain div with no local definition

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:111–116](../../src/ui/sseExtend.js#L111) — `panel.addEventListener('toggle', () => { sourcePane.hidden = !panel.open || !source })`.
- Risk: \`panel\` is created as a div (lines 52-55) and nothing in the supplied code sets an \`open\` property or dispatches a \`toggle\` event on it; \`toggle\` is a native event of &lt;details&gt; only. The pane visibility therefore depends entirely on an external accordion module mutating this specific element, and a second toggle listener is registered separately at line 144, so the two visibility updates can drift.
- Refactor: Have the accordion module expose an explicit open-state callback or event object consumed here, and register a single listener that updates both sourcePane.hidden and the workspace class from that one state.
- Verification: UI test that clicks #sseExtendToggle and asserts #sseSourcePane hidden state and the workspace 'sse-has-source' class change together, in both directions.

<a id="rf-160"></a>

### RF-160: Loop-local source/sourceCanvas shadow module-scope state in drawSource

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/sseExtend.js:119–124](../../src/ui/sseExtend.js#L119) — `const source = item const sourceCanvas = item.canvas`.
- Risk: Inside drawSource, \`source\` and \`sourceCanvas\` are redeclared, shadowing the outer \`let source = null\` (line 28) and \`let sourceCanvas = null\` (line 117) that drive visibility logic at lines 114 and 143. Any later edit that reads the outer variables inside this loop silently reads the loop-local values instead.
- Refactor: Rename the loop bindings (for example \`entry\` and \`entryCanvas\`) and remove the unused outer \`sourceCanvas\` declaration if nothing else assigns it, so each name has one meaning in the module.
- Verification: Static lint with no-shadow enabled passes; manual check that toggling the accordion still hides/shows the source pane after a source is added.

<a id="rf-161"></a>

### RF-161: Selection overlay rebuilds all markers on every pointermove

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** performance

- Evidence: [src/ui/sseExtend.js:197–208](../../src/ui/sseExtend.js#L197) — `selectionLayer.replaceChildren()`.
- Risk: selectionStatus clears and recreates one span per selected tile, and it is invoked from setSelectedCells on every pointermove during a drag. For large drags this is O(selected tiles) DOM churn per frame, causing layout thrash and dropped pointer events.
- Refactor: Diff the marker set against the existing children (or reuse pooled elements) and coalesce updates to one per animation frame.
- Verification: Drag-select a 50x50 tile range and count DOM mutations with a MutationObserver or profile frame times before/after.

<a id="rf-162"></a>

### RF-162: Selection status is not announced to assistive tech

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** accessibility

- Evidence: [src/ui/sseExtend.js:197–208](../../src/ui/sseExtend.js#L197) — `panel.querySelector('#sseSelectionStatus').textContent = ʼ${selected.size} tiles selectedʼ`.
- Risk: The selection layer is aria-hidden and the count is written into a plain text node with no live-region semantics, so screen reader users get no feedback when selection changes; the unguarded querySelector also throws if the element is absent from the panel markup.
- Refactor: Mark the status element as a polite live region (or use an existing announcer), and resolve panel elements once with a null check instead of re-querying on every update.
- Verification: Inspect the rendered panel for aria-live/role on #sseSelectionStatus and assert the text updates on selection change in an accessibility tree snapshot test.

<a id="rf-163"></a>

### RF-163: Selection drag is pointer-only and excludes touch

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** accessibility

- Evidence: [src/ui/sseExtend.js:248–259](../../src/ui/sseExtend.js#L248) — `if (!selecting || !selectionStart || event.pointerType === 'touch') return`.
- Risk: Range selection exists only through pointer drag, touch pointers are explicitly ignored, and no keyboard equivalent is bound, so touch and keyboard-only users cannot build a multi-tile selection at all.
- Refactor: Provide a non-pointer selection path (keyboard range selection on the tile grid plus a touch-compatible gesture or explicit select controls) that reuses setSelectedCells.
- Verification: Manual/automated test performing selection with keyboard events and with touch pointer events, asserting the selection-changed event fires with the expected tiles.

<a id="rf-164"></a>

### RF-164: spriteImages cache is only added to, never evicted

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** performance

- Evidence: [src/ui/sseExtend.js:380–388](../../src/ui/sseExtend.js#L380) — `spriteImages.set(ʼ${target.data.sheetPath}:${id}ʼ, { image, sizeRatio: 1 })`.
- Risk: Every edit or placement stores a full-size canvas keyed by sheet path and sprite id (387, 444). No removal appears in the shown range, and \`targetChanged\` (477-487) resets source imports and selection but not this cache, so canvases for abandoned sheets and replaced sprites stay resident for the lifetime of the page.
- Refactor: Delete or scope the cache per sheet (clear entries for the previous sheetPath on target change) and drop the entry when a sprite is replaced or removed.
- Verification: Measure \`spriteImages.size\` after repeatedly editing sprites and switching targets; assert it stays bounded by the current sheet's import count.

<a id="rf-165"></a>

### RF-165: Budget check uses state.activeData instead of the passed target

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:424–426](../../src/ui/sseExtend.js#L424) — `checkTargetBudget(state.activeData.sheetPath, target.image.width * region.rows * target.rowHeight)`.
- Risk: \`placeComponent\` accepts \`target\` as a parameter and derives the packing region from it, but the budget is charged against \`state.activeData.sheetPath\`. If a caller passes a target other than the active sheet, the limit is attributed to the wrong sheet and the accounting for the real target is skipped.
- Refactor: Use \`target.data.sheetPath\` consistently with the rest of the function (as done at lines 444 and 460), or drop the parameter and resolve the target once at the top.
- Verification: Call placeComponent with a non-active target and assert the budget callback receives that target's sheetPath.

<a id="rf-166"></a>

### RF-166: Sheet growth logic duplicated in placeComponent and resizeSprite

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/sseExtend.js:429–437](../../src/ui/sseExtend.js#L429) — `const grown = canvas(target.image.width, region.rows * target.rowHeight)`.
- Risk: The same grow sequence (create canvas, fill '#000' when not transparent, drawImage old sheet, reassign target.image/target.rows) is repeated at lines 523-531 in resizeSprite. Any change to background handling, budget checks or row bookkeeping must be made twice, and the two copies already differ (only the resize path calls checkTargetBudget).
- Refactor: Extract a single \`growSheet(target, rows)\` helper used by both call sites, including the budget check, and have callers rely on it.
- Verification: Refactor then run existing pack/resize tests; add a case that grows the sheet from both paths and asserts identical canvas dimensions, background fill and \`target.rows\`.

<a id="rf-167"></a>

### RF-167: Programmatic field.value writes do not notify listeners

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:488–506](../../src/ui/sseExtend.js#L488) — `field('sseSizeRatio').value = value`.
- Risk: setAnchor, setSpriteAnchor and setSizeRatio write directly to DOM inputs (491, 498, 505). Assigning \`.value\` fires no 'input'/'change' event, so any listener or validation bound to those events never runs and the visible control can drift from the model when the API is driven programmatically.
- Refactor: Route control updates through a small helper that sets the value and dispatches the corresponding event, or bind controls to the model through a single render function.
- Verification: Attach a change listener to the anchor/size-ratio inputs in a DOM test, call the API methods, and assert the listener fires and the input value matches the returned state.

<a id="rf-168"></a>

### RF-168: Duplicated sprite cell enumeration loops

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/sseExtend.js:572–586](../../src/ui/sseExtend.js#L572) — `for (let x = 0; x < sprite.tileSpan.columns; x++) cells.push({ col: sprite.placedAt.column + x, row: sprite.placedAt.row + y })`.
- Risk: The identical rows/columns cell enumeration is written out in selectSprite (572-575) and removeSprite (583-586), and a third variant of the same traversal appears in compact (594-598 and 617-627). Any change to how tileSpan/placedAt map to grid coordinates must be applied in four places, and a missed edit silently desynchronizes selection from removal.
- Refactor: Extract a single \`spriteCells(sprite)\` helper (plus an offset variant for compact) and have all four call sites consume it.
- Verification: Refactor then run existing selection/removal tests unchanged; add a test asserting selectSprite and removeSprite derive the same cell list for a multi-tile sprite.

<a id="rf-169"></a>

### RF-169: newSheet bypasses the guard wrapper used by every other mutating API method

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:656–656](../../src/ui/sseExtend.js#L656) — `newSheet: options => api.createBlankSheet({ ...options, columns: options?.cols ?? 18, rowHeight: options?.tileSize ?? 64, borderWidth: 0 }),`.
- Risk: Every other state-changing method in this object is wrapped in \`guard\` (e.g. createBlankSheet at 714, setSplitRatio at 657), but newSheet is a bare arrow function. Validation failures from createBlankSheet therefore escape as raw rejections that skip the shared error reporting/emit path, and callers using \`.catch(() =&gt; {})\` (as in bind at 865) see no status message.
- Refactor: Wrap newSheet in the same guard helper and normalize its option mapping (cols/rows/tileSize) in one place so its error contract matches the rest of the API.
- Verification: Call api.newSheet with invalid dimensions and assert the error is surfaced through the status/emit path exactly as api.createBlankSheet does.

<a id="rf-170"></a>

### RF-170: Source sprite picking is mouse-only with no keyboard path

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** accessibility

- Evidence: [src/ui/sseExtend.js:805–810](../../src/ui/sseExtend.js#L805) — `sourceCanvas.addEventListener('click', event => {`.
- Risk: The only way to isolate or toggle a sprite is a pointer click on the canvas, which is not focusable and has no key handler; the canvas carries only an aria-label. Keyboard and switch-access users cannot trigger the primary editing action of this pane.
- Refactor: Expose an accessible alternative for the canvas action (focusable element with key activation plus a text/list control that selects the same sprite), keeping the pointer handler as a convenience path.
- Verification: Keyboard-only walkthrough of the extend panel: confirm a sprite can be isolated without a pointer device, and check the canvas/alternative control is reachable in tab order.

<a id="rf-171"></a>

### RF-171: Unguarded querySelector('p') dereference during source layout

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:817–818](../../src/ui/sseExtend.js#L817) — `(sourcePane.clientHeight ? Math.max(1, sourcePane.clientHeight - sourcePane.querySelector('p').offsetHeight) / image.height : 1)) })`.
- Risk: The fit-to-pane calculation dereferences the result of \`sourcePane.querySelector('p')\` directly. If the source pane markup lacks a paragraph child (or it is removed by a later template change), loading any source image throws a TypeError inside addSourceImage after the canvas has already been appended, leaving the pane in a half-initialized state.
- Refactor: Cache the caption element reference when the pane is built and guard the measurement (fallback offset when the element is missing) instead of querying the DOM on every load.
- Verification: Render the source pane without the caption element in a jsdom/harness test and call api.addSourceImage with a small data URL; assert it resolves and applies a finite scale.

<a id="rf-172"></a>

### RF-172: Collapsed panel relies solely on the inert property

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** accessibility

- Evidence: [src/ui/sseExtend.js:868–877](../../src/ui/sseExtend.js#L868) — `field('sseExtendContent').inert = !panel.open`.
- Risk: Visibility of the collapsed extend panel is enforced only by setting the \`inert\` IDL property (plus a CSS class). Browsers without \`inert\` support ignore the assignment, so the collapsed content stays in the tab order and remains reachable by screen-reader virtual cursor while \`aria-expanded\` reports false.
- Refactor: Pair the inert assignment with a supported fallback (toggling the hidden attribute or managing tabindex/aria-hidden) so collapsed content is consistently removed from the accessibility and focus tree.
- Verification: With the panel closed, tab through the document and assert focus never lands on a control inside sseExtendContent; repeat in a browser build lacking inert support.

<a id="rf-173"></a>

### RF-173: Silent .catch(() =&gt; {}) on mutating UI actions

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:902–911](../../src/ui/sseExtend.js#L902) — `field('sseSizeRatio').addEventListener('change', event => { api.setSizeRatio(Number(event.target.value)).catch(() => {}) })`.
- Risk: Rejections from setSizeRatio, selectSprite, removeSprite, resizeSprite and openSpriteMenu are discarded here, while file loading at lines 991/997/1003 routes to handleUiError. When a controller call fails, the control appears to work but nothing changes and no message is shown, so failures are indistinguishable from success.
- Refactor: Route all user-initiated action rejections through the existing handleUiError (or a shared status reporter) instead of empty catch blocks, keeping empty catches only where the controller already reports.
- Verification: Stub api.setSizeRatio/removeSprite to reject and assert the UI status region receives one error message per failed action.

<a id="rf-174"></a>

### RF-174: Resize dialog has no focus management or keyboard entry point

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** accessibility

- Evidence: [src/ui/sseExtend.js:917–942](../../src/ui/sseExtend.js#L917) — `menu.setAttribute('role', 'dialog')`.
- Risk: The element is announced as a dialog but has no aria-modal, no focus containment, and closeMenu (lines 927-930) only hides it, so focus stays inside a hidden container after Escape or Close. The menu is reachable only by click, contextmenu, or touch long-press (lines 956-975), giving keyboard-only users no way to open it.
- Refactor: Add a keyboard-openable trigger for the selected sprite, mark the dialog appropriately, trap Tab within it while open, and return focus to the canvas or the invoking control on close.
- Verification: Keyboard-only walkthrough: open the menu, Tab through controls, press Escape, and assert focus lands on a visible element; add an automated check that no focused element is inside a hidden subtree.

<a id="rf-175"></a>

### RF-175: Sprite hit-test predicate duplicated in three places

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/sseExtend.js:950–955](../../src/ui/sseExtend.js#L950) — `return currentTarget().imports.find(item => cell.col >= item.placedAt.column && cell.row >= item.placedAt.row`.
- Risk: The same bounding-box containment test is written out again at lines 909-910 of this file and in src/ui/sseTags.js lines 3-4. Any change to placement semantics (span fields, offsets, overlap rules) must be edited in three copies, and a missed copy makes click selection and tag toggling disagree about which sprite a cell belongs to.
- Refactor: Extract one exported helper (e.g. spriteAtCell(imports, col, row)) in a shared module and call it from the click handler, spriteAt, and toggleSpriteTag.
- Verification: Unit test the helper against a fixture with adjacent and overlapping spans; then grep the repo to confirm no remaining inline \`placedAt.column +\` containment expressions.

<a id="rf-176"></a>

### RF-176: copyComponentOnly repeats the full flood fill just to count holes

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** performance

- Evidence: [src/ui/sseIsolate.js:115–124](../../src/ui/sseIsolate.js#L115) — `const { holes } = copyComponentWithInterior({ width, data }, bbox, indices, count)`.
- Risk: For the innerCuts/transparent path, copyComponentOnly builds its pixel buffer and then calls copyComponentWithInterior, which allocates two more bbox-sized arrays and re-runs the edge-seeded flood fill. On large sheets (validateGrid allows up to 16 megapixels) this doubles allocation and traversal per isolated component.
- Refactor: Have the interior flood-fill routine return both the outside mask and the hole count, and let copyComponentOnly reuse that single pass instead of invoking the full copy routine.
- Verification: Benchmark isolateComponent on a fixed 2048x2048 fixture before/after and assert identical {bbox, pixels, area, holes} output.

<a id="rf-177"></a>

### RF-177: zoomSseView divides by the current scale without validating it

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseViewport.js:1–5](../../src/ui/sseViewport.js#L1) — `const ratio = scale / view.scale`.
- Risk: Only the incoming scale is clamped; if the supplied view has scale 0 or a non-finite scale, ratio becomes Infinity or NaN and the returned x/y offsets become non-finite, which then propagates into the stored viewport state and the rendered transform.
- Refactor: Validate and clamp the incoming view scale (and the resulting x/y) before computing the ratio, returning the unchanged view when the input is not finite.
- Verification: Table-driven unit test calling zoomSseView with view.scale of 0, NaN and undefined, asserting the result contains only finite numbers.

<a id="rf-178"></a>

### RF-178: Three parallel pinch implementations duplicate geometry and gesture state

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/sseViewport.js:74–105](../../src/ui/sseViewport.js#L74) — `const touchGeometry = touches => ({`.
- Risk: touchGeometry repeats the midpoint/distance math already in geometry (lines 27-31), and the touch path keeps its own touchPrevious/touchActive/suppressUntil state alongside the pointer path's pointers/previous/suppressUntil, so any fix to pinch math or click suppression must be applied in two places that can drift.
- Refactor: Extract one two-point geometry helper and one shared gesture-state module used by the pointer, touch and gesture handlers, keeping only the event translation per input type.
- Verification: Refactor test that drives synthetic pointer and touch pinch sequences through the shared helper and asserts identical resulting view transforms.

<a id="rf-179"></a>

### RF-179: Split divider exposes aria-valuenow on a role that does not support it

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** accessibility

- Evidence: [src/ui/sseViewport.js:125–134](../../src/ui/sseViewport.js#L125) — `divider.setAttribute('role', 'separator')`.
- Risk: The handle is focusable and reports aria-valuenow, but 'separator' is not a widget role and does not support value semantics, and aria-valuemin/aria-valuemax are never set, so assistive tech cannot announce the current or range of the resize position.
- Refactor: Use a widget role that supports value semantics (e.g. slider) with explicit min/max, or keep separator and expose the value through an accessible description that is updated with the ratio.
- Verification: Accessibility tree snapshot test asserting the divider exposes a role supporting aria-valuenow plus min/max, and that the value changes after an ArrowDown keypress.

<a id="rf-180"></a>

### RF-180: Viewport height units mixed between vh and dvh

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [styles/spriteSheetEditor.css:5–12](../../styles/spriteSheetEditor.css#L5) — `.config-modal__dialog.sprite-sheet-editor-modal { width: 100vw; max-width: 100vw; height: 100vh;`.
- Risk: The editor dialog is sized with 100vh here while styles/sseStandalone.css line 11 sizes the same dialog with 100dvh and line 392 of this file uses 100dvh for the popover; on mobile browsers where the visual viewport differs from the layout viewport, the 100vh dialog overflows the visible area and the inner overflow:hidden clips controls.
- Refactor: Standardise on dynamic viewport units (with a vh fallback declaration) for the editor dialog and popover so all full-height surfaces use the same unit.
- Verification: Open the editor in a mobile-emulated viewport with browser chrome and measure document scrollHeight against the visible viewport height; confirm no clipped sidebar controls.

<a id="rf-181"></a>

### RF-181: Focus indicator suppressed on the sheet-info button

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** accessibility

- Evidence: [styles/spriteSheetEditor.css:88–93](../../styles/spriteSheetEditor.css#L88) — `.sprite-sheet-editor__sheet-info-btn:focus-visible { border-color: #6bb8ff; color: #ffffff; outline: none; }`.
- Risk: Keyboard focus on the 16x16 info button is signalled only by a border/text colour change while the outline is explicitly removed, giving no clearly visible focus indicator for keyboard users.
- Refactor: Keep a visible focus ring (outline or box-shadow with sufficient offset) on :focus-visible for this control instead of suppressing the outline.
- Verification: Tab to the info button and capture a screenshot; verify a visible focus ring is present and that the popover still opens on keyboard focus.

<a id="rf-182"></a>

### RF-182: Active mode tab state conveyed by colour only

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** accessibility

- Evidence: [styles/spriteSheetEditor.css:128–131](../../styles/spriteSheetEditor.css#L128) — `.sprite-sheet-editor__mode-tab.is-active { background: #2f7d38; border-color: #4ca958; }`.
- Risk: The selected mode tab is distinguished from unselected tabs purely by background and border colour, so the current mode is not perceivable without colour discrimination.
- Refactor: Add a non-colour cue for the active tab (weight, underline/inset marker, or icon) alongside the existing colour treatment.
- Verification: Render the tab bar in greyscale and confirm the active tab is still identifiable; check the tab exposes an accessible selected state.

<a id="rf-183"></a>

### RF-183: Hardcoded z-index overrides the popover stacking token

**Status:** Proposed · **Priority:** Medium · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [styles/spriteSheetEditor.css:392–392](../../styles/spriteSheetEditor.css#L392) — `.sprite-sheet-editor__sheet-info-popover { z-index: 10000; max-height: calc(100dvh - 16px); overflow: auto; }`.
- Risk: The popover's z-index is set to var(--z-modal-popover) at line 108 but later overwritten with the literal 10000, so the shared stacking token no longer controls this element and it can render above or below other modal layers that use the token.
- Refactor: Remove the literal z-index from the later rule and keep the single token declaration, or move all popover layering into one rule that uses the token.
- Verification: Grep the stylesheet for z-index literals and confirm the popover resolves to var(--z-modal-popover); open the popover over another modal and check computed stacking order.

<a id="rf-184"></a>

### RF-184: Native shell lifecycle listeners are never removable

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** reliability

- Evidence: [src/nativeShell.js:14–17](../../src/nativeShell.js#L14) — `doc.addEventListener('visibilitychange', () => {`.
- Risk: startNativeShell registers anonymous visibilitychange and pagehide handlers and returns nothing, so there is no way to unbind them and no guard against being called twice; a second call leaves two pause handlers that each click the pause button.
- Refactor: Return a teardown function that removes both listeners, or make the function idempotent with a module-level initialized flag similar to the pattern used in deviceLifecycle.js.
- Verification: Call startNativeShell twice in a jsdom test, fire visibilitychange with document.hidden true, and assert the pause handler runs exactly once; then call the returned teardown and assert no further invocations.

<a id="rf-185"></a>

### RF-185: Encoder worker is permanently discarded after any transient failure

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** reliability

- Evidence: [src/storage/checkpointEncoder.js:56–63](../../src/storage/checkpointEncoder.js#L56) — `this.worker?.terminate() this.worker = null`.
- Risk: dispose() terminates the worker and nulls it, and workerFactory is only invoked in the constructor, so a single onerror, postMessage throw, or timeout permanently downgrades every later encode to the synchronous main-thread fallback for the lifetime of the instance.
- Refactor: Separate 'cancel current jobs' from 'destroy encoder': allow lazy re-creation of the worker on the next encode after a dispose, or expose an explicit reset that calls workerFactory again.
- Verification: Test that injects a failing workerFactory result, triggers dispose, then asserts a subsequent encode either recreates a worker via the factory or documents the permanent fallback; measure that fallback is not used after recovery.

<a id="rf-186"></a>

### RF-186: Worker error replies can be discarded when id is missing

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** reliability

- Evidence: [src/storage/checkpointEncoding.worker.js:27–29](../../src/storage/checkpointEncoding.worker.js#L27) — `globalThis.postMessage({ id: data.id, error: error.message })`.
- Risk: Failures raised while handling 'reset' or 'configuration' messages are posted with data.id, which is undefined for those message types. The encoder's onmessage handler looks up this.pending.get(undefined), finds nothing, and returns, so the failure is invisible and the worker keeps stale rows/configuration state.
- Refactor: Post a typed failure message that does not depend on a request id (for example a 'workerError' event) and handle it in CheckpointEncoder by disposing or rejecting the affected generation, rather than relying on id correlation.
- Verification: Test that sends a 'reset' with an invalid height and asserts the encoder surfaces an error or disposes instead of leaving pending jobs unresolved.

<a id="rf-187"></a>

### RF-187: Resize handlers trigger unthrottled DOM probing and timer accumulation

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** performance

- Evidence: [src/ui/deviceLifecycle.js:79–93](../../src/ui/deviceLifecycle.js#L79) — `window.setTimeout(() => syncSafeAreaInsets(), 650)`.
- Risk: scheduleSafeAreaInsetSync is called from updateMobileLayoutClasses, which is bound to window resize, pageshow and visualViewport resize. Each invocation appends a probe element, forces a synchronous getComputedStyle read, writes four CSS custom properties, and schedules one rAF plus three timers, so a continuous resize drag queues many overlapping probes and forced layouts.
- Refactor: Coalesce safe-area syncing behind a single pending flag or rAF/throttle window, and reuse one persistent probe element instead of creating and removing a node per sync.
- Verification: Instrument syncSafeAreaInsets call counts and probe insertions while dispatching 60 synthetic resize events; assert the count is bounded (for example one per animation frame) and no timers remain pending afterwards.

<a id="rf-188"></a>

### RF-188: Duplicated standalone detection with unguarded matchMedia

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** maintainability

- Evidence: [src/ui/deviceLifecycle.js:185–188](../../src/ui/deviceLifecycle.js#L185) — `const standaloneMatch = typeof window.matchMedia === 'function'`.
- Risk: Standalone detection is implemented twice: persistentStorage.js wraps matchMedia in try/catch because it can throw in locked-down webviews, while deviceLifecycle.js calls window.matchMedia directly in initDeviceLifecycle and updateStandaloneClass. The two paths can also disagree, and the unguarded calls throw instead of degrading.
- Refactor: Reuse the single isStandaloneDisplayMode helper from src/pwa/persistentStorage.js in deviceLifecycle and delete the local matchMedia/navigator.standalone duplication.
- Verification: Unit test both modules with a window whose matchMedia throws and with navigator.standalone true, asserting identical results and no exception from the lifecycle path.

<a id="rf-189"></a>

### RF-189: Document-wide multi-touch preventDefault blocks pinch zoom

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** accessibility

- Evidence: [src/ui/deviceLifecycle.js:202–206](../../src/ui/deviceLifecycle.js#L202) — `if (event.touches && event.touches.length > 1) { event.preventDefault() }`.
- Risk: The non-passive touchstart listener cancels every two-or-more-finger gesture on the whole document, which suppresses pinch-zoom and other multi-touch input everywhere, including on content the user may need to magnify.
- Refactor: Restrict the suppression to the game canvas or a specific container instead of document, or rely on touch-action alone, so multi-touch gestures remain available on the rest of the page.
- Verification: Dispatch a synthetic two-finger touchstart on a non-canvas element and assert defaultPrevented is false, and on the canvas element and assert it is true.

<a id="rf-190"></a>

### RF-190: Object.hasOwn used despite explicit older-browser fallbacks elsewhere

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** reliability

- Evidence: [src/ui/saveEditorFormat.js:11–11](../../src/ui/saveEditorFormat.js#L11) — `const input = value?.gameState && !Object.hasOwn(value, 'state') ? { state: value } : value`.
- Risk: Object.hasOwn (also used at line 27) is unavailable in browsers older than Chrome 93 / Safari 15.4 / Firefox 92, where it throws TypeError. The same module deliberately provides a pako fallback for browsers without CompressionStream (lines 45-48) and the e2e suite exercises that path, so the editor import path is inconsistent with the stated compatibility target and fails outright on those browsers.
- Refactor: Route own-property checks through a single shared helper (Object.prototype.hasOwnProperty.call) used across the save modules, so the compatibility surface is defined in one place.
- Verification: Add a lint rule or unit test that runs parseSaveEditorSource/buildEditedSave with Object.hasOwn deleted from Object, asserting the wrapper-detection and protected-key paths still behave.

<a id="rf-191"></a>

### RF-191: Capture-phase scroll and resize handlers force synchronous layout on every event

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** performance

- Evidence: [src/ui/saveOverviewPopover.js:25–26](../../src/ui/saveOverviewPopover.js#L25) — `document.addEventListener('scroll', positionPanel, true)`.
- Risk: positionPanel reads panel.offsetWidth/offsetHeight and current.row.getBoundingClientRect() (lines 37-39) and then writes panel.style.left/top (lines 48-49). Bound in the capture phase on document, it runs for every scroll event anywhere in the app plus every resize, interleaving layout reads with style writes and forcing reflow on each event while the popover is open.
- Refactor: Coalesce repositioning into a single requestAnimationFrame per event and early-return when the popover is hidden, or reposition only on scroll of the popover's own scroll container.
- Verification: Measure long-task/forced-reflow counts (e.g. Performance API or Chrome tracing) while scrolling with the popover open, before and after the change.

<a id="rf-192"></a>

### RF-192: Popover rows are updated by hard-coded array indices

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** maintainability

- Evidence: [src/ui/saveOverviewPopover.js:107–120](../../src/ui/saveOverviewPopover.js#L107) — `if (entry.readStoredSize) entry.rows[0][1] = 'Calculating…'`.
- Risk: The stored-size cell is addressed as rows[0] (lines 107, 112, 115) and the download-size cell as rows[entry.rows.length - 1] (line 120), while the row array is produced by saveOverviewRows in another module. Any reordering or added row in that producer silently writes the placeholder or result into the wrong row instead of failing.
- Refactor: Have saveOverviewRows return named row handles (or keyed objects) and update cells by key, so the popover does not depend on positional ordering.
- Verification: Unit test that reorders the producer output and asserts each placeholder/result still lands on its own labelled row.

<a id="rf-193"></a>

### RF-193: Save overview popover has no teardown for global or per-row listeners

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** reliability

- Evidence: [src/ui/saveOverviewPopover.js:149–164](../../src/ui/saveOverviewPopover.js#L149) — `element.addEventListener('pointerenter', hover)`.
- Risk: attachSaveOverview registers pointerenter/pointerleave/focus/blur/click handlers on the supplied elements and returns no dispose function, while getPanel() binds document pointerdown/keydown/scroll and window resize once (lines 17-27) and never unbinds them. Re-attaching after a save-list re-render stacks duplicate handlers on new nodes and the module-level \`current\`/\`panel\` keep references to DOM nodes and save objects alive.
- Refactor: Have attachSaveOverview return a detach function that removes the per-element handlers, and add a module-level teardown that removes the document/window listeners and drops \`current\`/\`panel\` when the last row detaches.
- Verification: Unit test that attaches, detaches, then dispatches pointerenter/click on the same elements and asserts the show/hide side effects fire at most once; assert listener counts via a spy on addEventListener/removeEventListener.

<a id="rf-194"></a>

### RF-194: Tutorial storage write failures are swallowed with no caller signal

**Status:** Proposed · **Priority:** Medium · **Domain:** storage-and-lifecycle · **Type:** reliability

- Evidence: [src/ui/tutorialSystem/storage.js:14–19](../../src/ui/tutorialSystem/storage.js#L14) — `window.logger?.warn?.('Failed to write tutorial storage:', err)`.
- Risk: writeToStorage returns undefined and only logs when setStoredItem throws, so callers cannot distinguish a persisted tutorial step from a lost one; progress silently reverts on reload. The optional-call chain on window.logger also means the failure is invisible when no logger is installed.
- Refactor: Return a boolean (or throw a typed storage error) from writeToStorage so the tutorial UI can surface a status message, and log unconditionally rather than through an optional logger.
- Verification: Unit test with setStoredItem stubbed to throw, asserting writeToStorage reports failure and the caller renders a visible warning.

<a id="rf-195"></a>

### RF-195: Sound cache exposes its internal pending map

**Status:** Proposed · **Priority:** Low · **Domain:** asset-loading-caches · **Type:** maintainability

- Evidence: [src/audio/decodedSoundCache.js:35–35](../../src/audio/decodedSoundCache.js#L35) — `get pending() { return pending },`.
- Risk: shareInflightDecode relies on mutating this map (delete at lines 92 and 96), and any other consumer can also mutate or clear it, so the in-flight deduplication invariant is not enforced by the cache API.
- Refactor: Keep the pending map private and expose narrow operations (e.g. takePending/settlePending) used by shareInflightDecode, so cache state changes go through one owner.
- Verification: Refactor test: assert cache.pending is no longer writable from outside and that shareInflightDecode still deduplicates two concurrent loads of the same key into one loader call.

<a id="rf-196"></a>

### RF-196: Abort path of loadPreparedImage is untested

**Status:** Proposed · **Priority:** Low · **Domain:** asset-loading-caches · **Type:** testability

- Evidence: [tests/unit/assetLoading.test.js:39–57](../../tests/unit/assetLoading.test.js#L39) — `it.each(['network', 'decode'])('[U00203] bounds a hanging image %s and removes handlers'`.
- Risk: The image tests cover timeout, load and error, but never pass a signal, so onAbort (imagePreparation.js line 54), the abort listener registration (line 65) and the throwIfAborted guards (lines 13, 31) have no coverage. A regression that drops the abort listener or fails to reject on an already-aborted signal would pass the suite.
- Refactor: Add cases that pass an AbortController signal: one aborted before the call, one aborted while the image is pending, and one aborted during decode, asserting rejection with an AbortError and that load/error handlers are removed.
- Verification: Run the new vitest cases against imagePreparation.js and confirm they fail if the signal?.addEventListener line is removed.

<a id="rf-197"></a>

### RF-197: Redundant loop with unused index in draw assertion

**Status:** Proposed · **Priority:** Low · **Domain:** asset-loading-caches · **Type:** maintainability

- Evidence: [tests/unit/decorativeOrientationCache.test.js:23–24](../../tests/unit/decorativeOrientationCache.test.js#L23) — `for (let i = 0; i < 10; i++) expect(cache.draw(ctx, Math.PI / 2, 100, 100, 20)).toBe(true)`.
- Risk: The loop variable is never used and every iteration asserts the identical call, so nine of the ten iterations add no distinct coverage while implying that varied inputs were exercised; readers may mistake this for a repeated-draw stress check.
- Refactor: Replace the loop with a single draw assertion, and if repeated-draw stability is the intent, vary the angle or size per iteration and assert the drawImage target index changes accordingly.
- Verification: Re-run the suite after the edit; coverage of cache.draw and the createCanvas call-count assertion must remain unchanged.

<a id="rf-198"></a>

### RF-198: Index-mapping test bundles pure function and cache construction

**Status:** Proposed · **Priority:** Low · **Domain:** asset-loading-caches · **Type:** testability

- Evidence: [tests/unit/decorativeOrientationCache.test.js:28–39](../../tests/unit/decorativeOrientationCache.test.js#L28) — `const cache = createDecorativeOrientationCache(source, { createCanvas, angleCount: 32 })`.
- Risk: One test mixes six pure decorativeOrientationIndex cases with a separate assertion that the cache allocates 32 canvases. A failure in angle wrapping and a failure in allocation budgeting report under the same title, slowing diagnosis, and the invalid-count case (7) is only checked on the pure function, never on the factory.
- Refactor: Split into a pure-function test for decorativeOrientationIndex and a factory test for angleCount handling, and add a factory case asserting an invalid angleCount is rejected before allocation.
- Verification: Run the two new tests separately; confirm each fails independently when the corresponding source behavior is broken.

<a id="rf-199"></a>

### RF-199: Unexplained magic constant in diagonal fit assertion

**Status:** Proposed · **Priority:** Low · **Domain:** asset-loading-caches · **Type:** maintainability

- Evidence: [tests/unit/decorativeOrientationCache.test.js:44–49](../../tests/unit/decorativeOrientationCache.test.js#L44) — `expect(Math.hypot(width, height)).toBeCloseTo(62)`.
- Risk: The expected diagonal of 62 is an undocumented derivation from the 64px tile (an implicit padding margin). The relationship between pixelSize and the fitted diagonal is not expressed anywhere in the test, so a legitimate padding change silently fails or a wrong padding value silently passes.
- Refactor: Name the expected inset/margin as a local constant and compute the expected diagonal from pixelSize and that constant, so the geometry contract is stated rather than implied.
- Verification: Adjust the named margin constant and confirm the assertion tracks it; run the suite to confirm the fitted width/height still satisfy the 2:1 aspect check.

<a id="rf-200"></a>

### RF-200: Diagnostic sprite sampling advances the displayed progress as a side effect

**Status:** Proposed · **Priority:** Low · **Domain:** boot-and-release-presentation · **Type:** testability

- Evidence: [src/ui/bootProgress.js:388–395](../../src/ui/bootProgress.js#L388) — `shown: Math.round(boot.sample() * 1000) / 10`.
- Risk: sample() mutates \`displayed\` and \`lastSampleAt\`, so enabling __RECORD_BOOT_TIMING changes the progress value the UI shows and makes recorded values depend on how often reportBootSprites is called; the samples array also grows without bound for the boot session.
- Refactor: Read the current displayed value through a pure getter for diagnostics instead of calling the mutating sample(), and cap or reset the sample buffer.
- Verification: Test: with recording enabled and disabled, run the same sprite report sequence and assert identical painted percentages.

<a id="rf-201"></a>

### RF-201: Synchronous bootSpan failures record no error mark

**Status:** Proposed · **Priority:** Low · **Domain:** boot-and-release-presentation · **Type:** testability

- Evidence: [src/ui/bootTiming.js:20–33](../../src/ui/bootTiming.js#L20) — `const result = fn()`.
- Risk: Only the promise branch emits \`${name}:error\`. If fn throws synchronously, the trace ends with a dangling \`:start\` entry, so timing analysis of a failed boot cannot tell which span threw.
- Refactor: Wrap the synchronous call so a thrown error emits the error mark before rethrowing, mirroring the rejection handler.
- Verification: Test: call bootSpan with a function that throws and assert marks contain both \`${name}:start\` and \`${name}:error\`.

<a id="rf-202"></a>

### RF-202: Default kicker and detail strings duplicated in three places

**Status:** Proposed · **Priority:** Low · **Domain:** boot-and-release-presentation · **Type:** maintainability

- Evidence: [src/ui/loadingScreen.js:163–164](../../src/ui/loadingScreen.js#L163) — `state.kicker = options.kicker || 'Patrick Beyer Software'`.
- Risk: The same literal defaults appear in the initial state object (lines 9-10), as render() fallbacks (lines 101-102) and again here, so changing the copy requires three coordinated edits and any missed site shows inconsistent text.
- Refactor: Define the defaults once as named constants and reference them from the initial state, render fallbacks and showLoadingScreen.
- Verification: Grep for the literal strings to confirm a single definition, plus a render test with empty options asserting the shared default text.

<a id="rf-203"></a>

### RF-203: Full-frame pixel read runs synchronously on the render path

**Status:** Proposed · **Priority:** Low · **Domain:** boot-and-release-presentation · **Type:** performance

- Evidence: [src/ui/milestoneVideoCrop.js:135–140](../../src/ui/milestoneVideoCrop.js#L135) — `const image = detectCtx.getImageData(0, 0, width, height)`.
- Risk: writeMilestoneVideoSourceRect is documented as a per-frame call, and its first invocation for an unconfigured clip performs a full-resolution drawImage plus getImageData (960x576 is roughly 2.2 MB of RGBA) plus a scan, all synchronously inside that frame. Each newly seen clip therefore costs one long main-thread block.
- Refactor: Draw the frame into a downscaled offscreen canvas before reading pixels, or schedule detection off the first frame request and fall back to the full frame until a result exists.
- Verification: Measure the duration of the first writeMilestoneVideoSourceRect call for an unconfigured clip and compare against the steady-state call duration.

<a id="rf-204"></a>

### RF-204: Detection cache is never revalidated after a bad first frame

**Status:** Proposed · **Priority:** Low · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/milestoneVideoCrop.js:193–202](../../src/ui/milestoneVideoCrop.js#L193) — `if (!entry || entry.base !== base || entry.videoWidth !== videoWidth || entry.videoHeight !== videoHeight) {`.
- Risk: The cached entry is only invalidated by base name and pixel dimensions. Detection samples whatever frame is current when the rect is first requested, so a fade-in or otherwise unrepresentative frame produces a crop that is stored and reused for the whole session with no way to retry.
- Refactor: Record the media time or readyState used for detection and allow one re-detection when the sampled frame is not yet representative, or gate detection on a decoded-frame condition.
- Verification: Feed a stub video whose first sampled frame is fully dark and whose later frame has bars; assert the rect changes after re-detection instead of staying null.

<a id="rf-205"></a>

### RF-205: Whole release history is re-serialized to localStorage on every boot

**Status:** Proposed · **Priority:** Low · **Domain:** boot-and-release-presentation · **Type:** performance

- Evidence: [src/ui/releaseDigest.js:95–100](../../src/ui/releaseDigest.js#L95) — `writeBootStorage(LAST_RELEASES_KEY, JSON.stringify(entries))`.
- Risk: completeBoot performs five synchronous localStorage writes during boot, including a JSON.stringify of the entire merged release list. The snapshot grows with every release and is never trimmed, so boot-time serialization and storage usage increase monotonically; writeBootStorage also swallows quota errors (line 34), so an oversized snapshot fails silently and the next boot falls back to the less precise digest path.
- Refactor: Store only the fields the digest comparison needs (version plus category note arrays), cap the number of retained releases, and surface or log a storage-write failure instead of ignoring it.
- Verification: Measure completeBoot duration and stored payload size with a synthetic 200-release entry list, and assert the snapshot stays bounded and the digest path still resolves after a simulated setItem quota failure.

<a id="rf-206"></a>

### RF-206: Pause applied for docs with no resume path in module

**Status:** Proposed · **Priority:** Low · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/userDocs.js:11–22](../../src/ui/userDocs.js#L11) — `gameState.gamePaused = true`.
- Risk: pauseForDocument mutates shared game state and the pause icon on modal open and on visibility change, but closeDocsModal contains no corresponding restore, so the paused state persists after the dialog is dismissed with no signal in this module.
- Refactor: Make the pause/resume transition explicit and symmetric, either restoring state on close or documenting the owning module that resumes it.
- Verification: Test that opens the docs modal, closes it, and asserts the pause state and icon match the pre-open values or the documented owner restores them.

<a id="rf-207"></a>

### RF-207: Unguarded DOM and URL parsing in iframe click handler

**Status:** Proposed · **Priority:** Low · **Domain:** boot-and-release-presentation · **Type:** reliability

- Evidence: [src/ui/userDocs.js:36–42](../../src/ui/userDocs.js#L36) — `const link = event.target.closest('a')`.
- Risk: The handler assumes event.target is an Element and that link.href is always an absolute URL; a non-element target or a non-resolvable href raises a TypeError or URL error inside the listener, aborting the close-on-root-link behaviour.
- Refactor: Guard the target with an Element check and parse the href with a base URL inside a try/catch, returning quietly on failure.
- Verification: jsdom test dispatching a click whose target is a non-element node and a click on an anchor with an unparseable href, asserting no exception propagates.

<a id="rf-208"></a>

### RF-208: Implicit global openUserDocs entry point

**Status:** Proposed · **Priority:** Low · **Domain:** boot-and-release-presentation · **Type:** maintainability

- Evidence: [src/ui/userDocs.js:107–107](../../src/ui/userDocs.js#L107) — `window.openUserDocs = section => openDocsModal(modal, iframe, typeof section === 'string' ? section : '')`.
- Risk: The only external API of this module is attached to window with no removal or re-init guard, so repeated initUserDocs calls silently overwrite it and callers depend on an undeclared global that static analysis cannot trace.
- Refactor: Export the open function as a module API (or register it through a small named registry) instead of assigning to window.
- Verification: Grep for window.openUserDocs consumers and add a test that calls initUserDocs twice, asserting the registered opener still targets the current modal instance.

<a id="rf-209"></a>

### RF-209: Notification classification keyed on exact message strings

**Status:** Proposed · **Priority:** Low · **Domain:** general-diagnostics-and-forms · **Type:** maintainability

- Evidence: [src/ui/notificationHistory.js:18–33](../../src/ui/notificationHistory.js#L18) — `'Cannot build while game is paused. Press Start to begin.': 'paused',`.
- Risk: pushNotification (line 227) resolves owner metadata by looking up the literal message text in NEUTRAL_CODES. Any wording, punctuation or localization change at the emit site silently stops producing ownerEvent, disabling dedupe, MCP projection and focusLatestOwnNotification without any error.
- Refactor: Emit a stable event kind/code from the producer and pass it in options, keeping the message only as display text; if the table must stay, add a test that asserts every key matches a message produced elsewhere.
- Verification: Add a test that pushes each NEUTRAL_CODES message and asserts ownerMetadata returns a non-null event with the mapped kind, so a copy change fails the suite.

<a id="rf-210"></a>

### RF-210: Mini scale custom property used without fallback

**Status:** Proposed · **Priority:** Low · **Domain:** general-diagnostics-and-forms · **Type:** reliability

- Evidence: [src/ui/policies/swipePicker.css:187–199](../../src/ui/policies/swipePicker.css#L187) — `width: calc(100% * var(--swipe-mini-scale)); height: calc(var(--swipe-height) * var(--swipe-mini-scale));`.
- Risk: \`--swipe-mini-scale\` is consumed in calc() with no fallback here and also as a divisor at line 196 and inside the \`--swipe-row\` min() at line 166. If the property is unset or zero when the mini element is first laid out, those declarations become invalid at computed-value time and the mini preview collapses or mis-sizes instead of degrading to a sane default.
- Refactor: Declare a default value for \`--swipe-mini-scale\` on the picker root and provide fallbacks in the calc() usages so layout is defined before any script assigns the scale.
- Verification: Render the mini picker with the scale variable unset and with 0, and assert the mini bank keeps a non-zero, correctly scaled bounding box.

<a id="rf-211"></a>

### RF-211: Context menu suppressed across the whole picker layer

**Status:** Proposed · **Priority:** Low · **Domain:** general-diagnostics-and-forms · **Type:** accessibility

- Evidence: [src/ui/policies/swipePicker.js:414–414](../../src/ui/policies/swipePicker.js#L414) — `layer.addEventListener('contextmenu', event => event.preventDefault())`.
- Risk: The blanket preventDefault applies to every descendant of the layer, including the status and summary text, removing the native context menu (copy, translate, inspect) that assistive and desktop users rely on for reading picker output.
- Refactor: Restrict the suppression to the gesture surfaces that actually need it (the bank/mini rows) rather than the entire layer.
- Verification: Right-click inside a row and assert the menu is suppressed; right-click on the summary/status text and assert the native menu still opens.

<a id="rf-212"></a>

### RF-212: Sentence generation is not separable from DOM mutation

**Status:** Proposed · **Priority:** Low · **Domain:** general-diagnostics-and-forms · **Type:** testability

- Evidence: [src/ui/policies/swipeSummary.js:8–8](../../src/ui/policies/swipeSummary.js#L8) — `export function renderSwipeSummary(container, { policy, form, edit, currentKey })`.
- Risk: The only exported entry point both computes the summary and writes to a live container (including scroll and layout reads), so the wording logic cannot be exercised without constructing a full form DOM, which discourages regression tests for the sentence text.
- Refactor: Extract a pure builder that takes the policy, form data, and an edit-key resolver and returns the sentence parts, leaving the exported render function as a thin DOM adapter.
- Verification: Add unit tests asserting generated sentence text for representative policies against the pure builder, with no DOM fixture required.

<a id="rf-213"></a>

### RF-213: Production audio behaviour keyed to test-only globals and query flags

**Status:** Proposed · **Priority:** Low · **Domain:** general-diagnostics-and-forms · **Type:** maintainability

- Evidence: [src/utils/headlessAudioMute.js:3–7](../../src/utils/headlessAudioMute.js#L3) — `return Boolean(search && /[?&](heavyBattle|e2eIosBenchmark)=1(?:&|$)/.test(search))`.
- Risk: Muting is decided at runtime from a build-time env var, a global test hook, \`navigator.webdriver\`, and gameplay/benchmark query parameters. A real user opening a URL containing \`heavyBattle=1\` gets silent audio with no indication, and the test hooks are unreachable from configuration.
- Refactor: Gate the test-only branches behind an explicit build flag or a single injected configuration object, and keep the query-parameter rule documented and limited to non-user-facing modes.
- Verification: Unit tests for each branch (env var, global boolean, webdriver, query string) plus a check that a production build without the flag returns false for all inputs.

<a id="rf-214"></a>

### RF-214: Expired sessions are only purged on quota-window reset

**Status:** Proposed · **Priority:** Low · **Domain:** generic-network-storage · **Type:** performance

- Evidence: [scripts/lib/resumableSqliteStore.mjs:37–49](../../scripts/lib/resumableSqliteStore.mjs#L37) — `db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(stamp)`.
- Risk: The only expiry cleanup runs inside the branch that resets the 60-minute creation quota, so between resets expired rows accumulate in \`sessions\` and are scanned by the primary-key lookup path; long-running processes grow the file without bound.
- Refactor: Move expiry deletion into a periodic maintenance step (or run it on every \`allowCreate\` call with a bounded batch) so retention does not depend on quota-window boundaries.
- Verification: Insert rows with past \`expires_at\`, call \`allowCreate\` repeatedly with an injected \`now\`, and measure that the \`sessions\` row count stays bounded.

<a id="rf-215"></a>

### RF-215: Corrupt stored payload throws from getWithMetadata

**Status:** Proposed · **Priority:** Low · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [scripts/lib/resumableSqliteStore.mjs:51–55](../../scripts/lib/resumableSqliteStore.mjs#L51) — `return { data: JSON.parse(row.payload), etag: String(row.revision) }`.
- Risk: \`JSON.parse\` is unguarded, so a truncated or hand-edited row makes \`getWithMetadata\` reject with a SyntaxError instead of a defined 'not found' result, and the offending row is never repaired or removed.
- Refactor: Wrap the parse in a try/catch that treats an unparseable payload as a missing/expired session and optionally deletes the row inside a transaction.
- Verification: Seed a row with invalid JSON directly via SQL, then assert \`getWithMetadata\` resolves to null rather than rejecting.

<a id="rf-216"></a>

### RF-216: Private-address classification returns false for non-IPv4 input

**Status:** Proposed · **Priority:** Low · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/network/iceSummary.js:61–76](../../src/network/iceSummary.js#L61) — `if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) { return false }`.
- Risk: Any address that is not dotted-quad IPv4 falls through to false, so IPv6 private/documentation ranges other than ::1, fe80:, fc and fd (for example 2001:db8::/32) and IPv4 ranges outside the four listed blocks are reported as public in the candidate summary. summarizeIceCandidate (line 102) then reports privateOrLoopback: false for those candidates, understating local-address counts in diagnostics.
- Refactor: Split the check into explicit IPv4 and IPv6 parsers and return an 'unknown' classification for inputs neither parser recognises, instead of defaulting to public.
- Verification: Table-driven unit test over IPv4 and IPv6 literals (private, loopback, link-local, documentation, public) asserting the expected classification, including a case for a non-IP hostname.

<a id="rf-217"></a>

### RF-217: Host button hidden on offline with no symmetric restore

**Status:** Proposed · **Priority:** Low · **Domain:** generic-network-storage · **Type:** reliability

- Evidence: [src/ui/multiplayerPresenceUi.js:189–189](../../src/ui/multiplayerPresenceUi.js#L189) — `if (offline && becomeHost) becomeHost.hidden = true`.
- Risk: The offline callback only sets \`becomeHost.hidden = true\`; there is no branch that clears it when connectivity returns. Unless a later full re-render resets the element, the control stays hidden after the user comes back online, and the direct DOM write bypasses whatever render path owns that element.
- Refactor: Set the hidden state from the current offline value in both directions (\`becomeHost.hidden = offline\`) or delegate it to the render function that owns the element.
- Verification: Test that toggles offline -&gt; online and asserts \`becomeHost.hidden\` is false again after the second snapshot event.

<a id="rf-218"></a>

### RF-218: Offline quick-match state set in two places with duplicated logic

**Status:** Proposed · **Priority:** Low · **Domain:** generic-network-storage · **Type:** maintainability

- Evidence: [src/ui/multiplayerPresenceUi.js:208–208](../../src/ui/multiplayerPresenceUi.js#L208) — `setQuickMatchEnabled(!isEffectivelyOffline())`.
- Risk: The same \`isEffectivelyOffline()\` -&gt; \`setQuickMatchEnabled\` mapping is written inline at line 208 and again inside the offline subscription at lines 187-188. Any future rule change (e.g. also disabling another control) must be applied in both spots or the initial and updated states diverge.
- Refactor: Extract a single \`applyOfflineState(offline)\` helper used by both the initial call and the subscription callback.
- Verification: Unit test asserting the quick-match flag after setup and after an offline snapshot event produce identical state via one shared code path.

<a id="rf-219"></a>

### RF-219: Group selection fails silently when handler or map grid is missing

**Status:** Proposed · **Priority:** Low · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [src/ui/mobileControlGroups.js:76–86](../../src/ui/mobileControlGroups.js#L76) — `if (!keyboardHandler) return if (!gameState.mapGrid || !gameState.mapGrid.length) return`.
- Risk: handleSelectGroup returns without any user feedback when the keyboard handler or map grid is unavailable, while the assign path notifies via ensureSelectionAvailable, so a tap on a group button can appear to do nothing with no diagnostic.
- Refactor: Return a status from handleSelectGroup and surface the same notification used by the assign path (or log a consistent warning) so failure modes are observable and symmetric.
- Verification: Test with gameState.mapGrid empty that tapping a group button produces the expected notification or logged reason instead of a silent return.

<a id="rf-220"></a>

### RF-220: Inconsistent isConnected guard for saveLoadMenu and statsSection

**Status:** Proposed · **Priority:** Low · **Domain:** input-layout-and-accessibility · **Type:** reliability

- Evidence: [src/ui/mobileLayout.js:256–276](../../src/ui/mobileLayout.js#L256) — `if (!mobileLayoutState.saveLoadMenu) {`.
- Risk: Unlike the surrounding blocks that re-query when the cached node is disconnected, these two blocks only check for a null cache, so a save/load menu or stats section removed and re-created by other code leaves a stale detached reference that later reparenting logic will act on.
- Refactor: Apply the same '|| !element.isConnected' condition used by the other blocks, ideally via the shared resolver proposed for this function.
- Verification: Test that replacing #saveLoadMenu and #stats in the DOM with new nodes causes ensureMobileLayoutElements to re-cache the connected elements.

<a id="rf-221"></a>

### RF-221: Perk flyout force-closed during reparent without focus handling

**Status:** Proposed · **Priority:** Low · **Domain:** input-layout-and-accessibility · **Type:** accessibility

- Evidence: [src/ui/mobileLayout.js:770–784](../../src/ui/mobileLayout.js#L770) — `if (menu) menu.hidden = true`.
- Risk: placePortraitPerkControl hides the perk menu and resets aria-expanded whenever the control is moved between the status row and the portrait HUD. If focus is inside the open menu at that moment, the focused element becomes hidden and focus falls back to the document body, losing the user's position.
- Refactor: Move focus to the perk chip when the menu is force-closed, or dismiss the menu through its existing close routine before reparenting.
- Verification: Test: open the perk menu, focus an item inside it, trigger a condensed-layout switch, then assert document.activeElement is the perk chip and aria-expanded is 'false'.

<a id="rf-222"></a>

### RF-222: Duplicated music button ordering logic across layout branches

**Status:** Proposed · **Priority:** Low · **Domain:** input-layout-and-accessibility · **Type:** maintainability

- Evidence: [src/ui/mobileLayout.js:1007–1010](../../src/ui/mobileLayout.js#L1007) — `const musicNextButton = document.getElementById('musicNextButton')`.
- Risk: The same lookup and nextSibling reordering of musicNextButton is repeated in the landscape branch (1007-1010) and the portrait branch (1046-1049), so ordering rules must be edited in two places and can drift.
- Refactor: Extract a single helper that positions musicNextButton relative to the music button and call it from both branches.
- Verification: Unit test asserting musicButton.nextSibling is musicNextButton after applyMobileSidebarLayout in both landscape and portrait modes.

<a id="rf-223"></a>

### RF-223: E2E layout check uses a fixed sleep and discards a computed value

**Status:** Proposed · **Priority:** Low · **Domain:** input-layout-and-accessibility · **Type:** testability

- Evidence: [tests/e2e/mobilePortraitActions.test.js:26–37](../../tests/e2e/mobilePortraitActions.test.js#L26) — `await page.waitForTimeout(350)`.
- Risk: The pause toggle round trip waits a fixed 350 ms instead of asserting the settled state, so the test can pass while the icon is mid-transition or fail on a slow machine. The poll also computes count and sorts the boxes but never asserts on count, so a regression that hides an action button is not caught by that check.
- Refactor: Replace the fixed wait with an expectation on the settled icon state or attribute, and assert the expected visible button count (including pauseBtn) in the toMatchObject so hidden controls fail the test.
- Verification: Run the test ten times under CPU throttling and assert it passes deterministically; then hide one action button and confirm the count assertion fails.

<a id="rf-224"></a>

### RF-224: 60-second loading timeout and @slow tag lengthen the feedback loop

**Status:** Proposed · **Priority:** Low · **Domain:** input-layout-and-accessibility · **Type:** performance

- Evidence: [tests/e2e/mobileStatusBarFullHeight.test.js:13–15](../../tests/e2e/mobileStatusBarFullHeight.test.js#L13) — `await expect(page.locator('#loadingScreen')).toBeHidden({ timeout: 60000 })`.
- Risk: A 60s wait plus the @slow tag means a boot regression can consume a minute before failing, and the tag suggests the case is routinely excluded from fast runs, delaying detection.
- Refactor: Reduce the wait to the smallest value that reliably covers boot, and split the boot precondition into a reusable setup step so the geometry assertions can run in the fast lane.
- Verification: Measure median duration of this test over ten CI runs before and after the change.

<a id="rf-225"></a>

### RF-225: Only the portrait orientation path is covered

**Status:** Proposed · **Priority:** Low · **Domain:** input-layout-and-accessibility · **Type:** testability

- Evidence: [tests/e2e/mobileStatusBarFullHeight.test.js:19–21](../../tests/e2e/mobileStatusBarFullHeight.test.js#L19) — `await expect(page.locator('#mobileBuildMenuContainer')).toHaveAttribute('data-orientation', 'portrait-condensed')`.
- Risk: The suite pins portrait classes and the portrait-condensed attribute; regressions in the landscape branch of the same layout logic are not exercised by this file.
- Refactor: Add a landscape counterpart test that rotates the viewport and asserts the landscape class and data-orientation values, sharing the geometry helper with the portrait case.
- Verification: Run the new landscape case in CI and confirm it fails when the landscape orientation branch is altered.

<a id="rf-226"></a>

### RF-226: Release history virtual module can emit the literal string null

**Status:** Proposed · **Priority:** Low · **Domain:** release-and-build · **Type:** reliability

- Evidence: [scripts/dev-release-history.mjs:159–166](../../scripts/dev-release-history.mjs#L159) — `load(id) { return id === resolved ? JSON.stringify(history) : null }`.
- Risk: The plugin defaults \`history\` to null, so a build that never calls \`prepareDevReleaseHistory\` (for example a non-\`branch-deploy\` context, which returns null at line 127) still resolves the virtual module to the source text \`null\`, pushing the failure to whatever consumer reads the import rather than failing at build time.
- Refactor: Serialize a defined empty history shape by default, or throw a clear build error when the plugin is used without history, so the generated module always has a predictable structure.
- Verification: Build with the plugin instantiated as \`devReleaseHistoryPlugin()\` and assert the emitted module source parses to an array rather than to null.

<a id="rf-227"></a>

### RF-227: Native template restore trusts archive paths and assumes platform directories

**Status:** Proposed · **Priority:** Low · **Domain:** release-and-build · **Type:** security

- Evidence: [scripts/native-sync.mjs:10–13](../../scripts/native-sync.mjs#L10) — `if (paths.length) execFileSync('tar', ['xf', archive, '-C', platform, ...paths])`.
- Risk: Member names listed by \`tar tf\` are passed straight to \`tar xf\` without rejecting entries containing \`..\` or absolute paths, and the \`-C\` target directory is never verified to exist, so a malformed archive or a checkout without \`android/\`/\`ios/\` produces an opaque extraction failure during sync.
- Refactor: Filter the listed members to normalized relative paths inside the target directory before extraction and assert the platform directory exists, failing with an explicit message otherwise.
- Verification: Run the sync step in a checkout with the \`ios/\` directory removed and with a fixture archive containing a \`../\` entry, asserting a clear error and that no file is written outside the platform directory.

<a id="rf-228"></a>

### RF-228: Release-notes DOM tests assert only text, not accessible structure

**Status:** Proposed · **Priority:** Low · **Domain:** release-and-build · **Type:** accessibility

- Evidence: [tests/unit/devReleaseHistory.test.js:23–28](../../tests/unit/devReleaseHistory.test.js#L23) — `const links = [...host.querySelectorAll('.release-notes__index-list > li > a')]`.
- Risk: Index and archive rendering is verified through textContent and hash equality only. Regressions in link accessible names, heading levels, or list/section semantics for the release notes UI would pass unnoticed.
- Refactor: Add assertions on link text or aria-label, heading hierarchy, and list semantics for the index and archive nodes produced by the same helpers.
- Verification: Extend this test with accessible-name and heading-level assertions, or run an automated axe check over the rendered host element.

<a id="rf-229"></a>

### RF-229: Release-scope test asserts an exact record count of the exclusions data file

**Status:** Proposed · **Priority:** Low · **Domain:** release-and-build · **Type:** maintainability

- Evidence: [tests/unit/devReleaseScope.test.js:20–21](../../tests/unit/devReleaseScope.test.js#L20) — `expect(Object.keys(historicalExclusions).length).toBe(34)`.
- Risk: The test fails whenever a legitimate entry is added to dev-release-exclusions.json, so the data file cannot be extended without editing tests; the count also does not verify that the entry used on the next line is well formed.
- Refactor: Drop the exact-count assertion and instead validate the data shape (commit-like keys, unique values) plus the specific pair under test.
- Verification: Add one temporary entry to the JSON and confirm the suite still passes while shape validation still catches malformed keys.

<a id="rf-230"></a>

### RF-230: Launcher icon test relies on cwd-relative asset and unguarded find() results

**Status:** Proposed · **Priority:** Low · **Domain:** release-and-build · **Type:** reliability

- Evidence: [tests/unit/nativeAssets.test.js:24–33](../../tests/unit/nativeAssets.test.js#L24) — `await copyFile('public/favicon-512x512.png', join(root, 'public/favicon-512x512.png'))`.
- Risk: The source favicon is read by a path relative to the runner's working directory, and elsewhere in this file \`assets.find(...)\` results are dereferenced directly, so a missing file or renamed asset surfaces as ENOENT or a TypeError instead of a diagnosable assertion failure.
- Refactor: Resolve the fixture path from the test module location, and assert existence before dereferencing lookup results.
- Verification: Run the suite from a different working directory and once with the favicon temporarily renamed; failures should name the missing asset clearly.

<a id="rf-231"></a>

### RF-231: Legacy selection storage key duplicated instead of using the exported constant

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/spriteSheetRegistry.js:188–190](../../src/ui/spriteSheetRegistry.js#L188) — `const selected = parse(storage.getStoredItem('rts-integrated-spritesheet-selected-sheets'))`.
- Risk: The literal repeats the value already exported as LEGACY_SELECTED_SHEETS_STORAGE_KEY at line 77, so renaming or migrating that key requires finding every inline copy and can leave the purge path reading a different key than the rest of the code.
- Refactor: Reference the exported constant in the purge routine and keep storage keys defined in exactly one place.
- Verification: Grep-based check plus a unit test that stubs storage under the constant's value and asserts the legacy selection entry is rewritten.

<a id="rf-232"></a>

### RF-232: Tile key string encoding and parsing repeated three times in one function

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/sseExport.js:101–127](../../src/ui/sseExport.js#L101) — `return [...keys].map(key => { const [col, row] = key.split(',').map(Number); return { col, row } })`.
- Risk: The \`${col},${row}\` key format is built at line 104 and parsed back at lines 112 and 127 within clearTargetTiles, and the same format is re-derived in exportMetadata at line 89. A change to the key format requires coordinated edits in several places, and the round-trip through strings discards the original validated integers.
- Refactor: Keep the validated { col, row } objects in an array alongside the Set of keys (or add shared encodeTileKey/parseTileKey helpers) so parsing happens in exactly one place.
- Verification: Refactor test: clearTargetTiles returns the same cell list it was given for valid input, and a unit test on the shared key helpers covers round-tripping.

<a id="rf-233"></a>

### RF-233: clearTargetTiles accepts an unvalidated background color

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExport.js:106–114](../../src/ui/sseExport.js#L106) — `if (background !== null) context.fillStyle = background`.
- Risk: An invalid CSS color string is ignored by the canvas API: fillStyle keeps its previous value and fillRect then paints tiles with an unintended color, while target.data.tiles entries are still deleted. The metadata and the pixels then disagree with no error raised.
- Refactor: Validate the background argument (allow null only) before touching the context, for example by assigning to a scratch context and reading fillStyle back, and throw a descriptive error otherwise.
- Verification: Unit test calling clearTargetTiles with background 'not-a-color' expecting a thrown Error, and with null and '#000' expecting cleared/filled pixels respectively.

<a id="rf-234"></a>

### RF-234: Event dispatch duplicated instead of using the emit helper

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/sseExtend.js:209–233](../../src/ui/sseExtend.js#L209) — `window.dispatchEvent(new CustomEvent('sse:clear-mode-changed', { detail: { enabled: Boolean(enabled) } }))`.
- Risk: setClearMode, setSelectedCells and setExportOptions each construct CustomEvent inline while an emit helper already exists later in the same scope, so event naming and detail shape are maintained in several places and can drift.
- Refactor: Use the single emit helper for all sse:* events and centralize the event name/detail contract in one place.
- Verification: Grep for inline CustomEvent construction in the module and assert all dispatches go through emit; verify existing listeners still receive each event in an integration test.

<a id="rf-235"></a>

### RF-235: sheet-grown emitted after an awaited selection step

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:532–535](../../src/ui/sseExtend.js#L532) — `await api.selectSprite(id)`.
- Risk: The sheet has already been enlarged at 529-530 and the sprite edited at 532, but 'sheet-grown' is only emitted at 534 after awaiting \`selectSprite\`. Listeners handling selection run against a target whose \`rows\` no longer matches the last row count they were told about, so any layout that depends on row count can be built from stale geometry.
- Refactor: Emit 'sheet-grown' immediately after the row count changes (before the await), keeping event order aligned with the order of state mutations.
- Verification: Record the event sequence in a test and assert 'sheet-grown' is delivered before any event produced by selectSprite.

<a id="rf-236"></a>

### RF-236: Hardcoded pixel-budget message duplicates MAX_SSE_PIXELS constant

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** maintainability

- Evidence: [src/ui/sseExtend.js:773–775](../../src/ui/sseExtend.js#L773) — `if (total > MAX_SSE_PIXELS * 2) throw new Error('Source budget reached (32 megapixels).')`.
- Risk: The threshold is computed from MAX_SSE_PIXELS * 2 while the user-facing text hardcodes '32 megapixels'. Changing the constant leaves the error message stating a wrong limit, and the doubled budget itself is unexplained at the call site.
- Refactor: Derive the message from the constant (single source of truth for the limit) and name the doubled allowance so the intent is explicit.
- Verification: Temporarily change MAX_SSE_PIXELS in a test build and assert the thrown message reports the updated limit.

<a id="rf-237"></a>

### RF-237: Long-press state is never cleared after the gesture ends

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [src/ui/sseExtend.js:962–980](../../src/ui/sseExtend.js#L962) — `const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null }`.
- Risk: cancelPress clears the timer but leaves pressPoint set, so after the first touch the pointermove handler keeps comparing every subsequent move against a stale origin indefinitely, and a pending 550 ms timer can still fire openSpriteMenu after the panel is torn down (no dispose path is returned at line 1007).
- Refactor: Null pressPoint in cancelPress, clear any pending timer from a teardown routine, and return that teardown from the module so listeners and timers are released with the panel.
- Verification: Simulate pointerdown/pointerup then pointermove and assert no timer is scheduled; call the teardown and assert openSpriteMenu is not invoked afterwards.

<a id="rf-238"></a>

### RF-238: Controller API is published on window and mutated by the view

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** testability

- Evidence: [src/ui/sseExtend.js:1006–1006](../../src/ui/sseExtend.js#L1006) — `window.__SSE__ = api`.
- Risk: The module attaches the live controller object to a global and never removes it, and lines 931-932 assign openSpriteMenu/closeSpriteMenu onto that same object from the view. Any page script or test can call internal operations directly, and the controller's public surface depends on which view module ran last, which makes isolated unit tests order-dependent.
- Refactor: Remove the global assignment behind an explicit debug flag, and have the controller expose menu callbacks through an injected handler object rather than the view writing properties onto api.
- Verification: Assert window.__SSE__ is undefined after init when the flag is off, and that a controller unit test can construct api without importing the UI module.

<a id="rf-239"></a>

### RF-239: Selected tag option highlight depends on :has()

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** reliability

- Evidence: [styles/spriteSheetEditor.css:281–284](../../styles/spriteSheetEditor.css#L281) — `.sprite-sheet-editor__tag-option:has(input:checked) { background: #263c50; border-radius: 3px; }`.
- Risk: The row-level highlight for the chosen tag is the only container-level styling tied to selection; browsers without :has() support drop the rule entirely, leaving the selected row visually identical to unselected rows apart from the small 14px radio.
- Refactor: Mirror the selected-row styling with a class applied by the existing selection logic (or add a sibling-based fallback) so the highlight does not depend solely on :has().
- Verification: Disable :has() support (or test in a browser without it) and confirm the selected tag row still renders the highlight.

<a id="rf-240"></a>

### RF-240: Permanent will-change on the canvas viewport layer

**Status:** Proposed · **Priority:** Low · **Domain:** sprite-editor-ui · **Type:** performance

- Evidence: [styles/spriteSheetEditor.css:321–327](../../styles/spriteSheetEditor.css#L321) — `.sprite-sheet-editor__canvas-viewport { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }`.
- Risk: will-change: transform is declared unconditionally, so the tile canvas viewport is promoted to its own compositor layer for the whole editor session even when no pan or zoom is occurring, holding GPU memory proportional to the canvas size.
- Refactor: Apply the hint only while a pan/zoom interaction is active (e.g. a transient class toggled by the existing panning state) rather than permanently.
- Verification: Measure layer count / GPU memory via devtools with the editor idle versus during a pan, before and after the change.

<a id="rf-241"></a>

### RF-241: Corruption e2e test flips a hard-coded byte offset

**Status:** Proposed · **Priority:** Low · **Domain:** storage-and-lifecycle · **Type:** testability

- Evidence: [tests/e2e/saveEditorFormats.test.js:62–64](../../tests/e2e/saveEditorFormats.test.js#L62) — `corrupt[15] ^= 0x01`.
- Risk: The test asserts the 'Could not import save' path by flipping bit 0 of byte 15 of the exported CFBZ buffer. If the envelope header or compression framing changes length or layout, that offset may land in a header, padding, or an unchanged region, so the test can pass without exercising payload corruption or fail for reasons unrelated to the editor.
- Refactor: Corrupt a byte derived from the decoded payload (for example after unpackBytes, or the last payload byte) so the assertion always targets save content rather than a fixed envelope offset.
- Verification: Run the test against a deliberately re-framed envelope (different header length) and confirm it still fails on payload corruption and still passes on valid files.

<a id="rf-242"></a>

### RF-242: deviceLifecycle tests stub window globals with no restore and repeat viewport setup

**Status:** Proposed · **Priority:** Low · **Domain:** storage-and-lifecycle · **Type:** testability

- Evidence: [tests/unit/deviceLifecycle.test.js:27–58](../../tests/unit/deviceLifecycle.test.js#L27) — `window.matchMedia = vi.fn().mockImplementation((query) => {`.
- Risk: The suite replaces window.matchMedia and redefines innerWidth/innerHeight/visualViewport with Object.defineProperty but has no afterEach restoring the originals, so any test running afterwards in the same environment inherits the stub. The same six-line innerWidth/innerHeight defineProperty block is duplicated three times (lines 27-36, 71-80, 91-100), and visualViewport is only ever stubbed to null (lines 38-42), leaving any visualViewport-dependent branch unexercised.
- Refactor: Extract a setViewport(width, height) helper and a afterEach that restores the original descriptors and matchMedia, and add a case where visualViewport is a non-null object.
- Verification: Run the unit suite with a follow-up test that asserts window.matchMedia is the original implementation, and confirm coverage of the visualViewport branch increases.

## Coverage gaps

0 candidate files did not receive complete successful coverage. These are review gaps, not defects. Errors from the initial transport were retried only when local Qwen was idle; unresolved gaps remain explicit.

## Maintenance

Keep stable RF IDs and add implementation/test evidence as work lands. New findings get new IDs; completed items remain traceable. This engineering backlog is independent of the canonical player-visible To-do and never causes an in-game release entry on its own.

# Browser error report

FEAT-64a941a2ce224e7b8b02544551ff87ec
IMP-d696109c78d142f1a15a7b5c23a8f295

The bottom of the sidebar has a **Browser error report** button after **About the Game**. It opens a local report with timestamps, the build version, messages, and available stacks. **Copy report** copies the text. If clipboard access is unavailable, the text is selected for manual copying.

Capture starts before game initialization. The report retains up to two sessions that recorded errors, with 80 entries per session. Consecutive identical entries include their count and last observed time. It records `console.error`, uncaught JavaScript and resource errors, unhandled promise rejections, and rendering context loss. It preserves the error name and message when the browser's stack contains only frames.

The session header includes the build commit, browser identity, viewport and DPR, navigation type, and whether the game launched as a Home Screen app. Error entries include the source location when available and a snapshot of loading progress, simulation state, renderer, renderer-accounted terrain bytes, and whether the Swipe to Code picker is open. Terrain bytes describe the game's terrain allocations and do not measure the WebKit process.

A separate timeline retains the 24 most recent document starts, visibility and page-cache events, and loading-screen opens, closes and failures, even in sessions without errors. Each event includes the document start time so an in-game loading screen can be distinguished from a new document. Loading screens record milestone transitions only, never individual progress frames.

Errors are written locally to IndexedDB as they occur. A WebKit process termination can only leave records that committed before termination. The report does not collect native crash stacks or operating-system process exit reasons.

To verify, emit a rejection with a Safari-style stack, reload, open the report, and copy it. Confirm that the previous session's error name, message, stack, build and game context appear after pasting.

Audit evidence: [Qwen batch 4](../docs/spec-audit-qwen-batch4.md) row 7 sampled the capture hooks, session caps, timeline and report context against `src/pwa/sessionErrors.js`, the pre-initialization install in `src/startup.js`, the index.html sidebar button and the browserErrorReport e2e source (E00303) at commit `9501dfcbee05237a753df191861a0e9a4018848d`. Status: partial. Open finding: the "after About the Game" placement wording is stale — no such element exists in the repository at the sampled commit; the spec was not weakened. Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed.

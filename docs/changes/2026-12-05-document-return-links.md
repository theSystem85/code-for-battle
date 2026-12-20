- [x] **Bug: return to the game from legal and docs pages**
  Add localized, keyboard-accessible 44px return links at both ends of all eight legal/contact pages and the user manual, with a direct game destination that also works without browser chrome or JavaScript.
  Spec: none

- [x] **Bug: keep PWA document navigation inside the game**
  Show same-origin new-page links and the manual in a fullscreen overlay, close embedded return links without reloading, pause on document open or PWA backgrounding, and keep the game paused until explicit resume. External sites remain browser links because embedding may be prohibited.
  Spec: none

Validation: 10 focused Chromium browser cases passed using system Chromium (the browser download host is blocked), including a 390×844 no-JavaScript page sweep and an overlay close that preserves the parent document. Focused pause/navigation unit tests: 2 passed. Integration suite: 86 passed. TODO schema: 1261 valid records. Full unit-suite result recorded below when complete. The full unrelated Playwright suite was not run; focused navigation coverage was used. GPU/performance acceptance remains pending on Patrick's hardware; no simulation or rendering hot-loop changes were made.

Full unit validation: 425 files / 6193 existing tests executed; 11 subprocess/Git fixture assertions initially failed under sandbox restrictions. All four affected files plus the new navigation unit file passed with network-enabled subprocess permissions (5 files / 23 tests). No code or test assertions were weakened. Lint and test-ID validation passed. System Chromium was used through a temporary config outside the repository; the full unrelated browser suite remains unrun.

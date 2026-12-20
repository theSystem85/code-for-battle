# iPhone reload diagnostics

- UTC timestamp: 2026-12-03T23:43:28Z
- Harness: Codex desktop, GPT-6. Exact model variant and reasoning level were unavailable.

Patrick shared the built-in browser error report from the dev PWA on his iPhone and asked for more useful diagnostics. Build v0.113.129 recorded an unhandled rejection at 23:39:48 UTC with a minified stack through `cancel`, `update`, and `renderGame`. The preceding session recorded two ResizeObserver loop warnings. The physical-device run reproduced the reload after loading a save and using Swipe to Code.

Patrick added that the apparent reload may have been the game's loading screen appearing again and suspected either a JavaScript failure or a memory limit. Record loading-screen transitions with the document session so the next capture can distinguish those paths.

Patrick asked to resolve the failing validation checks and push to dev. He asked to finish or leave a handoff before the session quota ran out. The test fixes cover forward-update fixtures, sidebar control order, and a Sharp resize whose two exact alpha outputs were already shipped on different build hosts.

# Game updates, Swipe to Code and aircraft

- UTC timestamp: 2026-12-03T05:35:35Z
- Harness: Codex desktop
- Model: GPT-6 (exact checkpoint and reasoning level unavailable)
- Elapsed through staging: 25m 7s UTC

Fix the game occasionally reloading an older build and then offering a second update, and explain the cause. On desktop Swipe to Code, select options on mouse hover and keep list arrow keys from scrolling the map. On mobile, focus the STC toggle first to avoid iOS AutoFill. Investigate the white flash and automatic reload when opening STC on an iPhone 13 Pro Max, using an iOS 27 simulator if possible. Save browser errors in IndexedDB and show the last session's errors with a copy button under the About the Game link. Preview the street from the Hangar to the Airstrip during placement, offer to build it after placement, and identify the aircraft that need that connection. Require either a Helipad or an Airstrip to build a Hangar. Build Apache directly on either landing facility and the F-22 directly on an Airstrip. Build three times as fast in a Hangar. Enable the scripted opponent's early Apache attack from its Helipad before it builds a Hangar.

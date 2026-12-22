# Rolling microstutter HUD

- UTC: 2026-12-22T10:25:24Z
- Harness: ChatGPT Dot

Add a live count of completed active gameplay frame intervals longer than 33.4 ms over the preceding ten seconds to the existing P-key performance HUD. Exclude non-gameplay intervals and hidden/resumed gaps, and retain the existing DOM refresh cadence. Validate rolling expiry and the real overlay.

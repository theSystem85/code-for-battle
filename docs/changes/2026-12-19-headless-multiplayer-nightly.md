- [x] **Add a dedicated headless multiplayer sync check (E00319).**
  Nightly runs one host and two guests in separate headless browser processes. It exercises real invites, WebRTC, and remote placement using the actual Netlify function with temporary local Netlify Blobs storage. The existing headed E00074/E00075 scenarios are manual-only via `npm run test:e2e:multiplayer:headed`; no GPU acceptance is part of the headless check.
  Spec: none.

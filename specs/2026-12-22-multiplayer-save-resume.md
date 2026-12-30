# Restore a saved multiplayer match with its assigned participants

Canonical TODO: FEAT-ad5a2cdb7e87491ca337bc8b618381fd

## Required behavior

A host can save an existing multiplayer match and later reopen it while retaining the human party assignments. The host sees the expected participants, the restored match is paused and does not advance, and each invited participant can rejoin their original party from the same authorized invitation URL. The client can leave; disconnect or leave cannot silently delegate that seat to AI. A deliberate host choice may release a seat or start a fresh solo session instead. All remaining parties, including the host, must acknowledge readiness for the exact restored world before the host resumes synchronized time. A stale acknowledgement after reload, disconnect, replacement or a different world cannot release the barrier.

## Existing behavior and security gap

- Save load stops existing invite monitors, clears party states and regenerates the game instance, host ID, and all invites. The remote parties are then initialized as AI (`src/saveGame.js`, `src/network/multiplayerStore.js`). Neither the existing local save nor the current signalling reconnect handshake carries a durable authorized participant roster.
- `composeInviteToken()` and the server invite generation currently produce timestamp-shaped tokens. The short-code registry has expiry and deletion behavior, but the raw bearer token is independently accepted by the current signalling endpoints. An old short code being expired, replaced or deleted is therefore not sufficient proof that the old long invitation is authorized or revoked. An arbitrary alias is not identity authentication.
- Persisting raw legacy tokens in an exported save, private browser save metadata, debug output, a shared test fixture or a repository would not fix this gap. It would risk unauthorized access and resurrecting revoked invitations. Do not copy invitations across origins or reuse credentials from an unrelated browser.

## Phase 1: non-authorizing foundation (candidate, not release-ready)

- A named host-created local save records only the expected human seat IDs and display aliases in an application-origin local storage sidecar separate from the serialized save. Capture only currently assigned remote human participants. No invite, host ID, session identifier, peer ID or authorization credential is stored. The metadata is descriptive; it never authenticates a person or permits a network connection.
- Match sidecar to the particular save key and saved timestamp; clear on overwritten/imported/edited/deleted saves. A save without an applicable sidecar (including legacy saves or auto checkpoints) retains the existing fresh-session behavior.
- Before the existing named-save load path discards a roster, disclose the limitation and require explicit consent to start a fresh session with new invitations; cancel leaves current state unchanged. This is a guard while secure resume is pending, not a feature-complete resume mode.
- A pure, bounded readiness-state helper models the required lobby reservation lifecycle. A connection is eligible only after a future authenticated transport binds it to its original seat; a ready acknowledgement is accepted only from that matching connection, and disconnect/replacement invalidates readiness. The host can explicitly release a seat. The helper is not wired to actual game time or WebRTC yet and does not implement credentials.

## Remaining phase: durable authorization and paused restart

1. Design and test a server-authorized durable invitation/host-session record. Keep a stable invitation locator distinct from short-lived authorization capabilities; authenticate the original host and participant (or require explicit owner reapproval), expire/revoke capabilities server-side, and check authorization on every offer, poll, answer and candidate route. Rotate transport credentials on rejoin; do not extend access merely because a locator or old save exists. Existing legacy URLs cannot be guaranteed to work: revoked/expired or unprovable identities must get a new host-approved invitation rather than being silently reactivated. Keep any credentials in explicitly owner-local, origin-bound protected storage, never the ordinary save/export or client logs.
2. Bind durable identity and local saved world through a nonexported, owner-authorized recovery record; preserve previously assigned humans even following a transient disconnect, unless the host explicitly removes their reservation. Prevent imported or edited files from inheriting another saved match's credentials. Define expiry/retention, deletion/revocation, origin migration and explicit recovery when a browser's local authorization is missing.
3. Restore the exact world in a new connection generation, freeze the simulation and human seats, rebuild only currently authorized monitors, and present a host waiting view with separate reconnect, leave and host-opt-out decisions. Use explicit prepared-world readiness from each participant for that generation—not merely ICE `connected` or a text alias. Reject stale, duplicate, mismatched and cross-party acknowledgments; only a verified barrier completion resumes the shared clock. A client disconnect keeps their reservation and match paused until rejoin or host opt-out.
4. Verify actual two/three browser participant save/reopen with benign lobby world; old URL successfully reconnects for the authorized participant, wrong/revoked/expired identity fails, seat assignment and simulation clock are correct, leave and opt-out are deliberate, and public save/export/build fixtures contain no credentials. Exercise reconnect after ICE disruption and host browser restart; if possible run a separate physical LAN acceptance test with the owner. Do not publish this partial candidate as full resume.

## Current verification

Focused synthetic tests cover roster capture, omission from normal saves, save-key/time invalidation, no client/replay capture, normal-save consent behavior, actual canceled named save load and deletion, and pure ready/leave/opt-out barrier state. There is no live transport/browser or GPU verification and no authenticated durable session implementation yet.

## Prospective implementation and verified local path (2026-12-22/23)

The gated actual game flow is now implemented for **new resumable matches**. A named save offers “Resume multiplayer” when the experimental frontend gate is enabled. If it has no protected owner binding, the host must explicitly choose new guest seats; no old raw invitation is reused. Once created, a prospective session uses an unchanging public locator and a one-time initial claim; an original invited browser retains its authorized guest capability in a separate AES-GCM-sealed IndexedDB vault (nonextractable key, same-origin storage). This does not authenticate a text alias and cannot defend against arbitrary same-origin script execution. A transferred/imported/edited normal save cannot resume another browser's authorized session. The initial claim expires after 15 minutes; the session and grants expire after 30 days. A revoked, released or explicitly replaced grant cannot reconnect. A participant who lost their original browser authorization needs a host-approved new one-time claim. The original locator remains stable while the durable session is valid. Both the stable URL and the original one-time invitation URL can be opened in the originally authorized browser; the latter's claim is never reused. URL fragments containing initial claims are scrubbed after successful authorization.

The protocol is isolated from legacy signalling and uses server-side digest-only owner/guest/claim capabilities, strict generation/connection/seat scope, authenticated poll/offer/answer/candidate/ready/disconnect/release/revoke actions and atomic compare-and-swap writes. Guests can only read their own signalling record; the host reads reserved seats. HTTP origin and request sizes are checked. Server expiry is enforced and creation is bounded by a global per-deployment quota. Existing active peer channels are discarded on obsolete/revoked/unauthorized signalling state. The local-only option uses SQLite `BEGIN IMMEDIATE` and a private owner-only directory; its persistent records survive close/reopen without hosted credentials. The hosted option uses the existing project's Upstash REST configuration with an explicit atomic Lua revision fence and TTL; **no Blobs fallback** is permitted. The installed Netlify Blobs 10.4.2 SDK's actual conditional-write test showed missing conditional headers (concurrent claims could both succeed), and the local emulator omits GET ETags. Synthetic Redis REST tests cover the commands and fence, not an actual hosted Redis service.

The host loads ordinary local save bytes through the existing save loader in an explicitly paused mode and verifies canonical prepared map and both stored clocks. Reserved remote human seats are not silently assigned to AI and legacy invite tokens are not regenerated. An authenticated new WebRTC session transfers only the existing normal-save map fields, not the full private save, via a cryptographically bound gzip manifest and 12 KiB chunks (16 MiB raw / 4 MiB compressed / 200,000 tile limit). The client waits for the matching paused authoritative snapshot, verifies the complete transfer, applies the static map with the normal map restore/rendering preparation, and checks its canonical map fingerprint and clocks before marking ready. Unsupported oversized or nonmatching worlds fail closed and remain paused. The host can start only once every unreleased seat and host are ready; explicit guest leave/disconnect holds the reservation and pauses, and deliberate host release permits AI conversion for just that seat. A running match that progresses beyond its last authorized prepared map after an interruption can be saved and explicitly resumed into a fresh generation; live ICE reconnection to an advanced world is not yet a tested promise.

### Local server

Run from a reviewed CFB checkout with project dependencies and a Node version supporting `node:sqlite` (tested Node 26). Keep the specified database directory outside the repository and web root, owner-only. For loopback-only browser verification:

```sh
node scripts/resumable-lan-server.mjs --host=127.0.0.1 --port=4330 --storage="$HOME/.cfb-private-resume"
```

For a physical private LAN match, the owner must already have a trusted TLS certificate and private key for the stable host name used by both browsers. Keep the key outside the repo with owner-only permissions; never bypass certificate warnings. The local server binds only the specified private IP, not a wildcard, and never uses hosted signalling or TURN in local-only mode:

```sh
node scripts/resumable-lan-server.mjs --host=<private-LAN-IP> --port=4330 \
  --origin=https://<trusted-host-name>:4330 \
  --cert=<certificate-path> --key=<private-key-path> \
  --storage=<absolute-owner-only-private-directory>
```

Use the same HTTPS origin and original authorized browser profile on later rejoin. Plain non-loopback LAN HTTP and legacy HTTP invitation links are intentionally not migrated. The local server serves the prospective resumable mode; existing production/Dev legacy multiplayer is unaffected when the experimental gate is off. The actual physical LAN certificate and second-device connection have not yet been verified. No certificate, network account, external service, or secret has been provisioned or accessed.

### Dev rollout gate

The hosted function route `/api/signalling/resume/v1` returns 404 unless function runtime `CFB_RESUMABLE_MULTIPLAYER=1` is deliberately configured. The frontend build must separately enable `VITE_CFB_RESUMABLE_MULTIPLAYER=1`; local-only deployment additionally uses `VITE_CFB_RESUMABLE_LOCAL_ONLY=1`. The private standalone server explicitly sets only the local frontend gates and injects its SQLite store. A normal Dev/Main build remains disabled by default. Hosted enablement requires verified existing Redis atomic operation support, owner approval of public rollout/rate-abuse controls, and isolated hosted preview testing; do not enable or provision this automatically from a deployment commit. Neither a legacy URL nor an imported save grants durable authorization. Source may be published with both gates off; this does not enable hosted gameplay or grant storage authorization. Hosted configuration and physical LAN acceptance remain outstanding.

### Real test evidence

- `scripts/e2e-resumable-session-local.mjs` passed: actual isolated loopback browser profiles and encrypted IndexedDB across both browser restarts, same authorized locator and seat, actual neutral WebRTC data channel, readiness barrier and unrelated-browser claim denial; no public network, live game or GPU benchmark.
- `scripts/e2e-resumable-game-local.mjs` passed the actual gated CFB save/load UI: new secure invite, authorized second browser, edited map and exact paused clock, all-ready start; named save, close both browser profiles, reopen host and load the actual save UI, rejoin from the same original invitation, restore original guest party and exact edited map/clock before synchronized start. Isolated 127.0.0.1:4330, SQLite, no hosted APIs; localhost secure context, not physical LAN TLS acceptance. Final candidate repeat passed at 23:28:34 UTC, additionally verifying neutral construction structure parity, the disabled Start control before readiness, explicit guest Leave with the seat still reserved and host paused, and explicit host Release as the only AI conversion.

No public release-note advertisement is emitted while the frontend gate is off. The TODO remains partially implemented for public activation/physical LAN acceptance, with the prospective local workflow verified.

### Integration with legacy rematch

The existing legacy in-session rematch stays unchanged when the prospective mode is off. A securely restored match uses its own authenticated saved-world generation and must not enter the legacy rematch/reset path; use its explicit saved-match controls instead.

Audit evidence: [Qwen batch 9](../docs/spec-audit-qwen-batch9.md) rows 14–15 sampled the participant sidecar roster and the readiness helper against `src/network/savedMultiplayerRoster.js`, `src/network/resumeReadiness.js`, the `src/saveGame.js` store/read/clear wiring and U09620/U09593 at commit `f4302bc6dd6bc25ddb573f0d83dee5eee3affcf4`. Status: source-aligned for the readiness lifecycle (U09593 body inspected); partial for the roster row (the credential-free capture assertion was inspected; the invalidation and consent assertion bodies were not). Credential, vault and signalling-authorization internals beyond the participant-metadata boundary were outside the audit scope. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

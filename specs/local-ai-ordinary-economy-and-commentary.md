# Local AI model settings, bounded own economy and commentary

Canonical links: FEAT-6490a6ebaa257f0faedd9e57853f52d1 (#18),
FEAT-513cea415cf245ca8a967b10455817b6 (#1390),
FEAT-c3be99435c5775b2fb046b7e2d708b8a (#6), and
IMP-f14e589a95734b6491a0c6cf381fcfb9 (settings disclosures).
Laya uses a different protocol and is not supported by this typed JEV adapter.
The own construction-yard history ticket #1391 remains separate: no new
per-party model history feed is persisted.

The high-level earlier discussion described separate efficient decision models
and optional text commentary. JEV ranks supplied options via its typed
`/v1/decide` protocol; it is not an OpenAI text completion model. The settings
previously only offered canned Ollama chat model IDs, an identity-only JEV
party picker, and commentary tied to the legacy strategic pool.

## Settings and supported transports

Settings → Runtime → LLM Strategic AI: each subsection is independently
expandable, keyboard-operable, and collapsed each time settings opens.

- Local economy models / JEV decision adapter: explicitly select Ollama native
  `/api/tags` and `/api/chat`, an OpenAI-compatible private chat API
  (`/v1/models`, `/v1/chat/completions`), JEV typed
  `/v1/decide/info` and `/v1/decide`, or the dedicated private CFB gateway.
  After a user completes or edits the endpoint, model, and required gateway
  session key, the UI debounces one read-only availability check. It distinguishes
  advertised availability, offline models, missing identities, and transport
  errors; it neither runs inference nor starts a service. Explicit Discover and
  Test remain separate controls, and no new check starts on page load. For typed JEV the info
  response is not a model list. Only on an explicit HTTP 404, the installed guarded JEV wrapper can report its exact identity through origin-level /health; auth or browser denial never triggers fallback. Structured own state is serialized to text for the wrapper; no images are sent. Manual model identity does not control which
  server model is loaded. A fixed synthetic choice checks the typed API.
- Independent local commentary selects its own private text endpoint/model or
  gateway Qwen, outside the legacy strategic pool. Select local commentary
  source in this subsection and enable commentary in Commentary settings &
  voice. Existing interval and TTS settings apply. Legacy commentary remains
  separate; its prompt override is not forwarded to the local path.
- Direct transport accepts literal private IPv4/loopback HTTP/HTTPS, with exact
  supported path, no URL credentials, query, fragment, cookies, redirect, or
  arbitrary proxy. Mixed content, CORS/private-network restrictions and
  authentication failures are surfaced, not bypassed. No cloud fallback.
- The dedicated gateway is fixed at `http://127.0.0.1:8027`, takes an
  owner-supplied 64-hex key in memory by default, optionally remembered in a dedicated browser-origin IndexedDB store after explicit opt-in, and reports explicit
  Qwen/JEV availability and capabilities from authenticated `/health`.
  It permits only structured own-economy and commentary endpoints; it is not
  a generic chat proxy. The game does not start models. A separate local service
  deployment, owner key, and allowed browser origin must exist. Reachability
  from hosted HTTPS, another device or VPN is not assumed.

## Bounded own-party pilot (opt-in)

The default is off. Only the current human's ordinary economy in a local
single-player game is eligible. No enemy model-directed controller, combat,
targeting, movement, arbitrary commands or placement are introduced. A model
gets aggregate own credits/power and a fixed count of ordinary buildings and
service vehicles; no coordinates, IDs, player identity, other-party data or
tactical details. On a completely idle ordinary construction queue and
sufficient current funds, the engine offers only applicable review categories
for eligible power, ore refinery, hospital or workshop plus no change.
The typed decision response must match a supplied option and its choice index,
with finite normalized probabilities. Gateway decisions must match the finite
allowed categories. Chat output must be an exact category. Once per game
minute at most, the engine revalidates the scope, match, setting revision,
eligibility, queue and funds. The existing native production control may queue
one corresponding ordinary building; manual placement remains required.
Bad replies, transport failure, disabled pilot or no eligible choice leave
native controls unchanged. Preview merely displays a model-selected category
and never queues anything. There is no new per-party hostile strategy or
general command interface.

Local commentary independently chooses a finite factual topic or skip. The
client renders the actual own-summary numbers from the selected safe topic,
never arbitrary free-form text or model action. Delayed responses are checked
against current match and settings, including gateway session-key revision.
No extra gateway request with a missing or revoked key.

## Verification and limits

Real installed AI-Lab Qwen text generation was qualified separately via an
authorized private server-side probe: exact Qwen model responded to ordinary
economy and factual commentary requests. Direct browser origin requests and
preflight returned HTTP 403 on that service; do not change its guards.
The installed JEV model passed a real offline one-shot neutral typed choice;
no persistent JEV listener was running and no model was started/stopped by
this game change. The protected gateway and browser harness use scoped neutral
fixtures. Direct service/cloud deployment and actual enemy-party control
are not completed by this change. Preserve legacy per-party configuration,
but label local JEV party identity as display-only; the new own-party pilot is
separate. No model-specific credential or private endpoint address is in Git
except the fixed local loopback gateway address.

The prior ordinary local development candidate and voice requirements are
recorded in the linked TODOs; no prior transcripts, credentials or other
project history are reproduced here.

### Secure hosted page to the fixed loopback gateway

Gateway requests explicitly declare `targetAddressSpace: 'loopback'` for
`http://127.0.0.1:8027` only. This standards-based Fetch hint is ignored by
browsers that do not implement it; it does not override local-network permission,
mixed-content restrictions, CORS or authorization. The connection-check UI
reads the browser's `loopback-network` permission (or legacy
`local-network-access` descriptor if unsupported) when a gateway fetch
fails without an HTTP status. It distinguishes granted, denied, ask/prompt,
and unsupported/unknown; it never requests a permission independently of the
owner's explicit connection check. A granted result is not proof of connectivity.
An actual hosted Safari connection still requires owner verification; a mock
test cannot establish that Safari implements the hint or supports the route.

The optional Remember gateway key checkbox warns that browser storage is unencrypted. It is off by default. Turning it off deletes the remembered copy while retaining the current session key in memory; Forget key clears both. No key is included in game storage, save exports or model pool entries.

Audit evidence: [Qwen batch 10](../docs/spec-audit-qwen-batch10.md) rows 12–16 sampled the settings/reachability/key-handling/preview-gating requirements against `src/ui/settingsModal.js` :372 (subsections collapsed on open), `src/ai/localModelEndpoint.js` (private-transport validation, `redirect: 'error'`, loopback `targetAddressSpace`), `src/ui/localModelSettingsFields.js` (64-character key prompt, Remember-key IndexedDB hint) and `src/ai/localOwnEconomyPilot.js` with inspected E2E bodies E99944 (permission-state matrix, `/health`+`loopback`-only requests) and E99998 (debounce-after-edit, no check on load, reachable/offline distinction, stale-result suppression, Forget key, body-less `/health`-only auto-calls) at commit `6178cbe6efe4b3d99613e14f8a9f45e70d5472dc`. Status: row 13 partial and row 14 source-aligned (inspected assertions on mocked endpoints, tests not run); rows 12, 15–16 partial (accordion collapse source-traced; remember-key default-off/storage and pilot preview rest on titles or source traces). No runtime model reachability, real-browser Safari behavior or speech quality is claimed. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report. Independent review: The mocked UI probe verifies the availability interaction; the full transport-validation restrictions were not covered by the inspected test.

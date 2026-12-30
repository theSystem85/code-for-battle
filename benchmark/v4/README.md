# Civic Harbor v4 • track-split infrastructure candidate

Protocol 4 splits the [Civic Harbor](../v3/README.md) browser pilot into the
two approved track modes over the same frozen brief and the same 100-point
judge categories. This is an **isolated infrastructure candidate, not a
scored benchmark**: no real model run, media generation or broker qualification has happened here yet. Synthetic browser grading has been performed separately. The [protocol contract](PROTOCOL.md)
is explicit about versions; v2 and v3 remain untouched, independently
versioned inputs whose frozen hashes are reused and recorded.

- **Track A — one-shot, supplied library.** One single model response builds
  the whole project. A read-only, host-only, allowlisted supplied asset
  library ([pack builder](pack.mjs), default deny) provides neutral media
  through pre-declared metadata; the host materializes verified bytes. No
  game source, no delegation, no feedback loop, no media generator, no broker
  call, no second call. The deadline is an explicitly recorded safety wall,
  not a competitive 60-minute limit. No reruns.
- **Track B — 60 minutes, generated assets.** The protocol 3 orchestration
  (bounded same-model delegates, grouped broker batches for original neutral
  imagery, silent video, nonmusical SFX and synthetic voices) over a
  3600-second budget with a 600-second finalization reserve. Track B receives
  no supplied manifest or files; assets come only from the original approved
  broker.

The tracks share scoring categories but **not** asset workload or competitive
conditions; every artifact labels this (`mode.competitiveConditions:
"not-identical"`). Never average the tracks or present them as
interchangeable.

## Offline checks without models, browsers or network

From `benchmark/` with Node 26+ (no Python, Docker, credentials or browser
required for these checks):

```sh
# Full fake-only suite (controller, pack, telemetry, judge integrity):
(cd .. && node node_modules/vitest/vitest.mjs run tests/unit/benchmarkPackV4.test.js)
(cd .. && node node_modules/vitest/vitest.mjs run tests/unit/benchmarkTrackSplit.test.js)
# or from the repository root: npm run test:unit

# Deterministic distribution bundles (verify against SHA256SUMS):
node v4/package_v4.mjs tmp/v4-dist
(cd tmp/v4-dist && shasum -a 256 -c -) < v4/SHA256SUMS
```

The suite builds synthetic neutral media in a temporary directory (never real
assets), runs every fixture mode (demo, conflict, badasset, escape,
delegateA, overspend, wrong, wrongorch, slow, slowagent, slowbroker,
reserve, reserve-reject, issues, supplied-unknown) against the fixed
protocol double, and verifies: pack default-deny rejections, silent-WebM and
WAV/WebP format metadata, symlink/hardlink/traversal/scriptable refusals,
track A single-call/no-broker guarantees, track B no-supplied-assets,
identity and token caps, monotonic shared deadlines and the B reserve, issue
event bounds/redaction, telemetry-score separation and private-data exclusion.

Browser grading (`node v4/judge/browser.cjs runs/NAME`) needs the repository
Playwright with a locally installed compatible Chromium; set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` when needed and pin the reviewed build
with `--expect-playwright=<version>`. The synthetic fixture browser check was independently verified with Playwright 1.58.1 and Chrome 159.0.8154.113; each intentionally incomplete fixture scored 13/100. This is not a Qwen result, real media qualification, or an OS-isolated grading qualification for untrusted output. The 23 scoped fake-only unit tests passed; the unchanged v3 contract suite also passed all nine groups using the same installed Chrome.

## Production protocol for the AI Lab

Real mode is intentionally blocked in this revision. The dedicated credential-free ai-dev VM relay, exact one-call Pi adapter and cancellation must be independently qualified before enabling it. An immutable image ID alone does not establish that the image is safe or that the isolated worker can reach the authorized local model. Do not remove the guard as a workaround. A real A trial uses an explicitly recorded safety wall (default 1800 seconds, not the competitive deadline), and B uses 3600 seconds including the asset workflow. A accepts a reviewed supplied-asset pack and never a broker; B receives no pack and requires a separately qualified media broker. Both use the same pinned coding model.

- The budget starts after input verification, pack verification and fresh
  run-directory creation. It includes process startup, inference,
  coordination and broker work. The host clock is monotonic; every invocation
  receives the current UTC time, the common hard deadline, remaining time,
  the shorter work limit and the phase. Late output is discarded. Cleanup,
  hashing and evaluation happen outside the budget. Do not retry failed
  trials or select a best run.
- Use only preinstalled, audited workers. The controller pins the local
  Docker socket and immutable image IDs, disables image pulls, container
  network, host mounts, credentials, privilege escalation and writable root
  filesystems (the hardened profile matches protocol 3 exactly). Each
  invocation has an ephemeral `/work` and bounded JSON pipes. No Docker socket
  is exposed inside workers. Keep images free of repository content,
  solutions, tests, credentials, shared caches and declared persistent
  volumes.
- The checked-in judge is held out from worker processes, not from repository
  readers or potential training data. A model pretrained on published material
  could have prior knowledge. The manifest detects accidental alteration and
  is not a signed attestation. Trust the controller, lab images and operator.

## Remaining live gates (not claimed)

1. The trusted isolated live Pi adapter (separate task) and real-image
   qualification of the protocol 4 envelope.
2. Real broker qualification for the grouped asset handoff.
3. Real Qwen paired runs on the lab hardware with the pinned engine build.
4. Disposable offline browser judge runtime qualification for untrusted real outputs (synthetic browser checks passed separately).
5. Review and population of a real supplied asset pack manifest (the checked
   in `pack.example.json` is a placeholder with rejected zero digests).

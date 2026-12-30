> Real-mode launch is blocked pending qualification of the dedicated ai-dev VM relay, exact one-call worker, upstream cancellation and media broker. Fixtures are not evidence of that qualification.

# Track-split controller contract • protocol 4

Protocol 4 is an explicitly versioned revision of the protocol 3 adapter
contract (`../v3/PROTOCOL.md`). It keeps the frozen Civic Harbor brief, the
broker asset schema and the 100-point judge categories unchanged, and adds
the two approved track modes. Protocol 4 manifests are rejected by the v3
judge and v2 graders; use `v4/judge/browser.cjs` for protocol 4 only. The
v2 regression tier and the v3 pilot remain independently versioned inputs.

The trusted controller is `v4/run.mjs` in the CFB repository. Its local
container boundary is `v4/runtime.mjs`. Two independent lab-provided images
implement `/opt/lab/turn` under the same hardened profile as protocol 3:
Linux images with `/usr/bin/timeout`, UID/GID 65534, all dependencies and
approved runtime data already resident, no external network or credentials.
Do not mount the checkout, an evaluator, home directory, user session,
credentials or other runs. The supplied asset library is never mounted into a
worker. The local image must support one turn in this profile before real
use. No Pi adapter, Qwen weights, media provider or production credentials
are bundled; the trusted isolated live Pi adapter is a separate task and is
not claimed ready here.

## Transport

Read one UTF-8 JSON object from standard input and write exactly one UTF-8
JSON object to standard output, then exit 0. No Markdown fences, progress or
logs on stdout. stderr is discarded. Every request carries these keys.

| Key | Meaning |
| --- | --- |
| protocol | integer 4 |
| track | A or B |
| role | orchestrator, delegate or assets |
| deadline_ms | absolute UTC Unix milliseconds for the whole run |
| remaining_ms | host budget at request construction, including transport time |
| current_utc_ms | actual UTC time at dispatch |
| work_limit_ms | authorized shorter work budget, always bounded by remaining time |
| finalization_reserve_ms | 600,000 for a real B run; 0 for A and fixtures |
| phase | work or finalize |
| run_nonce | per-run nonsecret random identifier |

Before **every** internal request, derive the smaller remaining duration from
the UTC deadline and elapsed local monotonic time. Propagate deadline_ms
unchanged to inference, jobs and tools; obey the smaller work_limit_ms. Do
not start a request without remaining time. Stop cooperatively before
timeout. No detached jobs, fallback models, out-of-band calls, per-request
budget resets or retries. Adapters must enforce these requirements internally.
The host can bound the process, but cannot independently attest to an
image's internal calls.

## Model turns

Additional fields on model requests are model, max_output_tokens,
max_response_bytes, inputs (file name to complete UTF-8 text), input_hashes
(SHA-256 per input), project (relative path to text) and asset_receipts
(metadata only). Track A additionally receives `supplied_assets`: the
pre-declared reviewed library as metadata only (logical name, kind, byte
size, sha256, license id). Asset bytes, base64 payloads and library paths
never enter a prompt. Track B never receives a supplied manifest or library
metadata.

Orchestrator requests carry feedback (a task receipt list, initially empty);
delegate requests carry task instead. Track A receives the task exactly once
and returns the entire project with all supplied asset requests in that one
response: no tools, no self-review, no follow-up, no delegates, no second
call and no broker phase. Track B uses the protocol 3 orchestration: the
controller schedules same-model delegates in bounded waves, merges results in
request order, first writer wins per file group, and invalid orchestrator
responses stop the trial. One invocation represents exactly one model call.
The controller never retries and never runs an unmetered worker.

The reply shape is unchanged:

```json
{
  "model": "Qwen4",
  "calls": 1,
  "usage": {"input": 320, "output": 90, "reasoning": 20, "cached_input": 0, "total": 410},
  "answer": {"files": {}, "assets": [], "delegates": [], "feedback": "", "final": true, "issues": []}
}
```

The adapter must report actual model identity and usage. Output contains
reasoning, input includes cached input. Omit unknown counters. Counts must be
nonnegative integers. A model or call-count mismatch invalidates the whole
run (`identity-error`). Enforce the per-turn token cap inside inference; the
controller checks reported output tokens and independently caps the entire
JSON response in bytes. No prompts, task text, source, broker prompts,
supplied-library metadata beyond the listed fields, or feedback belong in
telemetry. Metadata labels must contain plain nonsecret identifiers.

## Track A: supplied library, safety wall

Track A is a one-shot infrastructure probe, not a competitive run:

- Exactly one model call, then the run ends. There is no broker role, no
  delegation, no feedback loop and no media generator. The controller refuses
  to start A with a broker image or without a supplied pack, and rejects any
  A answer containing delegates.
- The deadline is an explicitly recorded **safety wall** (default 1800 s,
  bounded 60–3600 s), stored in the manifest and quality telemetry as
  `mode.safetyWallSeconds`. It is not a 60-minute competitive limit and must
  never be reported as one.
- No reruns: `mode.attempt` is 1, `mode.reruns` is `forbidden`, a run name
  can never be reused, and failed or slow trials are reported as-is.
- Supplied receipts are pre-declared and separate from generated media. The
  host verifies the reviewed pack again, materializes the selected verified
  bytes at `assets/<id>.<ext>` and records them with `source: "supplied"`,
  license id, logical name and pack digest. Broker-style fields
  (provider/model/generation) are rejected on supplied receipts and vice
  versa.

## Track B: 60 minutes, generated assets

Track B is the competitive orchestration tier:

- One shared 3600-second wall budget for orchestrator and delegates, with
  bounded parallelism and no turn-count ceiling. The judge never supplies
  feedback. Finish early with final=true or retain the last accepted changes
  at timeout.
- The last **600 seconds are finalization only**: all work-phase calls stop
  at the cutoff, the next orchestrator turn receives the accepted project and
  structured task receipts, and a finalization response containing new media
  or delegates is rejected atomically (at most one corrective response, then
  the run is invalid). A has no reserve.
- Track B receives **no supplied asset manifest or files**. Assets come only
  from the original approved broker described below.

## Original media handoff (track B)

The separate broker is a noncoding asset service. The adapter receives only
the common envelope plus batch, units, asset_plan, asset_plan_sha256,
asset_batch_index and asset_batch_count. The controller validates the frozen
[asset request schema](../v3/input/assets.schema.json), IDs, paths and
durations. Enforce the creative scope in the broker before fulfillment. Use
original neutral media only, with clearance for the supplied prompt, voice
and source. Reject unsuitable requests. Never fetch existing assets,
synthesize music, use a real person's likeness or copy project media. A
schema and approval flag alone cannot establish provenance.

Group by kind in image, video, SFX and voice order. A batch contains at most
floor(units / cost) jobs: image cost 2, video cost 4, SFX cost 1, voice cost
1. The default 4 scheduling units allow two images, one silent video, or four
audio items per batch. A trusted broker may fulfill the complete plan once,
retaining verified receipts in the isolated run, then return each requested
batch in order. The controller waits for one batch before starting another.
Units are concurrency weights, not measured GPU memory. Tune to the lab
before comparison and hold constant for both tiers. Never launch extra
coding models as part of media generation.

Return an object with an items array, one entry per request in the same
order. Required keys per entry: id (exact request ID), base64 (strict base64,
1 byte to 8 MiB decoded per job), sha256 (lowercase hex of decoded bytes),
provider, model, generation (nonsecret provenance identifiers, 1–120
characters, letters digits or . _ : / -), and original/approved (both JSON
true only after broker review). Any malformed receipt rejects its entire
batch. An unavailable or rejected job must produce no substitute. Use nonzero
exit to decline a batch. Feedback reports asset_ids and status. Valid receipts
reach the next turn without their base64 data. Design gracefully for pending
or missing media.

## Supplied asset pack (track A, host only)

The supplied library is built exclusively by `v4/pack.mjs` on the trusted
host, default deny, from an explicitly reviewed local manifest
([schema](pack-manifest.schema.json), placeholder example
`pack.example.json`). The manifest lists neutral ordinary asset paths, types,
sha256 digests and license approvals only. Rejected without exception:
symlinks, hard links, path traversal, scriptable or container extras,
unexpected formats, assets above 8 MiB, packs above 128 MiB, unapproved
licenses, duplicate logical names or digests and unknown manifest keys.
Admitted media must carry verified format metadata: RIFF/WEBP images, EBML
WebM video with a video track and no audio track (silent), and RIFF/WAVE
audio with PCM or IEEE float fmt and a nonempty data chunk. Logical names are
sanitized (`[a-z][a-z0-9_-]`, at most 40 characters).

The builder emits a metadata-only lock (no bytes, no base64). The controller
verifies the lock and its sources at startup, passes only the metadata fields
to the model, re-verifies every selected asset at materialization time and
writes the verified bytes into the final project. If a worker process ever
needs library access in a future profile, mount it read-only and isolated;
in this protocol no worker receives the library at all. No code or executable
content can enter a pack because only the three verified media formats are
admissible. Fixtures never load real assets; they synthesize container bytes.

## Output interface

Each fresh ignored `benchmark/runs/NAME` directory contains

- `project/` with accepted static files including index.html, broker media or
  materialized supplied media under `project/assets/`. The controller writes
  only allowed files after the timed phase. Container scratch data never
  crosses the boundary.
- `requests.json` with the exact ordered private request array (track B
  includes broker prompts). Keep separate from telemetry.
- `manifest.json` with protocol 4, baseline, compatibility block (supersedes
  protocol 3, reused v3 input hashes, preserved tier references), controller
  and input hashes, judge hash, pack lock hash and entry metadata (track A),
  config (track, pinned images, model, engine, quant, hardware, limits and
  `mode` labels), host, utc_ms, deadline_ms, elapsed_seconds, stop, files
  (path to SHA-256), requests_sha256, assets, calls, model_calls,
  broker_calls, totals and missing counts. Calls include role, phase,
  start_ms relative to start, deadline_ms, elapsed_ms, status and usage.
  Batch entries also give kind and count. Asset records separate
  `source: "supplied"` (pre-declared pack provenance) from
  `source: "broker"` (generated receipts with provider, model, generation,
  original, approved, mock, prompt_sha256).
- `quality.json` — the separated numeric quality summary: calls by role and
  status, retries (always 0; retries are forbidden), token counters reported
  vs unknown, wall/model/asset/integration/wait durations, coverage per asset
  kind, delegate and batch counts and tool-failure categories.
- `events.jsonl` — structured metadata-only event log: call outcomes, asset
  batches, materialized assets, rejections, issue events and run end. No
  prompts, file contents, bytes or secrets.
- `score.json` only after the separate judge command. It records protocol 4,
  manifest hash, judge hash, browser and Playwright versions, track, fixture,
  asset workload label, total, maximum and checks with area, name, points and
  passed.

Telemetry is diagnostics only. The judge reads the manifest, the project and
requests.json; it never reads quality.json or events.jsonl, and telemetry
never changes a grade, triggers a rerun or feeds the task.

## Optional public issue events

Any answer may include at most 8 issues, each with exactly the keys specId
(stable identifier such as `TASK-3`), category (ambiguity, conflict,
missing-detail, unavailable-dependency, tool or harness), issue (one succinct
sentence naming the observation) and suggestion (one succinct sentence
proposing a fix). Text fields are bounded to 8–300 characters. The controller
quarantines malformed issue metadata independently of the scored answer, and quarantines events that
carry credential-like patterns, personal data or verbatim prompt overlap, and
records only the quarantine reason. Private chain-of-thought is excluded by
the worker contract; the redactor is a best-effort guard, not a proof. Track
A issues can appear only in its single response. Track B issue events are
recorded per response but never feed back into the task, never change the
grade and never trigger extra inference.

## Scoring and comparison rules

Both tracks are graded once after the run with the same reviewed judge and
browser build, over the same 100-point categories (Load, Layout,
Accessibility, Terrain, Movement, Economy, Maintenance, Settings,
Persistence, Tutorial/Zen, Offline/update, Assets). The asset-workload
conditions are **not identical**: track A consumes a read-only supplied
library in one response under a safety wall, while track B generates original
media through the broker within a 60-minute iterative budget with a 600-second
reserve. Every manifest, quality summary and score records
`mode.competitiveConditions: "not-identical"` and the asset-workload label.
Never present the two tracks as interchangeable, never average them into one
result and never report a track A safety-wall ceiling as a competitive time.

Use the active controller and grader bundle hashes in the experiment record.
Keep ignored run artifacts private. No automatic check-in or publication.
Pin the Playwright build externally and compare recorded versions; real runs
must pass the reviewed build to `--expect-playwright`.

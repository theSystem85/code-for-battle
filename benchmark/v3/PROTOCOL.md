# Pi and asset broker adapter contract • protocol 3

The trusted controller is v3/run.py in the CFB repository. Its local
container boundary is v3/runtime.py. Two independent lab-provided images
implement /opt/lab/turn. Use Linux images with /usr/bin/timeout, UID/GID
65534, all dependencies and approved runtime data already resident, and
no need for external network or credentials. The example profile assumes
CPU-accessible local inference. Accelerator passthrough or communication
with a host inference service is not configured. Do not mount the checkout,
an evaluator, home directory, user session, credentials or other runs.
The local image must support one turn in this profile before real use.

## Transport

Read one UTF-8 JSON object from standard input and write exactly one UTF-8
JSON object to standard output, then exit 0. No Markdown fences, progress
or logs on stdout. stderr is discarded. Every request carries these keys.

| Key | Meaning |
| --- | --- |
| protocol | integer 3 |
| track | A or B |
| role | orchestrator, delegate or assets |
| deadline_ms | absolute UTC Unix milliseconds for the whole run |
| remaining_ms | host budget at request construction, including transport time |
| current_utc_ms | actual UTC time at dispatch |
| work_limit_ms | authorized shorter work budget, always bounded by remaining time |
| finalization_reserve_ms | 600,000 for a real B run; zero for A |
| phase | work or finalize |
| run_nonce | per-run nonsecret random identifier |

Before **every** internal request, derive the smaller remaining duration from
the UTC deadline and elapsed local monotonic time. Propagate deadline_ms
unchanged to inference, jobs and tools; obey the smaller work_limit_ms. Do not start a request without
remaining time. Stop cooperatively before timeout. No detached jobs,
fallback models, out-of-band calls, per-request budget resets or retries.
Adapters must enforce these requirements internally. The host can bound
the process, but cannot independently attest to an image's internal calls.

## Pi turn

The same worker image serves orchestrator and delegate. Additional fields
are model, max_output_tokens, max_response_bytes, inputs (file name to
complete UTF-8 text), input_hashes (SHA-256 per input), project (relative
path to text) and asset_receipts (metadata only). An orchestrator receives
feedback, initially an empty array, and a delegate receives task instead.
Reconstruct only the provided text under /work if Pi requires a filesystem.
No directory or executable from the submitted project is passed to the host.
Limit context to the requested task and project. A is one generation without
tools, self-review or follow-up. For B use Pi as a single-turn adapter.
The controller schedules the subagents. Do not let Pi autonomously launch
unmetered turns. One invocation must represent exactly one model call.

Example of the wire shape, with an intentionally empty patch

```json
{
  "model": "Qwen4",
  "calls": 1,
  "usage": {"input": 320, "output": 90, "reasoning": 20, "cached_input": 0, "total": 410},
  "answer": {"files": {}, "assets": [], "delegates": [], "feedback": "", "final": true}
}
```

The adapter must report actual model identity and usage. Output contains
reasoning, input includes cached input. Omit unknown counters. Counts must
be nonnegative integers. A model or call-count mismatch invalidates the run.
Enforce the per-turn token cap inside inference. The controller checks
reported output tokens and independently caps the entire JSON response
in bytes. No prompts, task text, source, broker prompts or feedback belong
in telemetry. Metadata labels must contain plain nonsecret identifiers.

The [turn instructions](input/worker.md) define patch limits. Each complete
accepted response replaces named files atomically. No deletes or command
execution. B dispatches tasks in waves of at most --parallel workers. Each
wave sees the same starting text. Results merge in request order. The first
delegate writing a file wins for that group. A later overlapping patch is
rejected in full. Task receipts contain task, status and note. Status may
be ok, conflict, invalid, overflow, engine-error or timeout. The next
orchestrator can correct an unsuccessful delegation or request further work.
Invalid orchestrator responses stop the trial. A timeout ends the run.

## Original media handoff

The separate broker is a noncoding asset service. The adapter receives
only the common envelope plus units and batch. The controller validates
the [asset request schema](input/assets.schema.json), IDs, paths and
durations. Enforce the creative scope in the broker before fulfillment.
Use original neutral media only, with clearance for the supplied prompt,
voice and source. Reject unsuitable requests. Never fetch existing assets,
synthesize music, use a real person's likeness or copy project media.
A schema and approval flag alone cannot establish provenance.

For B the final 600 seconds are integration-only. All work-phase calls,
including the orchestrator, stop at the work cutoff; preserve last accepted
files and send reserve feedback. Reject a finalization response containing
new media or delegates atomically; allow at most one corrective response.
A has no reserve.

Group by kind in image, video, SFX and voice order. A batch contains at
most floor(units / cost) jobs. The default 4 scheduling units allow two
images at cost 2, one silent video at cost 4, or four audio items at cost 1.
Each invocation carries the complete ordered asset_plan, its SHA-256 over
canonical UTF-8 JSON, and zero-based asset_batch_index and asset_batch_count.
A trusted broker may fulfill the complete plan once, retaining verified
receipts in the isolated run, then return each requested batch in order.
No repeated expensive model epoch per batch and no unreviewed content; real
broker qualification is separate. The controller waits for one batch before
starting another. Units are
concurrency weights, not measured GPU memory. Tune to the lab before
comparison and hold constant for both tracks. Never launch extra coding
models as part of media generation.

Return an object with an items array, one entry per request in the same
order. Required keys per entry are listed below.

| Key | Contract |
| --- | --- |
| id | Exact request ID |
| base64 | Strict base64, 1 byte to 8 MiB decoded per job |
| sha256 | Lowercase hex SHA-256 of decoded bytes |
| provider, model, generation | Nonsecret provenance identifiers, 1–120 characters each, using letters, digits or . _ : / - |
| original, approved | Both JSON true only after broker review |

The controller supplies file paths from validated requests. Any malformed
receipt rejects its entire batch. An unavailable or rejected job must
produce no substitute. Use nonzero exit to decline a batch. Feedback
reports asset_ids and status. Valid receipts reach the next turn without
their base64 data. Design gracefully for pending or missing media. A gets
its broker work after the only model call and receives no response.
No broker secrets or raw generation logs enter this repository.

## Output interface

Each fresh ignored benchmark/runs/NAME directory contains

- project/ with accepted static files including index.html, and valid
  media under project/assets/. The controller writes only allowed files
  after the timed phase. Container scratch data never crosses the boundary.
- requests.json with the exact ordered private request array, including
  prompts, file names and durations. Keep separate from telemetry.
- manifest.json with protocol, baseline, controller and input hashes,
  config (track, pinned images, model, engine, quant, hardware and limits),
  host, utc_ms, deadline_ms, elapsed_seconds, stop, files (path to SHA-256),
  requests_sha256, assets, calls, model_calls, broker_calls, totals and
  missing counts. Calls include role, start_ms relative to start, deadline_ms,
  elapsed_ms, status and usage. Batch entries also give kind and count.
  Asset records link prompts by ID and prompt_sha256, and include provider,
  model, generation, file, kind, bytes, original, approved, mock and sha256.
- score.json only after the separate judge command. It records protocol,
  manifest hash, judge hash, browser and Playwright versions, track, fixture,
  total, maximum and checks with area, name, points and passed.

Use the active controller and grader bundle hashes in the experiment record.
Keep ignored run artifacts private. No automatic check-in or publication.

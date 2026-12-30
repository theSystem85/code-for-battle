# Civic Harbor v3 • runnable project benchmark

Measure how much of a playable, noncombat browser application a model can
deliver from a frozen brief. [Task](input/task.md), [worker instructions](input/worker.md)
and [asset schema](input/assets.schema.json) are the only authored model
inputs. Their raw UTF-8 bytes are locked in [inputs.json](inputs.json).
The [v2 regression tier](../SPEC.md) remains independently versioned.

## Quick check without models

Run these commands from benchmark/. Use Python 3.9+, Node 26 and the
repository's Playwright 1.58.1 with a locally installed compatible Chromium.
If needed, set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH to the installed binary
before running. Playwright launches an ephemeral headless profile. No
browser installation, game server, Docker, credentials or model is required
for the fixtures. Use a fresh name and package directory each time.

```sh
python3 -B v3/check.py
python3 -B v3/run.py --fixture demo --track A --seconds 6 --out sample-a
python3 -B v3/run.py --fixture demo --track B --seconds 6 --out sample-b
node v3/judge/browser.cjs runs/sample-a > runs/sample-a/score.json
node v3/judge/browser.cjs runs/sample-b > runs/sample-b/score.json
python3 -B v3/package_v3.py tmp/v3-dist
(cd tmp/v3-dist && shasum -a 256 -c -) < v3/SHA256SUMS
```

The deliberately unfinished fixture supplies a small document, linked script
and stylesheet, a working Zen toggle and a live region. It earns 13/100 on
each track. Its broker writes deterministic **non-media markers** for all
four kinds and two additional image jobs. No original media is generated.
These checks do not measure Qwen performance.

## Production protocol for the AI Lab

The following is a launch template for a later independent review. It requires
two **prebuilt, approved local images** implementing [the adapter contract](PROTOCOL.md).
No Pi adapter, Qwen weights, media provider or production credentials are
bundled. Set PI_IMAGE and BROKER_IMAGE to immutable local sha256 image IDs.
Use an identical model identifier, quantization, engine build, hardware
description, token limit, worker capacity, broker and cache policy for the
paired trials. Use the actual lab configuration in place of example labels.

```sh
for track in A B; do
  python3 -B v3/run.py --track "$track" --seconds 3600 \
    --model Qwen4 --quant "$QUANT" --engine "$PI_BUILD" --hardware "$LAB_HW" \
    --worker "$PI_IMAGE" --broker "$BROKER_IMAGE" --parallel 2 --units 4 \
    --tokens 32768 --bytes 3145728 --out "qwen4-pair1-$track"
done
```

- **A** gives the model one request for the entire multi-file project and
  any asset jobs. The broker fulfills requests after that response. No
  delegation, repair, review, retries or feedback. The same 3,600-second
  ceiling includes fulfillment.
- **B** gives the orchestrator and its delegates one shared 3,600-second
  wall budget. Each Pi turn uses the same pinned image and model. The
  orchestrator may iterate and delegate repeatedly, with bounded parallelism
  and no turn-count ceiling. It receives merged source, task feedback,
  conflicts and asset receipts. The judge never supplies feedback. Finish
  early with final=true or retain the last accepted changes at timeout.
- The budget starts after input verification and fresh run-directory
  creation. It includes process startup, inference, coordination and broker
  work. The host clock is monotonic. Every invocation receives the current UTC time, common hard deadline,
  remaining time, shorter work limit and phase. B reserves the last ten
  minutes for integration, cancelling all work-phase calls at the cutoff
  and refusing new media or delegates during finalization. A retains its
  single-response rule without a reserve. Late output is discarded. Cleanup, hashing the completed submission and evaluation
  happen outside the budget. Do not retry failed trials or select a best run.
- Use only preinstalled, audited workers. The controller pins the local Docker
  socket and immutable image IDs. It disables image pulls, container network,
  host mounts, credentials, privilege escalation and writable root filesystems.
  Each invocation has an ephemeral /work and bounded JSON pipes. No Docker
  socket is exposed inside workers. Keep images free of repository content,
  solutions, tests, credentials, shared caches and declared persistent volumes.
  The checked-in judge is held out from worker processes, not from repository
  readers or potential training data.

## Fixed evaluation

Grade once after each run using the same reviewed judge and browser build.
Pin that build externally and compare recorded browser versions. Feed only
the run directory to the grader. Store score.json beside manifest.json.
The independent judge serves verified project bytes through intercepted
requests to a synthetic origin. It checks DOM state, input actions and
reloads in fresh browser contexts. No project build scripts run on the host.

| Category | Points | Observations |
| --- | ---: | --- |
| Load | 8 | HTML, linked CSS and JS, clean boot |
| Layout | 10 | Desktop and phone map and controls |
| Accessibility | 8 | Live region, named buttons, keyboard and toggle label |
| Terrain | 10 | Complete grid, terrain features and visible marker |
| Movement | 10 | Keyboard, blocking, pause and touch |
| Economy | 12 | Initial balances, collection, delivery and construction |
| Maintenance | 8 | Admission, work and single payment |
| Settings | 6 | Focus recovery and retained mute |
| Persistence | 8 | Restored position, inventory and incomplete work across reload |
| Tutorial and Zen | 6 | Lesson change, dismissal and reversible HUD |
| Offline and update | 6 | Local events, continued interaction and safe deferral |
| Assets | 8 | Two per matching broker asset with browser load and use checks |

Each observation earns its own points or zero. Invalid or missing files cannot
be repaired by the grader. A failed trial with no runnable entry counts as
zero in the cohort. An infrastructure failure or integrity rejection must be
investigated separately and cannot be reported as a successful trial.
Record total, category results, elapsed time, stop reason, call counts,
reported tokens and missing counts. No speed bonus or v2 score is added.

Scope is sampled. DOM behavior cannot establish artistic merit, originality,
complete keyboard accessibility or source quality. Offline and update cases
use local events, not installed service workers. Exact media provenance needs
broker review. Request interception, CSP and a fresh profile are useful for
fixtures but do not constitute OS isolation for hostile generated JavaScript.
For real submissions use a disposable, offline, low-privilege grading runtime
with no personal data, a hard external resource limit and only the judge,
browser dependencies and read-only submission. Never open untrusted output
in a personal browser. Trust the controller, lab images and operator. The
manifest detects accidental alteration and is not a signed attestation.

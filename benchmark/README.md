# Code for Battle benchmarks

Use **[Civic Harbor v3](v3/README.md)** for the runnable browser project
comparison. It has a single-response track and a 60-minute Pi orchestrator
track with same-model delegates, local asset broker handoff and a separate
Playwright judge. The [frozen brief](v3/input/task.md) describes the project.
The [audit](../docs/spec-audit-2026-12-30.md) records unresolved evidence.

**[Civic Harbor v4](v4/README.md)** is the explicitly versioned track-split
infrastructure candidate (protocol 4): a one-shot track A with a read-only
reviewed supplied asset library and no media generator, and a 60-minute track
B with generated assets through the original broker. It reuses the v3 frozen
brief and broker schema by hash, keeps the same judge categories, and marks
the two tracks as different competitive conditions. v2 and v3 stay intact;
v4 adds new files only and is not a scored benchmark yet.

Use **[Civic Works v2](SPEC.md)** below for fast regression checks. Its
function-level scores are separate from v3 and v4. All tiers live here. Never
commit runs, generated media, logs, inventories or package archives.

This is a pilot, not a reconstruction benchmark for every current CFB feature. The audit identifies technical and specification gaps to address before broader coverage can be claimed. Neither track has been qualified against the real AI Lab backend yet.

## Civic Works v2 • regression tier

The [specification and scoring rubric](SPEC.md), runner, evaluator and
fixtures belong here in the existing repository. Use Python 3.9+, Node 26,
a C compiler, and either macOS sandbox-exec or Linux bubblewrap at
/usr/bin/bwrap with namespaces enabled. No network, credentials, weights,
game dependencies or new repository are needed for checks.

## Offline check

From benchmark/ choose new run names and a fresh package directory.

```sh
python3 -B check.py
python3 bench.py --fixture application --track A --seconds 2 --tokens 32 --out example-a
python3 bench.py --fixture delegate --track B --seconds 2 --tokens 32 --out example-b
python3 judge/score.py runs/example-a > runs/example-a/score.json
python3 judge/score.py runs/example-b > runs/example-b/score.json
python3 -B package.py tmp/bundle
(cd tmp/bundle && shasum -a 256 -c -) < SHA256SUMS
python3 -B audit.py --write
python3 -B audit.py --item 1438
```

The deliberately partial application fixture earns 7/100. The delegation
fixture earns 1/100. These are harness checks. The historical audit requires
the Git checkout and writes ignored CSVs under tmp/. Both offline archives
use fixed USTAR metadata and explicit regular-file lists. The generation
bundle has the runner, isolation code, ignore rules, three frozen inputs,
their SHA-256 lock and the source baseline. The grading bundle has the judge,
cases and matching lock. Fixtures and audits stay outside both. Verify
digests against reviewed SHA256SUMS. Version and rehash material changes.

## Local generation

Run bench.py from this directory. Each --out value is a new simple name
under benchmark/runs/. Reuse, traversal and a symlinked runs directory
are rejected. Do not force-add outputs. Only candidate.js and manifest.json
are retained by the runner. Store subsequent scores and logs there too.
External temporary workspaces are destroyed on exit. The trusted controller
reads the frozen inputs. The completion binary receives no checkout,
judge, prior runs, home directory or credential environment.

- On macOS sandbox-exec denies by default, granting the exact binary, GGUF
  and prompt paths plus system runtime reads and inherited output pipes.
  Root directory entry access supports loader startup. No home or project
  subtree, network or file writes are granted.
- On Linux bubblewrap isolates namespaces including networking. It binds
  only the three files and system library directories read-only, with a
  private device tree. Use an ordinary checkout outside system libraries.
- Unsupported OS, missing runtime or denied sandbox startup fails closed.
  There is no direct engine fallback. The --fixture switch invokes only
  fixed trusted synthetic code and cannot select a model. The real-launch
  probe compiles fixtures/probe.c, checks canary file denial, and inspects
  macOS outbound policy without sending traffic.

Use a trusted self-contained CPU binary and immutable weights outside the
checkout. Engines needing plugins, sibling libraries or GPU access may fail
in this profile. The executable must support llama-completion style flags
and emit raw completion text only. Paths and hardware below are examples.

```sh
ENGINE=/opt/local/bin/llama-completion
HW='example CPU only, 32 GiB'
run_local() {
  python3 bench.py --engine "$ENGINE" --hardware "$HW" --model "$1" \
    --gguf "/models/$1-$2.gguf" --quant "$2" --track "$3" --seconds 600 \
    --tokens 8192 --context 24576 --threads 4 --seed 42 --out "$1-$2-$3"
}
for track in A B; do
  run_local Qwen2.5-Coder-7B Q4_K_M "$track"
  run_local Qwen3-8B Q8_0 "$track"
  run_local MiniCPM Q4_K_M "$track"
  run_local NemoChonk Q4_K_M "$track"
done
```

Examples assume compatible local GGUF builds. Engine versions, model support,
chat templates and actual inference remain unverified. Use raw completion
consistently. Provide sufficient context for both a previous draft and its
replacement. Pin the runtime and keep weights, quantization, engine, hardware,
context, seed, threads, output cap and time allowance identical across each
pair. Report cold/warm cache policy. Do not select the best of repeated trials.

- **A** submits the first raw answer. One call, no retry, tools, review,
  feedback, delegation, formatting repairs or grader access.
- **B** gives the model the task, role and most recent complete draft.
  Every reply replaces it. A first line of `// DELEGATE` schedules a fresh
  same-model reviewer, `// FINAL` submits, otherwise the author revises.
  Reviewers may delegate again. Calls are serial with no count limit, no
  choice of backend and no grader feedback. The last completed draft wins.
- A monotonic deadline covers process startup, model loading per call,
  generation and handoffs. Preflight hashing, final reporting and grading
  are separate. A timeout kills the process group and discards the unfinished
  turn. Cleanup may finish after the deadline. No completed draft means no
  credit. Report failed and empty trials separately, counting zero in cohort
  averages. Do not silently retry. Output is capped by engine -n per call and
  256 KiB per stream per call. Exact token enforcement depends on engine support.

## Measurement and separation

After generation, run
`python3 judge/score.py runs/NAME > runs/NAME/score.json` once after the
trial. Retain the score with its manifest using the candidate hash. The
manifest includes the originating game commit, runner/engine/weights hashes,
input hashes, UTC start, configuration, per-call roles, bytes, times, usage,
totals and missing counter counts. No prompt, output text or raw log in
telemetry. Keep generated source private since models can echo inputs.

Native timing lines expose prompt evaluations, sample and decode runs when
available. Runs are not exact token counts. A trusted single-call adapter can
emit one stderr line like
`BENCH_USAGE {"input":120,"output":40,"reasoning":10,"cached_input":0,"total":160}`.
Output includes reasoning and input includes cached tokens. Missing counters
remain unknown. Totals cover reported calls only. Never infer tokens from
bytes. Exclude adapters that retry, call other models, use tools or send data.

The judge checks 40 two-point field groups over 20 application inputs
and 20 one-point groups over 16 companion inputs. Each group matches all
specified fields exactly. Missing fields, invalid results, timeouts and throws
earn zero for affected checks. Extra fields are ignored. No speed bonus.
Report category scores and total with elapsed time, stop reason, call count
and missing-usage counts. Results do not transfer to earlier versions.

The judge sends one stimulus at a time to a fresh Node process with the
permission model, no injected host functions and a VM timeout. Expected
values stay in the Python controller. Node VM is not a security boundary.
Use a disposable offline OS sandbox for grading untrusted submissions.
The runner sandbox protects generation separately. Local reviewers can
read the judge in Git, so the holdout applies to the isolated model process
only. A model pretrained on published material could have prior knowledge.
The manifest is unsigned and assumes a trusted operator.

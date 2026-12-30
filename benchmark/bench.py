"""Offline, single-backend generator. No candidate execution or judge imports."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import platform
import re
import selectors
import signal
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone

sys.dont_write_bytecode = True
from isolation import isolate, run_directory

ROOT = Path(__file__).resolve().parent
INPUT = ('input/v2/spec.md', 'input/v2/courier.md', 'input/v2/skills.md')
LIMIT = 256 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def file_hash(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def file_identity(path):
    stat = path.stat()
    return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns


def inputs():
    lock = json.loads((ROOT / 'inputs.json').read_text())
    if set(lock) != set(INPUT):
        raise ValueError('unexpected input list')
    for name in INPUT:
        if (ROOT/name).resolve() != ROOT/name or file_hash(ROOT / name) != lock[name]:
            raise ValueError('input hash mismatch')
    return lock


def invoke(argv, prompt, deadline, files):
    # The backend is a trusted text completer, never an agent shell.
    with tempfile.TemporaryDirectory() as work, selectors.DefaultSelector() as sel:
        task = Path(work, 'task')
        task.mkdir()
        (task / 'task.txt').write_bytes(prompt)
        env = dict(HOME=work, TMPDIR=work, PATH=os.defpath, LC_ALL='C')
        if files:
            argv = isolate(*files, (task/'task.txt').resolve(), argv)
        if time.monotonic() >= deadline:
            return 'timeout', b'', b''
        with subprocess.Popen(argv, cwd=task, env=env, stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              start_new_session=True) as proc:
            out, log = bytearray(), bytearray()
            sel.register(proc.stdout, selectors.EVENT_READ, out)
            sel.register(proc.stderr, selectors.EVENT_READ, log)
            status = 'timeout'
            try:
                while sel.get_map() and time.monotonic() < deadline:
                    for key, _ in sel.select(max(0, deadline - time.monotonic())):
                        block = os.read(key.fd, 8192)
                        if not block:
                            sel.unregister(key.fd)
                        elif len(key.data) + len(block) > LIMIT:
                            return 'overflow', b'', bytes(log)
                        else:
                            key.data.extend(block)
                code = proc.wait(timeout=max(0, deadline - time.monotonic()))
                if time.monotonic() <= deadline:
                    status = 'error' if code else 'ok'
            except subprocess.TimeoutExpired:
                pass
            finally:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            return status, bytes(out), bytes(log)


def usage(log, fixture):
    # Optional trusted wrapper emits a numeric summary on its own line.
    for line in reversed(log.splitlines()):
        if line.startswith(b'BENCH_USAGE ') or fixture:
            try:
                counters = json.loads(line if fixture else line[12:])
                return {k:v for k,v in counters.items()
                        if k in ('input','output','reasoning','cached_input','total')
                        and type(v) is int and v >= 0}
            except (ValueError, AttributeError):
                continue
    # llama.cpp reports evaluated tokens and decode runs, not necessarily
    # generated tokens (sampling, prompt cache and EOS differ).
    stats = {}
    for key, label in [('prompt_eval', 'prompt eval'), ('decode_runs', 'eval'),
                       ('sample_runs', 'sample')]:
        hits = re.findall(r'(?:^|: )\s*' + label + r' time\s*=.*?/\s*(\d+) (?:tokens|runs)',
                          log.decode(errors='replace'), re.M)
        if hits:
            stats[key] = sum(map(int, hits))
    return stats


def generate(a):
    lock = inputs()
    chunks = [(ROOT / name).read_bytes() for name in INPUT]
    if any(digest(data) != lock[name] for name, data in zip(INPUT, chunks)):
        raise ValueError('input changed')
    spec = b'\n'.join(chunks)
    files = None
    identity = None
    if a.fixture:
        backend = ROOT / 'fixtures/fake.py'
        base = [sys.executable, '-I', str(backend), a.fixture]
        model, quant, engine = 'synthetic', 'none', 'fixture'
        weights = None
    else:
        if not (a.gguf and a.engine and a.quant and a.model and a.hardware):
            raise ValueError('supply --engine --gguf --model --quant --hardware')
        backend = a.engine.resolve(strict=True)
        gguf = a.gguf.resolve(strict=True)
        for f in (backend,gguf):
            if not f.is_file() or ROOT.parent in f.parents:
                raise ValueError('use regular runtime files outside the checkout')
        files = (backend,gguf)
        identity = tuple(file_identity(f) for f in files)
        weights = file_hash(gguf)
        model, quant, engine = a.model, a.quant, backend.name
        base = ['--no-display-prompt',
                '--no-conversation', '--temp', '0', '--seed', str(a.seed),
                '-c', str(a.context), '-t', str(a.threads)]
    argv = base + ['-n', str(a.tokens)]
    a.out = run_directory(ROOT,a.out)
    calls = []
    manifest = dict(version=2, sandbox=sys.platform if files else 'synthetic-only',
                    isolation_sha256=file_hash(ROOT/'isolation.py'), inputs=lock, generator=file_hash(__file__),
                    commit=(ROOT / 'baseline.txt').read_text().strip(),
                    model=model, quant=quant, engine=engine, weights_sha256=weights,
                    engine_sha256=file_hash(backend), fixture=a.fixture,
                    hardware=a.hardware or platform.machine(), platform=platform.platform(),
                    python=platform.python_version(), track=a.track, seconds=a.seconds,
                    tokens_per_call=a.tokens, byte_limit=LIMIT, seed=a.seed,
                    context=a.context, threads=a.threads, temperature=0, calls=calls,
                    utc=datetime.now(timezone.utc).isoformat())
    start = time.monotonic()
    deadline = start + a.seconds
    candidate = b''
    role = 'author'
    instruction = (b'\nBudget track. Return a complete replacement every turn. '
                   b'Optional first line // FINAL stops, // DELEGATE requests a fresh '
                   b'same-model reviewer next turn. Otherwise revise next turn.\n')
    stop = 'budget'
    while time.monotonic() < deadline:
        prompt = spec
        if a.track == 'B':
            prompt += instruction + role.encode() + b'\nPrevious draft follows.\n' + candidate
        before = time.monotonic()
        if before >= deadline:
            break
        try:
            if files and identity != tuple(file_identity(f) for f in files):
                stop = 'runtime-changed'
                break
            status, answer, log = invoke(argv, prompt, deadline, files)
        except OSError:
            status, answer, log = 'launch-error', b'', b''
        used = usage(log, a.fixture)
        if status == 'ok' and not answer.strip():
            status = 'empty'
        if status == 'ok' and a.track == 'B' and answer.startswith(b'// DELEGATE') and answer.splitlines()[0] != b'// DELEGATE':
            status = 'invalid-delegation'
        if used.get('output', 0) > a.tokens:
            status = 'overflow'
        if time.monotonic() > deadline:
            status = 'timeout'
        calls.append(dict(role=role, model=model, status=status, usage=used,
                          input_bytes=len(prompt), output_bytes=len(answer),
                          seconds=time.monotonic() - before))
        if status != 'ok':
            stop = status
            break
        candidate = answer
        if a.track == 'A' or answer.startswith(b'// FINAL'):
            stop = 'submitted'
            break
        role = 'reviewer' if answer.startswith(b'// DELEGATE') else 'author'
    elapsed = time.monotonic() - start
    for call in calls:
        u = call['usage']
        if 'input' in u and 'output' in u:
            u.setdefault('total', u['input'] + u['output'])
    keys = sorted({key for call in calls for key in call['usage']})
    totals = {key: sum(c['usage'][key] for c in calls if key in c['usage']) for key in keys}
    manifest.update(elapsed=elapsed, stop=stop, call_count=len(calls),
                    totals=totals, missing_usage={k: sum(k not in c['usage'] for c in calls)
                    for k in set(keys) | {'input', 'output', 'reasoning', 'total'}},
                    candidate_sha256=digest(candidate))
    (a.out / 'candidate.js').write_bytes(candidate)
    (a.out / 'manifest.json').write_text(json.dumps(manifest, indent=2, sort_keys=True)+'\n')
    print(stop, len(calls), 'calls')
    return 0 if candidate and stop in ('submitted', 'budget', 'timeout') else 1


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--track', choices=['A','B'], required=True)
    p.add_argument('--seconds', type=float, required=True)
    p.add_argument('--tokens', type=int, required=True)
    p.add_argument('--out', type=str, required=True)
    backend = p.add_mutually_exclusive_group(required=True)
    backend.add_argument('--engine', type=Path)
    backend.add_argument('--fixture', choices=['partial','loop','slow','overflow','delegate','mismatch','probe','application'])
    p.add_argument('--gguf', type=Path)
    p.add_argument('--quant')
    p.add_argument('--hardware')
    p.add_argument('--model')
    p.add_argument('--context', type=int, default=8192)
    p.add_argument('--threads', type=int, default=4)
    p.add_argument('--seed', type=int, default=42)
    args = p.parse_args()
    if not math.isfinite(args.seconds) or min(args.seconds,args.tokens,args.context,args.threads)<=0:
        p.error('positive finite limits required')
    if args.fixture and (args.model or args.gguf or args.quant):
        p.error('fixture identity is fixed')
    sys.exit(generate(args))

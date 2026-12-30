"""Private, offline evaluator. Never install on the generation host."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
sys.dont_write_bytecode = True
from cases import CASES as APPLICATION

ROOT = Path(__file__).resolve().parents[1]
# Only one stimulus and the candidate enter a worker. No host objects in context.
WORKER = r"""
const vm = require('node:vm')
const {source, commands} = JSON.parse(require('node:fs').readFileSync(0,'utf8'))
const context = vm.createContext(Object.create(null), {
  codeGeneration: {strings:false, wasm:false}, microtaskMode:'afterEvaluate'
})
const setup = '"use strict"; Date=undefined; Math.random=undefined; Object.freeze(Math);\n'
const entry = Array.isArray(commands) ? 'play' : 'app'
const check = '\n;JSON.stringify(' + entry + '(' + JSON.stringify(commands) + '))'
try {
  const result = vm.runInContext(setup + source + check, context, {timeout:150})
  if (typeof result === 'string' && result.length <= 8192) process.stdout.write(result)
} catch {}
"""

# Each observation is independent, including fields sharing one stimulus.
A = [[2,0],[4,2]]
B = [[4,2]]
CASES = [
    ('', [('state',1,dict(x=0,y=0,ticks=0,coins=0,paused=False,muted=False,fruit=A)),
          ('render',1,dict(rows=['@.*..','.#...','...#*','.....']))]),
    ('P R ? M', [('state',1,dict(paused=True,muted=True,ticks=0,x=0))]),
    ('P D P D r', [('state',1,dict(paused=False,ticks=1,y=1))]),
    ('L U R D', [('move',1,dict(x=1,y=0,ticks=4))]),
    ('D D R R R', [('move',1,dict(x=2,y=2,ticks=5))]),
    ('R R R R R D D D D', [('move',1,dict(x=4,y=3,ticks=9)),
                            ('economy',1,dict(coins=6,fruit=[])),
                            ('render',1,dict(rows=['.....','.#...','...#.','....@']))]),
    ('D D D R U L U', [('move',1,dict(x=0,y=1,ticks=7))]),
    ('R R D D L U', [('move',1,dict(x=1,y=2,ticks=6))]),
    ('R R', [('economy',1,dict(coins=3,fruit=B)),
             ('render',1,dict(rows=['..@..','.#...','...#*','.....']))]),
    ('R R L R', [('economy',1,dict(coins=3,fruit=B))]),
    ('L R D R', [('sound',1,dict(sounds=['step','pick']))]),
    ('M R M P R P R M L', [('sound',1,dict(sounds=['pick'],muted=True))]),
    ('D LOAD', [('save',1,dict(y=1,ticks=1))]),
    ('R SAVE R LOAD R LOAD', [('save',1,dict(x=1,ticks=1,coins=0,fruit=A))]),
    ('R SAVE R P SAVE P D LOAD', [('save',1,dict(paused=True,y=0,ticks=2,coins=3,fruit=B))]),
    ('SAVE R M LOAD D', [('save',1,dict(muted=True,sounds=['step'],x=0,y=1,ticks=1))])
]


def run(node, work, source, commands):
    try:
        p = subprocess.run([node, '--permission', '--no-addons', '--disable-proto=throw',
                            '--max-old-space-size=32', '-e', WORKER],
                           cwd=work, env={'HOME':work, 'PATH':os.defpath},
                           input=json.dumps(dict(source=source,commands=commands.split() if isinstance(commands,str) else commands)).encode(),
                           capture_output=True, timeout=1)
        result = json.loads(p.stdout) if not p.returncode else None
        return result if type(result) is dict else {}
    except (ValueError, RecursionError, subprocess.TimeoutExpired):
        return {}


def score(path):
    node = shutil.which('node')
    if not node:
        raise SystemExit('Node 26 required')
    version = subprocess.check_output([node,'--version'],text=True).strip()
    if not version.startswith('v26.'):
        raise SystemExit('Use Node 26 for the v2 permission profile')
    if (path/'candidate.js').stat().st_size > 262144:
        raise SystemExit('oversize submission')
    source = (path/'candidate.js').read_bytes()
    meta = json.loads((path/'manifest.json').read_text())
    lock = json.loads((ROOT/'inputs.json').read_text())
    if (len(source) > 262144 or hashlib.sha256(source).hexdigest()!=meta['candidate_sha256']
            or meta['inputs'] != lock or meta['version'] != 2):
        raise SystemExit('candidate or input mismatch')
    calls = meta['calls']
    if (meta['track'] not in ('A','B') or not calls or len(calls) != meta['call_count']
            or (meta['track']=='A' and (len(calls)!=1 or calls[0]['role']!='author'))
            or any(c['model'] != meta['model'] for c in calls)
            or meta['stop'] not in ('submitted','timeout','budget')
            or any(c['status'] != 'ok' for c in calls[:-1])
            or calls[-1]['status'] != ('timeout' if meta['stop']=='timeout' else 'ok')):
        raise SystemExit('invalid run protocol')
    earned, possible = {}, {}
    with tempfile.TemporaryDirectory() as work:
        for commands, checks in CASES + APPLICATION:
            result = run(node,work,source.decode(errors='replace'),commands)
            for name, points, expected in checks:
                possible[name] = possible.get(name,0) + points
                ok = all(k in result and type(result[k]) is type(v) and result[k]==v
                         and json.dumps(result[k],sort_keys=True)==json.dumps(v,sort_keys=True)
                         for k,v in expected.items())
                earned[name] = earned.get(name,0) + (points if ok else 0)
    return dict(coverage='Civic Works v2 sampled application contracts', earned=earned, possible=possible,
                total=sum(earned.values()), maximum=sum(possible.values()),
                judge=hashlib.sha256(Path(__file__).read_bytes() + Path(__file__).with_name('cases.py').read_bytes()).hexdigest(),
                node=version,
                candidate=meta['candidate_sha256'], track=meta['track'])


if __name__ == '__main__':
    print(json.dumps(score(Path(sys.argv[1])),sort_keys=True))

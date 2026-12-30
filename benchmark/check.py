"""Small offline black-box checks. Run with python3 -B check.py."""
import json
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

from unittest.mock import patch
from bench import ROOT, file_hash, usage
from isolation import isolate


class Protocol(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name).resolve()
        self.runner = self.work/'project/benchmark'
        shutil.copytree(ROOT,self.runner,ignore=shutil.ignore_patterns('runs','tmp','__pycache__'))

    def cli(self, *args, ok=True):
        p = subprocess.run([sys.executable,'-B', *args], cwd=self.work,
                           env=dict(os.environ, SECRET_CANARY='private'),
                           capture_output=True, text=True, timeout=12)
        self.assertEqual(p.returncode == 0, ok, p.stderr)
        return p.stdout

    def trial(self, mode, track='A', seconds=2, tokens=32, ok=True):
        out = self.runner/'runs'/(mode+track)
        self.cli(self.runner/'bench.py','--fixture',mode,'--track',track,'--seconds',str(seconds),
                 '--tokens',str(tokens),'--out',out.name,ok=ok)
        raw = (out/'manifest.json').read_text()
        for text in ['Orchard Courier','Civic Works','function play','draft_one','SECRET_CANARY']:
            self.assertNotIn(text,raw)
        return out, json.loads(raw)

    def grade(self, out):
        return json.loads(self.cli(ROOT/'judge/score.py',out))

    def test_one_shot_partial_and_parity(self):
        a,m = self.trial('delegate')
        self.assertEqual(m['call_count'],1)
        b,n = self.trial('delegate','B')
        self.assertEqual([c['role'] for c in n['calls']],['author','reviewer'])
        self.assertEqual({c['model'] for c in n['calls']},{n['model']})
        self.assertEqual(n['totals'],dict(input=24,output=16,reasoning=4,total=40))
        result = self.grade(a)
        self.assertEqual(result,self.grade(a))
        self.assertEqual(result['total'],1)
        self.assertEqual(result['maximum'],100)
        self.assertEqual(result['earned'],self.grade(b)['earned'])
        n['calls'][1]['model'] = 'another'
        (b/'manifest.json').write_text(json.dumps(n))
        self.cli(ROOT/'judge/score.py',b,ok=False)
        (a/'candidate.js').write_text('changed')
        self.cli(ROOT/'judge/score.py',a,ok=False)

    def test_application(self):
        out,_ = self.trial('application')
        score = self.grade(out)
        self.assertEqual(score['earned']['shell'],4)
        self.assertEqual(score['earned']['works'],2)
        self.assertEqual(score['total'],7)
        for area in 'shell settings traffic terrain works logistics archive lifecycle'.split():
            self.assertEqual(score['possible'][area],10)

    def test_deadlines(self):
        out,m = self.trial('slow',seconds=.4,ok=False)
        self.assertEqual(m['stop'],'timeout')
        self.assertLess(m['elapsed'],2)
        self.assertFalse((out/'candidate.js').read_bytes())
        out,m = self.trial('loop','B',seconds=1)
        self.assertEqual([c['status'] for c in m['calls']],['ok','timeout'])
        self.assertIn('draft_one',(out/'candidate.js').read_text())
        self.assertEqual(m['missing_usage']['output'],1)

    def test_caps_and_identity(self):
        for mode,limit,reason in [('overflow',32,'overflow'),('partial',7,'overflow'),
                                  ('mismatch',32,'invalid-delegation')]:
            out,m = self.trial(mode,'B',tokens=limit,ok=False)
            self.assertEqual(m['stop'],reason)
            self.assertEqual(m['call_count'],1)
            self.assertFalse((out/'candidate.js').read_bytes())
        self.assertEqual(usage(b'perf: prompt eval time = 2 ms / 55 tokens\nperf: eval time = 1 ms / 9 runs',False),
                         dict(prompt_eval=55,decode_runs=9))

    def test_host_access(self):
        out,_ = self.trial('probe')
        self.assertEqual(self.grade(out)['total'],0)

    @unittest.skipUnless((ROOT.parent/'.git').exists(),'needs the checkout')
    def test_ignore_rules(self):
        names = ['runs/sample/candidate.js','runs/sample/manifest.json','runs/sample/score.json',
                 'runs/sample/nested/trace.log','tmp/audit.csv','tmp/archive.tar']
        found = subprocess.check_output(['git','check-ignore','--no-index',*names],cwd=ROOT,text=True)
        self.assertEqual(found.splitlines(),names)
        self.assertFalse(subprocess.check_output(['git','ls-files','--','runs','tmp'],cwd=ROOT))

    def test_output_guard(self):
        for name in ['../bad','/tmp/bad','..','runs/nested']:
            self.cli(self.runner/'bench.py','--fixture','partial','--track','A',
                     '--seconds','1','--tokens','32','--out',name,ok=False)
        self.trial('partial')
        self.cli(self.runner/'bench.py','--fixture','partial','--track','A',
                 '--seconds','1','--tokens','32','--out','partialA',ok=False)
        shutil.rmtree(self.runner/'runs')
        (self.runner/'runs').symlink_to(self.work)
        self.cli(self.runner/'bench.py','--fixture','partial','--track','A',
                 '--seconds','1','--tokens','32','--out','escape',ok=False)
        self.assertFalse((self.work/'escape').exists())

    def test_input_and_argument_boundaries(self):
        for seconds,limit in [('nan','32'),('0','32'),('1','0'),('inf','20')]:
            self.cli(self.runner/'bench.py','--fixture','partial','--track','A',
                     '--seconds',seconds,'--tokens',limit,'--out','bad',ok=False)
        self.assertFalse((self.runner/'runs').exists())
        self.cli(self.runner/'bench.py','--fixture','partial','--model','different',
                 '--track','A','--seconds','2','--tokens','32','--out','bad',ok=False)
        extra = self.runner/'input/v2/anything.md'
        extra.write_text('SOURCE_CANARY')
        (self.runner/'hidden').write_text('JUDGE_CANARY')
        _,meta = self.trial('partial')
        self.assertEqual(meta['calls'][0]['input_bytes'],sum(
            (self.runner/path).stat().st_size for path in meta['inputs'])+2)
        self.assertEqual(len(meta['inputs']),3)
        self.assertEqual(usage(b'BENCH_USAGE {"input":12,"output":-2,"total":true,"text":"secret"}',False),
                         {'input':12})

    def test_runtime_policy(self):
        files = [self.work/n for n in ('engine','weights','task')]
        with patch.object(sys,'platform','linux'):
            cmd = isolate(*files,['-n','3'])
            self.assertEqual(cmd[0],'/usr/bin/bwrap')
            self.assertIn('--unshare-all',cmd)
            self.assertNotIn('--bind',cmd)
            self.assertNotIn('--share-net',cmd)
            for path in files:
                self.assertEqual(cmd[cmd.index(str(path))-1],'--ro-bind')
            self.assertNotIn(str(ROOT),cmd)
        with patch.object(sys,'platform','unknown'):
            with self.assertRaises(ValueError):
                isolate(*files,[])

    def test_process_isolation(self):
        # Replace the runner with exactly its shipped files, keeping canaries outside.
        self.cli(ROOT/'package.py','isolated-bundle')
        self.runner = self.work/'project/export'
        with tarfile.open(self.work/'isolated-bundle/runner-v2.tar') as tar:
            for member in tar:
                dest = self.runner/member.name
                dest.parent.mkdir(parents=True,exist_ok=True)
                dest.write_bytes(tar.extractfile(member).read())
        engine = self.work/'probe'
        (self.work/'weights').write_text('Weights')
        source = self.runner.parent/'solution.js'
        source.write_text('SOURCE_CANARY')
        hidden = self.runner.parent/'benchmark/judge/score.py'
        blocked = [source,hidden,self.runner/'bench.py',ROOT/'judge/score.py',
                   self.work/'canaries.h',ROOT.parent/'src/saveGame.js']
        self.assertTrue(hidden.is_file() and source.is_file())
        (self.work/'canaries.h').write_text('const char *blocked[] = {'+
            ','.join(json.dumps(str(f)) for f in blocked)+'};')
        subprocess.run(['cc','-I',self.work,ROOT/'fixtures/probe.c','-o',engine],check=True)
        args = [self.runner/'bench.py','--engine',engine,'--gguf','weights',
                '--model','probe','--quant','mock','--hardware','cpu',
                '--track','A','--seconds','3','--tokens','32','--out','isolated']
        self.cli(*args)
        run = self.runner/'runs/isolated'
        self.assertEqual(sorted(os.listdir(run)),['candidate.js','manifest.json'])
        meta = (run/'manifest.json').read_text()
        self.assertNotIn('SECRET_CANARY',meta)
        self.assertEqual(json.loads(meta)['totals'],dict(input=15,output=9,total=24))
        self.assertEqual(self.grade(run)['total'],1)
        args[args.index('--track')+1] = 'B'
        args[-1] = 'review'
        self.cli(*args)
        review = json.loads((self.runner/'runs/review/manifest.json').read_text())
        self.assertEqual([x['role'] for x in review['calls']],['author','reviewer'])
        engine.chmod(0o600)
        args[-1] = 'unlaunchable'
        self.cli(*args,ok=False)
        failed = self.runner/'runs/unlaunchable'
        self.assertFalse((failed/'candidate.js').read_bytes())
        self.assertIn(json.loads((failed/'manifest.json').read_text())['stop'],['error','launch-error'])
        args[4] = hidden
        args[-1] = 'rejected'
        self.cli(*args,ok=False)
        self.assertFalse((self.runner/'runs/rejected').exists())

    def test_separation_and_hashes(self):
        for d in ['one','two']:
            hashes = self.cli(ROOT/'package.py',d)
            self.assertEqual(hashes,(ROOT/'SHA256SUMS').read_text())
        expected = {name: sha for sha,name in (row.split() for row in (ROOT/'SHA256SUMS').read_text().splitlines())}
        for name in ['runner-v2.tar','private-v2.tar']:
            self.assertEqual(file_hash(self.work/'one'/name),expected[name])
            self.assertEqual(file_hash(self.work/'one'/name),file_hash(self.work/'two'/name))
        with tarfile.open(self.work/'one/runner-v2.tar') as tar:
            self.assertEqual(sorted(tar.getnames()),['.gitignore','baseline.txt','bench.py','input/v2/courier.md','input/v2/skills.md',
                                                    'input/v2/spec.md','inputs.json','isolation.py'])
            for member in tar:
                path = self.work/member.name
                path.parent.mkdir(exist_ok=True,parents=True)
                path.write_bytes(tar.extractfile(member).read())
        answer,_ = self.trial('partial')
        private = self.work/'private'
        with tarfile.open(self.work/'one/private-v2.tar') as tar:
            self.assertEqual(sorted(tar.getnames()),['inputs.json','judge/cases.py','judge/score.py'])
            for member in tar:
                path = private/member.name
                path.parent.mkdir(exist_ok=True,parents=True)
                path.write_bytes(tar.extractfile(member).read())
        self.assertEqual(json.loads(self.cli(private/'judge/score.py',answer))['total'],1)
        (self.work/'input/v2/spec.md').write_text('tamper')
        self.cli('bench.py','--track','A','--fixture','partial','--seconds','1',
                 '--tokens','32','--out','bad',ok=False)
        self.assertFalse((self.work/'runs/bad').exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)

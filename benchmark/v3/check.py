"""Offline v3 controller, broker and real browser checks. No Docker or inference."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest

from run import HERE, ROOT, INPUTS, frozen, sha, text_files
from assets import batches, validate
from runtime import container


class Contracts(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.root = self.base/'benchmark'
        shutil.copytree(HERE,self.root/'v3',ignore=shutil.ignore_patterns('__pycache__'))
        for f in ['isolation.py','baseline.txt','.gitignore']:
            shutil.copyfile(ROOT/f,self.root/f)

    def cli(self,mode,track='A',ok=True,seconds=6,*extra):
        name = mode+track
        result = subprocess.run([sys.executable,'-B',self.root/'v3/run.py','--out',name,
            '--fixture',mode,'--track',track,'--seconds',str(seconds),*extra],
            capture_output=True,timeout=12,env=dict(os.environ,TOKEN='secret-canary'))
        self.assertEqual(result.returncode==0,ok,result.stderr)
        path = self.root/'runs'/name
        raw = (path/'manifest.json').read_text()
        for forbidden in ('secret-canary','Welcome to the harbor','<html','ready one','NO MEDIA'):
            self.assertNotIn(forbidden,raw)
        m = json.loads(raw)
        self.assertEqual(m['deadline_ms']-m['utc_ms'],1000*seconds)
        self.assertTrue(all(c['deadline_ms']==m['deadline_ms'] for c in m['calls']))
        self.assertEqual(m['inputs'],frozen()[1])
        return path,m

    def grade(self,path,ok=True):
        result = subprocess.run(['node',HERE/'judge/browser.cjs',path],
                                capture_output=True,timeout=75)
        self.assertEqual(result.returncode==0,ok,result.stderr)
        if ok:
            return json.loads(result.stdout)

    def test_browser_and_tracks(self):
        a,ma = self.cli('demo')
        b,mb = self.cli('demo','B')
        self.assertEqual(ma['model_calls'],1)
        self.assertEqual(mb['model_calls'],4)
        self.assertEqual(mb['totals'],dict(input=400,output=160,total=560,reasoning=20))
        self.assertTrue((b/'project/note.txt').is_file())
        self.assertEqual(ma['broker_calls'],5)
        self.assertEqual(ma['assets'],mb['assets'])
        self.assertEqual([x.get('count') for x in ma['calls'][1:]],[2,1,1,1,1])
        j,k = self.grade(a),self.grade(b)
        self.assertEqual(j['checks'],k['checks'])
        self.assertEqual(j['total'],13)
        self.assertEqual(j['maximum'],100)
        self.assertEqual(len({c['area'] for c in j['checks']}),12)
        self.assertFalse(any(c['passed'] for c in j['checks'] if c['area']=='assets'))
        (a/'project/main.js').write_text('tamper')
        self.grade(a,False)
        mb['calls'][1]['model']='other'
        (b/'manifest.json').write_text(json.dumps(mb))
        self.grade(b,False)

    def test_conflict_and_receipts(self):
        b,_ = self.cli('conflict','B')
        self.assertEqual((b/'project/same.txt').read_text(),'one')
        _,failed = self.cli('badasset','B')
        self.assertEqual(failed['assets'],[])
        self.assertTrue(all(c['status']=='invalid' for c in failed['calls'] if c['role']=='assets'))

    def test_caps_and_identity(self):
        for mode,track,status in [('escape','A','invalid'),('delegateA','A','invalid'),
                                  ('overspend','A','overflow'),('wrong','B','identity-error')]:
            path,m = self.cli(mode,track,False)
            self.assertEqual(m['stop'],status)
            self.assertFalse((path/'outside.js').exists())
        _,m=self.cli('demo','A',False,5,'--bytes','15')
        self.assertEqual(m['stop'],'overflow')

    def test_deadlines(self):
        for mode,track in [('slow','A'),('slowagent','B'),('slowbroker','A')]:
            path,m = self.cli(mode,track,mode!='slow',1)
            self.assertEqual(m['stop'],'timeout')
            self.assertLess(m['elapsed_seconds'],3)
            self.assertTrue(any(c['status']=='timeout' for c in m['calls']))
            self.assertFalse((path/'project/note.txt').exists())
            self.assertFalse(m['assets'])

    def test_finalization_reserve(self):
        path,m = self.cli('reserve','B',True,6,'--finalization-reserve-seconds','5')
        self.assertEqual(m['model_calls'],3)
        self.assertEqual(m['broker_calls'],0)
        self.assertEqual([x['phase'] for x in m['calls']],['work','work','finalize'])
        self.assertEqual([x['status'] for x in m['calls']],['ok','timeout','ok'])
        self.assertIn('index.html',m['files'])
        self.assertLess(m['elapsed_seconds'],5)
        self.assertEqual((path/'project/note.txt').read_text(),'finalized without new work')

    def test_finalization_atomic_rejection(self):
        path,m = self.cli('reserve-reject','B',True,6,'--finalization-reserve-seconds','5')
        self.assertEqual(m['model_calls'],4)
        self.assertEqual(m['broker_calls'],0)
        self.assertNotIn('bad.txt',m['files'])
        self.assertIn('index.html',m['files'])
        self.assertEqual(m['assets'],[])
        self.assertEqual([x['phase'] for x in m['calls']],['work','work','finalize','finalize'])
        self.assertEqual([x['status'] for x in m['calls']],['ok','timeout','invalid','ok'])
        self.assertEqual((path/'project/note.txt').read_text(),'finalized without new work')

    def test_runtime_contract(self):
        argv = container('sha256:'+'1'*64,'fixture',3.5)
        for option in ['--network=none','--read-only','--cap-drop=ALL','--pull=never','3.500s','/opt/lab/turn']:
            self.assertIn(option,argv)
        for option in ['-v','--mount','--privileged','--net=host',str(ROOT)]:
            self.assertNotIn(option,argv)
        self.assertEqual(argv[1:3],['--host','unix:///var/run/docker.sock'])
        for args in [['--seconds','2'],['--worker','untrusted:latest'],['--fixture','demo','--model','x']]:
            r = subprocess.run([sys.executable,'-B',self.root/'v3/run.py','--out','bad','--track','A',*args],
                               capture_output=True,timeout=2)
            self.assertNotEqual(r.returncode,0)
        self.assertFalse((self.root/'runs/bad').exists())

    def test_paths_and_requests(self):
        for name in ['a/../file.js','/main.js','assets/clip.js','a\\x.js','index.HTML','x.bin','../a.css']:
            with self.assertRaises(ValueError):
                text_files({name:'x'},{})
        for patch in [{'a.js':'x','A.js':'y'},{'file.js':'x','file.js/y.js':'z'}]:
            with self.assertRaises(ValueError):
                text_files(patch,{})
        jobs = json.loads((HERE/'input/assets.schema.json').read_text())['examples'][0]
        validate(jobs,[])
        self.assertEqual([x[0]['kind'] for x in batches(jobs[::-1],4)],['image','video','sfx','voice'])
        for bad in [jobs*2,[dict(jobs[0],file='../x.webp')],[dict(jobs[1],seconds=8)],
                    [dict(jobs[0],kind='unknown')],[dict(jobs[2],prompt='')]]:
            with self.assertRaises((ValueError,KeyError)):
                validate(bad,[])

    def test_packages_and_lock(self):
        for folder in ['one','two']:
            output = subprocess.check_output([sys.executable,'-B',HERE/'package_v3.py',self.base/folder])
            self.assertEqual(output,(HERE/'SHA256SUMS').read_bytes())
        for component in ['controller','judge']:
            filename=component+'-v3.tar'
            self.assertEqual((self.base/'one'/filename).read_bytes(),(self.base/'two'/filename).read_bytes())
            with tarfile.open(self.base/'one'/filename) as t:
                entries=set(t.getnames())
                self.assertFalse(any('fixtures' in n or 'runs/' in n for n in entries))
                if component=='judge':
                    self.assertEqual(entries,{'v3/judge/browser.cjs','v3/inputs.json'})
                else:
                    self.assertFalse(any('judge' in n for n in entries))
                    self.assertTrue(all('v3/input/'+n in entries for n in INPUTS))
        (self.root/'v3/input/task.md').write_text('tampered')
        r=subprocess.run([sys.executable,'-B',self.root/'v3/run.py','--out','bad','--track','B','--fixture','demo'],
                         capture_output=True)
        self.assertNotEqual(r.returncode,0)
        self.assertFalse((self.root/'runs/bad').exists())


if __name__=='__main__':
    unittest.main(verbosity=2)

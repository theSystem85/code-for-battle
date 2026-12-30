"""Trusted Civic Harbor controller. Never evaluates generated code."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import math
import json
from pathlib import Path
import platform
import re
import sys
import subprocess
import time
import uuid

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0,str(ROOT))
from isolation import run_directory
from assets import batches, receipt, validate, MAX_MEDIA
from runtime import invoke


INPUTS = ('task.md','worker.md','assets.schema.json')
PROJECT_LIMIT = 2*1024*1024
ERRORS = (ValueError,TypeError,KeyError,AttributeError,RecursionError,OverflowError)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def frozen():
    sources = {}
    for name in INPUTS:
        path = HERE/'input'/name
        if path.resolve()!=path:
            raise ValueError('input path')
        sources[name] = path.read_bytes().decode()
    return sources,{k:sha(v.encode()) for k,v in sources.items()}


def text_files(patch, existing):
    if not isinstance(patch,dict):
        raise ValueError
    seen = set()
    merged = {**existing,**patch}
    if len(merged)>128:
        raise ValueError
    for name,data in merged.items():
        parts = name.split('/')
        if (len(name)>180 or not isinstance(data,str) or parts[0].lower()=='assets'
                or not re.search(r'\.(html|css|m?js|json|md|txt)\Z',name)
                or any(not re.fullmatch('[A-Za-z0-9][A-Za-z0-9_.-]*',p) for p in parts)
                or name.lower() in seen):
            raise ValueError
        seen.add(name.lower())
    if any('/'.join(n.split('/')[:i]) in seen for n in seen for i in range(1,len(n.split('/')))):
        raise ValueError
    if sum(len(s.encode()) for s in merged.values())>PROJECT_LIMIT:
        raise ValueError
    return merged


def turn(answer, existing, jobs, child):
    if not isinstance(answer,dict) or set(answer)-{'files','assets','feedback','delegates','final'}:
        raise ValueError
    patch = answer.get('files',{})
    delegates = answer.get('delegates',[])
    feedback = answer.get('feedback','')
    final = answer.get('final',False)
    if (type(final)!=bool or not isinstance(delegates,list) or not isinstance(feedback,str)
            or len(feedback)>2000 or (delegates and (child or final))
            or any(not isinstance(x,str) or not 1<=len(x)<=2000 for x in delegates)):
        raise ValueError
    validate(answer.get('assets',[]),jobs)
    return text_files(patch,existing),feedback,delegates,final


def timing(end, absolute_ms, now_mono, utc_ms, reserve_ms, role, track):
    remaining=max(0,math.floor((end-now_mono)*1000))
    finalizing=(track=='B' and remaining<=reserve_ms)
    limit=(remaining if track!='B' or (finalizing and role=='orchestrator')
           else max(0,remaining-reserve_ms))
    return {'current_utc_ms':utc_ms,'deadline_ms':absolute_ms,'remaining_ms':remaining,
            'finalization_reserve_ms':reserve_ms if track=='B' else 0,
            'phase':'finalize' if finalizing else 'work','work_limit_ms':limit}


class IdentityError(Exception):
    pass


class Trial:
    def __init__(self,a):
        self.a = a
        self.inputs,self.lock = frozen()
        if self.lock != json.loads((HERE/'inputs.json').read_bytes()):
            raise ValueError('input hash mismatch')
        self.out = run_directory(ROOT,a.out)
        self.files,self.media,self.jobs,self.calls = {},{},[],[]
        self.pending = []
        self.feedback = []
        self.start = time.monotonic()
        self.utc = time.time()
        self.end = self.start+a.seconds
        self.deadline = int(self.utc*1000)+a.seconds*1000
        self.run_nonce=uuid.uuid4().hex
        self.reserve_ms = (a.finalization_reserve_seconds*1000 if a.track=='B' else 0)

    def call(self,role,payload):
        start = time.monotonic()
        broker = role=='assets'
        a = self.a
        log = dict(role=role,start_ms=int((start-self.start)*1000),deadline_ms=self.deadline,
                   status='failed',usage={})
        if start>=self.end:
            return None,'timeout'
        fields=timing(self.end,self.deadline,start,int(time.time()*1000),self.reserve_ms,role,a.track)
        if fields['work_limit_ms']<=0:
            log['status']='reserve'
            return None,'reserve'
        self.calls.append(log)
        req = dict(protocol=3,role=role,track=a.track,run_nonce=self.run_nonce,**fields,**payload)
        log.update(phase=fields['phase'],remaining_ms=fields['remaining_ms'],work_limit_ms=fields['work_limit_ms'])
        if not broker:
            req.update(model=a.model,inputs=self.inputs,input_hashes=self.lock,project=self.files,
                       max_output_tokens=a.tokens,max_response_bytes=a.bytes,asset_receipts=[m for m,_ in self.media.values()])
            log['model']=a.model
        else:
            log.update(kind=payload['batch'][0]['kind'],count=len(payload['batch']))
        try:
            cap = (MAX_MEDIA*len(payload['batch'])*4//3+65536 if broker else a.bytes)
            reply = invoke(req,a.broker if broker else a.worker,a.fixture,self.end,cap,work_end=min(self.end,start+fields['work_limit_ms']/1000))
            if not broker:
                usage = reply.get('usage',{})
                if not isinstance(usage,dict):
                    raise ValueError
                for k in ('input','output','reasoning','cached_input','total'):
                    if k in usage:
                        if type(usage[k])!=int or usage[k]<0:
                            raise ValueError
                        log['usage'][k]=usage[k]
                if reply.get('model')!=a.model or type(reply.get('calls')) is not int or reply['calls']!=1:
                    log['status']='identity-error'
                    raise IdentityError
                if usage.get('output',0)>a.tokens:
                    raise OverflowError
                reply = reply['answer']
            log['status']='ok'
            return reply,'ok'
        except TimeoutError:
            log['status']='timeout'
            if fields['phase']=='work' and a.track=='B' and self.reserve_ms>0 and time.monotonic()<self.end:
                return None,'reserve'
        except OverflowError:
            log['status']='overflow'
        except ERRORS:
            log['status']='invalid'
        except (RuntimeError,OSError,subprocess.SubprocessError):
            log['status']='engine-error'
        finally:
            log['elapsed_ms']=int((time.monotonic()-start)*1000)
        return None,log['status']

    def accept(self,answer,child=False):
        files,note,tasks,final = turn(answer,self.files,self.jobs,child)
        requests = answer.get('assets',[])
        if time.monotonic()>=self.end:
            raise TimeoutError
        self.files = files
        self.pending.extend(requests)
        self.jobs.extend(requests)
        return note,tasks,final

    def in_reserve(self):
        return self.a.track=='B' and (self.end-time.monotonic())*1000<=self.reserve_ms

    def group(self,tasks):
        # Each wave sees one immutable snapshot. Merge in issue order.
        taken = set()
        with ThreadPoolExecutor(max_workers=self.a.parallel) as pool:
            for i in range(0,len(tasks),self.a.parallel):
                if time.monotonic()>=self.end:
                    raise TimeoutError
                wave = tasks[i:i+self.a.parallel]
                if self.in_reserve():
                    for task in tasks[i:]: self.feedback.append(dict(task=task,status='reserve',note='Final integration reserve: new delegation refused.'))
                    return
                replies = list(pool.map(lambda task:self.call('delegate',dict(task=task)),wave))
                for task,(answer,status) in zip(wave,replies):
                    note = ''
                    if status=='ok':
                        try:
                            names = set(answer.get('files',{}))
                            if names & taken:
                                status='conflict'
                            else:
                                note,_,_ = self.accept(answer,True)
                                taken.update(names)
                        except ERRORS:
                            status='invalid'
                    self.feedback.append(dict(task=task,status=status,note=note))
                    if status=='timeout':
                        raise TimeoutError

    def assets(self):
        groups=list(batches(self.pending,self.a.units))
        if not groups: return
        # All groups form one exact ordered plan; adapter knows the complete immutable handoff.
        plan_hash=sha(json.dumps(groups,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode())
        for index,batch in enumerate(groups):
            if self.in_reserve():
                for pending in groups[index:]: self.feedback.append(dict(asset_ids=[r['id'] for r in pending],status='reserve'))
                break
            response,status = self.call('assets',dict(batch=batch,units=self.a.units,asset_plan=groups,asset_plan_sha256=plan_hash,asset_batch_index=index,asset_batch_count=len(groups)))
            if status=='ok':
                try:
                    outputs = receipt(batch,response,bool(self.a.fixture))
                    if time.monotonic()>=self.end:
                        raise TimeoutError
                    for meta,data in outputs:
                        self.media[meta['file']] = (meta,data)
                except ERRORS:
                    status='invalid'
                    self.calls[-1]['status']=status
            if status=='timeout':
                raise TimeoutError
            self.feedback.append(dict(asset_ids=[r['id'] for r in batch],status=status))
        self.pending.clear()

    def run(self):
        finalization_rejections=0
        while time.monotonic()<self.end:
            answer,status = self.call('orchestrator',dict(feedback=self.feedback))
            if status=='reserve' and self.a.track=='B':
                self.feedback.append(dict(status='reserve',scope='orchestrator',note='Work cutoff reached; preserve last accepted project. Finalization only.'))
                continue
            if status!='ok':
                return status
            self.feedback = []
            # Finalization is an integration-only phase. Reject the entire answer
            # before any files, pending assets or delegation requests can mutate state.
            if self.in_reserve() and isinstance(answer,dict) and (answer.get('assets') or answer.get('delegates')):
                finalization_rejections+=1
                self.calls[-1]['status']='invalid'
                self.feedback.append(dict(status='finalization-rejected',note='Entire answer rejected: submit only final integration patches, no new media or delegates.'))
                if finalization_rejections>=2:
                    return 'invalid'
                continue
            try:
                if self.a.track=='A' and answer.get('delegates'):
                    return 'invalid'
                _,tasks,final = self.accept(answer)
            except ERRORS:
                return 'invalid'
            if tasks:
                self.group(tasks)
            self.assets()
            if self.a.track=='A' or final:
                return 'submitted'
        return 'timeout'

    def finish(self,stop):
        a = self.a
        elapsed = time.monotonic()-self.start
        project = self.out/'project'
        project.mkdir()
        hashes = {}
        for name in sorted(set(self.files)|set(self.media)):
            data = self.files[name].encode() if name in self.files else self.media[name][1]
            path = project/name
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_bytes(data)
            hashes[name]=sha(data)
        # Exact prompts belong only in this private, ignored artifact.
        jobs = json.dumps(self.jobs,ensure_ascii=False,indent=2).encode()
        (self.out/'requests.json').write_bytes(jobs)
        turns = [c for c in self.calls if c['role']!='assets']
        keys = ('input','output','reasoning','cached_input','total')
        config = vars(a).copy()
        del config['out']
        meta = dict(protocol=3,baseline=(ROOT/'baseline.txt').read_text().strip(),
                    inputs=self.lock,config=config,host=platform.platform(),utc_ms=int(self.utc*1000),
                    deadline_ms=self.deadline,elapsed_seconds=elapsed,stop=stop,
                    files=hashes,requests_sha256=sha(jobs),assets=[m for m,_ in self.media.values()],
                    controller={p.name:sha(p.read_bytes()) for p in
                                [HERE/'run.py',HERE/'runtime.py',HERE/'assets.py',ROOT/'isolation.py']},
                    calls=self.calls,model_calls=len(turns),broker_calls=len(self.calls)-len(turns),
                    totals={k:sum(c['usage'].get(k,0) for c in turns) for k in keys
                            if any(k in c['usage'] for c in turns)},
                    missing={k:sum(k not in c['usage'] for c in turns) for k in keys})
        (self.out/'manifest.json').write_text(json.dumps(meta,indent=2,sort_keys=True)+'\n')
        print(stop,len(turns),'model turns,',meta['broker_calls'],'broker batches')
        return 0 if stop in ('submitted','timeout') and 'index.html' in hashes else 1


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--track',choices=['A','B'],required=True)
    p.add_argument('--out',required=True)
    p.add_argument('--fixture',choices=['demo','slow','wrong','escape','conflict','badasset','delegateA','overspend','slowagent','slowbroker','reserve','reserve-reject'])
    for name in ('worker','broker','model','quant','hardware','engine'):
        p.add_argument('--'+name)
    for name,default in [('seconds',3600),('parallel',2),('units',4),('tokens',32768),('bytes',3145728)]:
        p.add_argument('--'+name,type=int,default=default)
    p.add_argument('--finalization-reserve-seconds',type=int)
    a = p.parse_args()
    if a.finalization_reserve_seconds is None: a.finalization_reserve_seconds=0 if a.fixture or a.track=='A' else 600
    if not 0<=a.finalization_reserve_seconds<a.seconds or (a.track=='A' and a.finalization_reserve_seconds!=0) or (not a.fixture and a.track=='B' and a.finalization_reserve_seconds!=600): p.error('invalid finalization reserve')
    if not (1<=a.seconds<=3600 and 1<=a.parallel<=16 and 4<=a.units<=16
            and 1<=a.tokens<=1000000 and 1<=a.bytes<=8*1024**2):
        p.error('invalid budget')
    if a.fixture:
        if any([a.worker,a.broker,a.model,a.quant,a.hardware,a.engine]):
            p.error('fixture identity fixed')
        a.model='synthetic'
    elif (a.seconds!=3600 or not all([a.model,a.quant,a.hardware,a.engine]) or
          not all(re.fullmatch('sha256:[a-f0-9]{64}',s or '') for s in (a.worker,a.broker))):
        p.error('real runs require 3600 seconds, pinned local images and complete metadata')
    trial = Trial(a)
    try:
        stop = trial.run()
    except IdentityError:
        stop = 'identity-error'
    except TimeoutError:
        stop = 'timeout'
    return trial.finish(stop)


if __name__=='__main__':
    sys.exit(main())

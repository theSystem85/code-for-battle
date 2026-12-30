"""One isolated Pi or broker invocation. Only JSON crosses the boundary."""
import json
import math
import os
from pathlib import Path
import selectors
import signal
import subprocess
import sys
import tempfile
import time
import uuid

DOCKER = ['docker','--host','unix:///var/run/docker.sock']
HERE = Path(__file__).resolve().parent


def container(image, name, seconds):
    return [*DOCKER, 'run', '--name', name, '--pull=never', '--rm', '-i',
            '--network=none', '--read-only', '--cap-drop=ALL',
            '--security-opt=no-new-privileges', '--pids-limit=128',
            '--user=65534:65534', '--tmpfs=/work:rw,nosuid,nodev,size=128m,mode=1777',
            '--workdir=/work', '--env=HOME=/work', '--env=TMPDIR=/work',
            '--entrypoint=/usr/bin/timeout', image, '-k','1s',f'{seconds:.3f}s',
            '/opt/lab/turn']


def invoke(request, image, fixture, end, cap, work_end=None):
    work_end=end if work_end is None else min(end,work_end)
    name = 'civic-' + uuid.uuid4().hex
    with tempfile.TemporaryDirectory() as work, tempfile.TemporaryFile() as src:
        env = dict(PATH='/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin',
                   HOME=work, DOCKER_CONFIG=work, TMPDIR=work)
        request['remaining_ms'] = math.floor((end-time.monotonic())*1000)
        request['current_utc_ms']=int(time.time()*1000)
        request['work_limit_ms']=max(0,math.floor((work_end-time.monotonic())*1000))
        if request['remaining_ms'] <= 0 or request['work_limit_ms']<=0:
            raise TimeoutError
        src.write(json.dumps(request,separators=(',',':')).encode())
        src.seek(0)
        remaining = work_end-time.monotonic()
        if remaining < .001:
            raise TimeoutError
        argv = ([sys.executable,'-I',str(HERE/'fixtures/worker.py'),fixture] if fixture
                else container(image,name,remaining))
        data = bytearray()
        with subprocess.Popen(argv,stdin=src,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                              cwd=work,env=env,start_new_session=True) as proc:
            try:
                with selectors.DefaultSelector() as sel:
                    sel.register(proc.stdout,selectors.EVENT_READ)
                    while True:
                        if time.monotonic() >= work_end or not sel.select(max(0,work_end-time.monotonic())):
                            raise TimeoutError
                        block = os.read(proc.stdout.fileno(),65536)
                        if not block:
                            break
                        data.extend(block)
                        if len(data)>cap:
                            raise OverflowError
                if proc.wait(timeout=max(0,work_end-time.monotonic())):
                    raise RuntimeError
            except subprocess.TimeoutExpired:
                raise TimeoutError from None
            finally:
                if proc.poll() is None:
                    try:
                        os.killpg(proc.pid,signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    if not fixture:
                        # Killing the client alone need not stop the daemon's job.
                        subprocess.run([*DOCKER,'rm','-f',name],env=env,cwd=work,timeout=5,
                                       stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        result = json.loads(data)
        if time.monotonic() >= work_end:
            raise TimeoutError
        if not isinstance(result,dict):
            raise ValueError
        return result

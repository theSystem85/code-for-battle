"""Reproducible, disjoint bundles. Run from benchmark/v3 in the checkout."""
from io import BytesIO
from pathlib import Path
import json
import sys
import tarfile
from run import ROOT, HERE, INPUTS, frozen, sha

FILES = {
    'controller': ['.gitignore','baseline.txt','isolation.py','v3/runtime.py','v3/run.py',
                   'v3/assets.py','v3/inputs.json',*['v3/input/'+n for n in INPUTS]],
    'judge': ['v3/judge/browser.cjs','v3/inputs.json']
}


def build(dest):
    if frozen()[1]!=json.loads((HERE/'inputs.json').read_bytes()):
        raise ValueError('input lock mismatch')
    dest.mkdir(parents=True,exist_ok=True)
    for name,members in FILES.items():
        path = dest/(name+'-v3.tar')
        with tarfile.open(path,'x',format=tarfile.USTAR_FORMAT) as tar:
            for member in sorted(members):
                src = ROOT/member
                if src.resolve()!=src or not src.is_file():
                    raise ValueError('unsafe package member')
                data = src.read_bytes()
                info = tarfile.TarInfo(member)
                info.size = len(data)
                tar.addfile(info,BytesIO(data))
        print(sha(path.read_bytes()),path.name,sep='  ')


if __name__=='__main__':
    build(Path(sys.argv[1]))

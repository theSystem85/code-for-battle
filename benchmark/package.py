"""Build two deterministic POSIX tar files from explicit regular files only."""
from io import BytesIO
from pathlib import Path
import sys
import tarfile

from bench import ROOT, INPUT, inputs, file_hash

RUNNER = (*INPUT, 'inputs.json', 'baseline.txt', 'bench.py', 'isolation.py', '.gitignore')
PRIVATE = ('inputs.json', 'judge/cases.py', 'judge/score.py')


def build(directory):
    inputs()
    directory.mkdir(exist_ok=True, parents=True)
    for name, members in [('runner', RUNNER), ('private', PRIVATE)]:
        path = directory / (name + '-v2.tar')
        with tarfile.open(path, 'x', format=tarfile.USTAR_FORMAT) as tar:
            for member in sorted(members):
                src = ROOT/member
                if not src.is_file() or src.resolve() != src:
                    raise ValueError(member)
                data = src.read_bytes()
                info = tarfile.TarInfo(member)
                info.size = len(data)
                tar.addfile(info, BytesIO(data))
        print(file_hash(path), path.name, sep='  ')


if __name__ == '__main__':
    build(Path(sys.argv[1]))

"""Restrict a local completion binary to the prompt, weights and OS runtime."""
from pathlib import Path
import re
import sys

MAC = '''(version 1)
(deny default)
(allow sysctl-read)
(allow file-map-executable (literal (param "ENGINE")) (subpath "/usr/lib") (subpath "/System/Library"))
(allow process-exec (literal (param "ENGINE")))
(allow file-read* (literal (param "ENGINE")) (literal (param "WEIGHTS"))
  (literal (param "PROMPT")) (literal "/") (literal "/dev/null") (literal "/dev/urandom")
  (subpath "/usr/lib") (subpath "/System/Library"))
'''


def isolate(engine, weights, prompt, args):
    # No shell, inherited project directory, network, writable host mounts or
    # fallback to unrestricted execution. Output is a pair of inherited pipes.
    if sys.platform == 'darwin':
        return ['/usr/bin/sandbox-exec', '-D', 'ENGINE='+str(engine),
                '-D', 'WEIGHTS='+str(weights), '-D', 'PROMPT='+str(prompt),
                '-p', MAC, str(engine), '-m', str(weights), '-f', str(prompt), *args]
    if sys.platform == 'linux':
        cmd = ['/usr/bin/bwrap', '--unshare-all', '--die-with-parent',
               '--cap-drop', 'ALL', '--clearenv', '--dev', '/dev']
        for name in ('/lib','/lib64','/usr/lib','/usr/lib64'):
            if Path(name).is_dir():
                cmd += ['--ro-bind',name,name]
        return [*cmd, '--ro-bind',str(engine),'/engine', '--ro-bind',str(weights),'/weights',
                '--ro-bind',str(prompt),'/task.txt', '--remount-ro','/', '--',
                '/engine','-m','/weights','-f','/task.txt',*args]
    raise ValueError('no supported process sandbox')


def run_directory(root, label):
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,80}',label):
        raise ValueError('use a fresh run name, not a path')
    runs = root/'runs'
    runs.mkdir(mode=0o700,exist_ok=True)
    if runs.is_symlink() or runs.resolve() != runs:
        raise ValueError('unsafe runs directory')
    out = runs/label
    out.mkdir(mode=0o700)
    return out

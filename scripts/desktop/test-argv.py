#!/usr/bin/env python3
"""Confere argv Windows -> Bash em container sem rede/socket/dados locais."""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image', help='Runtime da CLI já construído')
    image = parser.parse_args().image
    with tempfile.TemporaryDirectory(prefix='jubart-desktop-argv-') as directory:
        probe = Path(directory) / 'probe.py'
        probe.write_text('#!/usr/bin/python3\nimport json, os, sys\nprint(json.dumps({"argv":sys.argv[1:],"docker":os.environ["DOCKER_HOST"],"context":os.environ["DOCKER_CONTEXT"]}))\n')
        probe.chmod(0o755)
        command = ['docker', 'run', '--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL',
                   '--security-opt', 'no-new-privileges:true', '--pids-limit', '64', '--memory', '128m',
                   '--user', f'{os.getuid()}:{os.getgid()}',
                   '--mount', f'type=bind,src={probe},dst=/usr/local/bin/jubart,readonly',
                   '--mount', f'type=bind,src={ROOT / "scripts/desktop/launch-linux.sh"},dst=/launch.sh,readonly',
                   '-e', 'DOCKER_HOST=tcp://unwanted.invalid:2375', '-e', 'DOCKER_CONTEXT=unwanted',
                   '--entrypoint', '/bin/bash', image, '/launch.sh']
        arguments = ['app', 'update', 'main', '--name', 'Nome com espaços', 'aspas "duplas" e \'simples\'',
                     '', 'linha\ncom final\n\n', '$(touch /tmp/never-run); $HOME & | `id`', 'ação/应用', '\\pasta\\arquivo']
        encoded = ['a' + base64.b64encode(arg.encode()).decode() for arg in arguments]
        result = subprocess.run([*command, *encoded], capture_output=True, text=True, timeout=30)
        assert result.returncode == 0, result.stderr
        observed = json.loads(result.stdout)
        assert observed == {'argv': arguments, 'docker': 'unix:///var/run/docker.sock', 'context': 'default'}, observed
        for invalid in ['a@@', 'a' + base64.b64encode(b'bad\0argument').decode()]:
            rejected = subprocess.run([*command, invalid], capture_output=True, text=True, timeout=30)
            assert rejected.returncode == 64, 'Argumento inválido chegou ao comando.'
    print('Transporte argv validado: aspas, Unicode, vazio, quebras de linha, metacaracteres, NUL e Docker local.')


if __name__ == '__main__':
    main()

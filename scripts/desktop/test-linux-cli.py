#!/usr/bin/env python3
"""Reproduz a sessão root desktop em container descartável, sem Docker/VMs reais."""
import argparse
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]

# Runs only in the test container. The runtime stub exercises the real global
# launcher and Python entry point without exposing the host Docker socket.
PROBE = r"""
import json, os, pathlib, shutil, subprocess
from pathlib import Path
subprocess.run(['useradd','--uid','20001','--create-home','--shell','/bin/bash','jubart'],check=True)
workspace=Path('/home/jubart/jubart')
(workspace/'scripts').mkdir(parents=True)
(workspace/'docker/panel').mkdir(parents=True)
(workspace/'docker/panel/package.json').write_text('{"version":"1.7.0"}')
(workspace/'.env').write_text('PANEL_PASSWORD=fixture-private-value\n')
shutil.copy('/fixture/jubart',workspace/'jubart')
(workspace/'jubart').chmod(0o755)
(workspace/'scripts/cli-runtime.sh').write_text('''
jubart_runtime() {
  export JUBART_ROOT
  printf 'runtime-user=%s\n' "$(id -un)"
  printf 'runtime-docker=%s\n' "${DOCKER_HOST:-}"
  if [ "$(id -u)" = 0 ]; then
    exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all "$@"
  fi
  exec "$@"
}
''')
for item in [workspace,*workspace.rglob('*')]:
    os.chown(item,20001,20001)
workspace.chmod(0o700)
(workspace/'.env').chmod(0o600)
Path('/usr/local/bin/jubart').symlink_to(workspace/'jubart')
project=Path('/tmp/project-on-shared-drive');project.mkdir(mode=0o755)
(project/'.env').write_text('THIS_IS_THE_APPLICATION_NOT_THE_INSTALLATION=true\n')
env={**os.environ,'DOCKER_HOST':'tcp://unwanted.invalid:2375','DOCKER_CONTEXT':'unwanted'}
before=(workspace/'.env').read_bytes(),(workspace/'.env').stat().st_mode,(workspace/'.env').stat().st_uid
def call(argv):
    return subprocess.run(argv,cwd=project,env=env,capture_output=True,text=True,timeout=10)
marker=Path('/etc/jubart-desktop')
for provider in ['wsl','orbstack']:
    marker.write_text('jubart-desktop-v1:'+provider+'\n')
    for args in [['version'],['--root',str(workspace),'version'],['--root='+str(workspace),'version']]:
        result=call(['/usr/local/bin/jubart',*args])
        assert result.returncode==0,result.stderr
        assert 'runtime-user=jubart' in result.stdout,result.stdout
        assert 'runtime-docker=unix:///var/run/docker.sock' in result.stdout,result.stdout
        assert 'Jubart 1.7.0' in result.stdout,result.stdout
        assert 'fixture-private-value' not in result.stdout+result.stderr
    result=call(['runuser','-u','jubart','--','/usr/local/bin/jubart','version'])
    assert result.returncode==0,result.stderr
    assert 'runtime-user=jubart' in result.stdout
# A root-owned, explicitly selected other installation must keep its own user.
other=Path('/tmp/other-linux-installation');(other/'docker/panel').mkdir(parents=True)
(other/'docker/panel/package.json').write_text('{"version":"2.0.0"}')
result=call(['/usr/local/bin/jubart','--root',str(other),'version'])
assert result.returncode==0,result.stderr
assert 'runtime-user=root' in result.stdout and 'Jubart 2.0.0' in result.stdout
# An unmarked/unrelated Linux machine is never treated as desktop.
for marker_value in [None,'unrelated-installation\n']:
    if marker_value is None:marker.unlink()
    else:marker.write_text(marker_value)
    result=call(['/usr/local/bin/jubart','version'])
    assert result.returncode==1,result.stdout
    assert 'runtime-user=root' in result.stdout
    assert 'usuário proprietário' in result.stderr
    assert 'wsl -d JubartDev -u jubart' in result.stderr
    assert 'orb -m jubart-dev -u jubart' in result.stderr
    assert '\n    runuser -u jubart -- /usr/local/bin/jubart\n' in result.stderr
    assert '\n    whoami\n    jubart version\n    jubart\n' in result.stderr
    assert 'fixture-private-value' not in result.stdout+result.stderr
assert ((workspace/'.env').read_bytes(),(workspace/'.env').stat().st_mode,(workspace/'.env').stat().st_uid)==before
assert (project/'.env').read_text()=='THIS_IS_THE_APPLICATION_NOT_THE_INSTALLATION=true\n'
print('Desktop CLI: root e usuário proprietário, WSL/OrbStack, atalho global, diretório externo, --root e preservação de permissões validados.')
"""

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image',help='Imagem de runtime CLI já construída')
    args=parser.parse_args()
    command=['docker','run','--rm','--network','none','--pids-limit','64','--memory','256m',
             '--security-opt','no-new-privileges:true',
             '--mount',f'type=bind,src={ROOT / "jubart"},dst=/fixture/jubart,readonly',
             '--mount',f'type=bind,src={ROOT / "scripts"},dst=/usr/local/lib/jubart/scripts,readonly',
             '--interactive','--entrypoint','python3',args.image,'-']
    result=subprocess.run(command,input=PROBE,capture_output=True,text=True,timeout=90)
    if result.returncode:
        raise RuntimeError(result.stderr[-3000:] or result.stdout[-3000:])
    print(result.stdout.strip())

if __name__=='__main__':
    main()

"""Contratos dos instaladores desktop, sem tocar no Docker ou nas máquinas do usuário."""
import base64
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class DesktopTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='jubart-desktop-test-')
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.bin = self.base / 'bin'
        self.bin.mkdir()
        self.log = self.base / 'orb.jsonl'
        # Executável de teste: preserva argv, não executa shell nem cria VMs.
        mock = self.bin / 'orb'
        mock.write_text('''#!/usr/bin/env python3
import json, os, sys
with open(os.environ['DESKTOP_LOG'], 'a') as f: f.write(json.dumps(sys.argv[1:])+'\\n')
args=sys.argv[1:]
if args[:1]==['info']: sys.exit(0 if os.environ.get('DESKTOP_EXISTS') else 1)
if 'cat' in args:
    print(os.environ.get('DESKTOP_OWNER', 'jubart-desktop-v1:orbstack'))
''')
        mock.chmod(0o755)
        uname = self.bin / 'uname'
        uname.write_text('#!/bin/sh\necho Darwin\n')
        uname.chmod(0o755)
        self.env = {**os.environ, 'PATH': str(self.bin) + os.pathsep + os.environ['PATH'],
                    'DESKTOP_LOG': str(self.log), 'HOME': str(self.base / 'home')}
        self.env.pop('ZDOTDIR', None)
        self.target = self.base / 'commands'

    def run_mac(self, *args):
        return subprocess.run(['bash', str(ROOT / 'distribution/desktop/install-macos.sh'),
                               '--bin-dir', str(self.target), *args], env=self.env,
                              capture_output=True, text=True, timeout=15, cwd=self.base)

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def test_preflight_does_not_create_install_or_write(self):
        result = self.run_mac('--check')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls(), [['info', 'jubart-dev']])
        self.assertFalse(self.target.exists())
        self.assertFalse(Path(self.env['HOME']).exists())

    def test_macos_path_is_persistent_and_reinstall_does_not_duplicate_loaders(self):
        result = self.run_mac()
        self.assertEqual(result.returncode, 0, result.stderr)
        user_home = Path(self.env['HOME'])
        profiles = [user_home / name for name in ['.zprofile', '.zshrc', '.bash_profile', '.bashrc']]
        before = [file.read_bytes() for file in profiles]
        result = self.run_mac()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([file.read_bytes() for file in profiles], before)
        probe = subprocess.run(['bash', '--noprofile', '--norc', '-c',
                                '. "$HOME/.bash_profile"; . "$HOME/.bashrc"; printf "%s\\n" "$PATH"; command -v jubart'],
                               env=self.env, capture_output=True, text=True, cwd=self.base)
        self.assertEqual(probe.returncode, 0, probe.stderr)
        lines = probe.stdout.splitlines()
        self.assertEqual(lines[0].split(os.pathsep).count(str(self.target)), 1)
        self.assertEqual(lines[1], str(self.target / 'jubart'))

    def test_existing_bash_login_profile_is_preserved_and_never_executed(self):
        user_home = Path(self.env['HOME']); user_home.mkdir()
        original = 'export EXISTING_SETTING=keep\ntouch "$HOME/profile-was-executed"\n'
        (user_home / '.profile').write_text(original)
        result = self.run_mac()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((user_home / '.profile').read_text().startswith(original))
        self.assertFalse((user_home / '.bash_profile').exists())
        self.assertFalse((user_home / 'profile-was-executed').exists())

    def test_macos_path_quotes_custom_directory_and_honors_zdotdir(self):
        self.target = self.base / "commands ' $HOME $(touch should-not-run) `touch other-marker`"
        self.env['ZDOTDIR'] = str(self.base / "zsh's configuration")
        result = self.run_mac()
        self.assertEqual(result.returncode, 0, result.stderr)
        probe = subprocess.run(['bash', '--noprofile', '--norc', '-c',
                                '. "$ZDOTDIR/.zshrc"; command -v jubart'],
                               env=self.env, capture_output=True, text=True, cwd=self.base)
        self.assertEqual(probe.returncode, 0, probe.stderr)
        self.assertEqual(probe.stdout.strip(), str(self.target / 'jubart'))
        self.assertFalse((self.base / 'should-not-run').exists())
        self.assertFalse((self.base / 'other-marker').exists())
        self.assertFalse((Path(self.env['HOME']) / '.zshrc').exists())

    def test_macos_manual_path_option_and_unrelated_fragment_are_preserved(self):
        result = self.run_mac('--no-path')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(Path(self.env['HOME']).exists())
        self.assertIn('export PATH=', result.stdout)
        user_home = Path(self.env['HOME']); fragment = user_home / '.config/jubart/path.sh'
        fragment.parent.mkdir(parents=True)
        fragment.write_text('# unrelated configuration\n')
        result = self.run_mac()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(fragment.read_text(), '# unrelated configuration\n')
        self.assertFalse((user_home / '.zshrc').exists())
        self.assertIn('Configure o PATH manualmente', result.stdout)

    def test_macos_rejects_unusable_path_entries_before_accessing_provider(self):
        for invalid in ['commands:other', 'commands\nother', 'commands\rother']:
            self.target = self.base / invalid
            result = self.run_mac()
            self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.calls(), [])

    def test_git_bash_launcher_preserves_argv_and_disables_path_conversion(self):
        mock = self.bin / 'wsl.exe'
        mock.write_text('''#!/usr/bin/env python3
import json, os, sys
with open(os.environ['DESKTOP_LOG'], 'a') as f:
    f.write(json.dumps({'argv':sys.argv[1:], 'conversion':os.environ.get('MSYS2_ARG_CONV_EXCL')})+'\\n')
''')
        mock.chmod(0o755)
        arguments = ['app', 'update', 'main', '--name', "Nome 'com espaços'", '--directory',
                     '/mnt/c/Users/Paulo/My project', '', 'linha\nfinal\n',
                     '$(touch should-not-run); `id`', 'ação/应用', 'C:\\Users\\Paulo\\app']
        result = subprocess.run(['sh', str(ROOT / 'distribution/desktop/jubart-git-bash.sh'), *arguments],
                                env=self.env, capture_output=True, text=True, cwd=self.base)
        self.assertEqual(result.returncode, 0, result.stderr)
        call = json.loads(self.log.read_text())
        prefix = ['--distribution','JubartDev','--user','jubart','--cd','/home/jubart/jubart',
                  '--exec','/bin/bash','/usr/local/lib/jubart-desktop/launch.sh']
        self.assertEqual(call['argv'][:len(prefix)], prefix)
        self.assertEqual([base64.b64decode(value[1:], validate=True).decode() for value in call['argv'][len(prefix):]], arguments)
        self.assertEqual(call['conversion'], '*')
        self.assertFalse((self.base / 'should-not-run').exists())
        self.log.unlink()
        result = subprocess.run(['sh', str(ROOT / 'distribution/desktop/jubart-git-bash.sh'), 'desktop', 'stop'],
                                env=self.env, capture_output=True, text=True, cwd=self.base)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(self.log.read_text())['argv'], ['--terminate','JubartDev'])

    def test_unowned_machine_and_command_are_preserved(self):
        self.env.update(DESKTOP_EXISTS='1', DESKTOP_OWNER='another-machine')
        result = self.run_mac()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any('prepare' in call or 'create' in call for call in self.calls()))
        self.target.mkdir()
        (self.target / 'jubart').write_text('existing command')
        result = self.run_mac()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.target / 'jubart').read_text(), 'existing command')

    def test_new_machine_uses_ubuntu_and_installs_only_there(self):
        result = self.run_mac('--ref', 'v1.4.0')
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = self.calls()
        self.assertIn(['create', 'ubuntu:noble', 'jubart-dev'], calls)
        self.assertIn(['-m', 'jubart-dev', '-u', 'root', 'bash', '/tmp/jubart-desktop-bootstrap.sh', 'install', 'orbstack', 'v1.4.0'], calls)
        self.assertEqual((self.target / 'jubart').read_bytes(), (ROOT / 'distribution/desktop/jubart-macos.sh').read_bytes())
        self.assertFalse(any('delete' in call or 'default' in call for call in calls))

    def test_reinstall_reuses_owned_machine_without_recreating_it(self):
        self.env['DESKTOP_EXISTS'] = '1'
        result = self.run_mac()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(any('create' in call or 'stop' in call for call in self.calls()))

    def test_launcher_preserves_arguments_and_never_uses_mac_shell(self):
        arguments = ['app', 'update', 'main', '--name', "Nome 'com espaços'; $(touch /tmp/never-run)"]
        result = subprocess.run(['sh', str(ROOT / 'distribution/desktop/jubart-macos.sh'), *arguments],
                                env=self.env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls(), [['-m', 'jubart-dev', '-u', 'jubart', 'env',
                         'DOCKER_HOST=unix:///var/run/docker.sock', 'DOCKER_CONTEXT=default',
                         '/usr/local/bin/jubart', *arguments]])

    def test_vm_lifecycle_does_not_delete_data(self):
        for verb, expected in [('status', ['info', 'jubart-dev']), ('start', ['start', 'jubart-dev']),
                               ('stop', ['stop', 'jubart-dev']), ('shell', ['-m', 'jubart-dev', '-u', 'jubart'])]:
            self.log.unlink(missing_ok=True)
            result = subprocess.run(['sh', str(ROOT / 'distribution/desktop/jubart-macos.sh'), 'desktop', verb], env=self.env)
            # A máquina simulada não existe: info pode retornar 1, mas o argv deve ser exato.
            self.assertEqual(self.calls(), [expected])

    def test_rejects_unsafe_ref_before_contacting_provider(self):
        for ref in ['--upload-pack=bad', '../other', 'main;echo bad', 'main\nother']:
            result = self.run_mac('--ref', ref)
            self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.calls(), [])

    def test_linux_installer_refuses_darwin_before_docker_access(self):
        result = subprocess.run(['sh', str(ROOT / 'install.sh')], env=self.env, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('install-macos.sh', result.stderr)
        self.assertFalse(self.log.exists())

    def test_shell_syntax_and_lf(self):
        files = list((ROOT / 'distribution/desktop').glob('*.sh')) + list((ROOT / 'scripts/desktop').glob('*.sh'))
        for file in files:
            self.assertNotIn(b'\r', file.read_bytes(), str(file))
            subprocess.run(['bash', '-n', str(file)], check=True)


if __name__ == '__main__':
    unittest.main()

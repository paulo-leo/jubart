import contextlib
import http.server
import io
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from types import SimpleNamespace

import jubart
import jubart_management as management


class ManagementTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='jubart-management-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.calls = []

    def args(self, *values):
        return jubart.parser().parse_args(list(values))

    def test_catalog_covers_management_and_rejects_unknown_or_injected_routes(self):
        for name in ['config.save', 'proxy.save', 'user.save', 'backup.settings', 'automation.register', 'mcp.permissions', 'updates.apply']:
            self.assertIn(name, management.WRITES)
        self.assertEqual(management.route('/databases/{target}/backup-run', 'postgres'), '/databases/postgres/backup-run')
        for target in ['../other', 'postgres?secret=x', 'http://other', '//other', 'x%2fy']:
            with self.assertRaises(ValueError):
                management.route('/databases/{target}', target)
        with self.assertRaises(ValueError):
            management.route('/config', 'unwanted')
        def forbidden(_):
            raise AssertionError('Não deve autenticar')
        with self.assertRaises(ValueError):
            management.run(self.root, {}, self.args('manage', 'run', 'unknown'), lambda _: None, forbidden)

    def test_application_cli_uses_packaged_panel_backend_for_private_root_state(self):
        (self.root/'.panel-state').mkdir()
        identity = 'a'*64
        calls = []
        def execute(command, **options):
            calls.append((command, options))
            return SimpleNamespace(returncode=0, stdout=identity+'\n' if command[1]=='ps' else '{"id":"main","revision":"test"}')
        with patch.object(jubart.shutil, 'which', return_value='/usr/bin/node'), patch.object(jubart.os, 'access', return_value=False), patch.object(jubart.subprocess, 'run', side_effect=execute):
            result = jubart.app_request(self.root, {'PANEL_WORKSPACE_DIRECTORY': '/workspace'}, {'action': 'update', 'id': 'main', 'changes': {'name': 'New name'}}, mode='apply', revision='expected')
        self.assertEqual(result['id'], 'main')
        self.assertEqual(len(calls), 2)
        self.assertIn('label=com.docker.compose.project.working_dir='+str(self.root), calls[0][0])
        self.assertEqual(calls[1][0], ['docker', 'exec', '-i', identity, 'node', '/opt/panel/apps-cli.mjs'])
        self.assertEqual(json.loads(calls[1][1]['input'])['root'], '/workspace')
        self.assertEqual(json.loads(calls[1][1]['input'])['mode'], 'apply')

    def fake_client(self, env):
        calls = self.calls
        class Client:
            def request(self, method, endpoint, payload=None):
                calls.append((method, endpoint, payload))
                if endpoint == '/operation-preview':
                    return {'title': 'Prévia', 'impact': 'Pode reiniciar', 'data': payload, 'execution': 'Executar a operação.'}
                return {'ok': True, 'password': 'should-not-print'}
            def close(self):
                calls.append(('close',))
        return Client()

    def test_preview_never_sends_mutation_and_execution_requires_confirmation(self):
        data = self.root/'input.json'
        data.write_text(json.dumps({'revision': 'current', 'user': {'username': 'alice', 'password': 'should-not-print'}}))
        def denied(_):
            raise ValueError('Cancelado')
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            management.run(self.root, {}, self.args('manage', 'run', 'user.save', '--file', str(data), '--dry-run'), denied, self.fake_client)
        self.assertEqual([call[:2] for call in self.calls], [('POST', '/operation-preview'), ('close',)])
        self.assertNotIn('should-not-print', out.getvalue())
        self.calls.clear()
        with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(ValueError):
            management.run(self.root, {}, self.args('manage', 'run', 'user.save', '--file', str(data)), denied, self.fake_client)
        self.assertFalse(any(call[:2] == ('POST', '/panel-users/save') for call in self.calls))
        self.calls.clear()
        with contextlib.redirect_stdout(out):
            management.run(self.root, {}, self.args('manage', 'run', 'user.save', '--file', str(data)), lambda _: None, self.fake_client)
        self.assertEqual(self.calls[1], ('POST', '/panel-users/save', json.loads(data.read_text())))
        self.assertNotIn('should-not-print', out.getvalue())

    def test_skill_exports_without_overwriting_and_payload_errors_never_echo_content(self):
        source = self.root/management.SKILLS['cli'];source.parent.mkdir(parents=True);source.write_text('# CLI\n')
        target = self.root/'exported.md'
        args = self.args('skill', 'export', 'cli', '--output', str(target))
        with contextlib.redirect_stdout(io.StringIO()):
            management.run(self.root, {}, args, lambda _: None)
        self.assertEqual(target.read_text(), '# CLI\n')
        self.assertEqual(target.stat().st_mode & 0o777, 0o600)
        with self.assertRaises(FileExistsError):
            management.run(self.root, {}, args, lambda _: None)
        bad = self.root/'bad.json';bad.write_text('{"password":"private-value" invalid}')
        with self.assertRaises(ValueError) as caught:
            management.protected_payload(bad)
        self.assertNotIn('private-value', str(caught.exception))

    def test_http_uses_local_session_csrf_no_redirects_and_no_retry(self):
        calls = self.calls
        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
                calls.append((self.path, self.headers.get('Cookie'), self.headers.get('X-CSRF-Token'), body))
                if self.path == '/api/login':
                    self.send_response(200);self.send_header('Set-Cookie', 'infra_session=test; HttpOnly');self.end_headers();self.wfile.write(b'{"csrf":"test-csrf"}')
                elif self.path == '/api/redirect':
                    self.send_response(302);self.send_header('Location', 'https://must-never-contact.example');self.end_headers()
                elif self.path == '/api/fail':
                    self.send_response(409);self.end_headers();self.wfile.write(b'{"error":"private-password"}')
                else:
                    self.send_response(200);self.end_headers();self.wfile.write(b'{"ok":true}')
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True);thread.start()
        self.addCleanup(server.server_close);self.addCleanup(server.shutdown)
        client = management.PanelClient({'PANEL_PORT': str(server.server_port), 'PANEL_USERNAME': 'admin', 'PANEL_PASSWORD': 'private-password'})
        client.request('POST', '/operation-preview', {'route': '/config'})
        self.assertEqual(calls[1][1:3], ('infra_session=test', 'test-csrf'))
        for route in ['/redirect', '/fail']:
            with self.assertRaises(ValueError) as caught:
                client.request('POST', route, {})
            self.assertNotIn('private-password', str(caught.exception))
            self.assertEqual(sum(call[0] == '/api'+route for call in calls), 1)
        client.close();self.assertEqual(calls[-1][0], '/api/logout')

    def test_loopback_response_alone_cannot_prove_locality_for_tunnel_or_cloned_metadata(self):
        state = self.root/'.panel-state';state.mkdir()
        identity = 'a'*32
        (state/'installation.json').write_text(json.dumps({'version': 1, 'id': identity}))
        remote = {'installationId': identity, 'serverInstanceId': 'b'*16, 'hostBootIdFingerprint': 'f'*64}
        context_file = self.root/'remote.json';context_file.write_text(json.dumps(remote))
        class TunnelClient:
            def request(self, method, endpoint):
                return remote  # Resposta HTTP idêntica, mas não é o boot Linux local.
            def close(self):
                pass
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            management.run(self.root, {}, self.args('context', '--verify-file', str(context_file), '--json'), lambda _: None, lambda _: TunnelClient())
        self.assertFalse(json.loads(output.getvalue())['localMatch'])


if __name__ == '__main__':
    unittest.main()

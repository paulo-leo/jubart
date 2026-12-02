"""Administração local pela mesma API do painel; stdlib, sem shell ou segredos em argv."""
import argparse
import http.client
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

READS = {name: route for name, route in [
    ('environment', '/assistant-context'), ('config', '/config'), ('status', '/status'),
    ('operation', '/operation'), ('host', '/host'), ('metrics', '/metrics'), ('storage', '/storage'),
    ('topology', '/topology'), ('proxy', '/proxy-hosts'), ('proxy-network', '/proxy-network'),
    ('users', '/panel-users'), ('security', '/security'), ('login-protection', '/security/login'),
    ('php', '/php'), ('versions', '/runtime-versions'), ('resources', '/resources'),
    ('server', '/server-settings'), ('access', '/service-access'), ('websockets', '/websockets'),
    ('mercure', '/mercure'), ('connections', '/database-connections'), ('monitor', '/monitor'),
    ('webhooks', '/monitor/webhooks'), ('updates', '/panel-updates'), ('maintenance', '/panel-maintenance'),
    ('mcp-keys', '/mcp/keys'), ('mcp-audit', '/mcp/audit'), ('certificates', '/certificates'),
    ('configuration-transfer', '/configuration-transfer'), ('plugins', '/plugins'),
    ('databases', '/databases/{target}'), ('automations', '/automation')
]}
WRITES = {name: {'method': method, 'route': route, 'description': description} for name, method, route, description in [
    ('config.save', 'PUT', '/config', 'Salvar cadastro de aplicações e proxy; exige config e revision.'),
    ('config.apply', 'POST', '/apply', 'Aplicar configuração salva; pode recriar serviços.'),
    ('config.import-env', 'POST', '/config/import', 'Importar apontamentos do .env para o cadastro.'),
    ('proxy.save', 'POST', '/proxy-hosts/save', 'Cadastrar/editar host de proxy e seus apontamentos.'),
    ('proxy.toggle', 'POST', '/proxy-hosts/toggle', 'Habilitar/desabilitar host de proxy.'),
    ('proxy.remove', 'POST', '/proxy-hosts/remove', 'Remover host de proxy.'),
    ('proxy.apply', 'POST', '/proxy-hosts/apply', 'Aplicar hosts do proxy.'),
    ('user.save', 'POST', '/panel-users/save', 'Cadastrar/editar conta, perfil e acessos do painel.'),
    ('security.save', 'POST', '/security/save', 'Salvar e aplicar políticas de segurança.'),
    ('security.quotas', 'POST', '/security/quotas', 'Alterar limites de recursos de uma aplicação.'),
    ('security.login', 'POST', '/security/login', 'Configurar proteção de login.'),
    ('server.save', 'POST', '/server-settings', 'Salvar e aplicar fuso e região.'),
    ('php.save', 'POST', '/php/save', 'Salvar configurações PHP.'),
    ('php.apply', 'POST', '/php/apply', 'Aplicar PHP nos runtimes configurados.'),
    ('version.save', 'POST', '/runtime-versions/{target}/save', 'Selecionar versão PHP ou Node.'),
    ('version.apply', 'POST', '/runtime-versions/{target}/apply', 'Aplicar versão PHP ou Node.'),
    ('access.save', 'POST', '/service-access/{target}', 'Configurar publicação do banco/phpMyAdmin.'),
    ('connection.save', 'POST', '/database-connections/save', 'Salvar conexão de banco.'),
    ('connection.test', 'POST', '/database-connections/test', 'Testar conexão de banco.'),
    ('connection.remove', 'POST', '/database-connections/remove', 'Remover cadastro de conexão.'),
    ('backup.settings', 'POST', '/databases/{target}/backup-settings', 'Configurar agenda, destino e retenção de backups.'),
    ('backup.run', 'POST', '/databases/{target}/backup-run', 'Executar cópia de segurança agora.'),
    ('database.create', 'POST', '/databases/{target}/create-database', 'Criar banco da instalação.'),
    ('database.user', 'POST', '/databases/{target}/create-user', 'Criar usuário do banco.'),
    ('database.grant', 'POST', '/databases/{target}/grant', 'Conceder acesso ao banco.'),
    ('database.revoke', 'POST', '/databases/{target}/revoke', 'Retirar acesso ao banco.'),
    ('websocket.apply', 'POST', '/websockets/{target}/apply', 'Configurar/aplicar WebSocket de uma aplicação.'),
    ('websocket.start', 'POST', '/websockets/{target}/start', 'Iniciar WebSocket.'),
    ('websocket.stop', 'POST', '/websockets/{target}/stop', 'Parar WebSocket.'),
    ('websocket.restart', 'POST', '/websockets/{target}/restart', 'Reiniciar WebSocket.'),
    ('automation.register', 'POST', '/automation/register', 'Cadastrar worker, job ou Scheduler.'),
    ('automation.start', 'POST', '/automation/{target}/start', 'Iniciar automação.'),
    ('automation.stop', 'POST', '/automation/{target}/stop', 'Parar automação.'),
    ('automation.restart', 'POST', '/automation/{target}/restart', 'Reiniciar automação.'),
    ('automation.remove', 'POST', '/automation/{target}/remove', 'Remover cadastro de automação.'),
    ('job.dispatch', 'POST', '/automation/{target}/dispatch', 'Enfileirar job cadastrado.'),
    ('monitor.settings', 'POST', '/monitor/settings', 'Configurar monitoramento e incidentes.'),
    ('monitor.check', 'POST', '/monitor/check', 'Verificar saúde agora.'),
    ('webhook.save', 'POST', '/monitor/webhooks/save', 'Salvar destino de notificações HTTP.'),
    ('webhook.toggle', 'POST', '/monitor/webhooks/toggle', 'Ativar/desativar notificações HTTP.'),
    ('webhook.remove', 'POST', '/monitor/webhooks/remove', 'Remover destino HTTP.'),
    ('webhook.test', 'POST', '/monitor/webhooks/test', 'Enviar notificação real de teste.'),
    ('webhook.retry', 'POST', '/monitor/webhooks/retry', 'Reenviar entrega de notificação.'),
    ('updates.check', 'POST', '/panel-updates/check', 'Consultar novas versões oficiais.'),
    ('updates.preview', 'POST', '/panel-updates/preview', 'Preparar atualização da versão explícita.'),
    ('updates.apply', 'POST', '/panel-updates/apply', 'Executar atualização oficial preparada.'),
    ('updates.rollback-preview', 'POST', '/panel-updates/rollback-preview', 'Preparar retorno ao backup anterior.'),
    ('maintenance.rebuild', 'POST', '/panel-maintenance/rebuild', 'Recompilar somente o painel.'),
    ('maintenance.start', 'POST', '/panel-maintenance/start-services', 'Construir/iniciar serviços configurados.'),
    ('mcp.permissions', 'POST', '/mcp/keys/{target}/permissions', 'Editar permissões de uma chave ativa.'),
    ('mcp.revoke', 'POST', '/mcp/keys/{target}/revoke', 'Revogar uma chave MCP.'),
    ('service.start', 'POST', '/services/{target}/start', 'Iniciar serviço selecionado.'),
    ('service.stop', 'POST', '/services/{target}/stop', 'Parar serviço selecionado.'),
    ('service.restart', 'POST', '/services/{target}/restart', 'Reiniciar serviço selecionado.'),
    ('job.retry', 'POST', '/automation/apps/{target}/retry', 'Reenviar job com falha da aplicação.'),
    ('scheduler.run', 'POST', '/automation/apps/{target}/schedule-run', 'Executar Scheduler agora.'),
    ('mercure.apply', 'POST', '/mercure/{target}/apply', 'Configurar/aplicar Mercure da aplicação.'),
    ('proxy-network.apply', 'POST', '/proxy-network/apply', 'Aplicar migração de rede do proxy.'),
    ('proxy-network.rollback', 'POST', '/proxy-network/rollback', 'Retornar configuração da rede do proxy.'),
    ('certificates.recheck', 'POST', '/certificates/recheck', 'Reiniciar somente o proxy para reavaliar certificados.'),
    ('resources.memory', 'POST', '/resources/memory', 'Configurar limites de memória.'),
    ('phpmyadmin.settings', 'POST', '/phpmyadmin/settings', 'Configurar limites do phpMyAdmin.'),
    ('configuration.import', 'POST', '/configuration-transfer/import', 'Importar cadastros revisados sem copiar bancos ou arquivos.'),
    ('plugin.preview', 'POST', '/plugins/preview', 'Preparar prévia de plugin do Jubart.'),
    ('plugin.install', 'POST', '/plugins/install', 'Instalar plugin revisado pelo painel.'),
    ('external-tool.save', 'POST', '/external-tools/save', 'Cadastrar/editar ferramenta externa.'),
    ('external-tool.remove', 'POST', '/external-tools/remove', 'Remover cadastro de ferramenta externa.')
]}
SKILLS = {'cli': '.github/skills/jubart-cli/SKILL.md', 'mcp': '.github/skills/jubart-mcp/SKILL.md',
          'deploy': '.github/skills/jubart-deploy/SKILL.md', 'plugin': '.github/skills/jubart-mcp-plugin/SKILL.md'}

def configure_parser(commands):
    for command in ('context', 'environment'):
        item = commands.add_parser(command, help='identificar instalação, Linux/WSL/OrbStack e contexto para IA')
        item.add_argument('--json', action='store_true', help='emitir somente JSON, sem banner')
        item.add_argument('--verify-file', type=Path, help='comparar contexto MCP salvo com o painel acessível localmente; não executa alterações')
    skill = commands.add_parser('skill', help='listar, consultar ou exportar Skills incluídas no Jubart')
    skill.add_argument('skill_action', nargs='?', choices=['list', 'show', 'export'], default='list')
    skill.add_argument('name', nargs='?', choices=list(SKILLS), help='Skill desejada')
    skill.add_argument('--output', type=Path, help='arquivo novo para exportar a Skill; não sobrescreve')
    manage = commands.add_parser('manage', help='gestão administrativa local pela API do painel; consulte manage help')
    manage.add_argument('manage_action', nargs='?', choices=['help', 'list', 'read', 'run'], default='help')
    manage.add_argument('name', nargs='?', help='recurso ou ação do catálogo')
    manage.add_argument('--target', help='ID/serviço/engine para rotas parametrizadas')
    manage.add_argument('--file', type=Path, help='arquivo JSON com os campos e a revisão exigidos pelo painel; - usa stdin')
    manage.add_argument('--dry-run', action='store_true', help='apresentar prévia sem enviar a alteração')
    manage.add_argument('--json', action='store_true', help='saída JSON, sem banner; alterações ainda exigem confirmação interativa')

def route(template, target):
    if '{target}' in template:
        if not target or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,79}', target) or target in ('.', '..'):
            raise ValueError('Informe --target com o ID/serviço/engine, sem caminhos ou parâmetros.')
        return template.replace('{target}', target)
    if target:
        raise ValueError('Esta operação não aceita --target.')
    return template

class PanelClient:
    def __init__(self, env):
        try:
            self.port = int(env.get('PANEL_PORT', '9090'))
        except ValueError:
            raise ValueError('PANEL_PORT inválida.') from None
        if not 1 <= self.port <= 65535:
            raise ValueError('PANEL_PORT inválida.')
        self.cookie = self.csrf = ''
        self.secrets = [value for key, value in env.items() if re.search(r'password|secret|token|key', key, re.I) and isinstance(value, str)]
        result = self.request('POST', '/login', {'username': env.get('PANEL_USERNAME', 'admin'), 'password': env.get('PANEL_PASSWORD', '')})
        self.csrf = result.get('csrf', '')
        if not self.cookie or not self.csrf:
            raise ValueError('Não foi possível autenticar no painel local.')

    def request(self, method, endpoint, data=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=60)
        try:
            payload = json.dumps(data, ensure_ascii=False).encode() if data is not None else None
            connection.request(method, '/api'+endpoint, body=payload, headers={'Content-Type': 'application/json', 'Cookie': self.cookie, 'X-CSRF-Token': self.csrf})
            response = connection.getresponse()
            content = response.read(2*1024*1024+1)
            if response.getheader('Set-Cookie') and endpoint == '/login':
                self.cookie = response.getheader('Set-Cookie').split(';', 1)[0]
            if len(content) > 2*1024*1024:
                raise ValueError('Resposta excedeu o limite local de 2 MiB.')
            if not 200 <= response.status < 300:
                detail = ''
                try:
                    error = json.loads(content)
                    if isinstance(error, dict) and isinstance(error.get('error'), str):
                        detail = str(redact(error['error'], [*self.secrets, *secret_values(data)]))[:500]
                except (ValueError, UnicodeDecodeError):
                    pass
                raise ValueError(f'Painel respondeu HTTP {response.status}. '+(detail+' ' if detail else '')+'Confira o estado; nenhuma alteração será repetida automaticamente.')
            try:
                value = json.loads(content)
                if not isinstance(value, dict):
                    raise ValueError()
                return value
            except (ValueError, UnicodeDecodeError):
                raise ValueError('Formato inesperado na resposta do painel.') from None
        except (OSError, http.client.HTTPException):
            raise ValueError('Não foi possível concluir a comunicação com o painel local em 127.0.0.1. Verifique a publicação da porta e o estado antes de repetir alterações.') from None
        finally:
            connection.close()

    def close(self):
        try:
            self.request('POST', '/logout', {})
        except ValueError:
            pass

def protected_payload(filename):
    import sys
    if filename is None:
        return {}
    if str(filename) == '-':
        text = sys.stdin.read(1024*1024+1)
    else:
        if filename.is_symlink() or not filename.is_file() or filename.stat().st_size > 1024*1024:
            raise ValueError('Use um arquivo JSON regular, sem link, de até 1 MiB.')
        text = filename.read_text()
    if len(text.encode()) > 1024*1024:
        raise ValueError('Entrada JSON excede 1 MiB.')
    try:
        value = json.loads(text)
    except ValueError:
        raise ValueError('Arquivo JSON inválido; conteúdo omitido.') from None
    if not isinstance(value, dict):
        raise ValueError('O JSON deve conter um objeto com os campos exigidos pela API.')
    return value

def local_file(root, filename):
    if filename is None or str(filename) == '-':
        return filename
    value = str(filename)
    if re.match(r'^[a-zA-Z]:[\\/]|^/(Users|Volumes|mnt/mac)(/|$)', value):
        executable = Path(__file__).resolve().parent.parent/'docker/panel/assistant-context.mjs'
        try:
            result = subprocess.run(['node', str(executable), str(root), '--path', value], capture_output=True, text=True, timeout=20)
            data = json.loads(result.stdout)
            if result.returncode or not isinstance(data.get('path'), str):
                raise ValueError()
            return Path(data['path'])
        except (OSError, ValueError, subprocess.TimeoutExpired):
            raise ValueError('Não foi possível resolver o arquivo do computador no WSL/OrbStack. Informe um caminho Linux compartilhado válido.') from None
    return filename

def secret_values(value):
    if isinstance(value, list):
        return [secret for item in value for secret in secret_values(item)]
    if not isinstance(value, dict):
        return []
    return [item for key, item in value.items() if re.search(r'password|secret|token|credential', key, re.I) and isinstance(item, str) and len(item) >= 4] + [secret for item in value.values() for secret in secret_values(item)]

def redact(value, secrets=()):
    if isinstance(value, dict):
        return {key: '[oculto]' if re.search(r'password|secret|token|csrf|cookie|authorization', key, re.I) and isinstance(item, str) else redact(item, secrets) for key, item in value.items()}
    if isinstance(value, list):
        return [redact(item, secrets) for item in value]
    if isinstance(value, str):
        for secret in secrets:
            if len(secret) >= 4:
                value = value.replace(secret, '[oculto]')
    return value

def output(value, secrets=()):
    print(json.dumps(redact(value, secrets), ensure_ascii=False, indent=2))

def run(root, env, args, confirm, client_factory=PanelClient):
    if args.command in ('context', 'environment'):
        if args.verify_file:
            remote = protected_payload(local_file(root, args.verify_file))
            if not re.fullmatch(r'[a-f0-9]{32}', str(remote.get('installationId', ''))) or not re.fullmatch(r'[a-f0-9]{16}', str(remote.get('serverInstanceId', ''))) or not re.fullmatch(r'[a-f0-9]{64}', str(remote.get('hostBootIdFingerprint', ''))):
                raise ValueError('Use jubart_environment com installationId, serverInstanceId e hostBootIdFingerprint válidos; sem essas evidências a localidade não pode ser verificada.')
            try:
                identity = None
                for candidate in (root/'.panel-state/installation.json', root/'.jubart-installation.json'):
                    try:
                        identity = json.loads(candidate.read_text())
                        break
                    except (FileNotFoundError, PermissionError):
                        continue
                if not isinstance(identity, dict):
                    raise ValueError()
                if identity.get('version') != 1 or not re.fullmatch(r'[a-f0-9]{32}', str(identity.get('id', ''))):
                    raise ValueError()
                boot = Path('/proc/sys/kernel/random/boot_id').read_text().strip()
                if not re.fullmatch(r'[a-fA-F0-9-]{36}', boot):
                    raise ValueError()
                fingerprint = hashlib.sha256((identity['id']+':'+boot).encode()).hexdigest()
            except (OSError, ValueError, AttributeError):
                raise ValueError('Identidade local ou fingerprint do Linux indisponível; mantenha o acesso pelo MCP.') from None
            client = client_factory(env)
            try:
                local = client.request('GET', '/assistant-context')
            finally:
                client.close()
            match = all(local.get(key) == remote[key] for key in ('installationId', 'serverInstanceId', 'hostBootIdFingerprint')) and identity['id'] == remote['installationId'] and fingerprint == remote['hostBootIdFingerprint']
            output({'localMatch': match, 'clientLocality': 'verified-local' if match else 'different-installation', 'installationId': local.get('installationId'), 'serverInstanceId': local.get('serverInstanceId'), 'authority': 'Verifica a correspondência do painel acessível no terminal atual; não concede autorização para alterações.'})
            return 0
        executable = Path(__file__).resolve().parent.parent/'docker/panel/assistant-context.mjs'
        try:
            result = subprocess.run(['node', str(executable), str(root)], capture_output=True, text=True, timeout=20)
            data = json.loads(result.stdout)
            if result.returncode or data.get('error'):
                raise ValueError()
        except (OSError, ValueError, subprocess.TimeoutExpired):
            raise ValueError('Contexto indisponível. Use o runtime atualizado da CLI; não é necessário Node.js no host.') from None
        output(data)
        return 0
    if args.command == 'skill':
        if args.skill_action == 'list':
            output({'skills': [{'name': name, 'path': value} for name, value in SKILLS.items()]})
            return 0
        if not args.name:
            raise ValueError('Informe a Skill: cli, mcp, deploy ou plugin.')
        text = (root/SKILLS[args.name]).read_text()
        if args.skill_action == 'show':
            print(text)
        else:
            if not args.output:
                raise ValueError('Use --output com um arquivo novo no workspace gravável.')
            descriptor = os.open(local_file(root, args.output), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(descriptor, 'w') as stream:
                stream.write(text)
            output({'exported': str(args.output)})
        return 0
    if args.manage_action in ('help', 'list'):
        if args.name and args.name not in READS and args.name not in WRITES:
            raise ValueError('Item desconhecido; consulte jubart manage help sem filtro.')
        output({'resources': {name: value for name, value in READS.items() if not args.name or name == args.name}, 'actions': {name: value for name, value in WRITES.items() if not args.name or name == args.name}, 'examples': ['jubart manage read config', 'jubart manage run proxy.save --file proxy.json --dry-run', 'jubart app help', 'jubart password'], 'notes': ['Comandos/flags em inglês; descrições em português.', 'Campos JSON são os mesmos da API do painel. Leia o recurso, preserve revision e revise a prévia.', 'Autentica localmente com o administrador principal do .env; não recebe credenciais pela linha de comando.', 'MCP não pode usar manage para ampliar as permissões da chave.']})
        return 0
    if args.manage_action == 'read':
        if args.name not in READS or args.file or args.dry_run:
            raise ValueError('Recurso/flags inválidos; consulte jubart manage help.')
        endpoint = route(READS[args.name], args.target)
        client = client_factory(env)
        try:
            output(client.request('GET', endpoint), [env.get('PANEL_PASSWORD', '')])
        finally:
            client.close()
        return 0
    if args.name not in WRITES:
        raise ValueError('Ação não cadastrada; consulte jubart manage help.')
    action = WRITES[args.name]
    endpoint, data = route(action['route'], args.target), protected_payload(local_file(root, args.file))
    client = client_factory(env)
    try:
        preview = client.request('POST', '/operation-preview', {'route': endpoint, 'data': data})
        # Apenas campos destinados à apresentação; o payload pode conter senhas.
        secrets = [env.get('PANEL_PASSWORD', ''), *secret_values(data)]
        output({'action': args.name, 'method': action['method'], 'route': endpoint, **{key: preview[key] for key in ('title', 'summary', 'commands', 'execution', 'impact', 'note') if key in preview}}, secrets)
        if not args.json:
            print(action['description'])
        if args.dry_run:
            return 0
        confirm('Executar '+args.name+' no painel local? Revise a prévia. Operações podem recriar serviços ou alterar acessos.')
        result = client.request(action['method'], endpoint, data)
        output(result, secrets)
        if result.get('operation', {}).get('state') == 'running':
            print('Acompanhe com jubart manage read operation. Não repita a alteração após uma resposta incerta.')
    finally:
        client.close()
    return 0

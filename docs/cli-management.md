# Gestão local e contexto para assistentes

O comando global `jubart` oferece comandos próprios para aplicações, acesso, senha, serviços e diagnóstico, além de `manage` para administrar as demais áreas pela mesma API usada pelo painel. Não é necessário abrir o navegador. O painel precisa estar em execução e acessível em `127.0.0.1:PANEL_PORT` para `manage`; a CLI não altera a publicação da porta para obter acesso.

## Descobrir os comandos

```bash
jubart help
jubart app help
jubart context --json
jubart manage help
jubart manage help proxy.save
jubart skill list
jubart skill show cli
```

Os comandos e flags são em inglês, com descrições em português. O console `jubart>` aceita os mesmos comandos sem prefixo. No WSL/OrbStack o launcher do computador encaminha a execução ao Linux dedicado; `context` identifica o provedor e os caminhos compartilhados são tratados conforme o [guia desktop](desktop.md).

## Aplicações, senha e acesso

Exemplos de prévias, sem aplicar alterações:

```bash
jubart app create app4 --name "Minha API" --domain api.localhost --directory /caminho/do/projeto --save-only --dry-run
jubart app update app2 --domain erp.localhost --save-only --dry-run
jubart app apply app2 --dry-run
```

Consulte `app help` para tipo PHP/Node/estática, porta, diretório, document root, modo, comando de início e demais flags. Ao executar sem `--dry-run`, siga a confirmação. `--save-only` não aplica containers. Criação pode omitir o ID para selecionar o próximo disponível. Remoção preserva arquivos e volumes e, pelo MCP, continua exigindo verificação de pasta vazia.

`jubart password` troca a senha principal com entrada protegida; `jubart user NOVO_LOGIN` altera o login principal. `jubart http`, `jubart ssh` e `jubart panel --help` gerenciam/explicam o acesso. A troca pode recriar o painel e encerrar sessões. Nenhuma senha é aceita como flag da CLI.

## Catálogo administrativo

`jubart manage help` retorna recursos de consulta e ações de escrita com nome, método, rota e descrição. O catálogo inclui configurações/aplicações, proxy, usuários, segurança, PHP/versões, recursos, banco e conexões, backups, WebSockets, automações, monitoramento, webhooks, atualizações, manutenção e permissões/revogação MCP.

```bash
jubart manage read config --json
jubart manage read proxy --json
jubart manage read databases --target postgres --json
jubart manage read updates --json
```

Para uma alteração, passe os mesmos campos da API do painel em `--file`. `--target` substitui apenas o identificador na rota cadastrada; não aceita URL, caminhos ou query string. Não há execução de rotas arbitrárias ou shell. Leia primeiro a revisão do recurso; campos e revisões diferentes continuam sendo validados pelo backend. `manage help NOME` filtra o catálogo.

Exemplo ilustrativo de `proxy.json`, substituindo a revisão por aquela retornada em `manage read proxy`:

```json
{
  "revision": "<REVISAO_REAL>",
  "host": {
    "name": "Dashboard local",
    "domains": ["dashboard.localhost"],
    "scheme": "http",
    "host": "192.0.2.10",
    "port": 3000,
    "enabled": true,
    "tls": false,
    "forceHttps": false,
    "passHostHeader": true,
    "allowedIPs": [],
    "methods": []
  }
}
```

```bash
jubart manage run proxy.save --file proxy.json --dry-run
jubart manage run proxy.save --file proxy.json
```

O primeiro comando autentica e consulta a prévia, sem chamar a alteração final. O segundo apresenta alvo/impactos e exige um terminal interativo para digitar `yes`. Entradas por `--file -` podem ser usadas para prévias, mas consumir stdin não dispensa essa confirmação. `--json` formata resultados; não suprime prompts necessários para uma execução.

Use arquivos privados para payloads que contêm credenciais, sem versioná-los. A CLI não imprime o payload na prévia e oculta campos secretos e valores conhecidos nos resultados/erros. Ela usa a conta principal configurada no `.env` em uma sessão local de curta duração, encerrada ao final; mantém cookie e CSRF somente em memória, não segue redirects e não repete alterações automaticamente. Não oferece senha/token por argumento ou URL externa.

Para arquivos fora da instalação, prefira caminhos absolutos. `--file`, `--verify-file` e o destino de exportação resolvem caminhos `/Users/...` e `C:\...` para seus compartilhamentos no OrbStack/WSL. A leitura exige que o arquivo esteja acessível no Linux; exportar exige um destino gravável pelo runtime. Caminhos relativos no runtime da CLI são relativos ao workspace da instalação, não necessariamente à pasta aberta no editor do computador.

Operações assíncronas retornam seu aceite. Consulte `jubart manage read operation`, `maintenance` ou `updates` conforme a ação e confira estado/saúde antes de concluir. Se uma troca de imagem desconectar a CLI, consulte o resultado após a reconexão; não gere outra execução automaticamente. Essa CLI não substitui os fluxos próprios de upload binário, TTY e transferência SQL; use os comandos específicos e o painel para esses fluxos.

## Skills e identificação de acesso local

A Skill de CLI está incluída no repositório e disponível em **Conexão MCP → Guias e arquivos → Skill da CLI local**. `jubart skill show cli` imprime as instruções; `jubart skill export cli --output NOVO_ARQUIVO` exporta com modo 600 e recusa sobrescrever um arquivo. O destino deve ser gravável pelo runtime. Também existem `mcp`, `deploy` e `plugin`.

Pelo MCP, `jubart_environment` ou `infra_read(resource="environment")` informa instalação, workspace, provedor Linux/WSL/OrbStack e orientações de CLI. `jubart_cli_guide`/`infra_read(resource="cli-guide")` entrega a Skill local. `context` também inclui esse contexto de ambiente. Exigem `read`, sem alterações de permissões.

O servidor não sabe se o agente está no mesmo computador. Seu contexto inicia com `clientLocality="unverified"`. Identificação por `localhost`, IP privado ou túnel seria incorreta. Um agente que tenha ferramenta de terminal local autorizada pode:

1. Consultar `jubart_environment` e salvar somente o objeto JSON de contexto em `ambiente-mcp.json`, sem token.
2. Executar nesse terminal `jubart context --verify-file ambiente-mcp.json --json`.
3. Conferir `localMatch=true` antes de escolher a CLI direta, mantendo a autorização necessária para a ação.

O verificador acessa o painel por loopback e compara `installationId`, `serverInstanceId` e `hostBootIdFingerprint`, conferindo também a identidade e o boot Linux lidos diretamente no terminal. Todos devem coincidir. O fingerprint é SHA-256 do identificador da instalação e do boot ID; o boot ID bruto não é retornado. Isso impede tratar uma resposta HTTP de túnel SSH como prova suficiente. Isso evita confundir uma cópia de backup ou outro painel com a conexão atual. Reiniciar o painel muda a segunda identidade e exige nova consulta. Sem painel local, credenciais locais válidas, identidade ou terminal, a correspondência não pode ser comprovada; continue usando o MCP autorizado.

`jubart context --json` consulta apenas metadados locais, sem iniciar serviços, criar identidade ou revelar segredos. A identidade é criada pela inicialização do painel/instalador atualizado, em `.panel-state/installation.json`; o Git e as releases não incluem esse estado privado. Não representa uma chave de API nem prova de autorização.

Uma cópia somente de `version` e `id` fica em `.jubart-installation.json`, com modo 644, para a CLI do proprietário consultar quando o estado privado pertence ao root. Esse arquivo local também é ignorado pelo Git. As permissões de `.panel-state`, chaves MCP, cofre e credenciais não são ampliadas.

O usuário local e a sessão administrativa têm poderes independentes da chave MCP. Um token de leitura não concede a uma IA permissão para usar CLI/Docker/Bash para contornar um 403. Os comandos `manage` permanecem locais e não são uma execução genérica remota pelo MCP. Uma conexão MCP isolada não instala uma ferramenta de terminal no cliente.

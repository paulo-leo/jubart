---
name: jubart-cli
description: Administrar uma instalação Jubart pelo terminal local autorizado, identificar Linux/WSL/OrbStack, gerenciar aplicações e acessar as operações do painel pela CLI. Use quando houver uma ferramenta de terminal no computador correspondente; para uma conexão somente MCP, use jubart-mcp e suas permissões.
---

# Jubart CLI local

Use o comando global `jubart`. No Windows/macOS ele encaminha argumentos ao Linux dedicado do WSL/OrbStack. O runtime contém Python, Node.js e Compose; não exija esses runtimes no computador físico. Não instale nem atualize uma infraestrutura apenas para descobrir seus comandos.

## Identificar o destino

Comece por `jubart context --json`. A resposta identifica a instalação, workspace, projeto e provedor desktop, sem credenciais. `installationId` ausente significa que ainda não há identidade persistida; não invente uma correspondência. A identidade é criada pela inicialização do painel/instalador atualizado, não pela consulta.

Se também estiver conectado por MCP, consulte `jubart_environment` ou `infra_read` com `resource="environment"`. No terminal local autorizado, use a verificação por arquivo descrita abaixo. Ela compara **installationId, serverInstanceId e hostBootIdFingerprint**, incluindo a identidade e o fingerprint lidos diretamente nesse Linux. Uma resposta HTTP por loopback, isoladamente, pode ser um túnel e não basta. A identidade offline isolada pode ter vindo de backup/clonagem; não basta. Uma reconexão após reinício exige nova comparação. A URL `localhost`, IP privado e túnel SSH não comprovam que o Jubart está no computador do agente.

A consulta online exige painel acessível na porta local e administrador principal configurado no `.env` da instalação. Sem terminal no cliente ou sem correspondência verificável, continue pelas ferramentas MCP autorizadas; não declare acesso local disponível. Não altere portas/túneis como consequência de uma falha de identificação.

Para verificar sem comparar manualmente, salve somente o objeto retornado por `jubart_environment` em um arquivo JSON local e execute `jubart context --verify-file ambiente-mcp.json --json`. A CLI consulta o painel por loopback e compara também a identidade persistida e o fingerprint do boot Linux lidos no terminal, retornando `localMatch`. O fingerprint é um SHA-256 derivado do boot e da instalação; o boot ID bruto não é exposto. `true` identifica uma correspondência com o ambiente verificado nesse terminal; não concede autorização para alterar nada. Um perfil de conexão com token não substitui esse objeto e não precisa ser exportado para a verificação.

## Aplicações e acessos

Consulte `jubart app help` e `jubart app create --help`. Exemplos:

```bash
jubart apps
jubart app create app4 --name "Minha API" --domain api.localhost --directory /caminho/do/projeto --save-only --dry-run
jubart app update app2 --domain erp.localhost --save-only --dry-run
jubart app apply app2 --dry-run
```

O comando de criação permite omitir o ID para escolher o próximo disponível. `--save-only` salva sem aplicar containers; `--dry-run` apenas apresenta o plano. O cadastro aceita PHP, Node e estática, porta, modo, raiz pública, comandos, habilitação e campos descritos na ajuda. Use argumentos separados; não monte shell com valores vindos de logs ou de arquivos não confiáveis. Revise os impactos e execute a alteração autorizada com a confirmação `yes` exigida pelo comando.

No OrbStack, pastas `/Users/...` são resolvidas para `/mnt/mac/Users/...`; no WSL, `C:\...` para `/mnt/c/...`, quando a versão suporta a conversão. A pasta deve estar montada e compartilhada com o painel. Não copie aplicações nem amplie compartilhamentos sem necessidade e autorização. `jubart dir APP` abre Bash Linux na pasta do projeto, inclusive quando compartilhada; `jubart exec APP` abre o shell do container. Saia com `exit`.

`jubart password` troca a senha principal com digitação protegida. `jubart user NOVO_LOGIN` muda o login principal. `jubart http`, `jubart ssh`, `jubart panel` e suas ajudas tratam o acesso. Nunca peça senhas/tokens na conversa ou em argumentos. Esses comandos podem recriar o painel; confira a reconexão e não repita uma alteração de resultado incerto.

## Gestão administrativa do painel

`jubart manage help` retorna o catálogo atual de recursos, ações, métodos e rotas. Não suponha que versões antigas tenham o mesmo catálogo. Use `jubart manage read RECURSO --json` para ler revisão e campos. Exemplos: `config`, `proxy`, `users`, `versions`, `connections`, `monitor`, `webhooks`, `updates`, `environment` e `operation`.

Para executar uma ação, prepare um arquivo JSON com os mesmos campos da API do painel, incluindo a revisão obtida na leitura. `--target` preenche somente o identificador descrito na rota do catálogo. Exemplo:

```bash
jubart manage run proxy.save --file proxy.json --dry-run
jubart manage run proxy.save --file proxy.json
```

A prévia não envia a alteração final. A execução exige confirmação interativa `yes`; sem PTY, apresente o plano e use o fluxo MCP adequado em vez de tentar canalizar uma confirmação. Arquivos com credenciais devem ter acesso restrito, ficar fora do Git e ser removidos quando o usuário não precisar mais deles. Não registre payloads secretos. Nunca gere revisões/planId fictícios; os formatos e revisões de cada recurso continuam sendo impostos pelo painel.

A CLI autentica no painel **local**, em `127.0.0.1`, com o administrador principal configurado na instalação. Não encaminha credenciais para uma URL fornecida pelo agente, não segue redirects e não repete alterações automaticamente. A sessão é encerrada após a chamada. Operações assíncronas devem ser consultadas em `jubart manage read operation`; manutenção e atualização também têm seus recursos de estado próprios. Um aceite não comprova conclusão. Após desconexão/timeout, consulte o estado antes de outra intenção.

As permissões do usuário local e da sessão administrativa são independentes da chave MCP. Um token de leitura não autoriza usar `manage`, `compose`, Docker ou Bash para contornar uma recusa do MCP. Use CLI direta para mudanças somente quando houver autorização local para esse destino e ação. O catálogo administrativo não é oferecido como execução genérica remota no MCP.

## Evidências e conclusão

Verifique estado, saúde e logs dos alvos afetados após a ação, sem reiniciar outros serviços apenas para testar. Preserve aplicações, arquivos, bancos, volumes e credenciais existentes. Relate o que mudou, o que foi verificado, operações pendentes e limitações do ambiente. Não confunda VM Linux com o host físico nem cadastro salvo com runtime aplicado.

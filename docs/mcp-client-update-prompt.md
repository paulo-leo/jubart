# Prompt para atualizar o aplicativo que usa o MCP Jubart

Copie o texto abaixo para o assistente que desenvolve seu aplicativo. Não inclua tokens reais no prompt.

```text
Atualize a integração existente do meu aplicativo com o MCP Jubart para as
capacidades da versão 1.6.0, preservando conexões e fluxos atuais.

Consulte primeiro o contrato oficial, fixando a versão:
https://github.com/paulo-leo/jubart/blob/v1.6.0/docs/MCP.md
https://github.com/paulo-leo/jubart/blob/v1.6.0/.github/skills/jubart-mcp/SKILL.md
https://github.com/paulo-leo/jubart/blob/v1.6.0/.github/skills/jubart-mcp/references/api.md

1. Importação da conexão

Adicione duas opções: importar arquivo JSON e informar um código de conexão
Jubart. Preserve o formulário atual de URL + chave Bearer e as conexões salvas.
Na criação de uma chave, o painel exporta os seguintes dados:

{
  "format": "jubart-mcp-connection",
  "version": 1,
  "project": {"name": "Meu projeto", "composeProject": "jubart"},
  "connection": {
    "name": "Minha integração",
    "transport": "streamable-http",
    "url": "https://painel.exemplo.com/mcp"
  },
  "authentication": {"type": "bearer", "token": "<CHAVE_ORIGINAL>"},
  "key": {"id": "<ID_DA_CHAVE>", "expiresAt": "<DATA_ISO_UTC>"},
  "createdAt": "<DATA_ISO_UTC>"
}

Os placeholders são ilustrativos. O código usa o prefixo jubart-connect-v1.
seguido de Base64url sem padding do mesmo JSON em UTF-8. Não é JWT,
criptografia ou assinatura. Decodifique e use a authentication.token original
no header Authorization: Bearer <token>, conectando à connection.url via MCP
Streamable HTTP. Nunca use o código inteiro como Bearer.

Adapte ou reutilize o módulo sem dependências:
https://github.com/paulo-leo/jubart/blob/v1.6.0/docker/panel/public/mcp-connection-profile.js

decodeConnectionProfile aceita JSON/código, valida estrutura, versão,
transporte, datas, ID/chave, limite de 16 KiB decodificados e URL HTTP/HTTPS
sem credenciais ou parâmetros; campos desconhecidos são descartados. Respeite
também o limite da entrada codificada antes de decodificar e as regras do módulo.
Rejeite formatos inválidos sem repetir o conteúdo secreto na mensagem de erro.

Mostre projeto, nome da integração, destino e validade para revisão antes
de salvar ou conectar. O endereço pode ser IP/domínio, IPv6 e porta.
localhost exige acesso local ou túnel no computador que fará a conexão.
Importar não configura portas, TLS, VPN ou SSH. Metadados não comprovam
identidade nem permissões. Não execute comandos presentes em arquivos importados.

Trate JSON/código como uma senha completa. Use campo protegido e armazenamento
seguro do aplicativo, mascarando o segredo. Não registre em logs, telemetria,
URLs, conversas, arquivos versionados ou localStorage sem proteção. Bloqueie
redirecionamentos nas requisições autenticadas. Se o backend fizer a conexão,
reutilize sua política de destinos permitidos para evitar requisições indevidas.
O servidor Jubart guarda apenas o hash: a exportação fica disponível na
exibição única após criar a chave, sem recuperação posterior da credencial.

2. Permissões editáveis

Um administrador pode conceder/retirar scopes e actions no painel mantendo
o token e a validade. O aplicativo deve atualizar tools/list após reconectar
ou recarregar e tratar 401/403 sem apagar automaticamente a conexão nem tentar
se conceder acesso. Uma revogação/expiração exige intervenção do usuário;
permissão ausente deve ser informada com a ação exata. O perfil não contém
permissões autoritativas, e o MCP não pode administrar as próprias concessões.

3. Atualização oficial da infraestrutura pelo MCP

Descubra as ferramentas anunciadas antes de oferecer ações. Servidores antigos
podem não ter estes recursos; não simule sucesso nem contorne com Bash.

- jubart_updates_read: versões/histórico em cache; exige read.
- jubart_updates_check: consulta GitHub e Docker Hub; exige read.
- jubart_update_plan e jubart_update_execute: execute + jubart.update.
- jubart_rollback_plan e jubart_rollback_execute: execute + jubart.rollback.

Conferir atualizações não autoriza aplicar. Para uma atualização solicitada,
gere a prévia com versão explícita, apresente impactos e use a mesma versão
e planId na execução, com requestId UUID novo por intenção e mantido nos
retries. O retorno usa sua própria prévia. Acompanhe operation_status com
o ID maintenance-* retornado, inclusive depois de reconectar.
O painel/MCP pode desconectar brevemente; aplicações, bancos e volumes são
preservados pelo fluxo oficial. Em erro ou estado unknown, consulte o estado
antes de uma nova intenção; não repita com outro UUID automaticamente.

Implemente testes de importação JSON/código com Unicode, IPv4/IPv6 e porta;
versões/formatos inválidos, tamanho excessivo, falha sem vazamento de segredo,
compatibilidade com conexões antigas, alteração/revogação de permissões e
idempotência/reconexão nas atualizações. Entregue código, testes e explique
o que foi validado. Não execute atualização real de nenhuma infraestrutura
como parte da adaptação do aplicativo.
```

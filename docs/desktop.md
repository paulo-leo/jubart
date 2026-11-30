# Jubart no Windows e macOS

O Jubart executa sempre em Linux. Em desenvolvimento, os instaladores desktop preparam uma máquina Ubuntu 24.04 dedicada e encaminham o comando `jubart` do computador para ela. Em produção, continue usando o Docker Engine diretamente no servidor Linux e o `install.sh` existente.

| Computador | Ambiente de desenvolvimento | Docker usado pelo Jubart |
| --- | --- | --- |
| Windows AMD64/ARM64 | Distro WSL2 `JubartDev` | Docker Engine dentro da distro |
| macOS Intel/Apple Silicon | Máquina OrbStack `jubart-dev`, Ubuntu noble | Docker Engine dentro da máquina |
| Linux de produção | Instalação atual no servidor | Docker Engine local do servidor |

Não é uma nova distribuição Linux nem Docker dentro de um container privilegiado. O provedor cria o ambiente Linux; o instalador prepara os pacotes a partir dos repositórios oficiais do Ubuntu/Docker e clona `https://github.com/paulo-leo/jubart.git`. Nenhuma aplicação é migrada automaticamente para esse ambiente.

## Estado da implementação

Os instaladores, atalhos e testes de contratos estão no repositório. O pipeline da versão 1.5.0 constrói e testa painel e CLI em runners Linux AMD64 e ARM64 nativos; somente depois compõe os manifestos da versão. A release já publicada `1.4.0` continua AMD64: mudar o workflow não altera imagens antigas.

Os testes automatizados de desktop verificam sintaxe, encaminhamento de argumentos, seleção do ambiente, preflight e recusa de máquinas/comandos desconhecidos. Não substituem um teste completo com WSL2 e OrbStack reais. Antes de declarar uma release compatível, execute o roteiro de aceitação abaixo em cada plataforma. Não use uma instalação de produção para esse teste.

## macOS

Instale e abra o [OrbStack](https://orbstack.dev/download), confira que `orb` está no PATH e baixe/clone o código público do Jubart. O instalador não instala nem altera o Docker Desktop, o contexto Docker padrão ou outras máquinas do OrbStack.

Na raiz do checkout:

```bash
bash distribution/desktop/install-macos.sh --check
bash distribution/desktop/install-macos.sh
```

O padrão instala a branch `main`. Para selecionar uma release/branch disponível no GitHub:

```bash
bash distribution/desktop/install-macos.sh --ref vX.Y.Z
```

Substitua `vX.Y.Z` por uma tag real. Para revisar código ainda não publicado, publique primeiro uma branch e selecione-a com `--ref`; o instalador não envia o checkout local ou seus arquivos privados à máquina.

O comando vai para `~/.local/bin/jubart`. Se necessário, adicione `~/.local/bin` ao PATH do seu shell. Você pode escolher outro destino com `--bin-dir /caminho/absoluto`. Um comando diferente nesse destino não é sobrescrito.

## Windows

Instale o WSL atual com suporte a WSL2 e systemd. Se ainda não o tiver, execute no PowerShell com a permissão administrativa exigida pelo Windows:

```powershell
wsl --install --no-distribution
```

Reinicie o computador se solicitado. Depois baixe/clone o Jubart e execute, como seu usuário normal, na raiz do checkout:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\distribution\desktop\install-windows.ps1 -Check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\distribution\desktop\install-windows.ps1
```

`Bypass` vale somente para esse processo, sem alterar a política global de scripts. O instalador importa o rootfs oficial Ubuntu 24.04, conferindo SHA-256 obtido por HTTPS no mesmo servidor oficial, e solicita explicitamente WSL **2**. Não modifica a distro padrão nem `%UserProfile%\.wslconfig`. A ativação inicial de systemd pode reiniciar somente `JubartDev`.

`-Ref vX.Y.Z` seleciona uma tag/branch; o padrão é `main`. `-BinDir` seleciona o destino do atalho. Por padrão, ele fica em `%LOCALAPPDATA%\Jubart\bin`, acrescentado ao PATH do usuário. Abra outro terminal depois da instalação. No PowerShell com política restritiva, use `jubart.cmd` ou o launcher por `powershell.exe -ExecutionPolicy Bypass -File ...\jubart.ps1`.

## Uso diário

Os mesmos comandos e flags do Linux ficam disponíveis no terminal do computador:

```text
jubart
jubart status
jubart apps
jubart exec main
jubart dir main
jubart panel
```

Os atalhos desktop acrescentam:

| Comando | Descrição |
| --- | --- |
| `jubart desktop status` | Consultar o ambiente de desenvolvimento |
| `jubart desktop start` | Iniciar a máquina/distro |
| `jubart desktop stop` | Parar a máquina/distro e seus serviços de desenvolvimento |
| `jubart desktop shell` | Abrir Bash no Linux como `jubart` |

Chamadas normais também iniciam a máquina quando o provedor permite. Nenhum desses atalhos exclui máquinas ou volumes. Ao sair de `dir` ou `exec`, você retorna ao console de origem. Os argumentos seguem separados, sem montagem de uma linha de shell com os dados do usuário.

O painel permanece com o bind privado padrão; consulte `jubart panel`. WSL2/OrbStack encaminham serviços locais ao computador, normalmente em `http://localhost:9090`. Se a porta já estiver ocupada, escolha uma porta livre **na instalação de desenvolvimento**; não encerre outro serviço para liberar a porta. Não exponha o painel em `0.0.0.0` para resolver um problema de encaminhamento. VPN, firewall e versão/configuração do provedor podem exigir diagnóstico local.

## Arquivos, permissões e MCP

- Workspace: `/home/jubart/jubart`, incluindo `.env`, configuração, certificados e estado local.
- Projetos: use diretórios Linux, por exemplo `/home/jubart/projects/minha-app`, e cadastre a pasta no painel. A pasta padrão criada pelo Jubart também fica dentro do Linux.
- Bancos e outros dados: volumes do Docker Engine **dessa máquina**, independentes do Docker Desktop/engine integrado do OrbStack e das VPS.
- Credenciais: geradas pelo instalador Linux existente; não são impressas nem copiadas para os atalhos. Consulte o `.env` dentro da máquina, sem publicá-lo.
- Editor: use VS Code Remote WSL no Windows ou Remote SSH/integração do OrbStack no Mac. Mantenha `vendor`, `node_modules`, caches e bancos no Linux para reduzir I/O entre sistemas.

O usuário `jubart` recebe acesso ao grupo Docker da máquina dedicada. Isso permite controle administrativo desse Linux por meio do Docker; não é uma conta isolada para executar código não confiável. WSL/OrbStack também possuem integrações com o computador físico, que devem ser consideradas ao conceder acesso ao terminal.

O MCP e o SSE continuam sendo fornecidos pelo painel. Bash de container acessa o container. Bash do host e `jubart dir` acessam **o Linux de desenvolvimento**, não um terminal nativo PowerShell/macOS. As métricas representam os recursos Linux/VM, não toda a memória/CPU do computador físico.

O instalador desktop não concede permissões MCP nem cria chaves. Para terminal do host, inicie `jubart host-agent` dentro desse Linux e conceda `execute` + `terminal.host` à chave pelo painel. A instalação como serviço continua sendo uma ação explícita, conforme [MCP](MCP.md#pastas-de-apps-remoção-vazia-e-bash-no-host). Não use o usuário root para esse agente.

## Repetição, atualização e recuperação

O instalador identifica a máquina em `/etc/jubart-desktop`. Se o nome já estiver em uso sem essa identificação, ele interrompe antes de instalar pacotes ou alterar arquivos. Não reutiliza uma instalação Linux de produção. Dentro do workspace, `.desktop-install` identifica a criação e `.desktop-ready` marca a instalação concluída; ambos são locais, ignorados pelo Git.

Reexecutar sobre uma instalação concluída não executa `git pull`, não troca de branch, não gira credenciais nem recria containers. Use a [atualização oficial do painel](official-updates.md) para atualizar o Jubart. A manutenção do Ubuntu e do provedor é separada da atualização do painel.

Se houver falha, o instalador preserva a máquina e os dados para diagnóstico. Não execute `wsl --unregister`, `orb delete`, `docker compose down -v` ou limpeza de volumes como procedimento de reparo. Se a falha ocorreu antes de criar a identificação da máquina ou durante o checkout, revise o ambiente antes de tentar novamente; o instalador não força sua adoção nem apaga uma pasta parcial. Backups e restauração devem ser planejados antes de remover qualquer ambiente.

## Prompt para orientar a instalação com IA

O recurso MCP `infra_read` com `resource="guide"` entrega a Skill e a referência do workspace dessa instalação. A [Skill MCP](../.github/skills/jubart-mcp/SKILL.md) explica os instaladores e separa orientação de execução local. Se o servidor ainda tiver os arquivos antigos, consulte este guia oficial; publicar a documentação não atualiza automaticamente outras instalações.

Copie este prompt para o assistente:

```text
Consulte infra_read com {"resource":"guide"} e a documentação oficial:
https://github.com/paulo-leo/jubart/blob/main/docs/desktop.md

Explique como funcionam os instaladores desktop do Jubart, introduzidos na
versão 1.5.0. No macOS, o requisito é OrbStack instalado e aberto; o instalador
prepara Ubuntu 24.04 na máquina jubart-dev. No Windows, usa WSL2 e a distro
dedicada JubartDev. Produção continua exclusivamente em Linux.

No terminal do Mac, na raiz do checkout, apresente primeiro o preflight:
bash distribution/desktop/install-macos.sh --check

Depois explique a instalação:
bash distribution/desktop/install-macos.sh

Para Windows, mostre o equivalente PowerShell com -Check e sem -Check,
usando distribution/desktop/install-windows.ps1. Explique também como
escolher uma release com --ref/-Ref e configurar o PATH do comando global.

Esclareça que --check não cria a máquina nem instala pacotes e não comprova
instalação concluída. Docker Engine roda dentro do Ubuntu; Python e Node.js
da CLI vêm no container. O comando global jubart encaminha as operações ao
Linux. Explique desktop status/start/stop/shell, exec e dir; Bash do host e
métricas referem-se ao Linux dedicado, não ao terminal nativo do computador.

Este pedido é de orientação: não execute instaladores nem altere VPS,
containers, bancos ou configurações. Diferencie instruções de ações realmente
executadas. Uma conexão MCP remota não dá acesso ao terminal do meu Mac ou
Windows. Se o guia da conexão estiver antigo, informe essa diferença.
```

## Aceitação antes de publicar suporte

1. Em Windows/WSL2 e macOS/OrbStack novos, execute `--check`/`-Check` e confirme que nenhuma máquina é criada. Instale e confira usuário, arquitetura (`uname -m`), `docker info`, `jubart version` e acesso ao painel.
2. Confirme que o daemon é o socket local da distro/máquina, sem apontar para Docker Desktop ou outro servidor. Compare as imagens em execução com a arquitetura nativa; não force AMD64 em Apple Silicon/Windows ARM para declarar suporte ARM64.
3. Cadastre uma aplicação de teste em uma pasta Linux. Valide HTTP pelo proxy, `exec`, `dir`, escrita/leitura de arquivo, filas e WebSocket quando usados. Confira edição pelo VS Code.
4. Crie dados descartáveis nos bancos usados, reinicie somente o ambiente desktop e confirme persistência. Teste backup e restauração em banco separado.
5. Valide MCP, logs, métricas identificadas como Linux/VM e terminal com agente não root. Confirme que chaves sem `terminal.host` não recebem esse acesso.
6. Reexecute o instalador e compare credenciais, configuração, IDs dos containers e dados. Valide a atualização oficial e o retorno em uma versão futura disponível na arquitetura correta.
7. Confira uma instalação Linux AMD64 pelo fluxo antigo, incluindo atualização e preservação dos demais serviços. Registre versão do provedor, sistema, hardware, resultados e limitações; os testes de contratos não comprovam este roteiro completo.

## Referências

- [WSL2](https://learn.microsoft.com/en-us/windows/wsl/compare-versions) e [importação de distribuições](https://learn.microsoft.com/en-us/windows/wsl/use-custom-distro)
- [Rootfs oficial Ubuntu 24.04](https://cloud-images.ubuntu.com/wsl/releases/noble/current/)
- [Máquinas Linux no OrbStack](https://docs.orbstack.dev/machines/) e [Ubuntu noble](https://docs.orbstack.dev/machines/distros)
- [Docker Engine no Ubuntu](https://docs.docker.com/engine/install/ubuntu/)

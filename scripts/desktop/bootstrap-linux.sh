#!/usr/bin/env bash
# Executado somente na máquina de desenvolvimento criada pelos instaladores desktop.
set -euo pipefail
umask 077
action=${1:-}
provider=${2:-}
ref=${3:-main}
marker=/etc/jubart-desktop
workspace=/home/jubart/jubart
repository=https://github.com/paulo-leo/jubart.git
die() { printf '%s\n' "$*" >&2; exit 1; }
case "$action" in prepare|install) ;; *) die 'Uso: bootstrap-linux.sh prepare|install wsl|orbstack [REF]' ;; esac
case "$provider" in wsl|orbstack) ;; *) die 'Provedor desktop inválido.' ;; esac
[[ "$ref" =~ ^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$ && "$ref" != *..* ]] || die 'Referência Git inválida.'
[[ $(uname -s) == Linux && $(id -u) == 0 ]] || die 'Execute como root dentro da máquina Linux dedicada.'
# Não aceita uma distribuição ou instalação que não tenha sido criada para este fluxo.
if [[ -f "$marker" ]]; then
  [[ $(cat "$marker") == "jubart-desktop-v1:$provider" ]] || die 'Máquina pertence a outra instalação.'
else
  [[ "$action" == prepare ]] || die 'Máquina desktop ainda não preparada.'
  [[ ! -e "$workspace" && ! -e /var/lib/docker && ! -S /var/run/docker.sock ]] || die 'Máquina contém uma instalação existente; não será modificada.'
  ! id jubart >/dev/null 2>&1 || die 'Usuário jubart já existe; não será reutilizado.'
  . /etc/os-release
  [[ "$ID" == ubuntu && "$VERSION_ID" == 24.04 ]] || die 'A máquina dedicada deve usar Ubuntu 24.04.'
  printf 'jubart-desktop-v1:%s\n' "$provider" > "$marker"
fi

if [[ "$action" == prepare ]]; then
  if [[ -f "$workspace/.desktop-ready" ]]; then
    printf 'Máquina já preparada; configuração e pacotes preservados.\n'
    exit 0
  fi
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y --no-install-recommends ca-certificates curl git gnupg sudo \
    coreutils util-linux bsdutils systemd systemd-sysv dbus-user-session
  if ! id jubart >/dev/null 2>&1; then
    useradd --create-home --shell /bin/bash jubart
  fi
  if [[ "$provider" == wsl ]]; then
    # Esta é uma distribuição nova/exclusiva. Nunca altera .wslconfig ou outras distros.
    printf '[boot]\nsystemd=true\n\n[user]\ndefault=jubart\n' > /etc/wsl.conf
  fi
  printf 'Ubuntu preparado; usuário jubart criado.\n'
  exit 0
fi

[[ -d /run/systemd/system ]] || die 'systemd não está ativo. Reinicie somente a máquina Jubart e tente novamente.'
case "$(uname -m)" in x86_64|aarch64|arm64) ;; *) die 'Arquitetura não suportada; use AMD64 ou ARM64.' ;; esac
# O Docker pertence à distro dedicada, nunca ao Docker Desktop/OrbStack do computador.
export DOCKER_HOST=unix:///var/run/docker.sock
export DOCKER_CONTEXT=default
as_user() { runuser -u jubart -- env DOCKER_HOST=unix:///var/run/docker.sock DOCKER_CONTEXT=default "$@"; }
if [[ -f "$workspace/.desktop-ready" ]]; then
  printf 'Instalação existente preservada. Atualize pelo gerenciador oficial do painel.\n'
  as_user "$workspace/jubart" panel
  exit 0
fi
if ! command -v /usr/bin/docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
    https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod 0644 /etc/apt/keyrings/docker.asc
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable\n' "$(dpkg --print-architecture)" > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y --no-install-recommends docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
usermod -aG docker jubart
as_user /usr/bin/docker info >/dev/null
if [[ -e "$workspace" ]]; then
  [[ -f "$workspace/.desktop-install" && -d "$workspace/.git" ]] || die 'Pasta já existe sem identificação desktop; arquivos preservados.'
  [[ $(as_user git -C "$workspace" remote get-url origin) == "$repository" ]] || die 'Origem Git diferente; arquivos preservados.'
else
  as_user git clone --no-checkout "$repository" "$workspace"
  printf '%s\n' "$ref" > "$workspace/.desktop-install"
  chown jubart:jubart "$workspace/.desktop-install"
  as_user git -C "$workspace" fetch --depth 1 origin "$ref"
  as_user git -C "$workspace" checkout --detach FETCH_HEAD
fi
# Uma repetição nunca faz git pull, checkout ou atualização de uma instalação configurada.
[[ -f "$workspace/compose.yaml" && -f "$workspace/install.sh" ]] || die 'Checkout incompleto. Revise o diretório antes de continuar.'
# Metadado local lido pelo painel e pelo runtime da CLI, sem montar /etc do host.
printf 'jubart-desktop-v1:%s\n' "$provider" > "$workspace/.desktop-provider"
chown jubart:jubart "$workspace/.desktop-provider"
if [[ -e /usr/local/bin/jubart || -L /usr/local/bin/jubart ]]; then
  [[ $(readlink -f /usr/local/bin/jubart) == "$workspace/jubart" ]] || die 'Outro comando jubart já existe; não será substituído.'
fi
as_user mkdir -p /home/jubart/.local/bin
as_user bash "$workspace/install.sh" --bin-dir /home/jubart/.local/bin --non-interactive
ln -sfn "$workspace/jubart" /usr/local/bin/jubart
install -d -m 0755 /usr/local/lib/jubart-desktop
install -m 0755 "$(dirname -- "$0")/launch-linux.sh" /usr/local/lib/jubart-desktop/launch.sh
touch "$workspace/.desktop-ready"
chown jubart:jubart "$workspace/.desktop-ready"
printf '\nJubart instalado em %s. Bancos e volumes permanecem no Linux; projetos podem usar pastas compartilhadas do computador.\n' "$workspace"
printf 'Para ver as credenciais, abra o .env dentro da máquina; elas não são impressas pelo instalador.\n'

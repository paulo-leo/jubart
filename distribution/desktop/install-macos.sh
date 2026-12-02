#!/bin/bash
# O Bash 3.2 do macOS é suficiente; não executa o instalador Linux no Mac.
set -euo pipefail
ref=main
bin_dir="$HOME/.local/bin"
check=false
configure_path=true
while [ "$#" -gt 0 ]; do
  case "$1" in
    --ref) [ "$#" -ge 2 ] || exit 1; ref=$2; shift 2 ;;
    --bin-dir) [ "$#" -ge 2 ] || exit 1; bin_dir=$2; shift 2 ;;
    --check) check=true; shift ;;
    --no-path) configure_path=false; shift ;;
    --help) printf '%s\n' 'Uso: bash distribution/desktop/install-macos.sh [--ref REF] [--bin-dir DIRETORIO] [--check] [--no-path]' 'Prepara Ubuntu 24.04 no OrbStack para desenvolvimento; produção continua em Linux.' '--check verifica requisitos e conflitos, sem criar máquina ou instalar pacotes.' '--no-path instala o comando sem alterar os perfis de zsh/Bash; mostra a configuração manual.'; exit 0 ;;
    *) echo 'Opção desconhecida. Use --help.' >&2; exit 1 ;;
  esac
done
[[ "$ref" =~ ^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$ && "$ref" != *..* ]] || { echo 'Referência Git inválida.' >&2; exit 1; }
[[ "$bin_dir" == /* && "$bin_dir" != *$'\n'* && "$bin_dir" != *$'\r'* && "$bin_dir" != *:* ]] || { echo '--bin-dir precisa ser absoluto, sem dois-pontos ou quebras de linha.' >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || { echo 'Este instalador é exclusivo do macOS. No Linux, use ./install.sh.' >&2; exit 1; }
command -v orb >/dev/null 2>&1 || { echo 'Instale e abra o OrbStack: https://orbstack.dev/download . Depois execute novamente.' >&2; exit 1; }
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd -P)
wrapper="$source_dir/distribution/desktop/jubart-macos.sh"
bootstrap="$source_dir/scripts/desktop/bootstrap-linux.sh"
target="$bin_dir/jubart"
if [ -e "$target" ] || [ -L "$target" ]; then
  [ -f "$target" ] && cmp -s "$wrapper" "$target" || { echo 'Já existe outro comando jubart nesse destino. Escolha outro --bin-dir; ele não será sobrescrito.' >&2; exit 1; }
fi
exists=false
if orb info jubart-dev >/dev/null 2>&1; then
  exists=true
  [ "$(orb -m jubart-dev -u root cat /etc/jubart-desktop 2>/dev/null)" = jubart-desktop-v1:orbstack ] || { echo 'jubart-dev já existe e não pertence ao instalador. Máquina preservada.' >&2; exit 1; }
fi
if [ "$check" = true ]; then
  printf 'Requisitos conferidos. Destino: Ubuntu noble / jubart-dev; comando: %s.\n' "$target"
  if [ "$configure_path" = true ]; then echo 'A instalação configurará o PATH do usuário nos perfis de zsh/Bash. Este preflight não altera arquivos.'; fi
  exit 0
fi
if [ "$exists" = false ]; then
  # Não altera a máquina/contexto padrão do OrbStack.
  orb create ubuntu:noble jubart-dev
fi
# Transferência por stdin; não depende de pastas compartilhadas nem copia .env/projetos.
orb -m jubart-dev -u root bash -c 'umask 077; cat > /tmp/jubart-desktop-bootstrap.sh' < "$bootstrap"
orb -m jubart-dev -u root bash -c 'umask 077; cat > /tmp/launch-linux.sh' < "$source_dir/scripts/desktop/launch-linux.sh"
orb -m jubart-dev -u root bash /tmp/jubart-desktop-bootstrap.sh prepare orbstack
orb -m jubart-dev -u root bash /tmp/jubart-desktop-bootstrap.sh install orbstack "$ref"
mkdir -p "$bin_dir"
cp "$wrapper" "$target"
chmod 0755 "$target"
printf '\nComando instalado: %s\nPainel: http://localhost:9090 (consulte jubart panel para o endereço efetivo).\n' "$target"
. "$source_dir/scripts/desktop/path-macos.sh"
if [ "$configure_path" = true ] && jubart_configure_macos_path "$bin_dir"; then
  echo 'PATH configurado para seu usuário (zsh/Bash), preservando os perfis existentes.'
else
  echo 'Configure o PATH manualmente: adicione a linha abaixo ao perfil do seu shell (~/.zshrc ou ~/.bashrc).'
fi
echo 'Para usar nesta janela sem reabri-la, execute:'
printf '  export PATH=%s:"$PATH"\n' "$(jubart_quote_path "$bin_dir")"
printf 'Ou execute pelo caminho completo:\n  %s version\n' "$(jubart_quote_path "$target")"
echo 'Abra um novo terminal e confira: command -v jubart; jubart version'
echo 'No VS Code, feche e reabra o aplicativo para que novos terminais recebam o PATH.'
echo 'Use jubart em minúsculas. Não precisa definir senhas ou tokens em variáveis globais.'
echo 'Use jubart desktop shell para abrir o Linux; os arquivos ficam em /home/jubart/jubart.'

#!/bin/sh
# Native Git Bash entry point. Encode argv before calling the Windows program,
# and disable MSYS path conversion for the Linux paths used by wsl.exe.
set -eu
command -v wsl.exe >/dev/null 2>&1 || { echo 'WSL indisponível. Instale o WSL2 e a distro JubartDev pelo instalador Windows.' >&2; exit 1; }
export MSYS2_ARG_CONV_EXCL='*'
if [ "${1:-}" = desktop ]; then
  shift
  case "${1:-help}" in
    status) exec wsl.exe --list --verbose ;;
    start) exec wsl.exe --distribution JubartDev --user jubart --exec /bin/true ;;
    stop) exec wsl.exe --terminate JubartDev ;;
    shell) exec wsl.exe --distribution JubartDev --user jubart --cd /home/jubart --exec /bin/bash -l ;;
    help|--help) printf '%s\n' 'jubart desktop status  Consultar as distros WSL' 'jubart desktop start   Iniciar a distro JubartDev' 'jubart desktop stop    Parar a distro e seus serviços de desenvolvimento' 'jubart desktop shell   Abrir Bash dentro do Linux'; exit 0 ;;
    *) echo 'Use jubart desktop help.' >&2; exit 1 ;;
  esac
fi
jubart_argument_count=$#
for jubart_argument do
  jubart_encoded=$(printf '%s' "$jubart_argument" | base64)
  jubart_encoded=$(printf '%s' "$jubart_encoded" | tr -d '\r\n')
  set -- "$@" "a$jubart_encoded"
done
shift "$jubart_argument_count"
exec wsl.exe --distribution JubartDev --user jubart --cd /home/jubart/jubart --exec /bin/bash /usr/local/lib/jubart-desktop/launch.sh "$@"

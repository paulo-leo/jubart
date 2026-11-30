#!/bin/sh
# Atalho do macOS; todas as operações Jubart continuam dentro do Linux.
set -eu
if ! command -v orb >/dev/null 2>&1; then
  echo 'OrbStack indisponível. Abra o aplicativo e confira o comando orb.' >&2
  exit 1
fi
if [ "${1:-}" = desktop ]; then
  shift
  case "${1:-help}" in
    status) exec orb info jubart-dev ;;
    start) exec orb start jubart-dev ;;
    stop) exec orb stop jubart-dev ;;
    shell) exec orb -m jubart-dev -u jubart ;;
    help|--help) printf '%s\n' 'jubart desktop status  Consultar a máquina Linux de desenvolvimento' 'jubart desktop start   Iniciar a máquina Linux' 'jubart desktop stop    Parar a máquina e seus serviços de desenvolvimento' 'jubart desktop shell   Abrir Bash dentro da máquina Linux'; exit 0 ;;
    *) echo 'Use jubart desktop help.' >&2; exit 1 ;;
  esac
fi
exec orb -m jubart-dev -u jubart env DOCKER_HOST=unix:///var/run/docker.sock DOCKER_CONTEXT=default /usr/local/bin/jubart "$@"

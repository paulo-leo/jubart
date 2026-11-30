#!/usr/bin/env bash
# Transporte de argv para Windows PowerShell 5.1, sem reconstruir uma linha de shell.
set -euo pipefail
decoded_args=()
for encoded in "$@"; do
  [[ "$encoded" =~ ^a[A-Za-z0-9+/]*={0,2}$ ]] || { echo 'Argumento desktop inválido.' >&2; exit 64; }
  # Sentinela preserva quebras de linha finais que $(...) normalmente removeria.
  decoded=$(printf '%s' "${encoded:1}" | base64 --decode && printf '.') || exit 64
  decoded=${decoded%.}
  # Rejeita NUL e codificações não canônicas, sem avaliar o conteúdo.
  [[ $(printf '%s' "$decoded" | base64 --wrap=0) == "${encoded:1}" ]] || exit 64
  decoded_args+=("$decoded")
done
export DOCKER_HOST=unix:///var/run/docker.sock DOCKER_CONTEXT=default
exec /usr/local/bin/jubart "${decoded_args[@]}"

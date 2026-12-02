#!/bin/bash
# Sourced by the macOS installer; compatible with Bash 3.2. Never executes
# existing shell profiles. Only appends an idempotent loader.
jubart_quote_path() {
  local value=${1//\'/\'\\\'\'}
  printf "'%s'" "$value"
}

jubart_configure_macos_path() {
  local command_dir=$1 config_dir="$HOME/.config/jubart" path_file quoted_dir quoted_file loader temporary profile login_profile zsh_dir
  path_file="$config_dir/path.sh"
  mkdir -p "$config_dir" || return 1
  # Do not overwrite an unrelated file or follow a custom fragment symlink.
  [ ! -L "$path_file" ] || return 1
  if [ -e "$path_file" ]; then
    [ -f "$path_file" ] && [ "$(head -n 1 "$path_file")" = '# Jubart CLI PATH v1' ] || return 1
  fi
  quoted_dir=$(jubart_quote_path "$command_dir")
  quoted_file=$(jubart_quote_path "$path_file")
  temporary=$(mktemp "$config_dir/path.sh.XXXXXXXX") || return 1
  if ! printf '# Jubart CLI PATH v1\ncase ":$PATH:" in\n  *:%s:*) ;;\n  *) export PATH=%s:"$PATH" ;;\nesac\n' "$quoted_dir" "$quoted_dir" > "$temporary"; then
    rm -f "$temporary"; return 1
  fi
  mv -f "$temporary" "$path_file" || { rm -f "$temporary"; return 1; }
  loader="[ ! -r $quoted_file ] || . $quoted_file"
  zsh_dir=${ZDOTDIR:-$HOME}
  case "$zsh_dir" in /*) ;; *) return 1 ;; esac
  mkdir -p "$zsh_dir" || return 1
  # Bash reads only the first existing login profile. Creating .bash_profile
  # over an existing .profile/.bash_login would silently disable that setup.
  login_profile="$HOME/.bash_profile"
  for profile in "$HOME/.bash_profile" "$HOME/.bash_login" "$HOME/.profile"; do
    if [ -e "$profile" ] || [ -L "$profile" ]; then login_profile=$profile; break; fi
  done
  for profile in "$zsh_dir/.zprofile" "$zsh_dir/.zshrc" "$login_profile" "$HOME/.bashrc"; do
    if [ -e "$profile" ] && [ ! -f "$profile" ]; then return 1; fi
    if [ -f "$profile" ] && grep -Fqx -- "$loader" "$profile"; then continue; fi
    printf '\n# Jubart CLI: comando global para este usuário\n%s\n' "$loader" >> "$profile" || return 1
  done
}

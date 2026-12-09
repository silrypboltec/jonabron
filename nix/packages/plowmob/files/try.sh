#!/usr/bin/env bash

if [[ -n "$1" ]]; then
  line="$*"
else
  IFS= read -r line
fi

[[ -n "$line" ]] || {
  echo "No package given." >&2
  exit 1
}

line=$(sed -E 's/\x1b\[[0-9;]*m//g' <<< "$line")
pkg="${line%% : *}"
desc=""
[[ "$line" == *" : "* ]] && desc="${line#* : }"
pkg=$(sed -E 's/^[[:space:]]+|[[:space:]]+$//g' <<< "$pkg")
desc=$(sed -E 's/^[[:space:]]+|[[:space:]]+$//g' <<< "$desc")

[[ -n "$pkg" ]] || {
  echo "Could not parse a package name." >&2
  exit 1
}

gum style --bold --foreground 212 --border double --border-foreground 212 \
  --padding "1 4" --margin "1 0 0 0" "$(tr '[:lower:]' '[:upper:]' <<< "$pkg")"
[[ -n "$desc" ]] && gum style --italic --foreground 245 --margin "0 2 1 2" --width 70 "$desc"

choice=$(gum choose --cursor="-> " --cursor.foreground=212 "Okay" "Try") || exit 0
[[ "$choice" == "Try" ]] || exit 0

# nix-shell overwrites $SHELL, so fall back to the login shell from passwd
user_shell="$SHELL"
if [[ "$user_shell" == /nix/store/*-bash-interactive-*/bin/bash ]]; then
  login_shell=$(getent passwd "$(id -un)" | cut -d: -f7)
  [[ -x "$login_shell" ]] && user_shell="$login_shell"
fi
[[ -x "$user_shell" ]] || user_shell="$(command -v bash)"

#if command -v cached-nix-shell >/dev/null 2>&1; then
#  runner=cached-nix-shell
#else
#  runner=nix-shell
#fi
runner=$(gum choose --cursor="-> " --cursor.foreground=212 "cached-nix-shell" "nix-shell") || exit 0

# Drop the outer nix-shell's temp dir, which is deleted when it exits
unset TMPDIR TMP TEMP TEMPDIR NIX_BUILD_TOP

gum style --foreground 212 "Starting $user_shell with $pkg via $runner ..."
exec "$runner" -p "$pkg" --run "$user_shell" < /dev/tty

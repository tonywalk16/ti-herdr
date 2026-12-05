#!/bin/sh
# 把「要連進來的那台」的公鑰加進這台的 authorized_keys（不需要 sudo）。
#   sh remote/add-client-key.sh "ssh-ed25519 AAAA... 備註"
set -eu
KEY="${1:-}"
case "$KEY" in
  ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-nistp*\ *|sk-ssh-ed25519@openssh.com\ *) ;;
  *) echo "這不像一把公鑰（應該是 ssh-ed25519 AAAA… 開頭的一整行）。注意：要的是 .pub 檔的內容，不是私鑰。"; exit 1 ;;
esac
[ "$(printf '%s\n' "$KEY" | wc -l | tr -d ' ')" = 1 ] || { echo "只能一行"; exit 1; }
mkdir -p "$HOME/.ssh"; chmod 700 "$HOME/.ssh"
AK="$HOME/.ssh/authorized_keys"; touch "$AK"; chmod 600 "$AK"
if grep -qF -- "$KEY" "$AK"; then echo "這把公鑰已經在了"; else printf '%s\n' "$KEY" >> "$AK"; echo "已加入（共 $(wc -l < "$AK" | tr -d ' ') 把）"; fi

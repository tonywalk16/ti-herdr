#!/bin/sh
# 讓這台 Mac 能從你的 Tailscale 網路（tailnet）用 SSH 連進來，並且只有：
#   - 來源在 tailnet 網段（100.64.0.0/10）——區網、網際網路的連線一律拒絕
#   - 只有你這個帳號
#   - 只能用金鑰（密碼與 keyboard-interactive 全關）
# 需要 sudo（macOS 開 Remote Login 一定要管理員）：
#   sudo sh remote/enable-remote-ssh.sh          開啟
#   sudo sh remote/enable-remote-ssh.sh --off    關閉並移除設定
# 之後到「要連進來的那台」把公鑰加進這台：sh remote/add-client-key.sh "<公鑰那一整行>"（不需要 sudo）
set -eu
[ "$(id -u)" = 0 ] || { echo "請用 sudo 執行：sudo sh $0 ${1:-}"; exit 1; }
U="${SUDO_USER:-}"
[ -n "$U" ] && [ "$U" != root ] || { echo "找不到原本的使用者（SUDO_USER），請用 sudo 從你的帳號執行"; exit 1; }
CONF=/etc/ssh/sshd_config.d/050-herdr-remote.conf   # 檔名 050 排在 macOS 的 100-macos.conf 前面；sshd 取先出現的值

if [ "${1:-}" = "--off" ]; then
  rm -f "$CONF"
  systemsetup -setremotelogin off 2>&1 || echo "systemsetup 失敗：請到 系統設定 > 一般 > 共享 > 遠端登入 手動關閉"
  echo "已移除 $CONF 並嘗試關閉 Remote Login"; exit 0
fi

cat > "$CONF" <<CONFEOF
# Herdr 遠端：只允許 tailnet 內的來源、只用金鑰（由 remote/enable-remote-ssh.sh 產生）
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
AllowUsers $U@100.64.0.0/10
CONFEOF
chmod 644 "$CONF"
# 全新的 macOS 還沒有主機金鑰（第一次啟動 sshd 才會產生），sshd -t 會因此失敗。-A 只補缺的，已有的不動。
/usr/bin/ssh-keygen -A
/usr/sbin/sshd -t || { echo "sshd 設定檢查失敗，已移除我加的設定"; rm -f "$CONF"; exit 1; }

if systemsetup -setremotelogin on 2>/dev/null; then
  echo "已開啟 Remote Login"
else
  echo "systemsetup 沒有權限（需要給終端機「完整磁碟取用權」）。請手動：系統設定 > 一般 > 共享 > 遠端登入 打開。設定檔已就位，打開後立即生效。"
fi
echo
echo "已設定：只有 ${U}、只從 100.64.0.0/10（tailnet）、只用金鑰可以連。"
echo "還沒有任何金鑰可以登入：到要連進來的那台執行  cat ~/.ssh/id_ed25519.pub  ，再回這台跑："
echo "  sh remote/add-client-key.sh \"<那一整行>\""
echo "連線：ssh ${U}@ti-air（或 ssh $U@\$(tailscale ip -4 在這台的結果)）"

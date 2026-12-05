#!/bin/sh
# 把專案內容安裝到實際位置。專案是原始碼，~/.config 和 ~/.local 底下只是副本。
#   sh install.sh            安裝 hook 腳本與 decisions mod（不碰 settings.json）
#   sh install.sh --layout   另外把版面檔（左側欄頁籤）裝到 ~/.config/herdr-app/layouts/（會先備份舊的）
#   sh install.sh --hooks    再把 hook 接上 ~/.claude/settings.json（會先備份）
#   sh install.sh --unhook   把我們接上的 hook 移除（還原）
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
SHARE="$HOME/.local/share/herdr-decisions"
MOD="$HOME/.config/herdr-app/mods/decisions"
TS=$(date +%Y%m%d-%H%M%S)

mkdir -p "$SHARE" "$HOME/.local/state/herdr-decisions/pending"
install -m 755 "$HERE/decisions/hook/record.py" "$SHARE/record.py"
install -m 755 "$HERE/decisions/hook/clear.sh" "$SHARE/clear.sh"

if ! cmp -s "$HERE/decisions/mod/main.js" "$MOD/main.js"; then
  [ -f "$MOD/main.js" ] && cp "$MOD/main.js" "$SHARE/main.js.bak-$TS"
  install -m 644 "$HERE/decisions/mod/main.js" "$MOD/main.js"
  echo "已更新 mod（舊版備份在 ${SHARE}/main.js.bak-${TS}）"
else
  echo "mod 已是最新"
fi
herdr-app check "$MOD"

# 左側欄頁籤列 mod（空間 / 待決策 / Files / Changes，待決策旁顯示題數）
TABS="$HOME/.config/herdr-app/mods/sidebar-tabs"
mkdir -p "$TABS"
install -m 644 "$HERE/sidebar/mod/main.js" "$TABS/main.js"
install -m 644 "$HERE/sidebar/mod/mod.json" "$TABS/mod.json"
herdr-app check "$TABS"

# 窄條裡 ≡ 按鈕跳出的選單（選頁籤、勾選「移上去時暫時展開」）
MENU="$HOME/.config/herdr-app/mods/sidebar-menu"
mkdir -p "$MENU"
install -m 644 "$HERE/sidebar/menu/main.js" "$MENU/main.js"
install -m 644 "$HERE/sidebar/menu/mod.json" "$MENU/mod.json"
herdr-app check "$MENU"

# 新增空間視窗（推薦資料夾、批量勾選）；Spaces 標題列的 ＋ 由 spaces-custom（patches/rail.py 的補丁）改成開它
SPACEADD="$HOME/.config/herdr-app/mods/space-add"
mkdir -p "$SPACEADD"
install -m 644 "$HERE/sidebar/space-add/main.js" "$SPACEADD/main.js"
install -m 644 "$HERE/sidebar/space-add/mod.json" "$SPACEADD/mod.json"
herdr-app check "$SPACEADD"

# 終端機右鍵選單（多了複製 session 名稱／ID）；要啟用還需要版面檔的 terminal_menu 欄位（--layout）
TMENU="$HOME/.config/herdr-app/mods/terminal-menu"
mkdir -p "$TMENU"
install -m 644 "$HERE/terminal-menu/main.js" "$TMENU/main.js"
install -m 644 "$HERE/terminal-menu/mod.json" "$TMENU/mod.json"
herdr-app check "$TMENU"

# 簡單瀏覽器：網址列視窗＋接手終端機的 http(s) 連結，畫面由 Chromium／Google Chrome 顯示（Herdr 沒有內嵌網頁檢視）
BROWSER="$HOME/.config/herdr-app/mods/browser"
mkdir -p "$BROWSER"
for f in main.js link.js mod.json; do install -m 644 "$HERE/browser/$f" "$BROWSER/$f"; done
mkdir -p "$SHARE/browser"
install -m 755 "$HERE/browser/open-chrome.sh" "$SHARE/browser/open-chrome.sh"   # 開 Chrome 並擺到螢幕一側（main.js、link.js 共用）
herdr-app check "$BROWSER"

# 瀏覽器 tab（原型）：mod ＋ 後端（start.sh 啟動 headless Chromium／Chrome 與 cdp.mjs）
BTAB="$HOME/.config/herdr-app/mods/browser-tab"
mkdir -p "$BTAB" "$SHARE/browser"
for f in main.js mod.json; do install -m 644 "$HERE/browser/tab/$f" "$BTAB/$f"; done
install -m 644 "$HERE/browser/helper/cdp.mjs" "$SHARE/browser/cdp.mjs"
install -m 755 "$HERE/browser/helper/start.sh" "$SHARE/browser/start.sh"
herdr-app check "$BTAB"

# 頂部 space 列版版面：新增的檔案（不動現有版面），用 ctrl-shift-l 或指令面板切換；已經有就先備份
TOPL="$HOME/.config/herdr-app/layouts/main-decisions-top.json"
[ -f "$TOPL" ] && ! cmp -s "$TOPL" "$HERE/layouts/main-decisions-top.json" && cp "$TOPL" "$SHARE/layout-main-decisions-top.json.bak-$TS"
install -m 644 "$HERE/layouts/main-decisions-top.json" "$TOPL"

# 版面檔：只在明確加 --layout 時才覆蓋（會動到整個視窗的配置，先備份）
if [ "${1:-}" = "--layout" ]; then
  LAYOUT="$HOME/.config/herdr-app/layouts/main-decisions.json"
  [ -f "$LAYOUT" ] && cp "$LAYOUT" "$SHARE/layout-main-decisions.json.bak-$TS"
  install -m 644 "$HERE/layouts/main-decisions.json" "$LAYOUT"
  echo "已安裝版面（舊版備份在 ${SHARE}/layout-main-decisions.json.bak-${TS}）"
fi

# 全部 Tab：所有空間的所有 tab 一張清單（cmd-j 開啟；cmd-p 仍是 Herdr 原本的 picker）
OVERVIEW="$HOME/.config/herdr-app/mods/tab-overview"
mkdir -p "$OVERVIEW"
install -m 644 "$HERE/overview/main.js" "$OVERVIEW/main.js"
install -m 644 "$HERE/overview/mod.json" "$OVERVIEW/mod.json"
herdr-app check "$OVERVIEW"

# 主題檔（只放進 themes/；全域套用寫在 settings.json 的 theme，見 README）
mkdir -p "$HOME/.config/herdr-app/themes"
install -m 644 "$HERE/themes/orca-dark.json" "$HOME/.config/herdr-app/themes/orca-dark.json"

case "${1:-}" in
  --hooks)  python3 -I "$HERE/decisions/hook/wire_hooks.py" --apply ;;
  --unhook) python3 -I "$HERE/decisions/hook/wire_hooks.py" --remove ;;
  *)
    if grep -q herdr-decisions "$HOME/.claude/settings.json" 2>/dev/null; then
      echo "hook 已接上（要還原：sh install.sh --unhook）"
    else
      echo "hook 尚未接上。先預覽：python3 -I $HERE/decisions/hook/wire_hooks.py ；確認後：sh install.sh --hooks"
    fi ;;
esac

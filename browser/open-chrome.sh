#!/bin/sh
# 用 Chromium／Google Chrome 開網址，並（可選）把它的視窗擺到螢幕一側，跟 Herdr 並排。
# 用法：open-chrome.sh <url> [side: right|left|none] [ratio: 0.45] [top: 30]
#   side=none：只是開網址（用 Chrome 目前的視窗）
#   side=right/left：用一個「並排專用」Chrome 視窗（第一次建立並擺位置，記住它的 id）；之後的網址都在這個視窗開新分頁，
#                    不會動到你原本正在用的 Chrome 視窗。視窗被你關掉了就重新建立。
#   ratio：視窗佔螢幕寬度的比例；top：距螢幕上緣多少（避開選單列，有瀏海的機型調大）。只處理主螢幕。
# 擺位置用 Chrome 自己的 AppleScript 介面，不需要輔助使用權限；第一次會跳出「允許控制 Chrome」的系統提示。
# osascript 失敗（沒給權限等）就退回普通的 open，網址一定會開。
URL=$1; SIDE=${2:-none}; RATIO=${3:-0.45}; TOP=${4:-30}
STATE="$HOME/.local/state/herdr-browser"; mkdir -p "$STATE"

APP=
for a in "Chromium" "Google Chrome"; do
  [ -d "/Applications/$a.app" ] && APP=$a && break
done
[ -n "$APP" ] || exec open "$URL"
[ "$SIDE" = right ] || [ "$SIDE" = left ] || exec open -a "$APP" "$URL"

ID=$(cat "$STATE/dock-window-id" 2>/dev/null || echo 0)
NEW=$(osascript - "$APP" "$URL" "$SIDE" "$RATIO" "$TOP" "$ID" <<'AS' 2>/dev/null
on run argv
  set appName to item 1 of argv
  set theURL to item 2 of argv
  set theSide to item 3 of argv
  set ratio to (item 4 of argv) as real
  set topY to (item 5 of argv) as integer
  set dockId to (item 6 of argv) as integer
  tell application "Finder" to set sb to bounds of window of desktop
  set sw to item 3 of sb
  set sh to item 4 of sb
  if theSide is "right" then
    set x1 to (sw * (1 - ratio)) as integer
    set x2 to sw
  else
    set x1 to 0
    set x2 to (sw * ratio) as integer
  end if
  using terms from application "Google Chrome"   -- 應用程式名稱是變數（可能是 Chromium），要告訴 AppleScript 用 Chrome 的術語編譯
   tell application appName
    activate
    set w to missing value
    if dockId is not 0 then
      try
        set w to (first window whose id is dockId)
      end try
    end if
    if w is missing value then
      set w to make new window
      set bounds of w to {x1, topY, x2, sh}
      set URL of active tab of w to theURL
    else
      tell w to make new tab with properties {URL:theURL}
      set index of w to 1
    end if
    return id of w
   end tell
  end using terms from
end run
AS
)
case "$NEW" in
  ''|*[!0-9]*) exec open -a "$APP" "$URL" ;;   # 沒拿到視窗 id（沒給權限、Chrome 不回應）：退回普通開法
  *) echo "$NEW" > "$STATE/dock-window-id" ;;
esac

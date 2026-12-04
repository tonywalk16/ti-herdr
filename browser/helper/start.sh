#!/bin/sh
# 確保瀏覽器 tab 的後端在跑：headless Chromium／Chrome（獨立 profile，不碰平常的 Chrome）＋ cdp.mjs。已經在跑就什麼都不做。
# 用法：start.sh   （埠號：CDP 9333、helper 9334；可用環境變數 HB_CDP / HB_HTTP 改）
CDP=${HB_CDP:-9333}; HTTP=${HB_HTTP:-9334}
HERE=$(cd "$(dirname "$0")" && pwd)
STATE="$HOME/.local/state/herdr-browser"
FRAMES="$HOME/.config/herdr-app/browser-frames"
mkdir -p "$STATE"

if curl -sf "http://127.0.0.1:$HTTP/ping" >/dev/null 2>&1; then echo running; exit 0; fi

# 同時間只讓一個 start.sh 在啟動：多個瀏覽器 tab 一起開、或斷線重連時會同時呼叫，重複啟動會讓後端互相干擾
LOCK="$STATE/start.lock"
i=0
until mkdir "$LOCK" 2>/dev/null; do
  sleep 0.2; i=$((i + 1))
  [ $i -gt 75 ] && break   # 鎖卡住（上次被強制結束）超過 15 秒就不等了
done
trap 'rmdir "$LOCK" 2>/dev/null' EXIT
if curl -sf "http://127.0.0.1:$HTTP/ping" >/dev/null 2>&1; then echo running; exit 0; fi   # 等鎖的時候別人已經啟動好了

APP=
for a in "Chromium" "Google Chrome"; do
  [ -x "/Applications/$a.app/Contents/MacOS/$a" ] && APP="/Applications/$a.app/Contents/MacOS/$a" && break
done
[ -n "$APP" ] || { echo "no-browser"; exit 1; }

if ! curl -sf "http://127.0.0.1:$CDP/json/version" >/dev/null 2>&1; then
  nohup "$APP" --headless=new --remote-debugging-port="$CDP" --user-data-dir="$STATE/profile" \
    --no-first-run --no-default-browser-check --window-size=1000,700 about:blank \
    >"$STATE/chrome.log" 2>&1 </dev/null &
fi
NODE=$(command -v node) || { echo "no-node"; exit 1; }
nohup "$NODE" "$HERE/cdp.mjs" "$CDP" "$HTTP" "$FRAMES" >"$STATE/helper.log" 2>&1 </dev/null &

i=0
while [ $i -lt 40 ]; do
  curl -sf "http://127.0.0.1:$HTTP/ping" >/dev/null 2>&1 && { echo started; exit 0; }
  sleep 0.25; i=$((i + 1))
done
echo "timeout"; exit 1

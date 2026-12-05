#!/bin/sh
# 守護（由 LaunchAgent 在登入、每 5 分鐘、mod／版面檔變動時執行）：
#   1. synth.py：原廠 mod 有變就把上游改動併進我們的「<名稱>-custom」副本（見 patches/synth.py）；有新的原廠內容就寫摘要
#   2. 只在有事時通知：merged 已併入上游／conflict 衝突要人處理／fail 失敗／digest 原廠版面或新 mod 有變；同一個狀態只通知一次
#   3. 把不要的出廠版面（win98）移到 disabled-layouts/，讓 ctrl-shift-l 不會輪到它（沒有刪除；Herdr 更新放回來就再移開）
# launchd 讀不到 ~/Documents，所以用的是 ~/.local/share/herdr-decisions/ 的副本（patches/install-guard.sh 安裝）。
SHARE="$HOME/.local/share/herdr-decisions"
STATE="$HOME/.local/state/herdr-decisions"
LAYOUTS="$HOME/.config/herdr-app/layouts"
DISABLED="$SHARE/disabled-layouts"
mkdir -p "$STATE" "$DISABLED"
LOG="$STATE/ensure.log"
LAST="$STATE/ensure.last"

notify() {
  /usr/bin/osascript -e "display notification \"$1\" with title \"Herdr 客製守護\"" >/dev/null 2>&1 || true
}
log() { printf '%s %s\n' "$(date '+%F %T')" "$1" >> "$LOG"; }

[ -f "$HOME/.config/herdr-app/mods/spaces/main.js" ] || exit 0

out=$(/usr/bin/python3 -I "$SHARE/synth.py" 2>&1); rc=$?
# 有事的行（created/ok 不算）
events=$(printf '%s\n' "$out" | grep -E ' (merged|conflict|fail|digest) ' || true)
[ $rc -ne 0 ] && events="${events}
synth.py 異常結束($rc)：$(printf '%s' "$out" | tail -2 | tr '\n' ' ')"
sig=$(printf '%s' "$events" | /usr/bin/shasum | cut -c1-12)

if [ -z "$(printf '%s' "$events" | tr -d '[:space:]')" ]; then
  printf '' > "$LAST"
elif [ "$sig" != "$(cat "$LAST" 2>/dev/null)" ]; then
  log "$(printf '%s' "$events" | tr '\n' '|')"
  if   printf '%s' "$events" | grep -q ' conflict '; then notify "原廠 mod 更新與我們的修改衝突，副本沒動，要人工處理。看 $LOG"
  elif printf '%s' "$events" | grep -q -E ' fail |異常結束'; then notify "客製副本同步失敗（副本沒動或已退回），看 $LOG"
  elif printf '%s' "$events" | grep -q ' merged '; then notify "Herdr 更新了內建 mod，已自動併進我們的副本。"
  elif printf '%s' "$events" | grep -q ' digest '; then notify "Herdr 有新內容（版面／新 mod／版本），摘要在 ~/.local/share/herdr-decisions/upstream-digest/"
  fi
  printf '%s' "$sig" > "$LAST"
fi

for n in win98; do
  if [ -f "$LAYOUTS/$n.json" ]; then
    mv "$LAYOUTS/$n.json" "$DISABLED/$n.json.$(date +%Y%m%d-%H%M%S)"
    log "已移開版面 $n"
  fi
done
exit 0

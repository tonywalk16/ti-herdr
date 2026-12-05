#!/bin/sh
# 安裝／移除「客製守護」LaunchAgent（見 ensure.sh、synth.py）。
#   sh patches/install-guard.sh            安裝並載入
#   sh patches/install-guard.sh --remove   卸載並刪除 plist
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
SHARE="$HOME/.local/share/herdr-decisions"
LABEL="local.herdr.ensure-patches"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UIDN=$(id -u)

if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "已卸載 ${LABEL}"
  exit 0
fi

mkdir -p "$SHARE" "$HOME/.local/state/herdr-decisions"
install -m 755 "$HERE/ensure.sh" "$SHARE/ensure-patches.sh"
install -m 644 "$HERE/rail.py" "$SHARE/rail.py"
install -m 644 "$HERE/synth.py" "$SHARE/synth.py"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/bin/sh</string><string>$SHARE/ensure-patches.sh</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>300</integer>
  <key>WatchPaths</key>
  <array>
    <string>$HOME/.config/herdr-app/mods/spaces/main.js</string>
    <string>$HOME/.config/herdr-app/mods/tabs/main.js</string>
    <string>$HOME/.config/herdr-app/layouts</string>
  </array>
  <key>ThrottleInterval</key><integer>20</integer>
  <key>StandardErrorPath</key><string>$HOME/.local/state/herdr-decisions/ensure.err</string>
</dict>
</plist>
PL
launchctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UIDN" "$PLIST"
echo "已安裝並載入 ${LABEL}（開機／每 5 分鐘／mod 或版面檔變動時執行；紀錄：~/.local/state/herdr-decisions/ensure.log）"

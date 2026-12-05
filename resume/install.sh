#!/bin/sh
# 安裝／移除「重開機後接回 Claude 對話」。
#   sh resume/install.sh            安裝 track.py／restore.py 到 ~/.local/share/herdr-decisions/resume/，並載入 LaunchAgent
#   sh resume/install.sh --remove   卸載 LaunchAgent（紀錄與腳本保留；record.py 找不到 track.py 就自動略過）
# track.py 由 decisions/hook/record.py 呼叫（要先 sh install.sh 把新版 record.py 裝好）。
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
SHARE="$HOME/.local/share/herdr-decisions"
LABEL="local.herdr.resume-sessions"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UIDN=$(id -u)
if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "已卸載 ${LABEL}"; exit 0
fi
mkdir -p "$SHARE/resume" "$HOME/.local/state/herdr-resume"
install -m 644 "$HERE/track.py" "$SHARE/resume/track.py"
install -m 644 "$HERE/restore.py" "$SHARE/resume/restore.py"
install -m 755 "$HERE/../decisions/hook/record.py" "$SHARE/record.py"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/usr/bin/python3</string><string>-I</string><string>$SHARE/resume/restore.py</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>60</integer>
  <key>StandardErrorPath</key><string>$HOME/.local/state/herdr-resume/restore.err</string>
</dict>
</plist>
PL
launchctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UIDN" "$PLIST"
echo "已安裝並載入 ${LABEL}（登入時、之後每 60 秒檢查；紀錄 ~/.local/state/herdr-resume/restore.log）"

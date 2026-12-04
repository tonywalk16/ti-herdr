#!/bin/sh
# Herdr 待決策收件匣：工具已經完成（PostToolUse / PostToolUseFailure）→ 選擇題與授權請求一定已經被處理，移除它們。
# 文字提問（text）不在這裡移除，要由使用者在面板上明確表態。
# stdin 是 hook 的 JSON；只取 session_id，很輕，因為每次工具呼叫後都會跑。永遠 exit 0、不輸出。
id=$(grep -o '"session_id": *"[^"]*"' | head -1 | sed 's/.*: *"\(.*\)"$/\1/')
case "$id" in
  ""|*[!A-Za-z0-9_-]*) exit 0 ;;
esac
D="$HOME/.local/state/herdr-decisions/pending"
rm -f "$D/${id}__ask-"*.json "$D/${id}__perm-"*.json 2>/dev/null
exit 0

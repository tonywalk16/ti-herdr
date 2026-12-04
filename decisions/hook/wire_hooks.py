#!/usr/bin/env python3
"""把「待決策收件匣」的 hook 加進 ~/.claude/settings.json。

只新增、不動既有的 hook（例如 Orca 的）。判斷「是不是我們的」靠 command 裡有 herdr-decisions。
  無參數     只印出計畫，不寫入
  --apply    先備份 settings.json，再寫入（已經加過就跳過，可重複執行）
  --remove   把我們加的 hook 全部移除（其他 hook 不動）
注意：寫回時會用 2 格縮排重新輸出整份 JSON，內容不變，但排版可能和原本不同；備份在同資料夾。
"""
import json, os, shutil, sys, time

SETTINGS = os.path.expanduser("~/.claude/settings.json")
D = '$HOME/.local/share/herdr-decisions'
REC = f'python3 -I "{D}/record.py"'   # 記錄問題
CLR = f'sh "{D}/clear.sh"'            # 使用者已回應 → 移除
MARK = "herdr-decisions"

PLAN = [
    ("PreToolUse", "AskUserQuestion", REC),
    ("PermissionRequest", "*", REC),
    ("Stop", "*", REC),
    ("UserPromptSubmit", "*", REC),   # 清掉選擇題/授權；文字提問只標記「你之後又輸入過」
    ("PostToolUse", "*", CLR),        # 工具完成 → 選擇題/授權一定已處理
    ("PostToolUseFailure", "*", CLR),
    ("SessionEnd", "*", REC),         # session 結束 → 整個 session 的紀錄清掉
]


def ours(group):
    return any(MARK in (h.get("command") or "") for h in group.get("hooks", []))


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "--plan"
    with open(SETTINGS, encoding="utf-8") as f:
        d = json.load(f)
    hooks = d.setdefault("hooks", {})
    changes = []

    if mode == "--remove":
        for ev, groups in list(hooks.items()):
            keep = [g for g in groups if not ours(g)]
            if len(keep) != len(groups):
                changes.append(f"移除 {ev}：{len(groups) - len(keep)} 組")
                hooks[ev] = keep
    else:
        for ev, matcher, cmd in PLAN:
            groups = hooks.setdefault(ev, [])
            if any(ours(g) and g.get("matcher", "*") == matcher for g in groups):
                changes.append(f"略過 {ev}（{matcher}）：已經有了")
                continue
            groups.append({"matcher": matcher, "hooks": [{"type": "command", "command": cmd, "timeout": 10}]})
            changes.append(f"新增 {ev}（{matcher}）")

    print("\n".join(changes) or "沒有需要變更的項目")
    if mode not in ("--apply", "--remove"):
        print("\n以上只是預覽，沒有寫入。確認後加 --apply。")
        return
    backup = f"{SETTINGS}.bak-herdr-decisions-{time.strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(SETTINGS, backup)
    tmp = SETTINGS + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, SETTINGS)
    print(f"\n已寫入。備份：{backup}")


main()

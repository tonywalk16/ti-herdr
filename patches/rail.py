#!/usr/bin/env python3
"""窄條（側欄收起來）時，補 Herdr 內建 mod 的兩個地方。內建 mod 會在 Herdr 更新時被換回原版，蓋掉的話再執行一次即可。

  python3 -I patches/rail.py            套用（已經套用過就跳過；找不到要改的地方就報錯、不寫任何東西）
  python3 -I patches/rail.py --revert   還原成套用前的備份

改的內容：
  spaces/main.js  窄條裡的空間格子（只顯示編號）加滑鼠提示：空間名稱
  workspace-chrome/main.js  展開時最上面那一列（Herdr、搜尋、收合）加一個 ≡，開啟和窄條一樣的選單
  agents/main.js  窄條裡的 agent 格子加滑鼠提示：「空間 · 標題」，和展開時那一列的文字一致
                  拿掉窄條最下面的 »（展開鈕改放在最上面，見 sidebar/mod）
備份放在 ~/.local/share/herdr-decisions/builtin-backup/。
"""
import os, shutil, sys

MODS = os.path.expanduser("~/.config/herdr-app/mods")
BACK = os.path.expanduser("~/.local/share/herdr-decisions/builtin-backup")


def cut(text, start, end, repl):
    """把 start 到 end（含）之間換成 repl；各只能出現一次。"""
    if text.count(start) != 1:
        raise ValueError(f"找不到唯一的起點：{start[:40]!r}")
    i = text.index(start)
    j = text.index(end, i)
    return text[:i] + repl + text[j + len(end):]


def p_spaces(t):
    old = "      .id(`space-${w.id}`)\n      .relative()\n      .w(RAIL_CELL)"
    new = "      .id(`space-${w.id}`)\n      .tooltip(w.name)\n      .relative()\n      .w(RAIL_CELL)"
    if new not in t:
        if t.count(old) != 1:
            raise ValueError("spaces：找不到窄條格子")
        t = t.replace(old, new)
    # Spaces 標題列的 ＋：原本直接用目前資料夾開空間，改成開「新增空間」視窗（推薦資料夾、批量勾選）
    o2 = '.on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg")'
    n2 = '.on_click(() => openOverlay({ mod: "space-add", kind: "dialog", width: 600 })).child(svg("mods/workspace-chrome/plus.svg")'
    if n2 not in t:
        if t.count(o2) != 1:
            raise ValueError("spaces：找不到 ＋ 按鈕")
        t = t.replace(o2, n2)
    return t


def p_agents(t):
    old = "        return h_flex()\n          .id(`ag-${a.address}`)\n          .h(26)\n          .mx(6)"
    new = ("        return h_flex()\n          .id(`ag-${a.address}`)\n"
           "          .tooltip(`${a.space_name}${detail.get(a.address) ? \" \\u00b7 \" + detail.get(a.address) : \"\"}`)\n"
           "          .h(26)\n          .mx(6)")
    if new not in t:
        if t.count(old) != 1:
            raise ValueError("agents：找不到窄條格子")
        t = t.replace(old, new)
    start = "      .when(collapsed, (el) =>\n        el.child(\n          h_flex()\n            .h(28)"
    end = '                .child("»"),\n            ),\n        ),\n      );'
    if start in t:
        t = cut(t, start, end, "      ;")
    return t


def p_chrome(t):
    imp_old = 'import { theme, run, props, window, shared, setShared, updates, layout } from "herdr";'
    imp_new = 'import { theme, run, props, window, shared, setShared, updates, layout, openOverlay } from "herdr";'
    if imp_new not in t:
        if t.count(imp_old) != 1:
            raise ValueError("workspace-chrome：找不到 import 行")
        t = t.replace(imp_old, imp_new)
    anchor = '      // On the macOS rail the traffic lights fill the row; the agents list\'s » unfolds it.\n'
    menu = ('      .when(!collapsed, el => el.child(this.button("sidebar-menu", div().text_size(16).child("\u2261"), '
            '() => openOverlay({ mod: "sidebar-menu", kind: "popup", width: 190, height: 280 }))))\n')   # 280 要和 sidebar/mod 的 MENU_HEIGHT 一致
    if menu not in t:
        if t.count(anchor) != 1:
            raise ValueError("workspace-chrome：找不到頂端列的位置")
        t = t.replace(anchor, menu + anchor)
    return t


PATCHES = {"spaces": p_spaces, "agents": p_agents, "workspace-chrome": p_chrome}


def main():
    revert = "--revert" in sys.argv
    os.makedirs(BACK, exist_ok=True)
    out = {}
    for name, fn in PATCHES.items():
        path = os.path.join(MODS, name, "main.js")
        bak = os.path.join(BACK, f"{name}-main.js.orig")
        if revert:
            if os.path.exists(bak):
                out[name] = open(bak, encoding="utf-8").read()
            continue
        out[name] = fn(open(path, encoding="utf-8").read())
    for name, text in out.items():
        path = os.path.join(MODS, name, "main.js")
        bak = os.path.join(BACK, f"{name}-main.js.orig")
        if not revert and not os.path.exists(bak):
            shutil.copy2(path, bak)
        if open(path, encoding="utf-8").read() != text:
            with open(path, "w", encoding="utf-8") as f:   # 原地寫入，熱重載才會觸發
                f.write(text)
            print(("已還原 " if revert else "已套用 ") + name)
        else:
            print(f"{name}：沒有變化")


main()

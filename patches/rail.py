#!/usr/bin/env python3
"""窄條（側欄收起來）時，補 Herdr 內建 mod 的兩個地方。內建 mod 會在 Herdr 更新時被換回原版，蓋掉的話再執行一次即可。

  python3 -I patches/rail.py            套用（已經套用過就跳過；找不到要改的地方就報錯、不寫任何東西）
  python3 -I patches/rail.py --revert   還原成套用前的備份

改的內容：
  spaces/main.js  窄條裡的空間格子（只顯示編號）加滑鼠提示：空間名稱
                  空間依 repo 的上一層資料夾分組：組標題可折疊、右鍵改別名、拖曳排序；組內按字母排（檔案裡 ALPHA 可關）；版面裡有 spacebar 節點（layouts/main-decisions-top.json）時畫成頂部橫向分頁列（沒有 sidebar 節點時左邊多留 76px 給視窗按鈕，＋固定在最前面）
  workspace-chrome/main.js  展開時最上面那一列（Herdr、搜尋、收合）加一個 ≡，開啟和窄條一樣的選單
  agents/main.js  窄條裡的 agent 格子加滑鼠提示：「空間 · 標題」，和展開時那一列的文字一致
                  拿掉窄條最下面的 »（展開鈕改放在最上面，見 sidebar/mod）
  tabs/main.js    版面有 tools 節點（頂部工具列版面）時，不畫自己的「＋」（改放在工具區最右邊）
  new-menu/main.js  右上 ＋ 選單的 New space 下面加一列「Browser…」，開瀏覽器入口視窗（browser mod）；選單高度多 31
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
    return p_repo_groups(t)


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
            '() => openOverlay({ mod: "sidebar-menu", kind: "popup", width: 190, height: 311 }))))\n')   # 311 要和 sidebar/mod 的 MENU_HEIGHT 一致
    old_menu = menu.replace("height: 311", "height: 280")   # 舊版補丁（少一個動作）升級
    if old_menu in t:
        t = t.replace(old_menu, menu)
    if menu not in t:
        if t.count(anchor) != 1:
            raise ValueError("workspace-chrome：找不到頂端列的位置")
        t = t.replace(anchor, menu + anchor)
    return t


PATCHES = {"spaces": p_spaces, "agents": p_agents, "workspace-chrome": p_chrome}


def p_new_menu(t):
    # 「Browser…」開瀏覽器入口視窗（browser mod）：本機位址自動開內嵌分頁，其他用 Chrome，不是網址就搜尋
    row = ('      .child(this.row("browser", div().w(14).child("\\u25ce"), "Browser\\u2026", '
           '() => openOverlay({ mod: "browser", kind: "dialog", width: 560 }), ""));\n')
    tab_row = ('      .child(this.row("browser", div().w(14).child("\\u25ce"), "Browser\\u2026", '
               '() => { const id = Math.random().toString(36).slice(2, 10); run("tab.new", { space: space?.id, mod: "browser-tab", name: "bt-" + id, props: { id } }); }, ""));\n')   # 上一版（直接開內嵌分頁）升級
    if tab_row in t:
        return t.replace(tab_row, row)
    if 'this.row("browser"' in t:
        return t
    tail = '"", Boolean(space)));\n  }\n}'
    if t.count(tail) != 1 or t.count("167 +") != 1:
        raise ValueError("new-menu：找不到選單結尾或高度")
    t = t.replace(tail, '"", Boolean(space)))\n' + row.rstrip("\n") + "\n  }\n}")
    return t.replace("167 +", "198 +")


PATCHES["new-menu"] = p_new_menu


def p_repo_groups(t):
    """spaces：空間依「repo 的上一層資料夾」分組，組有標題（可折疊、右鍵改別名、拖曳排序）；組內按字母排。"""
    if "// repo-groups" in t:
        return t

    def sub(old, new, what):
        nonlocal t
        if t.count(old) != 1:
            raise ValueError(f"spaces：找不到 {what}")
        t = t.replace(old, new)

    sub('import { v_flex, h_flex, ScrollHandle } from "gpui-base";',
        'import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";', "gpui-base import")
    sub("watchFolder, window, layout } from \"herdr\";", "watchFolder, window, layout, settings } from \"herdr\";", "herdr import")
    sub("const RAIL_CELL = 32;\n",
        "const RAIL_CELL = 32;\n// repo-groups: true: units inside a group go in alphabetical order (a drag of a space is put back); false: keep their order.\nconst ALPHA = true;\n",
        "RAIL_CELL")
    init_old = '    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }\n'
    init_new = init_old + """    // repo-groups state: the groups last drawn, a header being dragged or renamed, folded groups
    this.groups = new Map();
    this.groupList = [];
    this.pressedGroup = null;
    this.overGroup = null;
    this.editing = null;
    this.editHandle = cx.focus_handle();
    this.barScroll = ScrollHandle.new(); // the top bar's position (a layout with a "spacebar" block)
    try { this.groupFolded = new Set(JSON.parse(localStorage.getItem("groups.folded") ?? "[]")); } catch { this.groupFolded = new Set(); }
"""
    sub(init_old, init_new, "machines.folded")

    # ordered(): units under groups
    start = "    const out = [];\n    const placed = new Set();"
    end = '      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));\n    }\n'
    new = """    // repo-groups: a unit (a repo with its worktrees, or a space outside git) goes under a group named after the
    // folder above the repo; a folder holding fewer than two units goes under "其他", last. Groups follow the
    // saved order (a drag), else alphabetical; units and a repo's spaces alphabetical inside a group.
    const dirname = (p) => p.replace(/\\/+$/, "").split("/").slice(0, -1).join("/") || "/";
    const topOf = (g) => {
      const c = JSON.parse(g.repo)[1];
      return c.endsWith("/.git") ? c.slice(0, -5) : base(c) === ".bare" ? dirname(c) : c;
    };
    const byName = (a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: "base", numeric: true });
    const units = [];
    const seen = new Set();
    for (const r of list) {
      if (nested(r)) continue;
      if (r.g && seen.has(r.g.repo)) continue;
      if (r.g) seen.add(r.g.repo);
      units.push({
        machine: r.w.machine ?? null,
        parent: dirname(r.g ? topOf(r.g) : place(r.w, ps)),
        key: r.g ? r.g.name : r.w.name,
        mates: r.g ? list.filter((k) => !nested(k) && k.g?.repo === r.g.repo) : [r],
        kids: r.g ? list.filter((k) => nested(k) && k.g.repo === r.g.repo) : [],
      });
    }
    const cfg = this.groupCfg();
    const count = {};
    for (const u of units) {
      u.pk = JSON.stringify([u.machine, u.parent]);
      count[u.pk] = (count[u.pk] ?? 0) + 1;
    }
    this.groups = new Map();
    for (const u of units) {
      const other = count[u.pk] < 2;
      u.grp = other ? JSON.stringify([u.machine, ""]) : u.pk;
      if (!this.groups.has(u.grp)) {
        this.groups.set(u.grp, {
          machine: u.machine, other, path: other ? "" : u.parent, count: 0,
          name: cfg.alias[u.grp] || (other ? "其他" : base(u.parent) || "/"),
        });
      }
      this.groups.get(u.grp).count += u.mates.length + u.kids.length;
    }
    const rank = (u) => { const i = cfg.order.indexOf(u.grp); return i < 0 ? 1e9 : i; };
    units.sort((a, b) => {
      const ga = this.groups.get(a.grp), gb = this.groups.get(b.grp);
      if (a.grp !== b.grp) return byName(a.machine ?? "", b.machine ?? "") || (ga.other - gb.other) || (rank(a) - rank(b)) || byName(ga.name, gb.name) || byName(a.grp, b.grp);
      return ALPHA ? byName(a.key, b.key) : 0;
    });
    this.groupList = [...new Set(units.map((u) => u.grp))].filter((k) => !this.groups.get(k).other);
    for (const u of units) {
      if (ALPHA) {
        u.mates.sort((a, b) => byName(a.w.name, b.w.name));
        u.kids.sort((a, b) => byName(a.w.name, b.w.name));
      }
      u.mates.forEach((k) => out.push({ ...k, tree: null, grp: u.grp }));
      u.kids.forEach((k, n) => out.push({ ...k, tree: n === u.kids.length - 1 ? "└─" : "├─", grp: u.grp }));
    }
"""
    # `const out = [];` 在被切掉的區段開頭，new 要自己宣告
    new = "    const out = [];\n" + new
    t = cut(t, start, end, new.rstrip("\n") + "\n")

    # grouped(): both paths use groupItems
    sub("      this.activeAt = rows.findIndex(r => r.w.active);\n      return rows.map(draw);",
        "      const rg = this.groupItems(rows, t, collapsed, draw);\n      this.activeAt = rg.active;\n      return rg.items;", "grouped 單機路徑")
    sub("      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];\n      const first = folded ? -1 : mine.findIndex(r => r.w.active);",
        "      const rg = this.groupItems(mine, t, collapsed, draw);\n      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? rg.items : [loading(m) ? loadingRow(m) : cell(empty)])];\n      const first = folded ? -1 : rg.active;",
        "grouped 多機路徑")
    sub('.on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })',
        '.on_mouse_up("left", (_e, cx) => { this.pressed = null; this.pressedGroup = null; this.overGroup = null; cx.notify(); })',
        "清單 mouse_up")

    methods = """  // repo-groups: names, order and folding of the groups. Aliases and the order live in shared("space.groups").
  groupCfg() {
    const c = shared("space.groups") ?? {};
    return { alias: { ...(c.alias ?? {}) }, order: [...(c.order ?? [])] };
  }

  // Drop `from` in front of group `to` ("其他" as the target: at the end), among its machine's groups.
  moveGroup(from, to) {
    const cfg = this.groupCfg();
    const machine = this.groups.get(from)?.machine ?? null;
    const list = this.groupList.filter((k) => k !== from && (this.groups.get(k)?.machine ?? null) === machine);
    const at = this.groups.get(to)?.other ? list.length : list.indexOf(to);
    list.splice(at < 0 ? list.length : at, 0, from);
    const mine = new Set(list);
    cfg.order = [...list, ...cfg.order.filter((k) => !mine.has(k))];
    setShared("space.groups", cfg);
  }

  startEdit(k, cx) {
    const info = this.groups.get(k);
    if (!info) return;
    this.editing = k;
    this.editAt = Date.now();
    this.editInput = InputState.new({ value: info.name });
    this.editInput.set_selected_range({ start: 0, end: info.name.length });
    this.editInput.on("submit", (_e, cx) => this.finishEdit(true, cx));
    this.editInput.on("blur", (_e, cx) => { if (Date.now() - this.editAt > 400) this.finishEdit(false, cx); });
    this.editInput.focus();
    cx.timer.after(300, () => this.editInput?.focus());
    cx.notify();
  }

  // Enter keeps the text as the group's alias (empty, or the folder's own name, removes the alias); Esc or leaving drops it.
  finishEdit(save, cx) {
    const k = this.editing;
    if (k === null) return;
    const text = save ? this.editInput.value().trim() : null;
    const info = this.groups.get(k);
    this.editing = null;
    this.editInput = null;
    if (text !== null) {
      const cfg = this.groupCfg();
      if (!text || text === (info?.other ? "其他" : base(info?.path ?? "") || "/")) delete cfg.alias[k];
      else cfg.alias[k] = text;
      setShared("space.groups", cfg);
    }
    cx.notify();
  }

  // One group's header (in the list, or in the top bar): click folds, drag moves the group (it lands in front of the
  // one it is dropped on), right-click renames it. The dot shows while one of its spaces needs you.
  groupHead(k, info, mates, t, id, bar) {
    const folded = this.groupFolded.has(k);
    const alert = mates.some((x) => x.w.status === "blocked") ? "blocked" : mates.some((x) => x.w.status === "done") ? "done" : null;
    const editing = this.editing === k;
    const dragging = this.pressedGroup !== null;
    return h_flex().id(id).relative().h(bar ? 28 : 26).flex_none().px(8).gap(6).items_center().rounded(6).text_size(11).text_color(t.dim)
      .track_focus(this.editHandle)
      .on_key_down((e, cx) => { if (this.editing !== null && e.key === "escape") { this.finishEdit(false, cx); cx.stop_propagation(); } })
      .when(!editing, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(info.other ? "點一下折疊，右鍵改別名（固定排最後）" : "點一下折疊，拖曳移動，右鍵改別名"))
      .when(dragging && this.pressedGroup === k && this.overGroup !== k, (el) => el.opacity(0.5))
      .when(dragging && this.overGroup === k && this.pressedGroup !== k, (el) => el.child(bar
        ? div().absolute().left(0).top(3).bottom(3).w(2).bg(t.accent)
        : div().absolute().left(0).right(0).top(0).h(2).bg(t.accent)))
      .on_mouse_down("left", () => { if (!editing && !info.other) { this.pressedGroup = k; this.overGroup = k; } })
      .on_mouse_move((_e, cx) => {
        if (this.pressedGroup === null) return;
        const src = this.groups.get(this.pressedGroup);
        const over = src && src.machine === info.machine ? k : null;
        if (this.overGroup !== over) { this.overGroup = over; cx.notify(); }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressedGroup, over = this.overGroup;
        this.pressedGroup = null;
        this.overGroup = null;
        if (editing) return;
        if (from === k || (from === null && info.other)) {
          folded ? this.groupFolded.delete(k) : this.groupFolded.add(k);
          localStorage.setItem("groups.folded", JSON.stringify([...this.groupFolded]));
        } else if (from !== null && over === k) this.moveGroup(from, k);
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => this.startEdit(k, cx))
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none())
      .child(editing
        ? (bar ? Input.new(this.editInput).w(140) : Input.new(this.editInput).flex_1().min_w(0)).h(22).px(6).rounded(5).border_1().border_color(t.accent).bg(t.background).text_size(11.5).text_color(t.foreground)
        : (bar ? div().max_w(140).truncate() : div().flex_1().min_w(0).truncate()).child(info.name))
      .when(!editing && Boolean(alert), (el) => el.child(div().flex_none().text_color(tone(t, alert)).child("●")))
      .when(!editing, (el) => el.child(div().flex_none().child(String(info.count))));
  }

  // space-bar: for a layout with a block "spacebar" (a top bar): the spaces as one row of tabs. A label per group
  // (the same click, drag and rename as in the list), its spaces as chips, a + at the end.
  bar(t) {
    const rows = this.ordered();
    const colors = shared("space.colors") ?? {};
    const items = [];
    let last = null, n = 0, activeAt = -1;
    for (const r of rows) {
      const k = r.grp ?? null, info = k ? this.groups.get(k) : null;
      if (info && k !== last) {
        if (last !== null) items.push(div().w(1).h(16).flex_none().mx(4).bg(t.border));
        items.push(this.groupHead(k, info, rows.filter((x) => x.grp === k), t, `grp-${n++}`, true));
      }
      last = k;
      if (info && this.groupFolded.has(k) && !r.w.active) continue;
      if (r.w.active) activeAt = items.length;
      const w = r.w, color = colors[w.id] ?? "ansi6", fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
      items.push(h_flex().id(`chip-${w.id}`).h(28).flex_none().px(10).gap(7).items_center().rounded(7).cursor_pointer()
        .when(w.active, (el) => el.bg(t.selected).text_color(t.foreground))
        .when(!w.active, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover)))
        .on_click(() => run("space.select", { id: w.id }))
        .on_mouse_down("right", () => this.menu(w))
        .child(div().size(8).rounded(4).flex_none().bg(fill))
        .child(div().max_w(180).truncate().child(w.name))
        .when(w.status === "blocked" || w.status === "done", (el) => el.child(div().flex_none().text_color(tone(t, w.status)).child("●"))));
    }
    const active = rows.find((r) => r.w.active)?.w.id;
    if (active !== this.barRevealed || activeAt !== this.barRevealedAt) {
      this.barRevealed = active;
      this.barRevealedAt = activeAt;
      if (activeAt >= 0) this.barScroll.scroll_to_item(activeAt);
    }
    // Same rule as the tabs mod: room for the window's traffic lights only on macOS with no title bar, not full screen
    // (less the sidebar's own width when there is one); otherwise the plain 10px at both ends.
    const root = layout(), win = window(), sidebar = find(root, "sidebar");
    const lights = win?.platform === "macos" && win.titlebar === "none" && !win.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    return h_flex().size_full().bg(t.chrome).pl(lights).pr(10).gap(4).items_center().text_size(12.5)
      .on_mouse_up("left", (_e, cx) => { this.pressedGroup = null; this.overGroup = null; cx.notify(); })
      .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => openOverlay({ mod: "space-add", kind: "dialog", width: 600 })).child(svg("mods/workspace-chrome/plus.svg").size(14)))
      .child(h_flex().id("space-bar-scroll").flex_1().min_w(0).h_full().items_center().gap(4).overflow_x_scrollbar().track_scroll(this.barScroll).children(items));
  }

  // A header above each group: click folds, drag moves the group (it lands in front of the one it is dropped on),
  // right-click renames it. A folded group still shows its active space; the header keeps a dot while one needs you.
  groupItems(rows, t, collapsed, draw) {
    const items = [];
    let active = -1, last = null, n = 0;
    for (const r of rows) {
      const k = r.grp ?? null;
      const info = k ? this.groups.get(k) : null;
      if (info && !collapsed && k !== last) {
        const mates = rows.filter((x) => x.grp === k);
        items.push(this.groupHead(k, info, mates, t, `grp-${n++}`, false));
      }
      last = k;
      if (info && !collapsed && this.groupFolded.has(k) && !r.w.active) continue;
      if (r.w.active) active = items.length;
      items.push(info && !collapsed ? v_flex().flex_none().pl(14).child(draw(r)) : draw(r));
    }
    return { items, active };
  }

"""
    sub("  // Only what's unusual, after the name", methods + "  // Only what's unusual, after the name", "gitTail 註解")
    sub("    const list = this.grouped(t, collapsed);", "    if (find(layout(), \"spacebar\")) return this.bar(t);\n    const list = this.grouped(t, collapsed);", "render 清單")
    return t


def p_tabs(t):
    """tabs：版面有 tools 節點（頂部工具列版面）時，不畫自己的「＋」——它改放在工具區的最右邊。"""
    old = '      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))\n'
    new = '      .when(!find(root, "tools"), el => el.child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))))\n'
    if new in t:
        return t
    if t.count(old) != 1:
        raise ValueError("tabs：找不到 ＋ 按鈕")
    return t.replace(old, new)


def p_tabs_mix(t):
    """tabs：第二列顯示「所有空間的所有 tab」混在一起，每個 tab 前面有專案色點與專案名；
    滾輪與 tabs-custom.next / tabs-custom.prev 指令在這一整列上輪替（keys.json 可綁）。"""
    if "function flat()" in t:
        return t

    def rep(text, old, new, what):
        if text.count(old) != 1:
            raise ValueError(f"tabs：找不到 {what}")
        return text.replace(old, new)

    t = rep(t, 'import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings } from "herdr";',
            'import { spaces, panes, run, openOverlay, theme, window, shared, setShared, layout, settings, nextCommand } from "herdr";', "import")
    helpers = '''// 專案色點：與 picker／空間列表同一套規則（shared "space.colors"），各處顏色一致。
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const PROJECT_COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
function spaceColors() {
  const ids = new Set(spaces().map((p) => p.id));
  const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
  let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
  for (const p of spaces()) {
    if (kept[p.id] || p.name === "~") continue;
    const uses = (c) => Object.values(kept).filter((v) => v === c).length;
    kept[p.id] = PROJECT_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    changed = true;
  }
  if (changed) setShared("space.colors", kept);
  return kept;
}
function spaceColor(t, p) {
  if (p.name === "~") return t.dim;
  const c = spaceColors()[p.id] ?? PROJECT_COLORS[0];
  return c.startsWith("#") ? c : (MARK[c] ?? t[c]);
}

// 錨點：空間第一次被看到時的第一個 tab（Herdr 加空間時開的那個 shell）。記在 localStorage（空間 id → tab id），
// 之後不管 tab 怎麼被拖動，錨點都是它；它被關掉就沒有錨點（不會把你正在用的 tab 升格成錨點）。
let ANCHORS = null;
function anchorId(sp) {
  if (!ANCHORS) {
    try { ANCHORS = JSON.parse(localStorage.getItem("anchors") ?? "{}"); } catch { ANCHORS = {}; }
    if (!ANCHORS || typeof ANCHORS !== "object" || Array.isArray(ANCHORS)) ANCHORS = {};
  }
  if (!(sp.id in ANCHORS) && sp.tabs.length) {
    ANCHORS[sp.id] = sp.tabs[0].id;
    try { localStorage.setItem("anchors", JSON.stringify(ANCHORS)); } catch {}
  }
  return sp.tabs.some((x) => x.id === ANCHORS[sp.id]) ? ANCHORS[sp.id] : null;
}

// 所有空間的 tab，依空間順序攤平；active 只有「目前空間的目前 tab」才是 true。
// 空間至少要有一個 tab 才存在，所以錨點只是撐住空間：它若只是一般 shell（沒取名、沒有 agent）就不列出
// （選中時例外，讓你永遠看得到自己在哪）。其餘照列。
function flat() {
  const ps = panes();
  return spaces().flatMap((sp) => {
    const aid = anchorId(sp);
    return sp.tabs.flatMap((tb) => {
      const here = sp.active && tb.active;
      const hide = tb.id === aid && !tb.named && !ps.some((p) => p.tab === tb.id && p.program?.agent);
      return hide && !here ? [] : [Object.assign({}, tb, { active: here, _space: sp })];
    });
  });
}

export default class Tabs extends View {'''
    t = rep(t, "export default class Tabs extends View {", helpers, "class 宣告")
    t = rep(t, "  init() {\n    this.pressed = null;",
            '''  init(_props, cx) {
    this.pressed = null;
    // keys.json 綁 `tabs-custom.next` / `tabs-custom.prev`：在整列（所有空間）上輪替
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand());
        if (c === "next") this.step(1);
        else if (c === "prev") this.step(-1);
        else if (c === "close") this.closeCurrent();
      }
    });''', "init")
    t = rep(t, "  // One tab per wheel notch.", '''  // 在整列上前進／後退一個（循環）。
  step(d) {
    const all = flat();
    if (!all.length) return;
    const i = all.findIndex((x) => x.active);
    run("tab.select", { id: all[(i + d + all.length) % all.length].id });
  }

  // cmd-w（keys.json 綁 `tabs-custom.close`）：空間的最後一個 tab 先跳確認，寫明會關閉哪個空間；其餘照常直接關。
  closeCurrent() {
    const sp = spaces().find((s) => s.active);
    const tab = sp?.tabs.find((x) => x.active);
    if (!tab) return;
    if (sp.tabs.length > 1) { run("tab.close", { id: tab.id }); return; }
    openOverlay({ mod: "confirm", kind: "dialog", width: 440, props: {
      title: `關閉空間「${sp.name}」？`,
      detail: "這是這個空間的最後一個 tab，關掉它會連空間一起關閉，裡面的終端機和程式都會結束。",
      command: { name: "tab.close", args: { id: tab.id, confirmed: true } },
    } });
  }

  // One tab per wheel notch.''', "wheel 註解")
    t = rep(t, 'if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");',
            "if (e.delta_lines.y) this.step(e.delta_lines.y > 0 ? -1 : 1);", "wheel 行滾動")
    t = rep(t, '    run(e.delta.y > 0 ? "tab.prev" : "tab.next");\n  }',
            "    this.step(e.delta.y > 0 ? -1 : 1);\n  }", "wheel 觸控板")
    t = rep(t, "    const shown = space?.tabs ?? [];", "    const shown = flat();", "shown")
    t = rep(t, 'if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });',
            'if (from !== null && from !== i && shown[from]._space.id === c._space.id) run("tab.move", { id: shown[from].id, index: c._space.tabs.findIndex(x => x.id === c.id) + 1 });',
            "拖曳排序")
    t = rep(t, "target: { id: c.id, space: space.id }", "target: { id: c.id, space: c._space.id }", "右鍵選單")
    # 一般 shell（沒取名、沒有 agent）的標題只是 zsh，跟專案名重複：只留圖示，讓整列放得下更多 tab。
    t = rep(t, "        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))",
            "        .when(c.named || Boolean(program?.agent) || c.zoomed, el => el.child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name)))", "標題")
    # 混合列的 tab 很多：收緊左右留白與專案名寬度，讓更多 tab 放得下。
    t = rep(t, "return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7)", "return h_flex().id(`tab-${c.id}`).h(29).px(7).gap(5)", "tab 留白")
    # 空間的最後一個 tab 不畫 ✕：關掉它會連空間一起關（Herdr 的規則），混合列上容易誤關整個專案。
    t = rep(t, "        .when(c.active, el => el.child(div().id(`close-${c.id}`)",
            "        .when(c.active && c._space.tabs.length > 1, el => el.child(div().id(`close-${c.id}`)", "關閉按鈕")
    t = rep(t, "        .when(Boolean(program?.icon), el =>",
            '''        .child(h_flex().gap(5).flex_none().items_center()
          .child(div().size(7).flex_none().rounded(4).bg(spaceColor(t, c._space)))
          .child(div().max_w(76).truncate().text_size(11).text_color(t.dim).child(c._space.name)))
        .when(Boolean(program?.icon) && (c.named || Boolean(program?.agent)), el =>''', "專案標示")
    return t


PATCHES["tabs"] = lambda t: p_tabs_mix(p_tabs(t))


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


if __name__ == "__main__":
    # 舊做法（直接改 Herdr 內建 mod）每次 Herdr 啟動都會被搬到 <名稱>-edited 並還原，所以不再預設執行。
    # 現在的做法是 synth.py：由原廠檔 + 這裡的補丁合成「<名稱>-custom」副本，版面指向副本。
    if "--legacy-inplace" in sys.argv or "--revert" in sys.argv:
        main()
    else:
        print("rail.py 現在只是補丁定義（給 synth.py 匯入用）。請改用：python3 -I patches/synth.py")
        print("（要用舊的原地補丁：加 --legacy-inplace；會被 Herdr 搬到 -edited，不建議）")

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { agents, spaces, panes, focused, run, theme, layout, setShared, shared, checking, exec, openOverlay, closeOverlay, settings, nextCommand } from "herdr";

// 左側欄的頁籤列：空間 / 待決策 / Files / Changes。
// 內建的頁籤列沒辦法放「還有幾題等你回答」，而待決策的重點就是不能被忘記，所以自己畫，並在「待決策」旁顯示題數。
// 這個 mod 一直都顯示（頁籤內容被切走時不一定在執行），所以由它自己每 2 秒數一次題數。
const TABS = [["sidebar-lists", "空間", "空"], ["decisions", "待決策", "決"], ["files", "Files", "檔"], ["changes", "Changes", "改"]];
const PENDING = "$HOME/.local/state/herdr-decisions/pending";
// 頂部工具列版面（版面有 `tools` 節點、沒有左側欄）：每個頁籤變成彈出面板，直接重用原本的 mod
const PANELS = {
  "sidebar-lists": { mod: "agents", width: 380, height: 460 },
  decisions: { mod: "decisions", width: 420, height: 540 },
  files: { mod: "files", width: 380, height: 540 },
  changes: { mod: "changes", width: 400, height: 540 },
};
const HEAD_FULL = 36;   // 展開時頁籤列的高度
const RAIL_PX = 44;    // 窄條的寬度（版面允許的最小值）
const HEAD_RAIL = 104;  // 窄條時頁籤列的高度：三個按鈕一列一個（展開 / 搜尋 / 選單）
const MENU_HEIGHT = 10 + (4 + 4 + 1) * 31 + 22;   // 選單的高度，要和 sidebar/menu 的列數一致（4 個頁籤、4 個動作、1 個勾選、2 條分隔線）

// 目前聚焦的資料夾（和 Changes 頁籤用同一套判斷）；在別台機器上的就不看
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

// 側欄收成窄條的判斷和 agents mod 一致：看寬度，不看旗標（拖窄也算）
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// 窄條裡待決策／檔案樹放不下，點按鈕時先把側欄展開回原本的寬度（至少 300px），再切到該頁籤
function expandThen(id) {
  setShared("sidebar.peek", null);   // 這是「要固定展開」，不是 hover 暫時展開：不要再自動收回去
  const w = Number(shared("sidebar.width"));
  setShared("sidebar.collapsed", false);
  run("layout.resize", { id: "sidebar", px: w >= 300 ? w : 340 });
  run("layout.select", { stack: "sidebar-stack", child: id });
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const f = find(c, id); if (f) return f; }
  return null;
}

export default class SidebarTabs extends View {
  init(_props, cx) {
    this.scroll = ScrollHandle.new();   // 側欄被拖窄時頁籤列可以橫向捲動
    this.count = 0;
    this.seen = {};       // git 資料夾 -> 你上次在 Changes 頁籤看到的狀態
    this.changed = false; // Changes 有你還沒看過的異動
    if (checking()) { this.count = 3; this.changed = true; return; }
    // 快捷鍵：keys.json 綁 `sidebar-tabs.next` / `sidebar-tabs.prev`（左右循環）、`sidebar-tabs.go:<頁籤 id>`（直接跳）
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand());
        const tnb = Boolean(find(layout(), "tools"));
        const now = tnb ? (this.lastTab ?? 0) : TABS.findIndex(([id]) => id === (find(layout(), "sidebar-stack")?.active ?? "sidebar-lists"));
        let to = null;
        if (c === "next") to = TABS[(now + 1) % TABS.length][0];
        else if (c === "prev") to = TABS[(now + TABS.length - 1) % TABS.length][0];
        else if (c.startsWith("go:") && TABS.some(([id]) => id === c.slice(3))) to = c.slice(3);
        if (!to) continue;
        if (tnb) {   // 沒有側欄：開對應的面板，next / prev 從上一次開的那個接著輪
          this.lastTab = TABS.findIndex(([id]) => id === to);
          this.panel(to);
          continue;
        }
        if (narrow()) expandThen(to);   // 窄條放不下內容：先展開再切
        else run("layout.select", { stack: "sidebar-stack", child: to });
        cx.notify();
      }
    });
    // Files / Changes 已經搬進左側欄頁籤，隱藏上方分頁列右邊那兩個舊按鈕（它們指向已不存在的右側面板）
    if ((shared("workspace.panels") ?? []).length) setShared("workspace.panels", []);
    // hover 暫時展開：設定存在 localStorage，選單那邊用共用狀態切換
    try { setShared("sidebar.hoverPeek", localStorage.getItem("hoverPeek") === "1"); } catch (_e) {}
    this.peekSaved = shared("sidebar.hoverPeek") === true;
    cx.timer.every(150, () => this.tickPeek());
    cx.timer.every(2000, (cx) => this.scan(cx));
    cx.timer.every(4000, (cx) => this.scanGit(cx));
    cx.timer.every(1000, () => {
      // 側欄被收成窄條時，如果停在待決策 / Files / Changes（放不下），切回空間列表；剛按按鈕展開的那幾秒不動
      if (Date.now() < (this.hold ?? 0) || !narrow()) return;
      if ((find(layout(), "sidebar-stack")?.active ?? "sidebar-lists") !== "sidebar-lists") run("layout.select", { stack: "sidebar-stack", child: "sidebar-lists" });
    });
    this.scan(cx);
    this.scanGit(cx);
  }

  // Changes 頁籤的藍點：git 工作區的狀態和「你上次在 Changes 頁籤看到的」不同，而且你現在不在那個頁籤。
  // 只讀（--no-optional-locks，不更新 index、不留鎖），失敗或不在 git 資料夾就沒有點。
  scanGit(cx) {
    cx.spawn(async (cx) => {
      const { cwd, on } = location();
      let changed = false;
      if (cwd && !on) {
        try {
          const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd });
          if (top.code === 0) {
            const root = top.stdout.trim();
            const st = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "--no-renames", "--untracked-files=all"], { cwd: root });
            if (st.code === 0) {
              const sig = st.stdout;
              const viewing = (find(layout(), "sidebar-stack")?.active ?? "sidebar-lists") === "changes";
              if (this.seen[root] === undefined || viewing) this.seen[root] = sig;   // 第一次看到、或你正在看：當作已讀
              changed = this.seen[root] !== sig;
            }
          }
        } catch (_e) {}
      }
      if (changed !== this.changed) { this.changed = changed; cx.notify(); }
    });
  }

  // 窄條時頁籤列加高（按鈕一列一個）；左下角的設定 / 新增機器列一律藏起來（都收進選單了）。
  // 這兩個節點的大小與顯示是版面的點擊狀態，由這裡維持。
  fit() {
    const root = layout(), n = narrow(), now = Date.now();
    // 拖到「已經是窄條模式、但還沒到最窄」的寬度時（格子被撐得很寬），停住 0.5 秒後自動縮到最窄；拖曳途中寬度一直在變，不會被打斷
    const px = find(root, "sidebar")?.size?.px;
    if (n && px > RAIL_PX + 2) {
      if (this.snapPx !== px) { this.snapPx = px; this.snapAt = now; }
      else if (now - this.snapAt > 500) { this.snapAt = now; run("layout.resize", { id: "sidebar", px: RAIL_PX }); }
    } else this.snapPx = null;
    if (now - (this.fitAt ?? 0) < 800) return;
    const head = find(root, "sidebar-head")?.size?.px, foot = find(root, "sidebar-footer");
    const want = n ? HEAD_RAIL : HEAD_FULL;
    if (head !== undefined && Math.abs(head - want) > 0.5) { this.fitAt = now; run("layout.resize", { id: "sidebar-head", px: want }); }
    if (foot && !foot.hidden) { this.fitAt = now; run("layout.hide", { id: "sidebar-footer" }); }   // 設定 / 新增機器都在選單裡，左下角不需要
  }

  // hover 暫時展開：滑鼠在窄條範圍停留 250ms 就展開，離開側欄範圍 350ms 就收回去。
  // 側欄是版面的一欄（不是浮在上面），展開時中間的 terminal 會被推窄、重新排版一次。
  tickPeek() {
    this.fit();
    const on = shared("sidebar.hoverPeek") === true;
    if (on !== this.peekSaved) { this.peekSaved = on; try { localStorage.setItem("hoverPeek", on ? "1" : "0"); } catch (_e) {} }
    const peek = shared("sidebar.peek");
    if (!on && !peek) { this.enterAt = this.leaveAt = null; return; }
    const px = find(layout(), "sidebar")?.size?.px;
    if (!px) return;
    let m;
    try { m = globalThis.window.mouse_position(); } catch (_e) { return; }
    const inside = m.x >= 0 && m.x <= px * (settings().zoom || 1);
    const now = Date.now();
    if (!peek) {
      if (!on || !narrow() || !inside) { this.enterAt = null; return; }
      this.enterAt ??= now;
      if (now - this.enterAt < 250) return;
      this.enterAt = null;
      const w = Number(shared("sidebar.width"));
      setShared("sidebar.peek", { from: px });
      run("layout.resize", { id: "sidebar", px: w >= 300 ? w : 340 });
    } else if (inside) {
      this.leaveAt = null;
    } else {
      this.leaveAt ??= now;
      if (now - this.leaveAt < 350) return;
      this.leaveAt = null;
      setShared("sidebar.peek", null);
      run("layout.resize", { id: "sidebar", px: peek.from });
    }
  }

  scan(cx) {
    cx.spawn(async (cx) => {
      let out = "";
      try { out = (await exec("sh", ["-c", `for f in ${PENDING}/*.json; do [ -f "$f" ] && { cat "$f"; echo; }; done; true`])).stdout ?? ""; } catch (_e) { return; }
      const live = new Set(agents().map((a) => a.address));
      let n = 0;
      for (const line of out.split("\n")) {
        if (!line.trim()) continue;
        try { if (live.has(JSON.parse(line).terminal)) n++; } catch (_e) {}
      }
      if (n !== this.count) { this.count = n; cx.notify(); }
    });
  }

  // 頂部工具列版面的面板：同一時間只開一個（開新的之前先關掉上一個，按快捷鍵、點按鈕都一樣），
  // 固定對齊視窗右上角、工具區下方（兩列合計 80px，乘上縮放）；量不到視窗大小就退回滑鼠旁。
  panel(id) {
    if (this.panelOpen) { try { closeOverlay(this.panelOpen); } catch (_e) {} this.panelOpen = null; }
    const spec = PANELS[id];
    let at;
    try {
      const z = settings().zoom || 1, vp = globalThis.window.viewport_size();
      at = { x: Math.max(8, vp.width - spec.width * z - 12), y: 80 * z + 4 };
    } catch (_e) { at = undefined; }
    this.panelOpen = openOverlay({ kind: "popup", ...spec, ...(at ? { at } : {}) });
  }

  // 頂部工具列版面的工具區（版面的 `tools` 節點，和分頁列各佔一半）：搜尋、Agents▾、待決策▾（題數）、Files▾、Changes▾（有異動的點）、≡、＋（新增 tab）。
  // 每個「▾」在滑鼠旁彈出面板，點外面收回；快捷鍵（keys.json 的 sidebar-tabs.go / next / prev）開同樣的面板。
  tools(t, list, dot) {
    const blocked = list.filter((a) => a.status === "blocked").length;
    const done = list.filter((a) => a.status === "done").length;
    const open = (id) => () => this.panel(id);
    const pill = (text, color) => div().px(5).h(15).rounded(8).bg(color).text_color(t.accent_foreground).text_size(10.5).font_semibold().flex_none().child(text);
    const btn = (id, label, action, ...extra) => h_flex().id(id).h(28).px(10).gap(6).items_center().flex_none().rounded(7)
      .text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(action).child(label).children(extra.filter(Boolean)).child(div().text_size(9).text_color(t.dim).child("▾"));
    const icon = (id, child, tip, action) => div().id(id).w(30).h(28).flex_none().flex().items_center().justify_center().rounded(7).tooltip(tip)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(action).child(child);
    return h_flex().size_full().bg(t.chrome).px(10).gap(2).items_center().justify_end()
      .child(icon("tt-search", svg("mods/workspace-chrome/search.svg").size(15).text_color(t.muted), "搜尋", () => run("mod.open", { name: "picker" })))
      .child(btn("tt-agents", "Agents", open("sidebar-lists"),
        list.length ? div().text_size(11).text_color(t.dim).flex_none().child(String(list.length)) : null,
        blocked ? pill("●", t.blocked) : done ? pill("●", t.done) : null))
      .child(btn("tt-decisions", "待決策", open("decisions"), this.count > 0 ? pill(String(this.count), t.blocked) : null))
      .child(btn("tt-files", "Files", open("files")))
      .child(btn("tt-changes", "Changes", open("changes"), this.changed ? dot(t.accent) : null))
      .child(icon("tt-menu", div().text_size(15).text_color(t.foreground).child("≡"), "選單",
        () => openOverlay({ mod: "sidebar-menu", kind: "popup", width: 190, props: { tnb: true } })))
      .child(icon("tt-new", div().text_size(16).text_color(t.muted).child("+"), "新增 tab", () => openOverlay({ mod: "new-menu-custom", kind: "popup", width: 250, height: 512 })));
  }

  render() {
    const t = theme();
    const active = find(layout(), "sidebar-stack")?.active ?? "sidebar-lists";
    // 各頁籤的提示色（沒有就是 null）：待決策有題目、Changes 有沒看過的異動、空間有 agent 在等你或剛完成
    const list = agents();
    const mark = {
      "sidebar-lists": list.some((a) => a.status === "blocked") ? t.blocked : list.some((a) => a.status === "done") ? t.done : null,
      decisions: this.count > 0 ? t.blocked : null,
      files: null,
      changes: this.changed ? t.accent : null,
    };
    const dot = (color) => div().size(7).rounded(4).flex_none().bg(color);
    if (find(layout(), "tools")) return this.tools(t, list, dot);   // 頂部工具列版面（沒有左側欄）

    const ai = Math.max(0, TABS.findIndex(([id]) => id === active));
    const full = () => h_flex().size_full().px(8).items_center().bg(t.chrome)
      .child(h_flex().id("st-scroll").flex_1().min_w(0).h_full().items_center().gap(2).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { this.scroll.scroll_to_item(ai); cx.notify(); })   // 寬度變了或切頁籤：把目前的頁籤捲進可視範圍
        .children(TABS.map(([id, label0]) => {
        const on = active === id;
        const label = id === "sidebar-lists" && find(layout(), "spacebar") ? "Agents" : label0;   // 頂部有 space 列的版面：這一頁只剩 Agents
        return h_flex().id(`st-${id}`).h(26).px(9).gap(6).flex_none().items_center().rounded(6).text_size(12)
          .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("layout.select", { stack: "sidebar-stack", child: id }))
          .child(label)
          .when(id !== "decisions" && !on && mark[id], (el) => el.child(dot(mark[id])))
          .when(id === "decisions" && this.count > 0, (el) => el.child(
            div().px(5).h(15).rounded(8).bg(t.blocked).text_color(t.accent_foreground).text_size(10.5).font_semibold().child(String(this.count))));
      })));

    // 窄條（側欄收起來，實際只有 44～76px）：按鈕一列一個，滑鼠移上去有標題：
    //   展開  把側欄展開回原本的寬度（停在目前的頁籤）
    //   搜尋  開啟跳轉面板
    //   ≡     選單：選要看哪一個頁籤（旁邊帶提示；選了會自動展開）、搜尋 / 設定 / 新增機器、勾選「移上去時暫時展開」
    // ≡ 右上角的點代表選單裡有事要看（待決策 > Changes > 空間）。
    const compact = () => {
      const pick = ["decisions", "changes", "sidebar-lists"].find((id) => mark[id]) ?? null;
      const openMenu = () => openOverlay({
        mod: "sidebar-menu", kind: "popup", width: 190, height: MENU_HEIGHT,
        props: { marks: { "sidebar-lists": list.some((a) => a.status === "blocked") ? "blocked" : list.some((a) => a.status === "done") ? "done" : null, decisions: this.count, changes: this.changed } },
      });
      const btn = (id, icon, tip, action, withDot) => div().id(id).relative().w(30).h(28).flex_none().rounded(6).tooltip(tip)
        .hover((s) => s.bg(t.hover)).on_click(action)
        .child(h_flex().size_full().items_center().justify_center().child(icon))
        .when(withDot, (el) => el.child(div().absolute().top(3).right(3).size(6).rounded(3).bg(mark[pick])));
      return v_flex().size_full().items_center().gap(4).py(4).bg(t.chrome)
        .child(btn("sc-expand", svg("mods/workspace-chrome/sidebar.svg").size(15).text_color(t.muted), "展開側欄", () => { this.hold = Date.now() + 4000; expandThen(active); }, false))
        .child(btn("sc-search", svg("mods/workspace-chrome/search.svg").size(15).text_color(t.muted), "搜尋", () => run("mod.open", { name: "picker" }), false))
        .child(btn("sc-menu", div().text_size(15).text_color(t.foreground).child("≡"), "選單", openMenu, Boolean(pick)));
    };

    if (checking()) { compact(); return full(); }   // 檢查模式：兩種畫法都跑一遍，確認用到的方法都存在
    return narrow() ? compact() : full();
  }
}

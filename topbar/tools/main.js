import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, theme, run, exec, openOverlay, checking } from "herdr";

// 頂部工具列的右半（版面 layouts/main-decisions-top.json 的 `tools` 節點，和分頁列各佔一半）：
//   搜尋　Agents▾　待決策▾（題數）　Files▾　Changes▾　≡　＋（新增 tab）
// 每個「▾」都是在滑鼠旁彈出一個面板（直接用原本的 agents / decisions / files / changes mod），點外面就收回。
// 沒有任何固定的左側欄。待決策的題數自己每 2 秒數一次（側欄頁籤列在這個版面裡不存在）。
const PENDING = "$HOME/.local/state/herdr-decisions/pending";
const PANELS = {
  agents: { mod: "agents", width: 380, height: 460 },
  decisions: { mod: "decisions", width: 420, height: 540 },
  files: { mod: "files", width: 380, height: 540 },
  changes: { mod: "changes", width: 400, height: 540 },
};

export default class TopbarTools extends View {
  init(_props, cx) {
    this.count = 0;
    if (checking()) { this.count = 3; return; }
    this.scan(cx);
    cx.timer.every(2000, (cx) => this.scan(cx));
  }

  // 還在等你回答的題數：pending 檔裡對應的 agent 還活著才算（和側欄頁籤列同一套算法）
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

  render() {
    const t = theme();
    const list = agents();
    const blocked = list.filter((a) => a.status === "blocked").length;
    const done = list.filter((a) => a.status === "done").length;
    const open = (key) => () => openOverlay({ kind: "popup", ...PANELS[key] });
    const pill = (text, color) => div().px(5).h(15).rounded(8).bg(color).text_color(t.accent_foreground).text_size(10.5).font_semibold().flex_none().child(text);
    const btn = (id, label, action, ...extra) => h_flex().id(id).h(28).px(10).gap(6).items_center().flex_none().rounded(7)
      .text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(action).child(label).children(extra.filter(Boolean)).child(div().text_size(9).text_color(t.dim).child("▾"));
    const icon = (id, child, tip, action) => div().id(id).w(30).h(28).flex_none().flex().items_center().justify_center().rounded(7).tooltip(tip)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(action).child(child);
    return h_flex().size_full().bg(t.chrome).px(10).gap(2).items_center().justify_end()
      .child(icon("tt-search", svg("mods/workspace-chrome/search.svg").size(15).text_color(t.muted), "搜尋", () => run("mod.open", { name: "picker" })))
      .child(btn("tt-agents", "Agents", open("agents"),
        list.length ? div().text_size(11).text_color(t.dim).flex_none().child(String(list.length)) : null,
        blocked ? pill("●", t.blocked) : done ? pill("●", t.done) : null))
      .child(btn("tt-decisions", "待決策", open("decisions"), this.count > 0 ? pill(String(this.count), t.blocked) : null))
      .child(btn("tt-files", "Files", open("files")))
      .child(btn("tt-changes", "Changes", open("changes")))
      .child(icon("tt-menu", div().text_size(15).text_color(t.foreground).child("≡"), "選單",
        () => openOverlay({ mod: "sidebar-menu", kind: "popup", width: 190, props: { tnb: true } })))
      // 新增 tab：原本在分頁列右邊，這個版面改放在右半的最右邊（和 tabs mod 同一個選單）
      .child(icon("tt-new", div().text_size(16).text_color(t.muted).child("+"), "新增 tab", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })));
  }
}

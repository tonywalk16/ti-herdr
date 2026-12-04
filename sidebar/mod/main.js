import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, run, theme, layout, setShared, shared, checking, exec } from "herdr";

// 左側欄的頁籤列：空間 / 待決策 / Files / Changes。
// 內建的頁籤列沒辦法放「還有幾題等你回答」，而待決策的重點就是不能被忘記，所以自己畫，並在「待決策」旁顯示題數。
// 這個 mod 一直都顯示（頁籤內容被切走時不一定在執行），所以由它自己每 2 秒數一次題數。
const TABS = [["sidebar-lists", "空間"], ["decisions", "待決策"], ["files", "Files"], ["changes", "Changes"]];
const PENDING = "$HOME/.local/state/herdr-decisions/pending";

function find(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const f = find(c, id); if (f) return f; }
  return null;
}

export default class SidebarTabs extends View {
  init(_props, cx) {
    this.count = 0;
    if (checking()) { this.count = 3; return; }
    // Files / Changes 已經搬進左側欄頁籤，隱藏上方分頁列右邊那兩個舊按鈕（它們指向已不存在的右側面板）
    if ((shared("workspace.panels") ?? []).length) setShared("workspace.panels", []);
    cx.timer.every(2000, (cx) => this.scan(cx));
    this.scan(cx);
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

  render() {
    const t = theme();
    const active = find(layout(), "sidebar-stack")?.active ?? "sidebar-lists";
    return h_flex().size_full().px(8).gap(2).items_center().bg(t.chrome)
      .children(TABS.map(([id, label]) => {
        const on = active === id;
        return h_flex().id(`st-${id}`).h(26).px(9).gap(6).items_center().rounded(6).text_size(12)
          .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("layout.select", { stack: "sidebar-stack", child: id }))
          .child(label)
          .when(id === "decisions" && this.count > 0, (el) => el.child(
            div().px(5).h(15).rounded(8).bg(t.blocked).text_color(t.accent_foreground).text_size(10.5).font_semibold().child(String(this.count))));
      }));
  }
}

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, spaces, panes, focused, run, theme, layout, setShared, shared, checking, exec } from "herdr";

// 左側欄的頁籤列：空間 / 待決策 / Files / Changes。
// 內建的頁籤列沒辦法放「還有幾題等你回答」，而待決策的重點就是不能被忘記，所以自己畫，並在「待決策」旁顯示題數。
// 這個 mod 一直都顯示（頁籤內容被切走時不一定在執行），所以由它自己每 2 秒數一次題數。
const TABS = [["sidebar-lists", "空間"], ["decisions", "待決策"], ["files", "Files"], ["changes", "Changes"]];
const PENDING = "$HOME/.local/state/herdr-decisions/pending";

// 目前聚焦的資料夾（和 Changes 頁籤用同一套判斷）；在別台機器上的就不看
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const f = find(c, id); if (f) return f; }
  return null;
}

export default class SidebarTabs extends View {
  init(_props, cx) {
    this.count = 0;
    this.seen = {};       // git 資料夾 -> 你上次在 Changes 頁籤看到的狀態
    this.changed = false; // Changes 有你還沒看過的異動
    if (checking()) { this.count = 3; this.changed = true; return; }
    // Files / Changes 已經搬進左側欄頁籤，隱藏上方分頁列右邊那兩個舊按鈕（它們指向已不存在的右側面板）
    if ((shared("workspace.panels") ?? []).length) setShared("workspace.panels", []);
    cx.timer.every(2000, (cx) => this.scan(cx));
    cx.timer.every(4000, (cx) => this.scanGit(cx));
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
    // 空間頁籤：有 agent 在等你（blocked）或剛完成（done）；切到別的頁籤時才看得出來
    const list = agents();
    const need = list.some((a) => a.status === "blocked") ? t.blocked : list.some((a) => a.status === "done") ? t.done : null;
    const dot = (color) => div().size(7).rounded(4).flex_none().bg(color);
    return h_flex().size_full().px(8).gap(2).items_center().bg(t.chrome)
      .children(TABS.map(([id, label]) => {
        const on = active === id;
        return h_flex().id(`st-${id}`).h(26).px(9).gap(6).items_center().rounded(6).text_size(12)
          .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("layout.select", { stack: "sidebar-stack", child: id }))
          .child(label)
          .when(id === "sidebar-lists" && !on && need, (el) => el.child(dot(need)))
          .when(id === "changes" && !on && this.changed, (el) => el.child(dot(t.accent)))
          .when(id === "decisions" && this.count > 0, (el) => el.child(
            div().px(5).h(15).rounded(8).bg(t.blocked).text_color(t.accent_foreground).text_size(10.5).font_semibold().child(String(this.count))));
      }));
  }
}

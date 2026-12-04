import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, run, exec, home, spaces, panes, props, closeOverlay } from "herdr";

// 新增空間（專案）：自動列出推薦的資料夾，可以一次勾選多個。
// 推薦來源：1) 在 Claude Code 用過的資料夾（依最近使用排序）  2) WORK_ROOT 底下的 git 專案。
// 已經開著的空間不會再列出。也可以在上面輸入框貼路徑，按 Enter 加進清單。
const WORK_ROOT = "Documents/works/code";
const SKIP = /\/(node_modules|scratchpad|\.git)(\/|$)|^\/(private|tmp|var)\/|agent-workspaces|\/\.claude(\/|$)/;

const SCAN = `
for d in "$HOME"/.claude/projects/*/; do
  f=$(ls -t "$d"*.jsonl 2>/dev/null | head -1); [ -n "$f" ] || continue
  c=$(grep -m1 -o '"cwd":"[^"]*"' "$f" | head -1 | sed 's/^"cwd":"//; s/"$//')
  [ -n "$c" ] && [ -d "$c" ] && printf 'R\\t%s\\t%s\\n' "$(stat -f %m "$f")" "$c"
done
find "$HOME/${WORK_ROOT}" -maxdepth 4 -name node_modules -prune -o -name .git -prune -print 2>/dev/null | sed 's#/\\.git$##' | while read -r p; do printf 'G\\t0\\t%s\\n' "$p"; done
true`;

const base = (p) => p.replace(/\/+$/, "").split("/").pop() || p;
const ago = (ts) => {
  const s = Date.now() / 1000 - ts;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} 分鐘前`;
  if (s < 86400) return `${Math.round(s / 3600)} 小時前`;
  return `${Math.round(s / 86400)} 天前`;
};

export default class SpaceAdd extends View {
  init(_props, cx) {
    this.items = null;       // [{path, name, recent, ts}]
    this.picked = new Set();
    this.error = "";
    this.input = InputState.new({ placeholder: "貼上資料夾路徑（~ 代表家目錄），Enter 加進清單" });
    this.input.on("submit", (_e, cx) => this.addTyped(cx));
    this.input.focus();
    cx.timer.after(400, () => this.input.focus());
    this.handle = cx.focus_handle();
    cx.spawn(async (cx) => { await this.load(); cx.notify(); });
  }

  openFolders() {
    const ps = panes();
    const set = new Set();
    for (const s of spaces()) {
      if (s.folder) set.add(s.folder.replace(/\/+$/, ""));
    }
    for (const p of ps) if (p.cwd) set.add(p.cwd.replace(/\/+$/, ""));
    return set;
  }

  async load() {
    const r = await exec("sh", ["-c", SCAN]).catch(() => null);
    const byPath = new Map();
    for (const line of (r?.stdout ?? "").split("\n")) {
      const [kind, ts, path] = line.split("\t");
      if (!path || SKIP.test(path) || path === home()) continue;
      const cur = byPath.get(path);
      if (kind === "R") byPath.set(path, { path, name: base(path), recent: true, ts: Math.max(Number(ts), cur?.ts ?? 0) });
      else if (!cur) byPath.set(path, { path, name: base(path), recent: false, ts: 0 });
    }
    const open = this.openFolders();
    this.items = [...byPath.values()].filter((i) => !open.has(i.path))
      .sort((a, b) => (b.recent - a.recent) || (b.ts - a.ts) || a.path.localeCompare(b.path));
  }

  addTyped(cx) {
    let p = this.input.value().trim();
    if (!p) return;
    if (p.startsWith("~")) p = home() + p.slice(1);
    p = p.replace(/\/+$/, "");
    cx.spawn(async (cx) => {
      const r = await exec("test", ["-d", p]).catch(() => ({ code: 1 }));
      if (r.code !== 0) this.error = `找不到資料夾：${p}`;
      else {
        this.error = "";
        if (!this.items.some((i) => i.path === p)) this.items.unshift({ path: p, name: base(p), recent: false, ts: 0, typed: true });
        this.picked.add(p);
        this.input.set_value("");
      }
      cx.notify();
    });
  }

  toggle(path) { this.picked.has(path) ? this.picked.delete(path) : this.picked.add(path); }

  create() {
    const chosen = this.items.filter((i) => this.picked.has(i.path));
    chosen.forEach((i, n) => run("space.new", { folder: i.path, name: i.name, focus: n === chosen.length - 1 }));
    closeOverlay(props()?.overlay);
  }

  render() {
    const t = theme();
    const items = this.items;
    const n = this.picked.size;
    const btn = (id, label, onClick, primary) => div().id(id).px(12).h(28).flex().items_center().rounded(6).flex_none().cursor_pointer()
      .border(1).border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_size(12.5).text_color(primary ? t.accent_foreground : t.foreground)
      .hover((s) => s.bg(primary ? t.solid : t.hover)).on_click((_e, cx) => { onClick(); cx.notify(); }).child(label);
    const row = (i) => {
      const on = this.picked.has(i.path);
      return h_flex().id(`sa-${i.path}`).min_h(40).px(10).py(5).gap(10).rounded(7).items_center().flex_none().cursor_pointer()
        .hover((s) => s.bg(t.selected)).on_click((_e, cx) => { this.toggle(i.path); cx.notify(); })
        .child(div().w(16).flex_none().text_color(on ? t.accent : t.dim).child(on ? "☑" : "☐"))
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(13).font_semibold().text_color(t.foreground).child(i.name))
          .child(div().text_size(11).text_color(t.dim).truncate().child(i.path.replace(home(), "~"))))
        .child(div().flex_none().text_size(11).text_color(i.recent ? t.accent : t.dim).child(i.recent ? `最近用過 · ${ago(i.ts)}` : i.typed ? "手動加入" : "git 專案"));
    };
    return v_flex().w_full().h(520).bg(t.popover).p(14).gap(10).id("space-add").track_focus(this.handle)
      .child(div().text_size(14).font_semibold().text_color(t.foreground).child("新增空間（專案）"))
      .child(div().text_size(12).text_color(t.muted).child("勾選要開的資料夾，每個會變成一個空間。已經開著的不會列出。"))
      .child(Input.new(this.input).h(30).px(8).rounded(6).border(1).border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().gap(8).items_center().flex_none()
        .child(btn("sa-recent", "全選最近用過", () => { for (const i of items ?? []) if (i.recent) this.picked.add(i.path); }))
        .child(btn("sa-all", "全選", () => { for (const i of items ?? []) this.picked.add(i.path); }))
        .child(btn("sa-none", "清除", () => this.picked.clear()))
        .child(div().flex_1())
        .child(div().text_size(12).text_color(t.dim).child(items ? `共 ${items.length} 個推薦` : "")))
      .child(v_flex().id("sa-list").flex_1().min_h(0).overflow_y_scrollbar().gap(1)
        .children(items === null ? [div().p(10).text_color(t.dim).child("掃描中…")]
          : items.length ? items.map(row) : [div().p(10).text_color(t.dim).child("沒有可推薦的資料夾；可以在上面貼路徑。")]))
      .child(h_flex().gap(8).justify_end().flex_none()
        .child(btn("sa-cancel", "取消", () => closeOverlay(props()?.overlay)))
        .child(btn("sa-go", n ? `新增 ${n} 個空間` : "新增", () => { if (n) this.create(); }, true)));
  }
}

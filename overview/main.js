// 全部 Tab：所有空間的所有 tab 在同一張清單裡，一行一個，看得出各自在做什麼。
// 打字過濾（空間、標題、資料夾、程式）、↑/↓（或 ctrl-n / ctrl-p）選、Enter 前往、Esc 關閉。
// 標題規則與 tabs mod 相同：沒取名的 tab 跟著 agent 的即時標題，取了名的保持原名。
// 這是我們自己的 mod（不是內建的複本），Herdr 更新不會動它。

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, run, theme, settings, props, closeOverlay, shared, setShared } from "herdr";

const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const PROJECT_COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
// 空間顏色與 picker／空間列表同一套規則（shared "space.colors"），所以各處顏色一致。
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

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
const baseName = (p) => (p ?? "").replace(/\/+$/, "").split("/").pop() || (p ?? "");

function titleOf(ctx, lead) {
  const prog = lead?.program?.name;
  const base = ctx.named ? ctx.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const telling = live && live !== prog && live.toLowerCase() !== lead.program.key && !/^[~/]/.test(live) && !live.includes("@");
  return (!ctx.named || ctx.name === prog) && telling ? live : base;
}

const H = 32;

export default class TabOverview extends View {
  init(_props, cx) {
    this.filter = "";
    this.input = InputState.new({ placeholder: "輸入文字過濾：空間、標題、資料夾、程式…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      this.scroll = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.go(this.rows()[this.at]));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.at = null;
    this.scroll = 0;
    this.handle = cx.focus_handle();
  }

  close() {
    closeOverlay(props().overlay);
  }

  rows() {
    const f = this.filter.toLowerCase();
    const ags = agents();
    const out = [];
    for (const w of spaces()) {
      let first = true;
      for (const ctx of w.tabs) {
        const mine = ags.filter((a) => a.tab === ctx.id);
        const lead = mine.find((a) => a.focused) ?? mine[0];
        const title = titleOf(ctx, lead);
        const prog = [...new Set(mine.map((a) => a.program?.name ?? "agent"))].join(" · ");
        // 資料夾名稱跟空間名稱一樣就不重複顯示，改顯示分支。
        const dir = baseName(w.folder);
        const folder = dir && dir !== w.name ? dir : (w.branch ? `⎇ ${w.branch}` : dir);
        if (f && ![w.name, title, dir, prog, w.branch ?? ""].join(" ").toLowerCase().includes(f)) continue;
        out.push({ w, ctx, title, prog, folder, first });
        first = false;
      }
    }
    return out;
  }

  go(r) {
    if (!r) return;
    this.close();
    run("tab.select", { id: r.ctx.id });
  }

  glyph(t, st) {
    if (st === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    return div().w(12).flex_none().text_color(t[st] ?? t.dim).child(st === "idle" ? "○" : st ? "●" : "·");
  }

  render() {
    const t = theme();
    const rows = this.rows();
    if (this.at === null) this.at = Math.max(0, rows.findIndex((r) => r.w.active && r.ctx.active));
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const total = rows.length * H;
    const height = Math.min(640, this.listHeight ?? 640);
    const fixed = total > height;
    const maxScroll = Math.max(0, total - height);
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
    // 捲動只移動到「選中的那一行看得到」為止。
    if (this.at * H < this.scroll) this.scroll = this.at * H;
    if ((this.at + 1) * H > this.scroll + height) this.scroll = (this.at + 1) * H - height;

    const row = (r, i) => {
      const on = i === this.at;
      const here = r.w.active && r.ctx.active;
      const el = h_flex()
        .id(`ov-${r.ctx.id}`)
        .mx(4)
        .px(10)
        .h(H)
        .rounded(7)
        .gap(10)
        .items_center()
        .cursor_pointer()
        .when(on, (e) => e.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click(() => this.go(r))
        .child(
          h_flex().w(170).flex_none().gap(7).items_center()
            .child(r.first ? div().size(8).flex_none().rounded(4).bg(spaceColor(t, r.w)) : div().size(8).flex_none())
            .child(div().flex_1().truncate().text_size(12).font_semibold().text_color(t.dim).child(r.first ? r.w.name : "")),
        )
        .child(this.glyph(t, r.ctx.status))
        .child(div().flex_1().truncate().text_color(t.foreground).when(here, (d) => d.font_semibold()).child(r.title))
        .when(r.ctx.status === "blocked", (e) => e.child(div().text_size(11).text_color(t.blocked).child("需要你")))
        .when(r.ctx.status === "done", (e) => e.child(div().text_size(11).text_color(t.done).child("已完成")))
        .when(r.ctx.settled, (e) => e.child(div().text_size(11).text_color(t.dim).child("收起")))
        .child(div().w(120).flex_none().truncate().text_size(11).text_color(t.dim).child(r.folder))
        .child(div().w(90).flex_none().truncate().text_size(11).text_color(t.dim).child(r.prog));
      return el.absolute().left(0).right(0).top(i * H - this.scroll).h(H);
    };
    const visible = (i) => i * H + H > this.scroll && i * H < this.scroll + height;

    return v_flex()
      .id("tab-overview")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        const n = rows.length;
        if (k === "escape") return this.close();
        if (!n) return;
        if (k === "down" || (e.modifiers.control && k === "n")) this.at = (this.at + 1) % n;
        else if (k === "up" || (e.modifiers.control && k === "p")) this.at = (this.at + n - 1) % n;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex().items_center().gap(10)
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child(`全部 Tab（${rows.length}）`))
          .child(div().flex_1().text_size(11).text_color(t.dim).child("↑↓ 選擇 · Enter 前往 · 輸入文字過濾"))
          .child(div().id("ov-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")),
      )
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        v_flex()
          .id("ov-list")
          .on_size_change((size, cx) => {
            this.listHeight = size.height / settings().zoom;
            cx.notify();
          })
          .h(Math.max(H, Math.min(640, total)))
          .min_h(0)
          .mb(6)
          .overflow_hidden()
          .on_scroll_wheel((e, cx) => {
            this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
            // 選取跟著滾輪，下一個畫面才不會又捲回選取的那一行。
            while (this.at < rows.length - 1 && this.at * H < this.scroll) this.at++;
            while (this.at > 0 && (this.at + 1) * H > this.scroll + height) this.at--;
            cx.notify();
          })
          .children(rows.length ? rows.map((r, i) => (visible(i) ? row(r, i) : null)).filter(Boolean) : [div().px(10).py(8).text_color(t.dim).child("沒有符合的 tab")]),
      );
  }
}

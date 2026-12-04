import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, closeOverlay, setShared, shared, layout } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const f = find(c, id); if (f) return f; }
  return null;
}
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// 窄條裡 ≡ 按鈕跳出的選單：選要看哪一個頁籤（旁邊帶提示）。
// 選了之後會把側欄展開回原本的寬度再切過去：窄條只有 44px，待決策／檔案樹在裡面看不了。
// 由 sidebar-tabs 開啟，props: { marks: { "sidebar-lists": "blocked"|"done"|null, decisions: 題數, changes: true|false } }
const ITEMS = [["sidebar-lists", "空間"], ["decisions", "待決策"], ["files", "Files"], ["changes", "Changes"]];
const ACTIONS = [
  ["search", "搜尋", "mod.open", { name: "picker" }],
  ["settings", "設定", "app.settings", undefined],
  ["machine", "新增機器…", "mod.open", { name: "machine-add" }],
  ["browser", "瀏覽器…", "mod.open", { name: "browser" }],
];

export default class SidebarMenu extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  pick(id) {
    closeOverlay(props().overlay);
    setShared("sidebar.peek", null);   // 選頁籤 = 要固定展開，不是 hover 暫時展開
    if (narrow()) {   // 窄條：先展開回原本的寬度（已經是展開的就只切頁籤，不動寬度）
      const w = Number(shared("sidebar.width"));
      setShared("sidebar.collapsed", false);
      run("layout.resize", { id: "sidebar", px: w >= 300 ? w : 340 });
    }
    run("layout.select", { stack: "sidebar-stack", child: id });
  }

  render() {
    const t = theme();
    const marks = props()?.marks ?? {};
    const dot = (color) => div().size(7).rounded(4).flex_none().bg(color);
    const hint = (id) => {
      if (id === "decisions" && marks.decisions > 0)
        return div().px(5).h(15).rounded(8).bg(t.blocked).text_color(t.accent_foreground).text_size(10.5).font_semibold().child(String(marks.decisions));
      if (id === "changes" && marks.changes) return dot(t.accent);
      if (id === "sidebar-lists" && marks["sidebar-lists"]) return dot(t[marks["sidebar-lists"]]);
      return null;
    };
    const peekOn = shared("sidebar.hoverPeek") === true;
    // tnb（頂部工具列版面，沒有側欄）：只留搜尋／設定／新增機器／瀏覽器；頁籤與「暫時展開」都和側欄有關，不顯示
    const tnb = props()?.tnb === true;
    const items = tnb ? [] : ITEMS;
    return v_flex().w_full().h(10 + items.length * 31 + (tnb ? 0 : 11) + ACTIONS.length * 31 + (tnb ? 0 : 11 + 31)).bg(t.popover).p(5).text_size(12.8)
      .id("sidebar-menu").track_focus(this.handle)
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        if (/^[1-4]$/.test(e.key)) this.pick(ITEMS[Number(e.key) - 1][0]);
      })
      .children(items.map(([id, label], i) => {
        const h = hint(id);
        return h_flex().id(`sm-${id}`).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
          .text_color(t.foreground).hover((s) => s.bg(t.selected))
          .on_click(() => this.pick(id))
          .child(div().flex_1().child(label))
          .when(Boolean(h), (el) => el.child(h))
          .child(div().text_size(11).text_color(t.dim).child(String(i + 1)));
      }))
      // 窄條時底下的搜尋 / 設定 / 新增機器都收進這裡
      .when(!tnb, (el) => el.child(div().h(1).mx(4).my(5).bg(t.border)))
      .children(ACTIONS.map(([id, label, command, args]) => h_flex().id(`sa-${id}`).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
        .text_color(t.foreground).hover((s) => s.bg(t.selected))
        .on_click(() => { closeOverlay(props().overlay); run(command, typeof args === "function" ? args() : args); })
        .child(div().flex_1().child(label))))
      // 勾選：窄條時滑鼠移上去就暫時展開側欄，移開就收回（不是永久展開）
      .when(!tnb, (el) => el.child(div().h(1).mx(4).my(5).bg(t.border)).child(h_flex().id("sm-peek").h(31).px(9).gap(10).rounded(7).items_center().flex_none()
        .text_color(t.foreground).hover((s) => s.bg(t.selected))
        .on_click(() => { setShared("sidebar.hoverPeek", !peekOn); closeOverlay(props().overlay); })
        .child(div().w(14).text_color(peekOn ? t.accent : t.dim).child(peekOn ? "☑" : "☐"))
        .child(div().flex_1().child("移上去時暫時展開"))));
  }
}

import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, exec, props, closeOverlay } from "herdr";

// 簡單瀏覽器：Herdr 裡的網址列＋最近開過的網址，畫面由 Chromium 系瀏覽器（Chromium，沒有就 Google Chrome）顯示。
// Herdr 的 mod 沒有內嵌網頁檢視，所以不是面板裡直接顯示網頁。
// 只開 http(s)；沒寫通訊協定的補 https://（localhost、IP 補 http://）。
const OPEN = 'for a in "Chromium" "Google Chrome"; do [ -d "/Applications/$a.app" ] && exec open -a "$a" "$1"; done; exec open "$1"';
const HIST_KEY = "browserHistory";
const HIST_MAX = 8;

export function normalize(text) {
  const s = String(text ?? "").trim();
  if (!s || /\s/.test(s)) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?/i.test(s)) return null;  // file:、javascript: 等一律不開
  return (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:|\/|$)/i.test(s) ? "http://" : "https://") + s;
}

const loadHist = () => { try { return JSON.parse(localStorage.getItem(HIST_KEY) ?? "[]").filter((u) => typeof u === "string"); } catch (_e) { return []; } };
const saveHist = (list) => { try { localStorage.setItem(HIST_KEY, JSON.stringify(list.slice(0, HIST_MAX))); } catch (_e) {} };

export default class Browser extends View {
  init(_props, cx) {
    this.hist = loadHist();
    this.error = "";
    this.input = InputState.new({ placeholder: "輸入網址，例如 github.com 或 localhost:3000，按 Enter 開啟" });
    this.input.on("submit", (_e, cx) => this.go(this.input.value(), cx));
    this.input.focus();
    cx.timer.after(400, () => this.input.focus());
    this.handle = cx.focus_handle();
  }

  go(text, cx) {
    const url = normalize(text);
    if (!url) { this.error = "只能開 http(s) 網址（不能有空白）"; cx.notify(); return; }
    this.error = "";
    this.hist = [url, ...this.hist.filter((u) => u !== url)].slice(0, HIST_MAX);
    saveHist(this.hist);
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", OPEN, "sh", url]).catch(() => null);
      if (r && r.code === 0) closeOverlay(props()?.overlay);
      else { this.error = "開不了：找不到 Chromium 或 Google Chrome"; cx.notify(); }
    });
  }

  render() {
    const t = theme();
    const btn = (id, label, onClick, primary) => div().id(id).px(12).h(28).flex().items_center().rounded(6).flex_none().cursor_pointer()
      .border(1).border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_size(12.5).text_color(primary ? t.solid_foreground : t.foreground)
      .hover((s) => s.bg(primary ? t.solid : t.hover)).on_click((_e, cx) => onClick(cx)).child(label);
    const row = (u, i) => h_flex().id(`br-${i}`).h(30).px(10).rounded(6).items_center().flex_none().cursor_pointer()
      .hover((s) => s.bg(t.selected)).on_click((_e, cx) => this.go(u, cx))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(u));
    return v_flex().w_full().bg(t.popover).p(14).gap(10).id("browser").track_focus(this.handle)
      .child(div().text_size(14).font_semibold().text_color(t.foreground).child("瀏覽器"))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().child(Input.new(this.input).h(30).px(8).rounded(6).border(1).border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
        .child(btn("br-go", "開啟", (cx) => this.go(this.input.value(), cx), true)))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .child(div().text_size(11).text_color(t.dim).child(this.hist.length ? "最近開過" : "還沒有開過的網址"))
      .child(v_flex().id("br-list").gap(1).children(this.hist.map(row)));
  }
}

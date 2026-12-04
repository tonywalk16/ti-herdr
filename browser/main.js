import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, exec, props, closeOverlay, spaces, run, home } from "herdr";

// 瀏覽器入口：一個網址列，自動分流。
//   localhost／127.x／0.0.0.0／[::1]（本機開發頁、文件）→ Herdr 內嵌分頁（browser-tab）
//   其他網址 → 你平常的 Chromium／Google Chrome（登入狀態都在）
//   不是網址的文字（例如「天氣」「react useEffect」）→ 用 Google 搜尋，再照上面的規則分流
// Enter 走自動分流；右邊兩個按鈕可以強制指定。只開 http(s)，file:、javascript: 等一律拒絕。
const SEARCH = "https://www.google.com/search?q=";
// 並排：開 Chrome 後把它的視窗擺到螢幕一側，和 Herdr 左右並排（用 Chrome 自己的 AppleScript 介面，不需要輔助使用權限）。
//   side："right"｜"left"｜"none"（none＝不擺位置，用 Chrome 目前的視窗）　ratio：視窗佔螢幕寬度的比例　top：距螢幕上緣（避開選單列，瀏海機型調大）
// 終端機 Cmd-click 的連結走 link.js，那邊有同樣的一份設定，要改兩邊。
const DOCK = { side: "none", ratio: 0.45, top: 30 };   // side: "none" 原大小開（預設）；"right"／"left" 並排到螢幕一側
const OPEN_SH = () => `${home()}/.local/share/herdr-decisions/browser/open-chrome.sh`;
const HIST_KEY = "browserHistory";
const HIST_MAX = 12;

// 本機位址（內嵌分頁的對象）；要把別的網域也放進來改這裡
export const isInternal = (url) => {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return /^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])$/.test(h) || h.endsWith(".localhost");
  } catch (_e) { return false; }
};

// 輸入 → { url } 或 { url, search: true }；不能開（非 http(s) 的通訊協定）回傳 null
export function resolve(text) {
  const s = String(text ?? "").trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return /\s/.test(s) ? { url: SEARCH + encodeURIComponent(s), search: true } : { url: s };
  const local = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[::1\])(:\d+)?([/?#]|$)/i.test(s);
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !local) return null;   // file:、javascript:、data: 等
  const hostLike = local || /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]\S*)?$/.test(s);
  if (hostLike && !/\s/.test(s)) return { url: (local ? "http://" : "https://") + s };
  return { url: SEARCH + encodeURIComponent(s), search: true };
}

const loadHist = () => { try { return JSON.parse(localStorage.getItem(HIST_KEY) ?? "[]").filter((u) => typeof u === "string"); } catch (_e) { return []; } };
const saveHist = (list) => { try { localStorage.setItem(HIST_KEY, JSON.stringify(list.slice(0, HIST_MAX))); } catch (_e) {} };
const newId = () => Math.random().toString(36).slice(2, 10);

export default class Browser extends View {
  init(_props, cx) {
    this.hist = loadHist();
    this.error = "";
    this.input = InputState.new({ placeholder: "網址或搜尋文字，Enter 開啟（localhost 開內嵌分頁，其他用 Chrome）" });
    this.input.on("submit", (_e, cx) => this.go(this.input.value(), "auto", cx));
    this.input.focus();
    cx.timer.after(400, () => this.input.focus());
    this.handle = cx.focus_handle();
  }

  // mode: "auto"（本機開內嵌分頁、其他用 Chrome）｜"chrome"｜"tab"
  go(text, mode, cx) {
    const r = resolve(text);
    if (!r) { this.error = "只能開 http(s) 網址"; cx.notify(); return; }
    this.error = "";
    const url = r.url;
    const inTab = mode === "tab" || (mode === "auto" && isInternal(url));
    if (!r.search) { this.hist = [url, ...this.hist.filter((u) => u !== url)].slice(0, HIST_MAX); saveHist(this.hist); }
    if (inTab) {
      const id = newId();
      run("tab.new", { space: spaces().find((s) => s.active)?.id, mod: "browser-tab", name: `bt-${id}`, props: { id, url } });
      closeOverlay(props()?.overlay);
      return;
    }
    cx.spawn(async (cx) => {
      const out = await exec("sh", [OPEN_SH(), url, DOCK.side, String(DOCK.ratio), String(DOCK.top)]).catch(() => null);
      if (out && out.code === 0) closeOverlay(props()?.overlay);
      else { this.error = "開不了 Chrome"; cx.notify(); }
    });
  }

  render() {
    const t = theme();
    const btn = (id, label, onClick, primary) => div().id(id).px(12).h(28).flex().items_center().rounded(6).flex_none().cursor_pointer()
      .border(1).border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_size(12.5).text_color(primary ? t.solid_foreground : t.foreground)
      .hover((s) => s.bg(primary ? t.solid : t.hover)).on_click((_e, cx) => onClick(cx)).child(label);
    const row = (u, i) => h_flex().id(`br-${i}`).h(30).px(10).gap(8).rounded(6).items_center().flex_none().cursor_pointer()
      .hover((s) => s.bg(t.selected)).on_click((_e, cx) => this.go(u, "auto", cx))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(u))
      .child(div().flex_none().text_size(11).text_color(isInternal(u) ? t.accent : t.dim).child(isInternal(u) ? "內嵌" : "Chrome"));
    return v_flex().w_full().bg(t.popover).p(14).gap(10).id("browser").track_focus(this.handle)
      .child(div().text_size(14).font_semibold().text_color(t.foreground).child("瀏覽器"))
      .child(Input.new(this.input).h(30).px(8).rounded(6).border(1).border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child("Enter：本機開內嵌分頁，其他用 Chrome；不是網址就 Google 搜尋"))
        .child(btn("br-tab", "內嵌分頁", (cx) => this.go(this.input.value(), "tab", cx)))
        .child(btn("br-chrome", "在 Chrome 開", (cx) => this.go(this.input.value(), "chrome", cx), true)))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .child(div().text_size(11).text_color(t.dim).child(this.hist.length ? "最近開過" : "還沒有開過的網址"))
      .child(v_flex().id("br-list").gap(1).children(this.hist.map(row)));
  }
}

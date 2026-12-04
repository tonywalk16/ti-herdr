import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, exec, props, spaces, run } from "herdr";

// 瀏覽器 tab：headless Chromium／Chrome 的畫面串流成圖片，滑鼠、滾輪、鍵盤轉送過去，游標形狀跟著頁面變。
// 每個 tab 用 props.id 對應 helper 裡自己的 Chrome 頁面；id 沒給就自己產生。
// 後端：start.sh 啟動 Chrome＋cdp.mjs（127.0.0.1:9334）；畫面是 ~/.config/herdr-app/browser-frames/<id>/f-<n>.jpg，每幀新檔名。
// 開法：tab.new {mod: "browser-tab", name: "bt-<id>", props: {id, url?}}；tab 名稱用 bt-<id>，mod 才找得到自己的 tab 去改名。
const HTTP = "http://127.0.0.1:9334";
const START = `sh "$HOME/.local/share/herdr-decisions/browser/start.sh"`;
const POLL_MS = 120;

const SPECIAL = {
  enter: [13, "Enter", "\r"], backspace: [8, "Backspace"], tab: [9, "Tab"], escape: [27, "Escape"], space: [32, " ", " "],
  left: [37, "ArrowLeft"], up: [38, "ArrowUp"], right: [39, "ArrowRight"], down: [40, "ArrowDown"],
  delete: [46, "Delete"], home: [36, "Home"], end: [35, "End"], pageup: [33, "PageUp"], pagedown: [34, "PageDown"],
};

// 頁面的 CSS cursor → Herdr 游標方法
const CURSORS = {
  pointer: "cursor_pointer", text: "cursor_text", "vertical-text": "cursor_vertical_text", grab: "cursor_grab", grabbing: "cursor_grabbing",
  move: "cursor_move", crosshair: "cursor_crosshair", "not-allowed": "cursor_not_allowed", "no-drop": "cursor_no_drop",
  "col-resize": "cursor_col_resize", "row-resize": "cursor_row_resize", "ew-resize": "cursor_ew_resize", "ns-resize": "cursor_ns_resize",
  copy: "cursor_copy", alias: "cursor_alias", "context-menu": "cursor_context_menu",
};

function normalize(text) {
  const s = String(text ?? "").trim();
  if (!s || /\s/.test(s)) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?/i.test(s)) return null;
  return (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:|\/|$)/i.test(s) ? "http://" : "https://") + s;
}

const newId = () => Math.random().toString(36).slice(2, 10);

export default class BrowserTab extends View {
  init(p, cx) {
    const given = String((p ?? props())?.id ?? "");
    this.id = /^[A-Za-z0-9_-]{1,40}$/.test(given) ? given : newId();
    this.frame = 0;
    this.url = "";
    this.title = "";
    this.cursor = "default";
    this.status = "啟動中…";
    this.size = { width: 0, height: 0 };
    this.sentSize = "";
    this.tabId = null;
    this.closed = false;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "輸入網址，Enter 前往" });
    this.input.on("submit", (_e, cx) => this.go(this.input.value()));
    this.findTab();
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", START], { timeout: 15000 }).catch(() => null);
      const out = (r?.stdout ?? "").trim();
      if (!r || r.code !== 0) { this.status = out === "no-browser" ? "找不到 Chromium 或 Google Chrome" : out === "no-node" ? "找不到 node" : "後端啟動失敗"; cx.notify(); return; }
      this.status = "";
      const first = normalize((p ?? props())?.url);
      if (first) await this.cmd({ t: "nav", url: first });
      cx.notify();
      this.poll(cx);
    });
  }

  // 找出自己所在的 tab：開的時候 tab 名稱是 bt-<id>；找到後記起來（重載後名稱已經是頁面標題，靠記起來的）
  findTab() {
    const key = `browserTab:${this.id}`;
    try { this.tabId = localStorage.getItem(key); } catch (_e) { /* 沒有就找 */ }
    const all = spaces().flatMap((s) => s.tabs ?? []);
    if (this.tabId && !all.some((t) => t.id === this.tabId)) this.tabId = null;
    if (!this.tabId) {
      const t = all.find((x) => x.name === `bt-${this.id}`);
      if (t) {
        this.tabId = t.id;
        try { localStorage.setItem(key, t.id); } catch (_e) { /* 忽略 */ }
      }
    }
    return this.tabId;
  }

  poll(cx) {
    if (this.closed) return;
    cx.timer.after(POLL_MS, (cx) => {
      cx.spawn(async (cx) => {
        try {
          const s = await (await fetch(`${HTTP}/state?id=${this.id}`)).json();
          let dirty = false;
          const w = Math.round(this.size.width), h = Math.round(this.size.height);
          if (w > 100 && h > 100 && (s.w !== w || s.h !== h)) this.cmd({ t: "resize", w, h });   // helper 重啟或大小不同步時補送
          if (s.frame !== this.frame) { this.frame = s.frame; dirty = true; }
          if (s.cursor !== this.cursor) { this.cursor = s.cursor; dirty = true; }
          if (s.url !== this.url) { this.url = s.url; this.input.set_value(s.url); dirty = true; this.rename(); }
          if (s.title !== this.title) { this.title = s.title; this.rename(); }
          if (dirty) cx.notify();
        } catch (_e) { /* helper 還沒好或已結束，下一輪再試 */ }
        this.poll(cx);
      });
    });
  }

  // tab 名稱＝頁面標題（最多 24 字），沒有標題用網域，再沒有用「瀏覽器」。
  rename() {
    if (!this.tabId && !this.findTab()) return;
    let host = "";
    try { host = new URL(this.url).host; } catch (_e) { /* about:blank 等 */ }
    const t = (this.title || host || "瀏覽器").trim();
    run("tab.rename", { id: this.tabId, name: t.length > 24 ? t.slice(0, 23) + "…" : t });
  }

  async cmd(c) {
    try { await fetch(`${HTTP}/cmd?id=${this.id}`, { method: "POST", body: JSON.stringify(c) }); } catch (_e) { /* 忽略 */ }
  }

  go(text) {
    const url = normalize(text);
    if (url) this.cmd({ t: "nav", url });
  }

  key(e) {
    const m = e.modifiers;
    if (m.platform || m.control) return;   // 讓 Herdr 自己的快捷鍵照常運作
    const sp = SPECIAL[e.key];
    const mods = (m.alt ? 1 : 0) | (m.shift ? 8 : 0);
    if (sp) {
      this.cmd({ t: "key", event: { type: "keyDown", key: sp[1], windowsVirtualKeyCode: sp[0], nativeVirtualKeyCode: sp[0], text: sp[2], modifiers: mods } });
      this.cmd({ t: "key", event: { type: "keyUp", key: sp[1], windowsVirtualKeyCode: sp[0], nativeVirtualKeyCode: sp[0], modifiers: mods } });
    } else if (e.key_char) {
      this.cmd({ t: "key", event: { type: "keyDown", key: e.key_char, text: e.key_char, modifiers: mods } });
      this.cmd({ t: "key", event: { type: "keyUp", key: e.key_char, modifiers: mods } });
    }
  }

  // tab 關掉（或 Herdr 結束）時：關掉這個 tab 的 Chrome 頁面；最後一個頁面關掉後 helper 會自己結束。
  async close(_cx) {
    this.closed = true;
    try { localStorage.removeItem(`browserTab:${this.id}`); } catch (_e) { /* 忽略 */ }
    try { await fetch(`${HTTP}/close?id=${this.id}`, { method: "POST", body: "{}" }); } catch (_e) { /* 忽略 */ }
  }

  render() {
    const t = theme();
    const nav = (id, label, c) => div().id(id).w(28).h(26).flex().items_center().justify_center().rounded(6).flex_none().cursor_pointer()
      .text_color(t.foreground).hover((s) => s.bg(t.hover)).on_click(() => this.cmd(c)).child(label);
    const pt = (e) => ({ x: Math.round(e.local_position?.x ?? 0), y: Math.round(e.local_position?.y ?? 0) });
    const btn = (b) => ({ left: "left", right: "right", middle: "middle" })[b] ?? "none";
    let view = div().id("bt-view").flex_1().min_h(0).w_full().bg(t.background).relative().overflow_hidden()
      .on_size_change((size, cx) => {
        this.size = size;
        const w = Math.round(size.width), h = Math.round(size.height), k = `${w}x${h}`;
        if (w > 100 && h > 100 && k !== this.sentSize) { this.sentSize = k; this.cmd({ t: "resize", w, h }); }
        cx.notify();
      })
      .track_focus(this.handle)
      .on_key_down((e) => this.key(e))
      .on_mouse_move((e) => this.cmd({ t: "mouse", type: "mouseMoved", ...pt(e), button: btn(e.pressed_button), buttons: e.pressed_button === "left" ? 1 : 0 }))
      .on_mouse_down("left", (e) => { this.handle.focus(); this.cmd({ t: "mouse", type: "mousePressed", ...pt(e), button: "left", buttons: 1, clickCount: e.click_count }); })
      .on_mouse_up("left", (e) => this.cmd({ t: "mouse", type: "mouseReleased", ...pt(e), button: "left", buttons: 0, clickCount: e.click_count }))
      .on_mouse_down("right", (e) => this.cmd({ t: "mouse", type: "mousePressed", ...pt(e), button: "right", buttons: 2, clickCount: 1 }))
      .on_mouse_up("right", (e) => this.cmd({ t: "mouse", type: "mouseReleased", ...pt(e), button: "right", buttons: 0, clickCount: 1 }))
      .on_scroll_wheel((e) => this.cmd({ t: "wheel", ...pt(e), dx: -e.delta.x, dy: -e.delta.y }));
    const cur = CURSORS[this.cursor];
    if (cur && typeof view[cur] === "function") view = view[cur]();
    if (this.frame > 0) view.child(image(`browser-frames/${this.id}/f-${this.frame}.jpg`).size_full());
    else view.child(div().p(16).text_color(t.dim).child(this.status || "等待畫面…"));
    return v_flex().size_full().bg(t.chrome).id("browser-tab")
      .child(h_flex().h(36).px(8).gap(4).items_center().flex_none()
        .child(nav("bt-back", "‹", { t: "back" })).child(nav("bt-fwd", "›", { t: "forward" })).child(nav("bt-reload", "⟳", { t: "reload" }))
        .child(div().flex_1().child(Input.new(this.input).h(26).px(8).rounded(6).border(1).border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))))
      .child(view);
  }
}

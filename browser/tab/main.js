import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, exec, props, spaces, run } from "herdr";
import net from "net";

// 瀏覽器 tab：headless Chromium／Chrome 的畫面串流成圖片，滑鼠、滾輪、鍵盤轉送過去，游標形狀跟著頁面變。
// 每個 tab 用 props.id 對應 helper 裡自己的 Chrome 頁面；id 沒給就自己產生。
// 後端：start.sh 啟動 Chrome＋cdp.mjs。mod 和 helper 之間是一條持續的 TCP 連線（127.0.0.1:9335，一行一個 JSON）：
//   helper 一有新畫面／網址／標題／游標就推過來；輸入事件也走同一條線。
//   （不用 fetch：mod 裡的 fetch 一次約 140ms、每秒只能約 10 個請求，打字會 lag、畫面只有幾格；TCP 往返不到 1ms。）
// 畫面是 ~/.config/herdr-app/browser-frames/<id>/f-<n>.jpg，每幀新檔名；換圖時上一格留在底下，避免換圖空白造成閃爍。
// 開法：tab.new {mod: "browser-tab", name: "bt-<id>", props: {id, url?}}；tab 名稱用 bt-<id>，mod 才找得到自己的 tab 去改名。
const TCP_PORT = 9335;
const FRAME_MS = 40;   // 換圖最快每 40ms 一次（約 25 格/秒）：圖是非同步載入的，換太快新圖還沒載好、底下也被換掉就會閃空白
const START = `sh "$HOME/.local/share/herdr-decisions/browser/start.sh"`;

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
// helper 推過來的是純 ASCII（非 ASCII 都跳脫成 \uXXXX），所以逐位元組轉字元就夠
const dec = (u) => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return s; };

export default class BrowserTab extends View {
  init(p, cx) {
    const given = String((p ?? props())?.id ?? "");
    this.noId = !/^[A-Za-z0-9_-]{1,40}$/.test(given);   // 從指令面板開的 tab 沒有帶 id（名稱也不是 bt-<id>）
    this.id = this.noId ? newId() : given;
    this.frame = 0;
    this.hist = [];        // 最近顯示過的幾格，墊在最新一格下面
    this.want = 0;         // helper 最新推來的格數
    this.shownAt = 0;
    this.frameTimer = false;
    this.url = "";
    this.title = "";
    this.cursor = "default";
    this.status = "啟動中…";
    this.size = { width: 0, height: 0 };
    this.sentSize = "";
    this.tabId = null;
    this.closed = false;
    this.sock = null;
    this.wq = Promise.resolve();
    this.lastMove = "";
    this.firstUrl = normalize((p ?? props())?.url);
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "輸入網址，Enter 前往" });
    this.input.on("submit", (_e, cx) => this.go(this.input.value()));
    this.findTab();
    cx.spawn(async (cx) => { await this.connectLoop(cx); });
  }

  // 啟動後端並連線；連線斷了（helper 重啟）就再啟動、重連。
  async connectLoop(cx) {
    while (!this.closed) {
      const r = await exec("sh", ["-c", START], { timeout: 15000 }).catch(() => null);
      const out = (r?.stdout ?? "").trim();
      if (!r || r.code !== 0) {
        this.status = out === "no-browser" ? "找不到 Chromium 或 Google Chrome" : out === "no-node" ? "找不到 node" : "後端啟動失敗";
        cx.notify();
        return;
      }
      try {
        this.sock = await net.connect("127.0.0.1", TCP_PORT);
        await this.sock.write(JSON.stringify({ hello: this.id }) + "\n");
        this.status = "";
        if (this.firstUrl) { this.send({ t: "nav", url: this.firstUrl }); this.firstUrl = null; }
        else if (/^https?:\/\//i.test(this.url)) this.send({ t: "nav", url: this.url });   // 後端重啟後頁面是空白的，重新載入原本的網址
        this.sentSize = "";
        if (this.size.width > 100) this.sendSize(this.size);
        cx.notify();
        await this.readLoop(cx);
      } catch (_e) { /* 連不上或斷線：下面重試 */ }
      this.sock = null;
      if (this.closed) break;
      await new Promise((res) => cx.timer.after(500, () => res()));
    }
  }

  async readLoop(cx) {
    let buf = "";
    while (!this.closed) {
      const u = await this.sock.read(65536);
      if (!u) return;
      buf += dec(u);
      let i, last = null;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line) { try { last = JSON.parse(line); } catch (_e) { /* 壞行略過 */ } }
      }
      if (last) this.apply(last, cx);   // 一次讀到好幾筆就只套用最新的
    }
  }

  apply(s, cx) {
    let dirty = false;
    if (s.frame !== undefined) { this.want = s.frame; if (this.showFrame(cx)) dirty = true; }
    if (s.cursor !== undefined && s.cursor !== this.cursor) { this.cursor = s.cursor; dirty = true; }
    if (s.url !== undefined && s.url !== this.url) { this.url = s.url; this.input.set_value(s.url); dirty = true; this.rename(); }
    if (s.title !== undefined && s.title !== this.title) { this.title = s.title; this.rename(); }
    if (dirty) cx.notify();
  }

  // 換圖限速：太快就先記著，等到時間再換成最新的一格
  showFrame(cx) {
    const wait = FRAME_MS - (Date.now() - this.shownAt);
    if (wait > 0) {
      if (!this.frameTimer && this.want !== this.frame) {
        this.frameTimer = true;
        cx.timer.after(wait, (cx) => { this.frameTimer = false; if (this.showFrame(cx)) cx.notify(); });
      }
      return false;
    }
    if (this.want === this.frame) return false;
    this.hist = [this.frame, ...this.hist].filter((n) => n > 0).slice(0, 3);
    this.frame = this.want;
    this.shownAt = Date.now();
    return true;
  }

  // 找出自己所在的 tab：開的時候 tab 名稱是 bt-<id>；找到後記起來（重載後名稱已經是頁面標題，靠記起來的）
  findTab() {
    const key = `browserTab:${this.id}`;
    try { this.tabId = localStorage.getItem(key); } catch (_e) { /* 沒有就找 */ }
    const all = spaces().flatMap((s) => s.tabs ?? []);
    if (this.tabId && !all.some((t) => t.id === this.tabId)) this.tabId = null;
    if (!this.tabId) {
      // 帶 id 開的：靠 tab 名稱 bt-<id> 認；沒帶 id 的：新開的 tab 一定是作用中的那個（init 時還沒被改名、也還沒被切走）
      const t = this.noId ? spaces().find((x) => x.active)?.tabs?.find((x) => x.active) : all.find((x) => x.name === `bt-${this.id}`);
      if (t) {
        this.tabId = t.id;
        try { localStorage.setItem(key, t.id); } catch (_e) { /* 忽略 */ }
      }
    }
    return this.tabId;
  }

  // tab 名稱＝頁面標題（最多 24 字），沒有標題用網域，再沒有用「瀏覽器」。
  rename() {
    if (!this.tabId && !this.findTab()) return;
    let host = "";
    try { host = new URL(this.url).host; } catch (_e) { /* about:blank 等 */ }
    const t = (this.title || host || "瀏覽器").trim();
    run("tab.rename", { id: this.tabId, name: t.length > 24 ? t.slice(0, 23) + "…" : t });
  }

  // 送一個指令給 helper：照順序寫進同一條連線（沒連上就丟掉）
  send(c) {
    const s = this.sock;
    if (!s) return;
    const line = JSON.stringify(c) + "\n";
    this.wq = this.wq.then(() => s.write(line)).catch(() => {});
  }

  sendSize(size) {
    const w = Math.round(size.width), h = Math.round(size.height), k = `${w}x${h}`;
    if (w > 100 && h > 100 && k !== this.sentSize) { this.sentSize = k; this.send({ t: "resize", w, h }); }
  }

  go(text) {
    const url = normalize(text);
    if (url) this.send({ t: "nav", url });
  }

  key(e) {
    const m = e.modifiers;
    if (m.platform || m.control) return;   // 讓 Herdr 自己的快捷鍵照常運作
    const sp = SPECIAL[e.key];
    const mods = (m.alt ? 1 : 0) | (m.shift ? 8 : 0);
    if (sp) {
      this.send({ t: "key", event: { type: "keyDown", key: sp[1], windowsVirtualKeyCode: sp[0], nativeVirtualKeyCode: sp[0], text: sp[2], modifiers: mods } });
      this.send({ t: "key", event: { type: "keyUp", key: sp[1], windowsVirtualKeyCode: sp[0], nativeVirtualKeyCode: sp[0], modifiers: mods } });
    } else if (e.key_char) {
      this.send({ t: "key", event: { type: "keyDown", key: e.key_char, text: e.key_char, modifiers: mods } });
      this.send({ t: "key", event: { type: "keyUp", key: e.key_char, modifiers: mods } });
    }
  }

  // tab 關掉（或 Herdr 結束）：關連線。helper 看到連線斷了、3 秒內沒有重連，就關掉這個 tab 的 Chrome 頁面
  // （重新載入 mod 時會馬上用同一個 id 重連，頁面不會掉）；最後一個頁面關掉後 helper 與 Chrome 一起結束。
  async close(_cx) {
    this.closed = true;
    try { localStorage.removeItem(`browserTab:${this.id}`); } catch (_e) { /* 忽略 */ }
    try { this.sock?.close(); } catch (_e) { /* 忽略 */ }
  }

  render() {
    const t = theme();
    const nav = (id, label, c) => div().id(id).w(28).h(26).flex().items_center().justify_center().rounded(6).flex_none().cursor_pointer()
      .text_color(t.foreground).hover((s) => s.bg(t.hover)).on_click(() => this.send(c)).child(label);
    const pt = (e) => ({ x: Math.round(e.local_position?.x ?? 0), y: Math.round(e.local_position?.y ?? 0) });
    const btn = (b) => ({ left: "left", right: "right", middle: "middle" })[b] ?? "none";
    const layer = (n) => image(`browser-frames/${this.id}/f-${n}.jpg`).absolute().inset_0().size_full();
    let view = div().id("bt-view").flex_1().min_h(0).w_full().bg(t.background).relative().overflow_hidden()
      .on_size_change((size, cx) => { this.size = size; this.sendSize(size); cx.notify(); })
      .track_focus(this.handle)
      .on_key_down((e) => this.key(e))
      .on_mouse_move((e) => {
        const p = pt(e), k = `${p.x},${p.y},${e.pressed_button ?? ""}`;
        if (k === this.lastMove) return;   // 位置沒變就不送
        this.lastMove = k;
        this.send({ t: "mouse", type: "mouseMoved", ...p, button: btn(e.pressed_button), buttons: e.pressed_button === "left" ? 1 : 0 });
      })
      .on_mouse_down("left", (e) => { this.handle.focus(); this.send({ t: "mouse", type: "mousePressed", ...pt(e), button: "left", buttons: 1, clickCount: e.click_count }); })
      .on_mouse_up("left", (e) => this.send({ t: "mouse", type: "mouseReleased", ...pt(e), button: "left", buttons: 0, clickCount: e.click_count }))
      .on_mouse_down("right", (e) => this.send({ t: "mouse", type: "mousePressed", ...pt(e), button: "right", buttons: 2, clickCount: 1 }))
      .on_mouse_up("right", (e) => this.send({ t: "mouse", type: "mouseReleased", ...pt(e), button: "right", buttons: 0, clickCount: 1 }))
      .on_scroll_wheel((e) => this.send({ t: "wheel", ...pt(e), dx: -e.delta.x, dy: -e.delta.y }));
    const cur = CURSORS[this.cursor];
    if (cur && typeof view[cur] === "function") view = view[cur]();
    if (this.frame > 0) {
      for (const n of [...this.hist].reverse()) view.child(layer(n));   // 舊的墊底，最新一格載入完才蓋掉，不閃
      view.child(layer(this.frame));
    } else view.child(div().p(16).text_color(t.dim).child(this.status || "等待畫面…"));
    return v_flex().size_full().bg(t.chrome).id("browser-tab")
      .child(h_flex().h(36).px(8).gap(4).items_center().flex_none()
        .child(nav("bt-back", "‹", { t: "back" })).child(nav("bt-fwd", "›", { t: "forward" })).child(nav("bt-reload", "⟳", { t: "reload" }))
        .child(div().flex_1().child(Input.new(this.input).h(26).px(8).rounded(6).border(1).border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))))
      .child(view);
  }
}

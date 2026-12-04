// 瀏覽器 tab 的輔助程式：連到 Chrome 的遠端除錯埠（CDP），每個 Herdr 瀏覽器 tab（以 id 區分）一個獨立的 Chrome 頁面。
//   - 畫面（Page.startScreencast）存成 <framesDir>/<id>/f-<n>.jpg（每幀新檔名，避開圖片依檔名快取；只留最近 30 張（圖是非同步載入，留太少載入慢時檔案已被刪））
//   - 127.0.0.1:<httpPort>：GET /state?id=、POST /cmd?id=（導覽、滑鼠、滾輪、鍵盤、改大小）、POST /close?id=
//   - 第一次用到某個 id 才建立頁面；超過 IDLE_MS 沒人來問（mod 每 0.12 秒輪詢一次，tab 關了或 Herdr 結束就不會再問）就關掉那個頁面；
//     最後一個頁面關掉後 3 秒，關閉 Chrome 並結束（下次開 tab 由 start.sh 重新啟動）。tab 不是作用中時 mod 的 close() 不會被呼叫，所以靠這個清
// 用法：node cdp.mjs <cdpPort> <httpPort> <framesDir>
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";

const [cdpPort, httpPort, framesDir] = [process.argv[2], process.argv[3], process.argv[4]];
fs.mkdirSync(framesDir, { recursive: true });   // 清空舊畫面放在端口綁好之後（見下面），避免第二個 helper 啟動失敗前先把正在用的畫面刪掉

const IDLE_MS = 15000;
const SAFE_ID = /^[A-Za-z0-9_-]{1,40}$/;
let ws, seq = 0, quitTimer = null;
const quit = async () => { await send("Browser.close"); process.exit(0); };
let readyResolve;
const ready = new Promise((r) => (readyResolve = r));   // 啟動清理完成前，連線與請求都先等著，免得剛開的頁面被清理一起關掉
const pending = new Map();
const tabs = new Map();        // id -> tab
const bySession = new Map();   // sessionId -> tab

const send = (method, params = {}, sessionId) => new Promise((res) => {
  const id = ++seq;
  pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});

async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const v = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
      if (v.webSocketDebuggerUrl) return v.webSocketDebuggerUrl;
    } catch (_e) { /* 還沒好 */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Chrome 的遠端除錯埠連不上");
}

ws = new WebSocket(await connect());
await new Promise((r) => (ws.onopen = r));
ws.onclose = () => process.exit(0);   // Chrome 關掉，helper 跟著結束
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); return; }
  const tab = bySession.get(d.sessionId);
  if (!tab) return;
  if (d.method === "Page.screencastFrame") {
    const n = ++tab.frame;
    const file = path.join(tab.dir, `f-${n}.jpg`);
    fs.writeFileSync(file + ".tmp", Buffer.from(d.params.data, "base64"));
    fs.renameSync(file + ".tmp", file);
    fs.rmSync(path.join(tab.dir, `f-${n - 30}.jpg`), { force: true });
    send("Page.screencastFrameAck", { sessionId: d.params.sessionId }, tab.session);
    push(tab);
  } else if (d.method === "Page.frameNavigated" && !d.params.frame.parentId) {
    tab.info.url = d.params.frame.url;
    push(tab);
  } else if (d.method === "Page.domContentEventFired" || d.method === "Page.loadEventFired") {
    send("Runtime.evaluate", { expression: "document.title" }, tab.session).then((r) => { tab.info.title = r?.result?.value ?? ""; push(tab); });
  }
};

const ascii = (o) => JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
function push(tab) {
  if (!tab.sock || tab.sock.destroyed || tab.pushTimer) return;
  tab.pushTimer = setTimeout(() => {
    tab.pushTimer = null;
    if (tab.sock && !tab.sock.destroyed) tab.sock.write(ascii({ frame: tab.frame, ...tab.info }) + "\n");
  }, 16);
}

async function start(tab, w, h) {
  tab.info.w = w; tab.info.h = h;
  push(tab);
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }, tab.session);
  await send("Page.stopScreencast", {}, tab.session);
  await send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: w, maxHeight: h, everyNthFrame: 1 }, tab.session);
}

const opening = new Map();
async function open(id) {
  if (tabs.has(id)) return tabs.get(id);
  if (opening.has(id)) return opening.get(id);
  const p = (async () => {
    clearTimeout(quitTimer);
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const dir = path.join(framesDir, id);
    fs.mkdirSync(dir, { recursive: true });
    const tab = { id, targetId, session: sessionId, dir, frame: 0, info: { url: "", title: "", w: 0, h: 0, cursor: "default" }, seen: {}, cursorBusy: false, last: Date.now() };
    tabs.set(id, tab); bySession.set(sessionId, tab);
    await send("Page.enable", {}, sessionId);
    await send("Runtime.enable", {}, sessionId);
    await start(tab, 1000, 700);
    return tab;
  })();
  opening.set(id, p);
  try { return await p; } finally { opening.delete(id); }
}

setInterval(() => {
  for (const tab of [...tabs.values()]) {
    if (tab.sock && !tab.sock.destroyed) tab.last = Date.now();
    if (Date.now() - tab.last > IDLE_MS) closeTab(tab.id);
  }
}, 5000);

async function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  tabs.delete(id); bySession.delete(tab.session);
  await send("Target.closeTarget", { targetId: tab.targetId });
  fs.rmSync(tab.dir, { recursive: true, force: true });
  if (tabs.size === 0) {
    quitTimer = setTimeout(quit, 3000);
  }
}

// 游標形狀：問頁面「滑鼠下面的元素 cursor 是什麼」（節流：同時只問一個）
async function probeCursor(tab, x, y) {
  if (tab.cursorBusy) return;
  tab.cursorBusy = true;
  try {
    // CSS 的 cursor 常是 auto（連結、輸入框都是），真正的手指／I 形游標是瀏覽器自己判斷的，所以 auto 時依元素種類推斷
    const expr = `(()=>{const e=document.elementFromPoint(${Number(x) | 0},${Number(y) | 0});if(!e)return "default";
      const c=getComputedStyle(e).cursor;if(c!=="auto")return c;
      if(e.closest('a[href],button,summary,select,label[for],input[type=button],input[type=submit],input[type=checkbox],input[type=radio],[role=button],[role=link],[onclick]'))return "pointer";
      if(e.closest('input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=""],[contenteditable=true]'))return "text";
      for(const n of e.childNodes)if(n.nodeType===3&&n.textContent.trim())return "text";
      return "default"})()`;
    const r = await send("Runtime.evaluate", { expression: expr }, tab.session);
    const cur = r?.result?.value ?? "default";
    if (cur !== tab.info.cursor) { tab.info.cursor = cur; push(tab); }
  } finally { tab.cursorBusy = false; }
}

async function cmd(tab, c) {
  const k = c.t === "mouse" ? `mouse:${c.type}` : c.t;
  tab.seen[k] = (tab.seen[k] ?? 0) + 1;   // 除錯：收到各種指令幾次
  const s = tab.session;
  switch (c.t) {
    case "nav": return send("Page.navigate", { url: String(c.url) }, s);
    case "resize": return start(tab, Math.max(200, c.w | 0), Math.max(150, c.h | 0));
    case "mouse":
      if (c.type === "mouseMoved") probeCursor(tab, c.x, c.y);
      return send("Input.dispatchMouseEvent", { type: c.type, x: c.x, y: c.y, button: c.button ?? "none", buttons: c.buttons ?? 0, clickCount: c.clickCount ?? 0 }, s);
    case "wheel": return send("Input.dispatchMouseEvent", { type: "mouseWheel", x: c.x, y: c.y, deltaX: c.dx ?? 0, deltaY: c.dy ?? 0 }, s);
    case "key": return send("Input.dispatchKeyEvent", c.event, s);
    case "back": return send("Runtime.evaluate", { expression: "history.back()" }, s);
    case "forward": return send("Runtime.evaluate", { expression: "history.forward()" }, s);
    case "reload": return send("Page.reload", {}, s);
  }
}

const tcpServer = net.createServer((sock) => {
  sock.setNoDelay(true);
  let buf = "", tab = null, chain = Promise.resolve();
  const handle = async (line) => {
    await ready;
    let m; try { m = JSON.parse(line); } catch (_e) { return; }
    if (m.ping !== undefined) { sock.write(JSON.stringify({ pong: m.ping }) + "\n"); return; }
    if (m.hello !== undefined) {
      if (!SAFE_ID.test(String(m.hello))) return sock.destroy();
      tab = await open(String(m.hello));
      tab.sock = sock; tab.last = Date.now();
      push(tab); return;
    }
    if (tab) { tab.last = Date.now(); await cmd(tab, m); }
  };
  sock.on("data", (d) => {
    buf += d.toString("utf8");
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      chain = chain.then(() => handle(line)).catch(() => {});   // 指令照順序處理
    }
  });
  sock.on("close", () => {
    if (!(tab && tab.sock === sock)) return;
    tab.sock = null;
    // 連線斷了：3 秒內沒有同一個 id 重連（重載 mod 會馬上重連），就當 tab 關了，關掉它的頁面
    const t = tab;
    setTimeout(() => { if (tabs.get(t.id) === t && !t.sock) closeTab(t.id); }, 3000);
  });
  sock.on("error", () => {});
});

quitTimer = setTimeout(quit, 60000);   // 啟動後 60 秒內沒有人開頁面（例如 herdr-app check 順手啟動的），自己結束

const httpServer = http.createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  const u = new URL(req.url, "http://x");
  const id = u.searchParams.get("id") ?? "";
  await ready;
  const fail = (code, msg) => { res.statusCode = code; res.end(JSON.stringify({ error: msg })); };
  if (u.pathname === "/ping") return res.end("{}");
  if (!SAFE_ID.test(id)) return fail(400, "bad id");
  try {
    if (req.method === "GET" && u.pathname === "/state") {
      const tab = await open(id);
      tab.last = Date.now();
      return res.end(JSON.stringify({ frame: tab.frame, ...tab.info, seen: tab.seen }));
    }
    if (req.method === "POST" && u.pathname === "/close") { await closeTab(id); return res.end('{"ok":true}'); }
    if (req.method === "POST" && u.pathname === "/cmd") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const tab = await open(id);
      tab.last = Date.now();
      await cmd(tab, JSON.parse(body));
      return res.end('{"ok":true}');
    }
    fail(404, "not found");
  } catch (e) { fail(400, String(e)); }
});

// 已經有另一個 helper 佔著端口：直接結束，不碰 Chrome（否則會把正在用的頁面一起關掉）
for (const srv of [tcpServer, httpServer]) srv.on("error", () => process.exit(0));
await Promise.all([
  new Promise((res) => tcpServer.listen(Number(httpPort) + 1, "127.0.0.1", res)),
  new Promise((res) => httpServer.listen(Number(httpPort), "127.0.0.1", res)),
]);

// 端口綁好、確定自己是唯一的 helper 之後，才清掉舊畫面，並把 Chrome 裡殘留的舊頁面（上一個 helper 崩潰或被殺掉時留下的）關掉，
// 只留一個空白頁讓 Chrome 不會結束；殘留的頁面多了，後來開的頁面會沒有畫面輸出。
{
  for (const f of fs.readdirSync(framesDir)) fs.rmSync(path.join(framesDir, f), { recursive: true, force: true });
  const { targetInfos } = await send("Target.getTargets");
  const pages = (targetInfos ?? []).filter((t) => t.type === "page");
  for (const t of pages.slice(1)) await send("Target.closeTarget", { targetId: t.targetId });
}
readyResolve();

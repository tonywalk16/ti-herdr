import { exec, run, home } from "herdr";

// 終端機裡 Cmd-click 的 http(s) 連結：本機位址（localhost、127.x…）開 Herdr 內嵌分頁，其他交給 Chromium／Google Chrome。
// 規則和 main.js 的 isInternal 一致（link.js 只能 import "herdr"，所以複製一份）。
// 並排設定和 main.js 的 DOCK 一致（link.js 只能 import "herdr"，所以複製一份，要改兩邊）
const DOCK = { side: "none", ratio: 0.45, top: 30 };   // side: "none" 原大小開（預設）；"right"／"left" 並排到螢幕一側
const OPEN_SH = () => `${home()}/.local/share/herdr-decisions/browser/open-chrome.sh`;
const isInternal = (url) => {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return /^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])$/.test(h) || h.endsWith(".localhost");
  } catch (_e) { return false; }
};

export async function handleLink(click) {
  const link = click.link;
  if (link.kind !== "url" || !/^https?:\/\//i.test(link.url)) return "pass";
  if (isInternal(link.url)) {
    const id = Math.random().toString(36).slice(2, 10);
    run("tab.new", { space: click.source.space ?? undefined, mod: "browser-tab", name: `bt-${id}`, props: { id, url: link.url } });
    return "handled";
  }
  const r = await exec("sh", [OPEN_SH(), link.url, DOCK.side, String(DOCK.ratio), String(DOCK.top)]).catch(() => null);
  return r && r.code === 0 ? "handled" : "pass";
}

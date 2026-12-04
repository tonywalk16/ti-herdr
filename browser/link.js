import { exec } from "herdr";

// 終端機裡 Cmd-click 的 http(s) 連結，交給 Chromium 系瀏覽器開（有 Chromium 用 Chromium，否則 Google Chrome，再不行用系統預設）。
// 和 main.js 的 openUrl 是同一段，link.js 只能 import "herdr"，所以複製一份。
const OPEN = 'for a in "Chromium" "Google Chrome"; do [ -d "/Applications/$a.app" ] && exec open -a "$a" "$1"; done; exec open "$1"';

export async function handleLink(click) {
  const link = click.link;
  if (link.kind !== "url" || !/^https?:\/\//i.test(link.url)) return "pass";
  const r = await exec("sh", ["-c", OPEN, "sh", link.url]).catch(() => null);
  return r && r.code === 0 ? "handled" : "pass";
}

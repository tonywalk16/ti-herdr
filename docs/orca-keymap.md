# Orca → Herdr 快捷鍵對照

## 依據（怎麼查到的）

1. 官方文件（onorca.dev/docs）**和原始碼不一致**：文件寫分割是 `Cmd-\`，原始碼是 `Cmd-D`。以原始碼為準。
2. 原始碼取自 GitHub `stablyai/orca` 的 **`v1.4.287` 標籤**（與本機安裝的 Orca 版本相同），
   `src/shared/keybindings/definitions-core-1…4.ts`，共 105 個動作，其中 87 個在 macOS 有預設綁定；
   105 個動作 ID 都能在已安裝的 app 裡找到。
3. 實際生效的值還要看使用者設定檔（`~/Library/Application Support/orca/profiles/local-default/` 的
   `profile-state.db` → `settings`）：`searchKeybindingSeed = "legacy"`，所以搜尋類用**舊綁定**：
   跳轉面板是 **Cmd-J**（新預設是 Cmd-K），Cmd-K 是清除終端機。`tabSwitchKeybindingSeed = "done"`，用新預設。
   沒有任何自訂覆寫。

## 已對進 Herdr（`keys.json`）

| Orca（macOS） | 功能 | Herdr 綁定 | 備註 |
|---|---|---|---|
| Cmd-J | 跳轉面板（worktree / tab / 最近） | `cmd-j` → `mod.open:tab-overview` | 我們的「全部 Tab」清單（不折疊、看得出各 tab 在做什麼）；原本的 picker 在 `cmd-p` |
| Cmd-1…9 | 選 worktree | `cmd-N` → `space.select:N` | **Herdr 原本是 tab**，已對調 |
| Ctrl-1…9 | 選 tab | `ctrl-N` → `tab.select:N` | **Herdr 原本是 space**，已對調 |
| Cmd-Shift-↑ / ↓ | 上 / 下一個 worktree | `space.prev` / `space.next` | |
| Cmd-Alt-[ / ] | 上 / 下一個 tab（同類型） | `tab.prev` / `tab.next` | Herdr 原本是 space 切換 |
| Cmd-Shift-[ / ] | 上 / 下一個 tab（全部類型） | `tabs-custom.prev` / `tabs-custom.next` | 在第二列所有空間的 tab 上輪替（Herdr 原本只在目前空間） |
| Ctrl-PageUp / Down | 上 / 下一個終端機 tab | `tab.prev` / `tab.next` | |
| Cmd-R | 重新命名 tab | `tab.rename` | Herdr 另有 f2 |
| Cmd-Alt-R | 重新命名 worktree | `space.rename` | Herdr 另有 shift-f2 |
| Cmd-L | 右側欄開關 | `layout.toggle:panel` | |
| Cmd-Shift-E | 顯示檔案總管 | `layout.select`（`panel-body` → `files`） | 右側欄要先開著 |
| Cmd-Shift-G | 顯示 Source Control | `layout.select`（`panel-body` → `changes`） | 右側欄要先開著 |
| Cmd-K | 清除終端機（舊綁定） | 終端機內 `send:\f`（Ctrl-L） | 近似：靠程式自己重繪 |
| Cmd-Alt-T | 新 agent 分頁 | `tab.new`，`argv: ["claude"]` | 預設 agent 我假設是 claude |

Herdr 本來就一致、不用改：Cmd-T 新 tab、Cmd-W 關 tab、Cmd-D / Cmd-Shift-D 分割、Cmd-B 左側欄、
Cmd-, 設定、Cmd-F 搜尋、Cmd-C/V/A、Cmd-= / - / 0 縮放、Cmd-Shift-Enter 展開窗格。

## 沒有對進去的

| Orca | 原因 |
|---|---|
| Cmd-P 開檔（Go to File） | Herdr 沒有檔案快速開啟；`cmd-p` 目前仍是 picker |
| Cmd-Shift-F 搜尋面板、Cmd-Shift-I Ports | Herdr 沒有對應面板 |
| Cmd-Alt-←/→ worktree 歷史上一頁/下一頁 | 與 Herdr 的 `pane.go:left/right` 衝突，且沒有「歷史」功能 |
| Cmd-N / Cmd-Shift-N 建立 worktree | Herdr 的 `cmd-n` 是新增 space；建立 git worktree 要走 `worktree` mod 的對話框（需要參數），尚未綁 |
| Cmd-Shift-T 重開關閉的 tab、Cmd-Shift-J 切換聊天介面、瀏覽器相關 | 沒有對應功能 |
| Cmd-[ / ] 切換窗格焦點 | Herdr 的 `cmd-[ ]` 是 agent 切換；窗格只有方向鍵版本 |

## 還沒驗證

- 這些按鍵只確認了 `keys.json` 無錯誤，**沒有實際按過**。
- Orca 的 Cmd-Alt-[ ]（同類型）與 Cmd-Shift-[ ]（全部類型）在 Herdr 是同一個動作，因為 Herdr 沒有 tab 類型的區分。

## 側欄頁籤的鍵（之後加的，使用者已實際按過）

右側欄已移除，Files／Changes／待決策搬到左側欄頁籤（`sidebar-stack`）。

| 鍵 | 動作 |
|---|---|
| `cmd-shift-e` | Files（Orca 的 Explorer；原本指向已移除的 `panel-body`，已改指側欄頁籤） |
| `cmd-shift-g` | Changes（Orca 的 Source Control，同上） |
| `ctrl-alt-]` / `ctrl-alt-[` | 下一個／上一個頁籤（`sidebar-tabs.next` / `.prev`，到頭繞回） |
| `ctrl-alt-1…4` | 空間／待決策／Files／Changes（`sidebar-tabs.go:<id>`） |
| `ctrl-alt-←/→` | 同上下一個／上一個，但使用者按了沒反應（原因未知），實際請用 `[` `]` |

窄條（側欄小於 160px）時切頁籤會先展開側欄。`cmd-l`（`layout.toggle:panel`）仍指向已移除的面板，沒作用。

## 還原

`~/.config/herdr-app/keys.json.bak-before-orca-20261204`（最初的 Herdr 預設）、
`keys.json.bak-before-orca-step2-20261204`（只加了 4 個鍵的版本）。

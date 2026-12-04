# 交接：Herdr 客製（herdr 專案）

給接手的 session：先讀這份，再讀 `README.md`（設計與用法都在裡面）。專案是 `~/Documents/works/code/herdr`（git，main 分支），
**專案是唯一的來源**，`install.sh` 把它裝到 `~/.config/herdr-app/` 與 `~/.local/share/herdr-decisions/`。

## 目標（使用者要的）
1. Herdr.app 行為／外觀像 Orca（鍵位、深色主題）— 已完成。
2. 「待決策」收件匣：任何 Claude Code session 沒被回答的問題都留著，直到明確解決；卡片清楚、有建議選項按鈕、可直接回覆；
   回覆不受 session 忙碌影響，會排隊並帶識別碼；相似題由提問的 agent 用 `（同 Q-xxxx）` / `Q-xxxx 已解決` 自己整併。
3. 左側欄頁籤（空間／待決策／Files／Changes）、窄條模式、hover 暫時展開、`≡` 選單。
4. Spaces 的 `＋` 開「新增空間」視窗（推薦資料夾、批量勾選）。
5. 終端機右鍵選單可複製 Claude Code session 名稱／ID。

## 目前狀態
- 以上全部已實作、已提交；最新提交見 `git log`。
- 已由使用者實際驗證：窄條 hover 提示、新增空間（批量）、右鍵複製 session 名稱、側欄頁籤快捷鍵。
- 做法重點與限制都寫在 `README.md`；內建 mod 的補丁在 `patches/rail.py`（Herdr 更新後可能被蓋掉，重跑 `python3 -I patches/rail.py`）。

## 還沒驗證／已知問題（接手可以先做這些）
- **側欄頁籤快捷鍵**：已驗證可用：`ctrl-alt-]` / `ctrl-alt-[`（左右循環）、`ctrl-alt-1…4`、`cmd-shift-e`、`cmd-shift-g`。
  `ctrl-alt-←/→` 按了沒反應（原因未知，指令 `herdr-app do sidebar-tabs.next` 是通的，推測按鍵被系統攔走）；綁定還留著，要清掉可從 `keys.json` 刪。
- hover 暫時展開：行為與「勾選有沒有記住」未驗證。
- `≡` 選單從窄條實際點開（高度 280）、展開時頂端列 `≡` 的點擊。
- 待決策：權限卡片（允許／拒絕）、多選題／多題一起問、重新載入後草稿還原、session 忙碌時「排隊保留」路徑、`（同 Q-xxxx）` 經真實 hook 的情況（只模擬過）。
- Changes 頁籤的小圓點：測試時 session 所在目錄不是 git repo，沒實測。
- `cmd-l`（`layout.toggle:panel`）指向已移除的面板，沒作用；要不要改綁別的請問使用者。

## 規則與坑
- 使用者要求：對話一律用繁體中文（程式碼、指令、路徑不翻）；沒被要求的修改／刪除先問；不外洩敏感資訊；明顯的後續要主動做。
- 改 mod 檔請用原地寫入（`cat 來源 > 目的`），Herdr 才會熱重載；`herdr-app check <mod 路徑>` 只檢查語法，執行期錯誤要看 `herdr-app status`。
- 版面檔 `layouts/.state/` 不要手改；窄條判斷是側欄 < 160px。
- 向使用者提問時：寫成條列選項；要重問同一件事就加 `（同 Q-xxxx）`，不需要的題目寫 `Q-xxxx 已解決`（訊息最後 12 行內）。

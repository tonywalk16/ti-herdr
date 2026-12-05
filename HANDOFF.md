# 交接：Herdr 客製（herdr 專案）

給接手的 session：先讀這份，再讀 `README.md`（設計與用法都在裡面）。專案是 `~/Documents/works/code/herdr`（git，main 分支），
**專案是唯一的來源**，`install.sh` 把它裝到 `~/.config/herdr-app/` 與 `~/.local/share/herdr-decisions/`。

## 目標（使用者要的）
1. Herdr.app 行為／外觀像 Orca（鍵位、深色主題）— 已完成。
2. 「待決策」收件匣：任何 Claude Code session 沒被回答的問題都留著，直到明確解決；卡片清楚、有建議選項按鈕、可直接回覆；
   回覆不受 session 忙碌影響，會排隊並帶識別碼；相似題由提問的 agent 用 `（同 Q-xxxx）` / `Q-xxxx 已解決` 自己整併。
3. 左側欄頁籤（空間／待決策／Files／Changes）、窄條模式、hover 暫時展開、`≡` 選單。空間列表依「repo 的上一層資料夾」分組（折疊、右鍵改別名、拖曳排序，`rail.py` 補丁，`ALPHA` 可關，合成進 `spaces-custom`）；畫面與分組已實測，標題的拖曳與右鍵改別名已由使用者確認。另有「頂部工具列」版面（`layouts/main-decisions-top.json`，`ctrl-shift-l` 切換）：沒有左側欄；第一列 space 列，第二列左半 tab、右半 搜尋／Agents▾／待決策▾／Files▾／Changes▾／≡／＋（新增 tab，最右邊）；右半工具區的 mod 就是 `sidebar-tabs`（快捷鍵 `sidebar-tabs.*` 才收得到，在這個版面改成開面板；面板對齊右上角、同一時間只開一個）。按鈕與 space 列的點擊已由使用者確認正常；快捷鍵已用 `herdr-app do` 實測，鍵盤本身（ctrl-alt-1…4、左右）與面板位置在不同縮放下的對齊，尚未由使用者確認。
4. Spaces 的 `＋` 開「新增空間」視窗（推薦資料夾、批量勾選）。
5. 終端機右鍵選單可複製 Claude Code session 名稱／ID。
6. 瀏覽器入口（見 README「browser」）：一個入口自動分流——本機（localhost 等）開內嵌 tab（headless Chrome 截圖串流，mod 與 helper 之間用持續的 TCP 連線），其他網址用使用者平常的 Chrome；不是網址就 Google 搜尋。`＋`、`≡` 選單與指令面板都有入口。使用者評估過內嵌 tab 的使用水準不夠好（延遲、輸入法、登入），所以只留給 localhost 與文件。並排功能做了但預設關閉（使用者覺得並排後畫面太小）：`DOCK.side` 在 `browser/main.js` 與 `link.js`，預設 `none`，改 `right`／`left` 即啟用，實作 `browser/open-chrome.sh`，已實測。
7. 待決策：同題自動收斂（`record.py` 的 `same_question`）、選項標「（建議）」會凸顯。
8. 全部 Tab：`cmd-j` 清單（`overview/`）；第二列混合所有空間的 tab（空間第一個 shell 當錨點隱藏、最後一個 tab 不畫 ✕、`cmd-w` 先確認）。使用者用過說 ok（見 README「全部 Tab」）。

## 目前狀態（2026-12-05 重新確認）
- 以上全部已實作、已提交並推到 `origin/main`（最新提交見 `git log`）。
- 安裝副本（5 個 mod、版面檔、`record.py`、主題、`keys.json`）與專案逐一比對一致；`herdr-app status` 無錯誤；hook 已接上；五個內建 mod 以 `<名稱>-custom` 副本運作（`patches/synth.py`）。
- 使用者表示先前列為「還沒驗證」的項目都已實際測試過：hover 暫時展開、`≡` 選單、待決策（權限卡片、多選題、排隊保留、`（同 Q-xxxx）`、草稿還原）、Changes 小圓點。逐項結果沒有另外記錄。
- 做法重點與限制都寫在 `README.md`；內建 mod 的補丁定義在 `patches/rail.py`，由 `patches/synth.py` 合成 `-custom` 副本、版面指向副本；Herdr 每次啟動都會把內建 mod 換回原版，所以**不要直接改內建 mod**，也不用「更新後重跑補丁」。守護 LaunchAgent 負責承接上游更新（見 README「內建 mod 的修改」）。

## 還在懸而未決
- 遠端連線已開通並由手機（Herdr app）實測連進來；已設定蓋上蓋子也不睡眠（`pmset disablesleep 1`，見 README）；尚未實際蓋上蓋子測過連線是否不斷。
- **重開機接回 Claude 對話（`resume/`）還沒真的重開機實測**：邏輯與真實 `hc send` 都測過，下次重開機後看 `~/.local/state/herdr-resume/restore.log` 與是否真的接回。
- Tailscale 設定裡有一個 **Funnel**（`https://ti-air.tail64144d.ts.net:10000` → 本機 8794、`/a2a` → 9901）是對整個網際網路公開的，與 Herdr 無關、我沒動；使用者已決定保留（2026-12-05），不要再問、不要動。
- 守護的「合併失敗自動退回」「通知」兩條路徑只在隔離目錄測過（`merged`／`conflict`／`fail`／`digest` 都有），沒有在真實的 Herdr 更新上跑過。
- `ctrl-alt-←/→` 按了沒反應（指令 `herdr-app do sidebar-tabs.next` 是通的，推測按鍵被系統攔走）；可用的是 `ctrl-alt-]` / `ctrl-alt-[`。綁定還留著，要不要從 `keys.json` 刪請問使用者。
- `cmd-l`（`layout.toggle:panel`）指向已移除的面板，沒作用；要改綁別的（例如聚焦瀏覽器 tab 網址列）或刪除請問使用者。
- `space-add` 的 `herdr-app check` 會出現 WARN（reload 後有背景工作被擱置，要在 `init()` 重新註冊）；不是錯誤，狀態無異常，尚未處理。
- 瀏覽器 tab 尚未做：中文輸入法、複製貼上、檔案下載／上傳、每個 tab 獨立的 profile。Google 登入會被擋（headless），見 README。
- 「把真的 Chrome 視窗嵌進 pane」做不到（Herdr mod 沒有原生視窗嵌入，macOS 也不允許把別的程式視窗塞進來）；只可能做成一個「跟著 pane 位置移動的浮動視窗」，需要輔助使用權限、脆弱，沒做。
- `decisions/mod/gpui-kit.d.ts` 與 `jsconfig.json` 是 Herdr 自己產生的，已列入 `.gitignore`，不要提交。

## 規則與坑
- 使用者要求：對話一律用繁體中文（程式碼、指令、路徑不翻）；沒被要求的修改／刪除先問；不外洩敏感資訊；明顯的後續要主動做。
- 改內建 mod 的補丁（`patches/rail.py`）後跑 `sh patches/install-guard.sh`，synth 會依基底重建沒被手動改過的副本；兩個補丁改到同一行時，後面的會「套不上」而副本不動（要把它們寫在同一段）。
- 改 mod 檔請用原地寫入（`cat 來源 > 目的`），Herdr 才會熱重載；`herdr-app check <mod 路徑>` 只檢查語法，執行期錯誤要看 `herdr-app status`。
- 版面檔 `layouts/.state/` 不要手改；窄條判斷是側欄 < 160px。
- 向使用者提問時：寫成條列選項；要重問同一件事就加 `（同 Q-xxxx）`，不需要的題目寫 `Q-xxxx 已解決`（訊息最後 12 行內）。

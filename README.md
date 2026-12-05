# herdr

Herdr.app（`~/.config/herdr-app/`）的客製化：把介面和習慣調成接近 Orca，並補上 Herdr 沒有的功能。
這個資料夾是原始碼；安裝後 `~/.config` 與 `~/.local` 底下只是副本。

## 目前內容

### decisions：待決策收件匣

所有 session / agent 問過、還沒被回答的問題，會一直留在右側「待決策」面板，直到你回答。
不是鏡射畫面，而是 agent 提問當下由 hook 記下原文。

```
agent 提問 ──hook──> ~/.local/state/herdr-decisions/pending/<session>.json
                                   │ (每 2 秒讀)
                                   ▼
                     decisions mod（Herdr 右側面板）
                                   │ 點選項 / 回覆
                                   ▼
                     hc keys / hc send ──> 該 session 的 terminal
你回應 ──hook(clear)──> 移除紀錄
```

| 提問種類 | 記錄時機 | 卡片上的動作 |
|---|---|---|
| 選擇題 | `PreToolUse`（`AskUserQuestion`） | 問題原文、每個選項加說明、點一下送出、可直接回覆 |
| 要求授權 | `PermissionRequest` | 要執行的內容、允許（1）／拒絕（Esc） |
| 文字提問 | `Stop`（最後一句以問號結尾） | 問題段落、解析出的編號選項、可直接回覆 |

**什麼時候卡片才會消失**：只有你明確表態才算，絕不因為「後面又有別的訊息」就洗掉。

| 卡片種類 | 消失條件 |
|---|---|
| 選擇題、授權 | 你點了選項／允許／拒絕、按 ×，或對應的工具真的完成了（`PostToolUse`），或回合結束、你又送出新訊息、session 結束 |
| 文字提問 | 你點了選項、按「已解決」或 ×，或 session 結束。**在卡片上直接回覆不會移除卡片**（你送的可能只是回饋，不一定回答了這題），只顯示你回了什麼；你之後在 session 裡打字，卡片會提示「可能已回答」但仍保留 |

每一題獨立一個檔案（`<session>__<ask|perm|text>-<時間>.json`），同一個 session 可以同時有好幾題未回答。

**同一題不要重複堆：程式自動收斂，agent 也可以明說**

同一個 session 又問了幾乎一樣的題目時，程式自己收斂成一張卡片（保留識別碼和時間，更新內容），不需要 agent 記得宣告。
判斷刻意保守，寧可多一張也不要把兩件事併成一題（`record.py` 的 `same_question`），任一成立就算同一題：
問題句字面相似度 ≥ 0.55 或一句完整包含另一句（≥ 8 字）；選項**主干**（冒號、括號、逗號、句號之前的字）至少 2 個相同且集合相似度 ≥ 0.5
（重問時選項後面的說明常被改寫，主干才是「這個選項是什麼」）；選項整句幾乎一樣（≥ 2 個）而問題句也有點像。
換了問法、字面差很多的題目程式認不出來，這時提問的 agent 明說最準：

| 寫法 | 效果 |
|---|---|
| 問題後面加 `（同 Q-xxxx）`（也可用「延續／更新／取代」） | 更新那一張卡片，不新增；標記不會顯示在問題上 |
| `Q-xxxx 已解決`、`撤回 Q-xxxx`、`作廢 Q-xxxx`（出現在最後 12 行內） | 移除那張卡片 |
| 什麼都不寫 | 程式自動判斷：像舊題就併入，否則當作新的一題 |

**建議選項**：選項後面加 `（建議）`、`（推薦）`、`(Recommended)` 或開頭加 `★`，卡片會把該選項凸顯（強調色邊框、淡底、「建議」徽章）；
選擇題（AskUserQuestion）的選項標籤含 `(Recommended)` 也一樣。直接回覆的輸入框仍在選項下面。

**使用者回答後自動解決**（`UserPromptSubmit` hook，同樣不靠字面相似度亂猜）：
- 你的回覆明確選了編號（「選 1」「選擇 3」「第 2 個」，或一開頭就是「3，…」「2。」），hook 直接移除那個 session 裡最新、有該編號選項的卡片；「3 個地方有問題」這種不算。
- 其他需要語意判斷的（例如只回「好」），hook 把這個 session 還沒解決的提問清單放進 agent 的上下文，請它依你的回覆判斷，回答了就在回覆最後寫 `Q-xxxx 已解決`；沒被回答的不准撤，留給你決定。
- 刻意不採「你之後有打字就當已解決」：你可能只是在提供別的回饋，那題其實還沒回答（例如被晾著的「要不要提交」）。

另外：問號在 `「…」` 引號裡不算提問（轉述別的問題）；一字不差的同一句問題仍不會重複記。

**文字提問怎麼判斷**（`record.py` 的 `parse_question`）：
- 問題 = 最後 12 行內最後一個以問號結尾的句子；問號後面如果接著「回我…／你說一聲／告訴我」這類回覆提示（80 字內），
  整行仍算問題，提示獨立顯示在問題下面。問號後面是別的內容（例如「為什麼？因為快取。」）視為反問，不記錄。
- 問題之後（連同選項）最多只能再有 1 行，否則視為文中反問，不記錄。
- 選項只取「緊貼在問題前面或後面」的那一組條列，不會把更早的清單當選項。
- 前文只回答「這題是針對什麼提的」，不是整則訊息。依序找、找到就停（`build_context`）：
  1. 問題同一段裡、問題之前的句子（最多 6 行）；
  2. 問題所在那一節：往前最近的小標題（`#` 標題、整行粗體、40 字內以「：」結尾的短句）到問題之間（最多 8 行）；
  3. 都沒有，取緊貼在問題前的那一段（最多 5 行）。
  每行最多 110 字；問題前的導語（以「：」結尾）不當前文。
  卡片折疊時顯示「第一行（通常是標題）＋省略幾行＋最後 2 行」，按「展開前文」看這一節的全部（仍然不是整則訊息）。
- 問題行前面還帶著一句話時（例如「…這樣改完會重啟。要我現在改嗎？」），前面的條列是說明，放進前文，不當選項；
  只有問題獨立成一行、緊接在條列後面，條列才是選項。
- 已知限制：沒有問號、只用語氣要你回應（例如「請告訴我你的決定。」）的訊息不會被抓到。

**回答不擋人：先排隊，有空才送**（參考另一個專案的 Reach：提問不卡住工作、每題有固定識別碼、只有一份紀錄）

- 每張文字提問卡片有識別碼（例如 `Q-3xk2`，顯示在卡片右上）。你回答（點選項或直接回覆）時，不管 session 現在忙不忙，
  都先寫進待送出佇列 `~/.local/state/herdr-decisions/outbox/`（檔案，面板重載、Herdr 重開都不會丟），卡片上顯示「⏳ 待送出」。
- 面板每 2 秒檢查：session 不是 `working` 也不是 `blocked` 才送，一個 session 一次一筆、送完才輪下一筆。
  送出的內容一律帶識別碼和題目，例如 `（回覆 Q-3xk2「要我做第 1 項嗎」）選 1：草稿存起來`，
  agent 才知道你在回哪一題，不是對著畫面打字。送達後移到 `answered/` 留底。
- 點選項：送達後卡片才移除。直接回覆：送達後卡片仍在，由你按「已解決」。
- 卡片被你按 × 且紀錄已不在，佇列裡對應的回答會被丟掉，不會送到別的地方。
- 只有選擇題／授權的「按鍵」仍要求 session 正在等（`blocked`）：對話框只有那時候才存在，按鍵不能排隊。
  這兩種卡片在工具完成或回合結束時本來就會被清掉。
- 輸入框打到一半的內容每 0.5 秒存進 `localStorage`，面板重載、Herdr 重開後還原；送出或「已解決」才清掉。

### 左側欄頁籤：空間 / 待決策 / Files / Changes

原本待決策在最右邊整欄（340px），Files／Changes 在中間右側。現在三個都收進左側欄，用頁籤切換，中間 terminal 變寬。

- `layouts/main-decisions.json`：版面檔。左側欄裡有一個 `stack`（`sidebar-stack`），子節點是原本的空間＋agents、待決策、Files、Changes；
  拿掉右側 `panel` 和最右邊的待決策欄；側欄寬 340px（可拖曳調整）。
- `sidebar/mod/`（`sidebar-tabs`）：頁籤列。自己畫，因為內建頁籤列放不了「還有幾題等你回答」，而待決策不能被忘記：
  「待決策」旁會顯示橘色題數徽章（它每 2 秒自己數一次，不依賴頁籤內容是否正在執行）。它啟動時也會把共用設定
  `workspace.panels` 設成空，隱藏上方分頁列右邊舊的 Files／Changes 按鈕（它們指向已不存在的右側面板）。
- 頁籤上的提示（切到別的頁籤時才看得出來）：
  | 頁籤 | 提示 | 判斷 |
  |---|---|---|
  | 待決策 | 橘色數字 | 未回答的題數（只算 terminal 還在的） |
  | Changes | 藍點（Orca 的「未讀」色） | 目前聚焦資料夾的 git 狀態和你上次在 Changes 頁籤看到的不同；切進去就當作已讀。每 4 秒唯讀查一次，不更新 index、不留鎖 |
  | 空間 | 橘點／淡色點 | 有 agent 在等你（`blocked`）／剛完成（`done`） |
  | Files | 無 | 檔案樹隨時在變，沒有「有異動」的意義 |
- 側欄寬度不夠排下四個頁籤時（拖窄到 160～340px），頁籤列可以橫向捲動（觸控板橫滑或捲軸），切換頁籤時會自動捲到目前的頁籤。
- 側欄收成窄條時（寬度小於 160px，實際約 44px）：頁籤列變高（`sidebar-head` 節點，36px → 104px），按鈕**一列一個**，滑鼠移上去有標題：
  - 展開：把側欄展開回原本的寬度（至少 300px），停在目前的頁籤。
  - 搜尋：開啟跳轉面板。
  - `≡`：選單（`sidebar/menu/`）。列出空間／待決策／Files／Changes，旁邊帶提示（題數、藍點、agent 狀態點），選了會自動展開側欄再切過去
    （窄條裡看不了內容）；下面是搜尋／設定／新增機器；最下面是勾選項「移上去時暫時展開」。`≡` 右上角的點代表選單裡有事要看（待決策 > Changes > 空間）。
  - 窄條最下面原本那一組（`»`、設定、新增機器）不需要了：左下角的設定列（`sidebar-footer`）不論展開或窄條都隱藏，設定／新增機器只在 `≡` 選單裡；內建的 `»` 由補丁拿掉（`agents-custom`）。
  拖到窄條範圍（小於 160px）但還沒到最窄時，放開後約 0.5 秒會自動縮到最窄（44px）。
  收起來時如果停在待決策／Files／Changes，會自動切回空間（窄條只放得下空間列表）。
- **空間分組**（`patches/rail.py` 補丁合成的 `spaces-custom`）：空間依「repo 的上一層資料夾」分組（例如 `…/is-dev/ai-team`、`…/is-dev/admin-ai` 同屬 `is-dev`；worktree 跟著主 checkout 的位置），
  每組一列上層標題（名稱、空間數、展開箭頭），底下的空間縮排。一個資料夾下不到兩個 repo 的，全部放進最後面的「其他」。
  - **折疊**：點標題（折疊記錄存在 localStorage `groups.folded`）。折疊後仍顯示目前所在的空間；組裡有空間需要你（blocked／done）時，標題帶一個點。
  - **別名**：在標題上按右鍵，標題變成輸入框，Enter 儲存、Esc 取消；留空或輸入資料夾原本的名字（「其他」則是「其他」）就是清除別名。「其他」也能改名，但不能拖曳，固定排最後。別名與順序存在 Herdr 的 `shared("space.groups")`。
  - **移動**：拖曳標題，放開時落在被放到的那一組的前面；拖到「其他」上就是排到最後。順序同上存在 `space.groups.order`，沒排過的組依名字（別名）字母排；機器之間不互相移動。
  - **組內排序**：repo 之間按字母（不分大小寫、數字照數值）；同一個 repo 的 checkout 在前，worktree 縮在後面。這是用真正的 `space.move` 重排，所以拖曳單一空間的順序會被排回去；
    不想要就把 `spaces/main.js` 裡的 `ALPHA` 改成 `false`（組內維持原順序，分組與組的順序不變）。
  - 窄條模式不顯示標題、不能折疊，順序仍依分組排。
- **頂部工具列版面**（`layouts/main-decisions-top.json`，`install.sh` 會一併裝上，不覆蓋原本的版面）：**完全沒有左側欄**，終端機佔滿全寬。切換版面：`ctrl-shift-l` 輪流切，或指令面板「切換版面」；`layout.switch {name:"main-decisions-top"}`。
  - **第一列：space 列**（節點 `spacebar`，高 38px）：同一個 `spaces` mod，補丁讓它偵測到版面有 `spacebar` 節點就畫成橫向——每一組是一個標題（折疊、拖曳排序、右鍵改別名，操作和側欄版一樣），後面接該組的 space 分頁（點一下切換、右鍵選單、有 agent 在等你會帶點），「＋」（新增空間）固定在最前面，不跟著捲動。
    太多放不下時橫向捲動，切到某個 space 會自動捲到看得見的位置。左右留白和第二列一樣是 10px；只有在 macOS、沒有標題列、非全螢幕時，左邊才多留位置給視窗的紅黃綠按鈕（規則和內建 tabs mod 的 `lightsPadding` 相同）。折疊、別名、組順序與側欄版共用同一份設定。
  - **第二列：分頁列切成左右各一半**（節點 `tabrow`）：左半是 tab（內建 `tabs`），右半是工具區（節點 `tools`，內容是 `sidebar-tabs` mod——它偵測到版面有 `tools` 節點就畫成工具區，不畫成側欄頁籤列）：
    搜尋、**Agents▾**、**待決策▾**（有題目時帶題數）、**Files▾**、**Changes▾**（有未看過的異動時帶藍點）、≡、最右邊的「＋」（新增 tab，開的是和原本分頁列「＋」同一個選單；補丁讓 tabs 在這個版面不再畫自己的「＋」）。
    每個「▾」都彈出一個面板（對齊視窗右上角、工具區下方，同一時間只有一個）（`openOverlay` popup，直接重用原本的 agents／decisions／files／changes mod），點外面就收回。≡ 是搜尋／設定／新增機器／瀏覽器（`sidebar-menu` 的 `tnb` 模式，不含側欄頁籤與「暫時展開」）。
  - **快捷鍵照舊**：`keys.json` 綁的 `sidebar-tabs.go:<頁籤>`（`ctrl-alt-1…4`）、`sidebar-tabs.next`／`prev`（`ctrl-alt-左右`、`ctrl-alt-[ ]`）在這個版面改成開對應的面板（和點按鈕開的同一種彈出面板，固定對齊視窗右上角、工具區下方；next／prev 從上一次開的接著輪）。同一時間只會有一個面板：開新的之前先關掉上一個，所以連按快捷鍵不會疊起來。
    因為指令是 `sidebar-tabs` 收的，所以工具區一定要用 `sidebar-tabs` 這個 mod，不能換成別的名字。
- **移上去時暫時展開**（選單勾選，存在 localStorage，預設關）：滑鼠在窄條範圍停留 0.25 秒就把側欄展開，離開側欄範圍 0.35 秒就收回原本的寬度。
  按 `»` 或在選單選頁籤視為「固定展開」，不會再自動收回。副作用：側欄是版面的一欄，不是浮在上面，每次展開／收回中間的 terminal 都會被推窄、重新排版一次。
- **側欄頁籤快捷鍵**（寫在 `~/.config/herdr-app/keys.json`，由 `sidebar-tabs` mod 的 `next` / `prev` / `go:<id>` 指令處理）：
  `ctrl-alt-→` / `ctrl-alt-←` 依序切到下一個／上一個頁籤（到頭會繞回），`ctrl-alt-1…4` 直接跳到 空間／待決策／Files／Changes；
  `cmd-shift-e`（Files）、`cmd-shift-g`（Changes）原本指向已移除的右側面板，已改指到側欄頁籤。窄條時切頁籤會先展開側欄。
  （`cmd-l` 的 `layout.toggle:panel` 仍指向已移除的面板，目前沒作用。）
- **終端機右鍵選單**（`terminal-menu`，版面檔設 `"terminal_menu": "terminal-menu"`）：複製自內建 `menu`，
  右鍵的終端機若跑著 Claude Code，多出「複製 session 名稱 · xxx」和「複製 session ID」。名稱就是 `ListAgents` 列出、`SendMessage` 用的位址。
  做法：`hc get <終端機> --json` 的 `foreground.pid` → `~/.claude/sessions/<pid>.json` 的 `name`／`sessionId`。這是整份複製，內建選單日後有更新要自己比對。
- **新增空間（專案）**：Spaces 標題列的 `＋` 會開「新增空間」視窗（`sidebar/space-add`，裝成 mod `space-add`），不再只用目前聚焦的資料夾。
  清單自動推薦：① 在 Claude Code 用過的資料夾（讀 `~/.claude/projects` 各 session 的 `cwd`，依最近使用排序）② `~/Documents/works/code` 底下的 git 專案（深度 4，路徑改 `main.js` 的 `WORK_ROOT`）。
  已經開著的空間不列；`/private`、`/tmp`、agent-workspaces、scratchpad 之類的暫存路徑會略過。可勾選多個、「全選最近用過」，也可貼路徑按 Enter 加入；按「新增 N 個空間」每個資料夾開一個空間（名稱用資料夾名，最後一個會被切過去）。
- **內建 mod 的修改：`patches/rail.py` 只是補丁定義，由 `patches/synth.py` 合成副本**。Herdr 的內建 mod 是唯讀的，**每次啟動**都整份換回原版（自己改過的會被搬成 `<名稱>-edited`）；官方做法是複製成自己的 mod、版面指向副本。
  所以 `spaces`、`tabs`、`agents`、`workspace-chrome`、`new-menu` 五個各有一份 `<名稱>-custom` 副本（原廠檔 + 補丁：空間分組與頂部 space 列、窄條滑鼠提示、拿掉 `»`、Spaces 的 `＋` 開「新增空間」、`≡` 選單、`＋` 選單的 Browser…），兩個版面檔與 `sidebar-tabs` 的 `content.mod` 都指向副本。圖檔仍由原廠目錄提供，不複製。
  **承接上游更新**：`synth.py` 記住上次合成用的原廠檔（`~/.local/share/herdr-decisions/bases/`）；原廠檔變了就做三方合併（基底＝上次原廠、我方＝副本、對方＝新原廠，`git merge-file`），乾淨且 `herdr-app check` 通過才換上去（合併前的副本存在 `clone-prev/`，`--rollback` 可退回；換上去後出現新錯誤會自動退回）。
  與我們的修改衝突時**不動副本**，帶標記的結果放 `conflicts/<名稱>.js`。原廠版面、新 mod、版本有變時寫摘要到 `upstream-digest/`（我們的版面是複製出來的，不會自動跟上，由人決定要不要採用）。改補丁請改 `rail.py`，再跑一次 `sh patches/install-guard.sh`（裝新版並立刻合成）：副本沒被手動改過就依基底自動重建（舊副本存 `clone-prev/`），被手動改過就不動並回報 conflict；不要直接改副本。
  **守護**：`sh patches/install-guard.sh` 裝 LaunchAgent `local.herdr.ensure-patches`（登入、每 5 分鐘、mod／版面檔變動時執行 `ensure.sh`）：跑 `synth.py`，有合併／衝突／失敗／新內容才通知（同一個狀態只通知一次，紀錄 `~/.local/state/herdr-decisions/ensure.log`）；順便把不要的出廠版面 `win98` 移到 `disabled-layouts/`（`ctrl-shift-l` 不會輪到它；沒刪除，更新放回來就再移開）。卸載：`--remove`。
  限制：副本不會自動套用上游對這五個 mod 的修正以外的改動——合併只處理文字衝突，語意上是否還對要看 `herdr-app status` 與實際畫面。
- 安裝：`sh install.sh --layout`（會先備份現有版面到 `~/.local/share/herdr-decisions/`）。不加 `--layout` 不會動版面。
- 還原：備份檔 `layout-main-decisions.json.bak-<時間>`；或 `ctrl-alt-shift-escape` 回到預設版面。
- 注意：官方文件寫 stack 的 `header` 可以是字串 `"tabs"`，實際解析器要的是結構（`{"content": ...}`），文件與實作不一致。

### browser：瀏覽器入口（本機開內嵌分頁，其他用你平常的 Chrome）

Herdr 的 mod 沒有內嵌網頁檢視，也不能把別的程式的視窗塞進 pane，所以分成兩種，**入口只有一個，自動分流**：

| 輸入 | 去哪 | 原因 |
|---|---|---|
| `localhost`、`127.x`、`0.0.0.0`、`[::1]`（本機開發頁、文件） | Herdr 內嵌分頁（`browser/tab/`） | 不用登入，留在 Herdr 裡方便對照 |
| 其他網址 | 你平常的 Chromium／Google Chrome（`browser/main.js`、`link.js`） | 登入狀態、輸入法、複製貼上、影片都是真的 Chrome；內嵌分頁是截圖串流，這些都不如它 |
| 不是網址的文字（「天氣」「react useEffect」） | 用 Google 搜尋，再照上面分流 | |

- **入口**：`＋` 選單「Browser…」、`≡` 選單「瀏覽器…」、指令面板（⌘P）「瀏覽器：開啟網址或搜尋…」，都開同一個視窗（`herdr-app do mod.open --name browser`）；
  Enter 走自動分流，右邊兩個按鈕可強制指定「內嵌分頁」或「在 Chrome 開」；下面列最近開過的 12 個網址，標示會去哪。
  指令面板另有「瀏覽器：開內嵌分頁（localhost、文件）」（`tab.new {mod: "browser-tab"}`）。
- **終端機 Cmd-click 連結**：同樣規則（版面檔 `link_handlers` 登記 `browser`）：本機位址開內嵌分頁，其他交給 Chrome。
- **並排（預設關閉）**：預設用 Chrome 原本大小開。要並排就把 `browser/main.js` 開頭 `DOCK.side` 改成 `right`／`left`（`ratio` 寬度比例、`top` 留給選單列的高度；`link.js` 有一份複製，要改兩邊）。
  開啟後視窗會擺到螢幕一側，之後的網址重用同一個視窗的分頁；實作是 `browser/open-chrome.sh`（AppleScript 控制 Chrome，視窗 id 記在 `~/.local/state/herdr-browser/dock-window-id`）。只移動 Chrome，不會縮 Herdr 視窗；第一次會跳 macOS「自動化」權限詢問。
- 分流規則在 `browser/main.js` 的 `isInternal`（`link.js` 有一份複製，要改兩邊）；搜尋引擎是 `SEARCH`。只開 http(s)，`file:`、`javascript:`、`data:` 一律拒絕。用 Chromium 優先，沒有就 Google Chrome。
- 指令列直接開內嵌分頁：`herdr-app do tab.new --mod browser-tab --name bt-<id> --props '{"id":"<id>","url":"…"}'`。

**瀏覽器 tab 的做法**：`browser/helper/start.sh` 啟動 headless Chromium／Chrome（獨立 profile `~/.local/state/herdr-browser/profile`，遠端除錯埠 9333）和
`cdp.mjs`（TCP 9335 給 mod、HTTP 9334 給除錯用）。每個 tab 一個 id（`props.id`），helper 為它在 Chrome 開一個獨立頁面，用 CDP 的 `Page.startScreencast` 取得畫面，
存成 `~/.config/herdr-app/browser-frames/<id>/f-<n>.jpg`（每幀新檔名，避開圖片依檔名快取；留最近 30 張）。mod 用 `image()` 顯示，
滑鼠、滾輪、鍵盤用 `Input.dispatch*` 轉送過去；游標形狀（手指、I 形、自訂的 `cursor:`）由 helper 問頁面「滑鼠下面的元素是什麼」再回傳。
- **mod 和 helper 之間用一條持續的 TCP 連線**（`net.connect`，一行一個 JSON）：helper 一有新畫面／網址／標題／游標就推過來，輸入事件走同一條線。
  **不要用 `fetch`**：實測 mod 裡的 `fetch` 單次約 140ms、整體每秒只能約 10 個請求，打字會 lag、畫面只有每秒幾格；TCP 往返不到 1ms。
- **不閃**：圖是非同步載入的，換圖太快時新圖沒載好、底下也被換掉就會閃空白。所以換圖最快每 40ms 一次，最新一格下面墊最近 3 格，helper 留 30 張檔案。
  （連拍 30 張視窗截圖檢查：修前 10 張有 1 張空白，修後 0 張。）
- **後端啟動的並發**：多個 tab 同時開、或斷線重連會同時呼叫 `start.sh`。`start.sh` 用 `start.lock` 鎖住，helper 先綁端口（綁不到就直接結束，什麼都不動），
  綁到之後才清掉舊畫面與 Chrome 裡殘留的舊頁面（殘留頁面多了，新頁面會沒有畫面輸出），清理完才處理請求。
  曾經因為重複啟動的 helper 在崩潰前先把正在用的頁面關掉，造成畫面永遠空白。mod 斷線會自動重連並重新載入原本的網址。
- tab 名稱＝頁面標題，pane 標題＝網域。開 tab 時名稱先用 `bt-<id>`，mod 靠它找到自己的 tab 再改名。
- tab 關掉：mod 關連線，helper 看到連線斷了、3 秒內沒有同一個 id 重連（重載 mod 會馬上重連）就關掉它的頁面；最後一個頁面關掉後 3 秒，Chrome 和 helper 一起結束。
  只走 HTTP、沒連線的頁面超過 15 秒沒人來問也會被關；啟動後 60 秒內沒人開頁面也會自己結束（`install.sh` 的 `herdr-app check` 會真的執行 `init()`，順手把後端帶起來）。
- 限制：畫面是截圖串流，約每秒幾格，有延遲；中文輸入法、複製貼上、影片、檔案下載／上傳沒有處理；多個 tab 共用同一個 Chrome 與 profile。
- **Google 登入**：headless＋遠端除錯會被 Google 判為自動化瀏覽器而擋掉。要登入請用外開視窗；或自己用有視窗的 Chrome 開同一個 profile 登入一次再關掉（不保證沿用）。不做偽裝瀏覽器身分的繞法。
- 網址只開 http(s)；沒寫通訊協定的補 `https://`（localhost、IP 補 `http://`），`file:`、`javascript:` 一律拒絕。用 Chromium 優先，沒有就 Google Chrome。

### 重開機後接回 Claude 對話（`resume/`）
Herdr 對重開機後遺失的終端機只會開一個最後資料夾的空 shell，**不會重跑原本的指令**。`resume/` 補上這一段：
- `track.py`：由 `decisions/hook/record.py`（已掛在 Stop／UserPromptSubmit／SessionEnd，所有 Claude session 都會觸發，所以不用動 `~/.claude/settings.json`）呼叫，記錄「終端機 → session id／資料夾／transcript」到 `~/.local/state/herdr-resume/sessions.json`。用 `/exit` 正常離開（`SessionEnd` 的 reason 是 `prompt_input_exit`／`logout`）才刪紀錄；被關機殺掉的留著。
- `restore.py`：LaunchAgent `local.herdr.resume-sessions` 登入時和每 60 秒執行。「有紀錄、終端機現在是空 shell（zsh/bash/fish/sh）、紀錄不是剛剛才動過」就送 `cd <session 當初的資料夾> && claude --resume <id>`（資料夾讀自 transcript，因為 `--resume` 只找得到當初啟動資料夾底下的 session）。每個 session 只嘗試一次、一次最多 20 個、間隔 4 秒；終端機在跑別的程式（vim、Claude）不碰；超過 14 天的紀錄清掉。紀錄／紀錄檔：`~/.local/state/herdr-resume/restore.log`。
- 安裝：`sh resume/install.sh`（會把新版 `record.py` 一併裝到 `~/.local/share/herdr-decisions/`）；卸載 `--remove`。
- 已驗證：假 `hc` 測各判斷情境（該送、不該送、只送一次、`/exit` 刪、被殺不刪）全過；真實 `hc` 對拋棄式終端機送出並執行；**沒有真的重開機實測**。限制：只接回 Claude（Codex 等沒記）；若某終端機重開機後使用者已先在 shell 打字，會被插入。

### 遠端連線（`remote/`，Tailscale）
Herdr 的遠端是經 ssh 連進來（`hc machine add`、`ssh box hc connect`；Herdr 手機 app 也是），前提是這台能被 ssh。Remote Login 預設關閉、開啟需要 sudo，所以**由你執行**：
- `sudo sh remote/enable-remote-ssh.sh`：先補主機金鑰（`ssh-keygen -A`；全新的 macOS 沒有，缺了 `sshd -t` 會失敗），寫 `/etc/ssh/sshd_config.d/050-herdr-remote.conf`（只允許你的帳號、只從 tailnet 網段 `100.64.0.0/10`、只能金鑰、關密碼與 keyboard-interactive、不許 root），`sshd -t` 檢查，再開 Remote Login（`systemsetup` 沒權限就到 系統設定 > 一般 > 共享 > 遠端登入 手動開）。`--off` 關閉並移除。22 埠對所有網卡監聽，非 tailnet 來源由 `AllowUsers` 拒絕。
- 金鑰：Herdr 手機 app 會給一串指令，貼到這台終端機就會把它的公鑰加進 `~/.ssh/authorized_keys`；其他裝置用 `sh remote/add-client-key.sh "<公鑰那一整行>"`（驗格式、拒絕私鑰、不重複）。撤銷＝刪掉 `authorized_keys` 裡那一行。
- 連線：`ssh <帳號>@ti-air`（MagicDNS），然後 `hc attach` 或 `hc ls`。非互動 ssh 的 PATH 已含 `~/.local/bin`（`~/.zshenv`），`hc` 找得到。已驗證：手機（Herdr app）從 tailnet 位址連進來。
- 不睡眠：閒置睡眠已是 `sleep 0`；蓋上蓋子要另外在自己的終端機執行 `sudo pmset -a disablesleep 1`（`pmset -g` 出現 `SleepDisabled 1` 即生效，不分電源、重開機仍有效）。還原 `sudo pmset -a disablesleep 0`。不要放進包包（散熱）、長時間使用請插電。

### 全部 Tab（`overview/`，mod `tab-overview`）
所有空間的所有 tab 一張清單，一行一個：空間（同色點）、狀態圖示、tab 標題、分支（資料夾與空間名稱不同才顯示資料夾）、程式。標題規則同第二列：沒取名的 tab 跟著 agent 的即時標題，取了名的保持原名；純 shell 只能顯示 `Terminal`（Herdr 沒提供更多資料，想看得出用途就用 `tab.rename` 取名）。不折疊安靜的空間（Herdr 內建的 `cmd-p` picker 會折，且只顯示編號）。
- 鍵盤：`cmd-j` 開啟；打字過濾（空間、標題、資料夾、程式、分支）；`↑/↓` 或 `ctrl-n/ctrl-p` 選；`Enter` 前往；`Esc` 關閉；開啟時停在目前的 tab。`cmd-p` 仍是原本的 picker。
- 是我們自己的 mod（不是內建複本），Herdr 更新不會動它；`install.sh` 會安裝。
- **第二列（tab 列）也是混合的**（`rail.py` 的 `p_tabs_mix`，合成進 `tabs-custom`）：顯示所有空間的所有 tab，每個前面有專案色點與專案名；空間至少要有一個 tab 才存在，所以**空間第一次被看到時的第一個 tab 當「錨點」**（記在 tabs mod 的 localStorage `anchors`：空間 id → tab id，之後拖動位置也不會換人；錨點被關掉就沒有錨點，不會把別的 tab 升格）：錨點若只是一般 shell（沒取名、沒有 agent）就不列出（選中時例外），跑 agent 或取過名則照列；你後來開的 tab 才會列出，所以關掉列上的 tab 不會連空間一起關。有 agent 或取過名的 tab 顯示圖示與標題，一般 shell 只留色點＋專案名；目前的 tab 捲到可見處；點哪個就跳到哪個（跨空間）。滾輪與 `ctrl-tab` / `ctrl-shift-tab`、`cmd-shift-[` / `]`（`keys.json` 綁 `tabs-custom.next` / `tabs-custom.prev`）在整列上輪替；拖曳排序只在同一空間內有效；`cmd-w`（`keys.json` 綁 `tabs-custom.close`）：空間的最後一個 tab 先跳確認「關閉空間『xxx』？」（Herdr 內建的 `confirm` 對話框，Enter 才執行），其餘 tab 照常直接關；空間的**最後一個 tab 不畫 ✕**（Herdr 規則：關掉最後一個 tab 會連空間一起關，混合列上容易誤關整個專案）；`ctrl-1~9`、`cmd-alt-[` / `]`、`ctrl-pagedown/up` 等仍是 Herdr 原本的「目前空間」行為。
- 已驗證：載入檢查與截圖（清單、混合列、錨點、拖動位置不換人、新開的 tab 會列出）；`tabs-custom.next/prev` 用指令測過單步與頭尾循環；`cmd-w` 的確認對話框用指令觸發、取消後空間仍在。使用者實際用過，說「現在這樣 ok」（2026-12-05）。`cmd-[` / `]` 是 Herdr 原本的 `agent.prev/next`（跨專案、只走有 agent 的 tab），沒改。

### 快捷鍵

`docs/keys.json.current` 是目前 `~/.config/herdr-app/keys.json` 的副本。對照表、查證依據與未對進去的項目見
[`docs/orca-keymap.md`](docs/orca-keymap.md)。依據是 Orca `v1.4.287` 原始碼加上本機設定檔，不是官方文件
（文件與原始碼不一致，例如分割是 `Cmd-D` 不是 `Cmd-\`）。重點：`cmd-j` 開「全部 Tab」清單（見上；原本的 picker 在 `cmd-p`）、`cmd+數字` 切 worktree、
`ctrl+數字` 切 tab（與 Herdr 原本相反，已對調）、`cmd-k` 清除終端機。

### themes/orca-dark.json：Orca 官方深色配色

色碼取自本機安裝的 Orca（`client-*.css` 的 `.dark` 變數），不是憑印象。對應如下：

| Herdr | Orca 變數 | 色碼 |
|---|---|---|
| `background`（終端機） / `canvas` | `--background` | `#0a0a0a` |
| `foreground` | `--foreground` | `#f0f0f0` |
| `chrome`（側欄、頂部列） / `popover` | `--sidebar` / `--popover` | `#171717` |
| `raised` / `hover` / `selected` | `--secondary` / `--worktree-sidebar-accent` / `--accent` | `#262626` / `#353535` / `#404040` |
| `border` / `input` | `--border` `#ffffff12` / `--input` `#ffffff26`（疊在 `#171717` 上換算成 `#rrggbb`） | `#272727` / `#3a3a3a` |
| `muted` / `dim` | `--muted-foreground` / `--ring` | `#acacac` / `#737373` |
| `accent` | `--unread`（blue-400） | `#60a5fa` |
| `solid` / `solid_foreground` | `--primary` / `--primary-foreground` | `#e5e5e5` / `#171717` |
| `working` / `blocked` / `done` | `--workspace-status-progress` / `--agent-question`（orange-500） / `--workspace-status-done` | `#d4a300` / `#f97316` / `#c7a594` |

- 例外：`surface` 是衍生值 `#1f1f1f`（介於 sidebar 與 secondary，讓卡片與側欄分得出層次）；`idle` `#a1a1a1`、`unknown` `#737373` 是我選的。
- 終端機 16 色（`ansi`）：Orca 的色盤在程式碼裡找不到，沿用 Herdr 內建 `atom-one-dark`，所以終端裡程式輸出的顏色不變。
- 套用：全域設在 `settings.json` 的 `"theme": {"light":"paper","dark":"orca-dark"}`（沒指定主題的版面 `main`、`main-decisions`、`main-decisions-top` 都跟著，所以各版面一致）。官方的主題選單／`app.theme` 只改「目前版面」，會讓版面各自不同，要換主題請改 `settings.json`。`terminals` 版面有自己寫死的配色（Herdr 出廠、唯讀），不跟。
- 還原：`herdr-app do app.theme --name graphite`（Herdr 內建預設）。
- 已驗證：套用前後取樣截圖，側欄 `#171717`、終端機 `#0a0a0a`、選中列 `#404040`，與上表一致。

## 安裝

```sh
sh install.sh            # 安裝 hook 腳本與 mod；不碰 ~/.claude/settings.json
python3 -I decisions/hook/wire_hooks.py          # 預覽要加哪些 hook（不寫入）
sh install.sh --hooks    # 接上 hook（先備份 settings.json，只新增，不動既有的 hook）
sh install.sh --unhook   # 還原：只移除我們加的 hook
```

版面指向 `-custom` 副本，所以其餘三個要先裝守護（它會合成副本）：`sh patches/install-guard.sh`（內建 mod 副本與承接更新）、`sh resume/install.sh`（重開機接回對話）、`sudo sh remote/enable-remote-ssh.sh`（遠端 ssh）。各自的 `--remove`／`--off` 可還原。

還原 mod：原版備份在 `~/.local/share/herdr-decisions/main.js.orig-20261204`。
Herdr 介面改壞時，`ctrl-alt-shift-escape` 可以回到預設版面。

## 狀態與已知限制

- 已驗證：hook 腳本用模擬事件測試過（四種訊息形狀的解析、文字提問保留與標記 followup、選擇題／授權在工具完成後清除、
  session 結束全清、同一句問題不重複記）；mod 通過 `herdr-app check`；新版卡片版面用截圖確認過。
- 已用真實對話框驗證：選擇題「點選項」送出的內容正確；「直接回覆」改用方向鍵選 Other 後，文字開頭不再多出數字。
- 已在真實 session 驗證（2026-12-04）：文字提問由 Stop hook 記錄並出現卡片；回答（點選項）帶識別碼和題目送達並移除卡片；
  提問的 agent 用 `Q-xxxx 已解決` 讓卡片移除。
- **尚未驗證**：session 忙碌時回答會留在待送出佇列、有空才送（只驗證過送達，沒驗證過「忙碌時保留」）；
  `（同 Q-xxxx）` 更新同一題（只用模擬事件測過）；輸入框草稿重載後還原；是非題「要／不要」按鈕的外觀；
  授權卡片的「允許／拒絕」（auto mode 下不易觸發）；複選題的「確認送出」與多題連問。
- 只支援 Claude Code 的 hook。Codex 等其他 agent 要另外接。
- `PostToolUse` 用來判斷「已回答」：若同一 session 有別的平行工具呼叫剛好完成，可能提早清掉尚未回答的授權請求。
- 只在 Herdr 的 terminal 內記錄（需要 `HC_TERMINAL_ID`）；在 Herdr 外的 session 不會出現在面板。

## 待辦

- [ ] 接上 hook 並做端對端測試
- [ ] 介面外觀改成接近 Orca（配色套用 Orca 官方主題）
- [ ] 左右側欄開關等官方文件沒寫按鍵的 Orca 快捷鍵
- [ ] Orca 有而 Herdr 沒有的功能：PR 狀態、用量

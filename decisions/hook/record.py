#!/usr/bin/env python3
# Herdr 待決策收件匣：記錄 agent 提出、還沒被回答的問題。
# 由 Claude Code hook 呼叫（stdin 是 hook 的 JSON）。永遠 exit 0、不輸出任何東西。
# 只在 Herdr 的 terminal 裡記錄（要有 HC_TERMINAL_ID，卡片才回得去那個 terminal）。
#
# 每一題一個檔案：<session>__<ask|perm|text>-<毫秒時間>.json
#   ask  選擇題（AskUserQuestion）  工具完成 / 回合結束 / 使用者送出新訊息 → 自動移除
#   perm 要求授權（PermissionRequest） 同上
#   text 文字提問（一輪結束且最後是問句） 不會自動移除：使用者之後在 session 打字只會標記 followup，
#        由使用者在面板上按「已解決」或 × 才移除（避免把「還沒回答的問題」默默洗掉）。session 結束時才一併清除。
import glob, json, os, re, sys, time

STORE = os.path.expanduser("~/.local/state/herdr-decisions/pending")
SAFE = re.compile(r"^[A-Za-z0-9_-]+$")
# 條列選項：「1. xxx」「A) xxx」「- 1. xxx」
LIST = re.compile(r"^\s*(?:[-*•]\s+)?(\d{1,2}|[A-Z])[.)、:：]\s*(\S.*)$")


def strip_md(s):
    return re.sub(r"[*_`]+", "", s).strip()


def files(sid, kinds):
    out = []
    for k in kinds:
        out += glob.glob(os.path.join(STORE, f"{sid}__{k}-*.json"))
    return out


def drop(sid, kinds):
    for f in files(sid, kinds):
        try:
            os.remove(f)
        except FileNotFoundError:
            pass


def write(sid, kind, item):
    os.makedirs(STORE, exist_ok=True)
    stem = f"{sid}__{kind}-{int(item['ts'] * 1000)}"
    item["id"] = stem
    path = os.path.join(STORE, stem + ".json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(json.dumps(item, ensure_ascii=False))
    os.replace(tmp, path)


def last_assistant_text(p):
    t = p.get("last_assistant_message")
    if isinstance(t, str) and t.strip():
        return t
    path = p.get("transcript_path")
    if not path or not os.path.exists(path):
        return ""
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        f.seek(max(0, size - 300_000))
        tail = f.read().decode("utf-8", "replace").splitlines()
    for line in reversed(tail):
        try:
            o = json.loads(line)
        except Exception:
            continue
        if o.get("type") != "assistant":
            continue
        content = (o.get("message") or {}).get("content")
        if isinstance(content, str):
            return content
        texts = [b.get("text", "") for b in content or [] if isinstance(b, dict) and b.get("type") == "text"]
        if any(x.strip() for x in texts):
            return "\n".join(texts)
    return ""


# 問號後面接著「回我…／你說一聲」這類回覆提示，仍然算在問問題（提示會獨立顯示在問題下面）
CUE = re.compile(r"(回我|告訴我|跟我說|請回|回覆|回答|你說|說一聲|說聲|讓我知道|選一個|選哪|reply|let me know|tell me)", re.I)


RHET = re.compile(r"^(因為|所以|因此|這是因為|原因是|答案是|其實)")


def split_question(s):
    """s 是一行（已去 markdown）。回傳 (問題前的字, 問題句, 問號後的提示)；不是問句就回傳 None。"""
    # 「…？」『…？』裡的問號是在轉述別的問題，不是這一句在問；把引號內的字蓋掉再找問號
    masked, depth = [], 0
    for ch in s:  # 引號可以巢狀（「…『…』…」），要算層數
        if ch in "「『":
            depth += 1
        masked.append("□" if depth else ch)
        if ch in "」』" and depth:
            depth -= 1
    masked = "".join(masked)
    idx = max(masked.rfind("?"), masked.rfind("？"))
    if idx < 0:
        return None
    tail = s[idx + 1:].strip()
    if tail and (RHET.match(tail) or (len(tail) > 120 and not CUE.search(tail))):
        return None  # 問號後面是在自問自答（「為什麼？因為快取。」）或接了一大段別的內容，不是在等回答
    # 其他情況（道歉、補充、回覆提示）都保留，當成提示顯示在問題下面，避免真的問題被漏掉
    head = s[:idx + 1]
    cut = max(head.rfind(c, 0, idx) for c in ("。", "！", "!", "；"))
    pre, seg = (head[:cut + 1], head[cut + 1:]) if cut >= 0 else ("", head)
    m = max(seg.rfind("："), seg.rfind(": "))
    if m >= 0 and len(seg) - m - 1 >= 6:  # 「我把問題寫完整：要不要…？」只取冒號後面那句當問題
        pre, seg = pre + seg[:m + 1], seg[m + 1:]
    return pre.strip(), seg.strip(), tail


# 小標題：# 標題、整行粗體、或 40 字內以「：」結尾的短句（例如「我打算這樣修：」）
HEAD = re.compile(r"^\s*(?:#{1,6}\s+\S.*|\*\*[^*]{1,60}\*\*[：:]?|\S.{0,38}[：:])\s*$")
CTX_MAX = 8


def build_context(lines, pid, qi, anchor, pre):
    """前文只回答「這題是針對什麼提的」，依序找、找到就停：
    1. 問題同一段裡、問題之前的句子（最多 6 行）
    2. 問題所在那一節：往前最近的小標題到問題之間（最多 8 行）
    3. 緊貼在問題前的那一段（最多 5 行）
    每行最多 110 字；問題前的導語（以「：」結尾）不當前文。
    """
    same = [lines[i] for i in range(anchor) if pid[i] == pid[qi]]
    if same:
        ctx = same[-6:]
    else:
        h = None
        for i in range(anchor - 1, max(-1, anchor - 13), -1):
            if HEAD.match(lines[i]) and not LIST.match(lines[i]):
                h = i
                break
        if h is not None:
            seg = lines[h:anchor]
            ctx = seg if len(seg) <= CTX_MAX else [seg[0]] + seg[-(CTX_MAX - 1):]
        elif anchor > 0:
            last = pid[anchor - 1]
            ctx = [lines[i] for i in range(anchor) if pid[i] == last][-5:]
        else:
            ctx = []
    out = [strip_md(l)[:110] for l in ctx]
    if pre and not pre.rstrip().endswith(("：", ":")):
        out.append(strip_md(pre)[:110])
    return out


# 提問的人自己最清楚「這題是不是上一題的延續」，所以由它明說，不用字面相似度去猜（猜錯會把兩件事併成一題）：
#   （同 Q-xxxx）／（延續 Q-xxxx）／（更新 Q-xxxx）  這題就是那一題，更新那張卡片，不新增
#   Q-xxxx 已解決／撤回 Q-xxxx／作廢 Q-xxxx          那一題不需要了，移除那張卡片
QID = r"Q-[0-9a-z]{4}"
SAME = re.compile(r"[（(\[]?\s*(?:同|延續|更新|取代|接續)\s*(" + QID + r")\s*[）)\]]?")
RETIRE = re.compile(r"(?:撤回|作廢|取消|已解決)\s*(" + QID + r")|(" + QID + r")\s*(?:已解決|已撤回|已作廢|不需要了)")


def qid_of(item):
    """題目識別碼，和面板（main.js 的 qidOf）算法一致：Q- + 毫秒時間的 36 進位後 4 碼"""
    n, out = int(item["ts"] * 1000), ""
    while n:
        n, r = divmod(n, 36)
        out = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + out
    return "Q-" + out[-4:]


def find_by_qid(sid, qid):
    for f in files(sid, ("text",)):
        try:
            if qid_of(json.load(open(f, encoding="utf-8"))) == qid:
                return f
        except Exception:
            pass
    return None


def parse_question(text):
    """找出最後一則訊息裡「真正在問的那一句」。

    回傳 (問題, 提示, 前文[], 選項[])，不是在問問題就回傳 None。
    前文 = 問題之前的整段訊息（卡片預設只顯示靠近問題的幾行，可展開）。
    選項只取「緊貼在問題前面或後面」的那一組條列，避免把前面無關的清單當成選項。
    問題之後（連同選項）最多只能再有 1 行，否則視為文中的反問，不是在等回答。
    """
    lines, pid, p, blank = [], [], 0, True
    for l in text.strip().splitlines():
        if not l.strip():
            if not blank:
                p += 1
            blank = True
            continue
        lines.append(l.rstrip())
        pid.append(p)
        blank = False
    qi = parts = None
    for i in range(len(lines) - 1, max(-1, len(lines) - 13), -1):
        if LIST.match(lines[i]):
            continue
        r = split_question(strip_md(lines[i]))
        if r:
            qi, parts = i, r
            break
    if qi is None:
        return None
    pre, question, hint = parts
    after = []
    j = qi + 1
    while j < len(lines) and LIST.match(lines[j]):
        after.append(LIST.match(lines[j]))
        j += 1
    if len(lines) - j > 1:
        return None
    if after:
        opts, ctx_to = after, qi
    else:
        k, before = qi - 1, []
        while k >= 0 and LIST.match(lines[k]):
            before.append(LIST.match(lines[k]))
            k -= 1
        opts, ctx_to = list(reversed(before)), k + 1
        if opts and (len(lines) - 1 != qi or pre):  # 選項在前的寫法：問題必須獨立成最後一行
            if len(lines) - 1 != qi:
                return None
            opts, ctx_to = [], qi  # 問題行前面還有一句話（pre）→ 前面的清單是說明，不是選項
    context = build_context(lines, pid, qi, ctx_to, pre)
    options = [{"n": m.group(1), "label": strip_md(m.group(2))[:90]} for m in opts][:6]
    return question[:300], hint[:120], context, options


def main():
    p = json.load(sys.stdin)
    term = os.environ.get("HC_TERMINAL_ID")
    sid = p.get("session_id") or ""
    ev = p.get("hook_event_name")
    if not term or not SAFE.match(sid):
        return
    base = {"sid": sid, "terminal": term, "cwd": p.get("cwd", ""), "ts": time.time()}

    if ev == "PreToolUse" and p.get("tool_name") == "AskUserQuestion":
        qs = (p.get("tool_input") or {}).get("questions") or []
        drop(sid, ("ask", "perm"))
        base.update(
            kind="ask",
            questions=[
                {
                    "header": q.get("header", ""),
                    "question": q.get("question", ""),
                    "multi": bool(q.get("multiSelect")),
                    "options": [
                        {"label": o.get("label", ""), "description": o.get("description", "")}
                        for o in q.get("options", [])
                    ],
                }
                for q in qs
            ],
        )
        write(sid, "ask", base)
    elif ev == "PermissionRequest":
        if p.get("tool_name") == "AskUserQuestion":
            return
        ti = p.get("tool_input") or {}
        summary = ti.get("command") or ti.get("file_path") or ti.get("url") or json.dumps(ti, ensure_ascii=False)
        base.update(kind="perm", tool=p.get("tool_name", ""), summary=str(summary)[:600])
        write(sid, "perm", base)
    elif ev == "Stop":
        drop(sid, ("ask", "perm"))  # 回合結束，對話框不可能還在等
        text = last_assistant_text(p)
        tail = "\n".join(text.strip().splitlines()[-12:])
        for m in RETIRE.finditer(tail):   # 提問的人說這題不需要了
            f = find_by_qid(sid, m.group(1) or m.group(2))
            if f:
                os.remove(f)
        found = parse_question(text)
        if found:
            question, hint, context, options = found
            ref = SAME.search(question + "\n" + hint)
            question, hint = SAME.sub("", question).strip(), SAME.sub("", hint).strip()
            target = find_by_qid(sid, ref.group(1)) if ref else None
            if target:   # 同一題：更新原來那張（保留識別碼和時間）
                try:
                    old = json.load(open(target, encoding="utf-8"))
                    old.update(question=question, hint=hint, context=context, options=options,
                               updated=time.time(), merged=old.get("merged", 0) + 1)
                    old.pop("followup", None)
                    with open(target, "w", encoding="utf-8") as w:
                        w.write(json.dumps(old, ensure_ascii=False))
                    return
                except Exception:
                    pass
            for f in files(sid, ("text",)):   # 一字不差的同一句不重複記
                try:
                    if json.load(open(f, encoding="utf-8")).get("question") == question:
                        return
                except Exception:
                    pass
            base.update(kind="text", question=question, hint=hint, context=context, options=options)
            write(sid, "text", base)
    elif ev == "UserPromptSubmit":
        drop(sid, ("ask", "perm"))
        for f in files(sid, ("text",)):  # 不移除，只標記「你之後在 session 裡又輸入過」
            try:
                d = json.load(open(f, encoding="utf-8"))
                d["followup"] = time.time()
                with open(f, "w", encoding="utf-8") as w:
                    w.write(json.dumps(d, ensure_ascii=False))
            except Exception:
                pass
    elif ev == "SessionEnd":
        drop(sid, ("ask", "perm", "text"))


try:
    main()
except Exception:
    pass
sys.exit(0)

#!/usr/bin/env python3
"""重開機（或 core 掛掉）之後，把原本的 Claude 對話接回來。

Herdr 對遺失的終端機只會開一個「最後資料夾的空 shell」，不會重跑原本的指令（官方行為）。
這支程式找「有 session 紀錄、但終端機現在是空 shell」的，對它送：cd <原資料夾> && claude --resume <session id>。
  - 紀錄由 track.py 維護：使用者用 /exit 正常離開就沒有紀錄，所以不會誤接回已經結束的對話
  - 每個 session 只嘗試一次（紀錄裡的 tried）；失敗了也不會一直重送
  - 一次最多送 MAX 個、每個間隔 GAP 秒，避免十幾個 Claude 同時啟動把機器壓垮
  - 只在終端機是 shell（zsh/bash/fish/sh）時才送；正在跑別的程式就不碰
用法：python3 -I restore.py [--dry-run] [--state DIR] [--hc PATH] [--cmd '範本 {sid}']
"""
import json, os, shlex, subprocess, sys, time

def arg(flag, default):
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else default

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.environ.setdefault("HERDR_RESUME_STATE", os.path.expanduser(arg("--state", "~/.local/state/herdr-resume")))
import track                                         # noqa: E402

STATE = track.STATE
LOG = os.path.join(STATE, "restore.log")
HC = arg("--hc", os.path.expanduser("~/.local/bin/hc"))
CMD = arg("--cmd", "claude --resume {sid}")
DRY = "--dry-run" in sys.argv
SHELLS = {"zsh", "bash", "fish", "sh"}
MAX, GAP, MAX_AGE = 20, 4, 14 * 86400


def log(msg):
    os.makedirs(STATE, exist_ok=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(time.strftime("%F %T ") + msg + "\n")


def hc_json(*a):
    r = subprocess.run([HC, *a, "--json"], capture_output=True, text=True, timeout=30)
    return json.loads(r.stdout)


def launch_cwd(rec):
    """session 當初啟動的資料夾（claude --resume 只找得到那個資料夾底下的 session）：讀 transcript 開頭的 cwd。"""
    try:
        with open(rec.get("transcript", ""), encoding="utf-8") as f:
            for _, line in zip(range(40), f):
                c = json.loads(line).get("cwd")
                if c:
                    return c
    except Exception:
        pass
    return rec.get("cwd", "")


def main():
    try:
        data = json.load(open(track.FILE, encoding="utf-8"))
    except (OSError, ValueError):
        return
    if not data:
        return
    try:
        terms = {t["address"]: t for t in hc_json("ls").get("terminals", [])}
    except Exception as e:           # core 還沒起來：下一輪再來
        return
    if not terms:
        return
    todo = []
    for addr, rec in data.items():
        t = terms.get(addr)
        if t is None or time.time() - rec.get("ts", 0) > MAX_AGE:
            continue                  # 終端機不在了（使用者關掉）／太舊：不動紀錄，過期的下面清
        if t.get("state") != "live" or t.get("agent") not in SHELLS:
            continue                  # 還在跑 Claude 或別的程式
        if rec.get("tried") == rec["sid"]:
            continue
        if time.time() - rec.get("ts", 0) < 45:
            continue                  # 剛剛才有動靜：可能只是 hook 與離開之間的空檔
        todo.append((addr, rec, t))
    done = 0
    for addr, rec, t in todo[:MAX]:
        cwd = launch_cwd(rec)
        cmd = CMD.format(sid=shlex.quote(rec["sid"]))
        if cwd and cwd != t.get("cwd"):
            cmd = f"cd {shlex.quote(cwd)} && {cmd}"
        if DRY:
            print(f"[dry-run] {addr}: {cmd}")
            continue
        log(f"{addr}: 送出 {cmd}")
        r = subprocess.run([HC, "send", addr, cmd], capture_output=True, text=True, timeout=30)
        if r.returncode != 0:
            log(f"{addr}: hc send 失敗：{(r.stdout + r.stderr).strip()[:200]}")
        def mark(d, a=addr, sid=rec["sid"]):
            if a in d and d[a].get("sid") == sid:
                d[a]["tried"] = sid
            else:
                return False
        track.locked_update(mark)
        done += 1
        time.sleep(GAP)
    if done and not DRY:
        subprocess.run(["/usr/bin/osascript", "-e", f'display notification "已接回 {done} 個 Claude 對話" with title "Herdr"'],
                       capture_output=True)
    # 清掉過期的紀錄
    def prune(d):
        old = [a for a, r in d.items() if time.time() - r.get("ts", 0) > MAX_AGE]
        for a in old:
            del d[a]
        return bool(old)
    if not DRY:
        track.locked_update(prune)


main()

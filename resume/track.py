"""記錄「Herdr 終端機 → 正在跑的 Claude session」，重開機後 restore.py 才知道要接回哪一個。
由 decisions/hook/record.py 在每個 hook 事件呼叫 track(payload, terminal)；任何錯誤都吞掉（不能影響 Claude）。
紀錄：~/.local/state/herdr-resume/sessions.json  {terminal: {sid, cwd, transcript, ts}}
刪除：只在使用者正常離開（SessionEnd 的 reason 是 prompt_input_exit / logout）。被重開機或關機殺掉不算，紀錄留著。
"""
import fcntl, json, os, time

STATE = os.environ.get("HERDR_RESUME_STATE") or os.path.expanduser("~/.local/state/herdr-resume")
FILE = os.path.join(STATE, "sessions.json")
LEFT = {"prompt_input_exit", "logout"}


def locked_update(fn):
    os.makedirs(STATE, exist_ok=True)
    with open(os.path.join(STATE, ".lock"), "w") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        try:
            data = json.load(open(FILE, encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        if fn(data) is not False:
            tmp = FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=1, sort_keys=True)
            os.replace(tmp, FILE)


def track(p, term):
    try:
        sid, ev = p.get("session_id") or "", p.get("hook_event_name")
        if not sid or not term:
            return

        def upd(data):
            cur = data.get(term)
            if ev == "SessionEnd":
                if cur and cur.get("sid") == sid and p.get("reason") in LEFT:
                    del data[term]
                    return True
                return False
            rec = {"sid": sid, "cwd": p.get("cwd", ""), "transcript": p.get("transcript_path", ""), "ts": time.time()}
            if cur and cur.get("sid") == sid:      # 同一個 session：保留已做過的嘗試紀錄
                rec.update({k: v for k, v in cur.items() if k.startswith("tried")})
            data[term] = rec
        locked_update(upd)
    except Exception:
        pass

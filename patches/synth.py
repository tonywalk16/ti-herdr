#!/usr/bin/env python3
"""合成「<名稱>-custom」副本：原廠 mod + 我們的補丁（rail.py 的 PATCHES），Herdr 更新後自動承接上游的改動。

為什麼：Herdr 的內建 mod 是唯讀的，每次啟動都整份換回原版（自己改過的會被搬到 <名稱>-edited）。
文件規定的做法是複製成自己的 mod，版面的 content.mod 指向副本；副本「永遠不會被更新」。
所以由這支程式負責：原廠檔變了 → 用三方合併（基底=上次的原廠檔、我方=目前副本、對方=新原廠檔）把上游的改動併進副本。

  python3 -I patches/synth.py              同步一次（冪等）；每個 mod 印一行「<名稱> <狀態> <說明>」
  python3 -I patches/synth.py --dry-run    只說明會做什麼，不寫任何東西
  python3 -I patches/synth.py --rollback   把副本退回合併前的版本（每次合併前都存了一份）
  --mods DIR / --share DIR                 換位置（測試用；預設 ~/.config/herdr-app/mods、~/.local/share/herdr-decisions）

狀態：created 第一次建立／ok 已是最新／merged 上游有變、已乾淨合併／conflict 與我們的修改衝突（沒動副本）／
      fail 補丁套不上、合併後載入失敗等（沒動副本；載入失敗會自動退回）／digest 原廠版面或新 mod 有變，摘要已寫出
原則：不確定就不動副本；任何改動前先存一份；合併結果要通過 herdr-app check 才換上去。
"""
import difflib, hashlib, json, os, plistlib, re, shutil, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)            # -I 不會自動加入腳本所在目錄
import rail                          # 只取 PATCHES；匯入不會執行任何東西

SUFFIX = "-custom"
NAMES = list(rail.PATCHES)           # spaces agents workspace-chrome new-menu tabs


def arg(flag, default):
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else default


MODS = os.path.expanduser(arg("--mods", "~/.config/herdr-app/mods"))
SHARE = os.path.expanduser(arg("--share", "~/.local/share/herdr-decisions"))
LAYOUTS = os.path.join(os.path.dirname(MODS), "layouts")
BASES = os.path.join(SHARE, "bases")
PREV = os.path.join(SHARE, "clone-prev")
CONFL = os.path.join(SHARE, "conflicts")
DIGESTS = os.path.join(SHARE, "upstream-digest")
STATE = os.path.join(SHARE, "synth.json")
LEGACY_ORIG = os.path.join(SHARE, "builtin-backup")      # 舊做法第一次套補丁前存的原廠檔
DRY = "--dry-run" in sys.argv


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def read(p):
    with open(p, encoding="utf-8") as f:
        return f.read()


def write_inplace(p, text):
    """原地寫入（不換 inode），Herdr 才會熱重載。"""
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        f.write(text)


def rename_refs(text):
    """副本裡「用名字開 overlay」的地方改指向副本（tabs 開 new-menu、agents 開自己的排序選單）。
    資源路徑 mods/<名稱>/xxx.svg 不改：圖檔留在原廠目錄，也就跟著更新。"""
    for n in NAMES:
        text = re.sub(r'(\bmod:\s*")' + re.escape(n) + r'(")', r"\g<1>" + n + SUFFIX + r"\g<2>", text)
    return text


def patch(name, text):
    return rail.PATCHES[name](text)


def is_original(name, text):
    """原廠檔：補丁還會改動它。已經補過（補丁冪等，再套沒有變化）就不是原廠檔。"""
    try:
        return patch(name, text) != text
    except ValueError:
        return True            # 補丁套不上：當成「上游改了」，交給後面報錯


def load_state():
    try:
        return json.load(open(STATE, encoding="utf-8"))
    except (OSError, ValueError):
        return {"mods": {}}


def save_state(st):
    if DRY:
        return
    os.makedirs(SHARE, exist_ok=True)
    with open(STATE, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=1, sort_keys=True)


def base_path(name, h):
    return os.path.join(BASES, name, h + ".js")


def keep_base(name, text):
    h = sha(text)
    p = base_path(name, h)
    if not os.path.exists(p) and not DRY:
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f:
            f.write(text)
    return h


def herdr_app():
    for c in (shutil.which("herdr-app"), os.path.expanduser("~/.local/bin/herdr-app"),
              "/Applications/Herdr.app/Contents/MacOS/Herdr"):
        if c and os.path.exists(c):
            return c
    return None


def check_loads(name, main_text, mod_json):
    """把合併結果放到暫存資料夾，用 herdr-app check 確認能載入。回傳 (ok, 訊息)。"""
    app = herdr_app()
    if not app:
        return True, "找不到 herdr-app，略過載入檢查"
    with tempfile.TemporaryDirectory(prefix="synth-") as tmp:
        d = os.path.join(tmp, name + SUFFIX)
        os.makedirs(d)
        with open(os.path.join(d, "main.js"), "w", encoding="utf-8") as f:
            f.write(main_text)
        with open(os.path.join(d, "mod.json"), "w", encoding="utf-8") as f:
            f.write(mod_json)
        r = subprocess.run([app, "check", d], capture_output=True, text=True, timeout=60)
        out = (r.stdout + r.stderr).strip()
        return ("check passed" in out), out.splitlines()[0] if out else "(沒有輸出)"


def status_errors():
    app = herdr_app()
    if not app:
        return []
    try:
        r = subprocess.run([app, "status"], capture_output=True, text=True, timeout=30)
        return json.loads(r.stdout).get("errors", [])
    except Exception:
        return []


def merge3(ours, base, theirs):
    """git merge-file：乾淨回 (文字, 0)，有衝突回 (帶標記的文字, 衝突數)，出錯回 (None, -1)。"""
    git = shutil.which("git") or "/usr/bin/git"
    with tempfile.TemporaryDirectory(prefix="merge-") as tmp:
        paths = []
        for n, t in (("ours", ours), ("base", base), ("theirs", theirs)):
            p = os.path.join(tmp, n)
            with open(p, "w", encoding="utf-8") as f:
                f.write(t)
            paths.append(p)
        r = subprocess.run([git, "merge-file", "-p", "-L", "ours(我們的副本)", "-L", "base(上次原廠)", "-L", "theirs(新原廠)"] + paths,
                           capture_output=True, text=True)
    if r.returncode < 0 or r.returncode > 127:
        return None, -1
    return r.stdout, r.returncode


def sync_one(name, st):
    shipped_dir = os.path.join(MODS, name)
    clone_dir = os.path.join(MODS, name + SUFFIX)
    clone_main = os.path.join(clone_dir, "main.js")
    try:
        P = read(os.path.join(shipped_dir, "main.js"))
        mod_json = read(os.path.join(shipped_dir, "mod.json"))
    except OSError as e:
        return "fail", f"讀不到原廠 mod：{e}"
    rec = st["mods"].get(name)
    original = is_original(name, P)

    # 第一次：用原廠檔（目前的檔案若已被我們補過，就改用舊做法留下的原廠備份）
    if rec is None:
        src = P if original else None
        if src is None:
            bak = os.path.join(LEGACY_ORIG, f"{name}-main.js.orig")
            if not os.path.exists(bak):
                return "fail", "原廠檔已被改過、又沒有原廠備份可用"
            src = read(bak)
        try:
            out = rename_refs(patch(name, src))
        except ValueError as e:
            return "fail", f"補丁套不上：{e}"
        if DRY:
            return "created", f"會建立 {name}{SUFFIX}（{len(out)} 位元組）"
        ok, msg = check_loads(name, out, mod_json)
        if not ok:
            return "fail", f"副本載入檢查失敗：{msg}"
        write_inplace(clone_main, out)
        write_inplace(os.path.join(clone_dir, "mod.json"), mod_json)
        st["mods"][name] = {"base": keep_base(name, src), "clone": sha(out)}
        return "created", f"{name}{SUFFIX}（以原廠 {st['mods'][name]['base']} 為基底）"

    # 之後：原廠檔沒變就什麼都不做；副本不見了就依基底重建
    if not original:
        return "ok", "目前原廠位置放的是補過的檔案（Herdr 還沒重啟換回），略過"
    h = sha(P)
    if not os.path.exists(clone_main):
        base_text = read(base_path(name, rec["base"]))
        try:
            out = rename_refs(patch(name, base_text))
        except ValueError as e:
            return "fail", f"副本不見了，用基底重建時補丁套不上：{e}"
        if not DRY:
            write_inplace(clone_main, out)
            write_inplace(os.path.join(clone_dir, "mod.json"), mod_json)
            rec["clone"] = sha(out)
        return "created", "副本不見了，已依基底重建"
    if h == rec["base"]:
        # 原廠檔沒變，但補丁定義（rail.py）可能改了：副本沒被手動改過就依基底重建
        try:
            want = rename_refs(patch(name, read(base_path(name, rec["base"]))))
        except ValueError as e:
            return "fail", f"補丁定義有變但套不上基底（副本沒動）：{e}"
        have = read(clone_main)
        if want == have:
            return "ok", "原廠檔沒變"
        if sha(have) != rec.get("clone"):
            return "conflict", f"補丁定義有變，但 {name}{SUFFIX} 被手動改過所以沒動；要強制依補丁重建就刪掉 {clone_dir} 再跑一次"
        if DRY:
            return "merged", "會依新的補丁定義重建副本"
        ok, msg = check_loads(name, want, mod_json)
        if not ok:
            return "fail", f"依新補丁重建的副本載入檢查失敗（副本沒動）：{msg}"
        os.makedirs(PREV, exist_ok=True)
        shutil.copy2(clone_main, os.path.join(PREV, f"{name}.js"))
        before = status_errors()
        write_inplace(clone_main, want)
        write_inplace(os.path.join(clone_dir, "mod.json"), mod_json)
        time.sleep(2.5)
        if len(status_errors()) > len(before):
            write_inplace(clone_main, have)
            return "fail", "依新補丁重建後 herdr-app status 出現新錯誤，已退回"
        rec["clone"] = sha(want)
        return "merged", f"補丁定義有變，已依基底重建副本（舊副本存在 {PREV}/{name}.js）"

    # 上游改了：三方合併
    base_text = read(base_path(name, rec["base"]))
    ours = read(clone_main)
    merged, nconf = merge3(ours, rename_refs(base_text), rename_refs(P))
    if merged is None:
        return "fail", "git merge-file 執行失敗"
    if nconf > 0:
        if not DRY:
            os.makedirs(CONFL, exist_ok=True)
            write_inplace(os.path.join(CONFL, f"{name}.js"), merged)
        return "conflict", f"上游 {rec['base']}→{h} 與我們的修改有 {nconf} 處衝突，副本沒動；帶標記的結果在 {CONFL}/{name}.js"
    if DRY:
        return "merged", f"會合併上游 {rec['base']}→{h}（乾淨）"
    ok, msg = check_loads(name, merged, mod_json)
    if not ok:
        return "fail", f"合併乾淨但載入檢查失敗（副本沒動）：{msg}"
    os.makedirs(PREV, exist_ok=True)
    shutil.copy2(clone_main, os.path.join(PREV, f"{name}.js"))
    before = status_errors()
    write_inplace(clone_main, merged)
    write_inplace(os.path.join(clone_dir, "mod.json"), mod_json)
    time.sleep(2.5)                                      # 讓熱重載跑一輪
    after = status_errors()
    if len(after) > len(before):
        write_inplace(clone_main, ours)                  # 合併後出現新錯誤：退回
        return "fail", f"合併後 herdr-app status 出現新錯誤，已退回：{after[-1]}"
    rec["base"] = keep_base(name, P)
    rec["clone"] = sha(merged)
    return "merged", f"已把上游 {h} 併進副本（合併前的副本存在 {PREV}/{name}.js）"


def digest(st):
    """原廠版面／新 mod／版本有變：寫一份摘要給人看（我們的版面是複製出來的，不會自動跟上，要人決定要不要採用）。"""
    plist = "/Applications/Herdr.app/Contents/Info.plist"
    try:
        ver = plistlib.load(open(plist, "rb")).get("CFBundleShortVersionString", "?")
    except Exception:
        ver = "?"
    layouts = {}
    for n in ("main", "terminals"):
        p = os.path.join(LAYOUTS, n + ".json")
        if os.path.exists(p):
            layouts[n] = read(p)
    mods = sorted(d for d in os.listdir(MODS)
                  if os.path.isdir(os.path.join(MODS, d)) and "-edited" not in d and not d.endswith(SUFFIX))
    up = st.setdefault("upstream", {})
    seen_dir = os.path.join(SHARE, "upstream-seen")
    first = "version" not in up
    lines = []
    if not first:
        if up["version"] != ver:
            lines.append(f"Herdr 版本：{up['version']} → {ver}")
        for n, text in layouts.items():
            old_p = os.path.join(seen_dir, n + ".json")
            if os.path.exists(old_p) and read(old_p) != text:
                d = list(difflib.unified_diff(read(old_p).splitlines(), text.splitlines(), f"{n}.json(舊)", f"{n}.json(新)", lineterm="", n=2))
                lines.append(f"原廠版面 {n}.json 有變（{len(d)} 行差異）：")
                lines += ["  " + x for x in d[:120]]
        new = sorted(set(mods) - set(up.get("mods", [])))
        gone = sorted(set(up.get("mods", [])) - set(mods))
        if new:
            lines.append("新出現的 mod：" + "、".join(new))
        if gone:
            lines.append("不見的 mod：" + "、".join(gone))
    if DRY:
        return ("digest", "；".join(lines[:1]) or "有變") if lines else None
    os.makedirs(seen_dir, exist_ok=True)
    for n, text in layouts.items():
        write_inplace(os.path.join(seen_dir, n + ".json"), text)
    up["version"], up["mods"] = ver, mods
    if not lines:
        return None
    notes = os.path.join(os.path.dirname(MODS), "update-notes-cache.md")
    if os.path.exists(notes):
        lines += ["", "--- Herdr 更新說明（前 60 行）---"] + read(notes).splitlines()[:60]
    os.makedirs(DIGESTS, exist_ok=True)
    out = os.path.join(DIGESTS, time.strftime("%Y%m%d-%H%M%S") + f"-{ver}.txt")
    write_inplace(out, "\n".join(lines) + "\n")
    head = lines[0].rstrip("：")
    return "digest", f"原廠有新內容（{head}），摘要：{out}"


def rollback():
    n = 0
    for name in NAMES:
        p = os.path.join(PREV, name + ".js")
        if os.path.exists(p):
            write_inplace(os.path.join(MODS, name + SUFFIX, "main.js"), read(p))
            print(f"{name} rolled-back 已退回合併前的副本")
            n += 1
    if not n:
        print("沒有可退回的版本")


def main():
    if "--rollback" in sys.argv:
        return rollback()
    st = load_state()
    for name in NAMES:
        status, msg = sync_one(name, st)
        print(f"{name} {status} {msg}")
    d = digest(st)
    if d:
        print(f"upstream {d[0]} {d[1]}")
    save_state(st)


main()

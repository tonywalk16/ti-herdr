import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, hc, theme, run, checking, exec } from "herdr";

// 待決策收件匣。
// 資料來源不是畫面，而是各 agent 的 hook 在「提出問題」時寫下的紀錄
// （~/.local/share/herdr-decisions/record.py → ~/.local/state/herdr-decisions/pending/<session>__<種類>-<時間>.json）。
//
// 卡片什麼時候消失（只有明確表態才算，絕不因為「後面又有別的訊息」就洗掉）：
//   - 你點了選項，或按「已解決」、×
//   - 選擇題 / 授權：對應的工具真的完成了（hook 會移除）
//   - session 結束
// 在卡片上「直接回覆」文字提問不會移除卡片（回饋不一定是答案），只會顯示你回了什麼，要你按「已解決」。
const STORE = "$HOME/.local/state/herdr-decisions/pending";
const OUT = "$HOME/.local/state/herdr-decisions/outbox";     // 你已回答、還沒送達的（待送出佇列）
const ANS = "$HOME/.local/state/herdr-decisions/answered";   // 已送達的紀錄（留底）
const SAFE = /^[A-Za-z0-9_-]+$/;

// 題目識別碼（顯示在卡片上，回覆時一併送出，讓 agent 知道你在回哪一題）
// 是非題（「…嗎？」「要不要…」「是否…」）沒有條列選項時，自動給「要／不要」兩個按鈕，不必手打
const YESNO = /^(要不要|是否|可不可以|好不好)|(嗎|要不要|是否|可不可以|好不好)[^？?]{0,12}[？?]\s*$/;
const YESNO_OPTS = [{ n: "›", label: "要", plain: true }, { n: "›", label: "不要", plain: true }];

const qidOf = (p) => "Q-" + Math.floor(p.ts * 1000).toString(36).slice(-4);

async function readOutbox() {
  const r = await exec("sh", ["-c", `for f in ${OUT}/*.json; do [ -f "$f" ] && { cat "$f"; echo; }; done; true`]);
  const out = [];
  for (const line of (r.stdout ?? "").split("\n")) {
    if (!line.trim()) continue;
    try { const e = JSON.parse(line); if (e.name && SAFE.test(e.name)) out.push(e); } catch (_e) {}
  }
  return out.sort((a, b) => a.ts - b.ts);   // 舊的先送
}

async function readPending() {
  const r = await exec("sh", ["-c", `for f in ${STORE}/*.json; do [ -f "$f" ] && { cat "$f"; echo; }; done; true`]);
  const out = [];
  for (const line of (r.stdout ?? "").split("\n")) {
    if (!line.trim()) continue;
    try {
      const p = JSON.parse(line);
      if (p.id && SAFE.test(p.id)) out.push(p);
    } catch (_e) {}
  }
  return out.sort((a, b) => b.ts - a.ts);   // 新的在上面
}

function ago(ts) {
  const m = Math.max(0, Math.floor((Date.now() / 1000 - ts) / 60));
  if (m < 1) return "剛剛";
  if (m < 60) return `${m} 分鐘前`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} 小時前` : `${Math.floor(h / 24)} 天前`;
}

const KIND = { ask: "選擇題", perm: "要求授權", text: "提問" };

export default class Decisions extends View {
  init(_props, cx) {
    this.items = [];
    this.inputs = new Map();   // 卡片 id -> InputState（回覆輸入框）
    this.notice = {};          // 卡片 id -> 最近一次送出的結果
    this.open = new Set();     // 展開了前文的卡片 id
    this.sending = new Set();  // 正在送的佇列項目（避免同一筆送兩次）
    // 輸入框草稿：存在 localStorage，面板重載或 Herdr 重開都還原（送出或「已解決」才清掉）
    try { this.drafts = JSON.parse(localStorage.getItem("drafts") ?? "{}"); } catch (_e) { this.drafts = {}; }
    if (checking()) {
      // 檢查模式：每一種卡片各塞一張範例，讓 herdr-app check 真的走過它們的 render
      const a = { address: "t0", pane: "p0", space_name: "demo", tab_name: "demo", status: "blocked" };
      const ts = Date.now() / 1000 - 300;
      this.items = [
        { a, p: { id: "d1", ts, kind: "ask", questions: [
          { header: "外觀", question: "你想用哪一種？", multi: false, options: [{ label: "截圖", description: "給我 Orca 截圖" }, { label: "官方配色", description: "" }] },
          { header: "範圍", question: "要改哪些？", multi: true, options: [{ label: "快捷鍵", description: "" }] }] } },
        { a, p: { id: "d2", ts, kind: "perm", tool: "Bash", summary: "rm -rf ./build" } },
        { a, p: { id: "d3", ts, kind: "text", question: "要繼續嗎？", hint: "回我「好」就開始", context: ["前文 1", "前文 2", "前文 3", "前文 4", "前文 5", "前文 6"], options: [{ n: "1", label: "好" }, { n: "2", label: "不要" }], followup: ts } },
      ];
      for (const it of this.items) this.inputFor(it.p.id);
      return;
    }
    cx.timer.every(2000, (cx) => this.scan(cx));
    cx.timer.every(500, () => this.saveDrafts());
    this.scan(cx);
  }

  saveDrafts() {
    let changed = false;
    for (const [id, s] of this.inputs) {
      const v = s.value();
      if (v && v.trim()) { if (this.drafts[id] !== v) { this.drafts[id] = v; changed = true; } }
      else if (id in this.drafts) { delete this.drafts[id]; changed = true; }
    }
    if (changed) { try { localStorage.setItem("drafts", JSON.stringify(this.drafts)); } catch (_e) {} }
  }

  scan(cx) {
    cx.spawn(async (cx) => {
      let pending = [];
      try { pending = await readPending(); } catch (_e) { return; }
      const live = new Map(agents().map((a) => [a.address, a]));
      // 對應的 terminal 已經不在了（session 異常結束沒來得及清）就不顯示
      const out = pending.filter((p) => live.has(p.terminal)).map((p) => ({ p, a: live.get(p.terminal) }));
      for (const it of out) this.inputFor(it.p.id);   // 輸入框不能在 render 裡建立
      let queue = [];
      try { queue = await readOutbox(); } catch (_e) {}
      for (const it of out) it.queue = queue.filter((e) => e.id === it.p.id);
      this.items = out;
      cx.notify();
      await this.deliver(queue, out, live, new Set(pending.map((x) => x.id)), cx);
    });
  }

  // 投遞待送出佇列：session 有空（不是 working / blocked）才送，一個 session 一次一筆，送完才輪下一筆。
  // 卡片已經不在了（你按了 ×）而且紀錄也沒了，這筆就丟掉；不用猜，不會送到別的地方。
  async deliver(queue, out, live, pendingIds, cx) {
    const busy = new Set();
    for (const e of queue) {
      const it = out.find((x) => x.p.id === e.id);
      if (!it) {
        if (!pendingIds.has(e.id)) exec("sh", ["-c", `rm -f ${OUT}/${e.name}.json`]);
        continue;
      }
      if (busy.has(e.terminal)) continue;
      busy.add(e.terminal);
      const cur = live.get(e.terminal);
      if (!cur || cur.status === "working" || cur.status === "blocked" || this.sending.has(e.name)) continue;
      this.sending.add(e.name);
      const r = await hc(["send", e.terminal, e.text]);
      this.sending.delete(e.name);
      if (r.code === 0) {
        exec("sh", ["-c", `mkdir -p ${ANS} && mv ${OUT}/${e.name}.json ${ANS}/`]);
        this.notice[e.id] = `已送達（${e.qid}）：「${e.shown.slice(0, 40)}」`;
        if (e.final) this.resolve(it, cx); else cx.notify();
      } else {
        this.notice[e.id] = `送出失敗，稍後會再試：${(r.stderr || r.stdout || "").trim().slice(0, 60)}`;
        cx.notify();
      }
    }
  }

  inputFor(id) {
    let s = this.inputs.get(id);
    if (!s) {
      s = InputState.new({ placeholder: "選項都不合適？直接回覆…" });
      s.on("submit", (_e, cx) => { const it = this.items.find((x) => x.p.id === id); if (it) this.reply(it, cx); });
      if (this.drafts[id]) s.set_value(this.drafts[id]);   // 還原上次打到一半的內容
      this.inputs.set(id, s);
    }
    return s;
  }

  // 把這一題的紀錄刪掉並從畫面移除（你明確表態之後才會呼叫）
  resolve(it, cx) {
    if (SAFE.test(it.p.id)) exec("sh", ["-c", `rm -f ${STORE}/${it.p.id}.json`]);
    this.items = this.items.filter((x) => x.p.id !== it.p.id);
    this.inputs.delete(it.p.id);
    if (it.p.id in this.drafts) { delete this.drafts[it.p.id]; try { localStorage.setItem("drafts", JSON.stringify(this.drafts)); } catch (_e) {} }
    cx.notify();
  }

  isLatest(it) {
    return !this.items.some((x) => x.a.address === it.a.address && x.p.kind === "text" && x.p.ts > it.p.ts);
  }

  // 回覆一律帶上題目識別碼和題目，agent 才知道這是在回哪一題（不論是不是最新的一題）
  tag(it) {
    return `（回覆 ${qidOf(it.p)}「${(it.p.question ?? "").slice(0, 30)}」）`;
  }

  // 按鍵類（選擇題 / 授權）：對話框正在等才能按，狀態必須是 blocked，否則按鍵會被打進一般輸入列。
  // 文字提問不走這裡：回答一律先進待送出佇列，session 有空才送（見 deliver）。
  guard(it) {
    const cur = agents().find((x) => x.address === it.a.address);
    if (!cur) return "找不到這個 session，可能已經結束";
    const ok = cur.status === "blocked";   // 只有「按鍵類」（選擇題 / 授權）用到：對話框一定要正在等
    return ok ? null : `這個 session 現在狀態是 ${cur.status}，已不是在等這個回答，所以沒有送出（避免和輸入列裡的內容混在一起）`;
  }

  refuse(it, why, cx) {
    this.notice[it.p.id] = why;
    cx.notify();
  }

  done(it, ok, okText, r, cx, final) {
    this.notice[it.p.id] = ok ? okText : `送出失敗：${(r.stderr || r.stdout || "").trim().slice(0, 80)}`;
    if (ok && final) { this.resolve(it, cx); } else { cx.notify(); }
    cx.timer.after(1500, (cx) => this.scan(cx));
  }

  // 按鍵（選擇題的編號、授權的 1 / Esc、複選的 Enter）。final：這一下就算回答完了。
  press(it, keys, okText, cx, final) {
    const bad = this.guard(it);
    if (bad) return this.refuse(it, bad, cx);
    cx.spawn(async (cx) => {
      const r = await hc(["keys", it.a.address, ...keys]);
      this.done(it, r.code === 0, okText, r, cx, final);
    });
  }

  // 文字提問的回答：先寫進待送出佇列（檔案，重載不會丟），不管 session 現在忙不忙。
  // 之後由 deliver 在 session 有空時送出（不加 --force，對方有未送出的草稿時會等，不會蓋掉）。
  // text 是要送的內容（含識別碼）；shown 是你自己看的原話。final：送達後這題就算回答完，卡片移除。
  say(it, text, shown, cx, final) {
    const name = `${it.p.id}-${Date.now()}`;
    const e = { name, id: it.p.id, qid: qidOf(it.p), terminal: it.a.address, question: it.p.question ?? "", text, shown, final: Boolean(final), ts: Date.now() / 1000 };
    exec("sh", ["-c", `mkdir -p ${OUT} && printf %s "$1" > ${OUT}/${name}.json`, "_", JSON.stringify(e)]).then(() => {
      it.queue = [...(it.queue ?? []), e];
      this.notice[it.p.id] = `已排入待送出（${e.qid}）：session 有空時會自動送出`;
      cx.notify();
      cx.timer.after(300, (cx) => this.scan(cx));
    });
  }

  reply(it, cx) {
    const s = this.inputFor(it.p.id);
    const text = s.value().trim();
    if (!text) return;
    if (it.p.kind === "ask") {
      const bad = this.guard(it);   // 按鍵類：不符合就不送，也不清掉你打的字
      if (bad) return this.refuse(it, bad, cx);
      s.set_value("");
      // 選擇題的對話框：用方向鍵移到最後一項「Other」，再輸入文字。對話框正在等人，所以要 --force。
      // 不能按數字鍵選 Other：實測數字會被當成文字的第一個字（「1,2 都要」變成「41,2 都要」）。
      const downs = it.p.questions?.[0]?.options?.length ?? 0;
      cx.spawn(async (cx) => {
        const k = await hc(["keys", it.a.address, ...Array(downs).fill("down")]);
        if (k.code !== 0) return this.done(it, false, "", k, cx, false);
        const r = await hc(["send", "--force", it.a.address, text]);
        this.done(it, r.code === 0, "已送出回覆", r, cx, true);
      });
    } else {
      s.set_value("");
      // 文字提問：排入佇列但「不」移除卡片。你送的可能只是回饋，不一定回答了這題；由你按「已解決」。
      this.say(it, this.tag(it) + text, text, cx, false);
    }
  }

  render(cx) {
    const t = theme();
    const shown = this.items;
    const btn = (id, text, primary, action) => h_flex().id(id).h(26).px(9).items_center().rounded(6).flex_none()
      .border(1).border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(11.5)
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    // 建議選項：標題（粗）+ 說明，整列可點
    // 建議的選項（提問的人標「（建議）」「(Recommended)」）：強調色邊框＋淡底＋「建議」徽章
    const REC = /\s*[（(]\s*(?:建議|推薦|recommended)\s*[）)]\s*/i;
    const optRow = (id, n, label, desc, action, rec) => {
      const isRec = Boolean(rec) || REC.test(label ?? "");
      const text = String(label ?? "").replace(REC, " ").trim();
      return v_flex().id(id).min_w_0().px(10).py(8).gap(3).rounded(6)
        .border(isRec ? 2 : 1).border_color(isRec ? t.accent : t.input).bg(isRec ? t.selected : t.raised)
        .hover((s) => s.opacity(0.88)).on_click(action)
        .child(h_flex().gap(8).items_start()
          .child(div().text_size(13).font_semibold().text_color(t.accent).child(String(n)))
          .child(div().flex_1().min_w_0().text_size(13).font_semibold().text_color(t.foreground).child(text))
          .when(isRec, (el) => el.child(div().flex_none().px(6).rounded(4).bg(t.accent).text_size(10.5).font_semibold().text_color(t.solid_foreground).child("建議"))))
        .when(Boolean(desc), (el) => el.child(div().pl(18).text_size(11.5).text_color(t.muted).child(desc)));
    };
    // 問題：整張卡片最醒目的一行
    const question = (header, text, context) => v_flex().gap(5)
      .children((context ?? []).map((l) => div().text_size(11.5).text_color(t.dim).child(l)))
      .when(Boolean(header), (el) => el.child(div().text_size(11).font_semibold().text_color(t.accent).child(header)))
      .child(div().text_size(16).font_semibold().text_color(t.foreground).child(text));

    return v_flex().size_full().bg(t.chrome).text_size(12)
      .child(h_flex().px(12).py(10).justify_between().items_center()
        .child(div().font_semibold().text_color(t.foreground).child("待決策"))
        .child(div().text_color(shown.length ? t.blocked : t.dim).child(String(shown.length))))
      .child(v_flex().id("list").flex_1().overflow_y_scrollbar().px(8).pb(8).gap(10)
        .when(shown.length === 0, (el) => el.child(div().p(8).text_color(t.dim).child("目前沒有需要你決定的事")))
        .children(shown.map((it) => {
          const a = it.a, p = it.p, k = p.id;
          const card = v_flex().id(`d-${k}`).p(12).gap(10).rounded(6).bg(t.surface)
            .border(1).border_color(t.border)
            .child(h_flex().id(`h-${k}`).justify_between().items_center().gap(6)
              .hover((s) => s.opacity(0.85))
              .on_click(() => run("pane.focus", { pane: a.pane }))
              .child(div().flex_1().truncate().text_size(11.5).text_color(t.muted).child(`${a.space_name} / ${a.tab_name}`))
              .child(div().text_size(11).text_color(t.dim).child(`${KIND[p.kind] ?? ""} ${p.kind === "text" ? qidOf(p) : ""} · ${ago(p.ts)}`))
              .child(div().id(`x-${k}`).px(4).text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click((_e, cx) => { cx.stop_propagation(); this.resolve(it, cx); }).child("×")));

          if (p.kind === "ask") {
            const qs = p.questions ?? [];
            if (qs.length > 1) card.child(div().text_size(11).text_color(t.dim).child(`共 ${qs.length} 題，請由上而下依序點選`));
            qs.forEach((q, qi) => {
              card.child(v_flex().gap(8)
                .child(question(q.header, q.question, []))
                .when(q.multi, (el) => el.child(div().text_size(11).text_color(t.dim).child("可複選：點選項切換，最後按「確認送出」")))
                .child(v_flex().gap(6).children((q.options ?? []).map((o, i) => optRow(`o-${k}-${qi}-${i}`, i + 1, o.label, o.description,
                  (_e, cx) => this.press(it, [String(i + 1)], `已送出選項 ${i + 1}`, cx, !q.multi && qs.length === 1)))))
                .when(q.multi, (el) => el.child(h_flex().child(btn(`m-${k}-${qi}`, "確認送出", true,
                  (_e, cx) => this.press(it, ["enter"], "已確認", cx, qs.length === 1))))));
            });
          } else if (p.kind === "perm") {
            card.child(question("", `${p.tool} 要求授權`, []))
              .child(div().p(8).rounded(6).bg(t.background).text_size(12).text_color(t.muted).child(p.summary))
              .child(h_flex().gap(6)
                .child(btn(`pa-${k}`, "允許（1）", true, (_e, cx) => this.press(it, ["1"], "已允許", cx, true)))
                .child(btn(`pd-${k}`, "拒絕（Esc）", false, (_e, cx) => this.press(it, ["esc"], "已拒絕", cx, true))));
          } else {
            // 前文：問題之前那則訊息。問題單獨看常常看不懂（「要我現在做嗎？」做什麼？），所以一定要帶前文。
            // 預設只顯示最靠近問題的 4 行，其餘可展開。
            const ctx = p.context ?? [];
            const more = ctx.length > 3;
            const opened = this.open.has(k);
            if (ctx.length) {
              card.child(v_flex().gap(4).p(8).rounded(6).bg(t.background)
                .children((more && !opened ? [ctx[0]] : []).map((l) => div().text_size(12.5).text_color(t.muted).child(l)))
                .when(more && !opened, (el) => el.child(div().text_size(11).text_color(t.dim).child(`⋯ 省略 ${ctx.length - 3} 行`)))
                .children((more && !opened ? ctx.slice(-2) : ctx).map((l) => div().text_size(12.5).text_color(t.muted).child(l)))
                .when(more, (el) => el.child(div().id(`c-${k}`).text_size(11.5).text_color(t.accent)
                  .hover((s) => s.opacity(0.8))
                  .on_click((_e, cx) => { if (this.open.has(k)) this.open.delete(k); else this.open.add(k); cx.notify(); })
                  .child(opened ? "收合前文" : "展開前文"))));
            }
            const opts = (p.options ?? []).length ? p.options : (YESNO.test(p.question ?? "") ? YESNO_OPTS : []);
            card.child(question("", p.question, []))
              .when(Boolean(p.hint), (el) => el.child(div().text_size(12).text_color(t.dim).child(p.hint)))
              .when(opts.length > 0, (el) => el.child(v_flex().gap(6)
                .children(opts.map((o, oi) => optRow(`o-${k}-${oi}`, o.n, o.label, "",
                  (_e, cx) => {
                    const said = o.plain ? o.label : `選 ${o.n}：${o.label}`;
                    this.say(it, `${this.tag(it)}${said}`, said, cx, true);
                  }, o.recommended)))))
              .when(Boolean(p.followup), (el) => el.child(div().text_size(11).text_color(t.dim)
                .child("你之後在 session 裡又輸入過內容，這題可能已經回答了；若是，請按「已解決」")));
          }

          // 待送出：你已經回答、還沒送達的（session 忙碌時會留在這裡，有空自動送）
          const qd = it.queue ?? [];
          if (qd.length) {
            const cur = agents().find((x) => x.address === a.address);
            card.child(v_flex().gap(4).p(8).rounded(6).bg(t.background)
              .children(qd.map((e) => div().text_size(12).text_color(t.foreground).child(`⏳ 待送出：${e.shown}`)))
              .child(div().text_size(11).text_color(t.dim).child(cur && (cur.status === "working" || cur.status === "blocked")
                ? `session 目前${cur.status === "working" ? "忙碌中" : "在等別的決定"}，有空時會自動送出，不用守著`
                : "即將送出")));
          }

          // 選項都不合適：直接回覆（授權對話框不提供，要附說明請回 session 處理）
          if (p.kind !== "perm") {
            card.child(h_flex().gap(6).items_center()
              .child(Input.new(this.inputs.get(k)).flex_1().h(28).px(8).rounded(6).border(1).border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground))
              .child(btn(`s-${k}`, "送出", true, (_e, cx) => this.reply(it, cx))));
          }
          if (p.kind === "text") {
            card.child(h_flex().child(btn(`r-${k}`, "已解決", false, (_e, cx) => this.resolve(it, cx))));
          }
          return card.when(Boolean(this.notice[k]), (el) => el.child(div().text_size(11).text_color(t.dim).child(this.notice[k])));
        })));
  }
}

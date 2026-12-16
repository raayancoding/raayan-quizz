/* Raayan Quizz — smarter practice: mistake bank (spaced repetition), challenge mode,
 * parent view (long-press logo), export/import progress. */
(() => {
  "use strict";
  const RQ = window.RQ;
  const { $, el } = RQ;

  // ---------------- mistake bank ----------------
  // progress.mistakes[quizId] = { [qid]: { n: wrongCount, due: ts, box: 0..3, subject, title } }
  const SPACING = [1, 3, 7, 21].map((d) => d * 86400000);
  function bank() { const p = RQ.progress; p.mistakes = p.mistakes || {}; return p.mistakes; }
  function dueMistakes(subjectFilter) {
    const out = [];
    const now = Date.now();
    Object.entries(bank()).forEach(([quizId, qs]) => Object.entries(qs).forEach(([qid, m]) => {
      if (subjectFilter && m.subject !== subjectFilter) return;
      out.push({ quizId, qid, ...m, due: m.due || 0, overdue: now - (m.due || 0) });
    }));
    return out.sort((a, b) => b.overdue - a.overdue);
  }
  const countMistakes = (s) => Object.values(bank()).reduce((n, qs) => n + Object.values(qs).filter((m) => !s || m.subject === s).length, 0);
  const dueCount = (s) => dueMistakes(s).filter((m) => m.due <= Date.now()).length;

  RQ.hooks.onAnswer.push((q, right, session) => {
    const quiz = RQ.activeQuiz;
    if (!quiz || !quiz.id || quiz.subject === "A Demo") return;
    const b = bank();
    const inFix = !!(session.cfg && session.cfg.srcOf);   // mixed session (fix / quick play / daily): ids are quizId::qid
    const src = inFix ? session.cfg.srcOf[q.id] : quiz.id;
    if (!src) return;
    const qid = inFix ? String(q.id).split("::").pop() : q.id;
    const entry = (b[src] = b[src] || {});
    if (!right) {
      const m = entry[qid] || { n: 0, box: 0, subject: inFix ? (session.cfg.subjectOf || {})[q.id] : quiz.subject, title: quiz.title };
      m.n += 1; m.box = 0; m.due = Date.now() + SPACING[0]; m.last = Date.now();
      entry[qid] = m;
    } else if (entry[qid]) {
      const m = entry[qid];
      m.box = (m.box | 0) + 1;
      if (m.box >= SPACING.length) delete entry[qid];     // mastered: 4 correct in a row over 1+3+7+21 days
      else m.due = Date.now() + SPACING[m.box];
      if (!Object.keys(entry).length) delete b[src];
    }
    RQ.saveProgress();
  });

  // "Fix my mistakes" — builds a synthetic quiz from due items across quizzes of one subject
  async function startFix(subject) {
    const items = dueMistakes(subject);
    const due = items.filter((m) => m.due <= Date.now());
    const pick = (due.length ? due : items).slice(0, 20);
    if (!pick.length) { alert("No mistakes to fix — nice!"); return; }
    const byQuiz = {};
    pick.forEach((m) => (byQuiz[m.quizId] = byQuiz[m.quizId] || []).push(m.qid));
    const metas = (RQ.quizIndex && RQ.quizIndex.quizzes) || [];
    const questions = [], srcOf = {}, subjectOf = {};
    for (const [quizId, qids] of Object.entries(byQuiz)) {
      const meta = metas.find((x) => x.id === quizId);
      if (!meta) continue;
      try {
        const qz = await RQ.fetchQuiz(meta);
        qz.questions.filter((q) => qids.includes(q.id)).forEach((q) => { const sid = `${quizId}::${q.id}`; questions.push({ ...q, id: sid }); srcOf[sid] = quizId; subjectOf[sid] = meta.subject; });
      } catch { /* skip missing quiz */ }
    }
    if (!questions.length) { alert("Couldn't load those questions."); return; }
    RQ.activeQuiz = { id: `fix-${subject || "all"}`, title: `🩹 Fix my mistakes${subject ? " · " + subject.replace(/-/g, " ") : ""}`, subject: subject || "Mixed", questions, fixMode: true };
    RQ.startSession({ count: questions.length, difficulty: "all", topic: "all", shuffle: true, instant: true, timer: false, timerMin: 10, fixMode: true, srcOf, subjectOf, noRecord: true });
  }

  // normalise synthetic ids back to original when recording mistakes in fix mode (handled via srcOf),
  // and keep fix sessions out of best-score/history: app checks cfg.noRecord
  function renderFixCard() {
    let box = $("#fix-card");
    if (!box) { box = el("div", "fix-card hidden"); box.id = "fix-card"; $("#home-categories").before(box); }
    const total = countMistakes(), due = dueCount();
    if (!total) { box.classList.add("hidden"); return; }
    box.classList.remove("hidden");
    box.innerHTML = "";
    box.appendChild(el("span", "fix-ico", "🩹"));
    const t = el("div", "fix-txt");
    t.appendChild(el("strong", null, due ? `${due} mistake${due > 1 ? "s" : ""} ready to fix today` : `${total} mistake${total > 1 ? "s" : ""} in your bank`));
    t.appendChild(el("span", "muted", due ? "Beat them now and they come back less often." : "Nothing due right now — come back tomorrow."));
    box.appendChild(t);
    const b = el("button", "primary", "Fix my mistakes");
    b.addEventListener("click", () => startFix(null));
    box.appendChild(b);
  }
  RQ.hooks.onHome.push(renderFixCard);

  // subject-level fix button on the trail header
  RQ.hooks.onSubject.push((cat, sub) => {
    let b = $("#subject-fix");
    if (!b) { b = el("button", "ghost-btn subject-fix"); b.id = "subject-fix"; $("#subject-progress").after(b); }
    const n = countMistakes(sub);
    b.classList.toggle("hidden", !n);
    b.textContent = `🩹 Fix my ${n} ${sub.replace(/-/g, " ")} mistake${n > 1 ? "s" : ""}`;
    b.onclick = () => startFix(sub);
  });

  // ---------------- challenge mode (60 s blitz, 3 lives, combo) ----------------
  function startChallenge() {
    const q = RQ.activeQuiz;
    if (!q) return;
    RQ.startSession({ count: q.questions.length, difficulty: "all", topic: "all", shuffle: true, instant: false, timer: true, timerMin: 1,
      challenge: true, lives: 3, noRecord: false, label: "⚡ Challenge" });
  }
  RQ.hooks.onAnswer.push((q, right, session) => {
    if (!session.cfg.challenge) return;
    if (!right) session.lives -= 1;                        // combo itself is tracked by the core engine
    if (right && session.combo >= 2) { session.score += Math.min(3, session.combo - 1); } // combo bonus points
    const hud = $("#ch-hud");
    if (hud) hud.textContent = `${"❤️".repeat(Math.max(0, session.lives))}${"🖤".repeat(3 - Math.max(0, session.lives))} · 🔥x${session.combo}`;
    $("#q-score").textContent = `⭐ ${session.score}`;
    // auto-advance quickly; end on 0 lives
    setTimeout(() => {
      if (RQ.session !== session) return;
      if (session.lives <= 0) RQ.finish(); else $("#btn-next").click();
    }, right ? 450 : 900);
  });

  // ---------------- parent view ----------------
  function parentView() {
    const p = RQ.progress, g = (RQ.game && RQ.game.g()) || {};
    const metas = (RQ.quizIndex && RQ.quizIndex.quizzes) || [];
    const bySub = {};
    metas.forEach((m) => { if (RQ.isDemoMeta(m)) return; const s = m.subject; bySub[s] = bySub[s] || { n: 0, done: 0, best: [], mistakes: countMistakes(s) }; bySub[s].n++; if (p.best[m.id] != null) { bySub[s].done++; bySub[s].best.push(p.best[m.id]); } });
    const hist = metas.map((m) => ({ m, h: RQ.loadHistory(m.id) })).filter((x) => x.h && x.h.runs.length);
    const time = hist.reduce((s, x) => s + x.h.runs.reduce((a, r) => a + (r.timeSec || 0), 0), 0);
    const weakTopics = {};
    Object.values(bank()).forEach((qs) => Object.values(qs).forEach((m) => { weakTopics[m.subject] = (weakTopics[m.subject] || 0) + m.n; }));

    let d = $("#parent-dlg"); if (d) d.remove();
    d = el("div", "pdlg"); d.id = "parent-dlg";
    const card = el("div", "card pop pdlg-card");
    card.appendChild(el("h2", null, "👨‍👩‍👧 Parent view"));
    card.appendChild(el("p", "muted", "Long-press the logo to open this. Everything is stored only on this device."));
    const stats = el("div", "stat-grid");
    [["⭐", `${p.totalCorrect}/${p.totalAnswered}`, "Correct / answered"], ["🎯", p.totalAnswered ? `${Math.round((100 * p.totalCorrect) / p.totalAnswered)}%` : "—", "Overall accuracy"],
     ["⏱️", `${Math.round(time / 60)} min`, "Time in quizzes"], ["🔥", `${g.streak || 0} (best ${g.bestStreak || 0})`, "Day streak"],
     ["📖", `${p.pagesRead} pages · ${p.booksRead} books`, "Reading"], ["🩹", String(countMistakes()), "Open mistakes"]]
      .forEach(([i, v, l]) => { const c = el("div", "stat-card"); c.appendChild(el("div", "stat-ico", i)); c.appendChild(el("div", "stat-val", v)); c.appendChild(el("div", "stat-lbl", l)); stats.appendChild(c); });
    card.appendChild(stats);
    card.appendChild(el("h3", "section-h", "Per subject"));
    const tbl = el("table", "ptable");
    tbl.innerHTML = "<thead><tr><th>Subject</th><th>Quizzes</th><th>Avg best</th><th>Mistakes</th></tr></thead>";
    const tb = el("tbody");
    Object.keys(bySub).sort().forEach((s) => {
      const x = bySub[s];
      const avg = x.best.length ? Math.round(x.best.reduce((a, b) => a + b, 0) / x.best.length) : null;
      const tr = el("tr");
      tr.innerHTML = `<td>${s.replace(/-/g, " ")}</td><td>${x.done}/${x.n}</td><td>${avg == null ? "—" : avg + "%"}</td><td>${x.mistakes}</td>`;
      if (avg != null && avg < 60) tr.classList.add("weak");
      tb.appendChild(tr);
    });
    tbl.appendChild(tb); card.appendChild(tbl);
    const weakest = Object.entries(weakTopics).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (weakest.length) card.appendChild(el("p", null, `Needs most practice: ${weakest.map(([s, n]) => `${s.replace(/-/g, " ")} (${n} wrong)`).join(", ")}`));
    card.appendChild(el("h3", "section-h", "Recent attempts"));
    const list = el("div", "plist");
    hist.flatMap((x) => x.h.runs.map((r) => ({ r, m: x.m }))).sort((a, b) => b.r.date - a.r.date).slice(0, 12)
      .forEach(({ r, m }) => { const row = el("div", "history-row"); row.appendChild(el("span", null, `${m.title} — ${r.score}/${r.total} (${r.pct}%)`)); row.appendChild(el("span", "muted", new Date(r.date).toLocaleString())); list.appendChild(row); });
    if (!list.children.length) list.appendChild(el("p", "muted", "No attempts yet."));
    card.appendChild(list);
    (RQ.parentSections || []).forEach((fn) => { try { card.appendChild(fn()); } catch (e) { console.error(e); } });

    const acts = el("div", "results-actions");
    const ex = el("button", "primary", "⬇️ Save backup");
    ex.addEventListener("click", saveBackup);
    const im = el("label", "ghost-btn", "⬆️ Restore backup");
    const fi = document.createElement("input"); fi.type = "file"; fi.accept = ".json,.txt,application/json,text/plain"; fi.hidden = true;
    fi.addEventListener("change", (e) => restoreFile(e.target.files[0]));
    im.appendChild(fi);
    const cl = el("button", "ghost-btn", "Close");
    cl.addEventListener("click", () => d.remove());
    acts.append(ex, im, cl);
    card.appendChild(acts);
    d.appendChild(card);
    document.body.appendChild(d);
  }

  // ---------------- backup / restore ----------------
  // A backup holds EVERYTHING the kid earned: every raayan-quizz:* localStorage key (progress with
  // trophies, stickers, XP, streak, mistake bank; per-question status; history; paused runs; profile;
  // reading positions) plus the quizzes they uploaded (IndexedDB). Uploaded PDF books are not included.
  const PREFIX = "raayan-quizz:";
  async function snapshot() {
    const ls = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(PREFIX)) ls[k] = localStorage.getItem(k); }
    let quizzes = [];
    try { if (window.RQStore) quizzes = await RQStore.all("quizzes"); } catch { /* no IndexedDB */ }
    return { app: "raayan-quizz", kind: "backup", version: RQ.APP_VERSION, exportedAt: new Date().toISOString(),
      name: (RQ.game && RQ.game.profile && RQ.game.profile.name) || "", data: ls, quizzes };
  }
  function stampBackup() { RQ.progress.lastBackup = Date.now(); RQ.saveProgress(); RQ.syncAwards && RQ.celebrateAwards && RQ.celebrateAwards(RQ.syncAwards()); paintBackupWhen(); }
  const native = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const plug = (n) => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[n]) || null;

  // Save text/base64 as a file: Android app -> cache file + share sheet (Drive, Files, WhatsApp…); browser -> download.
  async function saveFile(name, data, mime, { base64 = false, title = "" } = {}) {
    const FS = plug("Filesystem"), SH = plug("Share");
    if (native() && FS && SH) {
      const w = await FS.writeFile(Object.assign({ path: name, data, directory: "CACHE" }, base64 ? {} : { encoding: "utf8" }));
      try { await FS.writeFile(Object.assign({ path: `RaayanQuizz/${name}`, data, directory: "DOCUMENTS", recursive: true }, base64 ? {} : { encoding: "utf8" })); } catch { /* no public Documents access */ }
      try { await SH.share({ title: title || name, files: [w.uri] }); } catch { /* share sheet dismissed */ }
      return "shared";
    }
    const blob = base64 ? await (await fetch(`data:${mime};base64,${data}`)).blob() : new Blob([data], { type: mime });
    try {
      const f = new File([blob], name, { type: mime });
      if (base64 && navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: title || name }); return "shared"; }
    } catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return "downloaded";
  }

  async function saveBackup() {
    try {
      const snap = await snapshot();
      const how = await saveFile(`raayan-quizz-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(snap), "application/json", { title: "Raayan Quizz backup" });
      stampBackup();
      if (how === "downloaded" && RQ.game) RQ.game.toast("💾 Backup saved", "Keep the file safe — restore it from the Trophy Room.");
    } catch (e) { alert("Could not save the backup: " + e.message + "\nTry “Copy backup code” instead."); }
  }
  async function backupCode() {
    const snap = await snapshot();
    return "RQ1." + window.LZString.compressToEncodedURIComponent(JSON.stringify(snap));
  }
  function parseBackup(text) {
    const s = String(text || "").trim();
    if (!s) throw new Error("nothing to restore");
    let j;
    if (s.startsWith("RQ1.")) {
      const raw = window.LZString.decompressFromEncodedURIComponent(s.slice(4).replace(/\s+/g, ""));
      if (!raw) throw new Error("the backup code is incomplete or damaged");
      j = JSON.parse(raw);
    } else j = JSON.parse(s);
    if (!j || j.app !== "raayan-quizz" || !j.data || typeof j.data !== "object") throw new Error("this is not a Raayan Quizz backup");
    return j;
  }
  async function restoreBackup(text) {
    let j;
    try { j = parseBackup(text); } catch (e) { alert("Restore failed: " + e.message); return false; }
    let p = {}; try { p = JSON.parse(j.data[`${PREFIX}progress`] || "{}"); } catch { /* ignore */ }
    const what = [`${p.totalAnswered || 0} answers`, `${(p.awards && Object.keys(p.awards).length) || 0} stamps`, `${(p.game && p.game.xp) || 0} XP`];
    if (j.quizzes && j.quizzes.length) what.push(`${j.quizzes.length} of your own quizzes`);
    if (!confirm(`Restore the backup${j.name ? " of " + j.name : ""} from ${j.exportedAt ? new Date(j.exportedAt).toLocaleDateString() : "file"}?\n(${what.join(", ")})\n\nThis replaces the progress on this device.`)) return false;
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
    Object.entries(j.data).forEach(([k, v]) => { if (k.startsWith(PREFIX) && typeof v === "string") localStorage.setItem(k, v); });
    if (window.RQStore && Array.isArray(j.quizzes)) {
      for (const rec of j.quizzes) { try { if (rec && rec.id && rec.quiz && !RQ.quickValidate(rec.quiz).length) await RQStore.put("quizzes", rec); } catch { /* skip */ } }
    }
    location.reload();
    return true;
  }
  function restoreFile(file) {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => restoreBackup(r.result);
    r.readAsText(file);
  }
  // a small dialog with a textarea: works even where the clipboard API is blocked (kids can long-press copy/paste)
  function codeDialog(mode, code) {
    let d = $("#code-dlg"); if (d) d.remove();
    d = el("div", "pdlg"); d.id = "code-dlg";
    const card = el("div", "card pop pdlg-card");
    card.appendChild(el("h2", null, mode === "copy" ? "📋 Your backup code" : "📥 Paste your backup code"));
    card.appendChild(el("p", "muted", mode === "copy"
      ? "Copy all of this text and keep it somewhere safe — send it to yourself on WhatsApp or email, or save it in Notes."
      : "Paste the backup code you saved earlier (it starts with RQ1.)."));
    const ta = document.createElement("textarea"); ta.rows = 6; ta.className = "code-box"; ta.value = code || ""; ta.readOnly = mode === "copy";
    card.appendChild(ta);
    const acts = el("div", "results-actions");
    if (mode === "copy") {
      const c = el("button", "primary", "📋 Copy");
      c.addEventListener("click", async () => {
        ta.select();
        try { await navigator.clipboard.writeText(ta.value); } catch { try { document.execCommand("copy"); } catch { /* manual copy */ } }
        c.textContent = "✅ Copied!"; stampBackup();
      });
      acts.appendChild(c);
      if (navigator.share || (native() && plug("Share"))) {
        const s = el("button", "ghost-btn", "📤 Send…");
        s.addEventListener("click", async () => {
          try { if (native() && plug("Share")) await plug("Share").share({ title: "Raayan Quizz backup code", text: ta.value }); else await navigator.share({ title: "Raayan Quizz backup code", text: ta.value }); stampBackup(); } catch { /* dismissed */ }
        });
        acts.appendChild(s);
      }
    } else {
      const pc = el("button", "ghost-btn", "📋 Paste from clipboard");
      pc.addEventListener("click", async () => { try { ta.value = await navigator.clipboard.readText(); } catch { ta.focus(); alert("Tap inside the box and paste (long-press → Paste)."); } });
      const go = el("button", "primary", "⬆️ Restore");
      go.addEventListener("click", () => restoreBackup(ta.value));
      acts.append(pc, go);
    }
    const cl = el("button", "ghost-btn", "Close");
    cl.addEventListener("click", () => d.remove());
    acts.appendChild(cl);
    card.appendChild(acts); d.appendChild(card); document.body.appendChild(d);
    if (mode === "copy") ta.select(); else ta.focus();
  }
  function paintBackupWhen() {
    const w = $("#backup-when");
    if (!w) return;
    const ts = RQ.progress.lastBackup;
    const days = ts ? Math.floor((Date.now() - ts) / 86400000) : null;
    w.textContent = ts ? `Last backup: ${new Date(ts).toLocaleDateString()}${days >= 14 ? " — time for a fresh one!" : ""}` : "No backup yet — save one now, it takes two seconds.";
    w.classList.toggle("warn", !ts || days >= 14);
  }
  RQ.hooks.onAwards.push(paintBackupWhen);
  // gentle nudge on Home once there is real progress and no recent backup
  RQ.hooks.onHome.push(() => {
    let n = $("#backup-nudge");
    const p = RQ.progress, ts = p.lastBackup || 0;
    const need = (p.totalAnswered || 0) >= 50 && Date.now() - ts > 14 * 86400000 && Date.now() - (p.nudgedAt || 0) > 3 * 86400000;
    if (!need) { if (n) n.remove(); return; }
    if (!n) { n = el("div", "fix-card backup-nudge"); n.id = "backup-nudge"; $("#home-categories").before(n); }
    n.innerHTML = "";
    n.appendChild(el("span", "fix-ico", "💾"));
    const t = el("div", "fix-txt");
    t.appendChild(el("strong", null, ts ? "Time to back up your progress" : "Save your progress so you never lose it"));
    t.appendChild(el("span", "muted", "Stamps, stickers, XP and every answered question — in one file."));
    n.appendChild(t);
    const b = el("button", "primary", "Save backup");
    b.addEventListener("click", async () => { await saveBackup(); n.remove(); });
    const x = el("button", "ghost-btn", "Later");
    x.addEventListener("click", () => { RQ.progress.nudgedAt = Date.now(); RQ.saveProgress(); n.remove(); });
    n.append(b, x);
  });

  // ---------------- wiring ----------------
  function bind() {
    // long-press (700 ms) on the logo -> parent view
    const brand = document.querySelector(".brand");
    let t = null;
    const start = () => { t = setTimeout(() => { t = null; parentView(); }, 700); };
    const cancel = () => { if (t) { clearTimeout(t); t = null; } };
    brand.addEventListener("pointerdown", start);
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => brand.addEventListener(ev, cancel));
    brand.addEventListener("contextmenu", (e) => { e.preventDefault(); parentView(); });

    // challenge button among the play modes on setup
    const btn = el("button", "mode-btn", "");
    btn.type = "button"; btn.id = "btn-challenge";
    btn.append(el("strong", null, "⚡ 60-second Challenge"), el("span", "muted", "3 lives · combo points"));
    $("#setup-modes").appendChild(btn);
    btn.addEventListener("click", startChallenge);

    // backup box in the Trophy Room
    $("#bk-save").addEventListener("click", saveBackup);
    $("#bk-file").addEventListener("change", (e) => { restoreFile(e.target.files[0]); e.target.value = ""; });
    $("#bk-copy").addEventListener("click", async () => { try { codeDialog("copy", await backupCode()); } catch (e) { alert("Could not build the code: " + e.message); } });
    $("#bk-paste").addEventListener("click", () => codeDialog("paste"));
  }

  RQ.practice = { startFix, startChallenge, parentView, countMistakes, dueCount, dueMistakes };
  RQ.backup = { snapshot, saveBackup, backupCode, parseBackup, restoreBackup, saveFile, native, plug };
  bind();
})();

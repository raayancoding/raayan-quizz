/* Raayan Quizz — extras: Weekly Cup, Memory Match, ghost races, grown-up goals and the Android daily reminder. */
(() => {
  "use strict";
  const RQ = window.RQ;
  const { $, el } = RQ;
  const DAY = 86400000;
  const hash = RQ.fun.hash;
  const toast = (h, b) => RQ.game.toast(h, b);
  const xp = (n) => RQ.game.addXp(n);
  const fmt = (sec) => `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, "0")}s`;
  const showEn = () => { try { return localStorage.getItem("raayan-quizz:show-en") !== "off"; } catch { return true; } };
  const metas = () => (RQ.quizIndex && RQ.quizIndex.quizzes) || [];
  const siteBase = () => (RQ.isNative ? RQ.CONFIG.booksRemote : location.origin + location.pathname);
  const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const rightCount = (s) => s.answers.filter((a) => a && a.right).length;
  function modeBtn(id, fn) {
    const b = el("button", "mode-btn hidden"); b.type = "button"; b.id = id;
    b.append(el("strong"), el("span", "muted"));
    b.addEventListener("click", fn);
    $("#setup-modes").appendChild(b);
    return b;
  }
  const setMode = (b, title, sub) => { b.firstChild.textContent = title; b.lastChild.textContent = sub; };

  // ---------------- weekly cup ----------------
  // same week + same shelf = the same 15 questions on every device; best score wins, time breaks ties
  const CUP_CHAPTERS = 5, CUP_PER = 3;
  const cupItems = (cat) => metas().filter((m) => !RQ.isDemoMeta(m) && !m.local && RQ.categoryOf(m) === cat);
  const cupShelves = (all) => RQ.categoryList(all).map((c) => c.name).filter((c) => c !== "Demo" && c !== "My Quizzes" && cupItems(c).length);
  const cupKey = (week, cat) => `${week}|${cat}`;
  const cupRec = (week, cat) => (RQ.progress.cup || {})[cupKey(week, cat)] || null;
  const daysLeft = () => 7 - (new Date().getDay() || 7);
  const cupLink = (week, cat) => `${siteBase()}#w=${week}.${encodeURIComponent(cat)}`;
  function cupShelf() {
    const list = cupShelves(false);
    return list.includes(RQ.progress.cupShelf) ? RQ.progress.cupShelf : list[0];
  }
  async function playCup(cat) {
    const week = RQ.game.weekKey();
    const rng = RQ.mulberry32(hash(`cup:${week}:${cat}`));
    const pool = cupItems(cat).sort((a, b) => (a.id < b.id ? -1 : 1));
    const got = await RQ.fun.collect(RQ.shuffle(pool, rng).slice(0, CUP_CHAPTERS), CUP_PER, rng, false);
    RQ.fun.playMixed("weekly-cup", `🏆 Weekly Cup · ${cat}`, got, { cup: { week, cat }, seed: hash(`cuporder:${week}:${cat}`) });
  }
  function cupInvite(week, cat) {
    const r = cupRec(week, cat);
    const mine = r ? ` My first try: ${r.first.score}/${r.total} in ${fmt(r.first.sec)}.` : "";
    RQ.share.shareText(`🏆 Raayan Quizz Weekly Cup (${cat}) — everyone gets the same ${CUP_CHAPTERS * CUP_PER} questions this week.${mine} Can you beat that? ${cupLink(week, cat)}`, "Raayan Quizz Weekly Cup");
  }
  function cupDialog(preCat, note) {
    const week = RQ.game.weekKey();
    const shelves = cupShelves(false);
    if (preCat && !shelves.includes(preCat) && cupShelves(true).includes(preCat)) shelves.push(preCat);
    if (!shelves.length) return;
    let cat = shelves.includes(preCat) ? preCat : cupShelf();
    const { card, close } = RQ.dialog("cup-dlg", "🏆 Weekly Cup");
    if (note) card.appendChild(el("p", "muted", note));
    const left = daysLeft();
    card.appendChild(el("p", "muted", `Week ${week.slice(6)}: everyone gets the same ${CUP_CHAPTERS * CUP_PER} questions. Highest score wins and the fastest time breaks a tie. ${left ? `A new cup starts in ${left} day${left > 1 ? "s" : ""}.` : "Last day — a new cup starts tomorrow!"}`));
    const best = el("p", "cup-best");
    const paint = () => {
      const r = cupRec(week, cat);
      best.textContent = r ? `First try ${r.first.score}/${r.total} in ${fmt(r.first.sec)} · best ${r.score}/${r.total} in ${fmt(r.sec)} (${r.tries} tr${r.tries > 1 ? "ies" : "y"})`
        : "You haven't played this week's cup yet. Your first try is the one that counts with friends!";
    };
    if (shelves.length > 1) {
      const sel = el("select", "cup-shelf"); sel.setAttribute("aria-label", "Shelf");
      shelves.forEach((c) => { const o = el("option", null, c); o.value = c; sel.appendChild(o); });
      sel.value = cat;
      sel.addEventListener("change", () => { cat = sel.value; paint(); });
      card.appendChild(sel);
    } else card.appendChild(el("p", null, `Shelf: ${cat}`));
    paint();
    card.appendChild(best);
    const acts = el("div", "results-actions");
    const go = el("button", "primary big", "▶ Play the cup");
    go.addEventListener("click", async () => {
      go.disabled = true;
      try { close(); await playCup(cat); } catch (e) { alert((e && e.message) || "Couldn't start the cup."); }
    });
    const inv = el("button", "ghost-btn", "📤 Invite friends");
    inv.addEventListener("click", () => cupInvite(week, cat));
    const cl = el("button", "ghost-btn", "Close");
    cl.addEventListener("click", close);
    acts.append(go, inv, cl);
    card.appendChild(acts);
  }
  RQ.hooks.onFinish.push((s) => {
    if (!s.cfg.cup) return;
    const { week, cat } = s.cfg.cup, p = RQ.progress, total = s.questions.length;
    const sec = Math.floor((Date.now() - s.startTime) / 1000);
    s.cupTime = sec;
    p.cup = p.cup || {};
    const k = cupKey(week, cat), old = p.cup[k];
    if (!old) p.cup[k] = { score: s.score, total, sec, tries: 1, first: { score: s.score, sec } };
    else {
      old.tries += 1;
      if (s.score > old.score || (s.score === old.score && sec < old.sec)) { old.score = s.score; old.sec = sec; }
    }
    const keys = Object.keys(p.cup).sort();
    while (keys.length > 16) delete p.cup[keys.shift()];
    p.cupShelf = cat;
    RQ.saveProgress();
    if (!old) xp(40);
    const r = p.cup[k], ex = $("#res-extra");
    ex.appendChild(el("div", null, `🏆 Weekly Cup, week ${week.slice(6)}: ${s.score}/${total} in ${fmt(sec)}.${old ? ` Your best: ${r.score}/${total} in ${fmt(r.sec)}.` : " +40 XP for your first try!"}`));
    const b = el("button", "ghost-btn", "📤 Challenge my friends");
    b.addEventListener("click", () => cupInvite(week, cat));
    ex.appendChild(b);
  });
  RQ.hooks.onHome.push(() => {
    const row = $("#quick-row");
    if (!row || !row.children.length || !cupShelves(false).length) return;
    const week = RQ.game.weekKey(), r = cupRec(week, cupShelf()), left = daysLeft();
    const b = el("button", `quick-btn q-cup${r ? " done" : ""}`); b.type = "button";
    b.append(el("span", "q-ico", "🏆"), el("strong", null, "Weekly Cup"),
      el("span", "muted", r ? `Best ${r.score}/${r.total} · ${fmt(r.sec)}` : left ? `Same 15 for all · ${left} day${left > 1 ? "s" : ""} left` : "Same 15 for all · last day!"));
    b.addEventListener("click", () => { RQ.sndClick(); cupDialog(); });
    row.appendChild(b);
  });
  async function openCupHash() {
    const m = /^#w=(\d{4}-W\d{2})\.(.+)$/.exec(location.hash || "");
    if (!m) return;
    history.replaceState(null, "", location.pathname + location.search);
    await RQ.ready;
    let cat = "";
    try { cat = decodeURIComponent(m[2]); } catch { /* bad escape */ }
    if (!cupShelves(true).includes(cat)) { alert("This cup is for a shelf this app doesn't have (yet)."); return; }
    cupDialog(cat, m[1] === RQ.game.weekKey() ? "A friend invited you to this week's cup!" : "That cup has ended — here is this week's.");
  }

  // ---------------- memory match ----------------
  const MEM_PAIRS = 6, MEM_MIN = 4;
  function memoryPairs(q) {
    const out = [], used = new Set(), norm = (s) => String(s).trim().toLowerCase();
    const add = (a, b, ea, eb) => {
      const x = norm(a), y = norm(b);
      if (!x || !y || x === y || used.has(x) || used.has(y)) return;
      used.add(x); used.add(y);
      out.push({ a, b, ea, eb });
    };
    q.questions.forEach((x) => {
      if (x.kind !== "match") return;
      const enP = x.en && Array.isArray(x.en.pairs) ? x.en.pairs : [];
      x.pairs.forEach((p, i) => {
        if (p[0].length > 44 || p[1].length > 44) return;
        const e = enP[i] || [];
        add(p[0], p[1], Array.isArray(e) ? e[0] : e.left, Array.isArray(e) ? e[1] : e.right);
      });
    });
    if (out.length >= MEM_MIN) return out;
    // chapters without match questions: pair a short question with its answer
    q.questions.forEach((x) => {
      if (x.kind !== "choice" || x.type !== "single" || x.isBool || x.question.length > 60) return;
      const i = [...x.correct][0], ans = x.options[i];
      if (ans && ans.length <= 30) add(x.question, ans, x.en && x.en.question, x.en && (x.en.options || [])[i]);
    });
    return out;
  }
  let mem = null;
  function memoryView() {
    let v = $("#view-memory");
    if (v) return v;
    v = el("section", "view hidden"); v.id = "view-memory";
    const back = el("button", "back", "← Back to the quiz");
    back.addEventListener("click", () => RQ.openSetup());
    const card = el("div", "card mem-wrap");
    const sub = el("p", "muted"); sub.id = "mem-sub";
    const stats = el("div", "chips mem-stats"); stats.id = "mem-stats";
    const grid = el("div", "mem-grid"); grid.id = "mem-grid";
    const done = el("div", "mem-done hidden"); done.id = "mem-done";
    card.append(el("h2", null, "🧠 Memory Match"), sub, stats, grid, done);
    v.append(back, card);
    $("#app").appendChild(v);
    return v;
  }
  const memSec = () => (mem && mem.t0 ? Math.floor(((mem.t1 || Date.now()) - mem.t0) / 1000) : 0);
  function paintMem() {
    if (!mem) return;
    if ($("#view-memory").classList.contains("hidden")) { clearInterval(mem.timer); return; }
    $("#mem-stats").replaceChildren(el("span", null, `🔁 ${mem.moves} moves`), el("span", null, `⏱ ${fmt(memSec())}`), el("span", null, `✅ ${mem.found}/${mem.n} pairs`));
  }
  function memDone() {
    mem.t1 = Date.now();
    clearInterval(mem.timer);
    const p = RQ.progress, sec = memSec(), old = (p.memory || {})[mem.quizId];
    const isBest = !old || mem.moves < old[0] || (mem.moves === old[0] && sec < old[1]);
    p.memory = p.memory || {};
    if (isBest) p.memory[mem.quizId] = [mem.moves, sec];
    p.memoryWins = (p.memoryWins | 0) + 1;
    RQ.saveProgress();
    const sharp = mem.moves <= mem.n + 3;
    xp(sharp ? 20 : 10);
    RQ.burstConfetti(140, 0.5); RQ.sndWin();
    paintMem();
    const box = $("#mem-done");
    const acts = el("div", "results-actions");
    const again = el("button", "primary", "🔁 Play again");
    again.addEventListener("click", startMemory);
    const back = el("button", "ghost-btn", "🚀 Back to the quiz");
    back.addEventListener("click", () => RQ.openSetup());
    acts.append(again, back);
    box.replaceChildren(el("h3", null, `🎉 All ${mem.n} pairs in ${mem.moves} moves!`),
      el("p", null, `${isBest ? (old ? "New best!" : "First win here!") : `Your best: ${old[0]} moves in ${fmt(old[1])}.`} +${sharp ? 20 : 10} XP${sharp ? " — sharp memory bonus" : ""}.`), acts);
    box.classList.remove("hidden");
    RQ.celebrateAwards(RQ.syncAwards());
  }
  function flip(btn, c) {
    if (mem.lock || btn.classList.contains("up") || btn.classList.contains("got")) return;
    if (!mem.t0) { mem.t0 = Date.now(); mem.timer = setInterval(paintMem, 1000); }
    btn.classList.add("up"); RQ.sndClick();
    mem.open.push({ btn, c });
    if (mem.open.length < 2) return;
    mem.moves += 1;
    const [x, y] = mem.open;
    mem.open = [];
    if (x.c.k === y.c.k) {
      [x, y].forEach((o) => { o.btn.classList.remove("up"); o.btn.classList.add("got"); });
      mem.found += 1; RQ.sndRight();
      if (mem.found === mem.n) setTimeout(memDone, 450);
    } else {
      mem.lock = true;
      [x, y].forEach((o) => o.btn.classList.add("miss"));
      const game = mem;
      setTimeout(() => { [x, y].forEach((o) => o.btn.classList.remove("up", "miss")); game.lock = false; }, 1000);
    }
    paintMem();
  }
  function startMemory() {
    const q = RQ.activeQuiz;
    if (!q) return;
    const all = memoryPairs(q);
    if (all.length < MEM_MIN) return;
    if (mem) clearInterval(mem.timer);
    const picks = RQ.shuffle(all).slice(0, MEM_PAIRS), en = showEn();
    mem = { quizId: q.id || "", n: picks.length, found: 0, moves: 0, open: [], lock: false, t0: 0, t1: 0, timer: null };
    memoryView();
    $("#mem-sub").textContent = `${q.title} — flip two cards and find the ones that belong together.`;
    $("#mem-done").classList.add("hidden");
    const grid = $("#mem-grid");
    grid.innerHTML = "";
    RQ.shuffle(picks.flatMap((p, k) => [{ k, side: "a", txt: p.a, en: p.ea }, { k, side: "b", txt: p.b, en: p.eb }])).forEach((c) => {
      const b = el("button", `mem-card side-${c.side}`); b.type = "button";
      const inn = el("span", "mem-in");
      const back = el("span", `mem-face mem-back${c.txt.length > 26 ? " long" : ""}`, c.txt);
      if (c.en && en && c.en !== c.txt) back.appendChild(el("small", "en-line", c.en));
      inn.append(el("span", "mem-face mem-front", "❓"), back);
      b.appendChild(inn);
      b.addEventListener("click", () => flip(b, c));
      grid.appendChild(b);
    });
    RQ.show("#view-memory");
    paintMem();
  }

  // ---------------- beat your ghost ----------------
  // the last complete normal run of a chapter is its ghost: same questions, same order, per-answer times
  const GKEY = (id) => `raayan-quizz:ghost:${id}`;
  const loadGhost = (id) => { try { return JSON.parse(localStorage.getItem(GKEY(id))) || null; } catch { return null; } };
  const saveGhost = (id, run) => { try { localStorage.setItem(GKEY(id), JSON.stringify(run)); } catch { /* storage full */ } };
  const realQuiz = (q) => !!q && !!q.id && !q.synthetic && !q.fixMode && !RQ.isDemoMeta(q);
  function ghostFor(q) {
    if (!realQuiz(q)) return null;
    const gh = loadGhost(q.id);
    if (!gh || !Array.isArray(gh.ids) || !Array.isArray(gh.t) || gh.t.length !== gh.ids.length) return null;
    const have = new Set(q.questions.map((x) => x.id));
    return gh.ids.every((id) => have.has(id)) ? gh : null;
  }
  function startGhost() {
    const q = RQ.activeQuiz, gh = ghostFor(q);
    if (!gh) return;
    RQ.startSession({ difficulty: "all", topic: "all", shuffle: true, instant: true, timer: false, timerMin: 10, count: gh.ids.length,
      onlyIds: new Set(gh.ids), orderIds: gh.ids, ghost: gh, noRecord: true, countTotals: true, label: "👻 Ghost race" });
  }
  let ghostTimer = null;
  function ghostHud() {
    let h = $("#ghost-hud");
    if (!h) {
      h = el("div", "ghost-hud hidden"); h.id = "ghost-hud";
      const track = el("div", "ghost-track");
      track.append(el("span", "gt-flag", "🏁"), el("span", "gt-gh", "👻"), el("span", "gt-me"));
      h.append(track, el("div", "ghost-txt"));
      $("#boss-hud").after(h);
    }
    return h;
  }
  function paintGhost(s) {
    const gh = s.cfg.ghost, n = gh.ids.length, h = ghostHud();
    const now = Date.now() - s.startTime;
    const ghostAt = gh.t.filter((x) => x <= now).length;         // how far the ghost had got by this moment
    const done = s.answers.filter(Boolean).length;
    const ghostScore = gh.right.slice(0, done).reduce((a, b) => a + b, 0);
    h.querySelector(".gt-me").textContent = RQ.game.avatar().face;
    h.querySelector(".gt-me").style.left = `${(done / n) * 100}%`;
    h.querySelector(".gt-gh").style.left = `${(ghostAt / n) * 100}%`;
    h.querySelector(".ghost-txt").textContent = `You ${rightCount(s)} ✓ · 👻 ${ghostScore} ✓ after ${done} question${done === 1 ? "" : "s"} — ghost finished ${gh.score}/${n} in ${fmt(gh.sec)}`;
  }
  function stopGhost() {
    clearInterval(ghostTimer); ghostTimer = null;
    const h = $("#ghost-hud");
    if (h) h.classList.add("hidden");
  }
  RQ.hooks.onQuestion.push((q, s) => {
    if (!s.cfg.ghost) { stopGhost(); return; }
    ghostHud().classList.remove("hidden");
    paintGhost(s);
    if (ghostTimer) return;
    ghostTimer = setInterval(() => {
      if (RQ.session !== s || $("#view-quiz").classList.contains("hidden")) { stopGhost(); return; }
      paintGhost(s);
    }, 500);
  });
  RQ.hooks.onAnswer.push((q, right, s) => { (s.ghostT = s.ghostT || []).push(Date.now() - s.startTime); });
  RQ.hooks.onFinish.push((s, quiz) => {
    const n = s.questions.length, sec = Math.floor((Date.now() - s.startTime) / 1000), t = s.ghostT || [];
    const whole = t.length === n && s.answers.length === n && s.answers.every(Boolean);   // resumed runs have no full timeline
    const run = whole ? { ids: s.questions.map((q) => q.id), right: s.answers.map((a) => (a.right ? 1 : 0)), t, score: rightCount(s), total: n, sec, date: Date.now() } : null;
    if (s.cfg.ghost) {
      stopGhost();
      const gh = s.cfg.ghost, mine = rightCount(s), ex = $("#res-extra"), p = RQ.progress;
      const win = mine > gh.score || (mine === gh.score && sec < gh.sec);
      const line = `You ${mine}/${n} in ${fmt(sec)} · 👻 ${gh.score}/${n} in ${fmt(gh.sec)}.`;
      if (win) {
        p.ghostWins = (p.ghostWins | 0) + 1;
        RQ.saveProgress();
        xp(30);
        if (run) saveGhost(quiz.id, run);
        $("#res-badge").textContent = "🏃";
        $("#res-msg").textContent = "You beat your ghost!";
        ex.append(el("span", "big", "👻💨"), document.createTextNode(`${line} +30 XP — this run is your new ghost.`));
        RQ.burstConfetti(160, 0.5);
      } else {
        $("#res-badge").textContent = "👻";
        $("#res-msg").textContent = mine === gh.score && sec === gh.sec ? "A dead heat with your ghost!" : "Your ghost won this time.";
        ex.appendChild(document.createTextNode(`${line} ${mine < gh.score ? "Get more right to catch it." : "Same score — be a little quicker next time."}`));
      }
      return;
    }
    if (run && realQuiz(quiz) && !s.cfg.noRecord && !s.cfg.challenge && n >= 5 && n <= 50) saveGhost(quiz.id, run);
  });

  // ---------------- goals set by a grown-up ----------------
  const GOALS = "raayan-quizz:goals", MAX_GOALS = 6;
  const loadGoals = () => { try { const a = JSON.parse(localStorage.getItem(GOALS)); return Array.isArray(a) ? a : []; } catch { return []; } };
  const saveGoals = (a) => { try { localStorage.setItem(GOALS, JSON.stringify(a)); } catch { /* storage full */ } };
  function goalState(gl) {
    if (gl.type === "chapter") {
      const meta = metas().find((m) => m.id === gl.quizId);
      if (!meta) return null;
      const st = RQ.qStats([meta]), need = Math.max(1, Math.ceil((st.total * gl.pct) / 100));
      return { cur: Math.min(st.seen, need), need, unit: "questions", meta, title: gl.pct >= 100 ? `Finish “${meta.title}”` : `Do ${gl.pct}% of “${meta.title}”` };
    }
    return { cur: Math.min(gl.n, Math.max(0, RQ.progress.totalCorrect - gl.base)), need: gl.n, unit: "right answers", title: `Get ${gl.n} answers right` };
  }
  function dueText(gl) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const d = Math.round((new Date(`${gl.due}T00:00:00`) - today) / DAY);
    const nice = new Date(`${gl.due}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
    return { late: d < 0, text: d < 0 ? `⏰ was due ${nice}` : d === 0 ? "due today!" : d === 1 ? "due tomorrow" : `by ${nice} · ${d} days left` };
  }
  function checkGoals() {
    const goals = loadGoals(), fresh = [];
    goals.forEach((gl) => {
      if (gl.doneAt) return;
      const st = goalState(gl);
      if (st && st.cur >= st.need) { gl.doneAt = Date.now(); fresh.push({ gl, st }); }
    });
    if (fresh.length) {
      saveGoals(goals);
      RQ.progress.goalsDone = (RQ.progress.goalsDone | 0) + fresh.length;
      RQ.saveProgress();
    }
    return fresh;
  }
  const rewardLine = (gl) => (gl.reward ? `🎁 ${gl.reward}` : "🎁 Tell a grown-up — you did it!");
  function renderGoals() {
    let box = $("#goal-cards");
    if (!box) { box = el("div"); box.id = "goal-cards"; $("#home-categories").before(box); }
    box.innerHTML = "";
    const fresh = checkGoals();
    loadGoals().forEach((gl) => {
      if (gl.ackAt) return;
      const st = goalState(gl);
      if (!st) return;
      const due = dueText(gl);
      const card = el("div", `fix-card goal-card${gl.doneAt ? " done" : due.late ? " late" : ""}`);
      card.appendChild(el("span", "fix-ico", gl.doneAt ? "🎉" : "🎯"));
      const t = el("div", "fix-txt");
      t.appendChild(el("strong", null, gl.doneAt ? `Goal reached: ${st.title}` : `Goal: ${st.title}`));
      if (!gl.doneAt) {
        t.appendChild(el("span", "muted", `${st.cur}/${st.need} ${st.unit} · ${due.text}`));
        const bar = el("span", "tbar"), fill = el("span", "tbar-fill right");
        fill.style.width = `${Math.round((st.cur / st.need) * 100)}%`;
        bar.appendChild(fill); t.appendChild(bar);
      }
      t.appendChild(el("span", "goal-reward", rewardLine(gl)));
      card.appendChild(t);
      if (gl.doneAt) {
        const ok = el("button", "primary", "✔ Got it");
        ok.addEventListener("click", () => {
          const all = loadGoals(), x = all.find((y) => y.id === gl.id);
          if (x) { x.ackAt = Date.now(); saveGoals(all); }
          card.remove();
        });
        card.appendChild(ok);
      } else if (st.meta) {
        const go = el("button", "primary", "▶ Go");
        go.addEventListener("click", async () => { try { RQ.activeQuiz = await RQ.fetchQuiz(st.meta); RQ.openSetup(); } catch (e) { alert(e.message); } });
        card.appendChild(go);
      }
      box.appendChild(card);
    });
    if (fresh.length) {
      setTimeout(() => toast("🎯 Goal reached!", `${fresh[0].st.title} — ${rewardLine(fresh[0].gl)}`), 500);
      RQ.celebrateAwards(RQ.syncAwards());
    }
  }
  RQ.hooks.onHome.push(renderGoals);
  RQ.hooks.onFinish.push(() => {
    checkGoals().forEach(({ gl, st }) => $("#res-extra").appendChild(el("div", "goal-hit", `🎯 Goal reached: ${st.title}! ${rewardLine(gl)}`)));
  });
  function goalsSection() {
    const box = el("div", "parent-sec");
    const paint = () => {
      box.innerHTML = "";
      box.appendChild(el("h3", null, "🎯 Goals"));
      box.appendChild(el("p", "muted small", "Set a target and a reward. It shows on the home screen until it is reached."));
      const goals = loadGoals();
      goals.forEach((gl) => {
        const st = goalState(gl), row = el("div", "mine-row");
        const state = gl.doneAt ? `✅ reached ${new Date(gl.doneAt).toLocaleDateString()}` : st ? `${st.cur}/${st.need} · ${dueText(gl).text}` : "chapter no longer available";
        row.appendChild(el("span", null, `${st ? st.title : "Goal"} — ${state}${gl.reward ? ` · 🎁 ${gl.reward}` : ""}`));
        const rm = el("button", "link-inline", "remove");
        rm.addEventListener("click", () => { saveGoals(loadGoals().filter((x) => x.id !== gl.id)); paint(); RQ.renderHome(); });
        row.appendChild(rm);
        box.appendChild(row);
      });
      if (goals.filter((x) => !x.doneAt).length >= MAX_GOALS) { box.appendChild(el("p", "muted small", `That's ${MAX_GOALS} open goals — remove one to add another.`)); return; }
      const form = el("form", "goal-form");
      const field = (label, input, wide) => { const l = el("label", wide ? "wide" : null, label); l.appendChild(input); form.appendChild(l); return input; };
      const what = document.createElement("select");
      const any = el("option", null, "Any quiz — count right answers"); any.value = "";
      what.appendChild(any);
      const bySub = {};
      RQ.playableQuizzes().forEach((m) => (bySub[m.subject || "Other"] = bySub[m.subject || "Other"] || []).push(m));
      Object.keys(bySub).sort().forEach((sub) => {
        const og = document.createElement("optgroup"); og.label = sub.replace(/-/g, " ");
        bySub[sub].sort((a, b) => RQ.chapterNum(a) - RQ.chapterNum(b)).forEach((m) => { const o = el("option", null, m.title); o.value = m.id; og.appendChild(o); });
        what.appendChild(og);
      });
      field("What", what, true);
      const num = document.createElement("input"); num.type = "number"; num.required = true;
      const numText = el("span"), numLabel = el("label");
      numLabel.append(numText, num); form.appendChild(numLabel);
      const sync = () => {
        const ch = !!what.value;
        numText.textContent = ch ? "% of the chapter to finish" : "Right answers to get";
        num.min = ch ? 10 : 5; num.max = ch ? 100 : 2000; num.step = 5; num.value = ch ? 100 : 50;
      };
      what.addEventListener("change", sync); sync();
      const due = document.createElement("input"); due.type = "date"; due.required = true;
      due.min = localDate(new Date()); due.value = localDate(new Date(Date.now() + 7 * DAY));
      field("By", due);
      const reward = document.createElement("input"); reward.type = "text"; reward.maxLength = 80; reward.placeholder = "e.g. 🍦 Ice cream on Sunday!";
      field("Reward message", reward, true);
      const add = el("button", "primary wide", "➕ Add goal"); add.type = "submit";
      form.appendChild(add);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const v = Math.round(Number(num.value));
        if (!due.value || !(v >= Number(num.min)) || v > Number(num.max)) return;
        const gl = { id: `g${Date.now().toString(36)}`, due: due.value, reward: reward.value.trim(), createdAt: Date.now() };
        if (what.value) Object.assign(gl, { type: "chapter", quizId: what.value, pct: v });
        else Object.assign(gl, { type: "correct", n: v, base: RQ.progress.totalCorrect });
        saveGoals(loadGoals().concat(gl));
        paint(); RQ.renderHome();
      });
      box.appendChild(form);
    };
    paint();
    return box;
  }

  // ---------------- daily reminder (Android app only: a local notification, no server) ----------------
  const RKEY = "raayan-quizz:reminder", NOTIF_ID = 4101;
  const notif = () => RQ.backup.plug("LocalNotifications");
  const loadRem = () => { try { return Object.assign({ on: false, time: "18:00" }, JSON.parse(localStorage.getItem(RKEY))); } catch { return { on: false, time: "18:00" }; } };
  const saveRem = (r) => { try { localStorage.setItem(RKEY, JSON.stringify(r)); } catch { /* storage full */ } };
  async function applyReminder(ask) {
    const ln = notif(), r = loadRem();
    if (!RQ.isNative || !ln) return "unsupported";
    try { await ln.cancel({ notifications: [{ id: NOTIF_ID }] }); } catch { /* nothing scheduled */ }
    if (!r.on) return "off";
    let perm = await ln.checkPermissions();
    if (perm.display !== "granted" && ask) perm = await ln.requestPermissions();
    if (perm.display !== "granted") return "denied";
    const [hour, minute] = String(r.time).split(":").map(Number);
    const name = (RQ.game.profile && RQ.game.profile.name) || "Hey";
    await ln.schedule({ notifications: [{ id: NOTIF_ID, title: "📅 Your Daily Challenge is ready!",
      body: `${name}, 10 fresh questions are waiting — keep your streak going!`, schedule: { on: { hour: hour || 0, minute: minute || 0 }, allowWhileIdle: true } }] });
    return "on";
  }
  function reminderSection() {
    const box = el("div", "parent-sec");
    box.appendChild(el("h3", null, "🔔 Daily reminder"));
    if (!RQ.isNative || !notif()) {
      box.appendChild(el("p", "muted small", "A daily “your challenge is ready” notification is available in the Android app. A website can't send one while it is closed."));
      return box;
    }
    const r = loadRem(), row = el("div", "rem-row");
    const lab = el("label", "chk"), on = document.createElement("input");
    on.type = "checkbox"; on.checked = !!r.on;
    lab.append(on, document.createTextNode(" Remind every day at"));
    const time = document.createElement("input"); time.type = "time"; time.value = r.time; time.setAttribute("aria-label", "Reminder time");
    const note = el("span", "muted small");
    const change = async () => {
      saveRem({ on: on.checked, time: time.value || "18:00" });
      let res = "off";
      try { res = await applyReminder(true); } catch (e) { res = "error"; note.textContent = `Couldn't set the reminder: ${e.message}`; }
      if (res === "denied") { on.checked = false; saveRem({ on: false, time: time.value || "18:00" }); note.textContent = "Notifications are blocked. Allow them in Android Settings → Apps → Raayan Quizz → Notifications."; }
      else if (res === "on") note.textContent = `On — every day at ${time.value}.`;
      else if (res === "off") note.textContent = "Off.";
    };
    on.addEventListener("change", change);
    time.addEventListener("change", change);
    note.textContent = r.on ? `On — every day at ${r.time}.` : "Off.";
    row.append(lab, time);
    box.append(row, note);
    return box;
  }

  // ---------------- wiring ----------------
  function bind() {
    const bGhost = modeBtn("btn-ghost", startGhost), bMem = modeBtn("btn-memory", startMemory);
    RQ.hooks.onSetup.push((q) => {
      const gh = ghostFor(q);
      bGhost.classList.toggle("hidden", !gh);
      if (gh) setMode(bGhost, "👻 Beat your ghost", `Same ${gh.ids.length} questions · beat ${gh.score}/${gh.ids.length} in ${fmt(gh.sec)}`);
      const pairs = memoryPairs(q).length, best = q.id && (RQ.progress.memory || {})[q.id];
      bMem.classList.toggle("hidden", pairs < MEM_MIN);
      setMode(bMem, "🧠 Memory Match", best ? `Best: ${best[0]} moves · ${fmt(best[1])}` : `Find ${Math.min(MEM_PAIRS, pairs)} pairs from this chapter`);
    });
    RQ.parentSections = (RQ.parentSections || []).concat([goalsSection, reminderSection]);
    window.addEventListener("hashchange", openCupHash);
    openCupHash();
    if (RQ.isNative && notif()) {
      if (loadRem().on) applyReminder(false).catch(() => {});
      notif().addListener("localNotificationActionPerformed", () => {
        RQ.ready.then(() => { if ($("#view-quiz").classList.contains("hidden")) RQ.navTo("home"); });
      });
    }
  }

  RQ.extras = { playCup, cupDialog, cupLink, memoryPairs, startMemory, ghostFor, startGhost, loadGoals, saveGoals, goalState, checkGoals, applyReminder, loadRem };
  bind();
})();

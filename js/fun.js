/* Raayan Quizz — fun layer: home quick row (continue / quick play / daily challenge), "finish what's
 * left", concept cards, boss battles, keyword hunt in the reader and the fridge certificate. */
(() => {
  "use strict";
  const RQ = window.RQ;
  const { $, el } = RQ;
  const BASE = { difficulty: "all", topic: "all", shuffle: true, instant: true, timer: false, timerMin: 10 };
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const showEn = () => { try { return localStorage.getItem("raayan-quizz:show-en") !== "off"; } catch { return true; } };
  const toast = (h, b) => { if (RQ.game) RQ.game.toast(h, b); };
  const xp = (n) => { if (RQ.game) RQ.game.addXp(n); };

  function dialog(id, title) {
    let d = document.getElementById(id);
    if (d) d.remove();
    d = el("div", "pdlg"); d.id = id;
    const card = el("div", "card pop pdlg-card");
    card.appendChild(el("h2", null, title));
    d.appendChild(card);
    d.addEventListener("click", (e) => { if (e.target === d) d.remove(); });
    document.body.appendChild(d);
    return { root: d, card, close: () => d.remove() };
  }

  // ---------------- mixed sessions (questions from several chapters) ----------------
  // ids become quizId::qid so per-question progress and the mistake bank land on the real chapter
  async function collect(metas, perQuiz, rng, preferNew) {
    const questions = [], srcOf = {}, subjectOf = {};
    for (const meta of metas) {
      let qz;
      try { qz = await RQ.fetchQuiz(meta); } catch { continue; }
      let pool = qz.questions;
      if (preferNew) {
        const qp = RQ.loadQP(meta.id);
        const fresh = pool.filter((q) => !qp[q.id]);
        if (fresh.length >= perQuiz) pool = fresh;
      }
      RQ.shuffle(pool, rng).slice(0, perQuiz).forEach((q) => {
        const sid = `${meta.id}::${q.id}`;
        questions.push({ ...q, id: sid, topic: meta.title });
        srcOf[sid] = meta.id; subjectOf[sid] = meta.subject;
      });
    }
    return { questions, srcOf, subjectOf };
  }
  function playMixed(id, title, got, cfg) {
    if (!got.questions.length) { alert("Couldn't load the questions — check your connection and try again."); return; }
    RQ.activeQuiz = { id, title, subject: "Mixed", questions: got.questions, synthetic: true, fixMode: true };
    RQ.startSession({ ...BASE, count: got.questions.length, noRecord: true, countTotals: true,
      srcOf: got.srcOf, subjectOf: got.subjectOf, label: title, ...cfg });
  }
  async function quickPlay() {
    const got = await collect(RQ.shuffle(RQ.playableQuizzes()).slice(0, 4), 3, Math.random, true);
    got.questions = RQ.shuffle(got.questions).slice(0, 10);
    playMixed("quick-play", "⚡ Quick Play", got, {});
  }
  // same date + same shelves = same 10 questions on every device
  async function dailyChallenge() {
    const key = dayKey(), rng = RQ.mulberry32(hash(`daily:${key}`));
    const metas = RQ.playableQuizzes().slice().sort((a, b) => (a.id < b.id ? -1 : 1));
    const got = await collect(RQ.shuffle(metas, rng).slice(0, 5), 2, rng, false);
    playMixed("daily-challenge", "📅 Daily Challenge", got, { daily: key, seed: hash(`order:${key}`) });
  }
  async function continueChapter(meta) {
    RQ.activeQuiz = await RQ.fetchQuiz(meta);
    RQ.startSession({ ...BASE, scope: "new", count: 10, label: "▶️ Continue" });
  }

  function quickBtn(ico, title, sub, cls, fn) {
    const b = el("button", `quick-btn ${cls}`); b.type = "button";
    b.append(el("span", "q-ico", ico), el("strong", null, title), el("span", "muted", sub));
    b.addEventListener("click", async () => {
      if (b.disabled) return;
      b.disabled = true; RQ.sndClick();
      try { await fn(); } catch (e) { alert((e && e.message) || "Something went wrong."); } finally { b.disabled = false; }
    });
    return b;
  }
  function renderQuick() {
    const row = $("#quick-row");
    if (!row) return;
    row.innerHTML = "";
    if (!RQ.quizIndex || !RQ.playableQuizzes().length) return;
    const p = RQ.progress;
    const last = p.lastQuiz && (RQ.quizIndex.quizzes || []).find((m) => m.id === p.lastQuiz && !RQ.isDemoMeta(m));
    if (last) {
      const s = RQ.qStats([last]);
      if (s.seen && s.left) row.appendChild(quickBtn("▶️", `Continue: ${last.title}`, `${s.left} left · ${s.pct}% done`, "q-cont", () => continueChapter(last)));
    }
    row.appendChild(quickBtn("⚡", "Quick Play", "10 mixed questions", "q-quick", quickPlay));
    const done = (p.daily || {})[dayKey()];
    row.appendChild(quickBtn("📅", "Daily Challenge", done ? `Done today ✓ ${done[0]}/${done[1]}` : "Today's 10 · +50 XP",
      `q-daily${done ? " done" : ""}`, dailyChallenge));
  }
  RQ.hooks.onHome.push(renderQuick);

  RQ.hooks.onAnswer.push(() => {
    const quiz = RQ.activeQuiz;
    if (!quiz || !quiz.id || quiz.synthetic || quiz.fixMode || RQ.isDemoMeta(quiz)) return;
    if (RQ.progress.lastQuiz !== quiz.id) { RQ.progress.lastQuiz = quiz.id; RQ.saveProgress(); }
  });

  // ---------------- concept cards ----------------
  function cardsFor(q) {
    if (Array.isArray(q.cards) && q.cards.length) return q.cards.filter((c) => c && c.front && c.back);
    // older quizzes have no authored cards: build a few from short, simple single-answer questions
    const rng = RQ.mulberry32(hash(String(q.id || q.title || "cards")));
    const pool = q.questions.filter((x) => x.kind === "choice" && x.type === "single" && !x.isBool && x.difficulty === "simple" && x.question.length <= 110);
    return RQ.shuffle(pool, rng).slice(0, 10).map((x) => {
      const i = [...x.correct][0];
      return { front: x.question, back: x.options[i], en: x.en ? { front: x.en.question, back: (x.en.options || [])[i] } : null };
    });
  }
  let deck = [], di = 0;
  function cardsView() {
    let v = $("#view-cards");
    if (v) return v;
    v = el("section", "view hidden"); v.id = "view-cards";
    const back = el("button", "back", "← Back to the quiz");
    back.addEventListener("click", () => RQ.openSetup());
    const card = el("div", "card cards-card");
    const sub = el("p", "muted"); sub.id = "cards-sub";
    const flash = el("div", "flash"); flash.id = "flash";
    const inn = el("div", "flash-in");
    const front = el("div", "flash-face flash-front"); front.id = "flash-front";
    const bk = el("div", "flash-face flash-back"); bk.id = "flash-back";
    inn.append(front, bk); flash.appendChild(inn);
    const nav = el("div", "flash-nav");
    const prev = el("button", "ghost-btn", "← Back"); prev.id = "flash-prev";
    const dots = el("span", "flash-dots"); dots.id = "flash-dots";
    const next = el("button", "primary", "Next →"); next.id = "flash-next";
    nav.append(prev, dots, next);
    const go = el("button", "ghost-btn", "🚀 Skip to the quiz");
    go.addEventListener("click", () => RQ.openSetup());
    card.append(el("h2", null, "🃏 Concept Cards"), sub, flash, nav, go);
    v.append(back, card);
    $("#app").appendChild(v);

    let sx = null, swiped = false;
    flash.addEventListener("pointerdown", (e) => { sx = e.clientX; swiped = false; });
    flash.addEventListener("pointerup", (e) => {
      if (sx == null) return;
      const dx = e.clientX - sx; sx = null;
      if (Math.abs(dx) > 40) { swiped = true; step(dx < 0 ? 1 : -1); }
    });
    flash.addEventListener("click", () => { if (swiped) { swiped = false; return; } flash.classList.toggle("flipped"); RQ.sndClick(); });
    prev.addEventListener("click", () => step(-1));
    next.addEventListener("click", () => step(1));
    document.addEventListener("keydown", (e) => {
      if (v.classList.contains("hidden")) return;
      if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === " " || e.key === "Enter") { e.preventDefault(); flash.classList.toggle("flipped"); }
    });
    return v;
  }
  function paintCard() {
    const c = deck[di], f = $("#flash-front"), b = $("#flash-back");
    f.replaceChildren(el("small", null, "Tap to flip"), el("div", "flash-txt", c.front));
    b.replaceChildren(el("small", null, "Answer"), el("div", "flash-txt", c.back));
    if (c.en && showEn()) {
      if (c.en.front) f.appendChild(el("small", "en-line", c.en.front));
      if (c.en.back) b.appendChild(el("small", "en-line", c.en.back));
    }
    $("#flash-dots").textContent = `${di + 1} / ${deck.length}`;
    $("#flash-prev").disabled = di === 0;
    $("#flash-next").textContent = di === deck.length - 1 ? "Done ✓" : "Next →";
  }
  function step(d) {
    const n = di + d;
    if (n < 0) return;
    if (n >= deck.length) { xp(5); toast("🃏 Warm-up done!", "+5 XP — now try the quiz."); RQ.openSetup(); return; }
    di = n;
    const flash = $("#flash");
    // un-flip first so the next answer is never visible mid-turn
    if (flash.classList.contains("flipped")) { flash.classList.remove("flipped"); setTimeout(paintCard, 260); }
    else paintCard();
  }
  function openCards() {
    const q = RQ.activeQuiz;
    if (!q) return;
    deck = cardsFor(q);
    if (!deck.length) return;
    di = 0;
    cardsView();
    $("#cards-sub").textContent = q.title || "";
    $("#flash").classList.remove("flipped");
    paintCard();
    RQ.show("#view-cards");
  }

  // ---------------- boss battle ----------------
  const BOSS_N = 14, BOSS_UNLOCK = 30;
  const BOSSES = [
    [/social|sst/i, "🗿", "the Stone Emperor"], [/math/i, "🧛", "Count Calculus"], [/science/i, "🦠", "Dr. Germ"],
    [/english/i, "🐉", "the Grammar Dragon"], [/hindi/i, "👹", "the Matra Monster"], [/kannada/i, "🐯", "the Akshara Tiger"],
    [/ict|computer/i, "🤖", "Bug Bot"], [/^ai/i, "👾", "Glitch"], [/sel|emotional/i, "🌪️", "the Grumpy Storm"],
  ];
  function bossFor(q) {
    const b = BOSSES.find(([re]) => re.test(String((q && q.subject) || "")));
    return b ? { face: b[1], name: b[2] } : { face: "👻", name: "the Quiz Ghost" };
  }
  function startBoss() {
    const q = RQ.activeQuiz;
    if (!q) return;
    if ($("#btn-boss").classList.contains("locked")) { toast("🔒 The boss is still asleep", $("#btn-boss").lastChild.textContent.replace("🔒 ", "")); return; }
    // the boss tests the whole chapter: take questions topic by topic, round-robin
    const byTopic = {};
    RQ.shuffle(q.questions).forEach((x) => (byTopic[x.topic || ""] = byTopic[x.topic || ""] || []).push(x));
    const lists = RQ.shuffle(Object.values(byTopic)), picks = [];
    for (let r = 0; picks.length < BOSS_N && lists.some((a) => a[r]); r++) {
      lists.forEach((a) => { if (a[r] && picks.length < BOSS_N) picks.push(a[r]); });
    }
    const n = picks.length;
    // 3 hearts and HP = n - 4: two slips are forgiven, a third ends the fight
    RQ.startSession({ ...BASE, count: n, onlyIds: new Set(picks.map((x) => x.id)), boss: true, lives: 3, bossHp: Math.max(2, n - 4),
      noRecord: true, countTotals: true, label: "👹 Boss Battle" });
  }
  function paintBoss(s, anim) {
    const hud = $("#boss-hud");
    const face = el("span", `boss-face${anim ? " " + anim : ""}`, s.boss.face);
    const mid = el("div", "boss-mid");
    const name = el("div", "boss-name");
    name.append(el("span", null, s.boss.name.replace(/^the /, "The ")), el("span", null, `HP ${s.bossHp}/${s.bossMax}`));
    const hp = el("div", "boss-hp"), bar = document.createElement("i");
    bar.style.width = `${(s.bossHp / s.bossMax) * 100}%`;
    hp.appendChild(bar);
    mid.append(name, hp);
    const lives = Math.max(0, s.lives);
    hud.replaceChildren(face, mid, el("span", "boss-hearts", "❤️".repeat(lives) + "🖤".repeat(3 - lives)));
  }
  RQ.hooks.onQuestion.push((q, s) => {
    const on = !!s.cfg.boss;
    $("#boss-hud").classList.toggle("hidden", !on);
    document.body.classList.toggle("boss", on);
    if (!on) return;
    if (s.bossHp == null) { s.bossHp = s.bossMax = s.cfg.bossHp; s.boss = bossFor(RQ.activeQuiz); }
    paintBoss(s);
  });
  RQ.hooks.onAnswer.push((q, right, s) => {
    if (!s.cfg.boss) return;
    if (right) s.bossHp = Math.max(0, s.bossHp - (s.combo >= 3 ? 2 : 1));   // a 3+ combo hits twice as hard
    else s.lives -= 1;
    paintBoss(s, right ? "hit" : "taunt");
    if (s.bossHp <= 0 || s.lives <= 0) {
      s.over = true; s.bossWon = s.bossHp <= 0;
      // the fight ends here: score is out of the questions actually faced
      s.questions.length = s.idx + 1; s.answers.length = s.idx + 1;
      $("#btn-next").textContent = s.bossWon ? "🏆 Victory! →" : "💔 Battle over →";
    }
  });

  // ---------------- results extras (daily / boss) ----------------
  RQ.hooks.onFinish.push((s, quiz) => {
    const ex = $("#res-extra"), p = RQ.progress;
    if (s.cfg.daily) {
      p.daily = p.daily || {};
      const first = !p.daily[s.cfg.daily];
      if (first || s.score > p.daily[s.cfg.daily][0]) p.daily[s.cfg.daily] = [s.score, s.questions.length];
      RQ.saveProgress();
      if (first) xp(50);
      ex.appendChild(el("div", null, first ? `📅 Daily Challenge done — +50 XP! ${Object.keys(p.daily).length} day(s) so far.` : "📅 Daily Challenge replay — come back tomorrow for a new one."));
    }
    if (s.cfg.boss) {
      const b = s.boss || bossFor(quiz);
      $("#boss-hud").classList.add("hidden");
      if (s.bossWon) {
        p.bosses = p.bosses || {};
        const first = !p.bosses[quiz.id];
        p.bosses[quiz.id] = Date.now();
        RQ.saveProgress();
        xp(first ? 100 : 30);
        $("#res-badge").textContent = "👑";
        $("#res-msg").textContent = `You defeated ${b.name}!`;
        ex.append(el("span", "big", b.face + "💥"), document.createTextNode(`Chapter boss beaten — +${first ? 100 : 30} XP and a crown on your trail.`));
        RQ.burstConfetti(200, 0.5);
      } else {
        $("#res-badge").textContent = b.face;
        $("#res-msg").textContent = `${b.name.replace(/^the /, "The ")} won this round.`;
        ex.appendChild(document.createTextNode("Practise the chapter a little more, then come back for a rematch!"));
      }
    }
  });

  // ---------------- play modes on the setup page ----------------
  function modeBtn(id, fn) {
    const b = el("button", "mode-btn"); b.type = "button"; b.id = id;
    b.append(el("strong"), el("span", "muted"));
    b.addEventListener("click", fn);
    $("#setup-modes").appendChild(b);
    return b;
  }
  const setMode = (b, title, sub) => { b.firstChild.textContent = title; b.lastChild.textContent = sub; };
  let bRest, bCards, bBoss;
  RQ.hooks.onSetup.push((q) => {
    const real = !!q.id && !q.synthetic && !RQ.isDemoMeta(q);
    const total = q.questions.length;
    const qp = real ? RQ.loadQP(q.id) : {};
    const left = q.questions.filter((x) => !qp[x.id]).length, seen = total - left;
    bRest.classList.toggle("hidden", !real || !seen || !left);
    bRest.dataset.left = left;
    setMode(bRest, "🧩 Finish what's left", `All ${left} questions not done yet · can pause`);
    const nCards = cardsFor(q).length;
    bCards.classList.toggle("hidden", !nCards);
    setMode(bCards, "🃏 Concept Cards", `${nCards} flip cards to warm up`);
    const need = Math.min(BOSS_UNLOCK, total), won = real && !!(RQ.progress.bosses || {})[q.id], locked = seen < need;
    const boss = bossFor(q);
    bBoss.classList.toggle("hidden", !real || total < 8);
    bBoss.classList.toggle("locked", locked);
    bBoss.classList.toggle("won", won);
    setMode(bBoss, `${boss.face} Boss Battle${won ? " 👑" : ""}`,
      locked ? `🔒 Answer ${need - seen} more question${need - seen > 1 ? "s" : ""} to wake the boss`
        : won ? `You beat ${boss.name} — fight again?` : `Defeat ${boss.name} · 3 hearts`);
  });

  // ---------------- keyword hunt (reader) ----------------
  let panel = null, panelPage = 0;
  function closeWords() {
    if (panel) { panel.remove(); panel = null; }
    try { speechSynthesis.cancel(); } catch { /* no speech */ }
  }
  function speak(word, book) {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(word);
    u.lang = RQ.books.langFor(book); u.rate = 0.85;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  async function meaning(word, box) {
    box.textContent = "Looking it up…";
    try {
      const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`);
      if (!r.ok) throw new Error("not found");
      const j = await r.json(), defs = [];
      ((j[0] && j[0].meanings) || []).forEach((m) => (m.definitions || []).slice(0, 1).forEach((d) => defs.push(`(${m.partOfSpeech}) ${d.definition}`)));
      if (!defs.length) throw new Error("no definition");
      box.replaceChildren(...defs.slice(0, 3).map((d) => el("p", "def", d)));
    } catch {
      const a = el("a", "link-inline", "No meaning found here — search the web ↗");
      a.href = `https://www.google.com/search?q=${encodeURIComponent("define " + word)}`;
      a.target = "_blank"; a.rel = "noopener noreferrer";
      box.replaceChildren(a);
    }
  }
  function blankGame(w, sent, pool, pop) {
    const word = w.dataset.w;
    const text = [...sent.childNodes].map((n) => (n === w ? n.textContent.replace(word, "_____") : n.textContent)).join("").trim();
    const opts = RQ.shuffle([word, ...RQ.shuffle(pool).slice(0, 3)]);
    const box = el("div", "kw-game");
    box.appendChild(el("p", "kw-q", text));
    const bank = el("div", "fill-bank");
    opts.forEach((o) => {
      const c = el("button", "fill-chip", o); c.type = "button";
      c.addEventListener("click", () => {
        if (bank.dataset.done) return;
        bank.dataset.done = "1";
        const ok = o === word;
        c.classList.add(ok ? "correct" : "wrong");
        if (ok) { RQ.sndRight(); xp(2); }
        else { RQ.sndWrong(); [...bank.children].find((k) => k.textContent === word).classList.add("correct"); }
      });
      bank.appendChild(c);
    });
    box.appendChild(bank);
    const old = pop.querySelector(".kw-game");
    if (old) old.remove();
    pop.appendChild(box);
  }
  function pickWord(w, sent, book) {
    panel.querySelectorAll(".w.on").forEach((n) => n.classList.remove("on"));
    panel.querySelectorAll(".sent.pick").forEach((n) => n.classList.remove("pick"));
    w.classList.add("on"); sent.classList.add("pick");
    const word = w.dataset.w, pop = panel.querySelector(".word-pop");
    pop.classList.remove("hidden");
    const row = el("div", "load-row"), def = el("div");
    const say = el("button", "ghost-btn", "🔊 Say it"); say.type = "button";
    say.addEventListener("click", () => speak(word, book));
    row.appendChild(say);
    if (/^[A-Za-z][A-Za-z'’-]*$/.test(word)) {
      const m = el("button", "ghost-btn", "📖 Meaning"); m.type = "button";
      m.addEventListener("click", () => meaning(word, def));
      row.appendChild(m);
    }
    const lw = word.toLowerCase();
    const pool = [...new Set([...panel.querySelectorAll(".w")].map((n) => n.dataset.w))]
      .filter((x) => x.toLowerCase() !== lw && x.length >= 3 && Math.abs(x.length - word.length) <= 3);
    if (word.length >= 3 && pool.length >= 3) {
      const b = el("button", "primary", "✏️ Blank it!"); b.type = "button";
      b.addEventListener("click", () => blankGame(w, sent, pool, pop));
      row.appendChild(b);
    }
    pop.replaceChildren(el("h4", null, word), row, def);
  }
  async function openWords() {
    const cur = RQ.books && RQ.books.cur;
    if (!cur) return;
    if (panel && panelPage === cur.page) { closeWords(); return; }
    closeWords();
    let text = "";
    try { text = (await RQ.books.pageText(cur.book, cur.meta, cur.page)) || ""; } catch { /* no text layer */ }
    text = text.replace(/\s+/g, " ").trim().slice(0, 4000);
    panelPage = cur.page;
    panel = el("div", "words-panel");
    const head = el("div", "words-head");
    const x = el("button", "rd-btn dark", "✕"); x.type = "button";
    x.addEventListener("click", closeWords);
    head.append(el("strong", null, `🔤 Keyword Hunt · page ${cur.page}`), x);
    const body = el("div", "words-body");
    if (!text) body.appendChild(el("p", "muted", "This page is a picture with no words to tap — try another page."));
    else {
      body.appendChild(el("p", "muted small", "Tap any word to hear it, look it up, or turn its sentence into a fill-in-the-blank."));
      (text.match(/[^.!?।]+[.!?।]*\s*/g) || []).forEach((st) => {
        const sent = el("span", "sent");
        st.split(/(\s+)/).forEach((tok) => {
          const clean = tok.replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
          if (clean.length >= 2 && /\p{L}/u.test(clean)) {
            const w = el("span", "w", tok); w.dataset.w = clean;
            w.addEventListener("click", () => pickWord(w, sent, cur.book));
            sent.appendChild(w);
          } else sent.appendChild(document.createTextNode(tok));
        });
        body.appendChild(sent);
      });
    }
    panel.append(head, body, el("div", "word-pop hidden"));
    $("#reader").appendChild(panel);
  }

  // ---------------- fridge certificate ----------------
  function drawCertificate() {
    const p = RQ.progress, G = RQ.game;
    const gs = G ? G.g() : { xp: 0, bestStreak: 0 };
    const lv = G ? G.levelOf(gs.xp) : { icon: "🌱", name: "Learner" };
    const name = (G && G.profile && G.profile.name) || "Super Learner";
    const face = G ? G.avatar().face : "🦉";
    const st = RQ.qStats(RQ.playableQuizzes());
    const earned = RQ.AWARDS.filter((a) => p.awards[a.id]);
    const W = 1754, H = 1240, c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d");
    const F = (w, px) => `${w} ${px}px "Baloo 2", "Fredoka", system-ui, sans-serif`;
    x.fillStyle = "#fffdf5"; x.fillRect(0, 0, W, H);
    const g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#7c3aed"); g.addColorStop(1, "#ec4899");
    x.strokeStyle = g; x.lineWidth = 26; x.strokeRect(34, 34, W - 68, H - 68);
    x.strokeStyle = "#f59e0b"; x.lineWidth = 4; x.strokeRect(70, 70, W - 140, H - 140);
    x.textAlign = "center"; x.textBaseline = "alphabetic";
    x.fillStyle = "#6d28d9"; x.font = F(800, 92); x.fillText("Certificate of Awesome Learning", W / 2, 215);
    x.fillStyle = "#57534e"; x.font = F(500, 40); x.fillText("This certificate is proudly awarded to", W / 2, 295);
    let px = 150;
    x.font = F(800, px);
    while (x.measureText(`${face} ${name}`).width > W - 320 && px > 60) { px -= 8; x.font = F(800, px); }
    x.fillStyle = "#db2777"; x.fillText(`${face} ${name}`, W / 2, 455);
    x.fillStyle = "#241c3b"; x.font = F(700, 50);
    x.fillText(`${lv.icon} ${lv.name} · ${gs.xp} XP`, W / 2, 545);
    x.fillStyle = "#44403c"; x.font = F(500, 40);
    x.fillText(`⭐ ${p.totalCorrect} correct answers   ·   🧩 ${st.seen} of ${st.total} questions done   ·   🏁 ${st.done} chapters finished`, W / 2, 620);
    x.fillText(`🔥 best streak ${gs.bestStreak || 0} days   ·   📖 ${p.pagesRead} pages read   ·   👑 ${Object.keys(p.bosses || {}).length} bosses beaten`, W / 2, 676);
    x.fillStyle = "#6d28d9"; x.font = F(800, 46);
    x.fillText(`🏅 ${earned.length} of ${RQ.AWARDS.length} stamps collected`, W / 2, 768);
    const show = earned.slice(-20), cols = Math.min(10, Math.max(1, show.length)), cell = 150;
    show.forEach((a, i) => {
      const r = Math.floor(i / cols), k = i % cols;
      const inRow = Math.min(cols, show.length - r * cols);
      const cx = W / 2 - ((inRow - 1) * cell) / 2 + k * cell, cy = 860 + r * 135;
      x.font = F(400, 70); x.fillStyle = "#241c3b"; x.fillText(a.icon, cx, cy);
      let fs = 20; x.font = F(600, fs);
      while (x.measureText(a.name).width > cell - 10 && fs > 12) { fs -= 1; x.font = F(600, fs); }
      x.fillStyle = "#57534e"; x.fillText(a.name, cx, cy + 32);
    });
    x.fillStyle = "#57534e"; x.font = F(500, 32);
    x.textAlign = "left"; x.fillText(new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }), 130, H - 115);
    x.textAlign = "right"; x.fillText("🦉 Hoot the Owl, Head of Fun · Raayan Quizz", W - 130, H - 115);
    return c;
  }
  function certificate() {
    const url = drawCertificate().toDataURL("image/png");
    const { card, close } = dialog("cert-dlg", "🖨️ My certificate");
    const img = el("img", "cert-img"); img.alt = "Certificate"; img.src = url;
    const acts = el("div", "results-actions");
    if (!RQ.isNative && window.print) {
      const pr = el("button", "primary", "🖨️ Print for the fridge");
      pr.addEventListener("click", () => {
        let area = $("#print-area");
        if (!area) { area = el("div"); area.id = "print-area"; document.body.appendChild(area); }
        const im = el("img"); im.alt = "Certificate"; im.src = url;
        area.replaceChildren(im);
        const done = () => document.body.classList.remove("printing");
        document.body.classList.add("printing");
        window.addEventListener("afterprint", done, { once: true });
        setTimeout(() => { window.print(); setTimeout(done, 1500); }, 150);
      });
      acts.appendChild(pr);
    }
    const sv = el("button", RQ.isNative ? "primary" : "ghost-btn", "📤 Save / share picture");
    sv.addEventListener("click", async () => {
      try { await RQ.backup.saveFile(`raayan-quizz-certificate-${dayKey()}.png`, url.split(",")[1], "image/png", { base64: true, title: "My Raayan Quizz certificate" }); }
      catch (e) { alert("Could not save the picture: " + e.message); }
    });
    const cl = el("button", "ghost-btn", "Close");
    cl.addEventListener("click", close);
    acts.append(sv, cl);
    card.append(img, acts);
  }

  // ---------------- wiring ----------------
  function bind() {
    bRest = modeBtn("btn-rest", () => {
      const left = Number(bRest.dataset.left) || 0;
      if (left) RQ.startSession({ ...RQ.readConfig(), scope: "new", difficulty: "all", topic: "all", count: left });
    });
    bCards = modeBtn("btn-cards", openCards);
    bBoss = modeBtn("btn-boss", startBoss);
    const w = $("#rd-words");
    if (w) w.addEventListener("click", openWords);
    ["#rd-close", "#rd-prev", "#rd-next", "#rd-slider", "#rd-mode", "#rd-thumbs"].forEach((s) => {
      const n = $(s);
      if (n) n.addEventListener(n.id === "rd-slider" ? "change" : "click", closeWords);
    });
    const cert = $("#btn-certificate");
    if (cert) cert.addEventListener("click", certificate);
  }

  RQ.dialog = dialog;
  RQ.fun = { collect, playMixed, quickPlay, dailyChallenge, openCards, cardsFor, startBoss, bossFor, openWords, closeWords, certificate, hash, dayKey };
  bind();
})();

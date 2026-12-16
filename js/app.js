/* Raayan Quizz — generic offline quiz engine (vanilla JS, no deps).
 * Loads quizzes from quizzes/index.json (when served) or a local file picker.
 * Supports single / multiple / boolean questions, difficulty & topic filters,
 * shuffle, optional timer, instant explanations, scoring, review and history. */
(() => {
  "use strict";

  // add-on modules (js/reader.js, js/game.js, js/practice.js) register into this
  const RQ = (window.RQ = window.RQ || { hooks: { onAnswer: [], onFinish: [], onHome: [], onAwards: [], onSubject: [], onSetup: [], onQuestion: [] }, views: {} });

  const $ = (sel) => document.querySelector(sel);
  const el = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  };
  const shuffle = (arr, rng = Math.random) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  // small seeded RNG: the same seed gives the same questions on every device (friend codes, daily)
  const mulberry32 = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };

  // ---------------- fun: sound, confetti, mascot ----------------
  let soundOn = (() => { try { return localStorage.getItem("raayan-quizz:sound") !== "off"; } catch { return true; } })();
  let audioCtx = null;
  function beep(freqs, dur = 0.14, type = "sine", gain = 0.14) {
    if (!soundOn) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      let t = audioCtx.currentTime;
      freqs.forEach((f) => {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = type; osc.frequency.value = f;
        g.gain.setValueAtTime(gain, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g).connect(audioCtx.destination);
        osc.start(t); osc.stop(t + dur);
        t += dur * 0.9;
      });
    } catch { /* ignore audio errors */ }
  }
  const sndRight = () => beep([523, 659, 784, 1047], 0.12, "triangle", 0.12); // C-E-G-C
  const sndWrong = () => beep([220, 175], 0.18, "sawtooth", 0.08);
  const sndWin = () => beep([523, 659, 784, 1047, 1319], 0.16, "triangle", 0.13);
  const sndClick = () => beep([660], 0.05, "square", 0.05);

  // lightweight canvas confetti (no dependencies)
  const confettiCanvas = document.getElementById("confetti");
  const cctx = confettiCanvas ? confettiCanvas.getContext("2d") : null;
  let cparts = [], craf = null;
  function sizeConfetti() {
    if (!confettiCanvas) return;
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;
  }
  window.addEventListener("resize", sizeConfetti);
  sizeConfetti();
  function burstConfetti(count = 90, originX = 0.5) {
    if (!cctx) return;
    const colors = ["#7c3aed", "#ec4899", "#38bdf8", "#f59e0b", "#22c55e", "#fbbf24"];
    for (let i = 0; i < count; i++) {
      cparts.push({
        x: confettiCanvas.width * originX + (Math.random() - 0.5) * 120,
        y: confettiCanvas.height * 0.32,
        vx: (Math.random() - 0.5) * 10,
        vy: Math.random() * -9 - 4,
        g: 0.28 + Math.random() * 0.1,
        size: 6 + Math.random() * 7,
        color: colors[(Math.random() * colors.length) | 0],
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4,
        life: 90 + Math.random() * 40
      });
    }
    if (!craf) craf = requestAnimationFrame(stepConfetti);
  }
  function stepConfetti() {
    cctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    cparts = cparts.filter((p) => p.life > 0 && p.y < confettiCanvas.height + 40);
    cparts.forEach((p) => {
      p.vy += p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life--;
      cctx.save(); cctx.translate(p.x, p.y); cctx.rotate(p.rot);
      cctx.fillStyle = p.color;
      cctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      cctx.restore();
    });
    if (cparts.length) craf = requestAnimationFrame(stepConfetti);
    else { craf = null; cctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height); }
  }

  const CHEERS = ["You got it! 🎉", "Awesome! 🌟", "Brilliant! ✨", "Nailed it! 💪", "Super! 🚀", "Yes! 🎈"];
  const NUDGES = ["Almost! 🤔", "Nice try! 💛", "Keep going! 🌱", "You'll get the next! ✨", "Learn &amp; win! 📚"];
  const START = ["Let's go! 🦉", "You can do it!", "Have fun! 🎯", "Think it through 🧠"];
  function mascot(mood) {
    const face = document.getElementById("mascot-face");
    const bubble = document.getElementById("mascot-bubble");
    if (!face || !bubble) return;
    face.classList.remove("happy", "sad");
    void face.offsetWidth; // restart animation
    if (mood === "right") { face.textContent = "🤩"; face.classList.add("happy"); bubble.innerHTML = CHEERS[(Math.random() * CHEERS.length) | 0]; }
    else if (mood === "wrong") { face.textContent = "🙈"; face.classList.add("sad"); bubble.innerHTML = NUDGES[(Math.random() * NUDGES.length) | 0]; }
    else { face.textContent = "🦉"; bubble.innerHTML = START[(Math.random() * START.length) | 0]; }
  }

  const DEMO = {
    schemaVersion: 1,
    id: "demo-general",
    title: "Demo Quiz",
    subject: "A Demo",
    description: "A tiny sample so you can see how it works.",
    questions: [
      { id: "d1", type: "single", difficulty: "simple",
        question: "Which planet is known as the Red Planet?",
        options: ["Venus", "Mars", "Jupiter", "Saturn"], answer: 1,
        explanation: "Mars looks red because of iron-oxide (rust) on its surface." },
      { id: "d2", type: "boolean", difficulty: "simple",
        question: "The Sun is a star.", answer: true,
        explanation: "The Sun is the star at the centre of our solar system." },
      { id: "d3", type: "multiple", difficulty: "tough",
        question: "Select all even numbers.",
        options: ["3", "4", "7", "10"], answer: [1, 3],
        explanation: "4 and 10 are even (divisible by 2); 3 and 7 are odd." },
      { id: "d4", type: "single", difficulty: "simple",
        question: "Which of these is a solid?",
        options: ["Water", "Pencil", "Air", "Steam"], answer: 1,
        explanation: "A pencil has a fixed shape and volume, so it is a solid." },
      { id: "d5", type: "boolean", difficulty: "tricky",
        question: "Gases have a fixed volume.", answer: false,
        explanation: "Gases have neither a fixed shape nor a fixed volume — they fill their container."
      }
    ]
  };

  // ---------------- app meta / contact (edit these) ----------------
  // Bump APP_VERSION manually before committing — it shows on the About page + footer.
  const APP_VERSION = "1.5.0";
  // where the full site lives; the Android build streams book pages from here
  RQ.CONFIG = { booksRemote: "https://raayancoding.github.io/raayan-quizz/" };
  RQ.isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const ABOUT = {
    github: "", // e.g. "https://github.com/your-handle"  (leave "" to show a placeholder)
    email: "",  // e.g. "raayan@example.com"
  };

  // ---------------- state ----------------
  let quizIndex = null;      // { title, quizzes: [meta...] }
  let activeQuiz = null;     // normalized quiz object
  let session = null;        // running session
  let timerHandle = null;
  let currentCat = null;     // browse breadcrumb
  let currentSubject = null;
  let navToRef = null;
  const navTo = (t) => navToRef && navToRef(t);

  // ---------------- categories (grade / demo / general) ----------------
  const SUBJECT_ICONS = {
    "AI-Literacy": "🤖", "English": "🔤", "Hindi": "📕", "ICT": "💻",
    "Kannada-III-Language": "🔡", "Mathematics": "➗", "Science": "🔬",
    "SEL": "💗", "Social Science": "🌍", "Social-Science": "🌍", "A Demo": "🎮",
    "Maths-1": "➗", "Maths-2": "📐", "SST-1": "🏛️", "SST-2": "🌍",
  };
  const subjectIcon = (s) => SUBJECT_ICONS[s] || "📘";
  const isDemoMeta = (m) => !!m && (m.id === "demo-general" || m.subject === "A Demo");
  function categoryOf(m) {
    if (isDemoMeta(m)) return "Demo";
    if (m.local) return "My Quizzes";
    const g = m.grade != null && m.grade !== "" ? `Grade ${m.grade}` : "";
    if (m.board) return g ? `${m.board} · ${g}` : m.board;   // e.g. "NCERT · Grade 8"
    return g || "General";
  }
  // Demo first, then school grades ascending, then board shelves (NCERT…), General last
  const catOrder = (c) => {
    if (c === "Demo") return 0;
    if (c === "General") return 99999;
    if (c === "My Quizzes") return 99998;
    const n = parseInt(String(c).replace(/\D/g, ""), 10) || 500;
    return (c.includes(" · ") || !/^Grade/.test(c) ? 1000 : 0) + n + 1;
  };
  const catIcon = (c) => (c === "Demo" ? "🎮" : c === "General" ? "🌈" : c === "My Quizzes" ? "📂" : /^Grade/.test(c) ? "🎓" : "📗");
  // the kid's chosen shelves (profile.shelves, set in the buddy dialog); empty = everything
  function chosenShelves() {
    try { const p = JSON.parse(localStorage.getItem("raayan-quizz:profile")); return Array.isArray(p && p.shelves) ? p.shelves : []; } catch { return []; }
  }
  const shelfOk = (c) => c === "Demo" || c === "My Quizzes" || !chosenShelves().length || chosenShelves().includes(c);
  function categoryList(all) {
    const cats = {};
    (quizIndex && quizIndex.quizzes || []).forEach((m) => {
      const c = categoryOf(m);
      if (!all && !shelfOk(c)) return;
      (cats[c] = cats[c] || []).push(m);
    });
    return Object.keys(cats).sort((a, b) => catOrder(a) - catOrder(b)).map((c) => ({ name: c, items: cats[c] }));
  }
  function groupBy(arr, keyFn) {
    const o = {};
    arr.forEach((x) => { const k = keyFn(x); (o[k] = o[k] || []).push(x); });
    return o;
  }
  const chapterNum = (m) => {
    const n = parseInt(String(m.chapter || m.title || "").match(/\d+/)?.[0] ?? "9999", 10);
    return isNaN(n) ? 9999 : n;
  };

  // ---------------- progress + awards (localStorage) ----------------
  const PKEY = "raayan-quizz:progress";
  function normalizeProgress(p) {
    p = p && typeof p === "object" ? p : {};
    return {
      ...p, // keep fields owned by other modules (xp, streak, stickers, mistakes…)
      totalCorrect: p.totalCorrect | 0,
      totalAnswered: p.totalAnswered | 0,
      quizzesPlayed: p.quizzesPlayed | 0,
      perfectCount: p.perfectCount | 0,
      pagesRead: p.pagesRead | 0,
      booksRead: p.booksRead | 0,
      best: p.best && typeof p.best === "object" ? p.best : {},
      subjects: Array.isArray(p.subjects) ? p.subjects : [],
      awards: p.awards && typeof p.awards === "object" ? p.awards : {},
    };
  }
  function loadProgress() {
    try { return normalizeProgress(JSON.parse(localStorage.getItem(PKEY))); } catch { return normalizeProgress({}); }
  }
  function saveProgress() { try { localStorage.setItem(PKEY, JSON.stringify(progress)); } catch {} }
  let progress = loadProgress();

  // ---------------- per-question progress ----------------
  // raayan-quizz:qp:<quizId> = { qid: 1 (last answer wrong) | 2 (last answer right) };
  // progress.qp[quizId] = [answered, right] is a summary so lists render without loading every map.
  const QKEY = (id) => `raayan-quizz:qp:${id}`;
  const qpCache = {};
  function loadQP(id) {
    if (!qpCache[id]) { try { qpCache[id] = JSON.parse(localStorage.getItem(QKEY(id))) || {}; } catch { qpCache[id] = {}; } }
    return qpCache[id];
  }
  function markQuestion(q, right) {
    if (!activeQuiz || !activeQuiz.id || isDemoMeta(activeQuiz)) return;
    let quizId = activeQuiz.id, qid = q.id;
    const src = session && session.cfg.srcOf && session.cfg.srcOf[q.id];
    if (src) { quizId = src; qid = String(q.id).split("::").pop(); }
    else if (activeQuiz.synthetic) return;
    const m = loadQP(quizId);
    m[qid] = right ? 2 : 1;
    try { localStorage.setItem(QKEY(quizId), JSON.stringify(m)); } catch {}
    const vals = Object.values(m);
    progress.qp = progress.qp || {};
    progress.qp[quizId] = [vals.length, vals.filter((v) => v === 2).length];
    saveProgress();
  }
  function qStats(items) {
    const qp = progress.qp || {};
    let seen = 0, right = 0, total = 0, done = 0, started = 0;
    items.forEach((m) => {
      const c = m.count || 0, s = qp[m.id] || [0, 0];
      total += c; seen += Math.min(s[0], c); right += Math.min(s[1], c);
      if (s[0] > 0) started++;
      if (c && s[0] >= c) done++;
    });
    return { seen, right, total, done, started, chapters: items.length, left: total - seen,
      pct: total ? Math.round((seen / total) * 100) : 0, rightPct: total ? Math.round((right / total) * 100) : 0 };
  }
  const chaptersDone = () => qStats(playableQuizzes()).done;

  const masteredCount = () => Object.values(progress.best).filter((v) => v >= 90).length;
  const playableQuizzes = () => (quizIndex && quizIndex.quizzes || []).filter((m) => !isDemoMeta(m) && !m.local && shelfOk(categoryOf(m)));
  function subjectItems(subject) {
    return playableQuizzes().filter((m) => (m.subject || "") === subject);
  }
  function isComplete(items) { return items.length > 0 && items.every((m) => progress.best[m.id] != null); }
  function anySubjectComplete() {
    const subs = [...new Set(playableQuizzes().map((m) => m.subject || ""))];
    return subs.some((s) => isComplete(subjectItems(s)));
  }
  function anyGradeComplete() {
    const cats = categoryList().filter((c) => /Grade \d/.test(c.name));
    return cats.some((c) => isComplete(c.items));
  }

  const AWARDS = [
    { id: "first-steps", name: "First Steps", icon: "🐣", tier: "bronze", desc: "Finish your very first quiz.", check: (p) => p.quizzesPlayed >= 1 },
    { id: "sharp-10", name: "Sharp Shooter", icon: "🎯", tier: "bronze", desc: "Answer 10 questions correctly.", check: (p) => p.totalCorrect >= 10 },
    { id: "explorer-3", name: "Explorer", icon: "🧭", tier: "bronze", desc: "Try 3 different subjects.", check: (p) => p.subjects.length >= 3 },
    { id: "brainy-50", name: "Brainy Buddy", icon: "🧠", tier: "silver", desc: "50 correct answers in total.", check: (p) => p.totalCorrect >= 50 },
    { id: "perfect-1", name: "Perfect!", icon: "🌟", tier: "silver", desc: "Score 100% on any quiz.", check: (p) => p.perfectCount >= 1 },
    { id: "on-a-roll", name: "On a Roll", icon: "🔥", tier: "silver", desc: "Finish 10 quizzes.", check: (p) => p.quizzesPlayed >= 10 },
    { id: "century-100", name: "Century", icon: "💯", tier: "silver", desc: "100 correct answers in total.", check: (p) => p.totalCorrect >= 100 },
    { id: "performer", name: "Star Performer", icon: "⭐", tier: "gold", desc: "Master 5 quizzes at 90%+.", check: () => masteredCount() >= 5 },
    { id: "flawless-5", name: "Flawless Five", icon: "💎", tier: "gold", desc: "Get 100% on five quizzes.", check: (p) => p.perfectCount >= 5 },
    { id: "globe-6", name: "Globe Trotter", icon: "🌍", tier: "gold", desc: "Try 6 different subjects.", check: (p) => p.subjects.length >= 6 },
    { id: "subject-champ", name: "Subject Champion", icon: "🏆", tier: "gold", desc: "Finish every quiz in a subject.", check: () => anySubjectComplete() },
    { id: "nerd", name: "Certified Nerd", icon: "🤓", tier: "gold", desc: "Master 10 quizzes at 90%+.", check: () => masteredCount() >= 10 },
    { id: "marathoner", name: "Marathoner", icon: "🏃", tier: "gold", desc: "Finish 25 quizzes.", check: (p) => p.quizzesPlayed >= 25 },
    { id: "grade-champ", name: "Grade Champion", icon: "🎓", tier: "platinum", desc: "Finish every quiz in a whole grade.", check: () => anyGradeComplete() },
    { id: "scholar-500", name: "Super Scholar", icon: "📚", tier: "platinum", desc: "500 correct answers in total.", check: (p) => p.totalCorrect >= 500 },
    { id: "legend-1000", name: "Quiz Legend", icon: "👑", tier: "platinum", desc: "1000 correct answers in total.", check: (p) => p.totalCorrect >= 1000 },
    { id: "page-turner", name: "Page Turner", icon: "📖", tier: "bronze", desc: "Read 100 book pages in the reader.", check: (p) => p.pagesRead >= 100 },
    { id: "bookworm", name: "Bookworm", icon: "🐛", tier: "silver", desc: "Read a whole book cover to cover.", check: (p) => p.booksRead >= 1 },
    { id: "librarian", name: "Little Librarian", icon: "🏛️", tier: "gold", desc: "Read 10 whole books.", check: (p) => p.booksRead >= 10 },
    { id: "chapter-done", name: "Chapter Finisher", icon: "🏁", tier: "silver", desc: "Answer every question of a chapter.", check: () => chaptersDone() >= 1 },
    { id: "chapters-5", name: "Completionist", icon: "🧩", tier: "gold", desc: "Finish every question in 5 chapters.", check: () => chaptersDone() >= 5 },
    { id: "boss-1", name: "Boss Slayer", icon: "⚔️", tier: "silver", desc: "Win a chapter Boss Battle.", check: (p) => Object.keys(p.bosses || {}).length >= 1 },
    { id: "boss-5", name: "Monster Hunter", icon: "🐲", tier: "gold", desc: "Win 5 Boss Battles.", check: (p) => Object.keys(p.bosses || {}).length >= 5 },
    { id: "fever", name: "On Fire!", icon: "🔥", tier: "bronze", desc: "Reach Fever Mode (5 right in a row).", check: (p) => (p.fevers | 0) >= 1 },
    { id: "sure-20", name: "Sure Shot", icon: "😎", tier: "silver", desc: "Get 20 answers right after saying “Sure!”.", check: (p) => (p.sureRight | 0) >= 20 },
    { id: "daily-7", name: "Daily Hero", icon: "📅", tier: "gold", desc: "Finish 7 Daily Challenges.", check: (p) => Object.keys(p.daily || {}).length >= 7 },
    { id: "backup", name: "Safe Keeper", icon: "💾", tier: "bronze", desc: "Save a backup of your progress.", check: (p) => !!p.lastBackup },
    { id: "pet-7", name: "Pet Pal", icon: "🦜", tier: "silver", desc: "Keep a 7-day streak so your pet grows up.", check: (p) => ((p.game || {}).bestStreak | 0) >= 7 },
    { id: "cup-4", name: "Cup Regular", icon: "🥇", tier: "gold", desc: "Play the Weekly Cup in 4 different weeks.", check: (p) => new Set(Object.keys(p.cup || {}).map((k) => k.split("|")[0])).size >= 4 },
    { id: "memory-5", name: "Elephant Memory", icon: "🐘", tier: "bronze", desc: "Win 5 Memory Match games.", check: (p) => (p.memoryWins | 0) >= 5 },
    { id: "ghost-3", name: "Ghost Buster", icon: "👻", tier: "silver", desc: "Beat your own ghost 3 times.", check: (p) => (p.ghostWins | 0) >= 3 },
    { id: "goal-1", name: "Goal Getter", icon: "🎯", tier: "silver", desc: "Reach a goal set by a grown-up.", check: (p) => (p.goalsDone | 0) >= 1 },
  ];

  function recordResult() {
    const id = activeQuiz.id || "unknown";
    const total = session.questions.length;
    const pct = Math.round((session.score / total) * 100);
    progress.totalCorrect += session.score;
    progress.totalAnswered += total;
    progress.quizzesPlayed += 1;
    if (pct === 100) progress.perfectCount += 1;
    if ((progress.best[id] ?? -1) < pct) progress.best[id] = pct;
    const subj = activeQuiz.subject || "";
    if (subj && subj !== "A Demo" && !progress.subjects.includes(subj)) progress.subjects.push(subj);
    const newly = AWARDS.filter((a) => !progress.awards[a.id] && a.check(progress));
    newly.forEach((a) => { progress.awards[a.id] = Date.now(); });
    saveProgress();
    return newly;
  }

  // grant (silently) any award already qualified — keeps things correct after a
  // version bump adds new awards, or if progress was imported/seeded.
  function syncAwards() {
    const newly = AWARDS.filter((a) => !progress.awards[a.id] && a.check(progress));
    if (newly.length) { newly.forEach((a) => { progress.awards[a.id] = Date.now(); }); saveProgress(); }
    return newly;
  }

  // celebration toast queue
  function celebrateAwards(list) {
    if (!list || !list.length) return;
    const toast = document.getElementById("award-toast");
    if (!toast) return;
    let i = 0;
    const showNext = () => {
      if (i >= list.length) return;
      const a = list[i++];
      toast.innerHTML = "";
      toast.appendChild(el("div", "at-ico", a.icon));
      const body = el("div", "at-body");
      body.appendChild(el("div", "at-h", "🎉 New stamp unlocked!"));
      body.appendChild(el("div", "at-name", a.name));
      body.appendChild(el("div", "at-desc", a.desc));
      toast.appendChild(body);
      toast.className = `award-toast tier-${a.tier}`;
      void toast.offsetWidth;
      toast.classList.add("show");
      burstConfetti(90, 0.5); sndWin();
      setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(showNext, 380);
      }, 2600);
    };
    showNext();
  }

  // ---------------- pause / resume (only for "All questions" sessions) ----------------
  const RKEY = (id) => `raayan-quizz:paused:${id}`;
  function loadPaused(id) {
    try { return JSON.parse(localStorage.getItem(RKEY(id))) || null; } catch { return null; }
  }
  function clearPaused(id) { try { localStorage.removeItem(RKEY(id)); } catch {} }
  function savePaused() {
    if (!session || !session.pausable || !activeQuiz) return;
    const n = session.questions.length;
    let idx = session.idx;
    if (session.answers[idx]) idx += 1;           // current one already checked -> resume on the next
    if (idx >= n) { clearPaused(activeQuiz.id); return; }
    const state = {
      cfg: session.cfg,
      qids: session.questions.map((q) => q.id),
      orders: session.questions.map((q) => q.order),
      idx, score: session.score, answers: session.answers,
      elapsedSec: Math.floor((Date.now() - session.startTime) / 1000),
      savedAt: Date.now(),
    };
    try { localStorage.setItem(RKEY(activeQuiz.id), JSON.stringify(state)); } catch {}
  }
  function resumeSession(state) {
    const byId = new Map(activeQuiz.questions.map((q) => [q.id, q]));
    const questions = state.qids.map((id, i) => {
      const q = byId.get(id);
      return q ? { ...q, order: state.orders[i] || q.options.map((_, k) => k) } : null;
    });
    if (questions.some((q) => !q)) { clearPaused(activeQuiz.id); alert("This quiz changed since you paused — starting fresh."); return false; }
    session = {
      cfg: state.cfg, questions, idx: Math.min(state.idx, questions.length - 1), score: state.score | 0,
      answers: Array.isArray(state.answers) ? state.answers : new Array(questions.length).fill(null),
      startTime: Date.now() - (state.elapsedSec | 0) * 1000,
      timeLimit: state.cfg.timer ? state.cfg.timerMin * 60 : 0,
      lives: 0, combo: 0, bestCombo: 0, fever: false,
      pausable: true,
    };
    applyLang();
    show("#view-quiz");
    startTimer();
    renderQuestion();
    return true;
  }
  function renderResumeBox(id) {
    const box = $("#resume-box");
    const st = loadPaused(id);
    if (!st || !Array.isArray(st.qids) || !st.qids.length) { box.classList.add("hidden"); return; }
    $("#resume-meta").textContent =
      `Question ${st.idx + 1} of ${st.qids.length} · ⭐ ${st.score | 0} so far · paused ${new Date(st.savedAt).toLocaleDateString()}`;
    box.classList.remove("hidden");
  }

  // ---------------- normalisation ----------------
  function resolveImg(src, base) {
    if (!src) return "";
    if (/^(https?:|data:|\/)/.test(src)) return src;
    return base ? `${base}/${src}` : src;
  }
  const pairOf = (p) => (Array.isArray(p) ? [String(p[0]), String(p[1])] : [String(p.left), String(p.right)]);
  // kind: "choice" (single/multiple/boolean) | "match" | "order" | "fill" | "hotspot"
  function normalizeQuiz(raw, base) {
    const q = JSON.parse(JSON.stringify(raw));
    q.questions = (q.questions || []).map((item, i) => {
      const id = item.id || `q${i + 1}`;
      let type = item.type || "single";
      const out = {
        id, type, kind: "choice", difficulty: item.difficulty || "simple",
        topic: item.topic || q.topic || "",
        question: item.question || "",
        image: resolveImg(item.image, base),
        imageAlt: item.imageAlt || "",
        optionImages: Array.isArray(item.optionImages) ? item.optionImages.map((s) => resolveImg(s, base)) : null,
        options: Array.isArray(item.options) ? item.options.map(String) : [],
        correct: new Set(),
        en: item.en && typeof item.en === "object" ? item.en : null,   // English helper text for Hindi/Kannada
        explanation: item.explanation || "",
        source: item.source || "",
      };
      if (type === "boolean") {
        out.options = ["True", "False"]; out.isBool = true;
        const truthy = item.answer === true || (typeof item.answer !== "boolean" && item.answer === 0) ||
          String(item.answer).toLowerCase() === "true";
        out.correct = new Set([truthy ? 0 : 1]);
        out.type = "single";
      } else if (type === "multiple") {
        out.correct = new Set((Array.isArray(item.answer) ? item.answer : [item.answer]).map(Number));
      } else if (type === "match") {
        out.kind = "match"; out.pairs = (item.pairs || []).map(pairOf);
      } else if (type === "order") {
        out.kind = "order"; out.items = (item.items || []).map(String);
      } else if (type === "fill") {
        out.kind = "fill";
        out.accept = (Array.isArray(item.answer) ? item.answer : [item.answer]).filter((s) => s != null).map(String);
      } else if (type === "hotspot") {
        out.kind = "hotspot"; out.target = item.target || { x: 50, y: 50, r: 10 };
      } else {
        out.type = "single";
        out.correct = new Set([Number(Array.isArray(item.answer) ? item.answer[0] : item.answer)]);
      }
      return out;
    });
    return q;
  }

  // ---------------- loading ----------------
  async function loadLocalQuizzes() {
    if (!window.RQStore) return [];
    const rows = await RQStore.all("quizzes");
    return rows.map((r) => ({
      id: r.id, title: r.title, subject: r.subject || "My Quizzes", chapter: r.chapter || "", topic: r.topic || "",
      grade: r.grade, board: r.board, count: r.count, file: null, local: true, addedAt: r.addedAt,
    }));
  }
  async function loadIndex() {
    try {
      const res = await fetch("quizzes/index.json", { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      quizIndex = await res.json();
    } catch (_) {
      quizIndex = null; // likely opened as file:// — offer file picker + demo
    }
    try {
      const mine = await loadLocalQuizzes();
      if (mine.length) { quizIndex = quizIndex || { title: "Quizzes", quizzes: [] }; quizIndex.quizzes.push(...mine); }
    } catch { /* no IndexedDB */ }
    renderHome();
  }

  async function fetchQuiz(meta) {
    if (meta.local) {
      const row = await RQStore.get("quizzes", meta.id);
      if (!row) throw new Error("That quiz is no longer on this device");
      return normalizeQuiz(row.quiz);
    }
    const res = await fetch(`quizzes/${meta.file}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Could not load ${meta.file}`);
    const base = `quizzes/${meta.file}`.replace(/\/[^/]*$/, "");
    return normalizeQuiz(await res.json(), base);
  }
  async function refreshIndex() {
    if (!quizIndex) return;
    quizIndex.quizzes = quizIndex.quizzes.filter((m) => !m.local);
    quizIndex.quizzes.push(...await loadLocalQuizzes());
  }

  // ---------------- views ----------------
  function show(view) {
    document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
    $(view).classList.remove("hidden");
    window.scrollTo(0, 0);
  }

  // ---------- reusable bits ----------
  // two-layer bar: answered (light) + answered right (green) out of all questions in `items`
  function stackBar(cls, s) {
    const bar = el("div", cls);
    const seen = el("div", `${cls}-fill`); seen.style.width = `${s.pct}%`;
    const right = el("div", `${cls}-fill right`); right.style.width = `${s.rightPct}%`;
    if (s.total && s.seen >= s.total) seen.classList.add("complete");
    bar.append(seen, right);
    return bar;
  }
  function progressBar(container, items, label) {
    container.innerHTML = "";
    const s = qStats(items);
    const wrap = el("div", "prog");
    const head = el("div", "prog-head");
    head.appendChild(el("span", null, label || "Progress"));
    const bits = [`${s.seen}/${s.total} questions`];
    if (s.chapters > 1) bits.push(`${s.done}/${s.chapters} chapters ✓`);
    if (s.right) bits.push(`${s.right} ⭐`);
    head.appendChild(el("span", "muted", bits.join(" · ")));
    wrap.appendChild(head);
    wrap.appendChild(stackBar("prog-bar", s));
    container.appendChild(wrap);
    return s;
  }

  function quizTile(qz) {
    const tile = el("div", "quiz-tile");
    const best = progress.best[qz.id];
    if (best != null) {
      const b = el("span", `tile-badge ${best >= 90 ? "mastered" : "done"}`, best >= 90 ? "⭐" : "✓");
      b.title = `Best: ${best}%`;
      tile.appendChild(b);
    }
    if (loadPaused(qz.id)) {
      const p = el("span", "tile-paused", "⏸ paused");
      p.title = "You have a paused attempt — open to continue";
      tile.appendChild(p);
    }
    tile.appendChild(el("div", "qt-title", qz.title));
    const sub = [qz.chapter, qz.topic].filter((x) => x && x !== "Full Book" && x !== "Full Subject" && x !== "Full Chapter").join(" · ");
    if (sub) tile.appendChild(el("div", "qt-sub", sub));
    if (qz.count) tile.appendChild(el("span", "qt-count", `${qz.count} questions`));
    if (qz.local) tile.appendChild(el("span", "tile-mine", "📂 mine"));
    const book = RQ.books && RQ.books.bookFor(qz);
    if (book) {
      const rb = el("button", "tile-read", "📖 Read");
      rb.title = `Read: ${book.title}`;
      rb.addEventListener("click", (e) => { e.stopPropagation(); RQ.books.openReader(book); });
      tile.appendChild(rb);
    }
    tile.addEventListener("click", async () => {
      try { activeQuiz = await fetchQuiz(qz); openSetup(); }
      catch (e) { alert(e.message); }
    });
    return tile;
  }

  // ---------- level 1: categories ----------
  function renderHome() {
    const wrap = $("#home-categories");
    const empty = $("#library-empty");
    wrap.innerHTML = "";
    renderAwardsStrip();
    RQ.hooks.onHome.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
    if (!quizIndex || !(quizIndex.quizzes || []).length) {
      empty.classList.remove("hidden");
      wrap.classList.add("hidden");
      $("#home-hint").textContent = "Load a quiz JSON file, or serve this folder to see the full library.";
      return;
    }
    empty.classList.add("hidden");
    wrap.classList.remove("hidden");
    const hp = $("#home-progress");
    if (hp) { const all = playableQuizzes(); if (all.length) progressBar(hp, all, "My progress"); else hp.innerHTML = ""; }
    categoryList().forEach((cat) => {
      const card = el("button", "cat-card");
      card.appendChild(el("span", "cat-ico", catIcon(cat.name)));
      card.appendChild(el("span", "cat-title", cat.name === "Demo" ? "Demo Quiz" : cat.name));
      if (cat.name === "Demo") {
        card.appendChild(el("span", "cat-meta", "A quick sample to try it out"));
      } else {
        const subs = new Set(cat.items.map((m) => m.subject || "Quizzes")).size;
        const s = qStats(cat.items);
        card.appendChild(el("span", "cat-meta", `${subs} subject${subs > 1 ? "s" : ""} · ${cat.items.length} chapter${cat.items.length > 1 ? "s" : ""}`));
        card.appendChild(el("span", "cat-meta", `${s.seen}/${s.total} questions done`));
        card.appendChild(stackBar("cat-bar", s));
      }
      card.addEventListener("click", () => (cat.name === "Demo" ? openDemo() : openCategory(cat.name)));
      wrap.appendChild(card);
    });
  }

  async function openDemo() {
    const meta = (quizIndex && quizIndex.quizzes || []).find(isDemoMeta);
    try { activeQuiz = meta ? await fetchQuiz(meta) : normalizeQuiz(DEMO); }
    catch { activeQuiz = normalizeQuiz(DEMO); }
    openSetup();
  }

  // ---------- level 2: subjects within a category ----------
  function openCategory(name) {
    currentCat = name;
    const items = (quizIndex.quizzes || []).filter((m) => categoryOf(m) === name);
    const bySub = groupBy(items, (m) => m.subject || "Quizzes");
    $("#category-title").textContent = name;
    $("#category-sub").textContent = `${Object.keys(bySub).length} subjects · ${items.length} quizzes`;
    progressBar($("#category-progress"), items, `${name} progress`);
    const list = $("#subject-list");
    list.innerHTML = "";
    list.classList.add("islands");
    Object.keys(bySub).sort().forEach((sub, i) => {
      const arr = bySub[sub];
      const card = el("button", `cat-card subject-card island i${i % 6}`);
      card.appendChild(el("span", "cat-ico", subjectIcon(sub)));
      card.appendChild(el("span", "cat-title", sub.replace(/-/g, " ")));
      const s = qStats(arr);
      card.appendChild(el("span", "cat-meta", `${arr.length} chapter${arr.length > 1 ? "s" : ""} · ${s.seen}/${s.total} questions`));
      card.appendChild(stackBar("cat-bar", s));
      card.addEventListener("click", () => openSubject(name, sub));
      list.appendChild(card);
    });
    show("#view-category");
  }

  // ---------- level 3: quizzes within a subject ----------
  function openSubject(cat, sub) {
    currentCat = cat; currentSubject = sub;
    const items = (quizIndex.quizzes || [])
      .filter((m) => categoryOf(m) === cat && (m.subject || "Quizzes") === sub)
      .sort((a, b) => chapterNum(a) - chapterNum(b));
    $("#subject-title").textContent = sub.replace(/-/g, " ");
    $("#subject-sub").textContent = `${cat} · ${items.length} quiz${items.length > 1 ? "zes" : ""}`;
    $("#subject-back").textContent = `← ${cat}`;
    progressBar($("#subject-progress"), items, `${sub.replace(/-/g, " ")} progress`);
    const grid = $("#subject-quizzes");
    grid.innerHTML = "";
    if (RQ.trail) RQ.trail(items, grid);
    else items.forEach((qz) => grid.appendChild(quizTile(qz)));
    RQ.hooks.onSubject.forEach((fn) => { try { fn(cat, sub); } catch (e) { console.error(e); } });
    show("#view-subject");
  }

  // ---------- awards strip on home ----------
  function renderAwardsStrip() {
    const strip = $("#awards-strip");
    if (!strip) return;
    syncAwards();
    const earned = AWARDS.filter((a) => progress.awards[a.id]);
    if (!progress.quizzesPlayed) { strip.classList.add("hidden"); return; }
    strip.classList.remove("hidden");
    strip.innerHTML = "";
    const stat = el("div", "strip-stat");
    stat.appendChild(el("strong", null, `⭐ ${progress.totalCorrect}`));
    stat.appendChild(el("span", "muted", "correct answers"));
    strip.appendChild(stat);
    const badges = el("div", "strip-badges");
    earned.slice(-6).forEach((a) => {
      const s = el("span", `mini-badge tier-${a.tier}`, a.icon);
      s.title = `${a.name} — ${a.desc}`;
      badges.appendChild(s);
    });
    if (!earned.length) badges.appendChild(el("span", "muted", "No stamps yet — play a quiz!"));
    strip.appendChild(badges);
    const btn = el("button", "link", `🏅 ${earned.length}/${AWARDS.length}`);
    btn.addEventListener("click", () => { renderAwards(); show("#view-awards"); });
    strip.appendChild(btn);
  }

  // ---------- trophy room ----------
  function renderAwards() {
    syncAwards();
    const stats = $("#awards-stats");
    stats.innerHTML = "";
    const earned = AWARDS.filter((a) => progress.awards[a.id]).length;
    const totalQ = playableQuizzes().length;
    const doneQ = playableQuizzes().filter((m) => progress.best[m.id] != null).length;
    const cards = [
      ["⭐", progress.totalCorrect, "Correct answers"],
      ["🎮", progress.quizzesPlayed, "Quizzes played"],
      ["🌟", progress.perfectCount, "Perfect scores"],
      ["🏅", `${earned}/${AWARDS.length}`, "Stamps earned"],
      ["📚", `${doneQ}/${totalQ}`, "Quizzes tried"],
      ["🎓", masteredCount(), "Mastered (90%+)"],
    ];
    cards.forEach(([ic, val, lbl]) => {
      const c = el("div", "stat-card");
      c.appendChild(el("div", "stat-ico", ic));
      c.appendChild(el("div", "stat-val", String(val)));
      c.appendChild(el("div", "stat-lbl", lbl));
      stats.appendChild(c);
    });
    progressBar($("#awards-progress"), playableQuizzes(), "Whole library");

    const grid = $("#awards-grid");
    grid.innerHTML = "";
    AWARDS.forEach((a) => {
      const got = !!progress.awards[a.id];
      const card = el("div", `badge ${got ? `tier-${a.tier}` : "locked"}`);
      card.appendChild(el("div", "badge-ico", got ? a.icon : "🔒"));
      card.appendChild(el("div", "badge-name", a.name));
      card.appendChild(el("div", "badge-desc", a.desc));
      if (got) card.appendChild(el("div", "badge-when", new Date(progress.awards[a.id]).toLocaleDateString()));
      grid.appendChild(card);
    });
    RQ.hooks.onAwards.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
  }

  // ---------- about ----------
  function renderAbout() {
    $("#about-version").textContent = APP_VERSION;
    $("#foot-version").textContent = APP_VERSION;
    const gh = $("#about-github"), ghTxt = $("#about-github-txt");
    const em = $("#about-email"), emTxt = $("#about-email-txt");
    if (ABOUT.github) { gh.href = ABOUT.github; ghTxt.textContent = ABOUT.github.replace(/^https?:\/\//, ""); gh.classList.remove("disabled"); }
    else { gh.href = "#"; ghTxt.textContent = "GitHub — https://github.com/raayancoding"; gh.classList.add("disabled"); }
    if (ABOUT.email) { em.href = `mailto:${ABOUT.email}`; emTxt.textContent = ABOUT.email; em.classList.remove("disabled"); }
    else { em.href = "#"; emTxt.textContent = "Email — raayancoding"; em.classList.add("disabled"); }
  }

  function openSetup() {
    const q = activeQuiz;
    $("#setup-title").textContent = q.title || "Quiz";
    $("#setup-desc").textContent = q.description || "";

    // stats chips
    const diffCount = { simple: 0, tough: 0, tricky: 0 };
    const topics = new Set();
    q.questions.forEach((it) => {
      diffCount[it.difficulty] = (diffCount[it.difficulty] || 0) + 1;
      if (it.topic) topics.add(it.topic);
    });
    const stats = $("#setup-stats");
    stats.innerHTML = "";
    stats.appendChild(el("span", null, `${q.questions.length} ${t("sQuestions")}`));
    const dl = { simple: "sSimple", tough: "sTough", tricky: "sTricky" };
    Object.entries(diffCount).forEach(([d, n]) => { if (n) stats.appendChild(el("span", null, `${n} ${t(dl[d] || d).replace(/^\S+\s/, "")}`)); });

    // which questions: all / not done yet / ones I got wrong (per-question progress)
    const total = q.questions.length;
    const qp = q.id && !q.synthetic ? loadQP(q.id) : {};
    const nNew = q.questions.filter((it) => !qp[it.id]).length;
    const nWrong = q.questions.filter((it) => qp[it.id] === 1).length;
    const scopeSel = $("#cfg-scope");
    scopeSel.innerHTML = "";
    [["all", `${t("sScopeAll")} (${total})`, total], ["new", `${t("sScopeNew")} (${nNew})`, nNew], ["wrong", `${t("sScopeWrong")} (${nWrong})`, nWrong]]
      .forEach(([v, label, n]) => { const o = el("option", null, label); o.value = v; o.disabled = !n; o.dataset.n = n; scopeSel.appendChild(o); });
    scopeSel.value = nNew > 0 && nNew < total ? "new" : "all";
    scopeSel.parentElement.style.display = nNew < total ? "" : "none";   // nothing answered yet -> no choice to make
    const sp = $("#setup-progress");
    if (q.id && !q.synthetic && !isDemoMeta(q)) progressBar(sp, [{ id: q.id, count: total }], t("sProgress")); else sp.innerHTML = "";

    // count options (for the chosen scope)
    const fillCounts = () => {
      const pool = Number(scopeSel.selectedOptions[0].dataset.n) || total;
      const counts = [5, 10, 20, 30, 50, 100].filter((n) => n < pool);
      counts.push(pool);
      const sel = $("#cfg-count");
      sel.innerHTML = "";
      counts.forEach((n) => {
        const o = el("option", null, n === pool ? `${t("sAllN")} (${pool})` : String(n));
        o.value = n; sel.appendChild(o);
      });
      sel.value = String(counts.find((c) => c >= 20) || pool);
    };
    fillCounts();
    scopeSel.onchange = fillCounts;

    // topic filter
    const topicSel = $("#cfg-topic");
    topicSel.innerHTML = '<option value="all">All topics</option>';
    [...topics].sort().forEach((t) => {
      const o = el("option", null, t); o.value = t; topicSel.appendChild(o);
    });
    topicSel.parentElement.style.display = topics.size ? "" : "none";
    applyLang();

    renderHistory(q.id);
    renderResumeBox(q.id);
    const rb = $("#btn-read-book");
    const book = RQ.books && RQ.books.bookFor(q);
    rb.classList.toggle("hidden", !book);
    rb.onclick = book ? () => RQ.books.openReader(book) : null;
    const del = $("#btn-remove-quiz");
    const mine = (quizIndex && quizIndex.quizzes || []).find((m) => m.local && m.id === q.id);
    del.classList.toggle("hidden", !mine);
    del.onclick = mine ? async () => {
      if (!confirm(`Remove “${q.title}” from this device?`)) return;
      await RQStore.del("quizzes", q.id); await refreshIndex(); renderHome(); show("#view-home");
    } : null;
    RQ.hooks.onSetup.forEach((fn) => { try { fn(q); } catch (e) { console.error(e); } });
    show("#view-setup");
  }

  // ---------------- history (localStorage) ----------------
  const HKEY = (id) => `raayan-quizz:history:${id}`;
  function loadHistory(id) {
    try { return JSON.parse(localStorage.getItem(HKEY(id))) || null; } catch { return null; }
  }
  function saveHistory(id, entry) {
    const h = loadHistory(id) || { attempts: 0, best: 0, runs: [] };
    h.attempts += 1;
    h.best = Math.max(h.best, entry.pct);
    h.runs.unshift(entry);
    h.runs = h.runs.slice(0, 10);
    try { localStorage.setItem(HKEY(id), JSON.stringify(h)); } catch {}
  }
  function renderHistory(id) {
    const box = $("#history-box");
    const list = $("#history-list");
    const h = loadHistory(id);
    if (!h || !h.runs.length) { box.classList.add("hidden"); return; }
    box.classList.remove("hidden");
    list.innerHTML = "";
    const head = el("div", "history-row");
    head.appendChild(el("strong", null, `Best: ${h.best}%`));
    head.appendChild(el("span", "muted", `${h.attempts} attempt(s)`));
    list.appendChild(head);
    h.runs.forEach((r) => {
      const row = el("div", "history-row");
      row.appendChild(el("span", null, `${r.score}/${r.total} · ${r.pct}%`));
      row.appendChild(el("span", "muted", new Date(r.date).toLocaleString()));
      list.appendChild(row);
    });
  }

  // ---------------- session ----------------
  function buildSession(cfg) {
    const rng = cfg.seed != null ? mulberry32(Number(cfg.seed) || 1) : Math.random;
    let pool = activeQuiz.questions.slice();
    if (cfg.onlyIds) pool = pool.filter((q) => cfg.onlyIds.has(q.id));
    if (cfg.scope === "new" || cfg.scope === "wrong") {
      const qp = loadQP(activeQuiz.id);
      pool = pool.filter((q) => (cfg.scope === "new" ? !qp[q.id] : qp[q.id] === 1));
    }
    if (cfg.difficulty !== "all") pool = pool.filter((q) => q.difficulty === cfg.difficulty);
    if (cfg.topic !== "all") pool = pool.filter((q) => q.topic === cfg.topic);
    const poolSize = pool.length;
    if (cfg.shuffle) pool = shuffle(pool, rng);
    if (cfg.orderIds) pool.sort((a, b) => cfg.orderIds.indexOf(a.id) - cfg.orderIds.indexOf(b.id));   // ghost race: same questions, same order
    if (cfg.count > 0) pool = pool.slice(0, cfg.count);

    // materialise per-question order: option order / right column of a match / start order of an "order" question
    const questions = pool.map((q) => {
      const n = q.kind === "match" ? q.pairs.length : q.kind === "order" ? q.items.length : q.options.length;
      let order = Array.from({ length: n }, (_, i) => i);
      const mustMix = q.kind === "match" || q.kind === "order";
      if ((cfg.shuffle || mustMix) && !q.isBool) order = shuffle(order, rng);
      if (mustMix && n > 1 && order.every((v, i) => v === i)) order.push(order.shift());   // never start solved
      return { ...q, order };
    });

    session = {
      cfg, questions, idx: 0, score: 0,
      answers: new Array(questions.length).fill(null),
      startTime: Date.now(),
      timeLimit: cfg.timer ? cfg.timerMin * 60 : 0,
      lives: cfg.lives | 0, combo: 0, bestCombo: 0, fever: false,
      // "all of this selection" sessions can be paused and resumed later
      pausable: !cfg.onlyIds && !cfg.noRecord && !cfg.challenge && !cfg.boss && cfg.seed == null && cfg.count >= poolSize && questions.length > 1,
    };
  }

  // ---------------- UI strings for Hindi / Kannada quizzes ----------------
  const I18N = {
    en: { check: "✅ Check", next: "Next →", finish: "Finish →", quit: "Quit", pause: "⏸ Pause", right: "✅ Correct!", wrong: "❌ Not quite",
      correctIs: "Correct answer:", done: "🎊 All done!", again: "🔁 Play again", review: "🔎 Review your answers", your: "Your answer:", corr: "Correct:", skipped: "— (skipped)",
      m90: "Outstanding! 🌟", m70: "Great work! 👏", m50: "Good effort — keep practising.", m0: "Let's review and try again 💪", answered: "Answered", time: "Time",
      sCount: "🔢 How many questions?", sDiff: "🎚️ Difficulty", sTopic: "📚 Topic", sAll: "🌈 All levels", sSimple: "🟢 Simple", sTough: "🟠 Tough", sTricky: "🔴 Tricky",
      sAllTopics: "All topics", sShuffle: "🔀 Shuffle questions & options", sInstant: "💡 Show explanation after each answer", sTimer: "⏱️ Timer", sMin: "min",
      sStart: "🚀 Start quiz!", sChallenge: "⚡ 60-second Challenge", sHistory: "🏅 Your past attempts", sRead: "📖 Read the book first", sAllN: "All", sQuestions: "questions",
      tTrue: "True", tFalse: "False", sScope: "🧩 Which questions?", sScopeAll: "All questions", sScopeNew: "Not done yet", sScopeWrong: "Ones I got wrong", sProgress: "Chapter progress",
      type: "Type your answer", hMatch: "Tap an item on the left, then its partner on the right.", hOrder: "Use ▲ ▼ to put these in the right order.", hSpot: "Tap the right spot on the picture." },
    hi: { check: "✅ जाँचें", next: "अगला →", finish: "समाप्त →", quit: "बाहर निकलें", pause: "⏸ रोकें", right: "✅ सही!", wrong: "❌ गलत",
      correctIs: "सही उत्तर:", done: "🎊 हो गया!", again: "🔁 फिर से खेलें", review: "🔎 अपने उत्तर देखें", your: "आपका उत्तर:", corr: "सही:", skipped: "— (छोड़ा)",
      m90: "शानदार! 🌟", m70: "बहुत बढ़िया! 👏", m50: "अच्छी कोशिश — अभ्यास जारी रखें।", m0: "चलो दोबारा देखें और फिर कोशिश करें 💪", answered: "उत्तर दिए", time: "समय",
      sCount: "🔢 कितने प्रश्न?", sDiff: "🎚️ कठिनाई", sTopic: "📚 विषय", sAll: "🌈 सभी स्तर", sSimple: "🟢 सरल", sTough: "🟠 कठिन", sTricky: "🔴 पेचीदा",
      sAllTopics: "सभी विषय", sShuffle: "🔀 प्रश्न और विकल्प मिलाएँ", sInstant: "💡 हर उत्तर के बाद व्याख्या दिखाएँ", sTimer: "⏱️ समय सीमा", sMin: "मिनट",
      sStart: "🚀 क्विज़ शुरू करें!", sChallenge: "⚡ 60 सेकंड चुनौती", sHistory: "🏅 आपके पिछले प्रयास", sRead: "📖 पहले किताब पढ़ें", sAllN: "सभी", sQuestions: "प्रश्न",
      tTrue: "सही", tFalse: "गलत", sScope: "🧩 कौन-से प्रश्न?", sScopeAll: "सभी प्रश्न", sScopeNew: "जो अभी बाकी हैं", sScopeWrong: "जो गलत हुए थे", sProgress: "अध्याय की प्रगति",
      type: "अपना उत्तर लिखें", hMatch: "बाईं ओर का शब्द चुनें, फिर दाईं ओर उसका जोड़ा।", hOrder: "▲ ▼ से सही क्रम में लगाएँ।", hSpot: "चित्र में सही जगह छुएँ।" },
    kn: { check: "✅ ಪರಿಶೀಲಿಸಿ", next: "ಮುಂದೆ →", finish: "ಮುಗಿಸಿ →", quit: "ಹೊರಗೆ ಹೋಗಿ", pause: "⏸ ವಿರಾಮ", right: "✅ ಸರಿ!", wrong: "❌ ತಪ್ಪು",
      correctIs: "ಸರಿಯಾದ ಉತ್ತರ:", done: "🎊 ಮುಗಿಯಿತು!", again: "🔁 ಮತ್ತೆ ಆಡಿ", review: "🔎 ನಿಮ್ಮ ಉತ್ತರಗಳನ್ನು ನೋಡಿ", your: "ನಿಮ್ಮ ಉತ್ತರ:", corr: "ಸರಿ:", skipped: "— (ಬಿಟ್ಟಿದ್ದೀರಿ)",
      m90: "ಅದ್ಭುತ! 🌟", m70: "ತುಂಬಾ ಚೆನ್ನಾಗಿದೆ! 👏", m50: "ಒಳ್ಳೆಯ ಪ್ರಯತ್ನ — ಅಭ್ಯಾಸ ಮುಂದುವರಿಸಿ.", m0: "ಮತ್ತೆ ನೋಡಿ ಮತ್ತು ಪ್ರಯತ್ನಿಸಿ 💪", answered: "ಉತ್ತರಿಸಿದ್ದು", time: "ಸಮಯ",
      sCount: "🔢 ಎಷ್ಟು ಪ್ರಶ್ನೆಗಳು?", sDiff: "🎚️ ಕಠಿಣತೆ", sTopic: "📚 ವಿಷಯ", sAll: "🌈 ಎಲ್ಲಾ ಮಟ್ಟಗಳು", sSimple: "🟢 ಸರಳ", sTough: "🟠 ಕಠಿಣ", sTricky: "🔴 ಚಾಣಾಕ್ಷ",
      sAllTopics: "ಎಲ್ಲಾ ವಿಷಯಗಳು", sShuffle: "🔀 ಪ್ರಶ್ನೆ ಮತ್ತು ಆಯ್ಕೆಗಳನ್ನು ಬೆರೆಸಿ", sInstant: "💡 ಪ್ರತಿ ಉತ್ತರದ ನಂತರ ವಿವರಣೆ ತೋರಿಸಿ", sTimer: "⏱️ ಸಮಯ ಮಿತಿ", sMin: "ನಿಮಿಷ",
      sStart: "🚀 ಕ್ವಿಜ್ ಪ್ರಾರಂಭಿಸಿ!", sChallenge: "⚡ 60 ಸೆಕೆಂಡಿನ ಸವಾಲು", sHistory: "🏅 ನಿಮ್ಮ ಹಿಂದಿನ ಪ್ರಯತ್ನಗಳು", sRead: "📖 ಮೊದಲು ಪುಸ್ತಕ ಓದಿ", sAllN: "ಎಲ್ಲಾ", sQuestions: "ಪ್ರಶ್ನೆಗಳು",
      tTrue: "ಸರಿ", tFalse: "ತಪ್ಪು", sScope: "🧩 ಯಾವ ಪ್ರಶ್ನೆಗಳು?", sScopeAll: "ಎಲ್ಲಾ ಪ್ರಶ್ನೆಗಳು", sScopeNew: "ಇನ್ನೂ ಮಾಡದವು", sScopeWrong: "ತಪ್ಪಾದವು", sProgress: "ಅಧ್ಯಾಯದ ಪ್ರಗತಿ",
      type: "ನಿಮ್ಮ ಉತ್ತರ ಬರೆಯಿರಿ", hMatch: "ಎಡಭಾಗದ ಪದವನ್ನು ಒತ್ತಿ, ನಂತರ ಬಲಭಾಗದ ಜೋಡಿಯನ್ನು ಒತ್ತಿ.", hOrder: "▲ ▼ ಬಳಸಿ ಸರಿಯಾದ ಕ್ರಮದಲ್ಲಿ ಇಡಿ.", hSpot: "ಚಿತ್ರದಲ್ಲಿ ಸರಿಯಾದ ಜಾಗವನ್ನು ಒತ್ತಿ." },
  };
  function quizLang(q) {
    const s = ((q && q.subject) || "").toLowerCase();
    if (q && q.lang && I18N[q.lang]) return q.lang;
    if (s.includes("hindi")) return "hi";
    if (s.includes("kannada")) return "kn";
    return "en";
  }
  const t = (k) => (I18N[quizLang(activeQuiz)] || I18N.en)[k] || I18N.en[k];
  function applyLang() {
    const lang = quizLang(activeQuiz);
    $("#view-quiz").lang = $("#view-results").lang = $("#view-setup").lang = lang === "en" ? "en" : lang;
    $("#btn-check").textContent = t("check");
    $("#btn-quit").textContent = t("quit");
    $("#btn-pause").textContent = t("pause");
    $("#btn-retry").textContent = t("again");
    document.querySelector(".results-title").textContent = t("done");
    document.querySelector(".review-h").textContent = t("review");
    // setup page
    const set = (sel, k) => { const n = document.querySelector(sel); if (n) n.textContent = t(k); };
    set('label[for="cfg-count"]', "sCount"); set('label[for="cfg-difficulty"]', "sDiff"); set('label[for="cfg-topic"]', "sTopic");
    set('label[for="cfg-shuffle"]', "sShuffle"); set('label[for="cfg-instant"]', "sInstant"); set('label[for="cfg-timer"]', "sTimer");
    set("#cfg-timer-min + .muted", "sMin"); set('#setup-form button[type="submit"]', "sStart"); set("#btn-challenge strong", "sChallenge");
    set("#history-box h3", "sHistory"); set("#btn-read-book", "sRead"); set('label[for="cfg-scope"]', "sScope");
    [["all", "sAll"], ["simple", "sSimple"], ["tough", "sTough"], ["tricky", "sTricky"]].forEach(([v, k]) => { const o = document.querySelector(`#cfg-difficulty option[value="${v}"]`); if (o) o.textContent = t(k); });
    const at = document.querySelector('#cfg-topic option[value="all"]'); if (at) at.textContent = t("sAllTopics");
  }

  function startSession(cfg) {
    buildSession(cfg);
    if (!session.questions.length) { alert("No questions match those filters."); return; }
    if (activeQuiz.id && session.pausable) clearPaused(activeQuiz.id);
    applyLang();
    const hud = $("#ch-hud");
    hud.classList.toggle("hidden", !cfg.challenge);
    if (cfg.challenge) hud.textContent = "❤️❤️❤️ · 🔥x0";
    document.body.classList.toggle("challenge", !!cfg.challenge);
    show("#view-quiz");
    startTimer();
    renderQuestion();
  }

  function startTimer() {
    const box = $("#q-timer");
    clearInterval(timerHandle);
    if (!session.timeLimit) { box.classList.add("hidden"); return; }
    box.classList.remove("hidden");
    const tick = () => {
      const left = session.timeLimit - Math.floor((Date.now() - session.startTime) / 1000);
      if (left <= 0) { box.textContent = "⏱ 0:00"; clearInterval(timerHandle); finish(); return; }
      const m = Math.floor(left / 60), s = left % 60;
      box.textContent = `⏱ ${m}:${String(s).padStart(2, "0")}`;
      box.classList.toggle("warn", left <= 10);
    };
    tick();
    timerHandle = setInterval(tick, 1000);
  }

  // ---------------- question interactions (one mount per kind) ----------------
  // Each mount builds its controls in `box` and returns { read() -> {right, picked, text} | null, reveal(res) }.
  let ui = null;
  const showEn = () => { try { return localStorage.getItem("raayan-quizz:show-en") !== "off"; } catch { return true; } };
  const optLabel = (q, i) => (q.isBool ? t(i === 0 ? "tTrue" : "tFalse") : q.options[i]);
  const enLine = (txt) => (txt && showEn() ? el("small", "en-line", txt) : null);
  const withEn = (node, txt) => { const e = enLine(txt); if (e) node.appendChild(e); return node; };
  const normTxt = (s) => {
    const base = String(s).toLowerCase().normalize("NFKC").replace(/[\s\u00a0]+/g, " ").trim();
    // forgive stray punctuation around a word, but keep it when the answer IS a punctuation mark ("।", "?")
    return base.replace(/^[\s.,!?'"“”‘’।]+|[\s.,!?'"“”‘’।]+$/g, "") || base;
  };
  function correctText(q) {
    if (q.kind === "match") return q.pairs.map((p) => `${p[0]} → ${p[1]}`).join("  ·  ");
    if (q.kind === "order") return q.items.join(" → ");
    if (q.kind === "fill") return q.accept[0] || "";
    if (q.kind === "hotspot") return q.target.label || "📍";
    return [...q.correct].map((i) => optLabel(q, i)).join(", ");
  }

  function mountChoice(q, box) {
    const isMulti = q.type === "multiple";
    box.classList.toggle("img-opts", !!q.optionImages);
    const enOpts = q.isBool ? (quizLang(activeQuiz) !== "en" ? ["True", "False"] : null) : q.en && q.en.options;
    q.order.forEach((optIdx) => {
      const row = el("label", "opt");
      const input = document.createElement("input");
      input.type = isMulti ? "checkbox" : "radio";
      input.name = "opt";
      input.value = optIdx;
      row.appendChild(input);
      if (q.optionImages && q.optionImages[optIdx]) {
        const im = document.createElement("img"); im.src = q.optionImages[optIdx]; im.alt = q.options[optIdx] || ""; im.className = "opt-img";
        row.appendChild(im);
      }
      row.appendChild(withEn(el("span", "opt-txt", optLabel(q, optIdx)), enOpts && enOpts[optIdx]));
      box.appendChild(row);
    });
    return {
      read() {
        const picked = [...box.querySelectorAll("input:checked")].map((i) => Number(i.value));
        if (!picked.length) return null;
        const right = picked.length === q.correct.size && picked.every((i) => q.correct.has(i));
        return { right, picked, text: picked.map((i) => optLabel(q, i)).join(", ") };
      },
      reveal(res) {
        box.querySelectorAll(".opt").forEach((row) => {
          const input = row.querySelector("input");
          const idx = Number(input.value);
          input.disabled = true;
          row.classList.add("locked");
          if (q.correct.has(idx)) row.classList.add("correct");
          else if (res.picked.includes(idx)) row.classList.add("wrong");
        });
      },
    };
  }

  function mountMatch(q, box) {
    const n = q.pairs.length;
    const links = new Array(n).fill(-1);          // left i -> right j
    let sel = 0, locked = false;
    const enP = q.en && Array.isArray(q.en.pairs) ? q.en.pairs.map(pairOf) : null;
    const L = el("div", "match-col"), R = el("div", "match-col");
    const lb = [], rb = [];
    const paint = () => {
      lb.forEach((b, i) => { b.classList.toggle("sel", !locked && i === sel); b.dataset.k = links[i] >= 0 ? i + 1 : ""; });
      rb.forEach((b) => { const i = links.indexOf(Number(b.dataset.j)); b.dataset.k = i >= 0 ? i + 1 : ""; });
    };
    q.pairs.forEach((p, i) => {
      const b = withEn(el("button", "match-item", p[0]), enP && enP[i] && enP[i][0]); b.type = "button";
      b.addEventListener("click", () => { if (locked) return; sel = i; sndClick(); paint(); });
      lb.push(b); L.appendChild(b);
    });
    q.order.forEach((j) => {
      const b = withEn(el("button", "match-item right", q.pairs[j][1]), enP && enP[j] && enP[j][1]); b.type = "button"; b.dataset.j = j;
      b.addEventListener("click", () => {
        if (locked) return;
        const prev = links.indexOf(j);
        if (prev >= 0) links[prev] = -1;
        if (sel < 0) { paint(); return; }
        links[sel] = j;
        sel = links.findIndex((v) => v < 0);       // jump to the next unpaired item
        sndClick(); paint();
      });
      rb.push(b); R.appendChild(b);
    });
    const wrap = el("div", "match"); wrap.append(L, R);
    box.append(wrap, el("p", "muted hint", t("hMatch")));
    paint();
    const ok = (i) => links[i] >= 0 && q.pairs[links[i]][1] === q.pairs[i][1];
    return {
      read() {
        if (links.some((v) => v < 0)) return null;
        return { right: links.every((_, i) => ok(i)), picked: links.slice(), text: links.map((j, i) => `${q.pairs[i][0]} → ${q.pairs[j][1]}`).join("  ·  ") };
      },
      reveal() {
        locked = true; paint();
        lb.forEach((b, i) => b.classList.add(ok(i) ? "correct" : "wrong"));
        rb.forEach((b) => { const i = links.indexOf(Number(b.dataset.j)); b.classList.add(i >= 0 && ok(i) ? "correct" : "wrong"); });
      },
    };
  }

  function mountOrder(q, box) {
    let cur = q.order.slice(), locked = false;
    const enI = q.en && Array.isArray(q.en.items) ? q.en.items : null;
    const list = el("div", "order-list");
    const paint = () => {
      list.innerHTML = "";
      cur.forEach((it, pos) => {
        const row = el("div", "order-row");
        row.appendChild(el("span", "order-n", String(pos + 1)));
        row.appendChild(withEn(el("span", "order-txt", q.items[it]), enI && enI[it]));
        const mk = (label, d) => {
          const b = el("button", "order-btn", label); b.type = "button";
          b.disabled = locked || pos + d < 0 || pos + d >= cur.length;
          b.addEventListener("click", () => { [cur[pos], cur[pos + d]] = [cur[pos + d], cur[pos]]; sndClick(); paint(); });
          return b;
        };
        row.append(mk("▲", -1), mk("▼", 1));
        if (locked) row.classList.add(q.items[it] === q.items[pos] ? "correct" : "wrong");
        list.appendChild(row);
      });
    };
    paint();
    box.append(list, el("p", "muted hint", t("hOrder")));
    return {
      read: () => ({ right: cur.every((it, pos) => q.items[it] === q.items[pos]), picked: cur.slice(), text: cur.map((it) => q.items[it]).join(" → ") }),
      reveal() { locked = true; paint(); },
    };
  }

  function mountFill(q, box) {
    let val = "", locked = false, input = null;
    const blank = document.querySelector("#q-text .blank");
    const show = () => { if (blank) blank.textContent = val || "\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0"; };
    const bank = el("div", "fill-bank");
    if (q.options.length) {
      const enO = q.en && q.en.options;
      q.order.forEach((i) => {
        const b = withEn(el("button", "fill-chip", q.options[i]), enO && enO[i]); b.type = "button"; b.dataset.i = i;
        b.addEventListener("click", () => {
          if (locked) return;
          val = q.options[i]; sndClick(); show();
          bank.querySelectorAll(".fill-chip").forEach((x) => x.classList.toggle("on", x === b));
        });
        bank.appendChild(b);
      });
      box.appendChild(bank);
    } else {
      input = document.createElement("input");
      input.type = "text"; input.className = "fill-input"; input.autocomplete = "off"; input.autocapitalize = "off"; input.spellcheck = false;
      input.placeholder = t("type");
      input.addEventListener("input", () => { val = input.value; show(); });
      box.appendChild(input);
    }
    const good = (v) => q.accept.some((a) => normTxt(a) === normTxt(v));
    return {
      read() { return normTxt(val) ? { right: good(val), picked: [val], text: val } : null; },
      reveal(res) {
        locked = true;
        if (input) input.disabled = true;
        if (blank) blank.classList.add(res.right ? "correct" : "wrong");
        bank.querySelectorAll(".fill-chip").forEach((b) => {
          const v = q.options[Number(b.dataset.i)];
          if (good(v)) b.classList.add("correct"); else if (b.classList.contains("on")) b.classList.add("wrong");
        });
      },
    };
  }

  function mountHotspot(q, box) {
    const wrap = el("div", "hotspot");
    const img = document.createElement("img"); img.src = q.image; img.alt = q.imageAlt || ""; img.draggable = false;
    const pin = el("span", "hs-pin hidden", "📍"), ring = el("span", "hs-ring hidden");
    wrap.append(img, pin, ring);
    box.append(wrap, el("p", "muted hint", t("hSpot")));
    let pt = null, locked = false;
    wrap.addEventListener("click", (e) => {
      if (locked) return;
      const r = img.getBoundingClientRect();
      pt = { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100, ar: r.height / r.width };
      pin.style.left = `${pt.x}%`; pin.style.top = `${pt.y}%`; pin.classList.remove("hidden");
    });
    const T = q.target;
    return {
      read() {
        if (!pt) return null;
        const right = Math.hypot(pt.x - T.x, (pt.y - T.y) * pt.ar) <= (T.r || 10);   // r is % of image width
        return { right, picked: [Math.round(pt.x), Math.round(pt.y)], text: right ? "📍 ✓" : "📍 ✗" };
      },
      reveal(res) {
        locked = true;
        ring.style.left = `${T.x}%`; ring.style.top = `${T.y}%`; ring.style.width = `${(T.r || 10) * 2}%`;
        ring.classList.remove("hidden"); ring.classList.add(res.right ? "ok" : "miss");
      },
    };
  }
  const MOUNTS = { choice: mountChoice, match: mountMatch, order: mountOrder, fill: mountFill, hotspot: mountHotspot };

  function renderQuestion() {
    const q = session.questions[session.idx];
    const n = session.questions.length;
    $("#progress-bar").style.width = `${(session.idx / n) * 100}%`;
    $("#q-counter").textContent = `${session.idx + 1} / ${n}`;
    $("#q-score").textContent = `⭐ ${session.score}`;

    const dtag = $("#q-difficulty");
    dtag.textContent = q.difficulty;
    dtag.dataset.d = q.difficulty;
    const ttag = $("#q-topic");
    ttag.textContent = q.topic || "";
    ttag.classList.toggle("hidden", !q.topic);
    const hasEn = !!q.en || (q.isBool && quizLang(activeQuiz) !== "en");
    const enBtn = $("#btn-en");
    enBtn.classList.toggle("hidden", !hasEn);
    enBtn.setAttribute("aria-pressed", String(showEn()));

    // question text (a fill question shows its blank inline)
    const qt = $("#q-text");
    qt.innerHTML = "";
    if (q.kind === "fill") {
      const parts = q.question.split(/_{2,}/);
      qt.appendChild(document.createTextNode(parts[0]));
      qt.appendChild(el("span", "blank", "\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0"));
      qt.appendChild(document.createTextNode(parts.slice(1).join(" ___ ")));
    } else qt.textContent = q.question;
    const qen = $("#q-en");
    qen.textContent = q.en && q.en.question && showEn() ? q.en.question : "";
    qen.classList.toggle("hidden", !qen.textContent);

    let qi = $("#q-img");
    if (q.image && q.kind !== "hotspot") {
      if (!qi) { qi = document.createElement("img"); qi.id = "q-img"; qi.className = "q-img"; qen.after(qi); }
      qi.src = q.image; qi.alt = q.imageAlt || ""; qi.classList.remove("hidden");
    } else if (qi) qi.classList.add("hidden");

    const opts = $("#q-options");
    opts.innerHTML = "";
    opts.className = `options kind-${q.kind}`;
    ui = (MOUNTS[q.kind] || mountChoice)(q, opts);

    const fb = $("#q-feedback");
    fb.className = "feedback hidden";
    fb.innerHTML = "";
    $("#btn-check").classList.remove("hidden");
    $("#btn-check").disabled = false;
    $("#btn-next").classList.add("hidden");
    $("#btn-next").textContent = session.idx === n - 1 ? t("finish") : t("next");
    $("#btn-pause").classList.toggle("hidden", !session.pausable);
    const bet = $("#btn-bet");
    bet.classList.toggle("hidden", !!session.cfg.challenge);
    bet.setAttribute("aria-pressed", "false");
    bet.textContent = "🤔 Not sure";
    bet.disabled = false;
    paintCombo();
    mascot("start");
    RQ.hooks.onQuestion.forEach((fn) => { try { fn(q, session); } catch (e) { console.error(e); } });
  }

  function paintCombo() {
    const c = $("#q-combo");
    c.classList.toggle("hidden", session.combo < 2);
    c.textContent = session.fever ? `🔥 FEVER x${session.combo} · 2× XP` : `🔥 x${session.combo}`;
    document.body.classList.toggle("fever", !!session.fever);
  }

  function checkAnswer() {
    const q = session.questions[session.idx];
    if (session.answers[session.idx]) return;
    const res = ui && ui.read();
    if (!res) return;

    const isRight = res.right;
    const sure = $("#btn-bet").getAttribute("aria-pressed") === "true";
    session.answers[session.idx] = { picked: res.picked, right: isRight, text: res.text, sure };
    if (isRight) session.score += 1;
    session.sure = sure;                                   // read by the XP hook (2× if right, small penalty if wrong)
    session.combo = isRight ? session.combo + 1 : 0;
    session.bestCombo = Math.max(session.bestCombo | 0, session.combo);
    const wasFever = session.fever;
    session.fever = session.combo >= 5;
    if (session.fever && !wasFever) { progress.fevers = (progress.fevers | 0) + 1; burstConfetti(140, 0.5); sndWin(); }
    if (sure) { if (isRight) progress.sureRight = (progress.sureRight | 0) + 1; else progress.sureWrong = (progress.sureWrong | 0) + 1; }
    $("#btn-bet").disabled = true;

    ui.reveal(res);
    markQuestion(q, isRight);

    const fb = $("#q-feedback");
    fb.className = `feedback ${isRight ? "right" : "wrong"}`;
    fb.innerHTML = "";
    fb.appendChild(el("span", "verdict", isRight ? t("right") : t("wrong")));
    if (session.cfg.instant || !isRight) {
      if (!isRight) fb.appendChild(el("div", null, `${t("correctIs")} ${correctText(q)}`));
      if (q.explanation) fb.appendChild(withEn(el("div", "rexp", q.explanation), q.en && q.en.explanation));
    }
    fb.classList.remove("hidden");

    if (isRight) { sndRight(); mascot("right"); burstConfetti(70); }
    else { sndWrong(); mascot("wrong"); }
    RQ.hooks.onAnswer.forEach((fn) => { try { fn(q, isRight, session); } catch (e) { console.error(e); } });
    paintCombo();

    $("#q-score").textContent = `⭐ ${session.score}`;
    $("#btn-check").classList.add("hidden");
    $("#btn-next").classList.remove("hidden");
    savePaused(); // autosave so closing the tab never loses an all-questions run
  }

  function pauseSession() {
    if (!session || !session.pausable) return;
    clearInterval(timerHandle);
    savePaused();
    sndClick();
    openSetup();
  }

  function nextQuestion() {
    if (!session.over && session.idx < session.questions.length - 1) {
      session.idx += 1;
      renderQuestion();
    } else {
      finish();
    }
  }

  function finish() {
    clearInterval(timerHandle);
    document.body.classList.remove("challenge", "fever", "boss");
    if (activeQuiz && activeQuiz.id && session.pausable) clearPaused(activeQuiz.id);
    const total = session.questions.length;
    const answered = session.answers.filter(Boolean).length;
    const pct = Math.round((session.score / total) * 100);
    const timeSec = Math.floor((Date.now() - session.startTime) / 1000);

    $("#res-score").textContent = session.score;
    $("#res-total").textContent = total;
    $("#res-pct").textContent = `${pct}%`;
    const msgs = pct >= 90 ? t("m90") : pct >= 70 ? t("m70")
      : pct >= 50 ? t("m50") : t("m0");
    $("#res-msg").textContent = msgs;
    const badge = pct >= 90 ? "🏆" : pct >= 70 ? "🌟" : pct >= 50 ? "👍" : "🌱";
    const badgeEl = document.getElementById("res-badge");
    if (badgeEl) badgeEl.textContent = badge;
    const meta = $("#res-meta");
    meta.innerHTML = "";
    meta.appendChild(el("span", null, `${t("answered")} ${answered}/${total}`));
    meta.appendChild(el("span", null, `${t("time")} ${Math.floor(timeSec / 60)}m ${timeSec % 60}s`));
    meta.appendChild(el("span", null, session.cfg.label || (session.cfg.challenge ? "⚡ Challenge" : session.cfg.fixMode ? "🩹 Fix my mistakes" : session.cfg.difficulty === "all" ? "All levels" : session.cfg.difficulty)));
    if (session.bestCombo >= 3) meta.appendChild(el("span", null, `🔥 best combo x${session.bestCombo}`));
    $("#res-extra").innerHTML = "";

    let earnedAwards = [];
    if (!session.cfg.noRecord) {
      saveHistory(activeQuiz.id, {
        score: session.score, total, pct, date: Date.now(), timeSec
      });
      earnedAwards = recordResult();
    } else if (session.cfg.countTotals) {
      // mixed / boss / friend sessions: no best score or history, but the answers still count
      progress.totalCorrect += session.answers.filter((a) => a && a.right).length;
      progress.totalAnswered += answered;
      saveProgress();
    }
    RQ.hooks.onFinish.forEach((fn) => { try { fn(session, activeQuiz, pct); } catch (e) { console.error(e); } });
    earnedAwards.push(...syncAwards()); // modules may have just qualified new awards

    if (pct >= 70) { sndWin(); burstConfetti(160, 0.5); setTimeout(() => burstConfetti(120, 0.3), 250); setTimeout(() => burstConfetti(120, 0.7), 450); }
    else if (pct >= 50) { burstConfetti(80, 0.5); }

    renderReview();
    show("#view-results");
    if (earnedAwards.length) setTimeout(() => celebrateAwards(earnedAwards), 900);
  }

  function renderReview() {
    const list = $("#review-list");
    list.innerHTML = "";
    session.questions.forEach((q, i) => {
      const ans = session.answers[i];
      const right = ans && ans.right;
      const item = el("div", `review-item ${right ? "right-item" : "wrong-item"}`);
      item.appendChild(withEn(el("div", "rq", `${i + 1}. ${q.question}`), q.en && q.en.question));
      if (q.image) { const im = document.createElement("img"); im.src = q.image; im.alt = q.imageAlt || ""; im.className = "q-img small"; item.appendChild(im); }
      const yourText = !ans ? t("skipped")
        : ans.text != null ? ans.text
        : q.kind === "choice" && Array.isArray(ans.picked) ? ans.picked.map((k) => optLabel(q, k)).join(", ") : "";
      const yr = el("div", `ra ${right ? "good" : "bad"}`, `${t("your")} ${yourText}${ans && ans.sure ? " 😎" : ""}`);
      item.appendChild(yr);
      if (!right) item.appendChild(el("div", "ra good", `${t("corr")} ${correctText(q)}`));
      if (q.explanation) item.appendChild(withEn(el("div", "rexp", q.explanation), q.en && q.en.explanation));
      list.appendChild(item);
    });
  }

  // ---------------- wiring ----------------
  function readConfig() {
    return {
      count: Number($("#cfg-count").value),
      scope: $("#cfg-scope").value || "all",
      difficulty: $("#cfg-difficulty").value,
      topic: $("#cfg-topic").value,
      shuffle: $("#cfg-shuffle").checked,
      instant: $("#cfg-instant").checked,
      timer: $("#cfg-timer").checked,
      timerMin: Number($("#cfg-timer-min").value) || 10
    };
  }

  // ---------------- Load dialog: sample JSON, upload quiz JSON, upload PDF book ----------------
  const SAMPLE_QUIZ = {
    _readme: "Raayan Quizz sample. Keep schemaVersion=1. Types: single (answer = option INDEX, 0-based), multiple (answer = array of indexes), boolean (answer = true/false), match (pairs), fill (___ in the question + answer text), order (items in the correct order), hotspot (image + target). Optional 'en' gives an English helper line for Hindi/Kannada questions. Optional 'cards' are warm-up flashcards. Fields starting with _ are ignored. Full schema: schema/quiz.schema.json",
    schemaVersion: 1,
    id: "my-first-quiz",
    title: "My First Quiz",
    subject: "General Knowledge",
    grade: 4,
    chapter: "1. Planets and Water",
    topic: "Full Chapter",
    description: "A tiny example showing every question type.",
    tags: ["sample"],
    questions: [
      { id: "q1", type: "single", difficulty: "simple", topic: "Planets", question: "Which planet is known as the Red Planet?",
        options: ["Venus", "Mars", "Jupiter", "Saturn"], answer: 1,
        explanation: "Mars looks red because of iron-oxide (rust) on its surface.", source: "page 3" },
      { id: "q2", type: "boolean", difficulty: "simple", topic: "Planets", question: "The Sun is a star.", answer: true,
        explanation: "The Sun is the star at the centre of our solar system." },
      { id: "q3", type: "multiple", difficulty: "tough", topic: "Numbers", question: "Select all even numbers.",
        options: ["3", "4", "7", "10"], answer: [1, 3],
        explanation: "4 and 10 are even (divisible by 2); 3 and 7 are odd." },
      { id: "q4", type: "single", difficulty: "tricky", topic: "Water", question: "Which picture shows ice?",
        image: "https://upload.wikimedia.org/wikipedia/commons/thumb/4/4f/Iceberg_in_the_Arctic_with_its_underside_exposed.jpg/320px-Iceberg_in_the_Arctic_with_its_underside_exposed.jpg",
        imageAlt: "An iceberg", options: ["Steam", "Ice", "Rain", "Dew"], answer: 1,
        explanation: "Optional 'image' shows a picture under the question; 'optionImages' can give one picture per option." },
      { id: "q5", type: "match", difficulty: "simple", topic: "Animals", question: "Match each animal to its home.",
        pairs: [["Lion", "Den"], ["Bird", "Nest"], ["Bee", "Hive"], ["Horse", "Stable"]],
        explanation: "'match' has 3-6 pairs: [left, right]. The right column is shuffled for the player." },
      { id: "q6", type: "fill", difficulty: "simple", topic: "Water", question: "Water boils at ___ °C.",
        options: ["0", "50", "100", "150"], answer: "100",
        explanation: "'fill' puts ___ in the question. 'answer' is the text (or a list of accepted texts). 'options' is an optional word bank; without it the player types." },
      { id: "q7", type: "order", difficulty: "tough", topic: "Life cycles", question: "Put the butterfly's life cycle in order.",
        items: ["Egg", "Caterpillar", "Pupa", "Butterfly"],
        explanation: "'order' lists 3-6 items in the CORRECT order; the app shuffles them." },
      { id: "q8", type: "hotspot", difficulty: "simple", topic: "Pictures", question: "Tap the owl's left eye.",
        image: "favicon.svg", target: { x: 37.5, y: 52, r: 14 },
        explanation: "'hotspot' needs an image and a target: x/y are % from the left/top, r is the radius in % of the image width." },
      { id: "q9", type: "single", difficulty: "simple", topic: "Hindi", question: "सूरज किस दिशा में उगता है?",
        options: ["पूर्व", "पश्चिम", "उत्तर", "दक्षिण"], answer: 0, explanation: "सूरज पूर्व में उगता है।",
        en: { question: "In which direction does the Sun rise?", options: ["East", "West", "North", "South"], explanation: "The Sun rises in the east." } },
    ],
    cards: [
      { front: "Red Planet", back: "Mars — it looks red because of rusty iron dust." },
      { front: "Even number", back: "A number you can share equally between two, like 4 or 10." },
    ],
  };
  function quickValidate(d) {
    const e = [];
    if (!d || typeof d !== "object") return ["not a JSON object"];
    if (d.schemaVersion !== 1) e.push("schemaVersion must be 1");
    if (!/^[a-z0-9][a-z0-9-]*$/.test(String(d.id || ""))) e.push("id must be lowercase-kebab, e.g. my-first-quiz");
    if (!d.title) e.push("title is required");
    if (!Array.isArray(d.questions) || !d.questions.length) return e.concat("questions must be a non-empty array");
    d.questions.slice(0, 500).forEach((q, i) => {
      const tag = `Q${i + 1}`;
      if (!["single", "multiple", "boolean", "match", "fill", "order", "hotspot"].includes(q.type)) e.push(`${tag}: type must be single | multiple | boolean | match | fill | order | hotspot`);
      if (!q.question) e.push(`${tag}: missing question`);
      if (!q.explanation) e.push(`${tag}: missing explanation`);
      if (q.type === "boolean") { if (typeof q.answer !== "boolean") e.push(`${tag}: boolean answer must be true/false`); }
      else if (q.type === "match") { if (!Array.isArray(q.pairs) || q.pairs.length < 2) e.push(`${tag}: match needs 'pairs' with 2+ [left, right] items`); }
      else if (q.type === "order") { if (!Array.isArray(q.items) || q.items.length < 2) e.push(`${tag}: order needs 'items' (2+ in the correct order)`); }
      else if (q.type === "fill") {
        if (!/_{2,}/.test(q.question || "")) e.push(`${tag}: fill question needs a ___ blank`);
        if (q.answer == null || q.answer === "") e.push(`${tag}: fill needs an 'answer' text`);
      }
      else if (q.type === "hotspot") { if (!q.image || !q.target || typeof q.target.x !== "number") e.push(`${tag}: hotspot needs 'image' and 'target' {x, y, r}`); }
      else {
        if (!Array.isArray(q.options) || q.options.length < 2) e.push(`${tag}: options needs 2+ items`);
        const idx = Array.isArray(q.answer) ? q.answer : [q.answer];
        if (q.type === "single" && idx.length !== 1) e.push(`${tag}: single needs one answer index`);
        idx.forEach((a) => { if (!Number.isInteger(a) || a < 0 || a >= (q.options || []).length) e.push(`${tag}: answer index ${a} out of range`); });
      }
    });
    return e;
  }
  function downloadJson(obj, name) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function openLoad() {
    $("#load-dlg").classList.remove("hidden");
    const list = $("#load-mine");
    list.innerHTML = "";
    if (!window.RQStore) { list.appendChild(el("p", "muted", "This browser can't store uploads (no IndexedDB) — you can still play a quiz once.")); return; }
    const [qs, bs, usage] = await Promise.all([RQStore.all("quizzes"), RQStore.all("books"), RQStore.usage()]);
    if (!qs.length && !bs.length) list.appendChild(el("p", "muted", "Nothing uploaded yet."));
    qs.forEach((q) => list.appendChild(mineRow("📝", `${q.title} · ${q.count} Qs`, async () => { await RQStore.del("quizzes", q.id); await refreshIndex(); openLoad(); })));
    bs.forEach((b) => list.appendChild(mineRow("📕", `${b.title} · ${b.pages} pages · ${(b.size / 1048576).toFixed(1)} MB`, async () => { await RQStore.del("books", b.id); if (RQ.books) await RQ.books.reload(); openLoad(); })));
    if (usage && usage.quota) list.appendChild(el("p", "muted small", `Device storage used by this app: ${(usage.used / 1048576).toFixed(1)} MB of ~${Math.round(usage.quota / 1048576)} MB available.`));
  }
  function mineRow(ico, txt, onDel) {
    const row = el("div", "mine-row");
    row.appendChild(el("span", null, `${ico} ${txt}`));
    const d = el("button", "link-inline", "remove"); d.addEventListener("click", () => { if (confirm("Remove from this device?")) onDel(); });
    row.appendChild(d);
    return row;
  }
  function closeLoad() { $("#load-dlg").classList.add("hidden"); }
  // one entry point for any quiz the user brings (file, pasted JSON/CSV, share link)
  async function acceptQuiz(raw, { save = true } = {}) {
    const errs = quickValidate(raw);
    if (errs.length) { alert("This quiz has problems:\n• " + errs.slice(0, 6).join("\n• ") + "\n\nDownload the sample from the Load dialog to see the expected shape."); return false; }
    if (save && window.RQStore) {
      try {
        await RQStore.put("quizzes", { id: raw.id, title: raw.title, subject: raw.subject, chapter: raw.chapter, topic: raw.topic,
          grade: raw.grade, board: raw.board, count: raw.questions.length, quiz: raw, addedAt: Date.now() });
        await refreshIndex();
      } catch { /* storage unavailable: still playable once */ }
    }
    closeLoad();
    activeQuiz = normalizeQuiz(raw);
    openSetup();
    return true;
  }
  async function onPdfUpload(e) {
    e.preventDefault();
    const file = $("#pdf-file").files[0];
    if (!file) return;
    if (!window.RQStore) { alert("This browser can't store files."); return; }
    if (file.size > 60 * 1048576) { alert("Please keep PDFs under 60 MB."); return; }
    const btn = $("#pdf-submit"); btn.disabled = true; btn.textContent = "Adding…";
    try {
      const buf = await file.arrayBuffer();
      let pages = 0;
      if (window.pdfjsLib) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
        const doc = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise; pages = doc.numPages; doc.destroy();
      }
      const title = $("#pdf-title").value.trim() || file.name.replace(/\.pdf$/i, "");
      const id = `mybook-${Date.now().toString(36)}`;
      await RQStore.put("books", { id, title, subject: $("#pdf-subject").value.trim() || "My Books", grade: Number($("#pdf-grade").value) || null,
        pages, size: file.size, blob: new Blob([buf], { type: "application/pdf" }), addedAt: Date.now() });
      if (RQ.books) await RQ.books.reload();
      $("#load-pdf-form").reset();
      closeLoad();
      navTo("books");
    } catch (err) { alert("Could not add this PDF: " + err.message); }
    btn.disabled = false; btn.textContent = "📕 Add to my bookshelf";
  }

  function bind() {
    function navTo(target) {
      if (target === "home") { renderHome(); show("#view-home"); }
      else if (target === "awards") { renderAwards(); show("#view-awards"); }
      else if (target === "about") { renderAbout(); show("#view-about"); }
      else if (RQ.views[target]) { RQ.views[target](); }
      else show(`#view-${target}`);
    }
    RQ.navTo = navTo;
    navToRef = navTo;
    document.querySelectorAll("[data-nav]").forEach((b) =>
      b.addEventListener("click", () => navTo(b.dataset.nav)));

    const subjBack = document.getElementById("subject-back");
    if (subjBack) subjBack.addEventListener("click", () => (currentCat ? openCategory(currentCat) : navTo("home")));

    const resetBtn = document.getElementById("btn-reset-progress");
    if (resetBtn) resetBtn.addEventListener("click", () => {
      if (!confirm("Reset all your trophies, stamps and best scores on this device? This can't be undone.")) return;
      progress = normalizeProgress({});
      saveProgress();
      renderAwards();
    });

    const soundBtn = document.getElementById("btn-sound");
    if (soundBtn) {
      soundBtn.textContent = soundOn ? "🔊" : "🔇";
      soundBtn.setAttribute("aria-pressed", String(soundOn));
      soundBtn.addEventListener("click", () => {
        soundOn = !soundOn;
        soundBtn.textContent = soundOn ? "🔊" : "🔇";
        soundBtn.setAttribute("aria-pressed", String(soundOn));
        try { localStorage.setItem("raayan-quizz:sound", soundOn ? "on" : "off"); } catch {}
        if (soundOn) sndClick();
      });
    }

    $("#setup-form").addEventListener("submit", (e) => {
      e.preventDefault();
      startSession(readConfig());
    });
    $("#btn-check").addEventListener("click", checkAnswer);
    $("#btn-next").addEventListener("click", nextQuestion);
    $("#btn-bet").addEventListener("click", (e) => {
      const on = e.currentTarget.getAttribute("aria-pressed") !== "true";
      e.currentTarget.setAttribute("aria-pressed", String(on));
      e.currentTarget.textContent = on ? "😎 Sure! 2× XP" : "🤔 Not sure";
      sndClick();
    });
    $("#btn-en").addEventListener("click", () => {
      try { localStorage.setItem("raayan-quizz:show-en", showEn() ? "off" : "on"); } catch {}
      if (session && !session.answers[session.idx]) renderQuestion();
      else $("#btn-en").setAttribute("aria-pressed", String(showEn()));
    });
    $("#btn-pause").addEventListener("click", pauseSession);
    $("#btn-quit").addEventListener("click", () => {
      if (session && session.pausable) { pauseSession(); return; } // never lose an all-questions run
      const answered = session ? session.answers.filter(Boolean).length : 0;
      if (answered && !confirm("Quit this quiz? Your answers so far won't be saved.")) return;
      clearInterval(timerHandle); show("#view-home");
    });
    $("#btn-retry").addEventListener("click", () => { if (activeQuiz && activeQuiz.fixMode) navTo("home"); else openSetup(); });
    $("#btn-resume").addEventListener("click", () => {
      const st = activeQuiz && loadPaused(activeQuiz.id);
      if (st) resumeSession(st);
    });
    $("#btn-discard").addEventListener("click", () => {
      if (!confirm("Throw away the paused attempt and start over?")) return;
      clearPaused(activeQuiz.id);
      renderResumeBox(activeQuiz.id);
    });
    // also persist when the page is closed/backgrounded mid-run
    window.addEventListener("pagehide", () => { if (session && session.pausable && !$("#view-quiz").classList.contains("hidden")) savePaused(); });

    $("#file-input").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try { acceptQuiz(JSON.parse(reader.result), { save: $("#load-save").checked }); }
        catch (err) { alert("Invalid quiz JSON: " + err.message); }
      };
      reader.readAsText(file);
      e.target.value = "";
    });
    $("#btn-load").addEventListener("click", openLoad);
    $("#load-close").addEventListener("click", closeLoad);
    $("#load-dlg").addEventListener("click", (e) => { if (e.target === $("#load-dlg")) closeLoad(); });
    $("#load-sample").addEventListener("click", () => downloadJson(SAMPLE_QUIZ, "sample-quiz.json"));
    $("#load-pdf-form").addEventListener("submit", onPdfUpload);

    $("#try-demo").addEventListener("click", () => {
      activeQuiz = normalizeQuiz(DEMO);
      openSetup();
    });

    // keyboard: Enter = check/next
    document.addEventListener("keydown", (e) => {
      if ($("#view-quiz").classList.contains("hidden")) return;
      if (e.key === "Enter") {
        if (!$("#btn-check").classList.contains("hidden")) checkAnswer();
        else if (!$("#btn-next").classList.contains("hidden")) nextQuestion();
      }
    });
  }

  bind();
  const fv = document.getElementById("foot-version");
  if (fv) fv.textContent = APP_VERSION;

  // ---------------- shared namespace for add-on modules (reader, game, practice) ----------------
  Object.assign(RQ, {
    APP_VERSION, $, el, show, shuffle,
    saveProgress, normalizeProgress, AWARDS, syncAwards, celebrateAwards,
    burstConfetti, sndRight, sndWrong, sndWin, sndClick,
    categoryOf, categoryList, subjectIcon, isDemoMeta, chapterNum, playableQuizzes, shelfOk, chosenShelves,
    fetchQuiz, normalizeQuiz, openSetup, startSession, renderHome, finish,
    loadHistory, refreshIndex, qStats, loadQP, mulberry32, correctText, quickValidate, downloadJson,
    openCategory, openSubject, readConfig, quizLang, acceptQuiz, SAMPLE_QUIZ,
  });
  // live state must be real accessors (Object.assign would snapshot getter values)
  Object.defineProperties(RQ, {
    progress: { get: () => progress, set: (p) => { progress = normalizeProgress(p); } },
    quizIndex: { get: () => quizIndex },
    activeQuiz: { get: () => activeQuiz, set: (q) => { activeQuiz = q; } },
    session: { get: () => session },
  });
  RQ.ready = loadIndex();

  // PWA: installable + offline for anything already opened (see sw.js)
  if ("serviceWorker" in navigator && location.protocol.startsWith("http") && !RQ.isNative) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
  // Android hardware back: close overlays / go up a level instead of quitting
  const CapApp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (RQ.isNative && CapApp && CapApp.addListener) {
    CapApp.addListener("backButton", () => {
      const open = (sel) => { const n = document.querySelector(sel); return n && !n.classList.contains("hidden"); };
      if (open("#rd-zoomed")) { document.getElementById("rz-close").click(); return; }
      if (open("#reader")) { document.getElementById("rd-close").click(); return; }
      const words = document.querySelector(".words-panel"); if (words && RQ.fun) { RQ.fun.closeWords(); return; }
      const dlg = document.querySelector(".pdlg:not(#load-dlg)"); if (dlg) { dlg.remove(); return; }
      if (open("#load-dlg")) { document.getElementById("load-close").click(); return; }
      if (open("#view-quiz")) { document.getElementById("btn-quit").click(); return; }
      if (open("#view-cards") || open("#view-memory")) { openSetup(); return; }
      if (open("#view-setup")) { if (currentCat && currentSubject) openSubject(currentCat, currentSubject); else navTo("home"); return; }
      if (open("#view-subject")) { openCategory(currentCat); return; }
      if (!open("#view-home")) { navTo("home"); return; }
      CapApp.exitApp();
    });
  }
})();

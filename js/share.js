/* Raayan Quizz — zero-backend sharing: friend codes (same code = same 10 questions), share links
 * (#c=<quiz>.<code>, or a small quiz packed into #quiz=…), the score "brag card" picture, and
 * pasting a quiz as JSON or spreadsheet rows. */
(() => {
  "use strict";
  const RQ = window.RQ;
  const { $, el } = RQ;
  const LZ = window.LZString;
  const MAX_LINK = 6000;
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const toast = (h, b) => { if (RQ.game) RQ.game.toast(h, b); };
  const plug = (n) => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[n]) || null;
  const siteBase = () => (RQ.isNative ? RQ.CONFIG.booksRemote : location.origin + location.pathname);
  const kebab = (s) => /^[a-z0-9][a-z0-9-]*$/.test(String(s || ""));
  const newId = (title) => `my-${String(title || "quiz").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "quiz"}-${Date.now().toString(36)}`;

  async function shareText(text, title) {
    try {
      if (RQ.isNative && plug("Share")) { await plug("Share").share({ title, text }); return; }
      if (navigator.share) { await navigator.share({ title, text }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(text); toast("📋 Copied!", "Paste it in WhatsApp or a message."); }
    catch { window.prompt("Copy this and send it to your friend:", text); }
  }

  // ---------------- friend codes ----------------
  const newCode = () => String(1000 + Math.floor(Math.random() * 9000));
  function playSeed(q, code) {
    RQ.activeQuiz = q;
    RQ.startSession({ difficulty: "all", topic: "all", shuffle: true, instant: true, timer: false, timerMin: 10,
      count: Math.min(10, q.questions.length), seed: hash(`${q.id}:${code}`), friend: code,
      noRecord: true, countTotals: true, label: `🤝 Friend code ${code}` });
  }
  // back to the JSON shape a quiz file uses (the running quiz is normalised)
  function toRaw(x) {
    const o = { id: x.id, type: x.isBool ? "boolean" : x.kind === "choice" ? x.type : x.kind, difficulty: x.difficulty, question: x.question, explanation: x.explanation || "—" };
    if (x.topic) o.topic = x.topic;
    if (x.isBool) o.answer = x.correct.has(0);
    else if (x.kind === "choice") { o.options = x.options; o.answer = x.type === "multiple" ? [...x.correct] : [...x.correct][0]; }
    else if (x.kind === "match") o.pairs = x.pairs;
    else if (x.kind === "order") o.items = x.items;
    else if (x.kind === "fill") { o.answer = x.accept.length > 1 ? x.accept : x.accept[0]; if (x.options.length) o.options = x.options; }
    else if (x.kind === "hotspot") o.target = x.target;
    if (x.image && /^https?:/.test(x.image)) o.image = x.image;
    if (x.en) o.en = x.en;
    return o;
  }
  // library chapters travel as a tiny reference; the kid's own quizzes are packed into the link itself
  function linkFor(q, code) {
    const meta = ((RQ.quizIndex && RQ.quizIndex.quizzes) || []).find((m) => m.id === q.id && !m.local);
    if (meta) return `${siteBase()}#c=${encodeURIComponent(q.id)}.${code}`;
    const rng = RQ.mulberry32(hash(`${q.id}:${code}`));
    const picked = RQ.shuffle(q.questions.filter((x) => x.kind !== "hotspot" || /^https?:/.test(x.image)), rng).slice(0, 10).map(toRaw);
    let link = "";
    for (let n = picked.length; n >= 1; n--) {
      const raw = { schemaVersion: 1, id: kebab(q.id) ? q.id : "shared-quiz", title: q.title || "Shared quiz", subject: q.subject || "My Quizzes", questions: picked.slice(0, n) };
      if (q.grade != null) raw.grade = q.grade;
      link = `${siteBase()}#quiz=${LZ.compressToEncodedURIComponent(JSON.stringify(raw))}`;
      if (link.length <= MAX_LINK) break;
    }
    return link;
  }
  function friendDialog() {
    const q = RQ.activeQuiz;
    if (!q || !q.id) return;
    let code = newCode();
    const { card, close } = RQ.dialog("friend-dlg", "🤝 Play with a friend");
    card.appendChild(el("p", "muted", "Same code = the exact same 10 questions on both phones. Play, then compare your scores!"));
    const big = el("div", "seed-code", code);
    const r1 = el("div", "results-actions");
    const again = el("button", "ghost-btn", "🎲 New code");
    again.addEventListener("click", () => { code = newCode(); big.textContent = code; RQ.sndClick(); });
    const send = el("button", "ghost-btn", "📤 Send to friend");
    send.addEventListener("click", () => shareText(`Let's play “${q.title}” on Raayan Quizz with the same questions! Open this and play: ${linkFor(q, code)}  (friend code ${code})`, "Raayan Quizz challenge"));
    const go = el("button", "primary", "▶ Play this code");
    go.addEventListener("click", () => { close(); playSeed(q, code); });
    r1.append(again, send, go);
    const r2 = el("div", "load-row friend-join");
    const inp = el("input", "seed-in"); inp.type = "text"; inp.inputMode = "numeric"; inp.maxLength = 4; inp.placeholder = "0000"; inp.setAttribute("aria-label", "Friend code");
    const join = el("button", "primary", "▶ Join");
    const tryJoin = () => {
      const c = inp.value.trim();
      if (!/^\d{4}$/.test(c)) { inp.focus(); return; }
      close(); playSeed(q, c);
    };
    join.addEventListener("click", tryJoin);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") tryJoin(); });
    r2.append(el("strong", null, "Got a code?"), inp, join);
    const cl = el("button", "ghost-btn", "Close");
    cl.addEventListener("click", close);
    card.append(big, r1, r2, cl);
  }
  RQ.hooks.onFinish.push((s, quiz) => {
    if (!s.cfg.friend) return;
    const ex = $("#res-extra"), total = s.questions.length;
    ex.appendChild(el("div", null, `🤝 Friend code ${s.cfg.friend}: you got ${s.score}/${total}. What did your friend get?`));
    const b = el("button", "ghost-btn", "📤 Tell my friend");
    b.addEventListener("click", () => shareText(`I got ${s.score}/${total} on “${quiz.title}” in Raayan Quizz! Can you beat me? Same questions here: ${linkFor(quiz, s.cfg.friend)}`, "Raayan Quizz challenge"));
    ex.appendChild(b);
  });

  // ---------------- opening share links ----------------
  async function openHash() {
    const h = location.hash || "";
    if (!/^#(quiz|c)=/.test(h)) return;
    history.replaceState(null, "", location.pathname + location.search);
    await RQ.ready;
    if (h.startsWith("#quiz=")) {
      let raw = null;
      try {
        const txt = LZ.decompressFromEncodedURIComponent(h.slice(6));
        if (txt && txt.length < 400000) raw = JSON.parse(txt);
      } catch { /* damaged link */ }
      if (!raw) { alert("This quiz link is broken or incomplete."); return; }
      RQ.acceptQuiz(raw, { save: false });
      return;
    }
    const m = /^#c=(.+)\.(\d{4})$/.exec(h);
    let id = "";
    try { id = m ? decodeURIComponent(m[1]) : ""; } catch { /* bad escape */ }
    const meta = id && ((RQ.quizIndex && RQ.quizIndex.quizzes) || []).find((x) => x.id === id);
    if (!meta) { alert("This challenge is for a chapter this app doesn't have (yet)."); return; }
    const code = m[2];
    const { card, close } = RQ.dialog("friend-dlg", "🤝 Friend challenge!");
    card.appendChild(el("p", null, `${meta.subject.replace(/-/g, " ")} · ${meta.title}`));
    card.appendChild(el("p", "muted", "10 questions — the same ones your friend got. Ready?"));
    card.appendChild(el("div", "seed-code", code));
    const acts = el("div", "results-actions");
    const go = el("button", "primary big", "▶ Play");
    go.addEventListener("click", async () => {
      go.disabled = true;
      try { const q = await RQ.fetchQuiz(meta); close(); playSeed(q, code); }
      catch (e) { alert(e.message); go.disabled = false; }
    });
    const later = el("button", "ghost-btn", "Not now");
    later.addEventListener("click", close);
    acts.append(go, later);
    card.appendChild(acts);
  }

  // ---------------- brag card ----------------
  function rr(x, a, b, w, h, r) {
    x.beginPath();
    x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r);
    x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }
  function wrap(x, text, maxW, maxLines) {
    const words = String(text).split(/\s+/), lines = [];
    let line = "";
    words.forEach((w) => {
      const t = line ? `${line} ${w}` : w;
      if (x.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    });
    if (line) lines.push(line);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, "…"); }
    return lines;
  }
  function drawBrag() {
    const s = RQ.session, quiz = RQ.activeQuiz;
    if (!s || !quiz) return null;
    const G = RQ.game, gs = G ? G.g() : { xp: 0, streak: 0 };
    const lv = G ? G.levelOf(gs.xp) : { icon: "🌱", name: "Learner" };
    const name = (G && G.profile && G.profile.name) || "I";
    const face = G ? G.avatar().face : "🦉";
    const total = s.questions.length, pct = Math.round((s.score / total) * 100);
    const badge = s.bossWon ? "👑" : pct >= 90 ? "🏆" : pct >= 70 ? "🌟" : pct >= 50 ? "👍" : "🌱";
    const W = 1080, c = document.createElement("canvas");
    c.width = W; c.height = W;
    const x = c.getContext("2d");
    const F = (w, px) => `${w} ${px}px "Baloo 2", "Fredoka", system-ui, sans-serif`;
    const g = x.createLinearGradient(0, 0, W, W);
    g.addColorStop(0, "#7c3aed"); g.addColorStop(0.55, "#ec4899"); g.addColorStop(1, "#f59e0b");
    x.fillStyle = g; x.fillRect(0, 0, W, W);
    x.fillStyle = "#ffffff"; rr(x, 60, 60, W - 120, W - 200, 64); x.fill();
    x.textAlign = "center"; x.textBaseline = "alphabetic";
    x.font = F(400, 170); x.fillStyle = "#241c3b"; x.fillText(face, W / 2, 270);
    x.font = F(700, 52); x.fillStyle = "#6d28d9"; x.fillText(`${name} scored`, W / 2, 360);
    x.font = F(800, 200); x.fillStyle = "#db2777"; x.fillText(`${s.score}/${total}`, W / 2, 550);
    x.font = F(700, 60); x.fillStyle = "#241c3b"; x.fillText(`${pct}% ${badge}`, W / 2, 640);
    x.font = F(700, 44); x.fillStyle = "#44403c";
    const title = s.cfg.label && quiz.synthetic ? s.cfg.label : quiz.title || "Quiz";
    wrap(x, title, W - 240, 2).forEach((ln, i) => x.fillText(ln, W / 2, 720 + i * 54));
    const chips = [`🔥 ${gs.streak || 0}-day streak`, `${lv.icon} ${lv.name}`];
    if ((s.bestCombo | 0) >= 3) chips.push(`⚡ combo x${s.bestCombo}`);
    if (s.cfg.friend) chips.push(`🤝 code ${s.cfg.friend}`);
    if (s.cfg.cup) chips.push(`🏆 Cup ${s.cfg.cup.week.slice(5)}${s.cupTime != null ? ` · ${Math.floor(s.cupTime / 60)}m ${String(s.cupTime % 60).padStart(2, "0")}s` : ""}`);
    x.font = F(600, 38); x.fillStyle = "#6d28d9"; x.fillText(chips.join("   ·   "), W / 2, 880);
    x.font = F(700, 40); x.fillStyle = "#ffffff";
    x.fillText("Raayan Quizz · raayancoding.github.io/raayan-quizz", W / 2, W - 62);
    return c;
  }
  async function brag() {
    const c = drawBrag();
    if (!c) return;
    try {
      const how = await RQ.backup.saveFile(`raayan-quizz-score-${Date.now().toString(36)}.png`, c.toDataURL("image/png").split(",")[1],
        "image/png", { base64: true, title: "My Raayan Quizz score" });
      if (how === "downloaded") toast("📸 Score card saved", "Find it in Downloads and share it anywhere.");
    } catch (e) { alert("Could not make the score card: " + e.message); }
  }

  // ---------------- paste a quiz: JSON or spreadsheet rows ----------------
  const SAMPLE_CSV = [
    "Question,Option A,Option B,Option C,Option D,Answer,Explanation",
    "Which planet is known as the Red Planet?,Venus,Mars,Jupiter,Saturn,B,Mars looks red because of rusty iron dust.",
    "\"Which of these is a mammal?\",Shark,Frog,Dolphin,Eagle,Dolphin,\"Dolphins breathe air and feed milk to their babies.\"",
    "What is 7 × 8?,54,56,58,64,2,7 × 8 = 56.",
    "The Sun is a star.,,,,,True,The Sun is the star at the centre of our solar system.",
  ].join("\n");
  function parseRows(text) {
    const delim = text.split(/\r?\n/)[0].includes("\t") ? "\t" : ",";
    const rows = [];
    let row = [], cell = "", quoted = false;
    const endRow = () => { row.push(cell.trim()); cell = ""; if (row.some(Boolean)) rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
      } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ""; }
      else if (ch === delim) { row.push(cell.trim()); cell = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; endRow(); }
      else cell += ch;
    }
    endRow();
    return rows;
  }
  function rowsToQuiz(rows, title) {
    const errs = [], questions = [], TF = /^(true|false|t|f|yes|no)$/i;
    const head = rows[0].map((c) => c.toLowerCase());
    let map = null;
    if (head.some((c) => /^question/.test(c)) && head.some((c) => /answer|correct/.test(c))) {
      const col = (re) => head.findIndex((c) => re.test(c));
      map = { q: col(/^question/), a: col(/answer|correct/), e: col(/explan|why|reason/), d: col(/difficult|level/), t: col(/^topic/), o: [] };
      head.forEach((c, i) => { if (/^(option|choice)\b/.test(c) || /^[a-f]$/.test(c)) map.o.push(i); });
      rows = rows.slice(1);
    }
    const LEVEL = { easy: "simple", simple: "simple", medium: "tough", tough: "tough", hard: "tricky", tricky: "tricky" };
    rows.forEach((r, ri) => {
      const tag = `Row ${ri + 1 + (map ? 1 : 0)}`;
      let q, opts, ans, exp = "", diff = "", topic = "";
      if (map) {
        q = r[map.q]; opts = map.o.map((i) => r[i] || ""); ans = r[map.a] || "";
        if (map.e >= 0) exp = r[map.e] || "";
        if (map.d >= 0) diff = (r[map.d] || "").toLowerCase();
        if (map.t >= 0) topic = r[map.t] || "";
      } else {
        const n = r.length;
        q = r[0];
        if (n >= 7) { opts = r.slice(1, n - 2); ans = r[n - 2]; exp = r[n - 1]; }
        else if (n === 3 && TF.test(r[1])) { opts = []; ans = r[1]; exp = r[2]; }
        else { opts = r.slice(1, n - 1); ans = r[n - 1]; }
      }
      if (!q) return;
      const a = String(ans || "").trim();
      const live = opts.map((o, i) => [String(o || "").trim(), i]).filter(([o]) => o);
      const base = { id: `q${questions.length + 1}`, difficulty: LEVEL[diff] || "simple", question: q };
      if (topic) base.topic = topic;
      if (!live.length || (live.length === 2 && live.every(([o]) => TF.test(o)))) {
        if (!TF.test(a)) { errs.push(`${tag}: the answer should be True or False`); return; }
        const val = /^(true|t|yes)$/i.test(a);
        questions.push({ ...base, type: "boolean", answer: val, explanation: exp || `This statement is ${val ? "true" : "false"}.` });
        return;
      }
      if (live.length < 2) { errs.push(`${tag}: needs at least 2 options`); return; }
      const idxOf = (s) => {
        s = s.trim();
        const byText = live.findIndex(([o]) => o.toLowerCase() === s.toLowerCase());
        if (byText >= 0) return byText;
        if (/^[a-f]$/i.test(s)) return live.findIndex(([, i]) => i === s.toLowerCase().charCodeAt(0) - 97);
        if (/^[1-6]$/.test(s)) return live.findIndex(([, i]) => i === Number(s) - 1);
        return -1;
      };
      const many = /[;|&]/.test(a) || /^[a-f](\s*,\s*[a-f])+$/i.test(a);
      const idx = (many ? a.split(/[;|&,]/) : [a]).map(idxOf);
      if (!a || idx.some((i) => i < 0)) { errs.push(`${tag}: couldn't match the answer “${a}” to an option (use A–D, 1–4 or the exact option text)`); return; }
      const options = live.map(([o]) => o);
      questions.push({ ...base, type: idx.length > 1 ? "multiple" : "single", options, answer: idx.length > 1 ? [...new Set(idx)] : idx[0],
        explanation: exp || `The answer is ${idx.map((i) => options[i]).join(", ")}.` });
    });
    return { quiz: { schemaVersion: 1, id: newId(title), title: title || "My pasted quiz", subject: "My Quizzes", questions }, errs };
  }
  async function playPasted() {
    const box = $("#paste-box");
    let text = box.value.trim();
    if (!text) { box.focus(); return; }
    if (text.startsWith("RQ1.")) { RQ.backup.restoreBackup(text); return; }
    const lm = /#(quiz|c)=\S+/.exec(text);
    if (lm) { $("#load-close").click(); location.hash = lm[0]; return; }
    text = text.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim();
    const save = $("#load-save").checked, title = $("#paste-title").value.trim();
    if (/^[[{]/.test(text)) {
      let raw;
      try { raw = JSON.parse(text); } catch (e) { alert("That doesn't look like valid JSON: " + e.message); return; }
      if (Array.isArray(raw)) raw = { questions: raw };
      if (!raw || typeof raw !== "object") { alert("That JSON is not a quiz."); return; }
      if (raw.questions && raw.schemaVersion == null) raw.schemaVersion = 1;
      if (!raw.title) raw.title = title || "My pasted quiz";
      if (!kebab(raw.id)) raw.id = newId(raw.title);
      if (Array.isArray(raw.questions)) raw.questions.forEach((q, i) => { if (q && !q.id) q.id = `q${i + 1}`; });
      if (await RQ.acceptQuiz(raw, { save })) box.value = "";
      return;
    }
    const rows = parseRows(text);
    if (!rows.length) { alert("No rows found."); return; }
    const { quiz, errs } = rowsToQuiz(rows, title);
    if (!quiz.questions.length) { alert("Couldn't read any question.\n• " + (errs.slice(0, 5).join("\n• ") || "Use: Question, Option A, Option B, Option C, Option D, Answer, Explanation")); return; }
    if (errs.length && !confirm(`${quiz.questions.length} question(s) are ready, ${errs.length} row(s) were skipped:\n• ${errs.slice(0, 5).join("\n• ")}\n\nPlay anyway?`)) return;
    if (await RQ.acceptQuiz(quiz, { save })) box.value = "";
  }

  // ---------------- wiring ----------------
  function bind() {
    const b = el("button", "mode-btn"); b.type = "button"; b.id = "btn-friend";
    b.append(el("strong", null, "🤝 Play with a friend"), el("span", "muted", "Same code = same 10 questions"));
    b.addEventListener("click", friendDialog);
    $("#setup-modes").appendChild(b);
    RQ.hooks.onSetup.push((q) => b.classList.toggle("hidden", !q.id || q.questions.length < 3));

    $("#btn-brag").addEventListener("click", brag);
    $("#paste-play").addEventListener("click", playPasted);
    $("#paste-clip").addEventListener("click", async () => {
      try { $("#paste-box").value = await navigator.clipboard.readText(); }
      catch { $("#paste-box").focus(); alert("Tap inside the box and paste (long-press → Paste)."); }
    });
    $("#paste-sample-csv").addEventListener("click", (e) => {
      e.preventDefault();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([SAMPLE_CSV], { type: "text/csv" }));
      a.download = "sample-quiz.csv";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    window.addEventListener("hashchange", openHash);
    openHash();
  }

  RQ.share = { shareText, linkFor, playSeed, friendDialog, drawBrag, brag, parseRows, rowsToQuiz, toRaw, openHash, SAMPLE_CSV };
  bind();
})();

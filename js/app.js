(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const LS = {
    get(k, fallback) {
      try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? fallback : v; }
      catch { return fallback; }
    },
    set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
    del(k) { localStorage.removeItem(k); },
  };

  const shuffle = (arr, rng = Math.random) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const fmtDate = (ts) => {
    const d = new Date(ts);
    return d.toLocaleDateString() + " " +
      d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const escapeHTML = (s) =>
    String(s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const K = {
    theme: "pma_theme",
    sound: "pma_sound",
    name: "pma_name",
    leaderboard: "pma_leaderboard",
    stats: "pma_stats",
    profile: "pma_profile",
    bookmarks: "pma_bookmarks",
    daily: "pma_daily",
    achievements: "pma_achievements",
  };

  const ACHIEVEMENTS = [
    { id: "perfect", e: "🏆", n: "Perfectionist", d: "100% accuracy in a match" },
    { id: "speed", e: "⚡", n: "Speed Demon", d: "Average under 10s per question" },
    { id: "fire", e: "🔥", n: "On Fire", d: "Reach a 5+ answer streak" },
    { id: "sharp", e: "🎯", n: "Sharpshooter", d: "80%+ accuracy in a match" },
    { id: "survivor", e: "❤️", n: "Survivor", d: "Clear Survival mode alive" },
    { id: "scholar", e: "🎓", n: "Scholar", d: "Score 70%+ in Exam mode" },
    { id: "centurion", e: "💯", n: "Centurion", d: "Earn 500+ points in a match" },
    { id: "marathon", e: "🧠", n: "Big Brain", d: "Play 50 questions at once" },
    { id: "daily", e: "📅", n: "Daily Grinder", d: "Complete a Daily Challenge" },
    { id: "level5", e: "⭐", n: "Rising Star", d: "Reach level 5" },
  ];

  const state = {
    mode: "practice",
    difficulty: "all",
    categories: [],
    count: 20,
    timePerQ: 30,
    playerName: "",
    isDaily: false,
    questions: [],
    index: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    lives: 3,
    answered: false,
    paused: false,
    answers: [],
    lifelines: { fifty: 2, hint: 2, skip: 2 },
    timer: null,
    timeLeft: 0,
    startTime: 0,
    optionOrder: [],
  };

  let audioCtx = null;
  let soundOn = LS.get(K.sound, true);
  function beep(freq, dur = 0.12, type = "sine", vol = 0.15) {
    if (!soundOn) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.value = vol;
      o.connect(g); g.connect(audioCtx.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      o.stop(audioCtx.currentTime + dur);
    } catch (e) { audioCtx = null; }
  }
  const sfx = {
    correct() { beep(660, 0.1); setTimeout(() => beep(880, 0.14), 90); },
    wrong() { beep(180, 0.22, "sawtooth", 0.12); },
    click() { beep(420, 0.05, "square", 0.06); },
    win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 0.18), i * 110)); },
    tick() { beep(900, 0.03, "square", 0.04); },
    level() { [659, 784, 988, 1319].forEach((f, i) => setTimeout(() => beep(f, 0.2), i * 90)); },
  };

  function highlightPython(code) {
    const KW = new Set(["def", "return", "if", "elif", "else", "for", "while", "in", "not", "and",
      "or", "is", "None", "True", "False", "class", "import", "from", "as", "try", "except",
      "finally", "raise", "with", "lambda", "yield", "pass", "break", "continue", "global",
      "nonlocal", "del", "assert", "async", "await"]);
    const BUILTIN = new Set(["print", "len", "range", "list", "dict", "set", "tuple", "int", "str",
      "float", "bool", "type", "isinstance", "sorted", "sum", "min", "max", "enumerate", "zip",
      "map", "filter", "abs", "round", "open", "iter", "next", "id", "copy", "deepcopy", "append",
      "split", "upper", "keys"]);
    const re = /(#[^\n]*)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")|(\b\d+\.?\d*\b)|([A-Za-z_]\w*)|(\s+)|([^\sA-Za-z0-9_'"#]+)/g;
    let out = "", m;
    while ((m = re.exec(code))) {
      if (m[1]) out += `<span class="tok-com">${escapeHTML(m[1])}</span>`;
      else if (m[2]) out += `<span class="tok-str">${escapeHTML(m[2])}</span>`;
      else if (m[3]) out += `<span class="tok-num">${escapeHTML(m[3])}</span>`;
      else if (m[4]) {
        const w = m[4];
        if (KW.has(w)) out += `<span class="tok-kw">${escapeHTML(w)}</span>`;
        else if (BUILTIN.has(w)) out += `<span class="tok-builtin">${escapeHTML(w)}</span>`;
        else out += escapeHTML(w);
      } else out += escapeHTML(m[0]);
    }
    return out;
  }

  let toastTimer;
  function toast(msg, kind = "") {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show " + kind;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = "toast"), 2600);
  }

  function confirmModal(title, body, onYes, yesLabel = "Confirm") {
    $("#modalTitle").textContent = title;
    $("#modalBody").textContent = body;
    $("#modalConfirm").textContent = yesLabel;
    const bd = $("#modalBackdrop");
    bd.hidden = false;
    const close = () => { bd.hidden = true; cleanup(); };
    const yes = () => { close(); onYes(); };
    function cleanup() {
      $("#modalConfirm").removeEventListener("click", yes);
      $("#modalCancel").removeEventListener("click", close);
    }
    $("#modalConfirm").addEventListener("click", yes);
    $("#modalCancel").addEventListener("click", close);
  }

  function navigate(screen) {
    $$(".screen").forEach((s) => s.classList.remove("active"));
    const el = $("#screen-" + screen);
    if (el) el.classList.add("active");
    $$(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.nav === screen));
    window.scrollTo({ top: 0, behavior: "smooth" });
    $("#navLinks").classList.remove("open");
    if (screen === "leaderboard") renderLeaderboard();
    if (screen === "stats") renderStats();
    if (screen === "home") { renderHeroStats(); renderXp(); renderDaily(); }
    if (screen === "setup") updateSetupSummary();
    if (screen === "bookmarks") renderBookmarks();
  }

  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    $("#themeToggle").textContent = t === "dark" ? "🌙" : "☀️";
    LS.set(K.theme, t);
  }

  function getProfile() { return LS.get(K.profile, { xp: 0 }); }
  function levelFromXp(xp) { return Math.floor(Math.sqrt(xp / 100)) + 1; }
  function xpForLevel(l) { return (l - 1) * (l - 1) * 100; }
  function renderLevelChip() {
    const lvl = levelFromXp(getProfile().xp);
    $("#levelChip").textContent = "Lv " + lvl;
  }
  function renderXp() {
    const xp = getProfile().xp;
    const lvl = levelFromXp(xp);
    const base = xpForLevel(lvl);
    const next = xpForLevel(lvl + 1);
    const pct = Math.round(((xp - base) / (next - base)) * 100);
    $("#xpLevel").textContent = lvl;
    $("#xpText").textContent = `${xp - base} / ${next - base} XP to level ${lvl + 1}`;
    $("#xpFill").style.width = pct + "%";
  }
  function addXp(amount) {
    const p = getProfile();
    const before = levelFromXp(p.xp);
    p.xp += amount;
    const after = levelFromXp(p.xp);
    LS.set(K.profile, p);
    renderLevelChip();
    if (after > before) {
      setTimeout(() => { toast(`🎉 Level up! You reached level ${after}`, "good"); sfx.level(); launchConfetti(); }, 700);
    }
    return after;
  }

  function todayId() {
    const d = new Date();
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  }
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function renderDaily() {
    const rec = LS.get(K.daily, null);
    const done = rec && rec.id === todayId();
    const panel = $("#dailyPanel");
    const btn = $("#dailyBtn");
    panel.classList.toggle("done", !!done);
    if (done) {
      $("#dailyStatus").textContent = `✅ Done today — scored ${rec.score} (${rec.accuracy}%)`;
      btn.textContent = "Replay Today's Set";
    } else {
      $("#dailyStatus").textContent = "10 fixed questions · resets every day";
      btn.textContent = "Play Today's Set";
    }
  }
  function startDaily() {
    const rng = mulberry32(todayId());
    state.mode = "timed";
    state.difficulty = "all";
    state.categories = [];
    state.timePerQ = 30;
    state.isDaily = true;
    state.playerName = state.playerName || LS.get(K.name, "Player") || "Player";
    state.questions = shuffle(QUESTION_BANK, rng).slice(0, 10);
    beginMatch();
  }

  function getBookmarks() { return LS.get(K.bookmarks, []); }
  function isBookmarked(id) { return getBookmarks().includes(id); }
  function toggleBookmark(id) {
    const b = getBookmarks();
    const i = b.indexOf(id);
    if (i >= 0) b.splice(i, 1); else b.push(id);
    LS.set(K.bookmarks, b);
    return b.includes(id);
  }
  function updateBookmarkBtn() {
    const q = state.questions[state.index];
    const on = q && isBookmarked(q.id);
    const btn = $("#bookmarkBtn");
    btn.classList.toggle("active", !!on);
    btn.textContent = on ? "🔖" : "🏷️";
    btn.title = on ? "Saved — click to remove" : "Save question (B)";
  }

  function bindSetup() {
    $$("#modeOptions .opt-card").forEach((c) =>
      c.addEventListener("click", () => {
        $$("#modeOptions .opt-card").forEach((x) => x.classList.remove("selected"));
        c.classList.add("selected");
        state.mode = c.dataset.mode;
        sfx.click();
        updateSetupSummary();
      }));

    bindPills("#diffOptions", "diff", (v) => { state.difficulty = v; });
    bindPills("#countOptions", "count", (v) => { state.count = +v; });

    buildCategoryPills();

    const slider = $("#timeSlider");
    slider.addEventListener("input", () => {
      state.timePerQ = +slider.value;
      $("#timeOut").textContent = slider.value + "s";
      updateSetupSummary();
    });

    const nameInput = $("#playerName");
    nameInput.value = LS.get(K.name, "");
    state.playerName = nameInput.value;
    nameInput.addEventListener("input", () => {
      state.playerName = nameInput.value.trim();
      LS.set(K.name, state.playerName);
    });

    $("#startBtn").addEventListener("click", () => startQuiz());
  }

  function bindPills(container, attr, cb) {
    $$(container + " .pill").forEach((p) =>
      p.addEventListener("click", () => {
        $$(container + " .pill").forEach((x) => x.classList.remove("selected"));
        p.classList.add("selected");
        cb(p.dataset[attr]);
        sfx.click();
        updateSetupSummary();
      }));
  }

  function buildCategoryPills() {
    const cats = [...new Set(QUESTION_BANK.map((q) => q.category))].sort();
    const wrap = $("#catOptions");
    wrap.innerHTML =
      `<button class="pill cat-pill selected" data-cat="all">All</button>` +
      cats.map((c) => `<button class="pill cat-pill" data-cat="${escapeHTML(c)}">${escapeHTML(c)}</button>`).join("");
    $$("#catOptions .pill").forEach((p) =>
      p.addEventListener("click", () => {
        const val = p.dataset.cat;
        if (val === "all") {
          $$("#catOptions .pill").forEach((x) => x.classList.remove("selected"));
          p.classList.add("selected");
          state.categories = [];
        } else {
          $("#catOptions .pill[data-cat='all']").classList.remove("selected");
          p.classList.toggle("selected");
          state.categories = $$("#catOptions .pill.selected")
            .map((x) => x.dataset.cat).filter((c) => c !== "all");
          if (state.categories.length === 0) {
            $("#catOptions .pill[data-cat='all']").classList.add("selected");
          }
        }
        sfx.click();
        updateSetupSummary();
      }));
  }

  function filteredPool() {
    let pool = QUESTION_BANK.slice();
    if (state.difficulty !== "all") pool = pool.filter((q) => q.difficulty === state.difficulty);
    if (state.categories.length) pool = pool.filter((q) => state.categories.includes(q.category));
    return pool;
  }

  function updateSetupSummary() {
    const avail = filteredPool().length;
    const n = Math.min(state.count, avail);
    const modeNames = { practice: "Practice", timed: "Timed Challenge", survival: "Survival", exam: "Exam" };
    let txt = `Mode <b>${modeNames[state.mode]}</b> · <b>${n}</b> questions`;
    txt += state.difficulty === "all" ? "" : ` · <b>${state.difficulty}</b>`;
    if (state.categories.length) txt += ` · <b>${state.categories.length}</b> topic(s)`;
    if (state.mode !== "practice") txt += ` · <b>${state.timePerQ}s</b> each`;
    if (state.mode === "survival") txt += ` · <b>3 lives</b>`;
    if (avail === 0) txt = "⚠️ No questions match these filters.";
    $("#setupSummary").innerHTML = txt;
  }

  function startQuiz(forcedQuestions) {
    let questions = forcedQuestions;
    if (!questions) {
      const pool = filteredPool();
      if (pool.length === 0) { toast("No questions match those filters.", "bad"); return; }
      questions = shuffle(pool).slice(0, Math.min(state.count, pool.length));
      state.isDaily = false;
    }
    if (!state.playerName) { state.playerName = "Player"; $("#playerName").value = "Player"; }
    state.questions = questions;
    beginMatch();
  }

  function beginMatch() {
    state.index = 0;
    state.score = 0;
    state.streak = 0;
    state.bestStreak = 0;
    state.lives = 3;
    state.answers = [];
    state.paused = false;
    state.lifelines = state.mode === "exam"
      ? { fifty: 0, hint: 0, skip: 0 }
      : { fifty: 2, hint: 2, skip: 2 };

    $("#hudLives").hidden = state.mode !== "survival";
    $("#lifelines").style.display = state.mode === "exam" ? "none" : "flex";
    $("#timerRing").hidden = state.mode === "practice";
    $("#pauseBtn").hidden = state.mode === "practice";

    updateLifelineUI();
    navigate("quiz");
    renderQuestion();
  }

  function renderQuestion() {
    clearInterval(state.timer);
    state.answered = false;
    const q = state.questions[state.index];

    $("#hudQNum").textContent = `Q ${state.index + 1}/${state.questions.length}`;
    $("#hudCat").textContent = q.category;
    $("#hudDiff").textContent = q.difficulty;
    $("#hudStreak").textContent = `🔥 ${state.streak}`;
    $("#hudScore").textContent = `⭐ ${state.score}`;
    $("#hudLives").textContent = "❤️".repeat(state.lives) || "💀";
    $("#qPoints").textContent = `+${q.points} pts`;

    $("#progressFill").style.width = `${(state.index / state.questions.length) * 100}%`;

    $("#qText").textContent = q.question;
    const codeEl = $("#qCode");
    if (q.code) {
      codeEl.hidden = false;
      codeEl.querySelector("code").innerHTML = highlightPython(q.code);
    } else codeEl.hidden = true;

    $("#hintBox").hidden = true;
    $("#hintBox").className = "hint-box";

    state.optionOrder = shuffle(q.options.map((_, i) => i));
    const wrap = $("#answersWrap");
    wrap.innerHTML = "";
    const keys = ["A", "B", "C", "D"];
    state.optionOrder.forEach((origIdx, pos) => {
      const btn = document.createElement("button");
      btn.className = "answer";
      btn.dataset.orig = origIdx;
      btn.innerHTML = `<span class="key">${keys[pos]}</span><span>${escapeHTML(q.options[origIdx])}</span>`;
      btn.addEventListener("click", () => chooseAnswer(origIdx));
      wrap.appendChild(btn);
    });

    updateBookmarkBtn();

    $("#nextBtn").disabled = true;
    $("#nextBtn").textContent = state.index === state.questions.length - 1 ? "Finish ✓" : "Next ➜";

    if (state.mode !== "practice") startTimer();
    state.startTime = performance.now();
  }

  const RING_LEN = 327;
  function startTimer() {
    state.timeLeft = state.timePerQ;
    updateRing();
    state.timer = setInterval(tick, 1000);
  }
  function tick() {
    if (state.paused) return;
    state.timeLeft--;
    updateRing();
    if (state.timeLeft <= 5 && state.timeLeft > 0) sfx.tick();
    if (state.timeLeft <= 0) { clearInterval(state.timer); timeUp(); }
  }
  function updateRing() {
    const frac = state.timeLeft / state.timePerQ;
    const fg = $("#ringFg");
    fg.style.strokeDashoffset = RING_LEN * (1 - frac);
    fg.style.stroke = frac > 0.5 ? "var(--accent)" : frac > 0.25 ? "var(--warn)" : "var(--danger)";
    $("#timerText").textContent = state.timeLeft;
  }
  function timeUp() {
    if (state.answered) return;
    toast("⏰ Time's up!", "bad");
    recordAnswer(null, 0);
    revealAnswer(null);
  }

  function chooseAnswer(origIdx) {
    if (state.answered || state.paused) return;
    clearInterval(state.timer);
    const timeTaken = (performance.now() - state.startTime) / 1000;
    const q = state.questions[state.index];
    const isCorrect = origIdx === q.answer;

    let pts = 0;
    if (isCorrect) {
      pts = q.points;
      if (state.mode !== "practice") {
        pts += Math.round(q.points * 0.5 * (state.timeLeft / state.timePerQ));
      }
      const mult = 1 + Math.min(state.streak, 5) * 0.1;
      pts = Math.round(pts * mult);
    }
    recordAnswer(origIdx, isCorrect ? pts : 0, timeTaken);
    revealAnswer(origIdx);
  }

  function recordAnswer(origIdx, pts, timeTaken = state.timePerQ) {
    const q = state.questions[state.index];
    const isCorrect = origIdx === q.answer;
    if (isCorrect) {
      state.score += pts;
      state.streak++;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
      sfx.correct();
    } else {
      state.streak = 0;
      if (state.mode === "survival") state.lives--;
      sfx.wrong();
    }
    state.answers.push({
      q, chosen: origIdx, correct: q.answer, isCorrect,
      timeTaken: +timeTaken.toFixed(1), points: pts,
    });
    state.answered = true;
    $("#hudScore").textContent = `⭐ ${state.score}`;
    $("#hudStreak").textContent = `🔥 ${state.streak}`;
    $("#hudLives").textContent = "❤️".repeat(state.lives) || "💀";
  }

  function revealAnswer(chosenOrig) {
    const q = state.questions[state.index];
    const exam = state.mode === "exam";
    $$("#answersWrap .answer").forEach((btn) => {
      const orig = +btn.dataset.orig;
      btn.disabled = true;
      if (exam) return;
      if (orig === q.answer) btn.classList.add("correct");
      else if (orig === chosenOrig) btn.classList.add("wrong");
    });
    if (!exam) {
      const hb = $("#hintBox");
      hb.hidden = false;
      hb.className = "hint-box explain";
      const verdict = chosenOrig === q.answer ? "✅ Correct!" : "❌ Not quite.";
      hb.innerHTML = `<b>${verdict}</b> ${escapeHTML(q.explanation)}`;
    }
    $("#nextBtn").disabled = false;
    if (state.mode === "survival" && state.lives <= 0) $("#nextBtn").textContent = "See Results ✓";
  }

  function nextQuestion() {
    if (!state.answered) { toast("Pick an answer first!", "bad"); return; }
    if (state.mode === "survival" && state.lives <= 0) { finishQuiz(); return; }
    if (state.index >= state.questions.length - 1) { finishQuiz(); return; }
    state.index++;
    renderQuestion();
  }

  function updateLifelineUI() {
    $("#ll5050n").textContent = state.lifelines.fifty;
    $("#llHintn").textContent = state.lifelines.hint;
    $("#llSkipn").textContent = state.lifelines.skip;
    $("#ll5050").disabled = state.lifelines.fifty <= 0;
    $("#llHint").disabled = state.lifelines.hint <= 0;
    $("#llSkip").disabled = state.lifelines.skip <= 0;
  }
  function useFifty() {
    if (state.answered || state.paused || state.lifelines.fifty <= 0) return;
    const q = state.questions[state.index];
    const wrong = state.optionOrder.filter((i) => i !== q.answer);
    const toHide = shuffle(wrong).slice(0, 2);
    $$("#answersWrap .answer").forEach((btn) => {
      if (toHide.includes(+btn.dataset.orig)) { btn.classList.add("faded"); btn.disabled = true; }
    });
    state.lifelines.fifty--;
    updateLifelineUI();
    sfx.click();
    toast("✂️ Two wrong answers removed");
  }
  function useHint() {
    if (state.answered || state.paused || state.lifelines.hint <= 0) return;
    const q = state.questions[state.index];
    const hb = $("#hintBox");
    hb.hidden = false;
    hb.className = "hint-box";
    const firstClause = q.explanation.split(".")[0];
    hb.innerHTML = `💡 <b>Hint:</b> Think about <i>${escapeHTML(q.category)}</i>. ${escapeHTML(firstClause)}…`;
    state.lifelines.hint--;
    updateLifelineUI();
    sfx.click();
  }
  function useSkip() {
    if (state.paused || state.lifelines.skip <= 0) return;
    clearInterval(state.timer);
    const q = state.questions[state.index];
    state.answers.push({
      q, chosen: null, correct: q.answer, isCorrect: false,
      timeTaken: 0, points: 0, skipped: true,
    });
    state.streak = 0;
    state.lifelines.skip--;
    updateLifelineUI();
    sfx.click();
    toast("⏭️ Skipped");
    if (state.index >= state.questions.length - 1) finishQuiz();
    else { state.index++; renderQuestion(); }
  }

  function pauseQuiz() {
    if (state.mode === "practice" || state.answered) return;
    state.paused = true;
    $("#pauseOverlay").hidden = false;
  }
  function resumeQuiz() {
    state.paused = false;
    $("#pauseOverlay").hidden = true;
  }

  function finishQuiz() {
    clearInterval(state.timer);
    state.paused = false;
    $("#pauseOverlay").hidden = true;
    $("#progressFill").style.width = "100%";

    const total = state.answers.length;
    const correct = state.answers.filter((a) => a.isCorrect).length;
    const accuracy = total ? Math.round((correct / total) * 100) : 0;
    const avgTime = total ? (state.answers.reduce((s, a) => s + a.timeTaken, 0) / total).toFixed(1) : 0;

    saveResult({ accuracy });
    updateStats({ correct, total });
    const unlocked = evaluateAchievements({ accuracy, correct, total, avgTime });
    const xpLevel = addXp(state.score);
    if (xpLevel >= 5) unlocked.push("level5");
    persistAchievements(unlocked);
    if (state.isDaily) {
      LS.set(K.daily, { id: todayId(), score: state.score, accuracy });
      if (!unlocked.includes("daily")) unlocked.push("daily");
      persistAchievements(["daily"]);
    }

    renderResults({ accuracy, correct, total, avgTime, unlocked });
    navigate("result");
    sfx.win();
  }

  function gradeFor(acc) {
    if (acc >= 95) return { g: "S", h: "Legendary!", c: "#ffd24a" };
    if (acc >= 85) return { g: "A+", h: "Outstanding!", c: "#2ee6a6" };
    if (acc >= 75) return { g: "A", h: "Excellent!", c: "#6c8cff" };
    if (acc >= 60) return { g: "B", h: "Well done!", c: "#8a6cff" };
    if (acc >= 45) return { g: "C", h: "Not bad!", c: "#ffcf5c" };
    if (acc >= 30) return { g: "D", h: "Keep practicing.", c: "#ff8a5c" };
    return { g: "F", h: "Tough round!", c: "#ff5c7a" };
  }

  function renderResults({ accuracy, correct, total, avgTime, unlocked }) {
    const grade = gradeFor(accuracy);
    const gEl = $("#resultGrade");
    gEl.textContent = grade.g;
    gEl.style.background = grade.c;
    $("#resultHeadline").textContent = grade.h;
    const modeLabel = state.isDaily ? "daily challenge" : state.mode + " mode";
    $("#resultSub").textContent = `${state.playerName} · ${modeLabel} · ${state.difficulty} difficulty`;
    $("#resultXp").textContent = `+${state.score} XP earned · now level ${levelFromXp(getProfile().xp)}`;

    const skipped = state.answers.filter((a) => a.skipped).length;
    $("#resultStats").innerHTML =
      rstat("⭐ " + state.score, "Final Score") +
      rstat(correct + "/" + total, "Correct") +
      rstat(accuracy + "%", "Accuracy") +
      rstat("🔥 " + state.bestStreak, "Best Streak") +
      rstat(avgTime + "s", "Avg Time") +
      rstat(skipped, "Skipped");

    $("#accDonut").style.background =
      `conic-gradient(var(--good) 0% ${accuracy}%, var(--bad) ${accuracy}% 100%)`;
    $("#accDonutLabel").textContent = accuracy + "%";

    renderCategoryBars($("#catBars"), state.answers);

    $("#badgeWrap").innerHTML = unlocked.length
      ? unlocked.map((id) => {
          const a = ACHIEVEMENTS.find((x) => x.id === id);
          return a ? `<div class="badge" title="${a.d}"><span class="be">${a.e}</span>${a.n}</div>` : "";
        }).join("")
      : "<p class='muted'>No badges this round — aim higher!</p>";

    if (accuracy >= 70) launchConfetti();
  }
  const rstat = (v, l) => `<div class="rstat"><strong>${v}</strong><span>${l}</span></div>`;

  function renderCategoryBars(container, answers) {
    const byCat = {};
    answers.forEach((a) => {
      const c = a.q.category;
      byCat[c] = byCat[c] || { correct: 0, total: 0 };
      byCat[c].total++;
      if (a.isCorrect) byCat[c].correct++;
    });
    container.innerHTML = Object.entries(byCat)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([cat, d]) => {
        const pct = Math.round((d.correct / d.total) * 100);
        return `<div class="cat-bar-row">
          <div class="lbl"><span>${escapeHTML(cat)}</span><span>${d.correct}/${d.total}</span></div>
          <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${pct}%"></div></div>
        </div>`;
      }).join("") || "<p class='muted'>No data</p>";
  }

  function evaluateAchievements({ accuracy, correct, total, avgTime }) {
    const got = [];
    if (accuracy === 100 && total > 0) got.push("perfect");
    if (avgTime < 10 && state.mode !== "practice" && total > 0) got.push("speed");
    if (state.bestStreak >= 5) got.push("fire");
    if (accuracy >= 80) got.push("sharp");
    if (state.mode === "survival" && state.lives > 0) got.push("survivor");
    if (state.mode === "exam" && accuracy >= 70) got.push("scholar");
    if (state.score >= 500) got.push("centurion");
    if (total >= 50) got.push("marathon");
    if (state.isDaily) got.push("daily");
    return got;
  }
  function persistAchievements(ids) {
    const have = new Set(LS.get(K.achievements, []));
    const fresh = ids.filter((id) => !have.has(id));
    ids.forEach((id) => have.add(id));
    LS.set(K.achievements, [...have]);
    if (fresh.length) {
      const a = ACHIEVEMENTS.find((x) => x.id === fresh[0]);
      if (a) setTimeout(() => toast(`🏅 Achievement unlocked: ${a.n}`, "good"), 1200);
    }
  }

  let reviewFilter = "all";
  function renderReview() {
    const list = $("#reviewList");
    const items = state.answers.filter((a) =>
      reviewFilter === "all" ? true : reviewFilter === "wrong" ? !a.isCorrect : a.isCorrect);
    if (!items.length) { list.innerHTML = "<p class='muted center'>Nothing here.</p>"; return; }
    list.innerHTML = items.map((a) => {
      const q = a.q;
      const chosenTxt = a.chosen == null ? "(no answer)" : q.options[a.chosen];
      const correctTxt = q.options[q.answer];
      return `<div class="review-item ${a.isCorrect ? "ok" : "no"}">
        <div class="ri-head">
          <span>${escapeHTML(q.category)} · ${q.difficulty}</span>
          <span>${a.isCorrect ? "✅ +" + a.points + " pts" : (a.skipped ? "⏭️ skipped" : "❌ 0 pts")}</span>
        </div>
        <div class="ri-q">${escapeHTML(q.question)}</div>
        ${q.code ? `<pre>${highlightPython(q.code)}</pre>` : ""}
        <div class="ri-ans">Your answer: <span class="tag ${a.isCorrect ? "ok-t" : "no-t"}">${escapeHTML(chosenTxt)}</span></div>
        ${!a.isCorrect ? `<div class="ri-ans">Correct answer: <span class="tag ok-t">${escapeHTML(correctTxt)}</span></div>` : ""}
        <div class="ri-exp">💡 ${escapeHTML(q.explanation)}</div>
      </div>`;
    }).join("");
  }

  function renderBookmarks() {
    const ids = getBookmarks();
    const qs = QUESTION_BANK.filter((q) => ids.includes(q.id));
    const actions = $("#bmActions");
    const list = $("#bookmarkList");
    if (!qs.length) {
      actions.innerHTML = "";
      list.innerHTML = "<p class='muted center'>No saved questions yet. Tap the 🔖 in a match to save one.</p>";
      return;
    }
    actions.innerHTML =
      `<button class="btn btn-primary" id="practiceBmBtn">🎯 Practice ${qs.length} Saved</button>
       <button class="btn btn-ghost btn-sm" id="clearBmBtn">🗑️ Clear Saved</button>`;
    $("#practiceBmBtn").addEventListener("click", () => {
      state.mode = "practice";
      state.isDaily = false;
      startQuiz(shuffle(qs));
    });
    $("#clearBmBtn").addEventListener("click", () =>
      confirmModal("Clear saved questions?", "This removes all your bookmarks.",
        () => { LS.del(K.bookmarks); renderBookmarks(); toast("Bookmarks cleared"); }, "Clear"));

    list.innerHTML = qs.map((q) => `<div class="review-item">
      <div class="ri-head">
        <span>${escapeHTML(q.category)} · ${q.difficulty}</span>
        <button class="ri-remove" data-id="${q.id}">Remove</button>
      </div>
      <div class="ri-q">${escapeHTML(q.question)}</div>
      ${q.code ? `<pre>${highlightPython(q.code)}</pre>` : ""}
      <div class="ri-ans">Answer: <span class="tag ok-t">${escapeHTML(q.options[q.answer])}</span></div>
      <div class="ri-exp">💡 ${escapeHTML(q.explanation)}</div>
    </div>`).join("");
    $$("#bookmarkList .ri-remove").forEach((b) =>
      b.addEventListener("click", () => { toggleBookmark(+b.dataset.id); renderBookmarks(); }));
  }

  function saveResult({ accuracy }) {
    const lb = LS.get(K.leaderboard, []);
    const total = state.answers.length;
    const correct = state.answers.filter((a) => a.isCorrect).length;
    lb.push({
      name: state.playerName || "Player",
      score: state.score, accuracy, correct, total,
      mode: state.isDaily ? "daily" : state.mode, date: Date.now(),
    });
    lb.sort((a, b) => b.score - a.score);
    LS.set(K.leaderboard, lb.slice(0, 50));
  }
  function renderLeaderboard() {
    const lb = LS.get(K.leaderboard, []);
    const body = $("#lbBody");
    if (!lb.length) {
      body.innerHTML = `<tr><td colspan="6" class="lb-empty">No scores yet. Play a match!</td></tr>`;
      return;
    }
    body.innerHTML = lb.map((r, i) => {
      const rank = i + 1;
      const cls = rank <= 3 ? "r" + rank : "";
      const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank;
      return `<tr>
        <td class="lb-rank ${cls}">${medal}</td>
        <td>${escapeHTML(r.name)}</td>
        <td><b>${r.score}</b></td>
        <td>${r.accuracy}%</td>
        <td style="text-transform:capitalize">${escapeHTML(r.mode)}</td>
        <td>${fmtDate(r.date)}</td>
      </tr>`;
    }).join("");
  }

  function updateStats({ correct, total }) {
    const s = LS.get(K.stats, {
      games: 0, totalQ: 0, totalCorrect: 0, bestScore: 0, bestStreak: 0, totalPoints: 0, byCat: {},
    });
    s.games++;
    s.totalQ += total;
    s.totalCorrect += correct;
    s.bestScore = Math.max(s.bestScore, state.score);
    s.bestStreak = Math.max(s.bestStreak, state.bestStreak);
    s.totalPoints += state.score;
    state.answers.forEach((a) => {
      const c = a.q.category;
      s.byCat[c] = s.byCat[c] || { correct: 0, total: 0 };
      s.byCat[c].total++;
      if (a.isCorrect) s.byCat[c].correct++;
    });
    LS.set(K.stats, s);
  }
  function renderStats() {
    const s = LS.get(K.stats, null);
    const grid = $("#statsGrid");
    if (!s || s.games === 0) {
      grid.innerHTML = "<p class='muted center' style='grid-column:1/-1'>No stats yet. Play your first match!</p>";
      $("#masteryBars").innerHTML = "";
    } else {
      const avgAcc = s.totalQ ? Math.round((s.totalCorrect / s.totalQ) * 100) : 0;
      const lvl = levelFromXp(getProfile().xp);
      grid.innerHTML =
        statCard("🎖️", "Lv " + lvl, "Level") +
        statCard("🎮", s.games, "Games Played") +
        statCard("❓", s.totalQ, "Questions") +
        statCard("✅", s.totalCorrect, "Correct") +
        statCard("🎯", avgAcc + "%", "Avg Accuracy") +
        statCard("⭐", s.bestScore, "Best Score") +
        statCard("🔥", s.bestStreak, "Best Streak") +
        statCard("💎", s.totalPoints, "Total Points");
      const entries = Object.entries(s.byCat).sort((a, b) => b[1].total - a[1].total);
      $("#masteryBars").innerHTML = entries.map(([cat, d]) => {
        const pct = Math.round((d.correct / d.total) * 100);
        return `<div class="cat-bar-row">
          <div class="lbl"><span>${escapeHTML(cat)}</span><span>${pct}% (${d.correct}/${d.total})</span></div>
          <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${pct}%"></div></div>
        </div>`;
      }).join("") || "<p class='muted'>No category data.</p>";
    }
    const have = new Set(LS.get(K.achievements, []));
    $("#achievementGallery").innerHTML = ACHIEVEMENTS.map((a) =>
      `<div class="badge ${have.has(a.id) ? "" : "locked"}" title="${a.d}">
        <span class="be">${a.e}</span>${a.n}</div>`).join("");
  }
  const statCard = (i, v, l) =>
    `<div class="stat-card"><div class="si">${i}</div><strong>${v}</strong><span>${l}</span></div>`;

  function renderHeroStats() {
    const s = LS.get(K.stats, null);
    const lb = LS.get(K.leaderboard, []);
    $("#hsGames").textContent = s ? s.games : 0;
    $("#hsBest").textContent = lb.length ? lb[0].score : 0;
    $("#hsAccuracy").textContent =
      (s && s.totalQ) ? Math.round((s.totalCorrect / s.totalQ) * 100) + "%" : "0%";
  }

  function shareResult() {
    const total = state.answers.length;
    const correct = state.answers.filter((a) => a.isCorrect).length;
    const accuracy = total ? Math.round((correct / total) * 100) : 0;
    const grade = gradeFor(accuracy);
    const text = `🐍 PyMaster Arena\nGrade ${grade.g} · ${state.score} pts · ${correct}/${total} (${accuracy}%)\nBest streak 🔥${state.bestStreak}. Can you beat me?`;
    if (navigator.share) {
      navigator.share({ title: "PyMaster Arena", text }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => toast("📋 Score copied to clipboard!", "good"))
        .catch(() => toast("Couldn't copy.", "bad"));
    } else {
      toast("Sharing not supported here.", "bad");
    }
  }

  function exportPDF() {
    if (!window.jspdf) { toast("PDF library not loaded yet…", "bad"); return; }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const W = doc.internal.pageSize.getWidth();
    const M = 40;
    let y = 50;

    const total = state.answers.length;
    const correct = state.answers.filter((a) => a.isCorrect).length;
    const accuracy = total ? Math.round((correct / total) * 100) : 0;
    const grade = gradeFor(accuracy);

    doc.setFillColor(108, 140, 255);
    doc.rect(0, 0, W, 90, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold").setFontSize(22);
    doc.text("PyMaster Arena - Result Report", M, 45);
    doc.setFont("helvetica", "normal").setFontSize(11);
    doc.text("Python Quiz Competition System", M, 66);

    y = 120;
    doc.setTextColor(20, 20, 30);
    doc.setFont("helvetica", "bold").setFontSize(14);
    doc.text("Summary", M, y); y += 22;

    doc.setFont("helvetica", "normal").setFontSize(11);
    const lines = [
      ["Player", state.playerName || "Player"],
      ["Date", fmtDate(Date.now())],
      ["Mode", state.isDaily ? "Daily Challenge" : state.mode],
      ["Difficulty", state.difficulty],
      ["Grade", grade.g + " - " + grade.h],
      ["Final Score", String(state.score) + " pts"],
      ["Correct", `${correct} / ${total}`],
      ["Accuracy", accuracy + "%"],
      ["Best Streak", String(state.bestStreak)],
    ];
    lines.forEach(([k, v]) => {
      doc.setFont("helvetica", "bold").text(k + ":", M, y);
      doc.setFont("helvetica", "normal").text(String(v), M + 110, y);
      y += 18;
    });

    y += 10;
    doc.setFont("helvetica", "bold").setFontSize(14);
    doc.text("Category Breakdown", M, y); y += 20;
    const byCat = {};
    state.answers.forEach((a) => {
      const c = a.q.category;
      byCat[c] = byCat[c] || { correct: 0, total: 0 };
      byCat[c].total++; if (a.isCorrect) byCat[c].correct++;
    });
    doc.setFont("helvetica", "normal").setFontSize(11);
    Object.entries(byCat).forEach(([cat, d]) => {
      const pct = Math.round((d.correct / d.total) * 100);
      doc.text(`${cat}: ${d.correct}/${d.total} (${pct}%)`, M, y); y += 16;
      if (y > 780) { doc.addPage(); y = 50; }
    });

    doc.addPage(); y = 50;
    doc.setFont("helvetica", "bold").setFontSize(14);
    doc.text("Answer Review", M, y); y += 22;

    state.answers.forEach((a, i) => {
      const q = a.q;
      if (y > 740) { doc.addPage(); y = 50; }
      doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(20, 20, 30);
      const qLines = doc.splitTextToSize(`${i + 1}. ${q.question}`, W - M * 2);
      doc.text(qLines, M, y); y += qLines.length * 14;

      if (q.code) {
        doc.setFont("courier", "normal").setFontSize(9).setTextColor(60, 60, 80);
        const codeLines = doc.splitTextToSize(q.code, W - M * 2);
        doc.text(codeLines, M, y); y += codeLines.length * 11 + 2;
      }

      doc.setFont("helvetica", "normal").setFontSize(10);
      const chosen = a.chosen == null ? "(no answer)" : q.options[a.chosen];
      if (a.isCorrect) doc.setTextColor(20, 150, 90); else doc.setTextColor(200, 50, 80);
      const yourLines = doc.splitTextToSize(`Your answer: ${chosen}`, W - M * 2);
      doc.text(yourLines, M, y); y += yourLines.length * 13;

      if (!a.isCorrect) {
        doc.setTextColor(20, 150, 90);
        const corrLines = doc.splitTextToSize(`Correct: ${q.options[q.answer]}`, W - M * 2);
        doc.text(corrLines, M, y); y += corrLines.length * 13;
      }

      doc.setTextColor(90, 90, 110).setFont("helvetica", "italic").setFontSize(9);
      const expLines = doc.splitTextToSize("Explanation: " + q.explanation, W - M * 2);
      doc.text(expLines, M, y); y += expLines.length * 12 + 10;
      doc.setFont("helvetica", "normal");
    });

    const pages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p);
      doc.setFontSize(9).setTextColor(150, 150, 160);
      doc.text(`PyMaster Arena - Page ${p}/${pages}`, W / 2, 820, { align: "center" });
    }

    const fname = `PyMaster_Report_${(state.playerName || "Player").replace(/\s+/g, "_")}.pdf`;
    doc.save(fname);
    toast("📄 PDF report downloaded!", "good");
  }

  function launchConfetti() {
    const canvas = $("#confettiCanvas");
    const ctx = canvas.getContext("2d");
    canvas.width = innerWidth; canvas.height = innerHeight;
    const colors = ["#6c8cff", "#8a6cff", "#20e3b2", "#ffcf5c", "#ff5c7a"];
    const pieces = Array.from({ length: 140 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * canvas.height,
      r: 4 + Math.random() * 6,
      c: colors[Math.floor(Math.random() * colors.length)],
      vy: 2 + Math.random() * 4,
      vx: -2 + Math.random() * 4,
      rot: Math.random() * Math.PI,
      vr: -0.2 + Math.random() * 0.4,
    }));
    let frames = 0;
    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((p) => {
        p.y += p.vy; p.x += p.vx; p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 1.6);
        ctx.restore();
      });
      frames++;
      if (frames < 220) requestAnimationFrame(draw);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    draw();
  }

  function bindGlobal() {
    $$("[data-nav]").forEach((el) =>
      el.addEventListener("click", () => navigate(el.dataset.nav)));
    $("#menuToggle").addEventListener("click", () => $("#navLinks").classList.toggle("open"));

    $("#themeToggle").addEventListener("click", () => {
      const cur = document.documentElement.dataset.theme;
      applyTheme(cur === "dark" ? "light" : "dark");
    });
    $("#soundToggle").addEventListener("click", () => {
      soundOn = !soundOn;
      LS.set(K.sound, soundOn);
      $("#soundToggle").textContent = soundOn ? "🔊" : "🔇";
      toast(soundOn ? "Sound on" : "Sound muted");
    });

    $("#dailyBtn").addEventListener("click", startDaily);

    $("#nextBtn").addEventListener("click", nextQuestion);
    $("#quitBtn").addEventListener("click", () =>
      confirmModal("Quit match?", "Your progress in this match will be lost.",
        () => { clearInterval(state.timer); navigate("setup"); }, "Quit"));

    $("#ll5050").addEventListener("click", useFifty);
    $("#llHint").addEventListener("click", useHint);
    $("#llSkip").addEventListener("click", useSkip);

    $("#bookmarkBtn").addEventListener("click", () => {
      const q = state.questions[state.index];
      if (!q) return;
      const on = toggleBookmark(q.id);
      updateBookmarkBtn();
      sfx.click();
      toast(on ? "🔖 Question saved" : "Removed from saved");
    });
    $("#pauseBtn").addEventListener("click", pauseQuiz);
    $("#resumeBtn").addEventListener("click", resumeQuiz);
    $("#pauseQuitBtn").addEventListener("click", () => {
      resumeQuiz(); clearInterval(state.timer); navigate("setup");
    });

    $("#reviewBtn").addEventListener("click", () => { renderReview(); navigate("review"); });
    $("#pdfBtn").addEventListener("click", exportPDF);
    $("#shareBtn").addEventListener("click", shareResult);
    $("#replayBtn").addEventListener("click", () => navigate("setup"));
    $("#backToResult").addEventListener("click", () => navigate("result"));

    $$(".review-filter .pill").forEach((p) =>
      p.addEventListener("click", () => {
        $$(".review-filter .pill").forEach((x) => x.classList.remove("selected"));
        p.classList.add("selected");
        reviewFilter = p.dataset.rf;
        renderReview();
      }));

    $("#clearLbBtn").addEventListener("click", () =>
      confirmModal("Clear leaderboard?", "This removes all saved scores on this device.",
        () => { LS.del(K.leaderboard); renderLeaderboard(); toast("Leaderboard cleared"); }, "Clear"));
    $("#resetStatsBtn").addEventListener("click", () =>
      confirmModal("Reset all data?", "This clears stats, XP, achievements, bookmarks and leaderboard.",
        () => {
          [K.stats, K.leaderboard, K.profile, K.achievements, K.bookmarks, K.daily].forEach(LS.del);
          renderStats(); renderLevelChip(); toast("All data reset");
        }, "Reset"));

    document.addEventListener("keydown", (e) => {
      if (!$("#screen-quiz").classList.contains("active")) return;
      if (state.paused && e.key !== "Escape") { if (e.key.toLowerCase() === "p") resumeQuiz(); return; }
      if (["1", "2", "3", "4"].includes(e.key) && !state.answered) {
        const btn = $$("#answersWrap .answer")[+e.key - 1];
        if (btn && !btn.disabled) btn.click();
      } else if (e.key === "Enter" && !$("#nextBtn").disabled) {
        nextQuestion();
      } else if (e.key.toLowerCase() === "h") {
        useHint();
      } else if (e.key.toLowerCase() === "b") {
        $("#bookmarkBtn").click();
      } else if (e.key.toLowerCase() === "p") {
        state.paused ? resumeQuiz() : pauseQuiz();
      }
    });

    addEventListener("resize", () => {
      const c = $("#confettiCanvas");
      c.width = innerWidth; c.height = innerHeight;
    });
  }

  function init() {
    applyTheme(LS.get(K.theme, "dark"));
    $("#soundToggle").textContent = soundOn ? "🔊" : "🔇";
    bindSetup();
    bindGlobal();
    renderHeroStats();
    renderXp();
    renderDaily();
    renderLevelChip();
    updateSetupSummary();
  }

  document.addEventListener("DOMContentLoaded", init);
})();

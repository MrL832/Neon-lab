/* =========================================================================
   Neon Lab — KS3 maths revision game
   Plain HTML / CSS / vanilla JS. No build tools, no dependencies.

   Structure of this file:
     1. Tiny helpers
     2. High-score storage (localStorage)
     3. Sound engine (Web Audio API)
     4. Game config (modes, difficulties)
     5. State
     6. Question generators  (Like Terms, Powers, Rounding, Factors)
     7. Rendering + interaction
     8. Game flow / main loop
     9. Boot
   ========================================================================= */

/* ------------------------------------------------------------------ *
 * 1. Helpers
 * ------------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);

const randInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/** Return a shuffled copy of an array (Fisher–Yates). */
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Wrap a value in a <sup> tag for exponents. */
const sup = (n) => `<sup>${n}</sup>`;
/** A power like 3² → "3<sup>2</sup>". Handles negative exponents with a minus sign. */
function pw(base, exp) {
  const e = typeof exp === "number" && exp < 0 ? "−" + Math.abs(exp) : exp;
  return `${base}${sup(e)}`;
}

/**
 * Format an algebraic term, e.g. (3,"x") → "3x", (1,"x") → "x",
 * (-1,"x") → "−x", (5,"") → "5".
 */
function fmtTerm(coef, variable) {
  if (variable === "") return String(coef);           // constant
  if (coef === 1) return variable;
  if (coef === -1) return "−" + variable;
  if (coef < 0) return "−" + Math.abs(coef) + variable;
  return coef + variable;
}

/* String-aware / epsilon-safe rounding so we never print 4.999999.
   Uses the classic "shift via exponent string" trick. */
function roundToDP(num, dp) {
  const shifted = Number(num + "e" + dp);
  return Number(Math.round(shifted) + "e-" + dp);
}
function truncToDP(num, dp) {
  const shifted = Number(num + "e" + dp);
  return Number(Math.trunc(shifted) + "e-" + dp);
}
/** Fixed-decimal string, preserving trailing zeros (4.5 → "4.50" at 2 d.p.). */
const fmtDP = (num, dp) => num.toFixed(dp);

/* ------------------------------------------------------------------ *
 * 2. High-score storage
 * ------------------------------------------------------------------ */
const Store = {
  key(mode, diff) { return `neonlab_best_${mode}_${diff}`; },
  get(mode, diff) {
    try { return Number(localStorage.getItem(this.key(mode, diff))) || 0; }
    catch (e) { return 0; }
  },
  set(mode, diff, value) {
    try { localStorage.setItem(this.key(mode, diff), String(value)); }
    catch (e) { /* storage may be disabled — ignore */ }
  },
};

/* ------------------------------------------------------------------ *
 * 3. Sound engine — subtle procedural blips via Web Audio API
 * ------------------------------------------------------------------ */
const Sound = (() => {
  let ctx = null;
  let muted = false;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { ctx = null; }
    }
    if (ctx && ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  /** Play one enveloped tone. `gain` kept low so effects stay subtle. */
  function tone(freq, delay, dur, type = "sine", gain = 0.14) {
    const c = ensure();
    if (!c || muted) return;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t0 = c.currentTime + delay;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  return {
    setMuted(m) { muted = m; },
    isMuted() { return muted; },
    unlock() { ensure(); },                       // call on first user gesture
    merge()   { tone(520, 0, 0.12, "triangle"); tone(784, 0.07, 0.15, "triangle", 0.11); },
    correct() { tone(880, 0, 0.10, "sine"); tone(1320, 0.06, 0.16, "sine", 0.11); },
    wrong()   { tone(150, 0, 0.26, "sawtooth", 0.15); tone(96, 0.04, 0.30, "square", 0.09); },
    chord()   { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.06, 0.55, "triangle", 0.11)); },
  };
})();

/* ------------------------------------------------------------------ *
 * 4. Config
 * ------------------------------------------------------------------ */
const MODES = [
  { id: "likes",    name: "Like Terms", desc: "Merge matching terms" },
  { id: "powers",   name: "Powers",     desc: "Indices & index laws" },
  { id: "rounding", name: "Rounding",   desc: "Decimal precision" },
  { id: "factors",  name: "Factors",    desc: "Crack the lock" },
  { id: "chaos",    name: "Chaos Mix",  desc: "All modes shuffled" },
];
const DIFFS = [
  { id: "easy",   name: "Easy" },
  { id: "medium", name: "Medium" },
  { id: "hard",   name: "Hard" },
];
const MODE_NAME = Object.fromEntries(MODES.map((m) => [m.id, m.name]));

/* Score awarded per action (multiplied by the combo multiplier). */
const POINTS = { merge: 25, clear: 110, answer: 100, factor: 15, vault: 160, chaosWave: 200 };
const MAX_LIVES = 3;
const MAX_MULT = 5;

/* ------------------------------------------------------------------ *
 * 5. State
 * ------------------------------------------------------------------ */
const S = {
  // menu selection
  mode: "likes",
  difficulty: "easy",

  // run state
  running: false,
  score: 0,
  streak: 0,            // consecutive correct actions (drives combo)
  lives: MAX_LIVES,
  clears: 0,            // waves cleared this run
  correctCount: 0,      // answered correctly (for accuracy)
  totalAnswered: 0,
  missed: [],           // { prompt, correct }

  // active question
  activeMode: "likes",
  qRemain: 0,           // ms left on the current question
  lastTs: null,         // last frame timestamp (for delta timing)
  qDuration: 0,         // question length in seconds (for the bar %)
  transitioning: false,
  timedOut: false,
  missRecorded: false,
  question: null,       // { prompt, correctHTML } used for the summary

  // mode-specific scratch data
  likes: null,          // { tiles:[{id,coef,variable}], sel }
  factors: null,        // { target, tiles:[{n,isFactor,found}], remaining }
  lastChaos: null,
};

/* DOM refs (queried once) */
const el = {
  timerBar: $("timer-bar"),
  playArea: $("play-area"),
  modeBanner: $("mode-banner"),
  hudScore: $("hud-score"),
  hudCombo: $("hud-combo"),
  hudLives: $("hud-lives"),
};

/* ------------------------------------------------------------------ *
 * 6. Question generators
 * ------------------------------------------------------------------ */

/* ---------- 6a. Like Terms ---------- */
/** Build a board of 6–8 tiles made of 3–4 mergeable pairs. */
function genLikeTerms(diff) {
  const pool = { easy: ["x", "y", ""], medium: ["x", "y", "x²", "y²", ""], hard: ["x", "y", "x²", ""] }[diff];
  const pairCount = Math.min(randInt(3, 4), pool.length);      // 6–8 tiles
  const vars = shuffle(pool).slice(0, pairCount);

  const coef = () => {
    if (diff === "easy") return randInt(1, 5);
    if (diff === "medium") return randInt(1, 9);
    return randInt(1, 9);
  };

  const tiles = [];
  let id = 0;
  for (const v of vars) {
    const a = coef();
    // Hard occasionally adds a negative term (can cancel to zero).
    let b = diff === "hard" && Math.random() < 0.5 ? -coef() : coef();
    tiles.push({ id: id++, coef: a, variable: v });
    tiles.push({ id: id++, coef: b, variable: v });
  }
  return { tiles: shuffle(tiles), sel: null };
}

/** True while at least two tiles share the same variable (i.e. can still merge). */
function hasMergeable(tiles) {
  const counts = {};
  for (const t of tiles) counts[t.variable] = (counts[t.variable] || 0) + 1;
  return Object.values(counts).some((c) => c >= 2);
}

/* ---------- 6b. Powers & Indices ---------- */
/** Build 3 distinct wrong answers for an exponent expression `${v}^exp`. */
function expDistractors(v, correctExp, count) {
  const out = [];
  for (let d = 1; out.length < count && d <= 12; d++) {
    for (const e of [correctExp + d, correctExp - d]) {
      if (e === correctExp) continue;
      const key = `${v}^${e}`;
      if (!out.some((o) => o.key === key)) out.push({ key, html: pw(v, e) });
      if (out.length >= count) break;
    }
  }
  return out;
}

/** Evaluate an integer power, both directions (value→expression and expression→value). */
function genEvalPower(combos) {
  let pair;
  do { pair = pick(combos); } while (Math.pow(pair[0], pair[1]) > 150);
  const [b, e] = pair;
  const val = Math.pow(b, e);

  // 30% of the time ask the value, otherwise ask which expression matches the value.
  if (Math.random() < 0.3) {
    const correct = { key: "v" + val, html: String(val), ok: true };
    const vals = [];
    for (let bb = 2; bb <= 6; bb++)
      for (let ee = 2; ee <= 6; ee++) {
        const v = Math.pow(bb, ee);
        if (v !== val && v <= 150) vals.push(v);
      }
    const uniq = [...new Set(vals)].sort((x, y) => Math.abs(x - val) - Math.abs(y - val));
    const wrongs = uniq.slice(0, 3).map((v) => ({ key: "v" + v, html: String(v) }));
    return { prompt: `What is ${pw(b, e)}?`, choices: orderChoices(correct, wrongs), correctHTML: String(val), layout: "cards" };
  }

  const correct = { key: `${b}^${e}`, html: pw(b, e), ok: true };
  const pool = [];
  for (let bb = 2; bb <= 6; bb++)
    for (let ee = 2; ee <= 6; ee++) {
      const v = Math.pow(bb, ee);
      if (v === val || v > 150) continue;
      pool.push({ key: `${bb}^${ee}`, html: pw(bb, ee), v });
    }
  pool.sort((x, y) => Math.abs(x.v - val) - Math.abs(y.v - val));
  const wrongs = [];
  for (const c of pool) {
    if (wrongs.length >= 3) break;
    if (!wrongs.some((w) => w.key === c.key) && c.key !== correct.key) wrongs.push({ key: c.key, html: c.html });
  }
  return { prompt: `Which expression equals <b>${val}</b>?`, choices: orderChoices(correct, wrongs), correctHTML: correct.html, layout: "cards" };
}

/** Easy index work: x²↔x×x, x³↔x×x×x. */
function genAlgebraMultiplyEasy() {
  const v = pick(["x", "y"]);
  if (Math.random() < 0.5) {
    const correct = { key: "expand", html: `${v} × ${v}`, ok: true };
    const wrongs = [
      { key: "sum", html: `${v} + ${v}` },
      { key: "two", html: `2${v}` },
      { key: "cube", html: `${v} × ${v} × ${v}` },
    ];
    return { prompt: `Which is the same as ${v}${sup(2)}?`, choices: orderChoices(correct, wrongs), correctHTML: correct.html, layout: "cards" };
  }
  const correct = { key: "sq", html: `${v}${sup(2)}`, ok: true };
  const wrongs = [
    { key: "sum", html: `${v} + ${v}` },
    { key: "two", html: `2${v}` },
    { key: "cube", html: `${v}${sup(3)}` },
  ];
  return { prompt: `Which is the same as ${v} × ${v}?`, choices: orderChoices(correct, wrongs), correctHTML: correct.html, layout: "cards" };
}

/** Index law: xª × xᵇ = xª⁺ᵇ. */
function genAlgebraMultiply() {
  const v = pick(["x", "y"]);
  const a = randInt(2, 5);
  const b = randInt(2, 5);
  const res = a + b;
  const correct = { key: `${v}^${res}`, html: pw(v, res), ok: true };
  return {
    prompt: `Simplify: ${pw(v, a)} × ${pw(v, b)}`,
    choices: orderChoices(correct, expDistractors(v, res, 3)),
    correctHTML: correct.html,
    layout: "cards",
  };
}

/** Index law: xª ÷ xᵇ = xª⁻ᵇ (Hard). */
function genAlgebraDivide() {
  const v = pick(["x", "y"]);
  const a = randInt(4, 7);
  const b = randInt(1, a - 1);
  const res = a - b;
  const correct = { key: `${v}^${res}`, html: pw(v, res), ok: true };
  return {
    prompt: `Simplify: ${pw(v, a)} ÷ ${pw(v, b)}`,
    choices: orderChoices(correct, expDistractors(v, res, 3)),
    correctHTML: correct.html,
    layout: "cards",
  };
}

/** Zero index: n⁰ = 1 (Hard). */
function genZeroIndex() {
  const v = pick(["x", "y"]);
  const correct = { key: "one", html: "1", ok: true };
  const wrongs = [
    { key: "zero", html: "0" },
    { key: "var", html: v },
    { key: "vsq", html: pw(v, 2) },
  ];
  return { prompt: `Simplify: ${pw(v, 0)}`, choices: orderChoices(correct, wrongs), correctHTML: correct.html, layout: "cards" };
}

/** Negative index + multi-term: x⁻² × x⁵ = x³ (Hard). */
function genAlgebraMulti() {
  const v = pick(["x", "y"]);
  const a = randInt(3, 6);
  const b = -randInt(1, 3);
  const res = a + b;
  const correct = { key: `${v}^${res}`, html: pw(v, res), ok: true };
  return {
    prompt: `Simplify: ${pw(v, a)} × ${pw(v, b)}`,
    choices: orderChoices(correct, expDistractors(v, res, 3)),
    correctHTML: correct.html,
    layout: "cards",
  };
}

function genPowers(diff) {
  const low = [[2, 2], [3, 2], [4, 2], [5, 2], [2, 3], [3, 3]];
  const high = low.concat([[2, 4], [2, 5], [2, 6], [4, 3], [5, 3]]);

  if (diff === "easy") {
    return Math.random() < 0.5 ? genEvalPower(low) : genAlgebraMultiplyEasy();
  }
  if (diff === "medium") {
    return Math.random() < 0.55 ? genEvalPower(high) : genAlgebraMultiply();
  }
  // hard
  const r = Math.random();
  if (r < 0.22) return genEvalPower(high);
  if (r < 0.46) return genZeroIndex();
  if (r < 0.72) return genAlgebraDivide();
  return genAlgebraMulti();
}

/* ---------- 6c. Rounding ---------- */
function genRounding(diff) {
  let dp, frac, trap = false;
  if (diff === "easy") {
    dp = pick([0, 1]);
    frac = dp === 0 ? pick([1, 2]) : pick([2, 3]);
  } else if (diff === "medium") {
    dp = pick([1, 2]);
    frac = dp === 1 ? pick([2, 3]) : pick([3, 4]);
  } else {
    dp = 2;                                  // hard: mostly 2 d.p. carry-over traps
    if (Math.random() < 0.55) { trap = true; frac = 3; }
    else frac = pick([3, 4]);
  }

  const intPart = randInt(1, 49);
  let digits = "";
  if (trap) {
    digits = "99" + String(randInt(5, 9));   // e.g. .996 — rounding carries over
  } else {
    for (let i = 0; i < frac; i++) {
      // Force the digit at the rounding position to be non-zero so rounding matters.
      digits += i === dp ? String(randInt(1, 9)) : String(randInt(0, 9));
    }
  }
  const numStr = `${intPart}.${digits}`;
  const num = parseFloat(numStr);

  const correctVal = roundToDP(num, dp);
  const correctStr = fmtDP(correctVal, dp);

  // Realistic mistakes: truncating, wrong place value, wrong precision, always up/down.
  const candidates = [
    fmtDP(truncToDP(num, dp), dp),                       // truncation
    fmtDP(roundToDP(num, Math.max(0, dp - 1)), Math.max(0, dp - 1)), // rounded too coarsely
    fmtDP(roundToDP(num, dp + 1), dp + 1),               // kept too much precision
    fmtDP(Math.ceil(num), dp),                           // always round up
    fmtDP(Math.floor(num), dp),                          // always round down
    numStr,                                              // unchanged
  ];
  const seen = new Set([correctStr]);
  const wrongs = [];
  for (const s of candidates) {
    if (wrongs.length >= 2) break;
    if (!seen.has(s)) { seen.add(s); wrongs.push({ key: "r" + s, html: s }); }
  }
  // Safety net so we always have exactly three buttons.
  let pad = 1;
  while (wrongs.length < 2) {
    const s = fmtDP(correctVal + pad * Math.pow(10, -dp), dp);
    if (!seen.has(s)) { seen.add(s); wrongs.push({ key: "r" + s, html: s }); }
    pad++;
  }

  const place = dp === 0 ? "the nearest whole number" : `${dp} decimal place${dp > 1 ? "s" : ""}`;
  const correct = { key: "correct", html: correctStr, ok: true };
  return {
    prompt: `Round <b>${numStr}</b> to ${place}`,
    choices: orderChoices(correct, wrongs),
    correctHTML: correctStr,
    layout: "cards-3",
  };
}

/* ---------- 6d. Factors ---------- */
const FACTOR_POOLS = {
  easy:   [12, 14, 15, 16, 18, 20, 21, 22, 24, 28],
  medium: [28, 30, 32, 33, 34, 35, 38, 39, 40, 42, 44, 45, 46, 50, 51, 52, 54, 55, 56, 57, 58],
  hard:   [62, 63, 65, 68, 69, 74, 75, 76, 77, 78, 82, 85, 86, 87, 91, 92, 93, 94, 95, 98, 99],
};

function factorsOf(n) {
  const f = [];
  for (let i = 1; i <= n; i++) if (n % i === 0) f.push(i);
  return f;
}

function genFactors(diff) {
  // Pick a target whose factor count fits a 6–9 tile board.
  let target, factors;
  do {
    target = pick(FACTOR_POOLS[diff]);
    factors = factorsOf(target);
  } while (factors.length < 4 || factors.length > 8);

  const fset = new Set(factors);
  // Non-factor distractors, biased to small "near-factor" numbers.
  const cand = [];
  for (let n = 2; n <= Math.min(target - 1, 34); n++) if (!fset.has(n)) cand.push(n);
  shuffle(cand);
  const distractorCount = Math.min(3, Math.max(1, 9 - factors.length));
  const distractors = cand.slice(0, distractorCount);

  const tiles = shuffle([
    ...factors.map((n) => ({ n, isFactor: true, found: false })),
    ...distractors.map((n) => ({ n, isFactor: false, found: false })),
  ]);
  return { target, tiles, remaining: factors.length };
}

/* ------------------------------------------------------------------ *
 * 7. Rendering + interaction
 * ------------------------------------------------------------------ */

/** Shuffle a correct answer together with its wrong answers. */
function orderChoices(correct, wrongs) {
  return shuffle([correct, ...wrongs]);
}

/** Build a generic quiz question (Powers / Rounding). */
function renderQuiz(q) {
  S.question = { prompt: q.prompt, correctHTML: q.correctHTML };
  el.playArea.innerHTML = `
    <div class="prompt">${q.prompt}</div>
    <div class="hint">Tap the correct answer</div>
    <div class="grid ${q.layout}">
      ${q.choices.map((c, i) => `<button class="card" data-i="${i}">${c.html}</button>`).join("")}
    </div>`;

  el.playArea.querySelectorAll(".card").forEach((btn) => {
    btn.addEventListener("click", () => onCardClick(q.choices[Number(btn.dataset.i)], btn, q));
  });
}

function onCardClick(choice, btn, q) {
  if (!S.running || S.transitioning) return;
  if (choice.ok) {
    btn.classList.add("good");
    Sound.correct();
    const gain = registerCorrect(POINTS.answer);
    showFeedback(`Correct! +${gain}`, "good");
    nextQuestion(650);
  } else {
    btn.classList.add("bad");
    Sound.wrong();
    recordMiss(q.prompt, q.correctHTML);
    S.totalAnswered++;
    resetStreak();
    showFeedback(`Answer: ${q.correctHTML}`, "bad");
    const over = loseLife();
    if (!over) nextQuestion(900);
  }
}

/** Build a Like Terms board. */
function renderLikeTerms() {
  const L = S.likes;
  S.question = { prompt: "Combine the like terms", correctHTML: "Merge every matching pair" };
  el.playArea.innerHTML = `
    <div class="prompt">Combine the like terms</div>
    <div class="hint">Tap two tiles with the same variable to merge</div>
    <div class="grid tiles" id="tile-wrap">
      ${L.tiles.map((t) =>
        `<button class="tile" data-id="${t.id}">${fmtTerm(t.coef, t.variable)}</button>`).join("")}
    </div>`;
  paintSelection();

  el.playArea.querySelectorAll(".tile").forEach((btn) => {
    btn.addEventListener("click", () => onTileClick(Number(btn.dataset.id)));
  });
}

/** Reflect current selection without re-rendering the whole board. */
function paintSelection() {
  el.playArea.querySelectorAll(".tile").forEach((btn) => {
    btn.classList.toggle("sel", S.likes.sel !== null && Number(btn.dataset.id) === S.likes.sel);
  });
}

function onTileClick(id) {
  if (!S.running || S.transitioning) return;
  const L = S.likes;

  // First tap — just select it.
  if (L.sel === null) { L.sel = id; paintSelection(); return; }
  // Tapping the same tile again deselects.
  if (L.sel === id) { L.sel = null; paintSelection(); return; }

  const a = L.tiles.find((t) => t.id === L.sel);
  const b = L.tiles.find((t) => t.id === id);

  if (a.variable === b.variable) {
    // ---- Successful merge ----
    const sum = a.coef + b.coef;
    Sound.merge();
    bumpStreak();
    const gain = addScore(POINTS.merge);
    showFeedback(`${fmtTerm(a.coef, a.variable)} ${b.coef < 0 ? "−" : "+"} ${fmtTerm(Math.abs(b.coef), b.variable)} = ${sum === 0 ? "0" : fmtTerm(sum, a.variable)}  +${gain}`, "good");
    L.sel = null;

    if (sum === 0) {
      // Cancelled out — both tiles vanish.
      L.tiles = L.tiles.filter((t) => t.id !== a.id && t.id !== b.id);
    } else {
      a.coef = sum;
      L.tiles = L.tiles.filter((t) => t.id !== b.id);
    }
    renderLikeTerms();

    if (!hasMergeable(L.tiles)) onWaveClear();
  } else {
    // ---- Mismatch: flash both, drop a life, reset combo ----
    Sound.wrong();
    L.sel = null;
    paintSelection();
    flashTiles([a.id, b.id]);
    resetStreak();
    loseLife();
  }
}

/** Briefly flash the given tiles red. */
function flashTiles(ids) {
  ids.forEach((id) => {
    const node = el.playArea.querySelector(`.tile[data-id="${id}"]`);
    if (node) node.classList.add("bad");
  });
  setTimeout(() => {
    ids.forEach((id) => {
      const node = el.playArea.querySelector(`.tile[data-id="${id}"]`);
      if (node) node.classList.remove("bad");
    });
  }, 380);
}

/** Build a Factors board. */
function renderFactors() {
  const F = S.factors;
  const factorList = F.tiles.filter((t) => t.isFactor).map((t) => t.n).sort((x, y) => x - y);
  S.question = { prompt: `Factors of ${F.target}`, correctHTML: factorList.join(", ") };
  el.playArea.innerHTML = `
    <div class="prompt">Crack the lock — tap every factor of <b>${F.target}</b></div>
    <div class="hint">Avoid the decoys!</div>
    <div class="grid tiles" id="factor-wrap">
      ${F.tiles.map((t) => `<button class="tile num" data-n="${t.n}">${t.n}</button>`).join("")}
    </div>`;

  el.playArea.querySelectorAll(".tile").forEach((btn) => {
    btn.addEventListener("click", () => onFactorClick(Number(btn.dataset.n), btn));
  });
}

function onFactorClick(n, btn) {
  if (!S.running || S.transitioning) return;
  const tile = S.factors.tiles.find((t) => t.n === n);
  if (!tile || tile.found) return;

  if (tile.isFactor) {
    tile.found = true;
    tile.wrong = false;
    btn.classList.add("good");
    btn.classList.remove("bad");
    Sound.merge();
    bumpStreak();
    addScore(POINTS.factor);
    S.factors.remaining--;

    if (S.factors.remaining === 0) {
      // Vault cracked!
      Sound.chord();
      const gain = registerCorrect(POINTS.vault);
      showFeedback(`Vault cracked! +${gain}`, "good");
      nextQuestion(800);
    }
  } else {
    tile.wrong = true;
    btn.classList.add("bad");
    Sound.wrong();
    resetStreak();
    showFeedback("Not a factor!", "bad");
    loseLife();
    // (Board stays until solved or the timer runs out.)
  }
}

/* ------------------------------------------------------------------ *
 * 8. Game flow
 * ------------------------------------------------------------------ */

/* --- Combo / score --- */
function currentMultiplier() {
  return Math.max(1, Math.min(1 + Math.floor(S.streak / 2), MAX_MULT));
}
function bumpStreak() { S.streak++; updateHUD(); }
function resetStreak() { S.streak = 0; updateHUD(); }

function addScore(base) {
  const gain = Math.round(base * currentMultiplier());
  S.score += gain;
  updateHUD();
  return gain;
}

/** Award for an answered-correctly question (feeds accuracy + combo + score). */
function registerCorrect(points) {
  S.correctCount++;
  S.totalAnswered++;
  bumpStreak();
  return addScore(points);
}

/* --- Lives --- */
function loseLife() {
  S.lives--;
  updateHUD();
  if (S.lives <= 0) {
    recordMissIfNeeded();
    endGame();
    return true;
  }
  return false;
}

/* --- Missed-question bookkeeping --- */
function recordMiss(prompt, correct) {
  S.missed.push({ prompt, correct });
  S.missRecorded = true;
}
function recordMissIfNeeded() {
  if (S.missRecorded || !S.question) return;
  recordMiss(S.question.prompt, S.question.correctHTML);
}

/* --- Wave cleared --- */
function onWaveClear() {
  Sound.chord();
  const gain = registerCorrect(POINTS.clear);
  S.clears++;
  let extra = 0;
  if (S.mode === "chaos" && S.clears % 3 === 0) extra = addScore(POINTS.chaosWave);
  showFeedback(`Wave cleared! +${gain}${extra ? `  Wave bonus +${extra}` : ""}`, "good");
  nextQuestion(800);
}

/* --- Question timer length (seconds) --- */
/* Generous timings — this is a revision game, not a reflex test.
   Board modes (Like Terms, Factors) need extra time to scan every tile. */
function qDuration(mode, diff) {
  const base = { easy: 45, medium: 35, hard: 26 }[diff];
  return (mode === "likes" || mode === "factors") ? base + 20 : base;
}

/* --- Build + show the next question --- */
function generateQuestion() {
  let m = S.mode;
  if (S.mode === "chaos") {
    const options = MODES.map((x) => x.id).filter((x) => x !== "chaos" && x !== S.lastChaos);
    m = pick(options);
    S.lastChaos = m;
  }
  S.activeMode = m;

  // Update banner.
  el.modeBanner.textContent = `${MODE_NAME[m]} · ${S.difficulty.toUpperCase()}`;

  S.missRecorded = false;
  S.timedOut = false;

  if (m === "likes") {
    S.likes = genLikeTerms(S.difficulty);
    renderLikeTerms();
  } else if (m === "powers") {
    renderQuiz(genPowers(S.difficulty));
  } else if (m === "rounding") {
    renderQuiz(genRounding(S.difficulty));
  } else {
    S.factors = genFactors(S.difficulty);
    renderFactors();
  }

  // Start the countdown (timed by frame deltas, so it doesn't rely on the
  // rAF clock and performance.now() sharing the same time origin).
  S.qDuration = qDuration(m, S.difficulty);
  S.qRemain = S.qDuration * 1000;
  S.lastTs = null;
  S.transitioning = false;
  setTimer(100);
}

/** Freeze the timer, then show the next question after a short beat. */
function nextQuestion(delay = 700) {
  S.transitioning = true;
  setTimeout(() => { if (S.running) generateQuestion(); }, delay);
}

/* --- Timer expiry --- */
function handleTimeout() {
  Sound.wrong();
  showFeedback("Time's up!", "bad");
  resetStreak();
  S.totalAnswered++;
  recordMissIfNeeded();
  const over = loseLife();
  if (!over) nextQuestion(900);
}

/* --- Countdown bar --- */
function setTimer(pct) {
  el.timerBar.style.width = Math.max(0, Math.min(100, pct)) + "%";
  el.timerBar.classList.toggle("danger", pct <= 25);
  el.timerBar.classList.toggle("warn", pct > 25 && pct <= 50);
}

/* --- Main loop --- */
function tick(ts) {
  requestAnimationFrame(tick);

  // Track the frame-to-frame delta from a SINGLE clock source.
  const dt = S.lastTs === null ? 0 : ts - S.lastTs;
  S.lastTs = ts;

  if (!S.running || S.transitioning || S.timedOut) return;

  // Only ever accumulate frame deltas — never compare the rAF timestamp with
  // performance.now(), which may sit on a different time origin.
  // Skip absurd gaps (e.g. tab was backgrounded) so the timer pauses instead
  // of instantly expiring.
  if (dt > 0 && dt < 5000) S.qRemain -= dt;
  if (S.qRemain < 0) S.qRemain = 0;

  setTimer((S.qRemain / (S.qDuration * 1000)) * 100);
  if (S.qRemain <= 0) { S.timedOut = true; handleTimeout(); }
}

/* --- HUD --- */
function updateHUD() {
  el.hudScore.textContent = S.score;
  el.hudCombo.textContent = "x" + currentMultiplier();
  el.hudLives.innerHTML = "";
  for (let i = 0; i < MAX_LIVES; i++) {
    const s = document.createElement("span");
    s.className = "heart" + (i < S.lives ? " on" : "");
    s.textContent = "♥";
    el.hudLives.appendChild(s);
  }
}

/* --- Floating feedback text --- */
let feedbackTimer = null;
function showFeedback(text, type) {
  let node = document.getElementById("feedback");
  if (!node) {
    node = document.createElement("div");
    node.id = "feedback";
    node.className = "feedback";
    document.body.appendChild(node);
  }
  node.className = "feedback " + type;
  node.innerHTML = text;
  // Force reflow so the transition replays when reusing the node.
  void node.offsetWidth;
  node.classList.add("show");
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => node.classList.remove("show"), 900);
}

/* --- Screens --- */
function showScreen(name) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  $("screen-" + name).classList.add("active");
}

/* --- Run lifecycle --- */
function startGame() {
  Sound.unlock();
  S.running = true;
  S.score = 0;
  S.streak = 0;
  S.lives = MAX_LIVES;
  S.clears = 0;
  S.correctCount = 0;
  S.totalAnswered = 0;
  S.missed = [];
  S.lastChaos = null;
  S.transitioning = false;

  updateHUD();
  showScreen("game");
  generateQuestion();
}

function endGame() {
  S.running = false;

  const best = Store.get(S.mode, S.difficulty);
  const isNewBest = S.score > best;
  if (isNewBest) Store.set(S.mode, S.difficulty, S.score);

  const accuracy = S.totalAnswered ? Math.round((S.correctCount / S.totalAnswered) * 100) : 0;

  $("stat-score").textContent = S.score;
  $("stat-acc").textContent = accuracy + "%";
  $("stat-best").textContent = Math.max(best, S.score);
  $("over-sub").textContent = isNewBest ? "New high score!" : `${MODE_NAME[S.mode]} · ${S.difficulty}`;

  // Missed-question summary.
  const wrap = $("missed-wrap");
  if (S.missed.length === 0) {
    wrap.innerHTML = `<div class="missed-title">Missed questions</div><div class="missed-empty">Flawless — nothing missed!</div>`;
  } else {
    wrap.innerHTML =
      `<div class="missed-title">Missed questions (${S.missed.length})</div>
       <div class="missed-list">
         ${S.missed.map((m) =>
           `<div class="missed-item"><span class="mi-q">${m.prompt}</span><span class="mi-a">${m.correct}</span></div>`
         ).join("")}
       </div>`;
  }

  Sound.chord();
  showScreen("over");
}

/* ------------------------------------------------------------------ *
 * 9. Menu wiring + boot
 * ------------------------------------------------------------------ */
function buildMenu() {
  // Mode buttons.
  const modeList = $("mode-list");
  modeList.innerHTML = "";
  MODES.forEach((m) => {
    const btn = document.createElement("button");
    btn.className = "mode-btn" + (m.id === S.mode ? " selected" : "");
    btn.dataset.mode = m.id;
    btn.innerHTML = `<span class="m-name">${m.name}</span><span class="m-desc">${m.desc}</span>`;
    btn.addEventListener("click", () => {
      S.mode = m.id;
      modeList.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("selected", b.dataset.mode === m.id));
      refreshBest();
    });
    modeList.appendChild(btn);
  });

  // Difficulty buttons.
  const diffList = $("diff-list");
  diffList.innerHTML = "";
  DIFFS.forEach((d) => {
    const btn = document.createElement("button");
    btn.className = "diff-btn" + (d.id === S.difficulty ? " selected" : "");
    btn.dataset.diff = d.id;
    btn.textContent = d.name;
    btn.addEventListener("click", () => {
      S.difficulty = d.id;
      diffList.querySelectorAll(".diff-btn").forEach((b) => b.classList.toggle("selected", b.dataset.diff === d.id));
      refreshBest();
    });
    diffList.appendChild(btn);
  });

  refreshBest();
  refreshMuteButtons();
}

function refreshBest() {
  $("best-score").textContent = Store.get(S.mode, S.difficulty);
}

function refreshMuteButtons() {
  const m = Sound.isMuted();
  $("mute-title").textContent = "SOUND: " + (m ? "OFF" : "ON");
  $("mute-game").textContent = m ? "✕" : "♪";
}

function toggleMute() {
  Sound.setMuted(!Sound.isMuted());
  if (!Sound.isMuted()) Sound.unlock();
  refreshMuteButtons();
}

function boot() {
  console.info("Neon Lab · build 3 (delta countdown timer)");
  buildMenu();

  // First gesture unlocks the audio context (browsers require this).
  const unlock = () => Sound.unlock();
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });

  $("start-btn").addEventListener("click", startGame);
  $("again-btn").addEventListener("click", startGame);
  $("menu-btn").addEventListener("click", () => { showScreen("title"); refreshBest(); });
  $("back-btn").addEventListener("click", () => { S.running = false; showScreen("title"); refreshBest(); });
  $("mute-title").addEventListener("click", toggleMute);
  $("mute-game").addEventListener("click", toggleMute);

  updateHUD();
  requestAnimationFrame(tick);
}

boot();

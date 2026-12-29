/* PhishGuard: Reef Defense — Ocean Game & Offline Phishing Lab */
(() => {
  "use strict";

  const D = window.PG_DATA;
  const STORE_KEY = "phishguard_ocean_v1";

  const defaultState = {
    xp: 0,
    scans: 0,
    badges: [],
    history: [],
    checklist: [],
    tricksTried: [],
    theme: "dark",
    sound: true,
    bestArcadeScore: 0,
    bestGameScore: 0,
    bestStreak: 0,
    quizBest: 0,
  };

  let state = loadState();
  let activeTab = "game";       // Land straight in Reef Arcade!
  let gameMode = "arcade";      // arcade | dispatch
  let scannerMode = "single";   // single | batch | compare
  let labMode = "dissect";      // dissect | builder | defang
  let playbookMode = "history"; // history | badges | checklist | glossary

  let lastScanResult = null;
  let lastBatchResult = null;
  let lastCompareResult = null;
  let lastMsgResult = null;
  let dispatchGame = null;
  let dispatchTimer = null;
  let quiz = null;
  let builderTricks = new Set(["brand", "tld"]);

  // --- Underwater Web Audio Synthesizer ---
  let audioCtx = null;
  function playTone(type) {
    if (!state.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const now = audioCtx.currentTime;
      const tone = (f1, f2, dur, wave = "sine", vol = 0.05, delay = 0) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(f1, now + delay);
        if (f2 !== f1) osc.frequency.exponentialRampToValueAtTime(f2, now + delay + dur);
        gain.gain.setValueAtTime(vol, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + dur);
      };
      // Sonar ping
      if (type === "scan") { tone(980, 960, 0.22, "sine", 0.045); tone(980, 960, 0.16, "sine", 0.025, 0.2); }
      // Happy bubble chime
      if (type === "safe") { tone(420, 740, 0.11, "sine", 0.05); tone(660, 990, 0.14, "sine", 0.045, 0.07); }
      // Low whale/warn bloop
      if (type === "warn") { tone(320, 190, 0.18, "triangle", 0.055); }
      // Deep shark alert
      if (type === "danger") { tone(190, 110, 0.22, "sawtooth", 0.045); tone(150, 92, 0.28, "sawtooth", 0.04, 0.14); }
      // Pearl treasure chord
      if (type === "xp") { tone(523, 523, 0.12, "sine", 0.045); tone(659, 659, 0.14, "sine", 0.045, 0.07); tone(784, 1046, 0.22, "sine", 0.045, 0.14); }
      // Water drop click
      if (type === "click") { tone(520, 860, 0.05, "sine", 0.028); }
    } catch {}
  }

  // --- Storage & Helpers ---
  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      return { ...defaultState, ...saved };
    } catch { return { ...defaultState }; }
  }
  function saveState() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch {}
  }

  function esc(str) {
    return String(str ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));
  }

  function toast(msg, icon = "🫧") {
    const c = document.getElementById("toast-container");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = `${icon} ${msg}`;
    c.appendChild(el);
    setTimeout(() => el.remove(), 3300);
  }

  function getRank(xp) {
    let idx = 0;
    D.ranks.forEach((r, i) => { if (xp >= r.minXp) idx = i; });
    const curr = D.ranks[idx];
    const next = D.ranks[idx + 1] || null;
    const pct = next ? Math.min(100, Math.round(((xp - curr.minXp) / (next.minXp - curr.minXp)) * 100)) : 100;
    return { ...curr, pct, next };
  }

  function addXp(amount, label) {
    const before = getRank(state.xp).name;
    state.xp += amount;
    const after = getRank(state.xp);
    if (state.xp >= 400) unlockBadge("collector");
    saveState();
    updateHud();
    if (after.name !== before) {
      playTone("xp");
      toast(`Diver Rank Up! You are now a ${after.name}!`, after.icon);
    } else if (label) {
      toast(`+${amount} Pearls — ${label}`, "💎");
    }
  }

  function unlockBadge(id) {
    if (state.badges.includes(id)) return;
    const b = D.badges.find(x => x.id === id);
    if (!b) return;
    state.badges.push(id);
    saveState();
    updateHud();
    playTone("xp");
    toast(`Badge Unlocked: ${b.title}!`, b.icon);
  }

  function pushHistory(entry) {
    state.scans += 1;
    state.history.unshift({ ...entry, ts: Date.now() });
    if (state.history.length > 60) state.history = state.history.slice(0, 60);
    saveState();
    updateHud();
  }

  function updateHud() {
    const r = getRank(state.xp);
    document.getElementById("hud-rank-icon").textContent = r.icon;
    document.getElementById("hud-rank-name").textContent = r.name;
    document.getElementById("hud-xp-text").textContent = `${state.xp} Pearls`;
    document.getElementById("hud-xp-fill").style.width = `${r.pct}%`;
    document.getElementById("hud-scans").textContent = state.scans;
    document.getElementById("hud-badges").textContent = `${state.badges.length}/${D.badges.length}`;
    document.getElementById("btn-sound").textContent = state.sound ? "🔊" : "🔇";
    document.getElementById("btn-theme").textContent = state.theme === "dark" ? "☀️" : "🌙";
    document.documentElement.setAttribute("data-theme", state.theme);
  }

  function copyText(text, label = "Copied safely!") {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(label, "📋")).catch(() => fallbackCopy(text, label));
    } else { fallbackCopy(text, label); }
  }
  function fallbackCopy(text, label) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast(label, "📋"); } catch {}
    ta.remove();
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  }

  function scoreColor(score) {
    if (score >= 75) return "var(--critical)";
    if (score >= 55) return "var(--high)";
    if (score >= 25) return "var(--medium)";
    return "var(--low)";
  }

  function depthZoneLabel(score) {
    if (score >= 75) return "Abyssal Threat";
    if (score >= 55) return "Shark Waters";
    if (score >= 25) return "Choppy Tide";
    return "Calm Reef";
  }

  async function api(path, body) {
    const opts = body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { method: "GET" };
    const r = await fetch(path, opts);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || "Sonar request failed.");
    return data;
  }

  function renderHostWithConfusables(host, confusables = []) {
    if (!confusables || !confusables.length) return esc(host);
    const badSet = new Set(confusables.map(c => c.char));
    return [...host].map(ch =>
      badSet.has(ch) ? `<span class="char-bad" title="Non-ASCII char U+${ch.codePointAt(0).toString(16).toUpperCase()}">${esc(ch)}</span>` : esc(ch)
    ).join("");
  }

  function gaugeHtml(score, grade, level) {
    const r = 64;
    const circ = 2 * Math.PI * r;
    const offset = circ * (1 - score / 100);
    const color = scoreColor(score);
    return `
      <div class="gauge-box">
        <svg viewBox="0 0 156 156" class="gauge-svg">
          <circle cx="78" cy="78" r="${r}" class="gauge-track"></circle>
          <circle cx="78" cy="78" r="${r}" class="gauge-progress"
            stroke="${color}" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"></circle>
        </svg>
        <div class="gauge-center">
          <div class="gauge-score" style="color:${color}">${score}m</div>
          <div class="gauge-unit">Danger Depth</div>
          <span class="gauge-grade pill-${level}">${esc(grade)}</span>
        </div>
      </div>`;
  }

  function renderScanReport(res) {
    const a = res.anatomy || {};
    const anatParts = [];
    if (a.scheme) anatParts.push({ lbl: "Scheme", val: a.scheme + "://", cls: a.scheme === "http" ? "anat-warn" : "anat-safe" });
    if (a.userinfo) anatParts.push({ lbl: "Decoy @", val: a.userinfo + "@", cls: "anat-danger" });
    if (a.subdomains && a.subdomains.length) anatParts.push({ lbl: "Subdomain", val: a.subdomains.join(".") + ".", cls: a.subdomains.length > 2 ? "anat-warn" : "" });
    anatParts.push({ lbl: a.is_ip ? "Raw IP" : "True Domain", val: a.registered_domain || res.host, cls: (a.is_ip || res.brand_match) ? "anat-danger" : "anat-domain" });
    if (a.port) anatParts.push({ lbl: "Port", val: ":" + a.port, cls: ![80, 443].includes(a.port) ? "anat-warn" : "" });
    if (a.path && a.path !== "/") anatParts.push({ lbl: "Path", val: a.path, cls: "" });
    if (a.query) anatParts.push({ lbl: "Query", val: "?" + a.query, cls: "" });

    const cats = res.categories || {};
    const catHtml = Object.entries(cats).map(([name, val]) => `
      <div class="cat-row">
        <span>${esc(name)}</span>
        <div class="cat-track"><div class="cat-fill" style="width:${val}%;background:${scoreColor(val)}"></div></div>
        <span class="mono" style="text-align:right;color:${val ? scoreColor(val) : 'var(--ink-faint)'}">${val}</span>
      </div>`).join("");

    const indHtml = res.indicators.length
      ? res.indicators.map(i => `
          <div class="indicator-item sev-${esc(i.severity || 'medium')}">
            <div class="ind-top">
              <span class="ind-title">${esc(i.reason)}</span>
              <span class="ind-pts ${esc(i.severity || 'medium')}">+${i.points} • ${esc(i.category || '')}</span>
            </div>
            ${i.detail ? `<div class="ind-detail">${esc(i.detail)}</div>` : ""}
            ${i.advice ? `<div class="ind-advice">🐚 ${esc(i.advice)}</div>` : ""}
          </div>`).join("")
      : `<div class="indicator-item sev-positive"><div class="ind-title low">✓ Waters look clear — no rules triggered</div><div class="ind-detail">Even calm lagoons can hide traps. Stay alert if unexpected.</div></div>`;

    const posHtml = (res.positive_signals || []).length
      ? `<div class="mt-2"><div class="chip-label mb-1">SAFE REEF SIGNALS</div><div class="flex-gap">${
          res.positive_signals.map(p => `<span class="pill pill-Low" title="${esc(p.detail)}">✓ ${esc(p.reason)}</span>`).join("")
        }</div></div>`
      : "";

    const confHtml = (res.confusables || []).length
      ? `<div class="card mt-2" style="padding:14px;border-color:var(--high)">
           <div class="ind-title high mb-1">🦈 Disguised Homograph Characters Detected!</div>
           <div class="mono mb-1" style="font-size:1.05rem">${renderHostWithConfusables(res.host, res.confusables)}</div>
           <div class="flex-gap">${res.confusables.map(c =>
             `<span class="pill pill-critical">${esc(c.char)} → looks like '${esc(c.looks_like)}' (${esc(c.codepoint)} ${esc(c.script)})</span>`
           ).join("")}</div>
         </div>`
      : "";

    return `
      <div class="card">
        <div class="result-hero">
          ${gaugeHtml(res.score, res.grade, res.level)}
          <div>
            <div class="verdict-badges">
              <span class="pill pill-${esc(res.level)}">${depthZoneLabel(res.score)}</span>
              <span class="pill pill-info">Domain: ${esc(res.host)}</span>
              <span class="pill pill-info">Len: ${a.length || 0}</span>
              ${a.entropy !== undefined ? `<span class="pill pill-info">Entropy: ${a.entropy}</span>` : ""}
            </div>
            <h3 style="margin:0 0 6px;font-size:1.22rem">${esc(res.summary)}</h3>
            ${res.brand_match ? `<div class="muted"><strong class="high">Bait Alert:</strong> impersonates <strong>${esc(res.brand_match.brand)}</strong> (${esc(res.brand_match.type)}). Official: <code>${esc(res.brand_match.official)}</code></div>` : ""}
            <div class="defanged-bar">
              <span><strong style="color:var(--ink-faint)">HOOK CLIPPED:</strong> ${esc(res.defanged)}</span>
              <button class="btn btn-sm btn-ghost" data-copy="${esc(res.defanged)}">Copy Safe Link</button>
            </div>
          </div>
        </div>
        ${confHtml}
        <div class="mt-3">
          <div class="chip-label mb-1">URL HULL ANATOMY (read right-to-left to spot the true owner)</div>
          <div class="anatomy-strip">${anatParts.map(p =>
            `<span class="anat-part ${p.cls}"><span class="anat-label">${esc(p.lbl)}</span><span class="anat-val">${esc(p.val)}</span></span>`
          ).join("")}</div>
        </div>
        <div class="grid-2 mt-3">
          <div>
            <div class="chip-label mb-1">DANGER SIGNALS (${res.indicators.length})</div>
            <div class="indicator-list">${indHtml}</div>
            ${posHtml}
          </div>
          <div>
            <div class="chip-label mb-1">THREAT CATEGORY RADAR</div>
            <div class="card" style="padding:14px;background:var(--bg-elev);box-shadow:none">${catHtml}</div>
            <div class="mt-2 flex-gap">
              <button class="btn btn-sm" data-export-json="1">Export Dive Report</button>
              <button class="btn btn-sm btn-ghost" data-jump-defang="${esc(res.url)}">Clip Hook in Lab</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  // --- Navigation ---
  function switchTab(tab) {
    stopDispatchTimer();
    window.ReefArcade?.unmount();
    activeTab = tab;
    document.querySelectorAll(".nav-tab").forEach(btn => {
      const on = btn.dataset.tab === tab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    playTone("click");
    render();
  }

  function render() {
    const root = document.getElementById("view-root");
    if (activeTab === "game") renderGameHub(root);
    else if (activeTab === "scanner") renderScanner(root);
    else if (activeTab === "message") renderMessage(root);
    else if (activeTab === "lab") renderLab(root);
    else if (activeTab === "quiz") renderQuiz(root);
    else if (activeTab === "playbook") renderPlaybook(root);
  }

  // =========================================================================
  // 1. REEF ARCADE (Playable Canvas Ocean Game + Bottle Dispatch Simulator)
  // =========================================================================
  function renderGameHub(root) {
    const segs = `
      <div class="seg-tabs">
        <button class="seg-tab ${gameMode === 'arcade' ? 'active' : ''}" data-gmode="arcade">🎣 Catch the Phish (Arcade)</button>
        <button class="seg-tab ${gameMode === 'dispatch' ? 'active' : ''}" data-gmode="dispatch">🤿 Bottle Dispatch (Inbox)</button>
      </div>`;

    if (gameMode === "arcade") {
      root.innerHTML = segs + `
        <div class="arcade-hud">
          <div class="arcade-stats">
            <span>Score <strong id="arc-score" style="color:var(--pearl)">0</strong></span>
            <span>Wave <strong id="arc-wave" style="color:var(--accent)">1</strong></span>
            <span>Streak <strong id="arc-streak" style="color:var(--coral)">0x</strong></span>
            <span id="arc-lives">❤️❤️❤️</span>
          </div>
          <div class="sonar-charge">
            <button class="btn btn-sm btn-primary" id="btn-sonar" title="Slow time & reveal fake fish (Hotkey: S)">📡 Sonar Pulse [S]</button>
            <div class="sonar-bar"><div class="sonar-bar-fill" id="arc-sonar-fill" style="width:100%"></div></div>
          </div>
        </div>

        <div class="ocean-stage-wrap" id="ocean-stage">
          <canvas id="ocean-canvas"></canvas>
          <div class="stage-overlay" id="arcade-overlay">
            <div style="font-size:3.1rem">🎣🐠🦈</div>
            <h1 class="overlay-title" id="ov-title">Reef Defense Arcade</h1>
            <p class="overlay-sub" id="ov-sub">
              Read the swimming URL tags! <strong>Tap/click FAKE phish</strong> to net them before they escape. <strong>Let genuine reef fish swim safely!</strong> Survive 3 waves to battle the <strong>Leviathan Phisher Boss</strong>!
            </p>
            <div class="legend-row" id="ov-legend">
              <span class="legend-pill">🎯 Tap Fake URLs (+pts)</span>
              <span class="legend-pill">🐠 Spare Real Sites</span>
              <span class="legend-pill">📡 [S] Sonar Slow-Mo X-Ray</span>
              <span class="legend-pill">🏆 Best: ${state.bestArcadeScore}</span>
            </div>
            <button class="btn btn-pearl" id="btn-start-arcade" style="padding:14px 32px;font-size:1.05rem">🌊 Dive In &amp; Play!</button>
          </div>
        </div>

        <div class="card mt-2">
          <div class="flex-between mb-1">
            <div class="chip-label">REEF CATCH LOG (live red-flag breakdown)</div>
            <span class="muted" style="font-size:0.78rem">Tip: Press <strong>S</strong> when Sonar is full for slow-mo X-ray vision!</span>
          </div>
          <div id="arcade-log" class="catch-log">
            <div class="muted">Caught and missed fish will appear here with explanations.</div>
          </div>
        </div>`;

      const stageEl = root.querySelector("#ocean-stage");
      const overlay = root.querySelector("#arcade-overlay");
      const sonarBtn = root.querySelector("#btn-sonar");
      const logEl = root.querySelector("#arcade-log");

      window.ReefArcade.mount(root.querySelector("#ocean-canvas"), {
        onHud: (h) => {
          root.querySelector("#arc-score").textContent = h.score;
          root.querySelector("#arc-wave").textContent = h.wave === 4 ? "BOSS" : h.wave;
          root.querySelector("#arc-streak").textContent = `${h.streak}x`;
          root.querySelector("#arc-lives").textContent = "❤️".repeat(Math.max(0, h.lives)) + "🖤".repeat(Math.max(0, 3 - h.lives));
          root.querySelector("#arc-sonar-fill").style.width = `${h.sonarCharge}%`;
          sonarBtn.disabled = h.sonarCharge < 100;
        },
        onLog: (entries) => {
          if (!entries.length) {
            logEl.innerHTML = `<div class="muted">Read each swimming URL carefully — catch the fakes!</div>`;
            return;
          }
          logEl.innerHTML = entries.map(e => `
            <div class="catch-item ${e.kind}">
              <div class="mono" style="font-weight:800;font-size:0.8rem">${esc(e.label)}</div>
              <div class="muted" style="font-size:0.76rem">${esc(e.note)}</div>
            </div>`).join("");
        },
        onShake: () => {
          stageEl.classList.remove("shake");
          void stageEl.offsetWidth;
          stageEl.classList.add("shake");
        },
        onSound: playTone,
        onSonar: () => unlockBadge("sonar_pro"),
        onCatch: (total, streak) => {
          if (total >= 5) unlockBadge("arcade_play");
          if (streak >= 5) unlockBadge("streak_5");
        },
        onBossDefeat: () => {
          unlockBadge("boss_slayer");
          addXp(60, "Leviathan Boss defeated!");
        },
        onEnd: (res) => {
          if (res.score > state.bestArcadeScore) state.bestArcadeScore = res.score;
          if (res.bestStreak > state.bestStreak) state.bestStreak = res.bestStreak;
          saveState();
          const pearls = Math.max(20, Math.round(res.score / 22));
          addXp(pearls, res.won ? "Reef Saved!" : "Reef Defense dive");
          overlay.classList.remove("hidden");
          root.querySelector("#ov-title").textContent = res.won ? "🏆 Reef Saved! Victory!" : "🌊 Dive Over — Try Again!";
          root.querySelector("#ov-sub").innerHTML = `Score: <strong>${res.score}</strong> • Phish Caught: <strong>${res.caught}</strong> • Best Streak: <strong>${res.bestStreak}x</strong> • Best Ever: <strong>${state.bestArcadeScore}</strong>`;
          root.querySelector("#btn-start-arcade").textContent = "🔁 Dive Again";
        },
      });

      root.querySelector("#btn-start-arcade").onclick = () => {
        overlay.classList.add("hidden");
        window.ReefArcade.start();
      };
      sonarBtn.onclick = () => window.ReefArcade.triggerSonar();
    } else {
      root.innerHTML = segs + `<div id="dispatch-mount"></div>`;
      renderDispatch(root.querySelector("#dispatch-mount"));
    }

    root.querySelectorAll("[data-gmode]").forEach(b => b.onclick = () => {
      stopDispatchTimer();
      window.ReefArcade?.unmount();
      gameMode = b.dataset.gmode;
      playTone("click");
      renderGameHub(root);
    });
  }

  // Bottle Dispatch (Inbox / SMS Detective Mode)
  function stopDispatchTimer() {
    if (dispatchTimer) { clearInterval(dispatchTimer); dispatchTimer = null; }
  }
  function startDispatch() {
    stopDispatchTimer();
    const deck = [...D.gameScenarios].sort(() => Math.random() - 0.5).slice(0, 8);
    dispatchGame = { deck, idx: 0, score: 0, lives: 3, streak: 0, bestStreak: 0, answered: null, timeLeft: 25, xpGiven: false };
    tickDispatch();
    renderDispatch(document.getElementById("dispatch-mount"));
  }
  function tickDispatch() {
    stopDispatchTimer();
    if (!dispatchGame || dispatchGame.answered !== null || dispatchGame.idx >= dispatchGame.deck.length || dispatchGame.lives <= 0) return;
    dispatchTimer = setInterval(() => {
      if (!dispatchGame || activeTab !== "game" || gameMode !== "dispatch") { stopDispatchTimer(); return; }
      dispatchGame.timeLeft -= 1;
      const el = document.getElementById("disp-timer");
      if (el) el.textContent = `${dispatchGame.timeLeft}s`;
      if (dispatchGame.timeLeft <= 0) { stopDispatchTimer(); answerDispatch(null); }
    }, 1000);
  }
  function answerDispatch(guessIsPhish) {
    if (!dispatchGame || dispatchGame.answered !== null) return;
    stopDispatchTimer();
    const sc = dispatchGame.deck[dispatchGame.idx];
    if (guessIsPhish === sc.isPhish) {
      dispatchGame.streak += 1;
      dispatchGame.bestStreak = Math.max(dispatchGame.bestStreak, dispatchGame.streak);
      const bonus = 100 + dispatchGame.streak * 20 + dispatchGame.timeLeft * 3;
      dispatchGame.score += bonus;
      dispatchGame.answered = { correct: true, bonus };
      playTone("safe");
      if (dispatchGame.streak >= 5) unlockBadge("streak_5");
    } else {
      dispatchGame.lives -= 1;
      dispatchGame.streak = 0;
      dispatchGame.answered = { correct: false, timedOut: guessIsPhish === null };
      playTone("danger");
    }
    renderDispatch(document.getElementById("dispatch-mount"));
  }
  function renderDispatch(el) {
    if (!el) return;
    if (!dispatchGame) {
      el.innerHTML = `
        <div class="card" style="text-align:center;padding:42px 24px">
          <div style="font-size:3rem">🤿🍾</div>
          <h2 style="margin:8px 0 6px;font-size:1.6rem">Bottle Dispatch — Message Detective</h2>
          <p class="muted" style="max-width:520px;margin:0 auto 20px">Inspect 8 incoming emails, SMS alerts, and chats. Check the sender address, hover the button to see the true destination, beat the timer, and earn Pearls!</p>
          <div class="grid-3 mb-2" style="max-width:520px;margin:0 auto 22px">
            <div class="kpi"><div class="kpi-val" style="color:var(--pearl)">${state.bestGameScore}</div><div class="kpi-lbl">Best Score</div></div>
            <div class="kpi"><div class="kpi-val" style="color:var(--coral)">${state.bestStreak}x</div><div class="kpi-lbl">Best Streak</div></div>
            <div class="kpi"><div class="kpi-val low">3 ❤️</div><div class="kpi-lbl">Lives</div></div>
          </div>
          <button class="btn btn-pearl" id="start-disp-btn" style="padding:13px 28px">🚀 Start Dive</button>
        </div>`;
      el.querySelector("#start-disp-btn").onclick = startDispatch;
      return;
    }
    if (dispatchGame.idx >= dispatchGame.deck.length || dispatchGame.lives <= 0) {
      if (dispatchGame.score > state.bestGameScore) state.bestGameScore = dispatchGame.score;
      saveState();
      unlockBadge("game_clear");
      if (!dispatchGame.xpGiven) {
        dispatchGame.xpGiven = true;
        addXp(Math.max(25, Math.round(dispatchGame.score / 25)), "Bottle Dispatch complete!");
      }
      el.innerHTML = `
        <div class="card" style="text-align:center;padding:38px 20px">
          <div style="font-size:3rem">${dispatchGame.lives > 0 ? "🏆" : "💥"}</div>
          <h2>${dispatchGame.lives > 0 ? "All Bottles Decoded!" : "Out of Oxygen!"}</h2>
          <div class="grid-3 mt-2 mb-2" style="max-width:520px;margin:16px auto">
            <div class="kpi"><div class="kpi-val" style="color:var(--pearl)">${dispatchGame.score}</div><div class="kpi-lbl">Score</div></div>
            <div class="kpi"><div class="kpi-val" style="color:var(--coral)">${dispatchGame.bestStreak}x</div><div class="kpi-lbl">Max Streak</div></div>
            <div class="kpi"><div class="kpi-val low">${dispatchGame.lives} ❤️</div><div class="kpi-lbl">Lives Left</div></div>
          </div>
          <button class="btn btn-pearl" id="replay-disp-btn">🔁 Dive Again</button>
        </div>`;
      el.querySelector("#replay-disp-btn").onclick = startDispatch;
      return;
    }
    const sc = dispatchGame.deck[dispatchGame.idx];
    const hearts = "❤️".repeat(dispatchGame.lives) + "🖤".repeat(Math.max(0, 3 - dispatchGame.lives));
    el.innerHTML = `
      <div class="game-hud">
        <div class="game-stats">
          <span>Bottle <strong>${dispatchGame.idx + 1}/${dispatchGame.deck.length}</strong></span>
          <span>Score <strong style="color:var(--pearl)">${dispatchGame.score}</strong></span>
          <span>Streak <strong style="color:var(--coral)">🔥 ${dispatchGame.streak}x</strong></span>
          <span>${hearts}</span>
        </div>
        <span>⏱️ <strong id="disp-timer">${dispatchGame.timeLeft}s</strong></span>
      </div>
      <div class="inbox-card">
        <div class="inbox-bar"><div class="inbox-dots"><span></span><span></span><span></span></div><span class="pill pill-info">${esc(sc.channel)}</span></div>
        <div class="inbox-header">
          <div class="inbox-subject">${esc(sc.subject)}</div>
          <div><span class="chip-label">FROM:</span> <strong>${esc(sc.fromName)}</strong> <code class="muted">&lt;${esc(sc.fromAddr)}&gt;</code></div>
        </div>
        <div class="inbox-body">
          <div>${esc(sc.body)}</div>
          <div class="fake-link">🔗 ${esc(sc.linkLabel)}</div>
          <div class="link-inspect">🔍 <strong>Hover Destination:</strong> ${esc(sc.actualUrl)}</div>
        </div>
      </div>
      ${dispatchGame.answered === null ? `
        <div class="game-actions">
          <button class="btn btn-danger" id="btn-disp-phish" style="padding:15px">🦈 PHISHING TRAP</button>
          <button class="btn btn-safe" id="btn-disp-safe" style="padding:15px">🐠 SAFE MESSAGE</button>
        </div>` : `
        <div class="card mt-2" style="border-color:${dispatchGame.answered.correct ? 'var(--low)' : 'var(--high)'}">
          <div class="flex-between mb-1">
            <h3 style="margin:0" class="${dispatchGame.answered.correct ? 'low' : 'high'}">
              ${dispatchGame.answered.correct ? `✓ Nice catch! +${dispatchGame.answered.bonus} pts` : dispatchGame.answered.timedOut ? "⏰ Time ran out!" : "✗ Hooked! Study the clues:"}
            </h3>
            <span class="pill ${sc.isPhish ? 'pill-High' : 'pill-Low'}">Truth: ${sc.isPhish ? 'PHISHING' : 'SAFE'}</span>
          </div>
          <ul style="margin:8px 0 14px;padding-left:20px;font-size:0.9rem">${sc.redFlags.map(f => `<li>${esc(f)}</li>`).join("")}</ul>
          <button class="btn btn-primary" id="btn-disp-next">${dispatchGame.idx + 1 >= dispatchGame.deck.length || dispatchGame.lives <= 0 ? "See Results" : "Next Bottle →"}</button>
        </div>`}`;
    if (dispatchGame.answered === null) {
      el.querySelector("#btn-disp-phish").onclick = () => answerDispatch(true);
      el.querySelector("#btn-disp-safe").onclick = () => answerDispatch(false);
    } else {
      el.querySelector("#btn-disp-next").onclick = () => {
        dispatchGame.idx += 1; dispatchGame.answered = null; dispatchGame.timeLeft = 25;
        tickDispatch(); renderDispatch(el);
      };
    }
  }

  // =========================================================================
  // 2. SONAR SCAN (Single + Trawl Net Batch + Twin Sub Compare)
  // =========================================================================
  function renderScanner(root) {
    const segs = `
      <div class="seg-tabs">
        <button class="seg-tab ${scannerMode === 'single' ? 'active' : ''}" data-smode="single">📡 Single Ping</button>
        <button class="seg-tab ${scannerMode === 'batch' ? 'active' : ''}" data-smode="batch">🥅 Trawl Net Batch</button>
        <button class="seg-tab ${scannerMode === 'compare' ? 'active' : ''}" data-smode="compare">⚖️ Twin Sub Compare</button>
      </div>`;

    let body = "";
    if (scannerMode === "single") {
      body = `
        <div class="card">
          <h2 class="card-title">📡 Sonar URL Scanner</h2>
          <p class="card-sub">Drop any link into the sonar chamber (even clipped like <code>hxxps[:]//evil[.]xyz</code>) to measure its Danger Depth — never visited.</p>
          <form id="scan-form" class="input-row">
            <input type="text" id="scan-input" class="mono" placeholder="https://example.com or suspicious link…" value="${esc(lastScanResult?.url || '')}">
            <button type="submit" class="btn btn-primary">📡 Ping Link</button>
          </form>
          <div class="sample-chips">
            <span class="chip-label">Drop bait sample:</span>
            ${D.sampleUrls.map(s => `<button type="button" class="chip" data-sample-url="${esc(s.url)}">${esc(s.label)}</button>`).join("")}
          </div>
        </div>
        <div id="scan-output" class="mt-2">${lastScanResult ? renderScanReport(lastScanResult) : ""}</div>`;
    } else if (scannerMode === "batch") {
      body = `
        <div class="card">
          <h2 class="card-title">🥅 Trawl Net Bulk Scan</h2>
          <p class="card-sub">Haul up to 25 links at once to sort safe reef fish from dangerous hooks.</p>
          <textarea id="batch-input">${esc(D.batchPreset)}</textarea>
          <div class="flex-gap mt-2">
            <button class="btn btn-primary" id="batch-btn">🌊 Sweep All Links</button>
            <button class="btn btn-ghost" id="batch-preset">Load Sample Haul</button>
            ${lastBatchResult ? `<button class="btn btn-sm" id="batch-csv">Export CSV</button>` : ""}
          </div>
        </div>
        <div id="batch-output" class="mt-2">${lastBatchResult ? renderBatchResult(lastBatchResult) : ""}</div>`;
    } else {
      body = `
        <div class="card">
          <h2 class="card-title">⚖️ Twin Sub Comparator</h2>
          <p class="card-sub">Scan two URLs side by side to spot lookalike letters, fake subdomains, or sneaky ports.</p>
          <div class="grid-2">
            <div><label class="chip-label">Link A (Official)</label><input type="text" id="cmp-a" class="mono mt-1" value="https://www.paypal.com/signin"></div>
            <div><label class="chip-label">Link B (Suspicious)</label><input type="text" id="cmp-b" class="mono mt-1" value="http://paypa1-secure-login.xyz/signin"></div>
          </div>
          <button class="btn btn-primary mt-2" id="cmp-btn">⚖️ Compare Hulls</button>
        </div>
        <div id="cmp-output" class="mt-2">${lastCompareResult ? renderCompareResult(lastCompareResult) : ""}</div>`;
    }

    root.innerHTML = segs + body;
    root.querySelectorAll("[data-smode]").forEach(b => b.onclick = () => { scannerMode = b.dataset.smode; playTone("click"); renderScanner(root); });

    if (scannerMode === "single") {
      const form = root.querySelector("#scan-form");
      const inp = root.querySelector("#scan-input");
      const out = root.querySelector("#scan-output");
      const runScan = async (val) => {
        out.innerHTML = `<div class="card scanning-box"><div class="radar-spinner"></div><div>Sending sonar ping into deep water…</div></div>`;
        playTone("scan");
        try {
          const [res] = await Promise.all([api("/api/scan", { url: val }), new Promise(r => setTimeout(r, 260))]);
          lastScanResult = res;
          out.innerHTML = renderScanReport(res);
          bindReportButtons(out);
          pushHistory({ kind: "SONAR", target: res.host, raw: res.defanged, score: res.score, level: res.level, grade: res.grade });
          unlockBadge("first_scan");
          addXp(10, "Sonar ping complete");
          playTone(res.level === "High" ? "danger" : res.level === "Medium" ? "warn" : "safe");
        } catch (err) {
          out.innerHTML = `<div class="card"><span class="high"><strong>Error:</strong> ${esc(err.message)}</span></div>`;
          playTone("warn");
        }
      };
      form.onsubmit = (e) => { e.preventDefault(); runScan(inp.value); };
      root.querySelectorAll("[data-sample-url]").forEach(chip => chip.onclick = () => { inp.value = chip.dataset.sampleUrl; runScan(inp.value); });
      bindReportButtons(out);
    } else if (scannerMode === "batch") {
      root.querySelector("#batch-preset").onclick = () => { root.querySelector("#batch-input").value = D.batchPreset; };
      root.querySelector("#batch-btn").onclick = async () => {
        const lines = root.querySelector("#batch-input").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        const out = root.querySelector("#batch-output");
        out.innerHTML = `<div class="card scanning-box"><div class="radar-spinner"></div><div>Sweeping ${lines.length} links in trawl net…</div></div>`;
        playTone("scan");
        try {
          const res = await api("/api/batch", { urls: lines });
          lastBatchResult = res;
          if (lines.length >= 3) unlockBadge("batch_ops");
          addXp(20, "Trawl haul scanned");
          res.results.filter(r => r.ok).forEach(r => pushHistory({ kind: "TRAWL", target: r.result.host, raw: r.result.defanged, score: r.result.score, level: r.result.level, grade: r.result.grade }));
          renderScanner(root);
        } catch (err) { out.innerHTML = `<div class="card"><span class="high">${esc(err.message)}</span></div>`; }
      };
      root.querySelector("#batch-csv")?.addEventListener("click", () => {
        const rows = [["Input", "Defanged", "Host", "Depth", "Level", "Grade", "Top Signal"]];
        lastBatchResult.results.forEach(r => {
          if (r.ok) rows.push([r.input, r.result.defanged, r.result.host, r.result.score, r.result.level, r.result.grade, r.result.indicators[0]?.reason || "None"]);
          else rows.push([r.input, "", "", "", "ERROR", "", r.error]);
        });
        downloadFile("phishguard-trawl-report.csv", rows.map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n"), "text/csv");
        toast("CSV haul exported!", "📥");
      });
    } else {
      root.querySelector("#cmp-btn").onclick = async () => {
        const out = root.querySelector("#cmp-output");
        out.innerHTML = `<div class="card scanning-box"><div class="radar-spinner"></div><div>Comparing both hulls…</div></div>`;
        try {
          const res = await api("/api/compare", { url_a: root.querySelector("#cmp-a").value, url_b: root.querySelector("#cmp-b").value });
          lastCompareResult = res;
          unlockBadge("compare_pro");
          addXp(15, "Twin subs compared");
          out.innerHTML = renderCompareResult(res);
          playTone("safe");
        } catch (err) { out.innerHTML = `<div class="card"><span class="high">${esc(err.message)}</span></div>`; }
      };
    }
  }

  function bindReportButtons(c) {
    c.querySelectorAll("[data-copy]").forEach(b => b.onclick = () => copyText(b.dataset.copy, "Clipped link copied!"));
    c.querySelectorAll("[data-export-json]").forEach(b => b.onclick = () => {
      if (!lastScanResult) return;
      downloadFile(`phishguard-${lastScanResult.host}.json`, JSON.stringify(lastScanResult, null, 2), "application/json");
      toast("Dive report exported!", "📥");
    });
    c.querySelectorAll("[data-jump-defang]").forEach(b => b.onclick = () => {
      labMode = "defang"; switchTab("lab");
      setTimeout(() => { const el = document.getElementById("defang-input"); if (el) el.value = b.dataset.jumpDefang; }, 30);
    });
  }

  function renderBatchResult(res) {
    const s = res.summary;
    return `
      <div class="grid-3 mb-2" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
        <div class="kpi"><div class="kpi-val">${s.total}</div><div class="kpi-lbl">Hauled</div></div>
        <div class="kpi"><div class="kpi-val high">${s.high}</div><div class="kpi-lbl">Shark Risk</div></div>
        <div class="kpi"><div class="kpi-val medium">${s.medium}</div><div class="kpi-lbl">Choppy</div></div>
        <div class="kpi"><div class="kpi-val low">${s.low}</div><div class="kpi-lbl">Calm</div></div>
        <div class="kpi"><div class="kpi-val" style="color:var(--accent)">${s.avg_score}m</div><div class="kpi-lbl">Avg Depth</div></div>
      </div>
      <div class="card table-wrap">
        <table class="data-table">
          <thead><tr><th>Link (Clipped)</th><th>Domain</th><th>Depth</th><th>Zone</th><th>Key Signal</th></tr></thead>
          <tbody>${res.results.map(r => r.ok ? `
            <tr>
              <td class="mono" style="font-size:0.78rem">${esc(r.result.defanged)}</td>
              <td class="mono">${esc(r.result.host)}</td>
              <td class="mono"><strong>${r.result.score}m</strong> (${esc(r.result.grade)})</td>
              <td><span class="pill pill-${esc(r.result.level)}">${esc(r.result.level)}</span></td>
              <td style="font-size:0.8rem">${esc(r.result.indicators[0]?.reason || "Calm waters")}</td>
            </tr>` : `<tr><td class="mono">${esc(r.input)}</td><td colspan="4" class="high">${esc(r.error)}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderCompareResult(res) {
    const banner = res.safer === "tie" ? `Both waters measure ${res.a.score}m depth.` : `Link ${res.safer} is calmer by <strong>${res.score_diff}m</strong>!`;
    return `
      <div class="card mb-2" style="text-align:center;border-color:var(--accent-glow)">${banner}</div>
      <div class="grid-2">${[["Link A", res.a], ["Link B", res.b]].map(([lbl, r]) => `
        <div class="card" style="margin-top:0">
          <div class="flex-between mb-1"><strong>${lbl}</strong><span class="pill pill-${esc(r.level)}">${r.score}m (${esc(r.grade)})</span></div>
          <div class="mono muted mb-2" style="font-size:0.78rem;word-break:break-all">${esc(r.defanged)}</div>
          <div class="indicator-list">${r.indicators.length ? r.indicators.map(i => `<div class="indicator-item sev-${esc(i.severity)}" style="padding:9px 11px"><div class="ind-top"><span style="font-size:0.84rem;font-weight:700">${esc(i.reason)}</span><span class="ind-pts">+${i.points}</span></div></div>`).join("") : `<div class="indicator-item sev-positive" style="padding:9px 11px">✓ Calm — zero flags</div>`}</div>
        </div>`).join("")}</div>`;
  }

  // =========================================================================
  // 3. BOTTLE MAIL (Email / SMS / Chat Analyzer)
  // =========================================================================
  function highlightMessageText(text, terms) {
    if (!terms || !terms.length) return esc(text);
    const lookup = new Map();
    const patterns = [];
    for (const item of terms) {
      if (!item.term || item.term.length < 3) continue;
      const key = item.term.toLowerCase();
      if (lookup.has(key)) continue;
      lookup.set(key, item);
      patterns.push(item.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    }
    if (!patterns.length) return esc(text);
    patterns.sort((a, b) => b.length - a.length);
    const rx = new RegExp(`(${patterns.join("|")})`, "gi");
    let out = "", last = 0, m;
    while ((m = rx.exec(text)) !== null) {
      out += esc(text.slice(last, m.index));
      const info = lookup.get(m[0].toLowerCase()) || { severity: "medium", tactic: "Suspicious phrase" };
      out += `<mark class="hl-term hl-${esc(info.severity)}" title="${esc(info.tactic)}">${esc(m[0])}</mark>`;
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }

  function renderMessage(root) {
    root.innerHTML = `
      <div class="card">
        <h2 class="card-title">🍾 Bottle Mail — Email &amp; SMS Decoder</h2>
        <p class="card-sub">Uncork a suspicious email, SMS, or chat to expose urgency traps, OTP hooks, fake senders, and scan every embedded link.</p>
        <div class="mb-2"><label class="chip-label">Sender (optional)</label><input type="text" id="msg-sender" class="mt-1 mono" placeholder='"PayPal Security" <alerts@gmail.com> or +91 98765 00123' value="${esc(lastMsgResult?.sender || '')}"></div>
        <div class="mb-2"><label class="chip-label">Message Text</label><textarea id="msg-text" class="mt-1" placeholder="Paste the message pulled from the bottle…"></textarea></div>
        <button class="btn btn-primary" id="msg-btn">🔍 Decode Bottle Mail</button>
        <div class="sample-chips"><span class="chip-label">Try sample:</span>${D.sampleMessages.map((m, i) => `<button type="button" class="chip" data-msg-sample="${i}">${esc(m.label)}</button>`).join("")}</div>
      </div>
      <div id="msg-output" class="mt-2">${lastMsgResult ? renderMessageResult(lastMsgResult, lastMsgResult._rawText || "") : ""}</div>`;

    const runMsg = async () => {
      const sender = root.querySelector("#msg-sender").value;
      const text = root.querySelector("#msg-text").value;
      const out = root.querySelector("#msg-output");
      out.innerHTML = `<div class="card scanning-box"><div class="radar-spinner"></div><div>Decoding manipulation tactics &amp; hidden links…</div></div>`;
      playTone("scan");
      try {
        const res = await api("/api/scan-message", { sender, text });
        res._rawText = text; lastMsgResult = res;
        out.innerHTML = renderMessageResult(res, text);
        pushHistory({ kind: "BOTTLE", target: sender || "Message", raw: text.slice(0, 60) + "…", score: res.score, level: res.level, grade: res.grade });
        unlockBadge("msg_detective");
        addXp(15, "Bottle mail decoded");
        playTone(res.level === "High" ? "danger" : res.level === "Medium" ? "warn" : "safe");
      } catch (err) { out.innerHTML = `<div class="card"><span class="high">${esc(err.message)}</span></div>`; }
    };
    root.querySelector("#msg-btn").onclick = runMsg;
    root.querySelectorAll("[data-msg-sample]").forEach(btn => btn.onclick = () => {
      const s = D.sampleMessages[Number(btn.dataset.msgSample)];
      root.querySelector("#msg-sender").value = s.sender;
      root.querySelector("#msg-text").value = s.text;
      runMsg();
    });
  }

  function renderMessageResult(res, rawText) {
    const tacticsHtml = res.tactics.length
      ? res.tactics.map(t => `<div class="indicator-item sev-${esc(t.severity)}"><div class="ind-top"><span class="ind-title">${esc(t.name)}</span><span class="ind-pts ${esc(t.severity)}">+${t.points}</span></div><div class="ind-detail">Matched: ${t.matches.map(m => `<code>${esc(m)}</code>`).join(" ")}</div><div class="ind-advice">🐚 ${esc(t.advice)}</div></div>`).join("")
      : `<div class="indicator-item sev-positive">✓ No obvious pressure hooks detected.</div>`;
    const senderHtml = res.sender_findings.map(s => `<div class="indicator-item sev-${esc(s.severity)}"><div class="ind-top"><span class="ind-title">Sender Alert: ${esc(s.reason)}</span><span class="ind-pts">+${s.points}</span></div><div class="ind-advice">🐚 ${esc(s.advice)}</div></div>`).join("");
    const urlsHtml = res.extracted_urls.length
      ? res.extracted_urls.map(u => `<div class="indicator-item sev-${u.level === 'High' ? 'high' : u.level === 'Medium' ? 'medium' : 'low'}"><div class="ind-top"><span class="mono" style="font-size:0.84rem;font-weight:700">${esc(u.defanged)}</span><span class="pill pill-${esc(u.level)}">${u.score}m • ${esc(u.level)}</span></div><div class="ind-detail">${u.indicators.map(i => esc(i.reason)).join(" • ") || "Calm link."}</div></div>`).join("")
      : `<div class="muted">No links found inside this bottle.</div>`;
    return `
      <div class="card">
        <div class="result-hero">
          ${gaugeHtml(res.score, res.grade, res.level)}
          <div>
            <div class="verdict-badges"><span class="pill pill-${esc(res.level)}">${depthZoneLabel(res.score)}</span><span class="pill pill-info">${res.tactics.length} Hook(s)</span><span class="pill pill-info">${res.url_count} Link(s)</span></div>
            <h3 style="margin:0 0 8px">${esc(res.summary)}</h3>
            <div class="chip-label mb-1">HIGHLIGHTED PRESSURE PHRASES</div>
            <div class="msg-preview">${highlightMessageText(rawText, res.highlighted_terms)}</div>
          </div>
        </div>
        <div class="grid-2 mt-3">
          <div><div class="chip-label mb-1">SENDER &amp; TACTIC SIGNALS</div><div class="indicator-list">${senderHtml}${tacticsHtml}</div></div>
          <div><div class="chip-label mb-1">LINKS INSIDE (${res.url_count})</div><div class="indicator-list">${urlsHtml}</div></div>
        </div>
      </div>`;
  }

  // =========================================================================
  // 4. TRENCH LAB (Real vs Fake, Bait Builder, Hook Clipper / Defanger)
  // =========================================================================
  function buildCraftedUrl() {
    return `${builderTricks.has("http") ? "http://" : "https://"}${builderTricks.has("at") ? "google.com@" : ""}${builderTricks.has("subdomain") ? "verify.secure.portal." : "www."}${builderTricks.has("brand") ? "paypa1-account" : "example-shop"}${builderTricks.has("tld") ? ".xyz" : ".com"}${builderTricks.has("port") ? ":8443" : ""}${builderTricks.has("ext") ? "/update/installer.apk" : builderTricks.has("keywords") ? "/login-verify-password-otp" : "/home"}${builderTricks.has("redirect") ? "?redirect=https://evil-dest.top" : ""}`;
  }
  async function refreshBuilder(root) {
    const url = buildCraftedUrl();
    const box = root.querySelector("#builder-url");
    if (box) box.textContent = url;
    try {
      const res = await api("/api/scan", { url });
      const out = root.querySelector("#builder-result");
      if (out) {
        out.innerHTML = `<div class="result-hero mt-2">${gaugeHtml(res.score, res.grade, res.level)}<div><div class="verdict-badges"><span class="pill pill-${esc(res.level)}">${depthZoneLabel(res.score)}</span><span class="pill pill-info">${res.indicators.length} Rule(s)</span></div><div class="indicator-list">${res.indicators.map(i => `<div class="indicator-item sev-${esc(i.severity)}" style="padding:8px 11px"><div class="ind-top"><span style="font-size:0.84rem;font-weight:700">${esc(i.reason)}</span><span class="ind-pts">+${i.points}</span></div></div>`).join("") || `<div class="indicator-item sev-positive">✓ Clean surface water! Toggle bait tricks above to plunge deeper.</div>`}</div></div></div>`;
      }
    } catch {}
  }
  function renderLab(root) {
    const segs = `
      <div class="seg-tabs">
        <button class="seg-tab ${labMode === 'dissect' ? 'active' : ''}" data-lmode="dissect">🐠 Real vs Fake</button>
        <button class="seg-tab ${labMode === 'builder' ? 'active' : ''}" data-lmode="builder">🪝 Bait Builder</button>
        <button class="seg-tab ${labMode === 'defang' ? 'active' : ''}" data-lmode="defang">✂️ Clip the Hook</button>
      </div>`;
    let body = "";
    if (labMode === "dissect") {
      body = `<div class="card"><h2 class="card-title">🐙 Real Fish vs. Fake Phish Gallery</h2><p class="card-sub">Study real-world trick specimens safely on land. Never click fake links.</p><div class="indicator-list">${D.compareExamples.map(ex => `<div class="card" style="background:var(--bg-elev);box-shadow:none;padding:16px"><div class="flex-between mb-1"><strong>${esc(ex.title)}</strong><span class="pill pill-High">Trap: ${esc(ex.highlight)}</span></div><div class="mono low" style="font-size:0.86rem;word-break:break-all">🐠 REAL: ${esc(ex.real)}</div><div class="mono high mt-1" style="font-size:0.86rem;word-break:break-all">🦈 FAKE: ${esc(ex.fake)}</div><p class="muted mb-0 mt-1">${esc(ex.why)}</p></div>`).join("")}</div></div>`;
    } else if (labMode === "builder") {
      body = `<div class="card"><h2 class="card-title">🪝 Live Phish Bait Builder</h2><p class="card-sub">Attach phishing tricks to watch the Danger Depth plunge straight into the Abyss!</p><div class="defanged-bar mb-2" style="border-color:var(--accent-glow)"><span id="builder-url" class="mono" style="font-weight:700">${esc(buildCraftedUrl())}</span></div><div class="toggle-grid">${D.attackTricks.map(t => `<label class="trick-toggle ${builderTricks.has(t.id) ? 'on' : ''}"><input type="checkbox" data-trick="${t.id}" ${builderTricks.has(t.id) ? 'checked' : ''}><div><div class="trick-name">${esc(t.name)}</div><div class="trick-desc">${esc(t.desc)}</div></div></label>`).join("")}</div><div id="builder-result" class="mt-2"></div></div>`;
    } else {
      body = `<div class="card"><h2 class="card-title">✂️ Hook Clipper (URL Defanger)</h2><p class="card-sub">Blunt the hook before sharing a suspicious link in chat, email, or a report so nobody gets bitten.</p><input type="text" id="defang-input" class="mono" value="https://paypa1-secure.xyz/login"><div class="flex-gap mt-2"><button class="btn btn-primary" id="btn-do-defang">✂️ Clip Hook (Defang)</button><button class="btn" id="btn-do-refang">Restore Text</button></div><div id="defang-output" class="mt-2"></div></div>`;
    }
    root.innerHTML = segs + body;
    root.querySelectorAll("[data-lmode]").forEach(b => b.onclick = () => { labMode = b.dataset.lmode; playTone("click"); renderLab(root); });
    if (labMode === "builder") {
      refreshBuilder(root);
      root.querySelectorAll("[data-trick]").forEach(cb => cb.onchange = () => {
        const id = cb.dataset.trick;
        if (cb.checked) builderTricks.add(id); else builderTricks.delete(id);
        cb.closest(".trick-toggle").classList.toggle("on", cb.checked);
        if (!state.tricksTried.includes(id)) { state.tricksTried.push(id); saveState(); if (state.tricksTried.length >= 3) unlockBadge("lab_tinker"); }
        playTone("click"); refreshBuilder(root);
      });
    } else if (labMode === "defang") {
      const run = async (mode) => {
        const out = root.querySelector("#defang-output");
        try {
          const res = await api("/api/defang", { text: root.querySelector("#defang-input").value, mode });
          if (mode === "defang") unlockBadge("defanger");
          out.innerHTML = `<div class="defanged-bar"><span class="mono">${esc(res.output)}</span><button class="btn btn-sm btn-primary" id="copy-defang">Copy</button></div>`;
          out.querySelector("#copy-defang").onclick = () => copyText(res.output, "Copied!");
          playTone("safe");
        } catch (err) { out.innerHTML = `<span class="high">${esc(err.message)}</span>`; }
      };
      root.querySelector("#btn-do-defang").onclick = () => run("defang");
      root.querySelector("#btn-do-refang").onclick = () => run("refang");
    }
  }

  // =========================================================================
  // 5. PEARL QUIZ
  // =========================================================================
  function startQuiz(diff = "All") {
    const pool = D.quizQuestions.filter(q => diff === "All" || q.diff === diff);
    quiz = { diff, items: [...pool].sort(() => Math.random() - 0.5), idx: 0, score: 0, picked: null, xpGiven: false };
    render();
  }
  function renderQuiz(root) {
    if (!quiz) {
      root.innerHTML = `<div class="card" style="text-align:center;padding:40px 22px"><div style="font-size:3rem">💎🐚</div><h2 style="margin:6px 0">Pearl Quiz Reef</h2><p class="muted" style="max-width:480px;margin:0 auto 18px">Dive for Pearls by answering 12 phishing survival scenarios covering lookalikes, HTTPS myths, short links, and recovery steps.</p><div class="kpi" style="max-width:200px;margin:0 auto 20px"><div class="kpi-val" style="color:var(--pearl)">${state.quizBest}%</div><div class="kpi-lbl">Best Accuracy</div></div><div class="flex-gap" style="justify-content:center"><button class="btn btn-pearl" data-qstart="All">All Dives (12)</button><button class="btn" data-qstart="Easy">Shallow (Easy)</button><button class="btn" data-qstart="Medium">Reef (Medium)</button><button class="btn" data-qstart="Hard">Trench (Hard)</button></div></div>`;
      root.querySelectorAll("[data-qstart]").forEach(b => b.onclick = () => startQuiz(b.dataset.qstart));
      return;
    }
    if (quiz.idx >= quiz.items.length) {
      const pct = Math.round((quiz.score / quiz.items.length) * 100);
      if (pct > state.quizBest) { state.quizBest = pct; saveState(); }
      if (pct >= 80) unlockBadge("quiz_ace");
      if (!quiz.xpGiven) { quiz.xpGiven = true; addXp(quiz.score * 10 + 15, `Pearl Quiz (${pct}%)!`); }
      root.innerHTML = `<div class="card" style="text-align:center;padding:38px 20px"><div style="font-size:3.2rem">${pct >= 80 ? "👑" : pct >= 50 ? "🐠" : "🐚"}</div><h2>You surfaced with ${quiz.score} / ${quiz.items.length} (${pct}%)</h2><p class="muted">${pct >= 80 ? "True Abyss Guardian instincts!" : pct >= 50 ? "Strong swim! Check the Trench Lab to sharpen up." : "Great warm-up — dive again!"}</p><div class="flex-gap mt-2" style="justify-content:center"><button class="btn btn-pearl" id="quiz-retry">🔁 Dive Again</button><button class="btn" id="quiz-menu">Change Depth</button></div></div>`;
      root.querySelector("#quiz-retry").onclick = () => startQuiz(quiz.diff);
      root.querySelector("#quiz-menu").onclick = () => { quiz = null; renderQuiz(root); };
      return;
    }
    const q = quiz.items[quiz.idx];
    const letters = ["A", "B", "C", "D"];
    root.innerHTML = `<div class="card"><div class="flex-between mb-1"><span class="chip-label">DIVE ${quiz.idx + 1} OF ${quiz.items.length}</span><div class="flex-gap"><span class="pill pill-info">${esc(q.cat)}</span><span class="pill pill-${q.diff === 'Hard' ? 'High' : q.diff === 'Medium' ? 'Medium' : 'Low'}">${esc(q.diff)}</span></div></div><div class="progress-bar"><div class="progress-fill" style="width:${Math.round((quiz.idx / quiz.items.length) * 100)}%"></div></div><h3 style="font-size:1.2rem;margin:0 0 18px">${esc(q.q)}</h3><div>${q.opts.map((opt, i) => { let cls = ""; if (quiz.picked !== null) { if (i === q.ans) cls = "correct"; else if (i === quiz.picked) cls = "wrong"; } return `<button class="quiz-opt ${cls}" data-opt="${i}" ${quiz.picked !== null ? 'disabled' : ''}><span class="opt-letter">${letters[i]}</span><span>${esc(opt)}</span></button>`; }).join("")}</div>${quiz.picked !== null ? `<div class="indicator-item ${quiz.picked === q.ans ? 'sev-positive' : 'sev-high'} mt-2"><div class="ind-title ${quiz.picked === q.ans ? 'low' : 'high'}">${quiz.picked === q.ans ? "✓ Pearl Collected!" : "✗ Caught on a hook!"}</div><div class="ind-detail">${esc(q.why)}</div></div><button class="btn btn-primary mt-2" id="quiz-next">${quiz.idx + 1 === quiz.items.length ? "Surface with Pearls" : "Next Dive →"}</button>` : ""}</div>`;
    if (quiz.picked === null) {
      root.querySelectorAll("[data-opt]").forEach(btn => btn.onclick = () => {
        quiz.picked = Number(btn.dataset.opt);
        if (quiz.picked === q.ans) { quiz.score += 1; playTone("safe"); } else playTone("warn");
        renderQuiz(root);
      });
    } else {
      root.querySelector("#quiz-next").onclick = () => { quiz.idx += 1; quiz.picked = null; renderQuiz(root); };
    }
  }

  // =========================================================================
  // 6. DIVE LOG (History, Ocean Badges, Recovery Checklist, Glossary)
  // =========================================================================
  function renderPlaybook(root) {
    const segs = `
      <div class="seg-tabs">
        <button class="seg-tab ${playbookMode === 'history' ? 'active' : ''}" data-pmode="history">🧭 Dive History (${state.history.length})</button>
        <button class="seg-tab ${playbookMode === 'badges' ? 'active' : ''}" data-pmode="badges">🏅 Badges (${state.badges.length}/${D.badges.length})</button>
        <button class="seg-tab ${playbookMode === 'checklist' ? 'active' : ''}" data-pmode="checklist">🛟 Bitten by a Phish?</button>
        <button class="seg-tab ${playbookMode === 'glossary' ? 'active' : ''}" data-pmode="glossary">📖 Reef Guide</button>
      </div>`;
    let body = "";
    if (playbookMode === "history") {
      body = `<div class="card"><div class="flex-between mb-2"><div><h2 class="card-title mb-0">🧭 Captain's Dive Log</h2><div class="muted">Saved privately inside your browser.</div></div><div class="flex-gap">${state.history.length ? `<button class="btn btn-sm" id="hist-export">Export JSON</button><button class="btn btn-sm btn-danger" id="hist-clear">Clear</button>` : ""}</div></div>${state.history.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Mode</th><th>Target</th><th>Depth</th><th>Zone</th><th>Time</th></tr></thead><tbody>${state.history.map(h => `<tr><td><span class="pill pill-info">${esc(h.kind)}</span></td><td class="mono" style="font-size:0.8rem">${esc(h.target)}</td><td class="mono"><strong>${h.score}m</strong> (${esc(h.grade)})</td><td><span class="pill pill-${esc(h.level)}">${esc(h.level)}</span></td><td class="muted" style="font-size:0.78rem">${new Date(h.ts).toLocaleString()}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No sonar pings yet. Scan a link or bottle to log your voyage!</div>`}</div>`;
    } else if (playbookMode === "badges") {
      body = `<div class="card"><h2 class="card-title">🏅 Ocean Trophy Case</h2><p class="card-sub">Collect all ${D.badges.length} badges by playing Reef Arcade, slaying the Leviathan Boss, scanning links, and acing the Pearl Quiz!</p><div class="badge-grid">${D.badges.map(b => `<div class="badge-card ${state.badges.includes(b.id) ? 'unlocked' : ''}"><div class="badge-ico">${b.icon}</div><div class="badge-title">${esc(b.title)}</div><div class="badge-desc">${esc(b.desc)}</div></div>`).join("")}</div></div>`;
    } else if (playbookMode === "checklist") {
      body = `<div class="card"><h2 class="card-title">🛟 Bitten by a Phish? Rescue Checklist</h2><p class="card-sub">Act fast — check off every step as you secure your account.</p><div>${D.checklist.map((item, i) => { const done = state.checklist.includes(i); return `<label class="check-item ${done ? 'done' : ''}"><input type="checkbox" data-chk="${i}" ${done ? 'checked' : ''}><span>${esc(item)}</span></label>`; }).join("")}</div><button class="btn btn-sm btn-ghost mt-2" id="chk-reset">Reset Checklist</button></div>`;
    } else {
      body = `<div class="card"><h2 class="card-title">🐚 Golden Reef Safety Habits</h2><div class="grid-2 mt-2">${D.tips.map(t => `<div class="indicator-item sev-positive" style="margin:0">${esc(t)}</div>`).join("")}</div></div><div class="card"><h2 class="card-title">📖 Ocean Threat Glossary</h2><div class="grid-2 mt-2">${D.glossary.map(g => `<div class="indicator-item" style="margin:0"><div class="ind-title" style="color:var(--accent)">${esc(g.term)}</div><div class="ind-detail">${esc(g.def)}</div></div>`).join("")}</div></div>`;
    }
    root.innerHTML = segs + body;
    root.querySelectorAll("[data-pmode]").forEach(b => b.onclick = () => { playbookMode = b.dataset.pmode; playTone("click"); renderPlaybook(root); });
    root.querySelector("#hist-export")?.addEventListener("click", () => { downloadFile("phishguard-dive-log.json", JSON.stringify(state.history, null, 2), "application/json"); toast("Dive log exported!", "📥"); });
    root.querySelector("#hist-clear")?.addEventListener("click", () => { state.history = []; saveState(); toast("Dive log cleared", "🧹"); renderPlaybook(root); });
    root.querySelectorAll("[data-chk]").forEach(cb => cb.onchange = () => {
      const idx = Number(cb.dataset.chk);
      if (cb.checked && !state.checklist.includes(idx)) state.checklist.push(idx);
      else if (!cb.checked) state.checklist = state.checklist.filter(x => x !== idx);
      saveState(); cb.closest(".check-item").classList.toggle("done", cb.checked);
    });
    root.querySelector("#chk-reset")?.addEventListener("click", () => { state.checklist = []; saveState(); renderPlaybook(root); });
  }

  function init() {
    updateHud();
    document.querySelectorAll(".nav-tab").forEach(btn => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
    document.getElementById("brand-home").addEventListener("click", () => switchTab("game"));
    document.getElementById("btn-sound").addEventListener("click", () => {
      state.sound = !state.sound; saveState(); updateHud();
      toast(state.sound ? "Ocean audio ON" : "Ocean audio OFF", state.sound ? "🔊" : "🔇");
    });
    document.getElementById("btn-theme").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark"; saveState(); updateHud();
    });
    api("/api/health").then(info => {
      const el = document.getElementById("engine-stats");
      if (el && info.stats) el.textContent = `${info.engine} Reef Defense • ${info.stats.brands} brands • ${info.stats.shorteners} shorteners • ${info.stats.risky_tlds} risky TLDs`;
    }).catch(() => {});
    render();
  }

  init();
})();

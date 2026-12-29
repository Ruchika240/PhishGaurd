/* PhishGuard: Reef Defense — Playable HTML5 Canvas Ocean Arcade Game */
window.ReefArcade = (() => {
  "use strict";

  const PALETTES = [
    { body: "#0ea5e9", fin: "#38bdf8", belly: "#bae6fd" },
    { body: "#14b8a6", fin: "#2dd4bf", belly: "#ccfbf1" },
    { body: "#f59e0b", fin: "#fbbf24", belly: "#fef3c7" },
    { body: "#8b5cf6", fin: "#a78bfa", belly: "#ede9fe" },
    { body: "#ec4899", fin: "#f472b6", belly: "#fce7f3" },
    { body: "#22c55e", fin: "#4ade80", belly: "#dcfce7" },
  ];

  const WAVE_INFO = [
    null,
    { name: "Shallow Reef",    spawnMs: 2450, speedMin: 0.72, speedMax: 1.05, goal: 5, bgTop: "#09698f", bgBot: "#03263d" },
    { name: "Kelp Forest",     spawnMs: 2050, speedMin: 0.92, speedMax: 1.32, goal: 6, bgTop: "#075372", bgBot: "#021e31" },
    { name: "Twilight Trench", spawnMs: 1750, speedMin: 1.08, speedMax: 1.48, goal: 7, bgTop: "#063b5a", bgBot: "#011220" },
  ];

  let instance = null;

  function mount(canvas, callbacks) {
    unmount();
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    let W = 900, H = 450;
    function resize() {
      const rect = canvas.getBoundingClientRect();
      W = Math.max(320, rect.width || 900);
      H = Math.max(320, rect.height || 450);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();

    const state = {
      running: false,
      raf: null,
      lastTs: 0,
      time: 0,
      score: 0,
      lives: 3,
      wave: 1,
      caughtTotal: 0,
      waveCaught: 0,
      streak: 0,
      bestStreak: 0,
      sonarCharge: 100, // start ready to try!
      sonarActive: 0,   // seconds remaining
      sonarRing: null,  // { x, y, r, maxR, alpha }
      spawnTimer: 0.4,
      waveBanner: null, // { text, sub, life }
      fishes: [],
      boss: null,
      particles: [],
      ripples: [],
      popups: [],
      bubbles: [],
      bgSchool: [],
      hoverFish: null,
      log: [],
      bossDefeated: false,
    };

    // Ambient background bubbles & tiny distant school
    for (let i = 0; i < 26; i++) {
      state.bubbles.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 2 + Math.random() * 6,
        vy: 16 + Math.random() * 34,
        phase: Math.random() * Math.PI * 2,
      });
    }
    for (let i = 0; i < 12; i++) {
      state.bgSchool.push({
        x: Math.random() * W,
        y: 60 + Math.random() * (H - 160),
        s: 6 + Math.random() * 8,
        vx: 14 + Math.random() * 18,
        phase: Math.random() * Math.PI * 2,
      });
    }

    function pushLog(entry) {
      state.log.unshift(entry);
      if (state.log.length > 8) state.log.pop();
      callbacks.onLog?.(state.log);
    }

    function emitHud() {
      callbacks.onHud?.({
        score: state.score,
        lives: state.lives,
        wave: state.wave,
        caught: state.caughtTotal,
        streak: state.streak,
        bestStreak: state.bestStreak,
        sonarCharge: Math.round(state.sonarCharge),
        sonarActive: state.sonarActive > 0,
        bossHp: state.boss ? state.boss.hp : 0,
        bossMax: state.boss ? state.boss.maxHp : 0,
      });
    }

    function showBanner(text, sub) {
      state.waveBanner = { text, sub, life: 2.3 };
    }

    function spawnBurst(x, y, color, count = 16) {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const spd = 45 + Math.random() * 135;
        state.particles.push({
          x, y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 20,
          r: 2.5 + Math.random() * 4.5,
          life: 0.55 + Math.random() * 0.35,
          maxLife: 0.9,
          color,
        });
      }
    }

    function addPopup(x, y, text, color = "#fef08a", size = 18) {
      state.popups.push({ x, y, text, color, size, life: 1.05, maxLife: 1.05 });
    }

    function pickFishData() {
      const pool = window.PG_DATA.arcadeFish.filter(f => f.wave <= Math.min(state.wave, 3));
      // Slightly higher phish chance so action stays lively (58%)
      const wantPhish = Math.random() < 0.58;
      const subset = pool.filter(f => f.isPhish === wantPhish);
      const activeLabels = new Set(state.fishes.map(f => f.label));
      const fresh = subset.filter(f => !activeLabels.has(f.label));
      const src = fresh.length ? fresh : subset;
      return src[Math.floor(Math.random() * src.length)];
    }

    function spawnFish() {
      if (state.fishes.length >= 6 || state.boss) return;
      const wi = WAVE_INFO[Math.min(state.wave, 3)];
      const item = pickFishData();
      const fromLeft = Math.random() < 0.5;
      const pal = PALETTES[Math.floor(Math.random() * PALETTES.length)];
      const speed = (wi.speedMin + Math.random() * (wi.speedMax - wi.speedMin)) * (W / 14);
      const y = 92 + Math.random() * Math.max(80, H - 195);
      state.fishes.push({
        id: Math.random().toString(36).slice(2),
        ...item,
        x: fromLeft ? -70 : W + 70,
        y,
        baseY: y,
        dir: fromLeft ? 1 : -1,
        vx: fromLeft ? speed : -speed,
        amp: 10 + Math.random() * 14,
        freq: 1.5 + Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2,
        scale: 1 + Math.random() * 0.14,
        pal,
        hitFlash: 0,
      });
    }

    function spawnBoss() {
      state.fishes = [];
      const tags = [...window.PG_DATA.bossTags];
      state.boss = {
        x: W * 0.5,
        y: H * 0.48,
        baseY: H * 0.48,
        dir: 1,
        vx: W * 0.11,
        hp: 5,
        maxHp: 5,
        tags,
        tagIdx: 0,
        hitFlash: 0,
        phase: 0,
      };
      showBanner("BOSS: LEVIATHAN PHISHER!", "Tap the boss 5 times to shatter its fake lures!");
      callbacks.onSound?.("danger");
      emitHud();
    }

    function triggerSonar() {
      if (!state.running || state.sonarCharge < 100) return false;
      state.sonarCharge = 0;
      state.sonarActive = 5.0;
      state.sonarRing = { x: W / 2, y: H / 2, r: 10, maxR: Math.hypot(W, H) * 0.7, alpha: 1 };
      addPopup(W / 2, 72, "📡 SONAR PULSE! SLOW-MO + X-RAY", "#2dd4bf", 20);
      callbacks.onSound?.("scan");
      callbacks.onSonar?.();
      emitHud();
      return true;
    }

    function start() {
      state.running = true;
      state.score = 0;
      state.lives = 3;
      state.wave = 1;
      state.caughtTotal = 0;
      state.waveCaught = 0;
      state.streak = 0;
      state.bestStreak = 0;
      state.sonarCharge = 100;
      state.sonarActive = 0;
      state.sonarRing = null;
      state.fishes = [];
      state.boss = null;
      state.particles = [];
      state.ripples = [];
      state.popups = [];
      state.log = [];
      state.spawnTimer = 0.25;
      state.bossDefeated = false;
      callbacks.onLog?.([]);
      showBanner("WAVE 1: SHALLOW REEF", "Net the FAKE phish • Let real reef fish swim free!");
      callbacks.onSound?.("scan");
      emitHud();
      state.lastTs = performance.now();
      state.raf = requestAnimationFrame(loop);
    }

    function endGame(won = false) {
      state.running = false;
      if (state.raf) { cancelAnimationFrame(state.raf); state.raf = null; }
      callbacks.onEnd?.({
        won,
        score: state.score,
        wave: state.wave,
        caught: state.caughtTotal,
        bestStreak: state.bestStreak,
        bossDefeated: state.bossDefeated,
      });
    }

    function handleDamage(reason, urlLabel, why) {
      state.lives -= 1;
      state.streak = 0;
      callbacks.onShake?.();
      callbacks.onSound?.("danger");
      pushLog({ kind: "bad", label: urlLabel, note: `${reason} — ${why}` });
      emitHud();
      if (state.lives <= 0) {
        endGame(false);
      }
    }

    function handleWaveAdvance() {
      const wi = WAVE_INFO[Math.min(state.wave, 3)];
      if (state.wave <= 3 && state.waveCaught >= wi.goal) {
        state.wave += 1;
        state.waveCaught = 0;
        if (state.wave === 4) {
          spawnBoss();
        } else {
          const nw = WAVE_INFO[state.wave];
          showBanner(`WAVE ${state.wave}: ${nw.name.toUpperCase()}`, "Watch closer — trickier domains swimming in!");
          callbacks.onSound?.("xp");
        }
      }
    }

    function getPointer(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function hitTestFish(f, px, py) {
      const rx = 50 * f.scale;
      const ry = 30 * f.scale;
      // Also allow tapping the URL tag pill above the fish!
      const tagHit = Math.abs(px - f.x) < 105 && py >= f.y - 68 && py <= f.y - 20;
      const bodyHit = ((px - f.x) ** 2) / (rx ** 2) + ((py - f.y) ** 2) / (ry ** 2) <= 1.25;
      return bodyHit || tagHit;
    }

    function onClick(e) {
      if (!state.running) return;
      const { x, y } = getPointer(e);
      state.ripples.push({ x, y, r: 6, maxR: 52, alpha: 0.9 });

      // Boss click
      if (state.boss) {
        const b = state.boss;
        const hit = Math.hypot(x - b.x, y - b.y) < 92 || (Math.abs(x - b.x) < 120 && y >= b.y - 115 && y <= b.y - 50);
        if (hit) {
          b.hp -= 1;
          b.hitFlash = 0.25;
          const oldTag = b.tags[b.tagIdx % b.tags.length];
          b.tagIdx += 1;
          spawnBurst(x, y, "#fb7185", 22);
          spawnBurst(x, y, "#fef08a", 12);
          state.score += 180;
          state.caughtTotal += 1;
          state.streak += 1;
          state.bestStreak = Math.max(state.bestStreak, state.streak);
          callbacks.onCatch?.(state.caughtTotal, state.streak);
          addPopup(b.x, b.y - 65, b.hp > 0 ? `💥 CRACKED! ${b.hp} HP LEFT` : "🏆 LEVIATHAN DEFEATED! +500", "#fef08a", 20);
          pushLog({ kind: "good", label: oldTag, note: "Boss lure shattered!" });
          callbacks.onSound?.(b.hp > 0 ? "scan" : "xp");

          if (b.hp <= 0) {
            state.score += 500;
            state.bossDefeated = true;
            spawnBurst(b.x, b.y, "#2dd4bf", 40);
            spawnBurst(b.x, b.y, "#fef08a", 30);
            state.boss = null;
            callbacks.onBossDefeat?.();
            setTimeout(() => { if (state.running) endGame(true); }, 1100);
          }
          emitHud();
          return;
        }
      }

      // Check fishes (top-most first)
      for (let i = state.fishes.length - 1; i >= 0; i--) {
        const f = state.fishes[i];
        if (hitTestFish(f, x, y)) {
          state.fishes.splice(i, 1);
          if (f.isPhish) {
            state.streak += 1;
            state.bestStreak = Math.max(state.bestStreak, state.streak);
            state.caughtTotal += 1;
            state.waveCaught += 1;
            const pts = 100 + state.streak * 25;
            state.score += pts;
            state.sonarCharge = Math.min(100, state.sonarCharge + 28);
            spawnBurst(f.x, f.y, "#2dd4bf", 18);
            spawnBurst(f.x, f.y, "#fef08a", 10);
            addPopup(f.x, f.y - 26, `+${pts}${state.streak >= 3 ? ` 🔥x${state.streak}` : ""}`, "#fef08a", 19);
            pushLog({ kind: "good", label: f.label, note: `Caught! ${f.why}` });
            callbacks.onSound?.("safe");
            callbacks.onCatch?.(state.caughtTotal, state.streak);
            handleWaveAdvance();
          } else {
            spawnBurst(f.x, f.y, "#fb7185", 16);
            addPopup(f.x, f.y - 26, "OOPS! REAL FISH!", "#fb7185", 19);
            handleDamage("Safe fish caught!", f.label, f.why);
          }
          emitHud();
          return;
        }
      }

      // Missed water click — subtle bubble pop
      spawnBurst(x, y, "rgba(186,230,253,0.7)", 5);
      callbacks.onSound?.("click");
    }

    function onMove(e) {
      if (!state.running) { state.hoverFish = null; return; }
      const { x, y } = getPointer(e);
      state.hoverFish = state.fishes.find(f => hitTestFish(f, x, y)) || null;
    }

    function onKey(e) {
      if (state.running && (e.key === "s" || e.key === "S")) {
        triggerSonar();
      }
    }

    canvas.addEventListener("pointerdown", onClick);
    canvas.addEventListener("pointermove", onMove);
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", onKey);

    // ==================== RENDER HELPERS ====================
    function drawBackground() {
      const wi = WAVE_INFO[Math.min(state.wave, 3)];
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, wi.bgTop);
      grad.addColorStop(0.58, "#04314f");
      grad.addColorStop(1, wi.bgBot);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Shimmering sunlight shafts
      ctx.save();
      for (let i = 0; i < 5; i++) {
        const bx = W * (0.12 + i * 0.2) + Math.sin(state.time * 0.55 + i) * 28;
        const rg = ctx.createLinearGradient(bx, 0, bx + 40, H * 0.78);
        rg.addColorStop(0, "rgba(186, 230, 253, 0.14)");
        rg.addColorStop(1, "rgba(186, 230, 253, 0)");
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(bx - 24, 0);
        ctx.lineTo(bx + 36, 0);
        ctx.lineTo(bx + 92, H * 0.85);
        ctx.lineTo(bx - 64, H * 0.85);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Tiny background silhouette fish school
      ctx.save();
      ctx.fillStyle = "rgba(125, 211, 252, 0.12)";
      for (const sf of state.bgSchool) {
        ctx.beginPath();
        ctx.ellipse(sf.x, sf.y, sf.s, sf.s * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(sf.x - sf.s, sf.y);
        ctx.lineTo(sf.x - sf.s * 1.65, sf.y - sf.s * 0.45);
        ctx.lineTo(sf.x - sf.s * 1.65, sf.y + sf.s * 0.45);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Ambient bubbles
      for (const b of state.bubbles) {
        ctx.beginPath();
        ctx.arc(b.x + Math.sin(state.time * 1.8 + b.phase) * 6, b.y, b.r, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(186, 230, 253, 0.28)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Sandy seabed + swaying kelp
      const sand = ctx.createLinearGradient(0, H - 56, 0, H);
      sand.addColorStop(0, "rgba(12, 74, 96, 0.55)");
      sand.addColorStop(1, "rgba(2, 22, 34, 0.96)");
      ctx.fillStyle = sand;
      ctx.beginPath();
      ctx.moveTo(0, H - 32);
      for (let x = 0; x <= W; x += 60) {
        ctx.lineTo(x, H - 30 + Math.sin(x * 0.015) * 10);
      }
      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.fill();

      // Kelp strands
      ctx.save();
      ctx.lineCap = "round";
      [38, 72, W - 44, W - 78, W * 0.32].forEach((kx, idx) => {
        const sway = Math.sin(state.time * 1.6 + idx * 1.2) * 12;
        const kh = 72 + (idx % 3) * 26;
        ctx.strokeStyle = idx % 2 ? "rgba(45, 212, 191, 0.36)" : "rgba(16, 185, 129, 0.32)";
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(kx, H - 14);
        ctx.quadraticCurveTo(kx + sway, H - 14 - kh * 0.5, kx + sway * 0.6, H - 14 - kh);
        ctx.stroke();
      });
      ctx.restore();
    }

    function drawTag(x, y, text, borderColor, glow) {
      ctx.save();
      ctx.font = "700 12.5px ui-monospace, Menlo, Consolas, monospace";
      const tw = ctx.measureText(text).width;
      const pw = tw + 18;
      const ph = 25;
      const px = Math.max(8, Math.min(W - pw - 8, x - pw / 2));
      const py = Math.max(12, y - ph / 2);

      if (glow) {
        ctx.shadowColor = borderColor;
        ctx.shadowBlur = 14;
      }
      ctx.fillStyle = "rgba(2, 22, 36, 0.92)";
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = glow ? 2.2 : 1.6;
      roundRect(px, py, pw, ph, 12);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.fillStyle = "#f0f9ff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, px + pw / 2, py + ph / 2 + 0.5);
      ctx.restore();
    }

    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function drawFish(f) {
      const hovered = state.hoverFish && state.hoverFish.id === f.id;
      const xray = state.sonarActive > 0;
      const wag = Math.sin(state.time * 9 + f.phase) * 5;

      ctx.save();
      ctx.translate(f.x, f.y);

      // Sonar X-Ray ring highlights suspicious fish!
      if (xray && f.isPhish) {
        ctx.beginPath();
        ctx.arc(0, 0, 44 * f.scale + Math.sin(state.time * 10) * 4, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(251, 113, 133, 0.85)";
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (hovered) {
        ctx.beginPath();
        ctx.arc(0, 0, 42 * f.scale, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(254, 240, 138, 0.7)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.scale(f.dir * f.scale, f.scale);

      // Tail fin
      ctx.fillStyle = f.pal.fin;
      ctx.beginPath();
      ctx.moveTo(-26, 0);
      ctx.lineTo(-46, -16 + wag);
      ctx.lineTo(-41, 0);
      ctx.lineTo(-46, 16 + wag);
      ctx.closePath();
      ctx.fill();

      // Dorsal fin
      ctx.beginPath();
      ctx.moveTo(-10, -14);
      ctx.quadraticCurveTo(4, -29, 14, -14);
      ctx.closePath();
      ctx.fill();

      // Fish body
      ctx.fillStyle = f.pal.body;
      ctx.beginPath();
      ctx.ellipse(0, 0, 31, 19, 0, 0, Math.PI * 2);
      ctx.fill();

      // Belly sheen
      ctx.fillStyle = f.pal.belly;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.ellipse(2, 7, 22, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Subtle stripe
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-4, -15);
      ctx.quadraticCurveTo(-9, 0, -4, 15);
      ctx.stroke();

      // Eye
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(16, -4, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#041624";
      ctx.beginPath();
      ctx.arc(17.5, -4, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(18.5, -5.2, 1, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Draw crisp URL tag above the fish
      const tagBorder = xray ? (f.isPhish ? "#fb7185" : "#34d399") : hovered ? "#fef08a" : "#38bdf8";
      drawTag(f.x, f.y - 42 * f.scale, f.label, tagBorder, xray && f.isPhish || hovered);
    }

    function drawBoss() {
      const b = state.boss;
      if (!b) return;
      const wag = Math.sin(state.time * 7) * 14;
      ctx.save();
      ctx.translate(b.x, b.y);

      // Threat aura
      const aura = ctx.createRadialGradient(0, 0, 30, 0, 0, 120);
      aura.addColorStop(0, "rgba(255, 77, 109, 0.3)");
      aura.addColorStop(1, "rgba(255, 77, 109, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, 120, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.scale(b.dir, 1);

      // Huge tail
      ctx.fillStyle = "#be123c";
      ctx.beginPath();
      ctx.moveTo(-66, 0);
      ctx.lineTo(-108, -36 + wag);
      ctx.lineTo(-96, 0);
      ctx.lineTo(-108, 36 + wag);
      ctx.closePath();
      ctx.fill();

      // Angler lure stalk
      ctx.strokeStyle = "#fda4af";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(28, -42);
      ctx.quadraticCurveTo(68, -82, 92, -32);
      ctx.stroke();
      ctx.fillStyle = "#fef08a";
      ctx.shadowColor = "#fef08a";
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(92, -30, 11 + Math.sin(state.time * 8) * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Body
      ctx.fillStyle = b.hitFlash > 0 ? "#ffe4e6" : "#881337";
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, 74, 52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Jagged teeth
      ctx.fillStyle = "#fff";
      for (let t = 0; t < 5; t++) {
        const tx = 26 + t * 9;
        ctx.beginPath();
        ctx.moveTo(tx, 14);
        ctx.lineTo(tx + 4, 29);
        ctx.lineTo(tx + 8, 14);
        ctx.fill();
      }

      // Fierce glowing eye
      ctx.fillStyle = "#fef08a";
      ctx.beginPath();
      ctx.arc(36, -14, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1f0410";
      ctx.beginPath();
      ctx.arc(40, -14, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Boss HP Bar
      const bw = 150;
      ctx.fillStyle = "rgba(2,14,24,0.85)";
      roundRect(-bw / 2, 64, bw, 12, 6);
      ctx.fill();
      ctx.fillStyle = "#fb7185";
      roundRect(-bw / 2 + 2, 66, Math.max(0, (bw - 4) * (b.hp / b.maxHp)), 8, 4);
      ctx.fill();

      ctx.restore();

      drawTag(b.x, b.y - 84, `⚠ ${b.tags[b.tagIdx % b.tags.length]}`, "#ff4d6d", true);
    }

    function drawEffects() {
      // Sonar expanding ring
      if (state.sonarRing) {
        const sr = state.sonarRing;
        ctx.beginPath();
        ctx.arc(sr.x, sr.y, sr.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(45, 212, 191, ${sr.alpha})`;
        ctx.lineWidth = 4;
        ctx.stroke();
      }

      // Click ripples
      for (const rp of state.ripples) {
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(186, 230, 253, ${rp.alpha})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Burst particles
      for (const p of state.particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Floating score popups
      for (const pop of state.popups) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
        ctx.font = `900 ${pop.size}px "Trebuchet MS", system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillStyle = "#031523";
        ctx.fillText(pop.text, pop.x + 1.5, pop.y + 1.5);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
        ctx.restore();
      }

      // Wave banner
      if (state.waveBanner) {
        const wb = state.waveBanner;
        ctx.save();
        ctx.globalAlpha = Math.min(1, wb.life);
        ctx.fillStyle = "rgba(2, 20, 34, 0.78)";
        roundRect(W / 2 - 210, H / 2 - 42, 420, 84, 18);
        ctx.fill();
        ctx.strokeStyle = "rgba(45, 212, 191, 0.7)";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.fillStyle = "#fef08a";
        ctx.font = '900 22px "Trebuchet MS", system-ui, sans-serif';
        ctx.fillText(wb.text, W / 2, H / 2 - 8);
        ctx.fillStyle = "#bae6fd";
        ctx.font = '700 13.5px "Trebuchet MS", system-ui, sans-serif';
        ctx.fillText(wb.sub, W / 2, H / 2 + 19);
        ctx.restore();
      }
    }

    // ==================== MAIN LOOP ====================
    function loop(ts) {
      if (!state.running) return;
      const dt = Math.min(0.05, (ts - state.lastTs) / 1000);
      state.lastTs = ts;
      state.time += dt;

      const slowFactor = state.sonarActive > 0 ? 0.35 : 1.0;
      if (state.sonarActive > 0) {
        state.sonarActive = Math.max(0, state.sonarActive - dt);
        if (state.sonarActive === 0) emitHud();
      }
      if (state.sonarRing) {
        state.sonarRing.r += dt * 760;
        state.sonarRing.alpha = Math.max(0, 1 - state.sonarRing.r / state.sonarRing.maxR);
        if (state.sonarRing.alpha <= 0) state.sonarRing = null;
      }

      // Ambient updates
      for (const b of state.bubbles) {
        b.y -= b.vy * dt;
        if (b.y < -12) { b.y = H + 12; b.x = Math.random() * W; }
      }
      for (const sf of state.bgSchool) {
        sf.x += sf.vx * dt;
        if (sf.x > W + 30) { sf.x = -30; sf.y = 60 + Math.random() * (H - 160); }
      }

      // Spawn timer
      if (!state.boss) {
        state.spawnTimer -= dt * slowFactor;
        if (state.spawnTimer <= 0) {
          spawnFish();
          const wi = WAVE_INFO[Math.min(state.wave, 3)];
          state.spawnTimer = wi.spawnMs / 1000;
        }
      }

      // Update fishes
      for (let i = state.fishes.length - 1; i >= 0; i--) {
        const f = state.fishes[i];
        f.x += f.vx * dt * slowFactor;
        f.y = f.baseY + Math.sin(state.time * f.freq + f.phase) * f.amp;

        const out = (f.dir === 1 && f.x > W + 90) || (f.dir === -1 && f.x < -90);
        if (out) {
          state.fishes.splice(i, 1);
          if (f.isPhish) {
            handleDamage("A phish slipped past!", f.label, f.why);
          } else {
            // Reward letting real fish swim free!
            state.score += 15;
            state.sonarCharge = Math.min(100, state.sonarCharge + 6);
            emitHud();
          }
        }
      }

      // Update boss
      if (state.boss) {
        const b = state.boss;
        b.phase += dt * 1.8;
        b.x += b.vx * b.dir * dt * slowFactor;
        b.y = b.baseY + Math.sin(b.phase) * 44;
        if (b.x > W - 110) b.dir = -1;
        if (b.x < 110) b.dir = 1;
        if (b.hitFlash > 0) b.hitFlash -= dt;
      }

      // Update particles, ripples, popups, banner
      state.particles.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt; p.life -= dt; });
      state.particles = state.particles.filter(p => p.life > 0);
      state.ripples.forEach(r => { r.r += dt * 120; r.alpha -= dt * 2.2; });
      state.ripples = state.ripples.filter(r => r.alpha > 0);
      state.popups.forEach(p => { p.y -= dt * 36; p.life -= dt; });
      state.popups = state.popups.filter(p => p.life > 0);
      if (state.waveBanner) {
        state.waveBanner.life -= dt;
        if (state.waveBanner.life <= 0) state.waveBanner = null;
      }

      // Render frame
      drawBackground();
      state.fishes.forEach(drawFish);
      drawBoss();
      drawEffects();

      state.raf = requestAnimationFrame(loop);
    }

    // Draw idle reef preview behind start overlay
    drawBackground();

    function destroy() {
      state.running = false;
      if (state.raf) cancelAnimationFrame(state.raf);
      canvas.removeEventListener("pointerdown", onClick);
      canvas.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", onKey);
    }

    instance = { start, triggerSonar, destroy };
    return instance;
  }

  function unmount() {
    if (instance) { instance.destroy(); instance = null; }
  }

  return { mount, unmount, start: () => instance?.start(), triggerSonar: () => instance?.triggerSonar() };
})();

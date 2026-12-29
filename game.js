(() => {
  "use strict";

  const LOGICAL_WIDTH = 960;
  const LOGICAL_HEIGHT = 540;
  const WORLD_WIDTH = 3385;
  const FALL_DEATH_Y = 610;
  const FIXED_DT = 1 / 60;

  const PHYSICS = {
    maxSpeed: 290,
    groundAccel: 2400,
    groundDecel: 2600,
    airAccel: 1750,
    airDecel: 420,
    gravity: 1550,
    fallGravityMult: 1.25,
    maxFallSpeed: 900,
    jumpVelocity: -610,
    jumpCutMultiplier: 0.48,
    coyoteTime: 0.11,
    jumpBufferTime: 0.12,
  };

  const STORAGE_KEY = "sky_meadow_phase1_best_v1";

  const dom = {
    canvas: document.getElementById("gameCanvas"),
    canvasWrap: document.getElementById("canvasWrap"),
    scoreValue: document.getElementById("scoreValue"),
    coinsValue: document.getElementById("coinsValue"),
    timerValue: document.getElementById("timerValue"),
    bestValue: document.getElementById("bestValue"),
    progressFill: document.getElementById("progressFill"),
    progressPct: document.getElementById("progressPct"),
    statusBadge: document.getElementById("statusBadge"),
    restartBtn: document.getElementById("restartBtn"),
    muteBtn: document.getElementById("muteBtn"),
    soundOnIcon: document.getElementById("soundOnIcon"),
    soundOffIcon: document.getElementById("soundOffIcon"),
    overlay: document.getElementById("overlay"),
    overlayKicker: document.getElementById("overlayKicker"),
    overlayTitle: document.getElementById("overlayTitle"),
    overlaySubtitle: document.getElementById("overlaySubtitle"),
    overlayScore: document.getElementById("overlayScore"),
    overlayTime: document.getElementById("overlayTime"),
    overlayCoins: document.getElementById("overlayCoins"),
    overlayNote: document.getElementById("overlayNote"),
    overlayRestartBtn: document.getElementById("overlayRestartBtn"),
    touchControls: document.getElementById("touchControls"),
  };

  const ctx = dom.canvas.getContext("2d");

  // ---------- Audio (Web Audio API synth SFX) ----------
  class SoundEffects {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    unlock() {
      if (this.muted) return;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      dom.soundOnIcon.hidden = this.muted;
      dom.soundOffIcon.hidden = !this.muted;
      return this.muted;
    }

    tone({ startFreq, endFreq = startFreq, duration = 0.12, type = "sine", volume = 0.11, delay = 0 }) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, now);
      if (endFreq !== startFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    jump() {
      this.tone({ startFreq: 250, endFreq: 520, duration: 0.13, type: "triangle", volume: 0.1 });
    }

    land(impactRatio) {
      const vol = 0.03 + Math.min(1, impactRatio) * 0.06;
      this.tone({ startFreq: 120, endFreq: 58, duration: 0.075, type: "sine", volume: vol });
    }

    coin() {
      this.tone({ startFreq: 880, endFreq: 880, duration: 0.07, type: "sine", volume: 0.09, delay: 0 });
      this.tone({ startFreq: 1175, endFreq: 1320, duration: 0.14, type: "sine", volume: 0.09, delay: 0.055 });
    }

    hit() {
      this.tone({ startFreq: 210, endFreq: 75, duration: 0.22, type: "sawtooth", volume: 0.09 });
    }

    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        this.tone({ startFreq: freq, endFreq: freq, duration: 0.22, type: "triangle", volume: 0.11, delay: i * 0.085 });
      });
    }
  }

  const sfx = new SoundEffects();

  // ---------- Level Definition ----------
  function createLevel() {
    const platforms = [
      // Starting meadow
      { x: 0, y: 440, w: 520, h: 160, kind: "ground" },
      // Crate step (44px high)
      { x: 350, y: 396, w: 46, h: 44, kind: "crate" },

      // After Gap 1 (520 -> 625, 105px)
      { x: 625, y: 440, w: 485, h: 160, kind: "ground" },
      // Solid stepping block (64px high)
      { x: 745, y: 376, w: 68, h: 64, kind: "stone" },

      // Elevated floating steps
      { x: 1210, y: 375, w: 150, h: 28, kind: "floating" },
      { x: 1455, y: 315, w: 160, h: 28, kind: "floating" },
      { x: 1715, y: 365, w: 135, h: 28, kind: "floating" },

      // Spike run ground (after 95px drop)
      { x: 1945, y: 440, w: 545, h: 160, kind: "ground" },
      // Solid pillar obstacle
      { x: 2200, y: 370, w: 58, h: 70, kind: "stone" },
      // Small wooden crate near start of run
      { x: 1985, y: 400, w: 40, h: 40, kind: "crate" },

      // Final climb (120px, 115px, 115px gaps)
      { x: 2610, y: 395, w: 135, h: 28, kind: "floating" },
      { x: 2860, y: 335, w: 130, h: 28, kind: "floating" },

      // Finish plateau
      { x: 3105, y: 300, w: 280, h: 300, kind: "ground" },
    ];

    // Spike hazards (x, y = top of hazard, w, h)
    const spikes = [
      { x: 912, y: 416, w: 56, h: 24, count: 2 },
      { x: 2070, y: 416, w: 56, h: 24, count: 2 },
      { x: 2318, y: 416, w: 78, h: 24, count: 3 },
    ];

    // Coins placed along intuitive jump arcs and rewards
    const coinCoords = [
      [210, 400], [260, 400],
      [373, 352],
      [572, 345],
      [779, 330],
      [940, 342],
      [1160, 325],
      [1285, 335],
      [1408, 270],
      [1515, 272], [1565, 272],
      [1665, 290],
      [1782, 322],
      [2098, 340],
      [2229, 324],
      [2357, 332],
      [2550, 335],
      [2678, 352],
      [2802, 285],
      [2925, 292],
      [3048, 248],
    ];

    const coins = coinCoords.map(([x, y], index) => ({
      id: index,
      x,
      y,
      r: 11,
      collected: false,
      phase: index * 0.45,
    }));

    // Subtle decorative props anchored to platforms
    const bushes = [
      { x: 145, y: 440, s: 1.0 },
      { x: 455, y: 440, s: 0.78 },
      { x: 675, y: 440, s: 0.85 },
      { x: 1035, y: 440, s: 1.05 },
      { x: 2425, y: 440, s: 0.85 },
      { x: 3160, y: 300, s: 0.85 },
      { x: 3325, y: 300, s: 1.0 },
    ];

    const signposts = [
      { x: 120, y: 440, label: "GO" },
      { x: 3130, y: 300, label: "FIN" },
    ];

    const clouds = [
      { x: 120, y: 88, s: 1.05, speed: 9 },
      { x: 470, y: 128, s: 0.78, speed: 6 },
      { x: 840, y: 74, s: 1.18, speed: 8 },
      { x: 1260, y: 116, s: 0.9, speed: 7 },
      { x: 1680, y: 80, s: 1.12, speed: 10 },
      { x: 2150, y: 132, s: 0.84, speed: 6.5 },
    ];

    const finishFlag = {
      x: 3250,
      baseY: 300,
      poleHeight: 118,
      hitW: 40,
      hitH: 118,
    };

    return {
      spawn: { x: 76, y: 400 },
      platforms,
      spikes,
      coins,
      bushes,
      signposts,
      clouds,
      finishFlag,
    };
  }

  // ---------- Persistence ----------
  function loadBest() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (typeof parsed.score === "number" && typeof parsed.time === "number") {
        return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  }

  function saveBest(score, time) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ score, time }));
    } catch {
      // Ignore storage errors
    }
  }

  // ---------- Game State ----------
  let level = createLevel();
  let best = loadBest();

  const input = {
    left: false,
    right: false,
    jumpHeld: false,
    jumpBuffer: 0,
  };

  const state = {
    mode: "ready", // "ready" | "playing" | "won" | "lost"
    elapsedTime: 0,
    score: 0,
    coinCount: 0,
    totalCoins: level.coins.length,
    worldTime: 0,
    cameraX: 0,
    shakeTime: 0,
    shakeMag: 0,
    failReason: "",
    particles: [],
    popups: [],
    flagWaveBoost: 0,
  };

  const player = {
    x: level.spawn.x,
    y: level.spawn.y,
    w: 30,
    h: 40,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: false,
    coyoteTimer: 0,
    scaleX: 1,
    scaleY: 1,
    runCycle: 0,
    blinkTimer: 2.6,
    blinking: false,
    scarfPoints: [],
    alive: true,
  };

  function initScarf() {
    player.scarfPoints = Array.from({ length: 5 }, (_, i) => ({
      x: player.x + player.w * 0.5 - i * 5 * player.facing,
      y: player.y + 18,
    }));
  }

  function formatTime(seconds) {
    const safe = Math.max(0, seconds);
    const mins = Math.floor(safe / 60);
    const secs = Math.floor(safe % 60);
    const tenths = Math.floor((safe * 10) % 10);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
  }

  function syncBestHud() {
    if (best) {
      dom.bestValue.textContent = `${best.score} · ${formatTime(best.time)}`;
    } else {
      dom.bestValue.textContent = "—";
    }
  }

  function syncHud() {
    dom.scoreValue.textContent = String(state.score);
    dom.coinsValue.textContent = `${state.coinCount}/${state.totalCoins}`;
    dom.timerValue.textContent = formatTime(state.elapsedTime);

    const startX = level.spawn.x;
    const goalX = level.finishFlag.x - player.w * 0.5;
    const pct = Math.max(0, Math.min(100, Math.round(((player.x - startX) / (goalX - startX)) * 100)));
    dom.progressFill.style.width = `${state.mode === "won" ? 100 : pct}%`;
    dom.progressPct.textContent = `${state.mode === "won" ? 100 : pct}%`;
  }

  function hideOverlay() {
    dom.overlay.hidden = true;
  }

  function showOverlay({ kicker, isFail, title, subtitle, score, time, coins, totalCoins, note, btnLabel }) {
    dom.overlayKicker.textContent = kicker;
    dom.overlayKicker.classList.toggle("is-fail", Boolean(isFail));
    dom.overlayTitle.textContent = title;
    dom.overlaySubtitle.textContent = subtitle;
    dom.overlayScore.textContent = String(score);
    dom.overlayTime.textContent = formatTime(time);
    dom.overlayCoins.textContent = `${coins}/${totalCoins}`;
    dom.overlayNote.textContent = note || "";
    dom.overlayRestartBtn.textContent = btnLabel;
    dom.overlay.hidden = false;
  }

  function resetGame() {
    level = createLevel();
    state.mode = "ready";
    state.elapsedTime = 0;
    state.score = 0;
    state.coinCount = 0;
    state.totalCoins = level.coins.length;
    state.cameraX = 0;
    state.shakeTime = 0;
    state.shakeMag = 0;
    state.failReason = "";
    state.particles = [];
    state.popups = [];
    state.flagWaveBoost = 0;

    player.x = level.spawn.x;
    player.y = level.spawn.y;
    player.vx = 0;
    player.vy = 0;
    player.facing = 1;
    player.grounded = false;
    player.coyoteTimer = 0;
    player.scaleX = 1;
    player.scaleY = 1;
    player.runCycle = 0;
    player.alive = true;
    initScarf();

    input.jumpBuffer = 0;
    hideOverlay();
    dom.statusBadge.textContent = "Move with ← → / A D · Jump with Space / W / ↑";
    dom.statusBadge.classList.remove("is-hidden");
    syncBestHud();
    syncHud();
  }

  // ---------- Particles & Popups ----------
  function spawnBurst(x, y, count, palette, speedMin = 40, speedMax = 170, gravity = 460, sizeMin = 3, sizeMax = 6) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const life = 0.35 + Math.random() * 0.45;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        color: palette[i % palette.length],
        life,
        maxLife: life,
        gravity,
        shape: "circle",
      });
    }
  }

  function spawnDust(x, y, count = 5) {
    for (let i = 0; i < count; i++) {
      const life = 0.22 + Math.random() * 0.18;
      state.particles.push({
        x: x + (Math.random() - 0.5) * 16,
        y: y - 2,
        vx: (Math.random() - 0.5) * 90,
        vy: -(18 + Math.random() * 48),
        size: 3 + Math.random() * 4,
        color: "rgba(255, 250, 240, 0.85)",
        life,
        maxLife: life,
        gravity: 90,
        shape: "circle",
      });
    }
  }

  function spawnConfetti(x, y) {
    const colors = ["#10b981", "#f59e0b", "#3b82f6", "#ef4444", "#a855f7", "#facc15"];
    for (let i = 0; i < 42; i++) {
      const angle = -Math.PI * 0.85 + Math.random() * Math.PI * 0.7;
      const speed = 130 + Math.random() * 240;
      const life = 1.0 + Math.random() * 0.9;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 5 + Math.random() * 4,
        color: colors[i % colors.length],
        life,
        maxLife: life,
        gravity: 340,
        shape: "rect",
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 10,
      });
    }
  }

  function spawnPopup(x, y, text, color = "#b45309") {
    state.popups.push({
      x,
      y,
      text,
      color,
      life: 0.75,
      maxLife: 0.75,
    });
  }

  // ---------- Input Handling ----------
  function setMoveState(control, active) {
    if (control === "left") input.left = active;
    if (control === "right") input.right = active;
    if (control === "jump") {
      if (active && !input.jumpHeld) {
        input.jumpBuffer = PHYSICS.jumpBufferTime;
      }
      if (!active && input.jumpHeld && player.vy < 0 && state.mode === "playing") {
        player.vy *= PHYSICS.jumpCutMultiplier;
      }
      input.jumpHeld = active;
    }
  }

  function handleKeyDown(e) {
    const code = e.code;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(code)) {
      e.preventDefault();
    }

    sfx.unlock();

    if (e.repeat && (code === "Space" || code === "ArrowUp" || code === "KeyW" || code === "KeyR")) {
      return;
    }

    if (code === "KeyR") {
      resetGame();
      return;
    }

    if (code === "KeyM") {
      sfx.toggleMute();
      return;
    }

    if ((state.mode === "won" || state.mode === "lost") && (code === "Enter" || code === "Space")) {
      resetGame();
      return;
    }

    if (code === "ArrowLeft" || code === "KeyA") setMoveState("left", true);
    if (code === "ArrowRight" || code === "KeyD") setMoveState("right", true);
    if (code === "ArrowUp" || code === "KeyW" || code === "Space") setMoveState("jump", true);
  }

  function handleKeyUp(e) {
    const code = e.code;
    if (code === "ArrowLeft" || code === "KeyA") setMoveState("left", false);
    if (code === "ArrowRight" || code === "KeyD") setMoveState("right", false);
    if (code === "ArrowUp" || code === "KeyW" || code === "Space") setMoveState("jump", false);
  }

  function clearInputsOnBlur() {
    input.left = false;
    input.right = false;
    input.jumpHeld = false;
    input.jumpBuffer = 0;
  }

  function bindTouchControls() {
    if (!dom.touchControls) return;
    dom.touchControls.querySelectorAll("[data-control]").forEach((btn) => {
      const control = btn.dataset.control;
      const press = (e) => {
        e.preventDefault();
        sfx.unlock();
        btn.classList.add("is-pressed");
        setMoveState(control, true);
      };
      const release = (e) => {
        e.preventDefault();
        btn.classList.remove("is-pressed");
        setMoveState(control, false);
      };
      btn.addEventListener("pointerdown", press);
      btn.addEventListener("pointerup", release);
      btn.addEventListener("pointercancel", release);
      btn.addEventListener("pointerleave", release);
    });
  }

  // ---------- Collision & Physics ----------
  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function startPlayingIfNeeded() {
    if (state.mode !== "ready") return;
    if (input.left || input.right || input.jumpBuffer > 0) {
      state.mode = "playing";
      dom.statusBadge.classList.add("is-hidden");
    }
  }

  function triggerLoss(reason) {
    if (state.mode !== "playing") return;
    state.mode = "lost";
    state.failReason = reason;
    player.alive = false;
    state.shakeTime = 0.24;
    state.shakeMag = 7;
    sfx.hit();

    spawnBurst(
      player.x + player.w * 0.5,
      player.y + player.h * 0.5,
      18,
      ["#ef4444", "#f97316", "#fde047", "#ffffff"],
      60,
      210,
      500
    );

    const subtitle = reason === "spikes"
      ? "Watch out for the spikes — hop cleanly over them!"
      : "Mind the gaps — try jumping near the platform edge.";

    showOverlay({
      kicker: "Try Again",
      isFail: true,
      title: reason === "spikes" ? "Hit a Spike!" : "Fell in the Gap!",
      subtitle,
      score: state.score,
      time: state.elapsedTime,
      coins: state.coinCount,
      totalCoins: state.totalCoins,
      note: "Press R or click below to restart immediately.",
      btnLabel: "Restart Level",
    });
    syncHud();
  }

  function triggerWin() {
    if (state.mode !== "playing") return;
    state.mode = "won";
    state.flagWaveBoost = 1;
    sfx.win();

    const finishBonus = 500;
    const timeBonus = Math.max(0, Math.round((60 - state.elapsedTime) * 10));
    state.score += finishBonus + timeBonus;

    let note = `Finish +${finishBonus} · Speed bonus +${timeBonus}`;
    const isNewBest = !best || state.score > best.score || (state.score === best.score && state.elapsedTime < best.time);
    if (isNewBest) {
      best = { score: state.score, time: state.elapsedTime };
      saveBest(best.score, best.time);
      note = `New Best! Finish +${finishBonus} · Speed bonus +${timeBonus}`;
      syncBestHud();
    }

    spawnConfetti(level.finishFlag.x, level.finishFlag.baseY - level.finishFlag.poleHeight + 18);
    spawnPopup(level.finishFlag.x, level.finishFlag.baseY - 125, `+${finishBonus + timeBonus}`, "#0f766e");

    showOverlay({
      kicker: "Course Clear",
      isFail: false,
      title: "Finish Reached!",
      subtitle: state.coinCount === state.totalCoins
        ? "Perfect run — every coin collected!"
        : "Awesome run across Sky Meadow!",
      score: state.score,
      time: state.elapsedTime,
      coins: state.coinCount,
      totalCoins: state.totalCoins,
      note,
      btnLabel: "Play Again",
    });
    syncHud();
  }

  function updateScarf(dt) {
    const anchorX = player.x + player.w * 0.5 - player.facing * 4;
    const anchorY = player.y + 18;
    if (player.scarfPoints.length === 0) initScarf();
    player.scarfPoints[0].x = anchorX;
    player.scarfPoints[0].y = anchorY;

    const segLen = 5.5;
    for (let i = 1; i < player.scarfPoints.length; i++) {
      const prev = player.scarfPoints[i - 1];
      const curr = player.scarfPoints[i];
      const flutter = Math.sin(state.worldTime * 10 - i * 0.9) * (12 + Math.abs(player.vx) * 0.08);
      const targetX = prev.x - player.facing * segLen - player.vx * 0.014;
      const targetY = prev.y + 1.1 + flutter * 0.04 - player.vy * 0.005;
      curr.x += (targetX - curr.x) * Math.min(1, dt * 18);
      curr.y += (targetY - curr.y) * Math.min(1, dt * 18);
    }
  }

  function updateParticles(dt) {
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        state.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.shape === "rect") p.rot += p.vrot * dt;
    }

    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.life -= dt;
      pop.y -= 42 * dt;
      if (pop.life <= 0) state.popups.splice(i, 1);
    }
  }

  function stepSimulation(dt) {
    state.worldTime += dt;
    if (state.shakeTime > 0) state.shakeTime = Math.max(0, state.shakeTime - dt);
    if (state.flagWaveBoost > 0) state.flagWaveBoost = Math.max(0, state.flagWaveBoost - dt * 0.5);

    // Move drifting clouds
    for (const cloud of level.clouds) {
      cloud.x -= cloud.speed * dt;
      if (cloud.x < -220) cloud.x = WORLD_WIDTH * 0.72 + 260;
    }

    updateParticles(dt);

    // Blink animation
    player.blinkTimer -= dt;
    if (player.blinkTimer <= 0) {
      player.blinking = !player.blinking;
      player.blinkTimer = player.blinking ? 0.11 : 2.2 + Math.random() * 2.4;
    }

    if (state.mode === "ready") {
      startPlayingIfNeeded();
    }

    if (state.mode === "ready") {
      // Gentle settle onto starting ground while waiting
      player.vy = Math.min(PHYSICS.maxFallSpeed, player.vy + PHYSICS.gravity * dt);
      player.y += player.vy * dt;
      for (const plat of level.platforms) {
        if (rectsOverlap(player.x, player.y, player.w, player.h, plat.x, plat.y, plat.w, plat.h)) {
          player.y = plat.y - player.h;
          player.vy = 0;
          player.grounded = true;
        }
      }
      updateScarf(dt);
      return;
    }

    if (state.mode === "won") {
      // Celebratory idle bounce gently settles on plateau
      player.vx *= 0.85;
      player.vy = Math.min(PHYSICS.maxFallSpeed, player.vy + PHYSICS.gravity * dt);
      player.y += player.vy * dt;
      for (const plat of level.platforms) {
        if (player.vy >= 0 && rectsOverlap(player.x, player.y, player.w, player.h, plat.x, plat.y, plat.w, plat.h)) {
          player.y = plat.y - player.h;
          player.vy = 0;
          player.grounded = true;
        }
      }
      player.scaleX += (1 - player.scaleX) * Math.min(1, dt * 14);
      player.scaleY += (1 - player.scaleY) * Math.min(1, dt * 14);
      updateScarf(dt);
      return;
    }

    if (state.mode === "lost") {
      return;
    }

    // Active play
    state.elapsedTime += dt;

    // Horizontal movement
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (dir !== 0) {
      player.facing = dir;
      const accel = player.grounded ? PHYSICS.groundAccel : PHYSICS.airAccel;
      player.vx += dir * accel * dt;
      if (Math.abs(player.vx) > PHYSICS.maxSpeed) {
        player.vx = Math.sign(player.vx) * PHYSICS.maxSpeed;
      }
    } else {
      const decel = player.grounded ? PHYSICS.groundDecel : PHYSICS.airDecel;
      if (Math.abs(player.vx) <= decel * dt) {
        player.vx = 0;
      } else {
        player.vx -= Math.sign(player.vx) * decel * dt;
      }
    }

    // Jump buffer & coyote time
    if (input.jumpBuffer > 0) input.jumpBuffer = Math.max(0, input.jumpBuffer - dt);
    if (player.grounded) {
      player.coyoteTimer = PHYSICS.coyoteTime;
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    }

    if (input.jumpBuffer > 0 && player.coyoteTimer > 0) {
      player.vy = PHYSICS.jumpVelocity;
      player.grounded = false;
      player.coyoteTimer = 0;
      input.jumpBuffer = 0;
      player.scaleX = 0.82;
      player.scaleY = 1.22;
      spawnDust(player.x + player.w * 0.5, player.y + player.h, 6);
      sfx.jump();
    }

    // Gravity (heavier on descent for crisp feel)
    const gravMult = player.vy > 0 ? PHYSICS.fallGravityMult : 1;
    player.vy = Math.min(PHYSICS.maxFallSpeed, player.vy + PHYSICS.gravity * gravMult * dt);

    // Move horizontally & resolve X collisions
    player.x += player.vx * dt;
    if (player.x < 0) {
      player.x = 0;
      player.vx = 0;
    } else if (player.x + player.w > WORLD_WIDTH) {
      player.x = WORLD_WIDTH - player.w;
      player.vx = 0;
    }

    for (const plat of level.platforms) {
      if (rectsOverlap(player.x, player.y, player.w, player.h, plat.x, plat.y, plat.w, plat.h)) {
        if (player.vx > 0) {
          player.x = plat.x - player.w;
        } else if (player.vx < 0) {
          player.x = plat.x + plat.w;
        }
        player.vx = 0;
      }
    }

    // Move vertically & resolve Y collisions
    const wasGrounded = player.grounded;
    const prevVy = player.vy;
    player.grounded = false;
    player.y += player.vy * dt;

    for (const plat of level.platforms) {
      if (rectsOverlap(player.x, player.y, player.w, player.h, plat.x, plat.y, plat.w, plat.h)) {
        if (player.vy > 0) {
          player.y = plat.y - player.h;
          player.vy = 0;
          player.grounded = true;
        } else if (player.vy < 0) {
          player.y = plat.y + plat.h;
          player.vy = 0;
        }
      }
    }

    // Landing feedback
    if (player.grounded && !wasGrounded) {
      const impact = Math.min(1, prevVy / 750);
      player.scaleX = 1 + 0.22 * impact;
      player.scaleY = 1 - 0.18 * impact;
      spawnDust(player.x + player.w * 0.5, player.y + player.h, 5 + Math.round(impact * 4));
      sfx.land(impact);
    }

    // Squash & stretch recovery
    player.scaleX += (1 - player.scaleX) * Math.min(1, dt * 15);
    player.scaleY += (1 - player.scaleY) * Math.min(1, dt * 15);

    // Run cycle animation
    if (player.grounded && Math.abs(player.vx) > 20) {
      player.runCycle += (Math.abs(player.vx) / PHYSICS.maxSpeed) * dt * 14;
    } else {
      player.runCycle = 0;
    }

    // Collectible coins
    for (const coin of level.coins) {
      if (coin.collected) continue;
      const cx = coin.x;
      const cy = coin.y + Math.sin(state.worldTime * 3.8 + coin.phase) * 4;
      const px = player.x + player.w * 0.5;
      const py = player.y + player.h * 0.5;
      const dx = px - cx;
      const dy = py - cy;
      if (dx * dx + dy * dy <= (coin.r + 19) * (coin.r + 19)) {
        coin.collected = true;
        state.coinCount += 1;
        state.score += 100;
        sfx.coin();
        spawnBurst(cx, cy, 10, ["#fde047", "#f59e0b", "#fef9c3"], 50, 145, 220, 2.5, 5);
        spawnPopup(cx, cy - 10, "+100", "#b45309");
      }
    }

    // Spike hazard check (slightly forgiving inset hitbox)
    for (const spike of level.spikes) {
      const insetX = 5;
      const insetTop = 6;
      if (
        rectsOverlap(
          player.x,
          player.y,
          player.w,
          player.h,
          spike.x + insetX,
          spike.y + insetTop,
          spike.w - insetX * 2,
          spike.h - insetTop
        )
      ) {
        triggerLoss("spikes");
        return;
      }
    }

    // Fall into gap check
    if (player.y > FALL_DEATH_Y) {
      triggerLoss("gap");
      return;
    }

    // Finish flag check
    const flag = level.finishFlag;
    if (
      rectsOverlap(
        player.x,
        player.y,
        player.w,
        player.h,
        flag.x - flag.hitW * 0.5,
        flag.baseY - flag.hitH,
        flag.hitW,
        flag.hitH
      )
    ) {
      triggerWin();
      return;
    }

    // Smooth horizontal camera with gentle lookahead
    const lookAhead = player.facing * 55;
    const targetCamX = player.x + player.w * 0.5 + lookAhead - LOGICAL_WIDTH * 0.42;
    const clampedTarget = Math.max(0, Math.min(WORLD_WIDTH - LOGICAL_WIDTH, targetCamX));
    state.cameraX += (clampedTarget - state.cameraX) * Math.min(1, dt * 6.5);

    updateScarf(dt);
    syncHud();
  }

  // ---------- Rendering ----------
  function roundedRectPath(x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawSkyAndParallax() {
    // Sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    sky.addColorStop(0, "#5db3f0");
    sky.addColorStop(0.58, "#9fd8fb");
    sky.addColorStop(1, "#eaf7ff");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Sun with soft halo
    const sunX = 795 - state.cameraX * 0.03;
    const sunY = 92;
    const halo = ctx.createRadialGradient(sunX, sunY, 18, sunX, sunY, 96);
    halo.addColorStop(0, "rgba(255, 249, 196, 0.9)");
    halo.addColorStop(0.45, "rgba(255, 236, 153, 0.3)");
    halo.addColorStop(1, "rgba(255, 236, 153, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 96, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fff4a3";
    ctx.beginPath();
    ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
    ctx.fill();

    // Clouds (slow parallax)
    for (const cloud of level.clouds) {
      const cx = cloud.x - state.cameraX * 0.18;
      if (cx < -160 || cx > LOGICAL_WIDTH + 160) continue;
      ctx.save();
      ctx.translate(cx, cloud.y);
      ctx.scale(cloud.s, cloud.s);
      ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.arc(24, -10, 28, 0, Math.PI * 2);
      ctx.arc(54, -2, 22, 0, Math.PI * 2);
      ctx.arc(74, 8, 17, 0, Math.PI * 2);
      ctx.arc(-20, 8, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Distant mountains (0.14x)
    drawHillLayer({
      parallax: 0.14,
      baseY: 435,
      color: "#9bc4de",
      period: 420,
      amp: 92,
      phase: 10,
    });

    // Mid hills (0.28x)
    drawHillLayer({
      parallax: 0.28,
      baseY: 465,
      color: "#77b999",
      period: 320,
      amp: 68,
      phase: 90,
    });

    // Near meadow ridge (0.45x)
    drawHillLayer({
      parallax: 0.45,
      baseY: 495,
      color: "#52a377",
      period: 240,
      amp: 42,
      phase: 180,
    });
  }

  function drawHillLayer({ parallax, baseY, color, period, amp, phase }) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, LOGICAL_HEIGHT);
    const offset = state.cameraX * parallax + phase;
    for (let x = 0; x <= LOGICAL_WIDTH + 24; x += 24) {
      const worldX = x + offset;
      const y =
        baseY -
        Math.abs(Math.sin(worldX / period)) * amp -
        Math.sin(worldX / (period * 0.47)) * (amp * 0.22);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(LOGICAL_WIDTH, LOGICAL_HEIGHT);
    ctx.closePath();
    ctx.fill();
  }

  function drawPlatform(plat) {
    if (plat.x + plat.w < state.cameraX - 40 || plat.x > state.cameraX + LOGICAL_WIDTH + 40) {
      return;
    }

    if (plat.kind === "crate") {
      // Wooden crate obstacle
      roundedRectPath(plat.x, plat.y, plat.w, plat.h, 6);
      const grad = ctx.createLinearGradient(plat.x, plat.y, plat.x, plat.y + plat.h);
      grad.addColorStop(0, "#d9924c");
      grad.addColorStop(1, "#a8642b");
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = "#6c3c16";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Inner bevel + cross brace
      ctx.strokeStyle = "rgba(255, 232, 198, 0.45)";
      ctx.lineWidth = 2;
      ctx.strokeRect(plat.x + 6, plat.y + 6, plat.w - 12, plat.h - 12);

      ctx.strokeStyle = "#7a441a";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(plat.x + 7, plat.y + 7);
      ctx.lineTo(plat.x + plat.w - 7, plat.y + plat.h - 7);
      ctx.moveTo(plat.x + plat.w - 7, plat.y + 7);
      ctx.lineTo(plat.x + 7, plat.y + plat.h - 7);
      ctx.stroke();
      return;
    }

    if (plat.kind === "stone") {
      // Solid stone block / pillar
      roundedRectPath(plat.x, plat.y, plat.w, plat.h, 7);
      const stoneGrad = ctx.createLinearGradient(plat.x, plat.y, plat.x, plat.y + plat.h);
      stoneGrad.addColorStop(0, "#9fb1c1");
      stoneGrad.addColorStop(1, "#647a8e");
      ctx.fillStyle = stoneGrad;
      ctx.fill();
      ctx.strokeStyle = "#3f5366";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Highlight top lip
      ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
      roundedRectPath(plat.x + 4, plat.y + 3, plat.w - 8, 7, 3);
      ctx.fill();

      // Subtle brick seams
      ctx.strokeStyle = "rgba(45, 62, 79, 0.28)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(plat.x + 2, plat.y + plat.h * 0.5);
      ctx.lineTo(plat.x + plat.w - 2, plat.y + plat.h * 0.5);
      ctx.moveTo(plat.x + plat.w * 0.5, plat.y + 2);
      ctx.lineTo(plat.x + plat.w * 0.5, plat.y + plat.h * 0.5);
      ctx.stroke();
      return;
    }

    // Ground & floating grassy platforms
    const isFloating = plat.kind === "floating";

    // Drop shadow for floating platforms
    if (isFloating) {
      ctx.fillStyle = "rgba(18, 42, 62, 0.16)";
      roundedRectPath(plat.x + 3, plat.y + 6, plat.w, plat.h, 10);
      ctx.fill();
    }

    // Earth body
    roundedRectPath(plat.x, plat.y, plat.w, plat.h, isFloating ? 10 : 6);
    const bodyGrad = ctx.createLinearGradient(plat.x, plat.y, plat.x, plat.y + Math.min(plat.h, 160));
    bodyGrad.addColorStop(0, "#b07343");
    bodyGrad.addColorStop(0.55, "#8f572e");
    bodyGrad.addColorStop(1, "#6d4020");
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Subtle stone pebbles inside earth
    ctx.fillStyle = "rgba(70, 38, 16, 0.22)";
    for (let px = plat.x + 18; px < plat.x + plat.w - 18; px += 46) {
      const py = plat.y + (isFloating ? 18 : 34 + ((px * 13) % 28));
      ctx.beginPath();
      ctx.ellipse(px, py, 9, 5, 0.15, 0, Math.PI * 2);
      ctx.fill();
    }

    // Grass top cap
    const capH = 14;
    roundedRectPath(plat.x - 1, plat.y - 1, plat.w + 2, capH, 7);
    const grassGrad = ctx.createLinearGradient(plat.x, plat.y, plat.x, plat.y + capH);
    grassGrad.addColorStop(0, "#4ade80");
    grassGrad.addColorStop(0.65, "#22c55e");
    grassGrad.addColorStop(1, "#15803d");
    ctx.fillStyle = grassGrad;
    ctx.fill();

    // Crisp grassy edge outline
    ctx.strokeStyle = "#16532c";
    ctx.lineWidth = 2;
    roundedRectPath(plat.x, plat.y, plat.w, plat.h, isFloating ? 10 : 6);
    ctx.stroke();

    // Small decorative tufts along top
    ctx.fillStyle = "#16a34a";
    for (let gx = plat.x + 14; gx < plat.x + plat.w - 14; gx += 26) {
      ctx.beginPath();
      ctx.arc(gx, plat.y + capH - 2, 5.5, 0, Math.PI);
      ctx.fill();
    }

    // Top highlight shine
    ctx.fillStyle = "rgba(255, 255, 255, 0.36)";
    ctx.fillRect(plat.x + 8, plat.y + 2, Math.max(0, plat.w - 16), 3);
  }

  function drawBush(b) {
    if (b.x < state.cameraX - 80 || b.x > state.cameraX + LOGICAL_WIDTH + 80) return;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.scale(b.s, b.s);
    ctx.fillStyle = "#15803d";
    ctx.beginPath();
    ctx.arc(-14, -7, 13, 0, Math.PI * 2);
    ctx.arc(14, -6, 12, 0, Math.PI * 2);
    ctx.arc(0, -14, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#22c55e";
    ctx.beginPath();
    ctx.arc(-12, -10, 8, 0, Math.PI * 2);
    ctx.arc(0, -17, 11, 0, Math.PI * 2);
    ctx.arc(11, -9, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawSignpost(s) {
    if (s.x < state.cameraX - 60 || s.x > state.cameraX + LOGICAL_WIDTH + 60) return;
    // Wooden post
    ctx.fillStyle = "#7c4a24";
    ctx.fillRect(s.x - 3, s.y - 44, 6, 44);
    ctx.strokeStyle = "#4d2c14";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(s.x - 3, s.y - 44, 6, 44);

    // Arrow board
    ctx.beginPath();
    ctx.moveTo(s.x - 20, s.y - 42);
    ctx.lineTo(s.x + 14, s.y - 42);
    ctx.lineTo(s.x + 24, s.y - 31);
    ctx.lineTo(s.x + 14, s.y - 20);
    ctx.lineTo(s.x - 20, s.y - 20);
    ctx.closePath();
    ctx.fillStyle = "#f2d39c";
    ctx.fill();
    ctx.strokeStyle = "#6c421e";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#4d2c14";
    ctx.font = "800 10px Inter, Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(s.label, s.x - 1, s.y - 31);
  }

  function drawSpikes(spike) {
    if (spike.x + spike.w < state.cameraX - 30 || spike.x > state.cameraX + LOGICAL_WIDTH + 30) {
      return;
    }

    const baseH = 5;
    const eachW = spike.w / spike.count;

    // Metallic triangle teeth
    for (let i = 0; i < spike.count; i++) {
      const sx = spike.x + i * eachW;
      const mid = sx + eachW * 0.5;
      const tipY = spike.y;
      const botY = spike.y + spike.h - baseH;

      ctx.beginPath();
      ctx.moveTo(sx + 1, botY);
      ctx.lineTo(mid, tipY);
      ctx.lineTo(sx + eachW - 1, botY);
      ctx.closePath();

      const grad = ctx.createLinearGradient(sx, tipY, sx + eachW, botY);
      grad.addColorStop(0, "#f8fafc");
      grad.addColorStop(0.55, "#cbd5e1");
      grad.addColorStop(1, "#64748b");
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Warning red tip accent
      ctx.beginPath();
      ctx.moveTo(mid - 3.5, tipY + 7);
      ctx.lineTo(mid, tipY);
      ctx.lineTo(mid + 3.5, tipY + 7);
      ctx.closePath();
      ctx.fillStyle = "#ef4444";
      ctx.fill();
    }

    // Warning base strip
    roundedRectPath(spike.x - 2, spike.y + spike.h - baseH, spike.w + 4, baseH + 1, 2);
    ctx.fillStyle = "#dc2626";
    ctx.fill();
    ctx.strokeStyle = "#7f1d1d";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function drawCoins() {
    for (const coin of level.coins) {
      if (coin.collected) continue;
      if (coin.x < state.cameraX - 30 || coin.x > state.cameraX + LOGICAL_WIDTH + 30) continue;

      const bobY = coin.y + Math.sin(state.worldTime * 3.8 + coin.phase) * 4;
      const spinX = Math.max(0.32, Math.abs(Math.cos(state.worldTime * 2.8 + coin.phase)));

      ctx.save();
      ctx.translate(coin.x, bobY);

      // Soft golden aura
      ctx.fillStyle = "rgba(250, 204, 21, 0.25)";
      ctx.beginPath();
      ctx.arc(0, 0, coin.r + 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.scale(spinX, 1);
      ctx.fillStyle = "#facc15";
      ctx.strokeStyle = "#a16207";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, coin.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner coin shine
      ctx.fillStyle = "#fef08a";
      ctx.beginPath();
      ctx.arc(-2.5, -2.5, coin.r * 0.45, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  function drawFinishFlag() {
    const flag = level.finishFlag;
    if (flag.x < state.cameraX - 100 || flag.x > state.cameraX + LOGICAL_WIDTH + 100) return;

    const topY = flag.baseY - flag.poleHeight;

    // Pedestal base
    roundedRectPath(flag.x - 18, flag.baseY - 10, 36, 10, 4);
    ctx.fillStyle = "#475569";
    ctx.fill();
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Subtle beacon pulse ring
    const pulse = 0.5 + 0.5 * Math.sin(state.worldTime * 4);
    ctx.fillStyle = `rgba(16, 185, 129, ${0.12 + pulse * 0.1})`;
    ctx.beginPath();
    ctx.arc(flag.x, topY + 24, 34 + pulse * 10, 0, Math.PI * 2);
    ctx.fill();

    // Pole
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2;
    ctx.fillRect(flag.x - 3.5, topY, 7, flag.poleHeight - 8);
    ctx.strokeRect(flag.x - 3.5, topY, 7, flag.poleHeight - 8);

    // Finial orb
    ctx.fillStyle = "#facc15";
    ctx.strokeStyle = "#a16207";
    ctx.beginPath();
    ctx.arc(flag.x, topY - 4, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Waving checkered flag cloth
    const waveSpeed = 6 + state.flagWaveBoost * 8;
    const waveAmp = 4 + state.flagWaveBoost * 4;
    const fw = 58;
    const fh = 36;
    const fx = flag.x + 3;
    const fy = topY + 6;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    for (let x = 0; x <= fw; x += 6) {
      const off = Math.sin(state.worldTime * waveSpeed - x * 0.12) * waveAmp * (x / fw);
      ctx.lineTo(fx + x, fy + off);
    }
    for (let x = fw; x >= 0; x -= 6) {
      const off = Math.sin(state.worldTime * waveSpeed - x * 0.12) * waveAmp * (x / fw);
      ctx.lineTo(fx + x, fy + fh + off);
    }
    ctx.closePath();
    ctx.clip();

    // Emerald & white checkered pattern
    const cell = 12;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 6; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? "#0f766e" : "#ffffff";
        ctx.fillRect(fx + col * cell, fy + row * cell - 8, cell, cell);
      }
    }
    ctx.restore();

    // Flag border
    ctx.strokeStyle = "#0b3f3b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    for (let x = 0; x <= fw; x += 6) {
      const off = Math.sin(state.worldTime * waveSpeed - x * 0.12) * waveAmp * (x / fw);
      ctx.lineTo(fx + x, fy + off);
    }
    for (let x = fw; x >= 0; x -= 6) {
      const off = Math.sin(state.worldTime * waveSpeed - x * 0.12) * waveAmp * (x / fw);
      ctx.lineTo(fx + x, fy + fh + off);
    }
    ctx.closePath();
    ctx.stroke();
  }

  function drawPlayer() {
    if (!player.alive) return;

    // Flowing scarf behind player
    if (player.scarfPoints.length > 1) {
      ctx.save();
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 6.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(player.scarfPoints[0].x, player.scarfPoints[0].y);
      for (let i = 1; i < player.scarfPoints.length; i++) {
        ctx.lineTo(player.scarfPoints[i].x, player.scarfPoints[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    const cx = player.x + player.w * 0.5;
    const bottomY = player.y + player.h;

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(player.scaleX, player.scaleY);

    // Legs (animated swing)
    const swing = player.grounded ? Math.sin(player.runCycle) * 7 : 5;
    ctx.fillStyle = "#1e293b";
    roundedRectPath(-9 + swing * 0.5, -10, 8, 10, 3);
    ctx.fill();
    roundedRectPath(1 - swing * 0.5, -10, 8, 10, 3);
    ctx.fill();

    // Torso jacket
    roundedRectPath(-14, -27, 28, 20, 8);
    const bodyGrad = ctx.createLinearGradient(0, -27, 0, -7);
    bodyGrad.addColorStop(0, "#14b8a6");
    bodyGrad.addColorStop(1, "#0f766e");
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = "#0b3f3b";
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Scarf collar band
    roundedRectPath(-13, -22, 26, 5.5, 3);
    ctx.fillStyle = "#ef4444";
    ctx.fill();

    // Head
    roundedRectPath(-13, -39, 26, 19, 8.5);
    ctx.fillStyle = "#ffe0bd";
    ctx.fill();
    ctx.strokeStyle = "#4d2f18";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Adventure cap
    ctx.beginPath();
    ctx.arc(0, -34, 13, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = "#f59e0b";
    ctx.fill();
    ctx.strokeStyle = "#78350f";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Cap brim facing movement direction
    const brimX = player.facing > 0 ? 1 : -16;
    roundedRectPath(brimX, -36, 15, 4.5, 2);
    ctx.fillStyle = "#d97706";
    ctx.fill();
    ctx.stroke();

    // Eyes looking in facing direction
    const eyeOffset = player.facing * 3.5;
    if (player.blinking) {
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(eyeOffset - 6, -28);
      ctx.lineTo(eyeOffset - 1, -28);
      ctx.moveTo(eyeOffset + 2, -28);
      ctx.lineTo(eyeOffset + 7, -28);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.ellipse(eyeOffset - 3.5, -28, 2.2, 2.7, 0, 0, Math.PI * 2);
      ctx.ellipse(eyeOffset + 4.5, -28, 2.2, 2.7, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(eyeOffset - 2.8, -29.1, 0.9, 0, Math.PI * 2);
      ctx.arc(eyeOffset + 5.2, -29.1, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawParticlesAndPopups() {
    for (const p of state.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.fillStyle = p.color;
      if (p.shape === "rect") {
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const pop of state.popups) {
      const alpha = Math.max(0, pop.life / pop.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = "800 15px Inter, Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }

  function drawPitFog() {
    const fog = ctx.createLinearGradient(0, LOGICAL_HEIGHT - 54, 0, LOGICAL_HEIGHT);
    fog.addColorStop(0, "rgba(234, 247, 255, 0)");
    fog.addColorStop(1, "rgba(214, 236, 252, 0.68)");
    ctx.fillStyle = fog;
    ctx.fillRect(0, LOGICAL_HEIGHT - 54, LOGICAL_WIDTH, 54);
  }

  function render() {
    ctx.save();
    if (state.shakeTime > 0) {
      const s = state.shakeMag * (state.shakeTime / 0.24);
      ctx.translate((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2);
    }

    drawSkyAndParallax();

    ctx.save();
    ctx.translate(-Math.round(state.cameraX), 0);

    for (const bush of level.bushes) drawBush(bush);
    for (const sign of level.signposts) drawSignpost(sign);
    for (const plat of level.platforms) drawPlatform(plat);
    for (const spike of level.spikes) drawSpikes(spike);
    drawCoins();
    drawFinishFlag();
    drawPlayer();
    drawParticlesAndPopups();

    ctx.restore();

    drawPitFog();
    ctx.restore();
  }

  // ---------- HiDPI Resize ----------
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    dom.canvas.width = Math.round(LOGICAL_WIDTH * dpr);
    dom.canvas.height = Math.round(LOGICAL_HEIGHT * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- Main Loop ----------
  let lastTimestamp = 0;
  let accumulator = 0;

  function frame(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp;
    const delta = Math.min(0.05, (timestamp - lastTimestamp) / 1000);
    lastTimestamp = timestamp;
    accumulator += delta;

    while (accumulator >= FIXED_DT) {
      stepSimulation(FIXED_DT);
      accumulator -= FIXED_DT;
    }

    render();
    requestAnimationFrame(frame);
  }

  // ---------- Bootstrap ----------
  window.addEventListener("keydown", handleKeyDown, { passive: false });
  window.addEventListener("keyup", handleKeyUp);
  window.addEventListener("blur", clearInputsOnBlur);
  window.addEventListener("resize", resizeCanvas);

  dom.restartBtn.addEventListener("click", () => {
    sfx.unlock();
    resetGame();
    dom.restartBtn.blur();
  });

  dom.overlayRestartBtn.addEventListener("click", () => {
    sfx.unlock();
    resetGame();
  });

  dom.muteBtn.addEventListener("click", () => {
    sfx.toggleMute();
    dom.muteBtn.blur();
  });

  bindTouchControls();
  resizeCanvas();
  resetGame();
  requestAnimationFrame(frame);
})();

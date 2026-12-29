(() => {
  "use strict";

  // ---------------------------------------------------------------------------
  // DOM References
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const scoreValueEl = document.getElementById("scoreValue");
  const coinsValueEl = document.getElementById("coinsValue");
  const timerValueEl = document.getElementById("timerValue");
  const progressFillEl = document.getElementById("progressFill");
  const restartBtn = document.getElementById("restartBtn");
  const muteBtn = document.getElementById("muteBtn");

  const overlayEl = document.getElementById("overlay");
  const overlayEyebrowEl = document.getElementById("overlayEyebrow");
  const overlayTitleEl = document.getElementById("overlayTitle");
  const overlayMessageEl = document.getElementById("overlayMessage");
  const finalScoreEl = document.getElementById("finalScore");
  const finalTimeEl = document.getElementById("finalTime");
  const finalCoinsEl = document.getElementById("finalCoins");
  const overlayRestartBtn = document.getElementById("overlayRestartBtn");

  const touchLeftBtn = document.getElementById("touchLeft");
  const touchRightBtn = document.getElementById("touchRight");
  const touchJumpBtn = document.getElementById("touchJump");

  // ---------------------------------------------------------------------------
  // Logical Canvas & Physics Constants
  // ---------------------------------------------------------------------------
  const VIEW_W = 960;
  const VIEW_H = 540;
  const WORLD_W = 3600;
  const GROUND_Y = 440;
  const FALL_LIMIT_Y = VIEW_H + 100;

  const GRAVITY = 1800; // px/s^2
  const MOVE_SPEED = 320; // px/s
  const GROUND_ACCEL = 2600; // px/s^2
  const AIR_ACCEL = 1850; // px/s^2
  const GROUND_FRICTION = 2400; // px/s^2
  const AIR_DRAG = 420; // px/s^2
  const JUMP_VELOCITY = -640; // px/s (max height ~114px, flat range ~227px)
  const JUMP_CUT_MULTIPLIER = 0.52;
  const MAX_FALL_SPEED = 980;
  const COYOTE_TIME = 0.1; // seconds after leaving a ledge
  const JUMP_BUFFER_TIME = 0.1; // seconds before landing

  const FINISH_BONUS = 500;
  const COIN_SCORE = 100;
  const PAR_TIME_SECONDS = 45;

  // ---------------------------------------------------------------------------
  // Lightweight Procedural Web Audio SFX
  // ---------------------------------------------------------------------------
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone({ freqStart, freqEnd, duration, type = "triangle", volume = 0.12, delay = 0 }) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function sfxJump() {
    ensureAudio();
    playTone({ freqStart: 240, freqEnd: 520, duration: 0.12, type: "triangle", volume: 0.14 });
  }

  function sfxCoin() {
    ensureAudio();
    playTone({ freqStart: 780, freqEnd: 1180, duration: 0.09, type: "sine", volume: 0.12 });
    playTone({ freqStart: 1180, freqEnd: 1560, duration: 0.12, type: "sine", volume: 0.09, delay: 0.05 });
  }

  function sfxHurt() {
    ensureAudio();
    playTone({ freqStart: 260, freqEnd: 75, duration: 0.28, type: "sawtooth", volume: 0.14 });
  }

  function sfxWin() {
    ensureAudio();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      playTone({ freqStart: n, freqEnd: n, duration: 0.22, type: "triangle", volume: 0.14, delay: i * 0.09 });
    });
  }

  // ---------------------------------------------------------------------------
  // Level Definition (all gaps & steps verified against jump physics)
  // Max jump height: ~113.8px | Max flat jump distance: ~227.5px
  // ---------------------------------------------------------------------------
  function buildLevel() {
    // Solid ground slabs separated by gaps
    const grounds = [
      { x: 0, y: GROUND_Y, w: 660, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 1: 660 -> 780 (120px wide)
      { x: 780, y: GROUND_Y, w: 620, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 2: 1400 -> 1540 (140px wide)
      { x: 1540, y: GROUND_Y, w: 540, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 3: 2080 -> 2230 (150px wide)
      { x: 2230, y: GROUND_Y, w: 610, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 4: 2840 -> 2970 (130px wide)
      { x: 2970, y: GROUND_Y, w: 630, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
    ];

    // Elevated basic platforms (heights step comfortably <= 90px)
    const platforms = [
      { x: 250, y: 365, w: 130, h: 22, kind: "platform" },
      { x: 430, y: 310, w: 120, h: 22, kind: "platform" },
      { x: 900, y: 360, w: 140, h: 22, kind: "platform" },
      { x: 1090, y: 290, w: 160, h: 22, kind: "platform" },
      { x: 1410, y: 360, w: 120, h: 22, kind: "platform" }, // optional helper over Gap 2
      { x: 1660, y: 350, w: 130, h: 22, kind: "platform" },
      { x: 1840, y: 275, w: 150, h: 22, kind: "platform" },
      { x: 2095, y: 360, w: 120, h: 22, kind: "platform" }, // stepping stone over Gap 3
      { x: 2360, y: 355, w: 150, h: 22, kind: "platform" },
      { x: 2560, y: 280, w: 170, h: 22, kind: "platform" },
      { x: 3060, y: 365, w: 120, h: 22, kind: "platform" },
    ];

    // Solid obstacle blocks (jump over them or land on top)
    const blocks = [
      { x: 560, y: GROUND_Y - 40, w: 42, h: 40, kind: "crate" },
      { x: 1770, y: GROUND_Y - 44, w: 44, h: 44, kind: "crate" },
      { x: 2520, y: GROUND_Y - 46, w: 46, h: 46, kind: "crate" },
      { x: 3180, y: GROUND_Y - 38, w: 40, h: 38, kind: "crate" },
    ];

    // Hazard spikes (touching triggers game over)
    const spikes = [
      { x: 960, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 1220, y: GROUND_Y - 26, w: 44, h: 26 },
      { x: 1930, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 2660, y: GROUND_Y - 26, w: 88, h: 26 },
      { x: 3280, y: GROUND_Y - 26, w: 66, h: 26 },
    ];

    // Simple patrolling obstacle hazards on ground/platforms
    const hazards = [
      {
        x: 1140,
        y: 290 - 28,
        w: 30,
        h: 28,
        minX: 1096,
        maxX: 1214,
        vx: 72,
      },
      {
        x: 2370,
        y: GROUND_Y - 30,
        w: 32,
        h: 30,
        minX: 2290,
        maxX: 2475,
        vx: 95,
      },
    ];

    // Collectible coins guiding the player along safe arcs & reward paths
    const coinCoords = [
      [285, 326], [318, 326], [351, 326],
      [472, 270], [508, 270],
      [720, 365], // arc above Gap 1
      [940, 320], [976, 320], [1012, 320],
      [1130, 248], [1170, 248], [1210, 248],
      [1470, 318],
      [1705, 308], [1745, 308],
      [1880, 233], [1916, 233], [1952, 233],
      [2155, 316],
      [2400, 312], [2440, 312], [2480, 312],
      [2605, 236], [2645, 236], [2685, 236],
      [2905, 360], // arc above Gap 4
      [3100, 322], [3140, 322],
    ];

    const coins = coinCoords.map(([x, y], index) => ({
      x,
      y,
      r: 12,
      collected: false,
      phase: index * 0.45,
    }));

    // Finish flag at the end of the final platform
    const finishFlag = {
      x: 3420,
      baseY: GROUND_Y,
      poleH: 150,
      triggerW: 44,
      triggerH: 155,
    };

    // Decorative background elements (parallax clouds & hills)
    const clouds = [
      { x: 110, y: 82, s: 1.0 },
      { x: 380, y: 124, s: 0.78 },
      { x: 690, y: 74, s: 1.15 },
      { x: 1020, y: 110, s: 0.85 },
      { x: 1380, y: 80, s: 1.05 },
      { x: 1740, y: 120, s: 0.9 },
      { x: 2100, y: 72, s: 1.2 },
      { x: 2480, y: 108, s: 0.82 },
    ];

    const hills = [
      { x: -80, w: 360, h: 170, color: "#6aa876" },
      { x: 220, w: 420, h: 210, color: "#5c9969" },
      { x: 580, w: 340, h: 150, color: "#6aa876" },
      { x: 860, w: 460, h: 220, color: "#5c9969" },
      { x: 1260, w: 380, h: 165, color: "#6aa876" },
      { x: 1560, w: 450, h: 205, color: "#5c9969" },
      { x: 1940, w: 380, h: 155, color: "#6aa876" },
    ];

    const bushes = [
      { x: 140, y: GROUND_Y, r: 24 },
      { x: 460, y: GROUND_Y, r: 20 },
      { x: 845, y: GROUND_Y, r: 22 },
      { x: 1320, y: GROUND_Y, r: 19 },
      { x: 1600, y: GROUND_Y, r: 25 },
      { x: 2275, y: GROUND_Y, r: 22 },
      { x: 2785, y: GROUND_Y, r: 20 },
      { x: 3015, y: GROUND_Y, r: 23 },
      { x: 3500, y: GROUND_Y, r: 26 },
    ];

    return {
      solids: [...grounds, ...platforms, ...blocks],
      grounds,
      platforms,
      blocks,
      spikes,
      hazards,
      coins,
      finishFlag,
      clouds,
      hills,
      bushes,
    };
  }

  // ---------------------------------------------------------------------------
  // Game State
  // ---------------------------------------------------------------------------
  let level;
  let player;
  let cameraX = 0;
  let score = 0;
  let coinsCollected = 0;
  let elapsedTime = 0;
  let timerStarted = false;
  let gameState = "playing"; // "playing" | "won" | "lost"
  let animTime = 0;
  let particles = [];
  let floatingTexts = [];
  let shakeTimer = 0;

  const input = {
    left: false,
    right: false,
    jumpHeld: false,
    jumpBuffer: 0,
  };

  function createPlayer() {
    return {
      x: 70,
      y: GROUND_Y - 46,
      w: 32,
      h: 46,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: false,
      coyoteTimer: 0,
      runCycle: 0,
      squashX: 1,
      squashY: 1,
    };
  }

  function resetGame() {
    level = buildLevel();
    player = createPlayer();
    cameraX = 0;
    score = 0;
    coinsCollected = 0;
    elapsedTime = 0;
    timerStarted = false;
    gameState = "playing";
    particles = [];
    floatingTexts = [];
    shakeTimer = 0;
    input.jumpBuffer = 0;

    overlayEl.classList.add("hidden");
    updateHud();
  }

  // ---------------------------------------------------------------------------
  // Input Handling
  // ---------------------------------------------------------------------------
  function triggerJumpPress() {
    ensureAudio();
    if (gameState !== "playing") return;
    if (!input.jumpHeld) {
      input.jumpBuffer = JUMP_BUFFER_TIME;
    }
    input.jumpHeld = true;
    timerStarted = true;
  }

  function triggerJumpRelease() {
    input.jumpHeld = false;
    if (player && player.vy < 0 && gameState === "playing") {
      player.vy *= JUMP_CUT_MULTIPLIER;
    }
  }

  window.addEventListener("keydown", (e) => {
    const code = e.code;
    if (
      code === "ArrowLeft" ||
      code === "ArrowRight" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "Space"
    ) {
      e.preventDefault();
    }

    if (code === "KeyR" && !e.repeat) {
      resetGame();
      return;
    }

    if (code === "Enter" && gameState !== "playing" && !e.repeat) {
      resetGame();
      return;
    }

    if (code === "ArrowLeft" || code === "KeyA") {
      input.left = true;
      if (gameState === "playing") timerStarted = true;
    }
    if (code === "ArrowRight" || code === "KeyD") {
      input.right = true;
      if (gameState === "playing") timerStarted = true;
    }
    if ((code === "Space" || code === "ArrowUp" || code === "KeyW") && !e.repeat) {
      triggerJumpPress();
    }
  });

  window.addEventListener("keyup", (e) => {
    const code = e.code;
    if (code === "ArrowLeft" || code === "KeyA") input.left = false;
    if (code === "ArrowRight" || code === "KeyD") input.right = false;
    if (code === "Space" || code === "ArrowUp" || code === "KeyW") {
      triggerJumpRelease();
    }
  });

  window.addEventListener("blur", () => {
    input.left = false;
    input.right = false;
    input.jumpHeld = false;
  });

  function bindTouchButton(btn, onDown, onUp) {
    if (!btn) return;
    const down = (e) => {
      e.preventDefault();
      btn.classList.add("active");
      onDown();
    };
    const up = (e) => {
      e.preventDefault();
      btn.classList.remove("active");
      onUp();
    };
    btn.addEventListener("pointerdown", down);
    btn.addEventListener("pointerup", up);
    btn.addEventListener("pointercancel", up);
    btn.addEventListener("pointerleave", up);
  }

  bindTouchButton(
    touchLeftBtn,
    () => {
      input.left = true;
      if (gameState === "playing") timerStarted = true;
    },
    () => {
      input.left = false;
    }
  );
  bindTouchButton(
    touchRightBtn,
    () => {
      input.right = true;
      if (gameState === "playing") timerStarted = true;
    },
    () => {
      input.right = false;
    }
  );
  bindTouchButton(touchJumpBtn, triggerJumpPress, triggerJumpRelease);

  restartBtn.addEventListener("click", resetGame);
  overlayRestartBtn.addEventListener("click", resetGame);

  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteBtn.textContent = muted ? "SFX: Off" : "SFX: On";
  });

  // ---------------------------------------------------------------------------
  // Helpers & Particles
  // ---------------------------------------------------------------------------
  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    const minStr = String(mins).padStart(2, "0");
    const secStr = secs.toFixed(1).padStart(4, "0");
    return `${minStr}:${secStr}`;
  }

  function spawnParticles(x, y, count, colors, speed = 150, life = 0.45, gravity = 460) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const mag = speed * (0.4 + Math.random() * 0.75);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * mag,
        vy: Math.sin(angle) * mag - speed * 0.25,
        size: 3 + Math.random() * 4,
        color: colors[i % colors.length],
        life,
        maxLife: life,
        gravity,
      });
    }
  }

  function spawnFloatingText(x, y, text, color = "#fef08a") {
    floatingTexts.push({
      x,
      y,
      vy: -60,
      text,
      color,
      life: 0.75,
      maxLife: 0.75,
    });
  }

  function updateHud() {
    scoreValueEl.textContent = String(score);
    coinsValueEl.textContent = `${coinsCollected}/${level.coins.length}`;
    timerValueEl.textContent = formatTime(elapsedTime);
    const progress = Math.max(
      0,
      Math.min(1, (player.x - 70) / (level.finishFlag.x - 70))
    );
    progressFillEl.style.width = `${(progress * 100).toFixed(1)}%`;
  }

  function showOverlay(status, reasonText) {
    overlayEl.classList.remove("hidden");
    overlayEyebrowEl.classList.remove("win", "lose");

    if (status === "won") {
      overlayEyebrowEl.textContent = "Level Complete";
      overlayEyebrowEl.classList.add("win");
      overlayTitleEl.textContent = "Finish Flag Reached!";
      overlayMessageEl.textContent = reasonText;
      overlayRestartBtn.textContent = "Play Again";
    } else {
      overlayEyebrowEl.textContent = "Run Ended";
      overlayEyebrowEl.classList.add("lose");
      overlayTitleEl.textContent = "Oops! Try Again";
      overlayMessageEl.textContent = reasonText;
      overlayRestartBtn.textContent = "Restart Level";
    }

    finalScoreEl.textContent = String(score);
    finalTimeEl.textContent = formatTime(elapsedTime);
    finalCoinsEl.textContent = `${coinsCollected}/${level.coins.length}`;
  }

  function triggerLoss(reason) {
    if (gameState !== "playing") return;
    gameState = "lost";
    shakeTimer = 0.28;
    sfxHurt();
    spawnParticles(
      player.x + player.w / 2,
      player.y + player.h / 2,
      20,
      ["#ef4444", "#fb923c", "#fde047"],
      220,
      0.55,
      620
    );
    updateHud();
    showOverlay("lost", reason);
  }

  function triggerWin() {
    if (gameState !== "playing") return;
    gameState = "won";
    const timeBonus = Math.max(0, Math.round((PAR_TIME_SECONDS - elapsedTime) * 10));
    const totalBonus = FINISH_BONUS + timeBonus;
    score += totalBonus;
    sfxWin();
    spawnParticles(
      level.finishFlag.x,
      level.finishFlag.baseY - level.finishFlag.poleH + 22,
      55,
      ["#22c55e", "#f59e0b", "#38bdf8", "#f43f5e", "#fef08a"],
      280,
      1.15,
      360
    );
    spawnFloatingText(
      level.finishFlag.x,
      level.finishFlag.baseY - level.finishFlag.poleH - 12,
      `+${totalBonus}`,
      "#4ade80"
    );
    updateHud();
    const note =
      timeBonus > 0
        ? `Includes +${FINISH_BONUS} flag bonus and +${timeBonus} speed bonus!`
        : `Includes +${FINISH_BONUS} finish flag bonus.`;
    showOverlay("won", note);
  }

  // ---------------------------------------------------------------------------
  // Simulation Update
  // ---------------------------------------------------------------------------
  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
    }
  }

  function update(dt) {
    animTime += dt;
    if (shakeTimer > 0) {
      shakeTimer = Math.max(0, shakeTimer - dt);
    }

    updateParticles(dt);

    if (gameState !== "playing") return;

    if (timerStarted) {
      elapsedTime += dt;
    }

    // Update patrolling hazard blocks
    for (const h of level.hazards) {
      h.x += h.vx * dt;
      if (h.x <= h.minX) {
        h.x = h.minX;
        h.vx = Math.abs(h.vx);
      } else if (h.x >= h.maxX) {
        h.x = h.maxX;
        h.vx = -Math.abs(h.vx);
      }
    }

    // Horizontal movement input
    const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const accel = player.grounded ? GROUND_ACCEL : AIR_ACCEL;
    const decel = player.grounded ? GROUND_FRICTION : AIR_DRAG;

    if (moveDir !== 0) {
      player.vx += moveDir * accel * dt;
      if (player.vx > MOVE_SPEED) player.vx = MOVE_SPEED;
      if (player.vx < -MOVE_SPEED) player.vx = -MOVE_SPEED;
      player.facing = moveDir;
    } else {
      if (player.vx > 0) {
        player.vx = Math.max(0, player.vx - decel * dt);
      } else if (player.vx < 0) {
        player.vx = Math.min(0, player.vx + decel * dt);
      }
    }

    // Coyote time & jump buffer
    if (player.grounded) {
      player.coyoteTimer = COYOTE_TIME;
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    }
    if (input.jumpBuffer > 0) {
      input.jumpBuffer = Math.max(0, input.jumpBuffer - dt);
    }

    if (input.jumpBuffer > 0 && player.coyoteTimer > 0) {
      player.vy = JUMP_VELOCITY;
      player.grounded = false;
      player.coyoteTimer = 0;
      input.jumpBuffer = 0;
      player.squashX = 0.82;
      player.squashY = 1.18;
      sfxJump();
      spawnParticles(
        player.x + player.w / 2,
        player.y + player.h,
        6,
        ["#e2e8f0", "#cbd5e1"],
        85,
        0.28,
        220
      );
    }

    // Gravity
    player.vy = Math.min(MAX_FALL_SPEED, player.vy + GRAVITY * dt);

    // Move & resolve X collisions
    player.x += player.vx * dt;
    if (player.x < 0) {
      player.x = 0;
      player.vx = 0;
    }
    if (player.x + player.w > WORLD_W) {
      player.x = WORLD_W - player.w;
      player.vx = 0;
    }

    for (const solid of level.solids) {
      if (rectsOverlap(player, solid)) {
        if (player.vx > 0) {
          player.x = solid.x - player.w;
          player.vx = 0;
        } else if (player.vx < 0) {
          player.x = solid.x + solid.w;
          player.vx = 0;
        }
      }
    }

    // Move & resolve Y collisions
    const wasGrounded = player.grounded;
    player.y += player.vy * dt;
    player.grounded = false;

    for (const solid of level.solids) {
      if (rectsOverlap(player, solid)) {
        if (player.vy >= 0) {
          player.y = solid.y - player.h;
          if (!wasGrounded && player.vy > 220) {
            player.squashX = 1.18;
            player.squashY = 0.82;
            spawnParticles(
              player.x + player.w / 2,
              solid.y,
              5,
              ["#e2e8f0", "#a7f3d0"],
              70,
              0.24,
              180
            );
          }
          player.vy = 0;
          player.grounded = true;
        } else if (player.vy < 0) {
          player.y = solid.y + solid.h;
          player.vy = 0;
        }
      }
    }

    // Smooth squash & stretch recovery
    player.squashX += (1 - player.squashX) * Math.min(1, dt * 14);
    player.squashY += (1 - player.squashY) * Math.min(1, dt * 14);

    // Run cycle animation
    if (player.grounded && Math.abs(player.vx) > 20) {
      player.runCycle += Math.abs(player.vx) * dt * 0.045;
    } else if (!player.grounded) {
      player.runCycle = 0.5;
    } else {
      player.runCycle = 0;
    }

    // Check gap fall
    if (player.y > FALL_LIMIT_Y) {
      triggerLoss("You fell into a gap. Time your jumps across the platforms!");
      return;
    }

    // Check spike collisions (slightly forgiving hitbox)
    const pHit = {
      x: player.x + 4,
      y: player.y + 4,
      w: player.w - 8,
      h: player.h - 6,
    };

    for (const spike of level.spikes) {
      const sHit = {
        x: spike.x + 5,
        y: spike.y + 6,
        w: spike.w - 10,
        h: spike.h - 6,
      };
      if (rectsOverlap(pHit, sHit)) {
        triggerLoss("You hit a spike obstacle. Watch for red hazards!");
        return;
      }
    }

    // Check patrolling obstacle collisions
    for (const h of level.hazards) {
      const hHit = {
        x: h.x + 3,
        y: h.y + 3,
        w: h.w - 6,
        h: h.h - 3,
      };
      if (rectsOverlap(pHit, hHit)) {
        triggerLoss("You ran into a moving obstacle. Jump over it!");
        return;
      }
    }

    // Collect coins
    for (const coin of level.coins) {
      if (coin.collected) continue;
      const cx = player.x + player.w / 2;
      const cy = player.y + player.h / 2;
      const dx = cx - coin.x;
      const dy = cy - coin.y;
      if (dx * dx + dy * dy <= (coin.r + 18) * (coin.r + 18)) {
        coin.collected = true;
        coinsCollected += 1;
        score += COIN_SCORE;
        sfxCoin();
        spawnParticles(coin.x, coin.y, 10, ["#facc15", "#fef08a", "#f59e0b"], 130, 0.38, 260);
        spawnFloatingText(coin.x, coin.y - 12, `+${COIN_SCORE}`, "#fef08a");
      }
    }

    // Check finish flag
    const flagHit = {
      x: level.finishFlag.x - 10,
      y: level.finishFlag.baseY - level.finishFlag.poleH,
      w: level.finishFlag.triggerW,
      h: level.finishFlag.triggerH,
    };
    if (rectsOverlap(player, flagHit)) {
      triggerWin();
      return;
    }

    // Smooth camera follow with slight look-ahead
    const lookAhead = player.facing * 65;
    const targetCam = Math.max(
      0,
      Math.min(WORLD_W - VIEW_W, player.x - VIEW_W * 0.36 + lookAhead)
    );
    cameraX += (targetCam - cameraX) * Math.min(1, dt * 8);

    updateHud();
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  function drawSkyAndBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    sky.addColorStop(0, "#38bdf8");
    sky.addColorStop(0.62, "#bae6fd");
    sky.addColorStop(1, "#e0f2fe");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // Sun
    const sunX = 815 - cameraX * 0.03;
    const sunY = 92;
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 16, sunX, sunY, 85);
    sunGlow.addColorStop(0, "rgba(254, 240, 138, 0.95)");
    sunGlow.addColorStop(0.45, "rgba(254, 240, 138, 0.35)");
    sunGlow.addColorStop(1, "rgba(254, 240, 138, 0)");
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 85, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.arc(sunX, sunY, 32, 0, Math.PI * 2);
    ctx.fill();

    // Parallax clouds
    ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
    for (const c of level.clouds) {
      const x = ((c.x - cameraX * 0.16 + animTime * 7) % (VIEW_W + 420) + (VIEW_W + 420)) % (VIEW_W + 420) - 180;
      const y = c.y;
      const s = c.s;
      ctx.beginPath();
      ctx.arc(x, y, 22 * s, 0, Math.PI * 2);
      ctx.arc(x + 22 * s, y - 10 * s, 26 * s, 0, Math.PI * 2);
      ctx.arc(x + 48 * s, y, 20 * s, 0, Math.PI * 2);
      ctx.arc(x + 24 * s, y + 8 * s, 22 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant hills (parallax 0.25)
    for (const h of level.hills) {
      const hx = h.x - cameraX * 0.25;
      if (hx + h.w < -40 || hx > VIEW_W + 40) continue;
      ctx.fillStyle = h.color;
      ctx.beginPath();
      ctx.moveTo(hx, VIEW_H);
      ctx.quadraticCurveTo(hx + h.w / 2, VIEW_H - h.h * 1.45, hx + h.w, VIEW_H);
      ctx.closePath();
      ctx.fill();
    }

    // Gap chasm shadow tint along bottom
    const pitGrad = ctx.createLinearGradient(0, GROUND_Y + 25, 0, VIEW_H);
    pitGrad.addColorStop(0, "rgba(15, 23, 42, 0)");
    pitGrad.addColorStop(1, "rgba(15, 23, 42, 0.28)");
    ctx.fillStyle = pitGrad;
    ctx.fillRect(0, GROUND_Y + 25, VIEW_W, VIEW_H - GROUND_Y);
  }

  function drawRoundedRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawBushes() {
    for (const b of level.bushes) {
      ctx.fillStyle = "#16a34a";
      ctx.beginPath();
      ctx.arc(b.x, b.y - b.r * 0.45, b.r * 0.72, 0, Math.PI * 2);
      ctx.arc(b.x - b.r * 0.65, b.y - b.r * 0.25, b.r * 0.52, 0, Math.PI * 2);
      ctx.arc(b.x + b.r * 0.65, b.y - b.r * 0.25, b.r * 0.52, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#22c55e";
      ctx.beginPath();
      ctx.arc(b.x - 4, b.y - b.r * 0.62, b.r * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawGroundsAndPlatforms() {
    // Grounds
    for (const g of level.grounds) {
      if (g.x + g.w < cameraX - 40 || g.x > cameraX + VIEW_W + 40) continue;

      // Dirt body
      ctx.fillStyle = "#7c4a2d";
      ctx.fillRect(g.x, g.y + 12, g.w, g.h - 12);

      // Subtle earth stripes
      ctx.fillStyle = "#6b3e24";
      for (let bx = g.x + 12; bx < g.x + g.w - 20; bx += 64) {
        ctx.fillRect(bx, g.y + 34, 28, 12);
        ctx.fillRect(bx + 20, g.y + 66, 24, 10);
      }

      // Grass cap
      ctx.fillStyle = "#22c55e";
      ctx.fillRect(g.x, g.y, g.w, 18);
      ctx.fillStyle = "#16a34a";
      ctx.fillRect(g.x, g.y + 14, g.w, 7);

      // Top highlight edge
      ctx.fillStyle = "#4ade80";
      ctx.fillRect(g.x, g.y, g.w, 4);

      // Crisp side borders near gaps
      ctx.strokeStyle = "#452616";
      ctx.lineWidth = 2;
      ctx.strokeRect(g.x + 1, g.y + 1, g.w - 2, g.h);
    }

    // Elevated platforms
    for (const p of level.platforms) {
      if (p.x + p.w < cameraX - 40 || p.x > cameraX + VIEW_W + 40) continue;

      // Soft drop shadow
      ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
      drawRoundedRect(p.x + 3, p.y + 6, p.w, p.h, 7);
      ctx.fill();

      // Timber base
      ctx.fillStyle = "#92400e";
      drawRoundedRect(p.x, p.y, p.w, p.h, 7);
      ctx.fill();

      // Grass top strip
      ctx.fillStyle = "#22c55e";
      drawRoundedRect(p.x, p.y, p.w, 10, 5);
      ctx.fill();

      ctx.fillStyle = "#4ade80";
      ctx.fillRect(p.x + 6, p.y + 2, p.w - 12, 3);

      // Outline
      ctx.strokeStyle = "#451a03";
      ctx.lineWidth = 2;
      drawRoundedRect(p.x, p.y, p.w, p.h, 7);
      ctx.stroke();
    }

    // Solid crate obstacles
    for (const b of level.blocks) {
      if (b.x + b.w < cameraX - 40 || b.x > cameraX + VIEW_W + 40) continue;

      ctx.fillStyle = "#d97706";
      drawRoundedRect(b.x, b.y, b.w, b.h, 6);
      ctx.fill();

      ctx.strokeStyle = "#78350f";
      ctx.lineWidth = 3;
      drawRoundedRect(b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3, 5);
      ctx.stroke();

      // Cross brace
      ctx.beginPath();
      ctx.moveTo(b.x + 8, b.y + 8);
      ctx.lineTo(b.x + b.w - 8, b.y + b.h - 8);
      ctx.moveTo(b.x + b.w - 8, b.y + 8);
      ctx.lineTo(b.x + 8, b.y + b.h - 8);
      ctx.stroke();

      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(b.x + 6, b.y + 3, b.w - 12, 4);
    }
  }

  function drawSpikesAndHazards() {
    // Static spike strips
    for (const s of level.spikes) {
      if (s.x + s.w < cameraX - 40 || s.x > cameraX + VIEW_W + 40) continue;
      const toothW = 22;
      const count = Math.max(1, Math.round(s.w / toothW));
      const actualW = s.w / count;

      for (let i = 0; i < count; i++) {
        const tx = s.x + i * actualW;
        const midX = tx + actualW / 2;

        ctx.fillStyle = "#dc2626";
        ctx.beginPath();
        ctx.moveTo(tx, s.y + s.h);
        ctx.lineTo(midX, s.y);
        ctx.lineTo(tx + actualW, s.y + s.h);
        ctx.closePath();
        ctx.fill();

        // Highlight facet
        ctx.fillStyle = "#fca5a5";
        ctx.beginPath();
        ctx.moveTo(tx + actualW * 0.16, s.y + s.h);
        ctx.lineTo(midX, s.y + 3);
        ctx.lineTo(midX, s.y + s.h);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = "#7f1d1d";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(tx, s.y + s.h);
        ctx.lineTo(midX, s.y);
        ctx.lineTo(tx + actualW, s.y + s.h);
        ctx.closePath();
        ctx.stroke();
      }
    }

    // Patrolling hazard blocks
    for (const h of level.hazards) {
      if (h.x + h.w < cameraX - 40 || h.x > cameraX + VIEW_W + 40) continue;

      const cx = h.x + h.w / 2;
      const cy = h.y + h.h / 2;

      ctx.fillStyle = "#ef4444";
      drawRoundedRect(h.x, h.y, h.w, h.h, 7);
      ctx.fill();

      ctx.strokeStyle = "#7f1d1d";
      ctx.lineWidth = 2.5;
      drawRoundedRect(h.x, h.y, h.w, h.h, 7);
      ctx.stroke();

      // Angry eyes facing movement direction
      const dir = h.vx >= 0 ? 1 : -1;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(cx - 5 + dir * 2, cy - 2, 4, 0, Math.PI * 2);
      ctx.arc(cx + 5 + dir * 2, cy - 2, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(cx - 4 + dir * 3, cy - 2, 2, 0, Math.PI * 2);
      ctx.arc(cx + 6 + dir * 3, cy - 2, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawCoins() {
    for (const c of level.coins) {
      if (c.collected) continue;
      if (c.x < cameraX - 40 || c.x > cameraX + VIEW_W + 40) continue;

      const bob = Math.sin(animTime * 4 + c.phase) * 4;
      const spinScale = 0.55 + 0.45 * Math.abs(Math.cos(animTime * 3.2 + c.phase));

      ctx.save();
      ctx.translate(c.x, c.y + bob);
      ctx.scale(spinScale, 1);

      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.arc(0, 0, c.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(0, 0, c.r - 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#b45309";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, c.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "#fef9c3";
      ctx.fillRect(-2, -5, 4, 10);

      ctx.restore();
    }
  }

  function drawFinishFlag() {
    const f = level.finishFlag;
    const baseTop = f.baseY - 16;
    const poleTop = f.baseY - f.poleH;

    // Pedestal base
    ctx.fillStyle = "#334155";
    drawRoundedRect(f.x - 18, baseTop, 36, 16, 4);
    ctx.fill();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    drawRoundedRect(f.x - 18, baseTop, 36, 16, 4);
    ctx.stroke();

    // Checkered pole
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(f.x - 4, poleTop, 8, f.poleH - 14);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2;
    ctx.strokeRect(f.x - 4, poleTop, 8, f.poleH - 14);

    // Finial ball
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(f.x, poleTop, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Animated waving checkered flag
    const wave = Math.sin(animTime * 6.5) * 6;
    const fw = 64;
    const fh = 38;
    const cols = 4;
    const rows = 2;
    const cw = fw / cols;
    const ch = fh / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x0 = f.x + 4 + c * cw;
        const x1 = x0 + cw;
        const w0 = (c / cols) * wave;
        const w1 = ((c + 1) / cols) * wave;
        const y0 = poleTop + 10 + r * ch;
        const y1 = y0 + ch;

        ctx.fillStyle = (r + c) % 2 === 0 ? "#ffffff" : "#0f172a";
        ctx.beginPath();
        ctx.moveTo(x0, y0 + w0);
        ctx.lineTo(x1, y0 + w1);
        ctx.lineTo(x1, y1 + w1);
        ctx.lineTo(x0, y1 + w0);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Green border trim on flag
    ctx.strokeStyle = "#16a34a";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(f.x + 4, poleTop + 10);
    ctx.lineTo(f.x + 4 + fw, poleTop + 10 + wave);
    ctx.lineTo(f.x + 4 + fw, poleTop + 10 + fh + wave);
    ctx.lineTo(f.x + 4, poleTop + 10 + fh);
    ctx.closePath();
    ctx.stroke();
  }

  function drawPlayer() {
    const cx = player.x + player.w / 2;
    const bottomY = player.y + player.h;

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(player.facing * player.squashX, player.squashY);

    const legSwing = Math.sin(player.runCycle * Math.PI * 2) * 6;

    // Legs
    ctx.fillStyle = "#1e3a8a";
    drawRoundedRect(-11 + legSwing * 0.5, -13, 9, 13, 4);
    ctx.fill();
    drawRoundedRect(2 - legSwing * 0.5, -13, 9, 13, 4);
    ctx.fill();

    // Boots
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(-11 + legSwing * 0.5, -5, 11, 5);
    ctx.fillRect(2 - legSwing * 0.5, -5, 11, 5);

    // Torso
    ctx.fillStyle = "#2563eb";
    drawRoundedRect(-14, -33, 28, 22, 7);
    ctx.fill();
    ctx.strokeStyle = "#1e3a8a";
    ctx.lineWidth = 2;
    drawRoundedRect(-14, -33, 28, 22, 7);
    ctx.stroke();

    // Scarf tail
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(-12, -30);
    ctx.lineTo(-22 - Math.abs(player.vx) * 0.025, -24 + Math.sin(animTime * 12) * 2.5);
    ctx.lineTo(-12, -22);
    ctx.closePath();
    ctx.fill();

    // Head
    ctx.fillStyle = "#fde68a";
    ctx.beginPath();
    ctx.arc(0, -39, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Cap / visor
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.arc(0, -42, 13, Math.PI, 0, false);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-1, -44, 17, 5);

    // Eye (facing right in local space)
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(5, -38, 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Rosy cheek
    ctx.fillStyle = "rgba(244, 63, 94, 0.35)";
    ctx.beginPath();
    ctx.arc(8, -33, 2.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawParticlesAndTexts() {
    for (const p of particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    ctx.font = "800 18px Inter, Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    for (const ft of floatingTexts) {
      const alpha = Math.max(0, ft.life / ft.maxLife);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
      ctx.lineWidth = 4;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawStartSign() {
    const sx = 32;
    const sy = GROUND_Y;
    ctx.fillStyle = "#78350f";
    ctx.fillRect(sx + 10, sy - 46, 6, 46);
    ctx.fillStyle = "#fef3c7";
    ctx.strokeStyle = "#78350f";
    ctx.lineWidth = 2;
    drawRoundedRect(sx - 6, sy - 66, 38, 22, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#78350f";
    ctx.font = "800 12px Inter, Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("GO →", sx + 13, sy - 51);
  }

  function render() {
    ctx.save();

    if (shakeTimer > 0) {
      const mag = shakeTimer * 18;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    drawSkyAndBackground();

    ctx.save();
    ctx.translate(-Math.round(cameraX), 0);

    drawBushes();
    drawStartSign();
    drawGroundsAndPlatforms();
    drawSpikesAndHazards();
    drawCoins();
    drawFinishFlag();
    drawPlayer();
    drawParticlesAndTexts();

    ctx.restore();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Main Loop
  // ---------------------------------------------------------------------------
  let lastTimestamp = 0;

  function loop(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp;
    const rawDt = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;
    const dt = Math.min(rawDt, 0.05);

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Start
  resetGame();
  requestAnimationFrame(loop);
})();

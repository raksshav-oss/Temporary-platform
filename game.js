(() => {
  "use strict";

  // ---------------------------------------------------------------------------
  // DOM References
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const levelValueEl = document.getElementById("levelValue");
  const scoreValueEl = document.getElementById("scoreValue");
  const coinsValueEl = document.getElementById("coinsValue");
  const bonusValueEl = document.getElementById("bonusValue");
  const targetsPillEl = document.getElementById("targetsPill");
  const targetsValueEl = document.getElementById("targetsValue");
  const timerPillEl = document.getElementById("timerPill");
  const timerValueEl = document.getElementById("timerValue");
  const platsPillEl = document.getElementById("platsPill");
  const platPipsEl = document.getElementById("platPips");
  const platsValueEl = document.getElementById("platsValue");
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
  const nextLevelBtn = document.getElementById("nextLevelBtn");

  const touchLeftBtn = document.getElementById("touchLeft");
  const touchRightBtn = document.getElementById("touchRight");
  const touchPlatBtn = document.getElementById("touchPlat");
  const touchJumpBtn = document.getElementById("touchJump");

  // ---------------------------------------------------------------------------
  // Logical Canvas & Physics Constants
  // ---------------------------------------------------------------------------
  const VIEW_W = 960;
  const VIEW_H = 540;
  const WORLD_W = 4320;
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
  const TIME_LIMIT_SECONDS = 90;
  const TIME_BONUS_PER_SEC = 10;
  const CHASM_BONUSES = [
    { id: "gap4", triggerX: 3130, bonus: 250, label: "CHASM +250" },
    { id: "gap5", triggerX: 3860, bonus: 350, label: "CHASM +350" },
  ];

  // Temporary platform constants (Phase 2)
  const TEMP_PLAT_W = 104;
  const TEMP_PLAT_H = 18;
  const MAX_TEMP_CHARGES = 3;
  const TEMP_PLAT_REACH = 240; // max distance from player center for click placement
  const TEMP_PLAT_SPAWN_TIME = 0.18;
  const TEMP_PLAT_HOLD_TIME = 0.62; // grace duration while standing on a used platform
  const TEMP_PLAT_VANISH_TIME = 0.22;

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

  function sfxBonus() {
    ensureAudio();
    playTone({ freqStart: 660, freqEnd: 880, duration: 0.1, type: "triangle", volume: 0.13 });
    playTone({ freqStart: 880, freqEnd: 1320, duration: 0.12, type: "triangle", volume: 0.12, delay: 0.06 });
    playTone({ freqStart: 1320, freqEnd: 1760, duration: 0.16, type: "sine", volume: 0.11, delay: 0.12 });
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

  function sfxPlatSpawn() {
    ensureAudio();
    playTone({ freqStart: 420, freqEnd: 880, duration: 0.11, type: "sine", volume: 0.11 });
    playTone({ freqStart: 640, freqEnd: 1080, duration: 0.09, type: "triangle", volume: 0.06, delay: 0.03 });
  }

  function sfxPlatTrigger() {
    ensureAudio();
    playTone({ freqStart: 700, freqEnd: 460, duration: 0.09, type: "triangle", volume: 0.08 });
  }

  function sfxPlatVanish() {
    ensureAudio();
    playTone({ freqStart: 560, freqEnd: 190, duration: 0.15, type: "sine", volume: 0.1 });
  }

  function sfxPlatEmpty() {
    ensureAudio();
    playTone({ freqStart: 190, freqEnd: 140, duration: 0.1, type: "square", volume: 0.06 });
  }

  // ---------------------------------------------------------------------------
  // Level Definition (all gaps & steps verified against jump physics)
  // Max jump height: ~113.8px | Max flat jump distance: ~227.5px
  // ---------------------------------------------------------------------------
  function buildLevel() {
    // Solid ground slabs separated by gaps
    // Gaps 4 & 5 are intentionally > 227.6px (max flat jump) and REQUIRE temporary platforms!
    const grounds = [
      { x: 0, y: GROUND_Y, w: 660, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 1: 660 -> 780 (120px wide - standard jump)
      { x: 780, y: GROUND_Y, w: 620, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 2: 1400 -> 1540 (140px wide - standard jump)
      { x: 1540, y: GROUND_Y, w: 540, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 3: 2080 -> 2230 (150px wide - standard jump)
      { x: 2230, y: GROUND_Y, w: 610, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 4: 2840 -> 3130 (290px wide - REQUIRES temporary platform!)
      { x: 3130, y: GROUND_Y, w: 410, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 5: 3540 -> 3860 (320px wide - REQUIRES temporary platform(s)!)
      { x: 3860, y: GROUND_Y, w: 460, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
    ];

    // Elevated basic platforms (multiple jumping paths & landing areas)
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
      // Phase 4: High alternate path & landing areas around the temp-platform chasms
      { x: 3200, y: 355, w: 120, h: 22, kind: "platform" },
      { x: 3355, y: 290, w: 145, h: 22, kind: "platform" },
      { x: 3915, y: 360, w: 110, h: 22, kind: "platform" },
    ];

    // Solid static obstacles (crates & taller stepping blocks)
    const blocks = [
      { x: 560, y: GROUND_Y - 40, w: 42, h: 40, kind: "crate" },
      { x: 1770, y: GROUND_Y - 44, w: 44, h: 44, kind: "crate" },
      { x: 2520, y: GROUND_Y - 46, w: 46, h: 46, kind: "crate" },
      { x: 2765, y: GROUND_Y - 62, w: 44, h: 62, kind: "crate" }, // launch ledge before Gap 4
      { x: 3285, y: GROUND_Y - 44, w: 44, h: 44, kind: "crate" },
      { x: 3460, y: GROUND_Y - 72, w: 48, h: 72, kind: "crate" }, // tall wall before Gap 5
      { x: 3960, y: GROUND_Y - 42, w: 42, h: 42, kind: "crate" },
    ];

    // Hazard spikes (touching triggers game over)
    const spikes = [
      { x: 960, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 1220, y: GROUND_Y - 26, w: 44, h: 26 },
      { x: 1930, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 2660, y: GROUND_Y - 26, w: 88, h: 26 },
      { x: 3360, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 4025, y: GROUND_Y - 26, w: 44, h: 26 },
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
      // Coins guiding players across the temp-platform chasms & high path
      [2985, 345], [3045, 325],
      [3240, 315], [3280, 315],
      [3400, 248], [3445, 248],
      [3650, 330], [3710, 310], [3770, 330],
      // Optional high sky bonus coins (reward temporary platform placement)
      [585, 205], [625, 205],
      [1315, 200], [1355, 200],
      [2020, 195],
      [2795, 195],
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
      x: 4140,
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

    // Moving platforms (horizontal & vertical)
    const movingPlatforms = [
      {
        x: 1380, y: 315, w: 108, h: 20,
        startX: 1365, startY: 315, endX: 1515, endY: 315,
        speed: 82, t: 0, dir: 1, dx: 0, dy: 0,
      },
      {
        x: 2880, y: 345, w: 108, h: 20,
        startX: 2880, startY: 270, endX: 2880, endY: 375,
        speed: 78, t: 0.35, dir: 1, dx: 0, dy: 0,
      },
    ];

    const bonusItems = [
      { x: 490, y: 215, r: 14, collected: false },
      { x: 1170, y: 195, r: 14, collected: false },
      { x: 1915, y: 185, r: 14, collected: false },
      { x: 3420, y: 215, r: 14, collected: false },
    ];

    const dynamicObstacles = [
      {
        x: 1120, y: GROUND_Y - 38, w: 38, h: 38,
        pattern: "blink", cycle: 3.4, timer: 0, phase: "hidden",
      },
      {
        x: 2005, y: 295, w: 30, h: 30,
        pattern: "bob", baseY: 295, amp: 48, freq: 2.6, phase: "active",
      },
    ];

    return {
      solids: [...grounds, ...platforms, ...blocks],
      grounds,
      platforms,
      movingPlatforms,
      blocks,
      spikes,
      hazards,
      dynamicObstacles,
      coins,
      bonusItems,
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
  let totalGameScore = 0;
  let coinsCollected = 0;
  let bonusCollected = 0;
  let targetsCollected = 0;
  let targetReminderTimer = 0;
  let activeCheckpoint = null;
  let timeRemaining = TIME_LIMIT_SECONDS;
  let awardedChallenges = new Set();
  let timerStarted = false;
  let gameState = "playing"; // "playing" | "won" | "lost"
  let animTime = 0;
  let particles = [];
  let floatingTexts = [];
  let shakeTimer = 0;

  // Phase 2: Temporary platform state
  let tempPlatforms = [];
  const LEVEL_PLAT_LIMITS = { 1: 12, 2: 14, 3: 16, 4: 15, 5: 15 };
  let levelPlatsRemaining = LEVEL_PLAT_LIMITS[1];
  let tempCharges = MAX_TEMP_CHARGES;
  let lastRenderedCharges = -1;
  let nextTempPlatId = 1;
  let platFeedbackTimer = 0;
  let platFeedbackKind = ""; // "empty" | "refilled"

  const pointer = {
    active: false,
    canvasX: 0,
    canvasY: 0,
  };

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
      standingOnTemp: false,
      coyoteTimer: 0,
      runCycle: 0,
      squashX: 1,
      squashY: 1,
    };
  }

  function renderPlatPips(force = false) {
    if (!platPipsEl) return;
    if (!force && lastRenderedCharges === tempCharges && platPipsEl.children.length === MAX_TEMP_CHARGES) {
      return;
    }
    lastRenderedCharges = tempCharges;
    if (platPipsEl.children.length !== MAX_TEMP_CHARGES) {
      platPipsEl.innerHTML = "";
      for (let i = 0; i < MAX_TEMP_CHARGES; i++) {
        const pip = document.createElement("span");
        pip.className = "plat-pip";
        platPipsEl.appendChild(pip);
      }
    }
    for (let i = 0; i < MAX_TEMP_CHARGES; i++) {
      platPipsEl.children[i].classList.toggle("ready", i < tempCharges);
    }
  }

  function flashPlatPill(kind) {
    platFeedbackKind = kind;
    platFeedbackTimer = kind === "empty" ? 0.3 : 0.45;
    if (!platsPillEl) return;
    platsPillEl.classList.remove("empty", "refilled");
    // Force reflow so rapid presses re-trigger the animation
    void platsPillEl.offsetWidth;
    platsPillEl.classList.add(kind);
  }

  const LEVEL_2_TIME_LIMIT = 80;
  const LEVEL_3_TIME_LIMIT = 75;
  const LEVEL_4_TIME_LIMIT = 70;
  const LEVEL_5_TIME_LIMIT = 65;
  const LEVEL_UNLOCK_KEY = "temp_platformer_level2_unlocked";
  const LEVEL_3_UNLOCK_KEY = "temp_platformer_level3_unlocked";
  const LEVEL_4_UNLOCK_KEY = "temp_platformer_level4_unlocked";
  const LEVEL_5_UNLOCK_KEY = "temp_platformer_level5_unlocked";

  let currentLevel = 1;
  let level2Unlocked = false;
  let level3Unlocked = false;
  let level4Unlocked = false;
  let level5Unlocked = false;
  try {
    level2Unlocked = localStorage.getItem(LEVEL_UNLOCK_KEY) === "1";
    level3Unlocked = localStorage.getItem(LEVEL_3_UNLOCK_KEY) === "1";
    level4Unlocked = localStorage.getItem(LEVEL_4_UNLOCK_KEY) === "1";
    level5Unlocked = localStorage.getItem(LEVEL_5_UNLOCK_KEY) === "1";
  } catch {
    level2Unlocked = false;
    level3Unlocked = false;
    level4Unlocked = false;
    level5Unlocked = false;
  }

  function buildLevel2() {
    const grounds = [
      { x: 0, y: GROUND_Y, w: 500, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 1: 500 -> 780 (280px - requires temp platform)
      { x: 780, y: GROUND_Y, w: 460, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 2: 1240 -> 1410 (170px)
      { x: 1410, y: GROUND_Y, w: 520, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 3: 1930 -> 2260 (330px - requires temp platforms)
      { x: 2260, y: GROUND_Y, w: 520, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 4: 2780 -> 3090 (310px - requires temp platforms)
      { x: 3090, y: GROUND_Y, w: 470, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 5: 3560 -> 3870 (310px - final chasm!)
      { x: 3870, y: GROUND_Y, w: 450, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
    ];

    const platforms = [
      { x: 210, y: 360, w: 120, h: 22, kind: "platform" },
      { x: 360, y: 295, w: 110, h: 22, kind: "platform" },
      { x: 910, y: 355, w: 130, h: 22, kind: "platform" },
      { x: 1080, y: 285, w: 120, h: 22, kind: "platform" },
      { x: 1520, y: 350, w: 130, h: 22, kind: "platform" },
      { x: 1700, y: 275, w: 150, h: 22, kind: "platform" },
      { x: 2380, y: 355, w: 130, h: 22, kind: "platform" },
      { x: 2560, y: 285, w: 140, h: 22, kind: "platform" },
      { x: 3180, y: 350, w: 130, h: 22, kind: "platform" },
      { x: 3360, y: 280, w: 140, h: 22, kind: "platform" },
      { x: 3930, y: 355, w: 110, h: 22, kind: "platform" },
    ];

    const blocks = [
      { x: 420, y: GROUND_Y - 56, w: 44, h: 56, kind: "crate" },
      { x: 1160, y: GROUND_Y - 46, w: 44, h: 46, kind: "crate" },
      { x: 1850, y: GROUND_Y - 68, w: 48, h: 68, kind: "crate" },
      { x: 2690, y: GROUND_Y - 64, w: 46, h: 64, kind: "crate" },
      { x: 3480, y: GROUND_Y - 70, w: 48, h: 70, kind: "crate" },
    ];

    const spikes = [
      { x: 860, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 1480, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 1680, y: GROUND_Y - 26, w: 88, h: 26 },
      { x: 2340, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 3140, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 3990, y: GROUND_Y - 26, w: 44, h: 26 },
    ];

    const hazards = [
      { x: 920, y: GROUND_Y - 30, w: 32, h: 30, minX: 805, maxX: 1120, vx: 88 },
      { x: 1090, y: 285 - 28, w: 30, h: 28, minX: 1084, maxX: 1166, vx: 82 },
      { x: 1560, y: GROUND_Y - 30, w: 32, h: 30, minX: 1555, maxX: 1645, vx: 94 },
      { x: 1715, y: 275 - 28, w: 30, h: 28, minX: 1705, maxX: 1815, vx: 98 },
      { x: 2470, y: GROUND_Y - 30, w: 32, h: 30, minX: 2425, maxX: 2645, vx: 112 },
      { x: 3290, y: GROUND_Y - 30, w: 32, h: 30, minX: 3225, maxX: 3430, vx: 115 },
    ];

    const coinCoords = [
      [250, 320], [290, 320], [415, 255],
      [640, 330], [700, 310],
      [960, 315], [1000, 315], [1140, 240],
      [1325, 340],
      [1585, 308], [1760, 232], [1800, 232],
      [2050, 330], [2110, 305], [2170, 330],
      [2445, 312], [2620, 242], [2660, 242],
      [2900, 325], [2970, 305],
      [3245, 308], [3420, 236], [3460, 236],
      [3680, 325], [3745, 305], [3800, 325],
      [3985, 312],
    ];

    const coins = coinCoords.map(([x, y], index) => ({
      x,
      y,
      r: 12,
      collected: false,
      phase: index * 0.45,
    }));

    const finishFlag = {
      x: 4140,
      baseY: GROUND_Y,
      poleH: 150,
      triggerW: 44,
      triggerH: 155,
    };

    const clouds = [
      { x: 100, y: 78, s: 1.05 }, { x: 420, y: 116, s: 0.8 },
      { x: 760, y: 72, s: 1.15 }, { x: 1120, y: 108, s: 0.85 },
      { x: 1500, y: 80, s: 1.0 }, { x: 1890, y: 118, s: 0.9 },
    ];
    const hills = [
      { x: -60, w: 380, h: 185, color: "#4d7c6f" },
      { x: 280, w: 430, h: 215, color: "#3f6a5e" },
      { x: 690, w: 360, h: 165, color: "#4d7c6f" },
      { x: 1040, w: 450, h: 225, color: "#3f6a5e" },
      { x: 1470, w: 390, h: 175, color: "#4d7c6f" },
    ];
    const bushes = [
      { x: 120, y: GROUND_Y, r: 22 },
      { x: 820, y: GROUND_Y, r: 20 },
      { x: 1450, y: GROUND_Y, r: 24 },
      { x: 2300, y: GROUND_Y, r: 22 },
      { x: 3120, y: GROUND_Y, r: 20 },
      { x: 3900, y: GROUND_Y, r: 25 },
    ];

    const movingPlatforms = [
      {
        x: 560, y: 350, w: 104, h: 20,
        startX: 540, startY: 350, endX: 660, endY: 350,
        speed: 95, t: 0, dir: 1, dx: 0, dy: 0,
      },
      {
        x: 1275, y: 335, w: 102, h: 20,
        startX: 1275, startY: 260, endX: 1275, endY: 375,
        speed: 92, t: 0.5, dir: -1, dx: 0, dy: 0,
      },
      {
        x: 2010, y: 325, w: 104, h: 20,
        startX: 1985, startY: 325, endX: 2135, endY: 325,
        speed: 105, t: 0.2, dir: 1, dx: 0, dy: 0,
      },
      {
        x: 3630, y: 335, w: 104, h: 20,
        startX: 3630, startY: 255, endX: 3630, endY: 375,
        speed: 100, t: 0.1, dir: 1, dx: 0, dy: 0,
      },
    ];

    const targets = [
      { x: 415, y: 210, r: 16, collected: false },   // above early elevated ledge (temp plat helps)
      { x: 1140, y: 205, r: 16, collected: false },  // high above patrolling ledge
      { x: 2640, y: 190, r: 16, collected: false },  // high sky spot after Gap 3
      { x: 3430, y: 195, r: 16, collected: false },  // high spot before final chasm
    ];

    const bonusItems = [
      { x: 260, y: 265, r: 14, collected: false },
      { x: 980, y: 250, r: 14, collected: false },
      { x: 1780, y: 175, r: 14, collected: false },
      { x: 3245, y: 245, r: 14, collected: false },
    ];

    const dynamicObstacles = [
      {
        x: 1020, y: GROUND_Y - 40, w: 40, h: 40,
        pattern: "blink", cycle: 3.0, timer: 0.4, phase: "hidden",
      },
      {
        x: 1620, y: 270, w: 30, h: 30,
        pattern: "bob", baseY: 270, amp: 58, freq: 3.1, phase: "active",
      },
      {
        x: 2510, y: 315, w: 34, h: 24,
        pattern: "sweep", baseX: 2510, amp: 85, freq: 2.4, phase: "active",
      },
    ];

    const checkpoints = [
      { x: 1430, y: GROUND_Y, activated: false },
      { x: 2260, y: GROUND_Y, activated: false },
      { x: 3100, y: GROUND_Y, activated: false },
    ];

    return {
      solids: [...grounds, ...platforms, ...blocks],
      grounds, platforms, movingPlatforms, blocks, spikes, hazards, dynamicObstacles, coins, bonusItems, targets, checkpoints, finishFlag, clouds, hills, bushes,
    };
  }

  function buildLevel3() {
    // Fresh high-altitude Arctic / Aurora course unlocked after Level 2
    const grounds = [
      { x: 0, y: GROUND_Y, w: 460, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 1: 460 -> 800 (340px - requires temp + moving platform)
      { x: 800, y: GROUND_Y, w: 400, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 2: 1200 -> 1410 (210px - tight standard/edge jump)
      { x: 1410, y: GROUND_Y, w: 460, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 3: 1870 -> 2230 (360px - wide chasm requiring temp/moving platforms)
      { x: 2230, y: GROUND_Y, w: 480, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 4: 2710 -> 3070 (360px - wide chasm with vertical lift)
      { x: 3070, y: GROUND_Y, w: 450, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
      // Gap 5: 3520 -> 3900 (380px - ultimate final chasm!)
      { x: 3900, y: GROUND_Y, w: 420, h: VIEW_H - GROUND_Y + 40, kind: "ground" },
    ];

    const platforms = [
      { x: 180, y: 360, w: 110, h: 22, kind: "platform" },
      { x: 325, y: 290, w: 105, h: 22, kind: "platform" },
      { x: 890, y: 350, w: 115, h: 22, kind: "platform" },
      { x: 1045, y: 280, w: 115, h: 22, kind: "platform" },
      { x: 1510, y: 345, w: 120, h: 22, kind: "platform" },
      { x: 1680, y: 270, w: 130, h: 22, kind: "platform" },
      { x: 2330, y: 350, w: 120, h: 22, kind: "platform" },
      { x: 2515, y: 275, w: 135, h: 22, kind: "platform" },
      { x: 3175, y: 345, w: 120, h: 22, kind: "platform" },
      { x: 3345, y: 270, w: 125, h: 22, kind: "platform" },
      { x: 3955, y: 350, w: 105, h: 22, kind: "platform" },
    ];

    const movingPlatforms = [
      {
        x: 560, y: 335, w: 98, h: 20,
        startX: 520, startY: 335, endX: 675, endY: 335,
        speed: 112, t: 0, dir: 1, dx: 0, dy: 0,
      },
      {
        x: 1255, y: 330, w: 98, h: 20,
        startX: 1255, startY: 245, endX: 1255, endY: 375,
        speed: 108, t: 0.4, dir: -1, dx: 0, dy: 0,
      },
      {
        x: 1990, y: 320, w: 100, h: 20,
        startX: 1935, startY: 320, endX: 2105, endY: 320,
        speed: 120, t: 0.2, dir: 1, dx: 0, dy: 0,
      },
      {
        x: 2835, y: 325, w: 100, h: 20,
        startX: 2835, startY: 235, endX: 2835, endY: 375,
        speed: 115, t: 0.6, dir: 1, dx: 0, dy: 0,
      },
      {
        x: 3645, y: 315, w: 98, h: 20,
        startX: 3585, startY: 315, endX: 3770, endY: 315,
        speed: 125, t: 0.1, dir: 1, dx: 0, dy: 0,
      },
    ];

    const blocks = [
      { x: 390, y: GROUND_Y - 62, w: 44, h: 62, kind: "crate" },
      { x: 1130, y: GROUND_Y - 52, w: 44, h: 52, kind: "crate" },
      { x: 1795, y: GROUND_Y - 72, w: 48, h: 72, kind: "crate" },
      { x: 2630, y: GROUND_Y - 68, w: 46, h: 68, kind: "crate" },
      { x: 3440, y: GROUND_Y - 76, w: 48, h: 76, kind: "crate" },
    ];

    const spikes = [
      { x: 845, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 1455, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 1640, y: GROUND_Y - 26, w: 88, h: 26 },
      { x: 2295, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 3125, y: GROUND_Y - 26, w: 66, h: 26 },
      { x: 4005, y: GROUND_Y - 26, w: 44, h: 26 },
    ];

    const hazards = [
      { x: 910, y: GROUND_Y - 30, w: 32, h: 30, minX: 910, maxX: 1090, vx: 110 },
      { x: 1055, y: 280 - 28, w: 30, h: 28, minX: 1050, maxX: 1125, vx: 98 },
      { x: 1365, y: 310, w: 30, h: 30, axis: "y", minY: 225, maxY: 400, vy: 95 },
      { x: 1525, y: GROUND_Y - 30, w: 32, h: 30, minX: 1520, maxX: 1605, vx: 114 },
      { x: 1695, y: 270 - 28, w: 30, h: 28, minX: 1685, maxX: 1775, vx: 118 },
      { x: 2410, y: GROUND_Y - 30, w: 32, h: 30, minX: 2370, maxX: 2595, vx: 128 },
      { x: 2995, y: 290, w: 30, h: 30, axis: "y", minY: 215, maxY: 390, vy: 108 },
      { x: 3260, y: GROUND_Y - 30, w: 32, h: 30, minX: 3200, maxX: 3400, vx: 132 },
    ];

    const coinCoords = [
      [220, 320], [260, 320], [375, 250],
      [615, 290], [670, 270],
      [945, 310], [1100, 240],
      [1305, 320],
      [1570, 305], [1740, 228],
      [2040, 275], [2100, 255],
      [2390, 310], [2580, 232],
      [2885, 275], [2950, 255],
      [3235, 305], [3405, 226],
      [3695, 270], [3760, 250],
      [4005, 310],
    ];

    const coins = coinCoords.map(([x, y], index) => ({
      x, y, r: 12, collected: false, phase: index * 0.45,
    }));

    const bonusItems = [
      { x: 375, y: 205, r: 14, collected: false },
      { x: 1100, y: 185, r: 14, collected: false },
      { x: 2580, y: 175, r: 14, collected: false },
      { x: 3405, y: 175, r: 14, collected: false },
    ];

    const targets = [
      { x: 375, y: 215, r: 16, collected: false },
      { x: 1100, y: 195, r: 16, collected: false },
      { x: 1740, y: 180, r: 16, collected: false },
      { x: 2580, y: 185, r: 16, collected: false },
      { x: 3995, y: 245, r: 16, collected: false },
    ];

    const finishFlag = {
      x: 4145,
      baseY: GROUND_Y,
      poleH: 150,
      triggerW: 44,
      triggerH: 155,
    };

    const clouds = [
      { x: 90, y: 74, s: 1.0 }, { x: 410, y: 112, s: 0.78 },
      { x: 740, y: 68, s: 1.1 }, { x: 1100, y: 102, s: 0.85 },
      { x: 1490, y: 78, s: 0.95 }, { x: 1880, y: 114, s: 0.88 },
    ];
    const hills = [
      { x: -60, w: 380, h: 195, color: "#0f766e" },
      { x: 280, w: 430, h: 225, color: "#115e59" },
      { x: 690, w: 360, h: 175, color: "#0f766e" },
      { x: 1040, w: 450, h: 235, color: "#115e59" },
      { x: 1470, w: 390, h: 185, color: "#0f766e" },
    ];
    const bushes = [
      { x: 110, y: GROUND_Y, r: 22 },
      { x: 830, y: GROUND_Y, r: 20 },
      { x: 1440, y: GROUND_Y, r: 24 },
      { x: 2265, y: GROUND_Y, r: 22 },
      { x: 3100, y: GROUND_Y, r: 20 },
      { x: 3930, y: GROUND_Y, r: 24 },
    ];

    const dynamicObstacles = [
      {
        x: 980, y: GROUND_Y - 42, w: 42, h: 42,
        pattern: "blink", cycle: 2.7, timer: 0.2, phase: "hidden",
      },
      {
        x: 1580, y: 255, w: 30, h: 30,
        pattern: "bob", baseY: 255, amp: 64, freq: 3.5, phase: "active",
      },
      {
        x: 2420, y: 300, w: 36, h: 24,
        pattern: "sweep", baseX: 2420, amp: 95, freq: 2.9, phase: "active",
      },
      {
        x: 3250, y: GROUND_Y - 42, w: 42, h: 42,
        pattern: "blink", cycle: 2.6, timer: 1.2, phase: "hidden",
      },
    ];

    const checkpoints = [
      { x: 1430, y: GROUND_Y, activated: false },
      { x: 2260, y: GROUND_Y, activated: false },
      { x: 3100, y: GROUND_Y, activated: false },
    ];

    return {
      solids: [...grounds, ...platforms, ...blocks],
      grounds, platforms, movingPlatforms, blocks, spikes, hazards, dynamicObstacles, coins, bonusItems, targets, checkpoints, finishFlag, clouds, hills, bushes,
    };
  }

  function respawnAtCheckpoint() {
    if (!activeCheckpoint) {
      resetGame(currentLevel);
      return;
    }
    player = createPlayer();
    player.x = activeCheckpoint.x;
    player.y = activeCheckpoint.y - player.h;
    cameraX = Math.max(0, Math.min(WORLD_W - VIEW_W, player.x - VIEW_W * 0.36));
    tempPlatforms = [];
    tempCharges = MAX_TEMP_CHARGES;
    if (timeRemaining <= 10) timeRemaining = 25;
    gameState = "playing";
    particles = [];
    floatingTexts = [];
    shakeTimer = 0;
    input.jumpBuffer = 0;
    overlayEl.classList.add("hidden");
    renderPlatPips(true);
    updateHud();
    spawnFloatingText(player.x + player.w / 2, player.y - 24, "RESPAWNED!", "#38bdf8");
  }

  function buildLevel4() {
    // Master volcanic challenge course unlocked after completing Level 3
    const lvl = buildLevel3();
    // Narrower elevated platforms for tougher landings (centers preserved)
    lvl.platforms = lvl.platforms.map((p) => {
      const nw = Math.max(72, Math.round(p.w * 0.78));
      return { ...p, x: Math.round(p.x + (p.w - nw) / 2), w: nw };
    });
    // Faster horizontal & vertical enemies
    lvl.hazards = lvl.hazards.map((h) =>
      h.axis === "y"
        ? { ...h, vy: Math.round(h.vy * 1.18) }
        : { ...h, vx: Math.round(h.vx * 1.18) }
    );
    // Faster blinking / bobbing / sweeping dynamic obstacles
    lvl.dynamicObstacles = lvl.dynamicObstacles.map((o) =>
      o.pattern === "blink"
        ? { ...o, cycle: Math.max(2.0, o.cycle * 0.85) }
        : { ...o, freq: o.freq * 1.15 }
    );
    // Narrow elevated landing pads above wide chasms (reward careful temp-platform planning)
    lvl.platforms.push(
      { x: 1975, y: 260, w: 68, h: 20, kind: "platform" },
      { x: 3685, y: 250, w: 68, h: 20, kind: "platform" }
    );
    // Hidden bonus stars on the narrow sky pads
    lvl.bonusItems.push(
      { x: 2009, y: 215, r: 14, collected: false },
      { x: 3719, y: 205, r: 14, collected: false }
    );
    // Timed speed-zone challenges
    lvl.timedZones = [
      { id: "tz1", label: "SPEED ZONE 1", startX: 800, endX: 1410, limit: 12, bonus: 300, state: "idle", timeLeft: 12 },
      { id: "tz2", label: "SPEED ZONE 2", startX: 2230, endX: 3070, limit: 14, bonus: 400, state: "idle", timeLeft: 14 },
    ];
    // Advanced orbiting & zigzagging hazards
    lvl.dynamicObstacles.push(
      {
        x: 1960, y: 270, w: 28, h: 28,
        pattern: "orbit", baseX: 1960, baseY: 270, radiusX: 56, radiusY: 42, freq: 2.5, phase: "active",
      },
      {
        x: 3650, y: 260, w: 30, h: 26,
        pattern: "zigzag", baseX: 3650, baseY: 260, ampX: 70, ampY: 46, freq: 2.8, phase: "active",
      }
    );
    // Final timed mission spanning the last stretch to the finish flag
    lvl.timedZones = [
      { id: "tzFinal", label: "FINAL MISSION", startX: 3070, endX: 4145, limit: 22, bonus: 600, state: "idle", timeLeft: 22 },
    ];
    return lvl;
  }

  function buildLevel5() {
    // Final Grand Gauntlet unlocked after completing Level 4
    const lvl = buildLevel4();
    // Extra-narrow precision platforms for the ultimate challenge
    lvl.platforms = lvl.platforms.map((p) => {
      const nw = Math.max(62, Math.round(p.w * 0.88));
      return { ...p, x: Math.round(p.x + (p.w - nw) / 2), w: nw };
    });
    lvl.hazards = lvl.hazards.map((h) =>
      h.axis === "y"
        ? { ...h, vy: Math.round(h.vy * 1.15) }
        : { ...h, vx: Math.round(h.vx * 1.15) }
    );
    lvl.dynamicObstacles = lvl.dynamicObstacles.map((o) =>
      o.pattern === "blink"
        ? { ...o, cycle: Math.max(1.8, o.cycle * 0.85) }
        : { ...o, freq: o.freq * 1.15 }
    );
    lvl.dynamicObstacles.push(
      {
        x: 3790, y: GROUND_Y - 40, w: 38, h: 38,
        pattern: "blink", cycle: 2.1, timer: 0.5, phase: "hidden",
      },
      {
        x: 2845, y: 255, w: 28, h: 28,
        pattern: "orbit", baseX: 2845, baseY: 255, radiusX: 48, radiusY: 36, freq: 2.8, phase: "active",
      },
      // Final Sentinel Boss guarding the approach to the finish flag
      {
        x: 4035, y: 310, w: 46, h: 46,
        pattern: "zigzag", baseX: 4035, baseY: 310, ampX: 65, ampY: 58, freq: 2.4, phase: "active",
      }
    );
    // Final timed mission spanning the last stretch to the finish flag
    lvl.timedZones = [
      { id: "tzFinal", label: "FINAL MISSION", startX: 3070, endX: 4145, limit: 22, bonus: 600, state: "idle", timeLeft: 22 },
    ];
    return lvl;
  }

  function resetGame(targetLevel = currentLevel) {
    if (targetLevel === 5 && level5Unlocked) {
      currentLevel = 5;
      level = buildLevel5();
      timeRemaining = LEVEL_5_TIME_LIMIT;
    } else if (targetLevel === 4 && level4Unlocked) {
      currentLevel = 4;
      level = buildLevel4();
      timeRemaining = LEVEL_4_TIME_LIMIT;
    } else if (targetLevel === 3 && level3Unlocked) {
      currentLevel = 3;
      level = buildLevel3();
      timeRemaining = LEVEL_3_TIME_LIMIT;
    } else if (targetLevel === 2 && level2Unlocked) {
      currentLevel = 2;
      level = buildLevel2();
      timeRemaining = LEVEL_2_TIME_LIMIT;
    } else {
      currentLevel = 1;
      level = buildLevel();
      timeRemaining = TIME_LIMIT_SECONDS;
    }
    player = createPlayer();
    cameraX = 0;
    score = 0;
    coinsCollected = 0;
    bonusCollected = 0;
    targetsCollected = 0;
    targetReminderTimer = 0;
    activeCheckpoint = null;
    awardedChallenges = new Set();
    timerStarted = false;
    gameState = "playing";
    particles = [];
    floatingTexts = [];
    tempPlatforms = [];
    tempCharges = MAX_TEMP_CHARGES;
    levelPlatsRemaining = LEVEL_PLAT_LIMITS[currentLevel] || 12;
    platFeedbackTimer = 0;
    platFeedbackKind = "";
    if (platsPillEl) platsPillEl.classList.remove("empty", "refilled");
    shakeTimer = 0;
    input.jumpBuffer = 0;

    overlayEl.classList.add("hidden");
    renderPlatPips(true);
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
    if (
      (code === "KeyE" || code === "KeyF" || code === "ShiftLeft" || code === "ShiftRight") &&
      !e.repeat
    ) {
      e.preventDefault();
      tryCreateAutoTempPlatform();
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
  bindTouchButton(
    touchPlatBtn,
    () => {
      tryCreateAutoTempPlatform();
    },
    () => {}
  );

  function clientToCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) * (VIEW_W / rect.width),
      y: (clientY - rect.top) * (VIEW_H / rect.height),
    };
  }

  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const pt = clientToCanvasCoords(e.clientX, e.clientY);
    pointer.active = true;
    pointer.canvasX = pt.x;
    pointer.canvasY = pt.y;
  });

  canvas.addEventListener("pointerleave", () => {
    pointer.active = false;
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    ensureAudio();
    if (gameState !== "playing") return;
    const pt = clientToCanvasCoords(e.clientX, e.clientY);
    pointer.active = e.pointerType !== "touch";
    pointer.canvasX = pt.x;
    pointer.canvasY = pt.y;
    const worldX = pt.x + cameraX;
    const worldY = pt.y;
    tryCreateTempPlatformAt(worldX, worldY);
  });

  restartBtn.addEventListener("click", () => resetGame(currentLevel));
  overlayRestartBtn.addEventListener("click", () => {
    if (gameState === "lost" && activeCheckpoint) {
      respawnAtCheckpoint();
    } else {
      resetGame(currentLevel);
    }
  });
  if (nextLevelBtn) {
    nextLevelBtn.addEventListener("click", () => {
      if (currentLevel === 1 && level2Unlocked) {
        resetGame(2);
      } else if (currentLevel === 2 && level3Unlocked) {
        resetGame(3);
      } else if (currentLevel === 3 && level4Unlocked) {
        resetGame(4);
      } else if (currentLevel === 4 && level5Unlocked) {
        resetGame(5);
      } else {
        resetGame(1);
      }
    });
  }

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
    if (levelValueEl) levelValueEl.textContent = String(currentLevel);
    scoreValueEl.textContent = String(score);
    coinsValueEl.textContent = `${coinsCollected}/${level.coins.length}`;
    if (bonusValueEl) {
      const totalBonusItems = level.bonusItems ? level.bonusItems.length : 0;
      bonusValueEl.textContent = `${bonusCollected}/${totalBonusItems}`;
    }
    if (targetsPillEl && targetsValueEl) {
      const totalTargets = level.targets ? level.targets.length : 0;
      targetsPillEl.classList.toggle("hidden", totalTargets === 0);
      targetsValueEl.textContent = `${targetsCollected}/${totalTargets}`;
    }
    timerValueEl.textContent = formatTime(Math.max(0, timeRemaining));
    if (timerPillEl) {
      timerPillEl.classList.toggle("low-time", timeRemaining <= 20 && timeRemaining > 10);
      timerPillEl.classList.toggle("critical-time", timeRemaining <= 10);
    }
    if (platsValueEl) platsValueEl.textContent = `${tempCharges}/${MAX_TEMP_CHARGES} (${levelPlatsRemaining})`;
    renderPlatPips();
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
      overlayEyebrowEl.classList.add("win");
      if (currentLevel === 1) {
        overlayEyebrowEl.textContent = "Level 1 Cleared • Level 2 Unlocked!";
        overlayTitleEl.textContent = "Level 1 Complete!";
        overlayMessageEl.textContent = reasonText;
        overlayRestartBtn.textContent = "Restart";
        if (nextLevelBtn) {
          nextLevelBtn.textContent = "Next Level →";
          nextLevelBtn.classList.remove("hidden");
        }
      } else if (currentLevel === 2) {
        overlayEyebrowEl.textContent = "Level 2 Cleared • Level 3 Unlocked!";
        overlayTitleEl.textContent = "Level 2 Complete!";
        overlayMessageEl.textContent = reasonText;
        overlayRestartBtn.textContent = "Restart";
        if (nextLevelBtn) {
          nextLevelBtn.textContent = "Next Level →";
          nextLevelBtn.classList.remove("hidden");
        }
      } else if (currentLevel === 3) {
        overlayEyebrowEl.textContent = "Level 3 Cleared • Level 4 Unlocked!";
        overlayTitleEl.textContent = "Level 3 Complete!";
        overlayMessageEl.textContent = reasonText;
        overlayRestartBtn.textContent = "Restart";
        if (nextLevelBtn) {
          nextLevelBtn.textContent = "Next Level →";
          nextLevelBtn.classList.remove("hidden");
        }
      } else if (currentLevel === 4) {
        const ach = [];
        if (timeRemaining >= 20) ach.push("Speedster");
        if (level.bonusItems && bonusCollected === level.bonusItems.length) ach.push("Star Hunter");
        if (levelPlatsRemaining >= 3) ach.push("Tactician");
        overlayEyebrowEl.textContent = "Level 4 Cleared • Level 5 Unlocked!";
        overlayTitleEl.textContent = "Level 4 Complete!";
        overlayMessageEl.textContent = ach.length
          ? `${reasonText} Achievements: ${ach.join(" • ")}`
          : reasonText;
        overlayRestartBtn.textContent = "Restart";
        if (nextLevelBtn) {
          nextLevelBtn.textContent = "Next Level →";
          nextLevelBtn.classList.remove("hidden");
        }
      } else {
        overlayEyebrowEl.textContent = "All 5 Levels Complete!";
        overlayTitleEl.textContent = "GRAND VICTORY!";
        overlayMessageEl.textContent = `${reasonText} Total Game Score: ${totalGameScore}`;
        overlayRestartBtn.textContent = "Restart";
        if (nextLevelBtn) {
          nextLevelBtn.textContent = "Play Level 1";
          nextLevelBtn.classList.remove("hidden");
        }
      }
    } else {
      overlayEyebrowEl.textContent = `Level ${currentLevel} • Run Ended`;
      overlayEyebrowEl.classList.add("lose");
      overlayTitleEl.textContent = "Oops! Try Again";
      overlayMessageEl.textContent = reasonText;
      overlayRestartBtn.textContent = "Restart";
      if (nextLevelBtn) nextLevelBtn.classList.add("hidden");
    }

    finalScoreEl.textContent = String(score);
    finalTimeEl.textContent = formatTime(Math.max(0, timeRemaining));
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
    const timeBonus = Math.max(0, Math.round(timeRemaining * TIME_BONUS_PER_SEC));
    const totalBonus = FINISH_BONUS + timeBonus;
    score += totalBonus;
    totalGameScore += score;
    if (currentLevel === 1) {
      level2Unlocked = true;
      try {
        localStorage.setItem(LEVEL_UNLOCK_KEY, "1");
      } catch {}
    } else if (currentLevel === 2) {
      level3Unlocked = true;
      try {
        localStorage.setItem(LEVEL_3_UNLOCK_KEY, "1");
      } catch {}
    } else if (currentLevel === 3) {
      level4Unlocked = true;
      try {
        localStorage.setItem(LEVEL_4_UNLOCK_KEY, "1");
      } catch {}
    } else if (currentLevel === 4) {
      level5Unlocked = true;
      try {
        localStorage.setItem(LEVEL_5_UNLOCK_KEY, "1");
      } catch {}
    }
    sfxWin();
    spawnParticles(
      level.finishFlag.x,
      level.finishFlag.baseY - level.finishFlag.poleH + 22,
      currentLevel === 5 ? 120 : 55,
      ["#22c55e", "#f59e0b", "#38bdf8", "#f43f5e", "#fef08a", "#e879f9"],
      currentLevel === 5 ? 360 : 280,
      currentLevel === 5 ? 1.5 : 1.15,
      340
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
  // Temporary Platforms (Phase 2: Smooth Creation & Single-Use Disappearance)
  // ---------------------------------------------------------------------------
  function isTempPlatformSpotValid(x, y) {
    const pad = 2;
    if (x < 10 || x + TEMP_PLAT_W > WORLD_W - 10) return false;
    if (y < 54 || y + TEMP_PLAT_H > GROUND_Y + 46) return false;

    const testRect = {
      x: x - pad,
      y: y - pad,
      w: TEMP_PLAT_W + pad * 2,
      h: TEMP_PLAT_H + pad * 2,
    };

    for (const solid of level.solids) {
      if (rectsOverlap(testRect, solid)) return false;
    }

    for (const spike of level.spikes) {
      if (rectsOverlap(testRect, spike)) return false;
    }

    for (const tp of tempPlatforms) {
      if (tp.state === "vanishing") continue;
      if (rectsOverlap(testRect, tp)) return false;
    }

    return true;
  }

  function clampTargetToReach(worldX, worldY) {
    const pcx = player.x + player.w / 2;
    const pcy = player.y + player.h / 2;
    let dx = worldX - pcx;
    let dy = worldY - pcy;
    const dist = Math.hypot(dx, dy);
    if (dist > TEMP_PLAT_REACH) {
      const scale = TEMP_PLAT_REACH / dist;
      dx *= scale;
      dy *= scale;
    }
    const x = Math.max(12, Math.min(WORLD_W - TEMP_PLAT_W - 12, pcx + dx - TEMP_PLAT_W / 2));
    const y = Math.max(56, Math.min(GROUND_Y + 28, pcy + dy - TEMP_PLAT_H / 2));
    return { x, y };
  }

  function getPointerPreviewPlacement() {
    if (!pointer.active || gameState !== "playing") return null;
    const clamped = clampTargetToReach(pointer.canvasX + cameraX, pointer.canvasY);
    let { x, y } = clamped;

    // Avoid spawning directly across the player's torso: nudge slightly below feet
    if (rectsOverlap({ x, y, w: TEMP_PLAT_W, h: TEMP_PLAT_H }, player)) {
      const underFeetY = player.y + player.h + 4;
      if (underFeetY <= GROUND_Y + 28) {
        y = underFeetY;
      }
    }

    const valid = tempCharges > 0 && levelPlatsRemaining > 0 && isTempPlatformSpotValid(x, y);
    return { x, y, w: TEMP_PLAT_W, h: TEMP_PLAT_H, valid, hasCharge: tempCharges > 0 && levelPlatsRemaining > 0 };
  }

  function findSuitableAutoPos() {
    const pcx = player.x + player.w / 2;
    const pBottom = player.y + player.h;
    const dir = player.facing || 1;

    const candidates = player.grounded
      ? [
          // Natural forward stepping stone
          { x: pcx + dir * 82 - TEMP_PLAT_W / 2, y: pBottom - 70 },
          { x: pcx + dir * 56 - TEMP_PLAT_W / 2, y: pBottom - 62 },
          { x: pcx + dir * 108 - TEMP_PLAT_W / 2, y: pBottom - 56 },
          { x: pcx + dir * 72 - TEMP_PLAT_W / 2, y: pBottom - 92 },
          // Directly above head (one-way jump-through ledge)
          { x: pcx - TEMP_PLAT_W / 2, y: pBottom - 96 },
          // Opposite side fallback
          { x: pcx - dir * 80 - TEMP_PLAT_W / 2, y: pBottom - 70 },
        ]
      : [
          // Catch yourself directly underneath in midair
          { x: pcx - TEMP_PLAT_W / 2, y: pBottom + 4 },
          { x: pcx + dir * 24 - TEMP_PLAT_W / 2, y: pBottom + 4 },
          { x: pcx - dir * 24 - TEMP_PLAT_W / 2, y: pBottom + 4 },
          { x: pcx - TEMP_PLAT_W / 2, y: pBottom + 18 },
          { x: pcx + dir * 64 - TEMP_PLAT_W / 2, y: pBottom - 26 },
          { x: pcx - TEMP_PLAT_W / 2, y: pBottom - 44 },
        ];

    for (const c of candidates) {
      const x = Math.max(12, Math.min(WORLD_W - TEMP_PLAT_W - 12, c.x));
      const y = Math.max(56, Math.min(GROUND_Y + 28, c.y));
      if (isTempPlatformSpotValid(x, y)) {
        return { x, y };
      }
    }
    return null;
  }

  function spawnTempPlatform(x, y) {
    const plat = {
      id: nextTempPlatId++,
      x,
      y,
      w: TEMP_PLAT_W,
      h: TEMP_PLAT_H,
      state: "ready", // "ready" | "triggered" | "vanishing"
      spawnAge: 0,
      triggerTimer: TEMP_PLAT_HOLD_TIME,
      vanishTimer: TEMP_PLAT_VANISH_TIME,
      playerOn: false,
      wasPlayerOn: false,
      sparkTimer: 0,
      flash: 1,
    };
    tempPlatforms.push(plat);
    tempCharges -= 1;
    levelPlatsRemaining = Math.max(0, levelPlatsRemaining - 1);
    timerStarted = true;
    sfxPlatSpawn();

    spawnParticles(
      x + TEMP_PLAT_W / 2,
      y + TEMP_PLAT_H / 2,
      14,
      ["#38bdf8", "#bae6fd", "#e0f2fe", "#7dd3fc"],
      140,
      0.38,
      140
    );
    updateHud();
    return true;
  }

  function tryCreateTempPlatformAt(worldX, worldY) {
    if (gameState !== "playing") return false;
    if (tempCharges <= 0 || levelPlatsRemaining <= 0) {
      sfxPlatEmpty();
      flashPlatPill("empty");
      if (levelPlatsRemaining <= 0) {
        spawnFloatingText(player.x + player.w / 2, player.y - 22, "Platform limit reached!", "#fca5a5");
      }
      return false;
    }

    const clamped = clampTargetToReach(worldX, worldY);
    let { x, y } = clamped;

    if (rectsOverlap({ x, y, w: TEMP_PLAT_W, h: TEMP_PLAT_H }, player)) {
      const underFeetY = player.y + player.h + 4;
      if (underFeetY <= GROUND_Y + 28) y = underFeetY;
    }

    if (!isTempPlatformSpotValid(x, y)) {
      // Gentle nudge search around click point for smoother placement feel
      const offsets = [
        [0, -18], [0, 18], [-22, 0], [22, 0], [0, -36], [-34, -18], [34, -18],
      ];
      let found = null;
      for (const [ox, oy] of offsets) {
        const tx = Math.max(12, Math.min(WORLD_W - TEMP_PLAT_W - 12, x + ox));
        const ty = Math.max(56, Math.min(GROUND_Y + 28, y + oy));
        if (isTempPlatformSpotValid(tx, ty)) {
          found = { x: tx, y: ty };
          break;
        }
      }
      if (!found) {
        sfxPlatEmpty();
        return false;
      }
      x = found.x;
      y = found.y;
    }

    return spawnTempPlatform(x, y);
  }

  function tryCreateAutoTempPlatform() {
    if (gameState !== "playing") return false;
    if (tempCharges <= 0 || levelPlatsRemaining <= 0) {
      sfxPlatEmpty();
      flashPlatPill("empty");
      if (levelPlatsRemaining <= 0) {
        spawnFloatingText(player.x + player.w / 2, player.y - 22, "Platform limit reached!", "#fca5a5");
      }
      return false;
    }
    const pos = findSuitableAutoPos();
    if (!pos) {
      sfxPlatEmpty();
      return false;
    }
    return spawnTempPlatform(pos.x, pos.y);
  }

  function canCollideWithTempPlatform(tp) {
    return tp && (tp.state === "ready" || tp.state === "triggered");
  }

  function startTempPlatformVanish(tp) {
    if (tp.state === "vanishing") return;
    tp.state = "vanishing";
    tp.vanishTimer = TEMP_PLAT_VANISH_TIME;
    tp.playerOn = false;
    tp.wasPlayerOn = false;
    tp.flash = 1;
    sfxPlatVanish();
    spawnParticles(
      tp.x + tp.w / 2,
      tp.y + tp.h / 2,
      22,
      ["#38bdf8", "#fbbf24", "#fb7185", "#e0f2fe", "#7dd3fc"],
      200,
      0.48,
      400
    );
  }

  function updateTempPlatforms(dt) {
    for (let i = tempPlatforms.length - 1; i >= 0; i--) {
      const tp = tempPlatforms[i];
      tp.spawnAge += dt;
      tp.flash = Math.max(0, tp.flash - dt * 4.5);

      if (tp.state === "triggered") {
        // Emit pre-disappear warning sparks while counting down
        tp.sparkTimer -= dt;
        const urgency = 1 - Math.max(0, tp.triggerTimer / TEMP_PLAT_HOLD_TIME);
        if (tp.sparkTimer <= 0) {
          tp.sparkTimer = Math.max(0.04, 0.14 - urgency * 0.09);
          spawnParticles(
            tp.x + Math.random() * tp.w,
            tp.y + tp.h * 0.4,
            1,
            urgency > 0.55 ? ["#fb7185", "#fde047"] : ["#fbbf24", "#fef08a"],
            55 + urgency * 45,
            0.28,
            -90
          );
        }

        // Disappear immediately after one use once the player steps or jumps off
        if (!tp.playerOn && tp.wasPlayerOn) {
          startTempPlatformVanish(tp);
        } else {
          tp.triggerTimer -= dt;
          if (tp.triggerTimer <= 0) {
            startTempPlatformVanish(tp);
          }
        }
      } else if (tp.state === "vanishing") {
        tp.vanishTimer -= dt;
        if (tp.vanishTimer <= 0) {
          tempPlatforms.splice(i, 1);
          continue;
        }
      }

      tp.wasPlayerOn = tp.playerOn;
      tp.playerOn = false;
    }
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
    if (platFeedbackTimer > 0) {
      platFeedbackTimer = Math.max(0, platFeedbackTimer - dt);
      if (platFeedbackTimer === 0 && platsPillEl && platFeedbackKind) {
        platsPillEl.classList.remove(platFeedbackKind);
        platFeedbackKind = "";
      }
    }

    updateParticles(dt);

    if (gameState !== "playing") return;

    if (timerStarted) {
      timeRemaining = Math.max(0, timeRemaining - dt);
      if (timeRemaining <= 0) {
        triggerLoss("Time's up! Reach the finish flag before the countdown ends.");
        return;
      }
    }

    // Update moving platforms (horizontal & vertical smooth oscillation)
    for (const mp of level.movingPlatforms) {
      const prevX = mp.x;
      const prevY = mp.y;
      const dist = Math.hypot(mp.endX - mp.startX, mp.endY - mp.startY) || 1;
      mp.t += (mp.speed / dist) * dt * mp.dir;
      if (mp.t >= 1) {
        mp.t = 1;
        mp.dir = -1;
      } else if (mp.t <= 0) {
        mp.t = 0;
        mp.dir = 1;
      }
      // Smoothstep easing at endpoints for natural turnarounds
      const ease = mp.t * mp.t * (3 - 2 * mp.t);
      mp.x = mp.startX + (mp.endX - mp.startX) * ease;
      mp.y = mp.startY + (mp.endY - mp.startY) * ease;
      mp.dx = mp.x - prevX;
      mp.dy = mp.y - prevY;
    }

    // Update dynamic obstacles (blink with warning, vertical bob, horizontal sweep)
    if (level.dynamicObstacles) {
      for (const obs of level.dynamicObstacles) {
        if (obs.pattern === "blink") {
          obs.timer = (obs.timer + dt) % obs.cycle;
          const frac = obs.timer / obs.cycle;
          if (frac < 0.38) {
            obs.phase = "hidden";
          } else if (frac < 0.62) {
            obs.phase = "warning";
          } else {
            obs.phase = "active";
          }
        } else if (obs.pattern === "bob") {
          obs.y = obs.baseY + Math.sin(animTime * obs.freq) * obs.amp;
          obs.phase = "active";
        } else if (obs.pattern === "sweep") {
          obs.x = obs.baseX + Math.sin(animTime * obs.freq) * obs.amp;
          obs.phase = "active";
        } else if (obs.pattern === "orbit") {
          obs.x = obs.baseX + Math.cos(animTime * obs.freq) * obs.radiusX;
          obs.y = obs.baseY + Math.sin(animTime * obs.freq) * obs.radiusY;
          obs.phase = "active";
        } else if (obs.pattern === "zigzag") {
          obs.x = obs.baseX + Math.sin(animTime * obs.freq) * obs.ampX;
          obs.y = obs.baseY + Math.sin(animTime * obs.freq * 2) * obs.ampY;
          obs.phase = "active";
        }
      }
    }

    // Update patrolling hazard blocks (horizontal & vertical)
    for (const h of level.hazards) {
      if (h.axis === "y") {
        h.y += h.vy * dt;
        if (h.y <= h.minY) {
          h.y = h.minY;
          h.vy = Math.abs(h.vy);
        } else if (h.y >= h.maxY) {
          h.y = h.maxY;
          h.vy = -Math.abs(h.vy);
        }
      } else {
        h.x += h.vx * dt;
        if (h.x <= h.minX) {
          h.x = h.minX;
          h.vx = Math.abs(h.vx);
        } else if (h.x >= h.maxX) {
          h.x = h.maxX;
          h.vx = -Math.abs(h.vx);
        }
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

    // Move & resolve Y collisions (permanent solids + swept one-way temp platforms)
    const wasGrounded = player.grounded;
    const prevBottom = player.y + player.h;
    player.y += player.vy * dt;
    player.grounded = false;
    player.standingOnTemp = false;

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

    // One-way swept top-surface collision for moving platforms (carries player smoothly)
    if (player.vy >= 0) {
      for (const mp of level.movingPlatforms) {
        const horizOverlap =
          player.x + player.w > mp.x + 2 && player.x < mp.x + mp.w - 2;
        const crossedTop =
          prevBottom <= mp.y + 10 + Math.max(0, -mp.dy) &&
          player.y + player.h >= mp.y - Math.max(0, mp.dy);

        if (horizOverlap && crossedTop) {
          player.y = mp.y - player.h;
          player.x += mp.dx;
          if (!wasGrounded && player.vy > 200) {
            player.squashX = 1.15;
            player.squashY = 0.85;
          }
          player.vy = 0;
          player.grounded = true;
          break;
        }
      }
    }

    // One-way top-surface collision for temporary platforms (prevents tunneling & head bonks)
    if (player.vy >= 0) {
      for (const tp of tempPlatforms) {
        if (!canCollideWithTempPlatform(tp)) continue;
        const horizOverlap =
          player.x + player.w > tp.x + 2 && player.x < tp.x + tp.w - 2;
        const crossedTop =
          prevBottom <= tp.y + 8 && player.y + player.h >= tp.y;

        if (horizOverlap && crossedTop) {
          player.y = tp.y - player.h;
          if (!wasGrounded && player.vy > 200) {
            player.squashX = 1.18;
            player.squashY = 0.82;
            spawnParticles(
              player.x + player.w / 2,
              tp.y,
              7,
              ["#38bdf8", "#bae6fd", "#fef08a"],
              85,
              0.28,
              180
            );
          }
          player.vy = 0;
          player.grounded = true;
          player.standingOnTemp = true;
          tp.playerOn = true;

          // Mark single-use platform as triggered on first landing
          if (tp.state === "ready") {
            tp.state = "triggered";
            tp.triggerTimer = TEMP_PLAT_HOLD_TIME;
            tp.flash = 1;
            sfxPlatTrigger();
          }
          break;
        }
      }
    }

    // Refill temporary platform charges only when grounded on permanent terrain
    if (player.grounded && !player.standingOnTemp && tempCharges < MAX_TEMP_CHARGES) {
      tempCharges = MAX_TEMP_CHARGES;
      flashPlatPill("refilled");
    }

    updateTempPlatforms(dt);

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

    // Check dynamic obstacle collisions (only active obstacles can hurt the player)
    if (level.dynamicObstacles) {
      for (const obs of level.dynamicObstacles) {
        if (obs.phase !== "active") continue;
        const oHit = { x: obs.x + 4, y: obs.y + 4, w: obs.w - 8, h: obs.h - 6 };
        if (rectsOverlap(pHit, oHit)) {
          triggerLoss("You hit a dynamic obstacle. Watch for the warning signals!");
          return;
        }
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

    // Check chasm challenge bonuses (reward crossing temp-platform gaps)
    for (const ch of CHASM_BONUSES) {
      if (!awardedChallenges.has(ch.id) && player.grounded && !player.standingOnTemp && player.x >= ch.triggerX) {
        awardedChallenges.add(ch.id);
        score += ch.bonus;
        sfxWin();
        spawnParticles(player.x + player.w / 2, player.y, 16, ["#4ade80", "#fef08a", "#38bdf8"], 160, 0.55, 280);
        spawnFloatingText(player.x + player.w / 2, player.y - 24, ch.label, "#4ade80");
      }
    }

    // Collect bonus star items (+250 score & +1 temp platform charge)
    if (level.bonusItems) {
      for (const bi of level.bonusItems) {
        if (bi.collected) continue;
        const cx = player.x + player.w / 2;
        const cy = player.y + player.h / 2;
        const dx = cx - bi.x;
        const dy = cy - bi.y;
        if (dx * dx + dy * dy <= (bi.r + 20) * (bi.r + 20)) {
          bi.collected = true;
          bonusCollected += 1;
          score += 250;
          if (tempCharges < MAX_TEMP_CHARGES) {
            tempCharges += 1;
            flashPlatPill("refilled");
          }
          sfxBonus();
          spawnParticles(bi.x, bi.y, 16, ["#fde047", "#f59e0b", "#ffffff", "#38bdf8"], 170, 0.5, 240);
          spawnFloatingText(bi.x, bi.y - 18, "+250 BONUS!", "#fde047");
          if (bonusCollected === level.bonusItems.length) {
            score += 500;
            sfxWin();
            spawnFloatingText(player.x + player.w / 2, player.y - 40, "ALL BONUS +500!", "#4ade80");
          }
        }
      }
    }

    // Collect Level 2 targets (required to unlock finish flag)
    if (targetReminderTimer > 0) targetReminderTimer = Math.max(0, targetReminderTimer - dt);
    if (level.targets) {
      for (const tg of level.targets) {
        if (tg.collected) continue;
        const cx = player.x + player.w / 2;
        const cy = player.y + player.h / 2;
        const dx = cx - tg.x;
        const dy = cy - tg.y;
        if (dx * dx + dy * dy <= (tg.r + 22) * (tg.r + 22)) {
          tg.collected = true;
          targetsCollected += 1;
          score += 200;
          sfxWin();
          spawnParticles(tg.x, tg.y, 18, ["#38bdf8", "#f0abfc", "#fde047", "#4ade80"], 180, 0.55, 220);
          spawnFloatingText(tg.x, tg.y - 20, "+200 TARGET", "#f0abfc");
        }
      }
    }

    // Check Level 4 timed section challenges
    if (level.timedZones) {
      for (const tz of level.timedZones) {
        if (tz.state === "idle" && player.x >= tz.startX && player.x < tz.endX) {
          tz.state = "active";
          tz.timeLeft = tz.limit;
          spawnFloatingText(player.x + player.w / 2, player.y - 26, `${tz.label}! ${tz.limit}s`, "#fde047");
        } else if (tz.state === "active") {
          tz.timeLeft = Math.max(0, tz.timeLeft - dt);
          if (player.x >= tz.endX) {
            tz.state = "done";
            score += tz.bonus;
            sfxWin();
            spawnParticles(player.x + player.w / 2, player.y, 18, ["#4ade80", "#fde047", "#38bdf8"], 170, 0.55, 240);
            spawnFloatingText(player.x + player.w / 2, player.y - 28, `TIMED CLEAR +${tz.bonus}!`, "#4ade80");
          } else if (tz.timeLeft <= 0) {
            tz.state = "failed";
            sfxPlatEmpty();
            spawnFloatingText(player.x + player.w / 2, player.y - 28, "SPEED ZONE MISSED!", "#fca5a5");
          }
        }
      }
    }

    // Check Level 3 checkpoints
    if (level.checkpoints) {
      for (const cp of level.checkpoints) {
        if (cp.activated) continue;
        if (Math.abs(player.x + player.w / 2 - cp.x) < 28 && Math.abs(player.y + player.h - cp.y) < 60) {
          cp.activated = true;
          activeCheckpoint = { x: cp.x, y: cp.y };
          sfxWin();
          spawnParticles(cp.x, cp.y - 36, 18, ["#38bdf8", "#4ade80", "#ffffff"], 150, 0.5, 220);
          spawnFloatingText(cp.x, cp.y - 78, "CHECKPOINT SAVED!", "#4ade80");
        }
      }
    }

    // Check finish flag (requires all targets on Level 2)
    const flagHit = {
      x: level.finishFlag.x - 10,
      y: level.finishFlag.baseY - level.finishFlag.poleH,
      w: level.finishFlag.triggerW,
      h: level.finishFlag.triggerH,
    };
    if (rectsOverlap(player, flagHit)) {
      const totalTargets = level.targets ? level.targets.length : 0;
      if (targetsCollected < totalTargets) {
        if (targetReminderTimer <= 0) {
          const left = totalTargets - targetsCollected;
          spawnFloatingText(player.x + player.w / 2, player.y - 28, `Need ${left} more target${left > 1 ? "s" : ""}!`, "#fca5a5");
          sfxPlatEmpty();
          targetReminderTimer = 1.4;
        }
      } else {
        triggerWin();
        return;
      }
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
    const isL2 = currentLevel === 2;
    const isL3 = currentLevel === 3;
    const isL4 = currentLevel === 4;
    const isL5 = currentLevel === 5;
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    if (isL5) {
      sky.addColorStop(0, "#090514");
      sky.addColorStop(0.42, "#1e1b4b");
      sky.addColorStop(0.75, "#4c1d95");
      sky.addColorStop(1, "#d97706");
    } else if (isL4) {
      sky.addColorStop(0, "#180608");
      sky.addColorStop(0.45, "#450a0a");
      sky.addColorStop(0.78, "#9a3412");
      sky.addColorStop(1, "#f59e0b");
    } else if (isL3) {
      sky.addColorStop(0, "#020617");
      sky.addColorStop(0.45, "#0f172a");
      sky.addColorStop(0.78, "#0e7490");
      sky.addColorStop(1, "#14b8a6");
    } else if (isL2) {
      sky.addColorStop(0, "#1e1b4b");
      sky.addColorStop(0.45, "#6b21a8");
      sky.addColorStop(0.78, "#db2777");
      sky.addColorStop(1, "#f59e0b");
    } else {
      sky.addColorStop(0, "#38bdf8");
      sky.addColorStop(0.62, "#bae6fd");
      sky.addColorStop(1, "#e0f2fe");
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // Sun / Sunset disc / Full moon
    const sunX = (isL3 ? 780 : isL2 ? 720 : 815) - cameraX * 0.03;
    const sunY = isL3 ? 98 : isL2 ? 170 : 92;
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 16, sunX, sunY, isL2 ? 120 : 95);
    if (isL3) {
      sunGlow.addColorStop(0, "rgba(224, 242, 254, 0.95)");
      sunGlow.addColorStop(0.45, "rgba(45, 212, 191, 0.35)");
      sunGlow.addColorStop(1, "rgba(45, 212, 191, 0)");
    } else if (isL2) {
      sunGlow.addColorStop(0, "rgba(254, 215, 170, 0.95)");
      sunGlow.addColorStop(0.45, "rgba(251, 146, 60, 0.4)");
      sunGlow.addColorStop(1, "rgba(251, 146, 60, 0)");
    } else {
      sunGlow.addColorStop(0, "rgba(254, 240, 138, 0.95)");
      sunGlow.addColorStop(0.45, "rgba(254, 240, 138, 0.35)");
      sunGlow.addColorStop(1, "rgba(254, 240, 138, 0)");
    }
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, isL2 ? 120 : 95, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isL3 ? "#e0f2fe" : isL2 ? "#fed7aa" : "#fef08a";
    ctx.beginPath();
    ctx.arc(sunX, sunY, isL2 ? 42 : 32, 0, Math.PI * 2);
    ctx.fill();

    // Parallax clouds
    ctx.fillStyle = isL3 ? "rgba(153, 246, 228, 0.25)" : isL2 ? "rgba(253, 186, 116, 0.35)" : "rgba(255, 255, 255, 0.88)";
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
    const isL2 = currentLevel === 2;
    for (const b of level.bushes) {
      ctx.fillStyle = isL2 ? "#4c1d95" : "#16a34a";
      ctx.beginPath();
      ctx.arc(b.x, b.y - b.r * 0.45, b.r * 0.72, 0, Math.PI * 2);
      ctx.arc(b.x - b.r * 0.65, b.y - b.r * 0.25, b.r * 0.52, 0, Math.PI * 2);
      ctx.arc(b.x + b.r * 0.65, b.y - b.r * 0.25, b.r * 0.52, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isL2 ? "#7c3aed" : "#22c55e";
      ctx.beginPath();
      ctx.arc(b.x - 4, b.y - b.r * 0.62, b.r * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawGroundsAndPlatforms() {
    const isL2 = currentLevel === 2;
    // Grounds
    for (const g of level.grounds) {
      if (g.x + g.w < cameraX - 40 || g.x > cameraX + VIEW_W + 40) continue;

      // Dirt / canyon rock body
      ctx.fillStyle = isL2 ? "#3b2246" : "#7c4a2d";
      ctx.fillRect(g.x, g.y + 12, g.w, g.h - 12);

      // Subtle earth stripes
      ctx.fillStyle = isL2 ? "#2d1936" : "#6b3e24";
      for (let bx = g.x + 12; bx < g.x + g.w - 20; bx += 64) {
        ctx.fillRect(bx, g.y + 34, 28, 12);
        ctx.fillRect(bx + 20, g.y + 66, 24, 10);
      }

      // Grass / twilight ridge cap
      ctx.fillStyle = isL2 ? "#c026d3" : "#22c55e";
      ctx.fillRect(g.x, g.y, g.w, 18);
      ctx.fillStyle = isL2 ? "#86198f" : "#16a34a";
      ctx.fillRect(g.x, g.y + 14, g.w, 7);

      // Top highlight edge
      ctx.fillStyle = isL2 ? "#f0abfc" : "#4ade80";
      ctx.fillRect(g.x, g.y, g.w, 4);

      // Crisp side borders near gaps
      ctx.strokeStyle = isL2 ? "#1e1b4b" : "#452616";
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

      // Timber / twilight stone base
      ctx.fillStyle = isL2 ? "#4a2545" : "#92400e";
      drawRoundedRect(p.x, p.y, p.w, p.h, 7);
      ctx.fill();

      // Top strip
      ctx.fillStyle = isL2 ? "#f59e0b" : "#22c55e";
      drawRoundedRect(p.x, p.y, p.w, 10, 5);
      ctx.fill();

      ctx.fillStyle = isL2 ? "#fde68a" : "#4ade80";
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

  function drawMovingPlatforms() {
    for (const mp of level.movingPlatforms) {
      // Guide rail track between endpoints
      ctx.save();
      ctx.strokeStyle = currentLevel === 2 ? "rgba(253, 230, 138, 0.35)" : "rgba(15, 23, 42, 0.25)";
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(mp.startX + mp.w / 2, mp.startY + mp.h / 2);
      ctx.lineTo(mp.endX + mp.w / 2, mp.endY + mp.h / 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Platform body
      ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
      drawRoundedRect(mp.x + 3, mp.y + 5, mp.w, mp.h, 6);
      ctx.fill();

      const grad = ctx.createLinearGradient(mp.x, mp.y, mp.x, mp.y + mp.h);
      grad.addColorStop(0, "#fef3c7");
      grad.addColorStop(0.45, "#f59e0b");
      grad.addColorStop(1, "#92400e");
      ctx.fillStyle = grad;
      drawRoundedRect(mp.x, mp.y, mp.w, mp.h, 6);
      ctx.fill();

      ctx.strokeStyle = "#451a03";
      ctx.lineWidth = 2;
      drawRoundedRect(mp.x, mp.y, mp.w, mp.h, 6);
      ctx.stroke();

      // Center indicator rivets
      ctx.fillStyle = "#fef9c3";
      ctx.beginPath();
      ctx.arc(mp.x + 14, mp.y + mp.h / 2, 3, 0, Math.PI * 2);
      ctx.arc(mp.x + mp.w - 14, mp.y + mp.h / 2, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  function drawTempPlatforms() {
    for (const tp of tempPlatforms) {
      if (tp.x + tp.w < cameraX - 50 || tp.x > cameraX + VIEW_W + 50) continue;

      // Smooth spawn pop-in, pre-disappear warning, and vanish shrink/sink/fade animation
      let scaleX = 1;
      let scaleY = 1;
      let alpha = 1;
      let shakeX = 0;
      let sinkY = 0;
      let tilt = 0;
      let urgency = 0;

      if (tp.spawnAge < TEMP_PLAT_SPAWN_TIME) {
        const t = tp.spawnAge / TEMP_PLAT_SPAWN_TIME;
        const easeOut = 1 - Math.pow(1 - t, 3);
        scaleX = 0.25 + 0.75 * easeOut;
        scaleY = 0.4 + 0.6 * easeOut;
        alpha = 0.35 + 0.65 * easeOut;
      }

      if (tp.state === "triggered") {
        const ratio = Math.max(0, tp.triggerTimer / TEMP_PLAT_HOLD_TIME);
        urgency = 1 - ratio;
        shakeX = Math.sin(animTime * (55 + urgency * 45)) * (1.2 + urgency * 3.2);
      } else if (tp.state === "vanishing") {
        const ratio = Math.max(0, tp.vanishTimer / TEMP_PLAT_VANISH_TIME);
        const progress = 1 - ratio;
        const easeIn = progress * progress;
        scaleX = 1 - 0.38 * easeIn;
        scaleY = Math.max(0.06, 1 - easeIn);
        alpha = Math.max(0, ratio * ratio);
        sinkY = 16 * easeIn;
        tilt = (tp.id % 2 === 0 ? 1 : -1) * 0.08 * easeIn;
        urgency = 1;
      }

      const cx = tp.x + tp.w / 2 + shakeX;
      const cy = tp.y + tp.h / 2 + sinkY;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);
      ctx.rotate(tilt);
      ctx.scale(scaleX, scaleY);

      const x = -tp.w / 2;
      const y = -tp.h / 2;

      // Pulsing warning halo before disappearing
      if (tp.state === "triggered") {
        const pulse = 0.5 + 0.5 * Math.sin(animTime * (16 + urgency * 18));
        ctx.strokeStyle = urgency > 0.55
          ? `rgba(251, 113, 133, ${0.25 + pulse * 0.45})`
          : `rgba(251, 191, 36, ${0.2 + pulse * 0.38})`;
        ctx.lineWidth = 3 + pulse * 2;
        drawRoundedRect(x - 3, y - 3, tp.w + 6, tp.h + 6, 8);
        ctx.stroke();
      }

      // Soft outer glow
      ctx.shadowColor =
        tp.state === "vanishing"
          ? "#fb7185"
          : tp.state === "triggered"
            ? urgency > 0.55 ? "#f43f5e" : "#f59e0b"
            : "#38bdf8";
      ctx.shadowBlur = tp.state === "triggered" ? 16 + urgency * 8 : 12;

      // Body gradient
      const grad = ctx.createLinearGradient(x, y, x, y + tp.h);
      if (tp.state === "vanishing") {
        grad.addColorStop(0, "#fecdd3");
        grad.addColorStop(0.55, "#fb7185");
        grad.addColorStop(1, "#9f1239");
      } else if (tp.state === "triggered") {
        if (urgency > 0.55) {
          grad.addColorStop(0, "#fef08a");
          grad.addColorStop(0.5, "#fb923c");
          grad.addColorStop(1, "#dc2626");
        } else {
          grad.addColorStop(0, "#fef08a");
          grad.addColorStop(0.55, "#f59e0b");
          grad.addColorStop(1, "#b45309");
        }
      } else {
        grad.addColorStop(0, "#e0f2fe");
        grad.addColorStop(0.5, "#38bdf8");
        grad.addColorStop(1, "#0284c7");
      }

      ctx.fillStyle = grad;
      drawRoundedRect(x, y, tp.w, tp.h, 6);
      ctx.fill();

      ctx.shadowBlur = 0;

      // Top highlight bar
      ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
      drawRoundedRect(x + 4, y + 2, tp.w - 8, 4, 2);
      ctx.fill();

      // Progressive crack lines before/during disappearing
      if (tp.state === "triggered" || tp.state === "vanishing") {
        ctx.strokeStyle = tp.state === "vanishing" ? "rgba(255,255,255,0.9)" : "rgba(127, 29, 29, 0.72)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        // Left crack
        ctx.moveTo(x + 26, y + 1);
        ctx.lineTo(x + 22, y + 8);
        ctx.lineTo(x + 29, y + tp.h - 2);
        if (urgency > 0.3) {
          // Center crack
          ctx.moveTo(0, y + 1);
          ctx.lineTo(4, y + 7);
          ctx.lineTo(-3, y + tp.h - 1);
        }
        if (urgency > 0.6) {
          // Right crack
          ctx.moveTo(x + tp.w - 28, y + 1);
          ctx.lineTo(x + tp.w - 22, y + 9);
          ctx.lineTo(x + tp.w - 30, y + tp.h - 2);
        }
        ctx.stroke();
      }

      // If triggered, draw draining one-use timer bar along middle
      if (tp.state === "triggered") {
        const ratio = Math.max(0, tp.triggerTimer / TEMP_PLAT_HOLD_TIME);
        ctx.fillStyle = "rgba(15, 23, 42, 0.35)";
        ctx.fillRect(x + 8, y + tp.h - 6, tp.w - 16, 3);
        ctx.fillStyle = "#fef9c3";
        ctx.fillRect(x + 8, y + tp.h - 6, (tp.w - 16) * ratio, 3);
      } else if (tp.state === "ready") {
        // Subtle 1-use diamond glyph
        ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
        ctx.beginPath();
        ctx.moveTo(0, -1);
        ctx.lineTo(5, 3);
        ctx.lineTo(0, 7);
        ctx.lineTo(-5, 3);
        ctx.closePath();
        ctx.fill();
      }

      // Flash pulse on creation / landing trigger / vanish
      if (tp.flash > 0.05) {
        ctx.fillStyle = `rgba(255, 255, 255, ${tp.flash * 0.6})`;
        drawRoundedRect(x, y, tp.w, tp.h, 6);
        ctx.fill();
      }

      // Crisp border
      ctx.strokeStyle =
        tp.state === "vanishing"
          ? "#881337"
          : tp.state === "triggered" ? "#78350f" : "#075985";
      ctx.lineWidth = 2;
      drawRoundedRect(x, y, tp.w, tp.h, 6);
      ctx.stroke();

      ctx.restore();
    }
  }

  function drawTempPlatformPreview() {
    const preview = getPointerPreviewPlacement();
    if (!preview) return;

    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.lineDashOffset = -animTime * 28;
    ctx.lineWidth = 2;

    if (preview.valid) {
      ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
      ctx.strokeStyle = "rgba(14, 165, 233, 0.92)";
    } else {
      ctx.fillStyle = "rgba(239, 68, 68, 0.14)";
      ctx.strokeStyle = "rgba(239, 68, 68, 0.78)";
    }

    drawRoundedRect(preview.x, preview.y, preview.w, preview.h, 6);
    ctx.fill();
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawDynamicObstacles() {
    if (!level.dynamicObstacles) return;
    for (const obs of level.dynamicObstacles) {
      if (obs.x + obs.w < cameraX - 50 || obs.x > cameraX + VIEW_W + 50) continue;
      if (obs.phase === "hidden") continue;

      ctx.save();
      if (obs.phase === "warning") {
        const pulse = 0.45 + 0.55 * Math.abs(Math.sin(animTime * 16));
        ctx.fillStyle = `rgba(251, 146, 60, ${0.14 + pulse * 0.16})`;
        ctx.strokeStyle = `rgba(245, 158, 11, ${0.65 + pulse * 0.35})`;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        drawRoundedRect(obs.x, obs.y, obs.w, obs.h, 7);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        // Warning exclamation mark
        ctx.fillStyle = `rgba(254, 240, 138, ${0.7 + pulse * 0.3})`;
        ctx.font = "900 20px Inter, Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("!", obs.x + obs.w / 2, obs.y + obs.h / 2 + 1);
      } else {
        // Active obstacle body
        const isDrone = obs.pattern === "bob" || obs.pattern === "sweep";
        ctx.fillStyle = isDrone ? "#9333ea" : "#e11d48";
        drawRoundedRect(obs.x, obs.y, obs.w, obs.h, 7);
        ctx.fill();

        ctx.strokeStyle = isDrone ? "#581c87" : "#881337";
        ctx.lineWidth = 2.5;
        drawRoundedRect(obs.x, obs.y, obs.w, obs.h, 7);
        ctx.stroke();

        // Inner hazard core
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(obs.x + obs.w / 2, obs.y + obs.h / 2, Math.min(obs.w, obs.h) * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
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

  function drawBonusItems() {
    if (!level.bonusItems) return;
    for (const bi of level.bonusItems) {
      if (bi.collected) continue;
      if (bi.x < cameraX - 40 || bi.x > cameraX + VIEW_W + 40) continue;

      const bob = Math.sin(animTime * 4.5 + bi.x * 0.02) * 5;
      const rot = animTime * 1.8;

      ctx.save();
      ctx.translate(bi.x, bi.y + bob);
      ctx.rotate(rot);

      ctx.fillStyle = "#fde047";
      ctx.strokeStyle = "#b45309";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? bi.r : bi.r * 0.45;
        const ang = (i * Math.PI) / 5 - Math.PI / 2;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
  }

  function drawTargets() {
    if (!level.targets) return;
    for (const tg of level.targets) {
      if (tg.collected) continue;
      if (tg.x < cameraX - 60 || tg.x > cameraX + VIEW_W + 60) continue;

      const bob = Math.sin(animTime * 3.8 + tg.x * 0.01) * 5;
      const pulse = 0.65 + 0.35 * Math.sin(animTime * 5.2 + tg.x * 0.02);

      ctx.save();
      ctx.translate(tg.x, tg.y + bob);

      // Vertical beacon beam
      ctx.fillStyle = `rgba(240, 171, 252, ${0.12 + pulse * 0.1})`;
      ctx.fillRect(-6, -120, 12, 120);

      // Outer pulsing ring
      ctx.strokeStyle = `rgba(240, 171, 252, ${0.45 + pulse * 0.45})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, tg.r + 5 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();

      // Crystal diamond core
      ctx.fillStyle = "#e879f9";
      ctx.beginPath();
      ctx.moveTo(0, -tg.r);
      ctx.lineTo(tg.r * 0.85, 0);
      ctx.lineTo(0, tg.r);
      ctx.lineTo(-tg.r * 0.85, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#fdf4ff";
      ctx.beginPath();
      ctx.moveTo(0, -tg.r * 0.52);
      ctx.lineTo(tg.r * 0.42, 0);
      ctx.lineTo(0, tg.r * 0.52);
      ctx.lineTo(-tg.r * 0.42, 0);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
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

  function drawCheckpoints() {
    if (!level.checkpoints) return;
    for (const cp of level.checkpoints) {
      if (cp.x < cameraX - 50 || cp.x > cameraX + VIEW_W + 50) continue;

      ctx.save();
      // Pole
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(cp.x - 3, cp.y - 58, 6, 58);
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cp.x - 3, cp.y - 58, 6, 58);

      // Flag
      ctx.fillStyle = cp.activated ? "#22c55e" : "#64748b";
      ctx.beginPath();
      ctx.moveTo(cp.x + 3, cp.y - 56);
      ctx.lineTo(cp.x + 30, cp.y - 45);
      ctx.lineTo(cp.x + 3, cp.y - 34);
      ctx.closePath();
      ctx.fill();

      // Top orb
      ctx.fillStyle = cp.activated ? "#4ade80" : "#94a3b8";
      ctx.beginPath();
      ctx.arc(cp.x, cp.y - 60, 6, 0, Math.PI * 2);
      ctx.fill();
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
    drawMovingPlatforms();
    drawTempPlatformPreview();
    drawTempPlatforms();
    drawSpikesAndHazards();
    drawDynamicObstacles();
    drawCoins();
    drawBonusItems();
    drawTargets();
    drawCheckpoints();
    drawFinishFlag();
    drawPlayer();
    drawParticlesAndTexts();

    ctx.restore();

    // Draw active Level 4 timed challenge banner (screen-space)
    if (level.timedZones) {
      const activeTz = level.timedZones.find((tz) => tz.state === "active");
      if (activeTz) {
        const urgent = activeTz.timeLeft <= 4;
        const pulse = urgent ? 0.65 + 0.35 * Math.sin(animTime * 18) : 1;
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.fillStyle = urgent ? "rgba(185, 28, 28, 0.9)" : "rgba(15, 23, 42, 0.85)";
        drawRoundedRect(VIEW_W / 2 - 115, 14, 230, 34, 10);
        ctx.fill();
        ctx.strokeStyle = urgent ? "#fca5a5" : "#f59e0b";
        ctx.lineWidth = 2;
        drawRoundedRect(VIEW_W / 2 - 115, 14, 230, 34, 10);
        ctx.stroke();
        ctx.fillStyle = urgent ? "#fef2f2" : "#fde047";
        ctx.font = "800 15px Inter, Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`${activeTz.label}: ${activeTz.timeLeft.toFixed(1)}s`, VIEW_W / 2, 31);
        ctx.restore();
      }
    }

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

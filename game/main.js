// main.js — Alderwick Cup: the match orchestrator.
// A fixed 1/60s timestep, a seeded mulberry32 RNG, and no wall clock or
// unseeded randomness anywhere in game state, so the same seed replays the
// same match. Wires teams, physics, stamina, AI, input, crowd, pitch,
// rendering, HUD and audio together, and stages the deterministic scenes
// the screenshots are taken from (?scene=cover|goal|press|fulltime&seed=1).

import { GOAL_HALF_W, PITCH_H, PITCH_MID_Y, PITCH_W, TEAMS, makeRoster } from './teams.js';
import { makeBall, makeNet, outOfBounds, pokeNet, stepBall, stepNet } from './physics.js';
import { makeMatch, nearestTo, registerGoal, resetKickoff, startRestart, stepMatch, swapSides } from './match.js';
import { passChainBonus, shotSpread, speedFactor, stepStamina } from './stamina.js';
import { decideCarrier, stepAIPlayer, stepGoalkeeper } from './ai.js';
import { attachInput, makeInput, moveVector, sprintHeld, updateCharge } from './input.js';
import { makeCrowd, spawnConfetti, startWave, stepCrowd } from './crowd.js';
import { cameraFor, makeCamera, renderFrame, screenToWorld } from './render.js';
import { drawBottomBar, drawFulltimeCard, drawGoalBanner, drawKickoffHint, drawPaused, drawScoreboard } from './hud.js';
import { crowdSwell, sfxCatch, sfxKick, sfxWhistle, unlockAudio } from './audio.js';

const STEP = 1 / 60;
const VIEW_W = 1280;
const VIEW_H = 720;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createState(seed) {
  const rng = mulberry32(seed);
  const state = {
    seed,
    rng,
    timeSec: 0,
    stepCount: 0,
    players: makeRoster(),
    ball: makeBall(),
    netLeft: makeNet(),
    netRight: makeNet(),
    match: makeMatch(),
    crowd: makeCrowd(rng),
    camera: makeCamera(),
    input: makeInput(),
    ballTeam: -1,
    controlledId: -1,
    lastShooterId: -1,
    passTarget: null,
    carrierThink: 0,
    aiControlAll: false,
    frozen: false,
    rematchRect: null,
    sceneName: '',
  };
  resetKickoff(state, 0);
  return state;
}

function playerById(state, id) {
  return state.players.find((p) => p.id === id);
}

function refreshBallTeam(state) {
  const owner = state.ball.ownerId >= 0 ? playerById(state, state.ball.ownerId) : null;
  state.ballTeam = owner ? owner.team : -1;
  for (const p of state.players) p.hasBall = p.id === state.ball.ownerId;
}

// The human always controls the Cindervale player closest to the action:
// the carrier when we have the ball, the nearest man when we don't.
export function autoSwitch(state) {
  let best = null;
  let bestD = Infinity;
  for (const p of state.players) {
    if (p.team !== 0 || p.role === 'GK') continue;
    const d = (p.x - state.ball.x) ** 2 + (p.y - state.ball.y) ** 2;
    if (state.ball.ownerId === p.id) { best = p; break; }
    if (d < bestD) { bestD = d; best = p; }
  }
  if (best) state.controlledId = best.id;
}

// --- Passing ---------------------------------------------------------------

function pickPassTarget(state, carrier, through) {
  const aim = screenToWorld(state.camera, state.input.mouseX, state.input.mouseY);
  const ax = aim.x - state.ball.x;
  const ay = aim.y - state.ball.y;
  const alen = Math.hypot(ax, ay) || 1;
  let best = null;
  let bestScore = -Infinity;
  for (const mate of state.players) {
    if (mate.team !== carrier.team || mate.id === carrier.id) continue;
    const dx = mate.x - state.ball.x;
    const dy = mate.y - state.ball.y;
    const d = Math.hypot(dx, dy) || 1;
    const align = (dx * ax + dy * ay) / (d * alen);
    const ahead = (mate.x - carrier.x) * TEAMS[carrier.team].attackDir;
    let score = align * 2.2 - d * 0.0035 + ahead * 0.004;
    if (mate.role === 'GK') score -= 1.5;
    if (through && ahead > 40) score += 0.8;
    if (score > bestScore) { bestScore = score; best = mate; }
  }
  return best;
}

export function doPass(state, through) {
  const carrier = playerById(state, state.ball.ownerId);
  if (!carrier) return;
  const target = pickPassTarget(state, carrier, through);
  if (!target) return;
  const lead = through ? 0.55 : 0.12;
  const tx = target.x + target.vx * lead;
  const ty = target.y + target.vy * lead;
  const dx = tx - state.ball.x;
  const dy = ty - state.ball.y;
  const d = Math.hypot(dx, dy) || 1;
  const speed = through ? 660 : 540;
  state.ball.vx = (dx / d) * speed;
  state.ball.vy = (dy / d) * speed;
  state.ball.vz = through ? 26 : 0;
  state.ball.ownerId = -1;
  state.ball.lastTouchTeam = carrier.team;
  state.passTarget = { id: target.id, team: target.team, timer: 1.4 };
  state.match.stats.passes[carrier.team]++;
  carrier.hasBall = false;
  refreshBallTeam(state);
  sfxKick(0.4);
}

// --- Shooting --------------------------------------------------------------

export function doShoot(state, power, viaMouse) {
  const carrier = playerById(state, state.ball.ownerId);
  if (!carrier) return;
  const team = TEAMS[carrier.team];
  const gx = team.attackDir === 1 ? PITCH_W : 0;
  let aimX = gx;
  let aimY = PITCH_MID_Y;
  if (viaMouse) {
    const aim = screenToWorld(state.camera, state.input.mouseX, state.input.mouseY);
    aimX = aim.x;
    aimY = aim.y;
  } else {
    // Keyboard shot: aim at the goal mouth, high or low by the mouse height.
    const aim = screenToWorld(state.camera, state.input.mouseX, state.input.mouseY);
    aimY = Math.max(PITCH_MID_Y - GOAL_HALF_W + 12, Math.min(PITCH_MID_Y + GOAL_HALF_W - 12, aim.y));
  }
  const spread = shotSpread(carrier, state.match.passChain);
  const base = Math.atan2(aimY - state.ball.y, aimX - state.ball.x);
  const angle = base + (state.rng() * 2 - 1) * spread;
  const speed = 480 + 420 * power;
  state.ball.vx = Math.cos(angle) * speed;
  state.ball.vy = Math.sin(angle) * speed;
  state.ball.vz = 60 + 260 * power;
  state.ball.ownerId = -1;
  state.ball.lastTouchTeam = carrier.team;
  state.lastShooterId = carrier.id;
  state.passTarget = null;
  state.match.stats.shots[carrier.team]++;
  state.match.passChain = 0;
  state.match.chainTeam = -1;
  carrier.hasBall = false;
  refreshBallTeam(state);
  sfxKick(power);
}

// --- One fixed simulation step --------------------------------------------

function stepControlled(state, dt) {
  const p = playerById(state, state.controlledId);
  if (!p) return;
  if (p.role === 'GK') { stepGoalkeeper(p, state.ball, dt); return; }
  const mv = moveVector(state.input);
  const sprinting = sprintHeld(state.input) && (mv.x !== 0 || mv.y !== 0) && p.stamina > 1;
  p.sprinting = sprinting;
  // A second-man press boost on the controlled player survives here too:
  // without this the flag would be cleared every frame just like in the AI.
  p.pressing = p.pressBoostUntil > 0 && state.timeSec < p.pressBoostUntil && state.ballTeam !== p.team;
  const speed = (sprinting ? 235 : 175) * speedFactor(p);
  if (mv.x !== 0 || mv.y !== 0) {
    p.vx = mv.x * speed;
    p.vy = mv.y * speed;
    p.x = Math.max(-30, Math.min(PITCH_W + 30, p.x + p.vx * dt));
    p.y = Math.max(-30, Math.min(PITCH_H + 30, p.y + p.vy * dt));
    p.facing = mv.x !== 0 ? Math.sign(mv.x) : p.facing;
    p.stride += speed * dt * 0.06;
  } else {
    p.vx *= 0.8;
    p.vy *= 0.8;
  }
}

function stepPlayers(state, dt) {
  for (const p of state.players) {
    if (p.role === 'GK') { stepGoalkeeper(p, state.ball, dt); continue; }
    if (p.id === state.controlledId && !state.aiControlAll) { stepControlled(state, dt); continue; }
    stepAIPlayer(p, state, dt);
  }
  // AI carriers decide what to do with the ball a few times a second.
  state.carrierThink += dt;
  if (state.carrierThink >= 0.4) {
    state.carrierThink = 0;
    const carrier = playerById(state, state.ball.ownerId);
    if (carrier && (carrier.team === 1 || state.aiControlAll)) {
      const call = decideCarrier(carrier, state, state.rng);
      if (call === 'shoot') doShoot(state, 0.45 + state.rng() * 0.5, false);
      else if (call === 'pass') doPass(state, state.rng() < 0.3);
    }
  }
  // The ball carrier dribbles it at their feet.
  const carrier = playerById(state, state.ball.ownerId);
  if (carrier) {
    state.ball.x = carrier.x + carrier.facing * 12;
    state.ball.y = carrier.y;
    state.ball.z = 0;
    state.ball.vx = carrier.vx;
    state.ball.vy = carrier.vy;
    state.ball.trail.unshift({ x: state.ball.x, y: state.ball.y, z: 0 });
    if (state.ball.trail.length > 12) state.ball.trail.pop();
  }
}

function handlePickup(state) {
  const ball = state.ball;
  if (ball.ownerId !== -1) return;
  const speed = Math.hypot(ball.vx, ball.vy);
  let best = null;
  let bestD = Infinity;
  for (const p of state.players) {
    const isGk = p.role === 'GK';
    const d = Math.hypot(p.x - ball.x, p.y - ball.y);
    if (ball.z > 14) {
      // High ball: outfielders still cannot take it mid-air, but a keeper
      // gets a save window on a ball heading for his own goal, inside dive
      // reach (44) and below the top of the frame (z <= 48), at a speed he
      // can handle (<= 620, his normal catching limit). Faster than that —
      // e.g. the self-test's 700-speed lofted shot — still beats him, so a
      // clean rising shot keeps scoring.
      if (!isGk) continue;
      const goalX = TEAMS[p.team].attackDir === 1 ? 0 : PITCH_W;
      const towardGoal = (goalX === 0 && ball.vx < -100) || (goalX === PITCH_W && ball.vx > 100);
      if (!towardGoal || ball.z > 48 || speed > 620 || d >= 44) continue;
    } else {
      const reach = isGk ? 24 : 19;
      const limit = isGk ? 620 : 430;
      if (speed > limit) continue;
      if (d >= reach) continue;
    }
    if (d < bestD) { bestD = d; best = p; }
  }
  if (!best) return;
  const prevTeam = state.ballTeam;
  ball.ownerId = best.id;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.lastTouchTeam = best.team;
  if (best.role === 'GK') sfxCatch();
  // A completed pass extends the chain and refreshes the receiver.
  if (state.passTarget && state.passTarget.id === best.id) {
    if (state.match.chainTeam === best.team) state.match.passChain++;
    else { state.match.passChain = 1; state.match.chainTeam = best.team; }
    passChainBonus(best);
    state.passTarget = null;
  } else if (prevTeam !== -1 && prevTeam !== best.team) {
    state.match.passChain = 0;
    state.match.chainTeam = -1;
  }
  refreshBallTeam(state);
  autoSwitch(state);
}

function handleSteals(state, dt) {
  const carrier = playerById(state, state.ball.ownerId);
  if (!carrier) return;
  for (const p of state.players) {
    if (p.team === carrier.team || p.role === 'GK') continue;
    const d = Math.hypot(p.x - carrier.x, p.y - carrier.y);
    if (d < 17) {
      p.pressTime += dt;
      if (p.pressTime > 0.45) {
        state.ball.ownerId = p.id;
        state.ball.lastTouchTeam = p.team;
        state.match.passChain = 0;
        state.match.chainTeam = -1;
        p.pressTime = 0;
        refreshBallTeam(state);
        autoSwitch(state);
        sfxCatch();
        return;
      }
    } else {
      p.pressTime = Math.max(0, p.pressTime - dt * 2);
    }
  }
}

function handleOutOfBounds(state) {
  const ball = state.ball;
  const where = outOfBounds(ball);
  if (!where) return;
  const defendingLeft = TEAMS[0].attackDir === 1 ? 0 : 1;
  const defendingRight = 1 - defendingLeft;
  if (where === 'top' || where === 'bottom') {
    const team = 1 - ball.lastTouchTeam;
    const y = where === 'top' ? 10 : PITCH_H - 10;
    startRestart(state, 'THROW-IN', team, Math.max(30, Math.min(PITCH_W - 30, ball.x)), y);
  } else if (where === 'left') {
    if (ball.lastTouchTeam === defendingLeft) {
      startRestart(state, 'CORNER', 1 - defendingLeft, 16, ball.y < PITCH_MID_Y ? 16 : PITCH_H - 16);
    } else {
      startRestart(state, 'GOAL KICK', defendingLeft, 96, PITCH_MID_Y);
    }
  } else {
    if (ball.lastTouchTeam === defendingRight) {
      startRestart(state, 'CORNER', 1 - defendingRight, PITCH_W - 16, ball.y < PITCH_MID_Y ? 16 : PITCH_H - 16);
    } else {
      startRestart(state, 'GOAL KICK', defendingRight, PITCH_W - 96, PITCH_MID_Y);
    }
  }
  autoSwitch(state);
}

function onGoal(state, which) {
  // `which` names the END crossed ('goal-left' / 'goal-right'). The scorer
  // is the team whose attackDir points at that end right now — after the
  // halftime swap that is the opposite team from the first half, so a
  // second-half goal to the left belongs to the team attacking left.
  const dir = which === 'goal-right' ? 1 : -1;
  const scoringTeam = TEAMS[0].attackDir === dir ? 0 : 1;
  const scorer = playerById(state, state.lastShooterId);
  const name = scorer && scorer.team === scoringTeam
    ? scorer.name.toUpperCase()
    : scoringTeam === 0 ? 'MARLOWE' : 'VOSS';
  registerGoal(state.match, scoringTeam, name);
  state.camera.shake = 1;
  startWave(state.crowd, true);
  spawnConfetti(state.crowd, state.rng, scoringTeam, scoringTeam === 0 ? PITCH_W - 40 : 40, PITCH_MID_Y);
  state.ball.vx *= 0.25;
  state.ball.vy *= 0.25;
}

export function stepGame(state, dt) {
  const m = state.match;
  const prevPhase = m.phase;
  state.timeSec += dt;
  state.stepCount++;
  stepNet(state.netLeft, dt);
  stepNet(state.netRight, dt);
  stepCrowd(state.crowd, dt, state.timeSec);
  crowdSwell(state.crowd.roar);
  stepMatch(state, dt);
  if (m.phase === 'HALFTIME' && prevPhase !== 'HALFTIME') sfxWhistle(true);
  if (m.phase === 'FULLTIME' && prevPhase !== 'FULLTIME') sfxWhistle(true);

  if (m.phase === 'FIRST_HALF' || m.phase === 'SECOND_HALF') {
    for (const p of state.players) stepStamina(p, dt);
    stepPlayers(state, dt);
    if (state.ball.ownerId === -1) {
      const result = stepBall(state.ball, state.ball.x < PITCH_W / 2 ? state.netLeft : state.netRight, dt);
      if (result === 'goal-left' || result === 'goal-right') {
        onGoal(state, result);
        refreshBallTeam(state);
        return;
      }
      handleOutOfBounds(state);
    }
    handlePickup(state);
    handleSteals(state, dt);
    if (state.passTarget) {
      state.passTarget.timer -= dt;
      if (state.passTarget.timer <= 0) state.passTarget = null;
    }
    if (state.ballTeam >= 0) m.stats.possession[state.ballTeam] += dt;
  } else if (m.phase === 'RESTART') {
    handlePickup(state);
  }
  refreshBallTeam(state);
  cameraFor(state.camera, state.ball, dt);
}

export function render(state, ctx) {
  renderFrame(ctx, state, state.timeSec);
  drawScoreboard(ctx, state.match);
  drawKickoffHint(ctx, state.match);
  drawGoalBanner(ctx, state.match);
  drawBottomBar(ctx, state);
  if (state.match.phase === 'FULLTIME') {
    state.rematchRect = drawFulltimeCard(ctx, state.match);
  } else {
    state.rematchRect = null;
  }
  if (state.match.paused) drawPaused(ctx);
}

export function restartMatch(state) {
  const seed = state.seed + 1;
  const fresh = createState(seed);
  fresh.input = state.input;
  fresh.camera.mode = state.camera.mode;
  Object.keys(state).forEach((k) => { delete state[k]; });
  Object.assign(state, fresh);
}

// --- Deterministic screenshot scenes ---------------------------------------

function placePlayers(state, spots) {
  // spots: [[team, role, x, y, stamina], ...] — exact staging, no RNG.
  for (const [team, role, x, y, stamina] of spots) {
    const p = state.players.find((q) => q.team === team && q.role === role && !q._placed);
    if (!p) continue;
    p._placed = true;
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    if (stamina !== undefined) p.stamina = stamina;
  }
  for (const p of state.players) delete p._placed;
}

function setTrail(state, from, to, n) {
  state.ball.trail.length = 0;
  for (let i = n; i >= 1; i--) {
    const t = i / (n + 1);
    state.ball.trail.push({
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
      z: 0,
    });
  }
}

export function stageScene(state, name) {
  const m = state.match;
  state.frozen = true;
  state.sceneName = name;
  state.timeSec = 12.5;
  if (name === 'cover') {
    m.score = [1, 1];
    m.clockSec = 38 * 60 + 14;
    m.phase = 'FIRST_HALF';
    m.passChain = 3;
    m.chainTeam = 0;
    placePlayers(state, [
      [0, 'GK', 18, 300, 96], [0, 'DF', 250, 150, 88], [0, 'DF', 250, 450, 84],
      [0, 'MF', 480, 380, 82], [0, 'MF', 520, 200, 90], [0, 'ST', 700, 240, 91],
      [1, 'GK', 1062, 300, 95], [1, 'DF', 830, 150, 86], [1, 'DF', 830, 450, 83],
      [1, 'MF', 620, 330, 78], [1, 'MF', 560, 180, 81], [1, 'ST', 380, 300, 87],
    ]);
    const reyes = state.players.find((p) => p.team === 0 && p.name === 'Reyes');
    state.controlledId = reyes.id;
    state.ball.ownerId = -1;
    state.ball.x = 590;
    state.ball.y = 310;
    state.ball.z = 0;
    state.ball.vx = 300;
    state.ball.vy = -190;
    setTrail(state, { x: 480, y: 380 }, { x: 590, y: 310 }, 10);
    state.camera.mode = 'WIDE';
    state.camera.cx = PITCH_W / 2;
    state.camera.cy = PITCH_MID_Y;
    state.camera.zoom = 0.84;
  } else if (name === 'goal') {
    m.score = [2, 1];
    m.clockSec = 67 * 60 + 24;
    m.phase = 'SECOND_HALF';
    m.banner = 'GOAL!';
    m.scorer = "MARLOWE 67'";
    m.bannerTeam = 0;
    m.bannerTimer = 2.2;
    placePlayers(state, [
      [0, 'GK', 30, 300, 96], [0, 'DF', 500, 150, 80], [0, 'DF', 500, 450, 78],
      [0, 'MF', 820, 220, 74], [0, 'MF', 880, 380, 76], [0, 'ST', 930, 280, 74],
      [1, 'GK', 1048, 290, 62], [1, 'DF', 960, 340, 58], [1, 'DF', 980, 200, 61],
      [1, 'MF', 900, 300, 66], [1, 'MF', 860, 420, 70], [1, 'ST', 700, 300, 72],
    ]);
    const gk = state.players.find((p) => p.team === 1 && p.role === 'GK');
    gk.diving = 0.5;
    gk.diveVy = -240;
    gk.diveVx = 30;
    const marlowe = state.players.find((p) => p.team === 0 && p.name === 'Marlowe');
    state.controlledId = marlowe.id;
    state.ball.ownerId = -1;
    state.ball.x = 1002;
    state.ball.y = 264;
    state.ball.z = 34;
    state.ball.vx = 240;
    state.ball.vy = -30;
    state.ball.vz = -40;
    state.ball.trail.length = 0;
    for (let i = 10; i >= 1; i--) {
      const t = i / 11;
      state.ball.trail.push({ x: 1002 - 150 * t, y: 264 + 40 * t, z: 34 * (1 - t) });
    }
    pokeNet(state.netRight, 0.5, 0.85, 1);
    startWave(state.crowd, true);
    state.crowd.waveAt = 700;
    state.crowd.roar = 1;
    spawnConfetti(state.crowd, state.rng, 0, PITCH_W - 60, PITCH_MID_Y);
    state.camera.mode = 'ACTION';
    state.camera.cx = 800;
    state.camera.cy = 300;
    state.camera.zoom = 1.16;
  } else if (name === 'press') {
    m.score = [2, 2];
    m.clockSec = 81 * 60 + 40;
    m.phase = 'SECOND_HALF';
    m.passChain = 2;
    m.chainTeam = 0;
    placePlayers(state, [
      [0, 'GK', 18, 300, 94], [0, 'DF', 420, 160, 76], [0, 'DF', 420, 460, 80],
      [0, 'MF', 560, 200, 84], [0, 'MF', 835, 250, 88], [0, 'ST', 700, 340, 26],
      [1, 'GK', 1062, 300, 90], [1, 'DF', 676, 322, 64], [1, 'DF', 724, 364, 58],
      [1, 'MF', 600, 420, 72], [1, 'MF', 640, 180, 69], [1, 'ST', 520, 300, 74],
    ]);
    const pressers = state.players.filter((p) => p.team === 1 && p.role === 'DF');
    for (const p of pressers) p.pressing = true;
    const okafor = state.players.find((p) => p.team === 0 && p.name === 'Okafor');
    state.controlledId = okafor.id;
    state.passTarget = { id: okafor.id, team: 0, timer: 1.4 };
    state.ball.ownerId = -1;
    state.ball.x = 765;
    state.ball.y = 295;
    state.ball.z = 0;
    state.ball.vx = 320;
    state.ball.vy = -190;
    setTrail(state, { x: 700, y: 340 }, { x: 765, y: 295 }, 8);
    state.camera.mode = 'ACTION';
    state.camera.cx = 760;
    state.camera.cy = 300;
    state.camera.zoom = 0.98;
  } else if (name === 'fulltime') {
    m.score = [3, 2];
    m.clockSec = 90 * 60;
    m.phase = 'FULLTIME';
    m.winner = 'CINDERVALE WIN!';
    m.stats.possession = [50.4, 39.6];
    m.stats.shots = [9, 6];
    m.stats.passes = [42, 31];
    m.stats.goals = [
      { team: 0, minute: 23, scorer: 'MARLOWE' },
      { team: 1, minute: 41, scorer: 'VOSS' },
      { team: 0, minute: 67, scorer: 'MARLOWE' },
      { team: 1, minute: 78, scorer: 'KADE' },
      { team: 0, minute: 89, scorer: 'OKAFOR' },
    ];
    for (const p of state.players) {
      p.x = p.anchorX;
      p.y = p.anchorY;
      p.vx = 0;
      p.vy = 0;
    }
    state.ball.x = PITCH_W / 2;
    state.ball.y = PITCH_MID_Y;
    state.ball.z = 0;
    state.ball.ownerId = -1;
    state.camera.mode = 'WIDE';
    state.camera.cx = PITCH_W / 2;
    state.camera.cy = PITCH_MID_Y;
    state.camera.zoom = 0.84;
  }
  refreshBallTeam(state);
  // Bake one frame of crowd and net motion so a frozen scene still shows
  // the wave jump, the bob, and the rippling net.
  stepCrowd(state.crowd, 0, state.timeSec);
  for (let i = 0; i < 8; i++) stepNet(state.netRight, 0.02);
  for (let i = 0; i < 8; i++) stepNet(state.netLeft, 0.02);
}

// --- Headless self-test (?selftest=1) --------------------------------------
// Runs the real simulation synchronously and reports what happened, so the
// capture script can verify a goal is recorded, the clock runs, and a match
// reaches full time — without any human input.

export function runSelfTest(state) {
  const out = { goalRecorded: false, clockRuns: false, fulltimeReached: false };
  // 1. A rising shot from the edge of the box must cross the line and count.
  // Lofted and quick, so it clears the keeper's catching height on the way in.
  const s1 = createState(1);
  s1.aiControlAll = true;
  s1.ball.ownerId = -1;
  s1.ball.x = 950;
  s1.ball.y = 260;
  s1.ball.z = 0;
  s1.ball.vx = 700;
  s1.ball.vy = 60;
  s1.ball.vz = 200;
  s1.match.phase = 'FIRST_HALF';
  let steps = 0;
  while (s1.match.phase !== 'GOAL' && steps < 180) { stepGame(s1, STEP); steps++; }
  out.goalRecorded = s1.match.score[0] === 1;
  out.goalSteps = steps;
  // 1b/1c. Second-half goals must credit the team attacking that end NOW.
  // After the halftime swap, home attacks left and away attacks right, so a
  // ball crossing the LEFT line is a home goal and one crossing the RIGHT
  // line is an away goal — the exact reverse of the first half. Each throw-
  // away state swaps TEAMS and swaps back, so the shared TEAMS table is
  // left exactly as it was for the tests below.
  const s1b = createState(1);
  s1b.aiControlAll = true;
  swapSides(s1b);
  s1b.match.phase = 'SECOND_HALF';
  s1b.match.clockSec = 46 * 60;
  s1b.lastShooterId = 5;
  s1b.ball.ownerId = -1;
  s1b.ball.x = 130;
  s1b.ball.y = 260;
  s1b.ball.z = 0;
  s1b.ball.vx = -700;
  s1b.ball.vy = 60;
  s1b.ball.vz = 200;
  steps = 0;
  while (s1b.match.phase !== 'GOAL' && steps < 180) { stepGame(s1b, STEP); steps++; }
  out.goalSecondHalfHome = s1b.match.score[0] === 1 && s1b.match.score[1] === 0;
  out.goalSecondHalfHomeSteps = steps;
  swapSides(s1b);
  const s1c = createState(1);
  s1c.aiControlAll = true;
  swapSides(s1c);
  s1c.match.phase = 'SECOND_HALF';
  s1c.match.clockSec = 46 * 60;
  s1c.lastShooterId = 15;
  s1c.ball.ownerId = -1;
  s1c.ball.x = 950;
  s1c.ball.y = 260;
  s1c.ball.z = 0;
  s1c.ball.vx = 700;
  s1c.ball.vy = 60;
  s1c.ball.vz = 200;
  steps = 0;
  while (s1c.match.phase !== 'GOAL' && steps < 180) { stepGame(s1c, STEP); steps++; }
  out.goalSecondHalfAway = s1c.match.score[1] === 1 && s1c.match.score[0] === 0;
  out.goalSecondHalfAwaySteps = steps;
  swapSides(s1c);
  // 1d. Second-man press boost: the flag must survive the AI's per-frame
  // rewrite for ~1.2s, then lapse. Direct stepAIPlayer calls, ball held by
  // the away striker, boost on the FARTHER home defender (the AI would not
  // press with him on its own, so any pressing is the boost).
  const s4 = createState(1);
  s4.match.phase = 'FIRST_HALF';
  const awayStriker = s4.players.find((p) => p.id === 15);
  s4.ball.ownerId = awayStriker.id;
  s4.ball.x = awayStriker.x;
  s4.ball.y = awayStriker.y;
  refreshBallTeam(s4);
  const homeDfs = s4.players.filter((p) => p.team === 0 && p.role === 'DF');
  const farDf = homeDfs[0].x === homeDfs[1].x
    ? (Math.abs(homeDfs[0].y - s4.ball.y) > Math.abs(homeDfs[1].y - s4.ball.y) ? homeDfs[0] : homeDfs[1])
    : homeDfs[0];
  farDf.pressBoostUntil = s4.timeSec + 1.2;
  for (let i = 0; i < 30; i++) { s4.timeSec += STEP; stepAIPlayer(farDf, s4, STEP); }
  out.pressBoostHolds = farDf.pressing === true;
  // Back to anchors before the expiry check: the boost moved the defender
  // toward the ball, which could make him the nearest presser on his own.
  // From the anchors he is the second man, so only the boost can press.
  for (const p of homeDfs) { p.x = p.anchorX; p.y = p.anchorY; p.vx = 0; p.vy = 0; }
  s4.timeSec = farDf.pressBoostUntil + 0.1;
  stepAIPlayer(farDf, s4, STEP);
  out.pressBoostExpires = farDf.pressing === false;
  // 1e. Keeper save window: a high (z 30), moderate-speed (500) ball heading
  // for the away goal inside dive reach must be caught by the keeper.
  const s5 = createState(1);
  s5.aiControlAll = true;
  s5.match.phase = 'FIRST_HALF';
  // Keeper starts on his goal line (his anchor), not on the kickoff spot
  // resetKickoff leaves him on — otherwise no keeper could ever be in
  // range of a shot from the edge of the box.
  const gk5 = s5.players.find((p) => p.id === 10);
  gk5.x = gk5.anchorX;
  gk5.y = gk5.anchorY;
  s5.ball.ownerId = -1;
  s5.ball.x = 1020;
  s5.ball.y = 290;
  s5.ball.z = 30;
  s5.ball.vx = 500;
  s5.ball.vy = 0;
  s5.ball.vz = 0;
  steps = 0;
  while (s5.ball.ownerId === -1 && steps < 60) { stepGame(s5, STEP); steps++; }
  out.gkHighSave = s5.ball.ownerId === 10;
  out.gkHighSaveSteps = steps;
  // 2. A pass must complete to a teammate and grow the chain.
  const s2 = createState(1);
  s2.match.phase = 'FIRST_HALF';
  const carrier = s2.players.find((p) => p.team === 0 && p.role === 'MF');
  s2.ball.ownerId = carrier.id;
  s2.ball.x = carrier.x;
  s2.ball.y = carrier.y;
  refreshBallTeam(s2);
  doPass(s2, false);
  steps = 0;
  while (s2.ball.ownerId === -1 && steps < 180) { stepGame(s2, STEP); steps++; }
  out.passCompleted = s2.ball.ownerId !== -1;
  out.passChain = s2.match.passChain;
  // 3. A full AI-vs-AI match must reach 90:00 and full time.
  const s3 = createState(1);
  s3.aiControlAll = true;
  s3.match.phase = 'FIRST_HALF';
  steps = 0;
  while (s3.match.phase !== 'FULLTIME' && steps < 7000) { stepGame(s3, STEP); steps++; }
  out.clockRuns = s3.match.clockSec > 100;
  out.fulltimeReached = s3.match.phase === 'FULLTIME';
  out.finalClock = s3.match.clockSec;
  out.finalScore = s3.match.score.slice();
  out.finalShots = s3.match.stats.shots.slice();
  out.finalPasses = s3.match.stats.passes.slice();
  out.finalSteps = steps;
  return out;
}

// --- Boot ------------------------------------------------------------------

function boot() {
  const canvas = document.getElementById('pitch');
  const ctx = canvas.getContext('2d');
  const params = new URLSearchParams(window.location.search);
  const seed = Number(params.get('seed') || 1) || 1;
  const state = createState(seed);
  state.input.onAny = () => unlockAudio();
  state.input.onPass = (through) => {
    if (state.match.phase === 'FIRST_HALF' || state.match.phase === 'SECOND_HALF') doPass(state, through);
  };
  state.input.onShoot = (power, viaMouse) => {
    if (state.match.phase === 'FIRST_HALF' || state.match.phase === 'SECOND_HALF') doShoot(state, power, viaMouse);
  };
  state.input.onSecondMan = () => {
    const carrier = playerById(state, state.ball.ownerId);
    if (carrier && carrier.team === 1) {
      const presser = nearestTo(state.players, 0, carrier.x, carrier.y);
      // Timer, not a one-frame flag: stepAIPlayer/stepControlled rewrite
      // pressing every frame, so the boost lives in pressBoostUntil (sim
      // seconds, ~1.2s) and both step functions honour it while it runs.
      if (presser) { presser.pressBoostUntil = state.timeSec + 1.2; presser.pressing = true; presser.sprinting = presser.stamina > 26; }
    }
  };
  state.input.onCamera = () => {
    state.camera.mode = state.camera.mode === 'WIDE' ? 'ACTION' : 'WIDE';
  };
  state.input.onPause = () => { state.match.paused = !state.match.paused; };
  state.input.onRestart = () => restartMatch(state);
  attachInput(state.input, canvas);
  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    const cx = ((e.clientX - r.left) / r.width) * VIEW_W;
    const cy = ((e.clientY - r.top) / r.height) * VIEW_H;
    const b = state.rematchRect;
    if (b && cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) restartMatch(state);
  });

  // Debug handle for the capture script: live state, no network involved.
  window.__alderwick = { state, doPass, doShoot, version: 1 };

  const scene = params.get('scene');
  if (scene) stageScene(state, scene);

  if (params.get('selftest') === '1') {
    const result = runSelfTest(state);
    const pre = document.getElementById('selftest');
    pre.textContent = JSON.stringify(result, null, 2);
    pre.style.display = 'block';
    document.title = `SELFTEST ${result.goalRecorded && result.fulltimeReached ? 'PASS' : 'FAIL'}`;
    render(state, ctx);
    return;
  }

  if (state.frozen) {
    render(state, ctx);
    return;
  }

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    const dtReal = Math.min(0.1, (now - last) / 1000);
    last = now;
    updateCharge(state.input, dtReal);
    if (!state.match.paused) {
      acc += dtReal;
      while (acc >= STEP) { stepGame(state, STEP); acc -= STEP; }
    }
    render(state, ctx);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot();

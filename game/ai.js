// ai.js — the brains off the ball: teammates making support runs, opponents
// pressing with one man and shadowing with a second, and goalkeepers tracking
// the ball along the goal mouth and diving at shots.
// Every decision here is deterministic: same state, same step, same move.

import { GOAL_HALF_W, PITCH_H, PITCH_MID_Y, PITCH_W, TEAMS } from './teams.js';
import { speedFactor } from './stamina.js';

const OUT_SPEED = 150;
const SPRINT_SPEED = 218;

function dist2(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

// Steer a player toward a target at up to `speed`, with a little easing.
export function steerToward(p, tx, ty, dt, speed) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 2) { p.vx *= 0.8; p.vy *= 0.8; return; }
  const sp = Math.min(speed, d * 6);
  p.vx = (dx / d) * sp;
  p.vy = (dy / d) * sp;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.facing = Math.abs(dx) > 4 ? Math.sign(dx) : p.facing;
  p.stride += (Math.abs(p.vx) + Math.abs(p.vy)) * dt * 0.06;
  p.x = Math.max(-30, Math.min(PITCH_W + 30, p.x));
  p.y = Math.max(-30, Math.min(PITCH_H + 30, p.y));
}

function nearestOpponentToBall(players, team, ball) {
  let best = null;
  let bestD = Infinity;
  for (const p of players) {
    if (p.team === team || p.role === 'GK') continue;
    const d = dist2(p.x, p.y, ball.x, ball.y);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

// The goalkeeper: shuffle along the mouth tracking the ball, and dive when a
// fast ball is heading for the goal.
export function stepGoalkeeper(p, ball, dt) {
  const goalX = TEAMS[p.team].attackDir === 1 ? 0 : PITCH_W;
  const inward = TEAMS[p.team].attackDir === 1 ? 1 : -1;
  if (p.diving > 0) {
    p.diving -= dt;
    p.x += p.diveVx * dt;
    p.y += p.diveVy * dt;
    return;
  }
  const targetY = Math.max(PITCH_MID_Y - GOAL_HALF_W + 12, Math.min(PITCH_MID_Y + GOAL_HALF_W - 12, ball.y));
  const targetX = goalX + inward * 16;
  steerToward(p, targetX, targetY, dt, 165);
  // A shot is coming: dive across the mouth toward where it is heading.
  const towardGoal = (goalX === 0 && ball.vx < -260) || (goalX === PITCH_W && ball.vx > 260);
  const close = Math.abs(ball.x - goalX) < 300;
  const low = ball.z < 60;
  if (towardGoal && close && low && ball.ownerId === -1) {
    const flight = Math.abs(ball.x - goalX) / Math.max(1, Math.abs(ball.vx));
    const aimY = ball.y + ball.vy * flight;
    p.diving = 0.55;
    p.diveVx = inward * 30;
    p.diveVy = Math.max(-260, Math.min(260, (aimY - p.y) * 4));
  }
}

// One AI step for an outfield player. `controlledId` is the human's player;
// `hasBallTeam` is the team in possession (-1 for a loose ball).
export function stepAIPlayer(p, state, dt) {
  const { players, ball } = state;
  const team = TEAMS[p.team];
  const myTeamHasBall = state.ballTeam === p.team;
  const ballLoose = state.ballTeam === -1;
  const shiftX = (ball.x - PITCH_W / 2) * 0.42;
  const shiftY = (ball.y - PITCH_MID_Y) * 0.35;
  // Second-man press boost (set by the human's second-man call): a timer in
  // simulation seconds, so it survives this function's per-frame rewrite of
  // pressing/sprinting below instead of dying after one frame.
  const pressBoost = !myTeamHasBall
    && p.pressBoostUntil > 0
    && state.timeSec < p.pressBoostUntil;

  // Home base: the formation anchor, shifted with the ball.
  let tx = p.anchorX + shiftX;
  let ty = p.anchorY + shiftY;
  let speed = OUT_SPEED * speedFactor(p);

  if (p.hasBall) {
    // The ball carrier is driven by whoever controls them; AI carriers
    // dribble toward the goal they attack, veering away from the nearest foe.
    const foe = nearestOpponentToBall(players, p.team, ball);
    const gx = team.attackDir === 1 ? PITCH_W : 0;
    tx = gx;
    ty = PITCH_MID_Y + (p.y < PITCH_MID_Y ? -40 : 40);
    if (foe && dist2(p.x, p.y, foe.x, foe.y) < 90 * 90) {
      tx = p.x + (p.x - foe.x) * 0.8;
      ty = p.y + (p.y - foe.y) * 0.8;
    }
    speed = 132 * speedFactor(p);
    p.sprinting = false;
  } else if (!myTeamHasBall) {
    // Defending: the nearest outfielder presses the carrier, the next one
    // shadows the passing lane, the rest hold a zonal shape.
    const presser = nearestOpponentToBall(players, 1 - p.team, ball);
    if (presser === p && p.stamina > 15) {
      tx = ball.x + ball.vx * 0.1;
      ty = ball.y + ball.vy * 0.1;
      p.pressing = true;
      p.sprinting = p.stamina > 26;
      speed = (p.sprinting ? SPRINT_SPEED : OUT_SPEED) * speedFactor(p);
    } else if (presser && dist2(p.x, p.y, presser.x, presser.y) < 200 * 200) {
      // Second man: sit between the ball and the nearest teammate of the carrier.
      const carrier = players.find((q) => q.id === ball.ownerId);
      if (carrier) {
        tx = (ball.x + carrier.x) / 2;
        ty = (ball.y + carrier.y) / 2;
      }
      p.pressing = false;
      p.sprinting = false;
    } else {
      tx = p.anchorX + shiftX * 0.6 - team.attackDir * 55;
      ty = p.anchorY + shiftY * 0.6;
      p.pressing = false;
      p.sprinting = false;
    }
  } else {
    // Attacking support: push up the pitch and find a half-space.
    const push = team.attackDir * 95;
    tx = p.anchorX + shiftX + push;
    ty = p.anchorY + shiftY + (p.role === 'ST' ? 0 : (p.id % 2 === 0 ? -46 : 46));
    p.pressing = false;
    p.sprinting = false;
  }

  // A loose ball is everyone's ball: the nearest two chase it.
  if (ballLoose && ball.ownerId === -1) {
    const chaser = nearestOpponentToBall(players, 1 - p.team, ball);
    if (chaser === p) { tx = ball.x; ty = ball.y; speed = SPRINT_SPEED * speedFactor(p); }
  }

  // Second-man press boost wins over the shape above while it runs: sprint
  // at the carrier instead of holding the zonal spot. It lapses on its own
  // when the timer expires or our team wins the ball.
  if (pressBoost) {
    tx = ball.x + ball.vx * 0.1;
    ty = ball.y + ball.vy * 0.1;
    p.pressing = true;
    p.sprinting = p.stamina > 26;
    speed = (p.sprinting ? SPRINT_SPEED : OUT_SPEED) * speedFactor(p);
  }

  steerToward(p, tx, ty, dt, speed);
}

// What the AI ball carrier does with the ball: shoot from clean range,
// thread a pass forward, or keep dribbling. Returns 'shoot' | 'pass' | ''.
export function decideCarrier(p, state, rng) {
  const team = TEAMS[p.team];
  const gx = team.attackDir === 1 ? PITCH_W : 0;
  const goalDist = Math.abs(gx - p.x);
  const laneClear = Math.abs(p.y - PITCH_MID_Y) < 150;
  if (goalDist < 310 && laneClear && rng() < 0.5) return 'shoot';
  if (goalDist < 210 && rng() < 0.75) return 'shoot';
  // Pass forward if a teammate is ahead and the carrier is crowded.
  const foe = nearestOpponentToBall(state.players, p.team, state.ball);
  const crowded = foe && dist2(p.x, p.y, foe.x, foe.y) < 70 * 70;
  if (crowded || rng() < 0.12) return 'pass';
  return '';
}

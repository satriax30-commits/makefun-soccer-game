// physics.js — the ball in three dimensions: turf roll, lofted shots, bounces,
// post and crossbar collisions, goal-line crossing, and the rippling net mesh.
// The ball lives at (x, y) on the turf with a height z above it; its shadow
// stays on the ground, so a rising shot visibly separates from its shadow.

import { BALL_R, CROSSBAR_Z, GOAL_HALF_W, PITCH_H, PITCH_MID_Y, PITCH_W } from './teams.js';

export function makeBall() {
  return {
    x: PITCH_W / 2,
    y: PITCH_MID_Y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    spin: 0,
    ownerId: -1,
    lastTouchTeam: 0,
    trail: [],
  };
}

// A small spring mesh behind each goal mouth. Vertices sit in a grid across
// the mouth; an impact shoves the nearest ones and they spring back.
export function makeNet() {
  const cols = 8;
  const rows = 4;
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) row.push({ u: 0, v: 0, vu: 0, vv: 0 });
    grid.push(row);
  }
  return { cols, rows, grid, energy: 0 };
}

export function pokeNet(net, hitU, hitV, strength) {
  net.energy = Math.min(1, net.energy + strength);
  for (let r = 0; r < net.rows; r++) {
    for (let c = 0; c < net.cols; c++) {
      const du = c / (net.cols - 1) - hitU;
      const dv = r / (net.rows - 1) - hitV;
      const d2 = du * du + dv * dv;
      const push = strength * Math.exp(-d2 * 9);
      net.grid[r][c].vu += push * 60;
      net.grid[r][c].vv += push * 18;
    }
  }
}

export function stepNet(net, dt) {
  net.energy = Math.max(0, net.energy - dt * 0.9);
  for (let r = 0; r < net.rows; r++) {
    for (let c = 0; c < net.cols; c++) {
      const v = net.grid[r][c];
      v.vu += (-v.u * 90 - v.vu * 7) * dt;
      v.vv += (-v.v * 90 - v.vv * 7) * dt;
      v.u += v.vu * dt;
      v.v += v.vv * dt;
    }
  }
}

const GRAVITY = 680;
const TURF_DRAG = 0.2;
const AIR_DRAG = 0.86;

// Advance the ball one fixed step. Returns 'goal-left' when the ball crosses
// the left goal line inside the mouth, 'goal-right' for the right one, or ''.
// A goal only counts while the ball is under the crossbar. The return names
// the END crossed, never a team: which team scores depends on attackDir at
// that moment (it flips at halftime), so the caller maps end -> team.
export function stepBall(ball, net, dt) {
  ball.trail.unshift({ x: ball.x, y: ball.y, z: ball.z });
  if (ball.trail.length > 12) ball.trail.pop();

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;
  ball.spin += Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy) * dt * 0.02;

  if (ball.z > 0 || ball.vz > 0) {
    ball.vz -= GRAVITY * dt;
    const drag = Math.pow(AIR_DRAG, dt);
    ball.vx *= drag;
    ball.vy *= drag;
    if (ball.z <= 0) {
      ball.z = 0;
      ball.vz = Math.abs(ball.vz) > 60 ? -ball.vz * 0.55 : 0;
      ball.vx *= 0.82;
      ball.vy *= 0.82;
    }
  } else {
    const drag = Math.pow(TURF_DRAG, dt);
    ball.vx *= drag;
    ball.vy *= drag;
    if (Math.abs(ball.vx) < 4) ball.vx = 0;
    if (Math.abs(ball.vy) < 4) ball.vy = 0;
  }

  // Crossbar and posts: the ball bounces off the frame instead of passing it.
  const inMouthY = Math.abs(ball.y - PITCH_MID_Y) < GOAL_HALF_W;
  if (inMouthY && ball.z > CROSSBAR_Z - BALL_R && ball.z < CROSSBAR_Z + BALL_R) {
    if (Math.abs(ball.x) < BALL_R + 4) { ball.x = BALL_R + 4; ball.vx = Math.abs(ball.vx) * 0.6; ball.vz = -Math.abs(ball.vz) * 0.5; }
    if (Math.abs(ball.x - PITCH_W) < BALL_R + 4) { ball.x = PITCH_W - BALL_R - 4; ball.vx = -Math.abs(ball.vx) * 0.6; ball.vz = -Math.abs(ball.vz) * 0.5; }
  }
  if (ball.z < CROSSBAR_Z + BALL_R) {
    const postTop = PITCH_MID_Y - GOAL_HALF_W;
    const postBot = PITCH_MID_Y + GOAL_HALF_W;
    if (Math.abs(ball.y - postTop) < BALL_R + 3 && (ball.x < BALL_R + 4 || ball.x > PITCH_W - BALL_R - 4)) {
      ball.vy = ball.y < postTop ? -Math.abs(ball.vy) * 0.7 : Math.abs(ball.vy) * 0.7;
      ball.y = ball.y < postTop ? postTop - BALL_R - 3 : postTop + BALL_R + 3;
    }
    if (Math.abs(ball.y - postBot) < BALL_R + 3 && (ball.x < BALL_R + 4 || ball.x > PITCH_W - BALL_R - 4)) {
      ball.vy = ball.y < postBot ? -Math.abs(ball.vy) * 0.7 : Math.abs(ball.vy) * 0.7;
      ball.y = ball.y < postBot ? postBot - BALL_R - 3 : postBot + BALL_R + 3;
    }
  }

  // Goal-line crossing inside the mouth, under the bar.
  if (inMouthY && ball.z < CROSSBAR_Z) {
    if (ball.x < -BALL_R) {
      pokeNet(net, 0.5, Math.min(1, Math.max(0, ball.z / CROSSBAR_Z)), 1);
      return 'goal-left';
    }
    if (ball.x > PITCH_W + BALL_R) {
      pokeNet(net, 0.5, Math.min(1, Math.max(0, ball.z / CROSSBAR_Z)), 1);
      return 'goal-right';
    }
  }
  return '';
}

// Where the ball left the field: 'top' / 'bottom' touchline, 'left' / 'right'
// goal line, or '' while still in play. The mouths are not "out".
export function outOfBounds(ball) {
  if (ball.y < -BALL_R) return 'top';
  if (ball.y > PITCH_H + BALL_R) return 'bottom';
  const inMouthY = Math.abs(ball.y - PITCH_MID_Y) < GOAL_HALF_W;
  if (!inMouthY) {
    if (ball.x < -BALL_R) return 'left';
    if (ball.x > PITCH_W + BALL_R) return 'right';
  }
  return '';
}

export function clampToPitch(ball) {
  ball.x = Math.min(PITCH_W + 40, Math.max(-40, ball.x));
  ball.y = Math.min(PITCH_H + 40, Math.max(-40, ball.y));
}

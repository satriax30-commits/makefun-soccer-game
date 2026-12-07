// pitch.js — the Alderwick Bowl pitch: mowed stripes, full markings, corner
// flags, 2.5D goals with spring nets, and the LED perimeter boards.
// Everything draws in world coordinates through the camera transform, so the
// markings sit exactly under the players and the ball.

import { CROSSBAR_Z, GOAL_HALF_W, PITCH_H, PITCH_MID_Y, PITCH_W } from './teams.js';
import { worldToScreen } from './render.js';

const LINE = '#f4f7f2';
const STRIPES = ['#256d32', '#2c7d3a'];

// Put the canvas into world space: one world unit is `zoom` screen pixels,
// with world (0, 0) at its screen position (shake included, so the pitch
// shakes with the players on a goal).
function beginWorld(ctx, camera) {
  const o = worldToScreen(camera, 0, 0);
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.scale(camera.zoom, camera.zoom);
}

export function drawPitch(ctx, camera, timeSec) {
  beginWorld(ctx, camera);
  // Mowed stripes.
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = STRIPES[i % 2];
    ctx.fillRect((PITCH_W / 10) * i, 0, PITCH_W / 10 + 1, PITCH_H);
  }
  // Apron outside the lines.
  ctx.fillStyle = '#1d5c28';
  ctx.fillRect(-110, -110, PITCH_W + 220, 110);
  ctx.fillRect(-110, PITCH_H, PITCH_W + 220, 110);
  ctx.fillRect(-110, 0, 110, PITCH_H);
  ctx.fillRect(PITCH_W, 0, 110, PITCH_H);

  ctx.strokeStyle = LINE;
  ctx.fillStyle = LINE;
  ctx.lineWidth = 3;
  // Perimeter.
  ctx.strokeRect(0, 0, PITCH_W, PITCH_H);
  // Halfway line and centre circle.
  ctx.beginPath();
  ctx.moveTo(PITCH_W / 2, 0);
  ctx.lineTo(PITCH_W / 2, PITCH_H);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(PITCH_W / 2, PITCH_MID_Y, 78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(PITCH_W / 2, PITCH_MID_Y, 4, 0, Math.PI * 2);
  ctx.fill();
  // Boxes, six-yard boxes, penalty spots and D arcs, both ends.
  for (const side of [0, 1]) {
    const x0 = side === 0 ? 0 : PITCH_W;
    const dir = side === 0 ? 1 : -1;
    ctx.strokeRect(Math.min(x0, x0 + dir * 150), PITCH_MID_Y - 155, 150, 310);
    ctx.strokeRect(Math.min(x0, x0 + dir * 54), PITCH_MID_Y - 85, 54, 170);
    ctx.beginPath();
    ctx.arc(x0 + dir * 108, PITCH_MID_Y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x0 + dir * 108, PITCH_MID_Y, 62, side === 0 ? -0.93 : Math.PI - 0.93, side === 0 ? 0.93 : Math.PI + 0.93);
    ctx.stroke();
  }
  // Corner arcs.
  for (const [cx, cy] of [[0, 0], [PITCH_W, 0], [0, PITCH_H], [PITCH_W, PITCH_H]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.stroke();
  }
  drawCornerFlags(ctx, timeSec);
  ctx.restore();
}

function drawCornerFlags(ctx, timeSec) {
  const corners = [[0, 0, '#e53935'], [PITCH_W, 0, '#1565c0'], [0, PITCH_H, '#e53935'], [PITCH_W, PITCH_H, '#1565c0']];
  for (const [x, y, color] of corners) {
    const wave = Math.sin(timeSec * 3 + x) * 3;
    ctx.strokeStyle = '#e8e8e8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 26);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - 26);
    ctx.lineTo(x + 16, y - 21 + wave);
    ctx.lineTo(x, y - 16);
    ctx.closePath();
    ctx.fill();
  }
}

// One goal: white posts, crossbar, and the net box stretching behind it.
// `net` is the spring mesh from physics.js; `side` 0 = left, 1 = right.
export function drawGoal(ctx, camera, net, side) {
  beginWorld(ctx, camera);
  const mouthX = side === 0 ? 0 : PITCH_W;
  const depth = side === 0 ? -34 : 34;
  const top = PITCH_MID_Y - GOAL_HALF_W;
  const bottom = PITCH_MID_Y + GOAL_HALF_W;
  const lift = CROSSBAR_Z * 0.85;

  // Net box: back panel and side panels, mesh displaced by the springs.
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  const cols = net.cols;
  const rows = net.rows;
  for (let r = 0; r < rows; r++) {
    ctx.beginPath();
    for (let c = 0; c < cols; c++) {
      const v = net.grid[r][c];
      const fx = c / (cols - 1);
      const fy = r / (rows - 1);
      const nx = mouthX + depth * (0.25 + 0.75 * fy) + v.u;
      const ny = top + fx * (bottom - top);
      const nz = -lift * (1 - fy) + v.v;
      if (c === 0) ctx.moveTo(nx, ny + nz * 0.4);
      else ctx.lineTo(nx, ny + nz * 0.4);
    }
    ctx.stroke();
  }
  for (let c = 0; c < cols; c++) {
    ctx.beginPath();
    for (let r = 0; r < rows; r++) {
      const v = net.grid[r][c];
      const fx = c / (cols - 1);
      const fy = r / (rows - 1);
      const nx = mouthX + depth * (0.25 + 0.75 * fy) + v.u;
      const ny = top + fx * (bottom - top);
      const nz = -lift * (1 - fy) + v.v;
      if (r === 0) ctx.moveTo(nx, ny + nz * 0.4);
      else ctx.lineTo(nx, ny + nz * 0.4);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Frame: two posts and the crossbar, drawn as upright 2.5D posts.
  ctx.strokeStyle = '#0b1220';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(mouthX, top); ctx.lineTo(mouthX, top - lift);
  ctx.moveTo(mouthX, bottom); ctx.lineTo(mouthX, bottom - lift);
  ctx.moveTo(mouthX, top - lift); ctx.lineTo(mouthX, bottom - lift);
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(mouthX, top); ctx.lineTo(mouthX, top - lift);
  ctx.moveTo(mouthX, bottom); ctx.lineTo(mouthX, bottom - lift);
  ctx.moveTo(mouthX, top - lift); ctx.lineTo(mouthX, bottom - lift);
  ctx.stroke();
  ctx.restore();
}

const LED_TEXTS = ['ALDERWICK BOWL', 'CINDERVALE', 'COBALT HARBOUR', 'MAKE.FUN CUP', 'PASS · SHOOT · SCORE'];

// LED perimeter boards with a slow scrolling message. `goalFlash` turns the
// boards into flashing GOAL! boards after a goal.
export function drawLedBoards(ctx, camera, timeSec, goalFlash) {
  beginWorld(ctx, camera);
  const boards = [
    { x: 0, y: -14, w: PITCH_W, h: 12 },
    { x: 0, y: PITCH_H + 2, w: PITCH_W, h: 12 },
  ];
  ctx.save();
  ctx.font = 'bold 9px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const b of boards) {
    ctx.fillStyle = goalFlash && Math.floor(timeSec * 4) % 2 === 0 ? '#ffd54f' : '#0d1522';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.fillStyle = goalFlash ? '#7a1f1f' : '#4fc3f7';
    const msg = goalFlash ? 'GOAL!  GOAL!  GOAL!  ' : LED_TEXTS.join('   ·   ') + '   ·   ';
    // One full message per step, so copies never overlap each other.
    const step = goalFlash ? 260 : 620;
    const offset = (timeSec * 26) % step;
    for (let x = -offset; x < PITCH_W; x += step) ctx.fillText(msg, x, b.y + b.h / 2 + 0.5);
  }
  ctx.restore();
  ctx.restore();
}

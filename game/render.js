// render.js — the camera and the 2.5D drawing: depth-sorted players with
// stride animation and kit details, the ball with its detached shadow and
// trail, the crowd stands, confetti, and the screen shake after a goal.

import { BALL_R, PITCH_H, PITCH_MID_Y, PITCH_W, TEAMS, VIEW_H, VIEW_W } from './teams.js';
import { drawGoal, drawLedBoards, drawPitch } from './pitch.js';
import { fanLift } from './crowd.js';
import { staminaColor } from './stamina.js';

export function makeCamera() {
  return { mode: 'WIDE', cx: PITCH_W / 2, cy: PITCH_MID_Y, zoom: 0.84, shake: 0, shakeT: 0 };
}

export function cameraFor(camera, ball, dt) {
  if (camera.mode === 'WIDE') {
    camera.cx = PITCH_W / 2;
    camera.cy = PITCH_MID_Y;
    camera.zoom = 0.84;
  } else {
    camera.cx = Math.max(320, Math.min(PITCH_W - 320, ball.x));
    camera.cy = Math.max(180, Math.min(PITCH_H - 180, ball.y));
    camera.zoom = 1.15;
  }
  if (camera.shake > 0) {
    camera.shake = Math.max(0, camera.shake - dt * 2.2);
    camera.shakeT += dt * 31;
  }
}

export function worldToScreen(camera, x, y) {
  const sx = (x - camera.cx) * camera.zoom + VIEW_W / 2;
  const sy = (y - camera.cy) * camera.zoom + VIEW_H / 2;
  const jx = camera.shake > 0 ? Math.sin(camera.shakeT * 1.7) * camera.shake * 7 : 0;
  const jy = camera.shake > 0 ? Math.cos(camera.shakeT * 1.3) * camera.shake * 5 : 0;
  return { x: sx + jx, y: sy + jy };
}

export function screenToWorld(camera, sx, sy) {
  return {
    x: (sx - VIEW_W / 2) / camera.zoom + camera.cx,
    y: (sy - VIEW_H / 2) / camera.zoom + camera.cy,
  };
}

function drawPlayer(ctx, camera, p, isControlled, isCarrier) {
  const s = worldToScreen(camera, p.x, p.y);
  const z = camera.zoom;
  const team = TEAMS[p.team];
  const shirt = p.role === 'GK' ? team.gkShirt : team.shirt;
  const alt = p.role === 'GK' ? '#1f2937' : team.shirtAlt;

  // Ground shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(s.x, s.y + 13 * z, 13 * z, 4.5 * z, 0, 0, Math.PI * 2);
  ctx.fill();

  // Selection ring under the human's player; a soft ring for the carrier.
  if (isControlled) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y + 13 * z, 17 * z, 6 * z, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (isCarrier) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y + 13 * z, 15 * z, 5.5 * z, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const stride = Math.sin(p.stride) * 4 * z;
  const moving = Math.abs(p.vx) + Math.abs(p.vy) > 20;
  const legSwing = moving ? stride : 0;
  const lift = p.diving > 0 ? -8 * z : 0;

  // A diving keeper goes horizontal: rotate the body around the boots.
  const diving = p.diving > 0;
  if (diving) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(p.diveVy >= 0 ? 1.15 : -1.15);
    ctx.translate(-s.x, -s.y);
  }

  // Legs (shorts + socks), swinging with the stride.
  ctx.strokeStyle = '#0c121c';
  ctx.lineWidth = 1.5 * z;
  ctx.fillStyle = team.shorts;
  for (const side of [-1, 1]) {
    const lx = s.x + side * 4.5 * z + (side === 1 ? legSwing : -legSwing) * 0.4;
    ctx.beginPath();
    ctx.roundRect(lx - 3 * z, s.y + 2 * z + lift, 6 * z, 9 * z, 2 * z);
    ctx.fill();
    ctx.stroke();
  }
  // Torso: shirt with sash (home) or chest band (away), dark outline.
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.roundRect(s.x - 8 * z, s.y - 10 * z + lift, 16 * z, 15 * z, 4 * z);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = alt;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(s.x - 8 * z, s.y - 10 * z + lift, 16 * z, 15 * z, 4 * z);
  ctx.clip();
  if (p.team === 0) {
    ctx.fillRect(s.x - 14 * z, s.y - 6 * z + lift, 28 * z, 5 * z);
  } else {
    ctx.fillRect(s.x - 8 * z, s.y - 6 * z + lift, 16 * z, 5 * z);
  }
  ctx.restore();
  // Arms.
  ctx.strokeStyle = shirt;
  ctx.lineWidth = 3.5 * z;
  ctx.lineCap = 'round';
  const armSwing = moving ? stride * 0.7 : 0;
  ctx.beginPath();
  ctx.moveTo(s.x - 8 * z, s.y - 6 * z + lift);
  ctx.lineTo(s.x - 12 * z, s.y + 2 * z + lift + armSwing * 0.3);
  ctx.moveTo(s.x + 8 * z, s.y - 6 * z + lift);
  ctx.lineTo(s.x + 12 * z, s.y + 2 * z + lift - armSwing * 0.3);
  ctx.stroke();
  // Head.
  ctx.fillStyle = '#f2c89b';
  ctx.beginPath();
  ctx.arc(s.x, s.y - 15 * z + lift, 6 * z, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0c121c';
  ctx.lineWidth = 1.2 * z;
  ctx.stroke();
  // Hair / cap hint.
  ctx.fillStyle = p.team === 0 ? '#3b2f2f' : '#1f2937';
  ctx.beginPath();
  ctx.arc(s.x, s.y - 17 * z + lift, 6 * z, Math.PI, Math.PI * 2);
  ctx.fill();
  // Shirt number.
  ctx.fillStyle = p.role === 'GK' ? '#1f2937' : '#ffffff';
  ctx.font = `bold ${Math.max(8, 10 * z)}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(p.number), s.x, s.y - 2.5 * z + lift);
  if (diving) ctx.restore();
  // Stamina bar under the controlled player, any gassed player, and any
  // tired carrier, so fatigue reads at a glance.
  if (isControlled || p.stamina < 30 || (isCarrier && p.stamina < 45)) {
    const w = 32 * z;
    const bx = s.x - w / 2;
    const by = s.y + 19 * z;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(bx - 1, by - 1, w + 2, 6);
    ctx.fillStyle = staminaColor(p.stamina);
    ctx.fillRect(bx, by, w * (p.stamina / 100), 4);
  }
}

// A small chevron over the pass target, so the receiver reads at a glance.
function drawTargetChevron(ctx, camera, p, timeSec) {
  const s = worldToScreen(camera, p.x, p.y);
  const z = camera.zoom;
  const bob = Math.sin(timeSec * 6) * 2 * z;
  ctx.fillStyle = '#ffd54f';
  ctx.strokeStyle = '#0c121c';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(s.x, s.y - 30 * z + bob);
  ctx.lineTo(s.x - 7 * z, s.y - 38 * z + bob);
  ctx.lineTo(s.x + 7 * z, s.y - 38 * z + bob);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawBall(ctx, camera, ball) {
  const g = worldToScreen(camera, ball.x, ball.y);
  const z = camera.zoom;
  // Trail: gold for a shot, white for a pass.
  const hot = Math.abs(ball.vx) + Math.abs(ball.vy) > 430 || ball.z > 12;
  ctx.save();
  for (let i = ball.trail.length - 1; i >= 0; i--) {
    const t = ball.trail[i];
    const p = worldToScreen(camera, t.x, t.y - t.z * 0.85);
    const a = 0.55 * (1 - i / ball.trail.length);
    ctx.fillStyle = hot ? `rgba(255,180,60,${a})` : `rgba(255,255,255,${a})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.5, (BALL_R - i * 0.5) * z * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Detached ground shadow stays on the turf while the ball rises.
  const shadowScale = Math.max(0.45, 1 - ball.z * 0.008);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(g.x, g.y + 5 * z, BALL_R * z * shadowScale, 3.5 * z * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  // The ball itself, lifted by z and growing slightly with height.
  const by = g.y - ball.z * 0.85 * z;
  const r = BALL_R * z * (1 + ball.z * 0.004);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(g.x, by, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0c121c';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#0c121c';
  ctx.beginPath();
  ctx.arc(g.x, by, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0c121c';
  ctx.lineWidth = 1.2;
  for (let k = 0; k < 5; k++) {
    const a = ball.spin + (k * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(g.x + Math.cos(a) * r * 0.32, by + Math.sin(a) * r * 0.32);
    ctx.lineTo(g.x + Math.cos(a) * r * 0.95, by + Math.sin(a) * r * 0.95);
    ctx.stroke();
  }
}

function drawCrowd(ctx, camera, crowd, timeSec) {
  for (const f of crowd.fans) {
    const s = worldToScreen(camera, f.x, f.y - fanLift(f));
    const z = camera.zoom;
    ctx.fillStyle = f.color;
    ctx.fillRect(s.x - 4 * z, s.y - 7 * z, 8 * z, 11 * z);
    ctx.fillStyle = '#f2c89b';
    ctx.beginPath();
    ctx.arc(s.x, s.y - 9 * z, 3.2 * z, 0, Math.PI * 2);
    ctx.fill();
    if (f.scarf) {
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 2 * z;
      ctx.beginPath();
      ctx.moveTo(s.x - 4 * z, s.y - 4 * z);
      ctx.lineTo(s.x - 8 * z, s.y - 10 * z - Math.sin(timeSec * 5 + f.phase) * 3 * z);
      ctx.stroke();
    }
  }
  // Confetti falls over the pitch.
  for (const c of crowd.confetti) {
    const s = worldToScreen(camera, c.x, c.y - c.z * 0.85);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(c.spin);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2);
    ctx.restore();
  }
}

// Draw one frame: stands, pitch, goals, players depth-sorted, ball, crowd.
export function renderFrame(ctx, state, timeSec) {
  const { camera, crowd, match } = state;
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  // Bowl backdrop.
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = '#101c33';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  drawPitch(ctx, camera, timeSec);
  drawCrowd(ctx, camera, crowd, timeSec);
  drawLedBoards(ctx, camera, timeSec, match.bannerTimer > 0);
  drawGoal(ctx, camera, state.netLeft, 0);
  drawGoal(ctx, camera, state.netRight, 1);

  // Depth sort: players and ball by y, so nearer figures overlap farther ones.
  const drawables = [];
  for (const p of state.players) drawables.push({ y: p.y, kind: 'player', p });
  drawables.push({ y: state.ball.y, kind: 'ball' });
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) {
    if (d.kind === 'ball') drawBall(ctx, camera, state.ball);
    else {
      drawPlayer(
        ctx, camera, d.p,
        d.p.id === state.controlledId,
        d.p.id === state.ball.ownerId,
      );
    }
  }
  if (state.passTarget) {
    const target = state.players.find((p) => p.id === state.passTarget.id);
    if (target) drawTargetChevron(ctx, camera, target, timeSec);
  }
}

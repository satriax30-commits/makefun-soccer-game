// hud.js — the broadcast overlay: top scoreboard pill with the clock and
// phase chip, the bottom bar with stamina, shot charge and the pass chain,
// the GOAL! ribbon, and the full-time match card with the REMATCH button.
// Everything is drawn on the canvas so screenshots carry the whole HUD.

import { VIEW_H, VIEW_W } from './teams.js';
import { clockText, phaseChip } from './match.js';
import { staminaColor } from './stamina.js';

function pill(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

export function drawScoreboard(ctx, match) {
  const w = 480;
  const h = 50;
  const x = (VIEW_W - w) / 2;
  const y = 12;
  ctx.save();
  ctx.fillStyle = 'rgba(13,21,34,0.92)';
  pill(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.stroke();
  // Team colour tabs.
  ctx.fillStyle = '#e53935';
  ctx.fillRect(x + 2, y + 2, 10, h - 4);
  ctx.fillStyle = '#1565c0';
  ctx.fillRect(x + w - 12, y + 2, 10, h - 4);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillText('CIN', x + 62, y + h / 2 + 1);
  ctx.fillText('COB', x + w - 62, y + h / 2 + 1);
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText(`${match.score[0]} - ${match.score[1]}`, x + w / 2 - 52, y + h / 2 + 1);
  // Clock + phase chip on the right of the score.
  ctx.font = 'bold 22px "Courier New", monospace';
  ctx.fillText(clockText(match), x + w / 2 + 72, y + h / 2 - 8);
  ctx.font = 'bold 11px Arial, sans-serif';
  ctx.fillStyle = '#ffd54f';
  ctx.fillText(phaseChip(match), x + w / 2 + 72, y + h / 2 + 13);
  ctx.restore();
}

// Bottom bar: who has the ball, their stamina, the shot charge, the pass
// chain, and the control strip. Returns the REMATCH button rect (or null).
export function drawBottomBar(ctx, state) {
  const { match, players, input } = state;
  const h = 36;
  const y = VIEW_H - h - 8;
  ctx.save();
  ctx.fillStyle = 'rgba(13,21,34,0.88)';
  pill(ctx, 12, y, VIEW_W - 24, h, 8);
  ctx.fill();
  const active = players.find((p) => p.id === state.controlledId) || players[0];
  const teamTag = active.team === 0 ? 'CIN' : 'COB';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillText(`${active.name.toUpperCase()} ${active.number} · ${teamTag}`, 26, y + h / 2);
  // Stamina meter.
  const sx = 250;
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(sx, y + 11, 150, 12);
  ctx.fillStyle = staminaColor(active.stamina);
  ctx.fillRect(sx, y + 11, 150 * (active.stamina / 100), 12);
  ctx.fillStyle = '#9ca3af';
  ctx.font = '11px Arial, sans-serif';
  ctx.fillText('STAMINA', sx, y + 5);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${Math.round(active.stamina)}%`, sx + 158, y + h / 2);
  // Shot charge meter.
  const cx = 470;
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(cx, y + 11, 120, 12);
  const chg = input ? input.charge : 0;
  ctx.fillStyle = chg > 0.66 ? '#f97316' : chg > 0.33 ? '#fbbf24' : '#4fc3f7';
  ctx.fillRect(cx, y + 11, 120 * chg, 12);
  ctx.fillStyle = '#9ca3af';
  ctx.fillText('SHOT', cx, y + 5);
  // Pass chain pill.
  const px = 640;
  ctx.fillStyle = match.passChain >= 2 ? '#14532d' : '#1f2937';
  pill(ctx, px, y + 8, 118, 20, 10);
  ctx.fill();
  ctx.fillStyle = match.passChain >= 2 ? '#86efac' : '#9ca3af';
  ctx.font = 'bold 12px Arial, sans-serif';
  ctx.fillText(`PASS CHAIN x${match.passChain}`, px + 10, y + h / 2 + 1);
  // Control strip.
  ctx.fillStyle = '#9ca3af';
  ctx.font = '12px Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('WASD Move · J Pass · K/Space Shoot · Shift Sprint · V Cam', VIEW_W - 26, y + h / 2);
  ctx.restore();
  return null;
}

export function drawGoalBanner(ctx, match) {
  if (match.bannerTimer <= 0) return;
  const alpha = Math.min(1, match.bannerTimer);
  ctx.save();
  ctx.globalAlpha = alpha;
  const w = 560;
  const h = 84;
  const x = (VIEW_W - w) / 2;
  const y = 150;
  ctx.fillStyle = match.bannerTeam === 0 ? 'rgba(229,57,53,0.94)' : 'rgba(21,101,192,0.94)';
  pill(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px Arial, sans-serif';
  ctx.fillText('GOAL!', VIEW_W / 2, y + 38);
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText(match.scorer, VIEW_W / 2, y + 68);
  ctx.restore();
}

// Full-time card: winner, possession, shots, passes, scorers, REMATCH.
// Centred and narrow enough that both goals and the pitch lines stay visible.
export function drawFulltimeCard(ctx, match) {
  const w = 520;
  const h = 300;
  const x = (VIEW_W - w) / 2;
  const y = 170;
  ctx.save();
  ctx.fillStyle = 'rgba(10,16,28,0.92)';
  pill(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd54f';
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText('FULL TIME', VIEW_W / 2, y + 42);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.fillText(match.winner, VIEW_W / 2, y + 76);
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.fillText(`CIN ${match.score[0]}  –  ${match.score[1]} COB`, VIEW_W / 2, y + 112);
  const s = match.stats;
  const possTotal = Math.max(1, s.possession[0] + s.possession[1]);
  const possH = Math.round((s.possession[0] / possTotal) * 100);
  ctx.font = '16px Arial, sans-serif';
  ctx.fillStyle = '#d1d5db';
  ctx.fillText(`Possession  ${possH}% – ${100 - possH}%`, VIEW_W / 2, y + 146);
  ctx.fillText(`Shots  ${s.shots[0]} – ${s.shots[1]}`, VIEW_W / 2, y + 172);
  ctx.fillText(`Passes  ${s.passes[0]} – ${s.passes[1]}`, VIEW_W / 2, y + 198);
  const scorers = s.goals.map((g) => `${g.scorer} ${g.minute}'`).join('   ·   ');
  ctx.font = '14px Arial, sans-serif';
  ctx.fillStyle = '#9ca3af';
  ctx.fillText(scorers || 'No goals', VIEW_W / 2, y + 226);
  // REMATCH button.
  const bw = 170;
  const bh = 40;
  const bx = VIEW_W / 2 - bw / 2;
  const by = y + h - 56;
  ctx.fillStyle = '#e53935';
  pill(ctx, bx, by, bw, bh, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px Arial, sans-serif';
  ctx.fillText('REMATCH', VIEW_W / 2, by + bh / 2 + 1);
  ctx.restore();
  return { x: bx, y: by, w: bw, h: bh };
}

export function drawPaused(ctx) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PAUSED — press P to resume', VIEW_W / 2, VIEW_H / 2);
  ctx.restore();
}

export function drawKickoffHint(ctx, match) {
  if (match.phase !== 'KICKOFF') return;
  ctx.save();
  ctx.fillStyle = 'rgba(13,21,34,0.85)';
  const w = 620;
  pill(ctx, (VIEW_W - w) / 2, 96, w, 34, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '16px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Alderwick Cup — pass with J, shoot with K, sprint with Shift', VIEW_W / 2, 118);
  ctx.restore();
}

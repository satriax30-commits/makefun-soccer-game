// crowd.js — the Alderwick Bowl crowd: four seeded stands of bobbing
// spectators, a Mexican wave that rolls around the bowl after a goal, and
// team-coloured confetti raining onto the pitch.
// Seeded at match start, so the same seed draws the same crowd every run.

import { PITCH_H, PITCH_W, TEAMS } from './teams.js';

export function makeCrowd(rng) {
  const fans = [];
  const perStand = 62;
  for (let s = 0; s < 4; s++) {
    for (let i = 0; i < perStand; i++) {
      const t = rng();
      let x = 0;
      let y = 0;
      if (s === 0) { x = 40 + t * (PITCH_W - 80); y = -78 + rng() * 58; }
      if (s === 1) { x = 40 + t * (PITCH_W - 80); y = PITCH_H + 20 + rng() * 58; }
      if (s === 2) { x = -78 + rng() * 58; y = 40 + t * (PITCH_H - 80); }
      if (s === 3) { x = PITCH_W + 20 + rng() * 58; y = 40 + t * (PITCH_H - 80); }
      const homeSide = s === 0 || s === 2;
      const palette = homeSide ? TEAMS[0].crowd : TEAMS[1].crowd;
      fans.push({
        x, y,
        color: palette[Math.floor(rng() * palette.length)],
        phase: rng() * Math.PI * 2,
        jump: 0,
        scarf: rng() < 0.22,
      });
    }
  }
  return {
    fans,
    waveAt: -1,
    waveSpeed: 620,
    confetti: [],
    roar: 0,
  };
}

// A goal sets the wave off from the stand behind the goal that conceded.
export function startWave(crowd, fromLeft) {
  crowd.waveAt = fromLeft ? -90 : PITCH_W + 90;
  crowd.roar = 1;
  crowd.confetti.length = 0;
}

export function spawnConfetti(crowd, rng, team, x, y) {
  const palette = TEAMS[team].crowd.concat(['#ffd54f', '#ffffff']);
  for (let i = 0; i < 130; i++) {
    crowd.confetti.push({
      x: x + (rng() - 0.5) * 420,
      y: y + (rng() - 0.5) * 120,
      z: 60 + rng() * 130,
      vx: (rng() - 0.5) * 60,
      vy: 26 + rng() * 50,
      vz: -(30 + rng() * 60),
      color: palette[Math.floor(rng() * palette.length)],
      size: 3 + rng() * 4,
      spin: rng() * Math.PI * 2,
    });
  }
}

export function stepCrowd(crowd, dt, timeSec) {
  if (crowd.waveAt >= -90 && crowd.waveAt <= PITCH_W + 90) {
    crowd.waveAt += crowd.waveSpeed * dt;
    if (crowd.waveAt > PITCH_W + 90) crowd.waveAt = -1;
  }
  crowd.roar = Math.max(0, crowd.roar - dt * 0.25);
  for (const f of crowd.fans) {
    const nearWave = crowd.waveAt >= 0 && Math.abs(f.x - crowd.waveAt) < 46;
    const excite = crowd.roar > 0.25 ? 1 : 0;
    f.jump = nearWave ? 1 : Math.max(0, f.jump - dt * 3);
    f.bob = Math.sin(timeSec * 2.2 + f.phase) * (1.5 + excite * 3);
  }
  for (const c of crowd.confetti) {
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.z += c.vz * dt;
    c.spin += dt * 5;
    if (c.z <= 0) { c.z = 0; c.vz = 0; c.vx *= 0.9; c.vy *= 0.9; }
  }
  crowd.confetti = crowd.confetti.filter((c) => c.z > 0 || Math.abs(c.vx) > 2);
}

// How high a fan is jumping right now (0 = seated, 1 = full leap).
export function fanLift(f) {
  return f.jump * 10 + (f.bob || 0);
}

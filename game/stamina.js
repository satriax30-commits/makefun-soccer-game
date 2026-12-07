// stamina.js — the stamina pool and the pass-chain reward.
// Sprinting and pressing burn it; jogging and standing off the ball refill it.
// A tired player runs slower and sprays shots wide. A crisp passing move
// refreshes the receiver and sharpens the next shot: shaping a move beats
// chasing the ball.

export function stepStamina(p, dt) {
  const drain = p.sprinting ? 22 : p.pressing ? 16 : 0;
  const regen = !p.sprinting && !p.pressing ? (p.hasBall ? 5 : 11) : 0;
  p.stamina = Math.max(0, Math.min(100, p.stamina + (regen - drain) * dt));
}

// Speed factor from stamina: full pace while fresh, down to 72% when gassed.
export function speedFactor(p) {
  if (p.stamina >= 30) return 1;
  return 0.72 + (p.stamina / 30) * 0.28;
}

// Shot spread in radians: fresh and in a good move it is tight; tired legs
// spray the ball. A long pass chain buys precision back.
export function shotSpread(p, passChain) {
  const tired = p.stamina < 35 ? (35 - p.stamina) * 0.007 : 0;
  const shape = Math.min(passChain, 4) * 0.012;
  return Math.max(0.025, 0.065 + tired - shape);
}

// A completed pass in a chain: the receiver gets fresh legs for the next move.
export function passChainBonus(receiver) {
  receiver.stamina = Math.min(100, receiver.stamina + 8);
}

export function staminaColor(v) {
  if (v >= 55) return '#34d399';
  if (v >= 30) return '#fbbf24';
  return '#f87171';
}

// match.js — the match state machine, the 90:00 clock, and the match stats.
// One real second is one match minute, so a full match runs 90 seconds:
// KICKOFF -> FIRST_HALF -> HALFTIME -> SECOND_HALF -> FULLTIME, with GOAL
// pauses and quick restarts for throw-ins, corners and goal kicks.

import { PITCH_H, PITCH_MID_Y, PITCH_W, TEAMS, kickoffSpots } from './teams.js';
import { makeBall } from './physics.js';

export const PHASES = ['KICKOFF', 'FIRST_HALF', 'HALFTIME', 'SECOND_HALF', 'GOAL', 'RESTART', 'FULLTIME'];

export function makeMatch() {
  return {
    phase: 'KICKOFF',
    stateTimer: 1.0,
    clockSec: 0,
    score: [0, 0],
    passChain: 0,
    chainTeam: -1,
    stats: {
      possession: [0, 0],
      shots: [0, 0],
      passes: [0, 0],
      goals: [],
    },
    banner: '',
    bannerTimer: 0,
    bannerTeam: 0,
    scorer: '',
    restart: null,
    winner: '',
    paused: false,
    half: 1,
  };
}

export function clockText(m) {
  const total = Math.floor(m.clockSec);
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function phaseChip(m) {
  if (m.phase === 'KICKOFF') return 'KICKOFF';
  if (m.phase === 'FIRST_HALF') return '1ST HALF';
  if (m.phase === 'HALFTIME') return 'HALF TIME';
  if (m.phase === 'SECOND_HALF') return '2ND HALF';
  if (m.phase === 'GOAL') return 'GOAL!';
  if (m.phase === 'FULLTIME') return 'FULL TIME';
  return 'PLAY';
}

// Kickoff spots, one per outfield slot: GK 5, DF #4 3, DF #5 4, MF #8 1,
// MF #7 2, ST 0. Every player gets their own spot on their own half.
function spotIndex(p) {
  if (p.role === 'GK') return 5;
  if (p.role === 'DF') return p.number === 4 ? 3 : 4;
  if (p.role === 'MF') return p.number === 8 ? 1 : 2;
  return 0;
}

// Put both teams on their kickoff spots and the ball on the centre spot.
// `kickingTeam` takes the kickoff; the other team sets up behind the ball.
export function resetKickoff(state, kickingTeam) {
  const spots = [kickoffSpots(0), kickoffSpots(1)];
  for (const p of state.players) {
    const s = spots[p.team][spotIndex(p)];
    p.x = s.x;
    p.y = s.y;
    p.vx = 0;
    p.vy = 0;
    p.diving = 0;
    p.pressTime = 0;
    p.pressBoostUntil = 0;
  }
  // The kickoff taker stands on the ball; the rest keep their shape.
  const taker = state.players.find((p) => p.team === kickingTeam && p.role === 'ST');
  if (taker) { taker.x = PITCH_W / 2 - TEAMS[kickingTeam].attackDir * 24; taker.y = PITCH_MID_Y; }
  state.ball = makeBall();
  state.ball.ownerId = taker ? taker.id : -1;
  state.ball.lastTouchTeam = kickingTeam;
  state.controlledId = taker ? taker.id : -1;
  state.passChain = 0;
  state.chainTeam = -1;
}

export function swapSides(state) {
  for (const t of TEAMS) t.attackDir = -t.attackDir;
  // Mirror every formation anchor with the swap: anchors are stored in
  // pitch coordinates, so without this the AI's home base (anchorX + ball
  // shift) would stay on the first-half side in the second half, and the
  // goalkeepers' anchors would point at the wrong end. The live keeper
  // logic itself already reads attackDir (see stepGoalkeeper), this keeps
  // the anchors consistent with it.
  for (const p of state.players) p.anchorX = PITCH_W - p.anchorX;
  state.half = 2;
}

// A goal has just been scored by `team` (0 home, 1 away).
export function registerGoal(state, team, scorerName) {
  state.score[team]++;
  const minute = Math.max(1, Math.floor(state.clockSec / 60));
  state.stats.goals.push({ team, minute, scorer: scorerName });
  state.banner = 'GOAL!';
  state.scorer = `${scorerName} ${minute}'`;
  state.bannerTeam = team;
  state.bannerTimer = 2.2;
  state.phase = 'GOAL';
  state.stateTimer = 2.2;
}

// Advance the clock and the phase machine one fixed step.
export function stepMatch(state, dt) {
  const m = state.match;
  if (m.bannerTimer > 0) m.bannerTimer = Math.max(0, m.bannerTimer - dt);
  if (m.phase === 'GOAL') {
    m.stateTimer = Math.max(0, m.stateTimer - dt);
    if (m.stateTimer === 0) {
      const conceding = 1 - m.bannerTeam;
      resetKickoff(state, conceding);
      m.phase = m.clockSec >= 45 * 60 ? 'SECOND_HALF' : 'FIRST_HALF';
    }
    return;
  }
  if (m.phase === 'KICKOFF') {
    m.stateTimer = Math.max(0, m.stateTimer - dt);
    if (m.stateTimer === 0) m.phase = m.half === 1 ? 'FIRST_HALF' : 'SECOND_HALF';
    return;
  }
  if (m.phase === 'HALFTIME') {
    m.stateTimer = Math.max(0, m.stateTimer - dt);
    if (m.stateTimer === 0) {
      swapSides(state);
      resetKickoff(state, 1);
      m.phase = 'SECOND_HALF';
    }
    return;
  }
  if (m.phase === 'RESTART') {
    m.stateTimer = Math.max(0, m.stateTimer - dt);
    if (m.stateTimer === 0) {
      m.phase = m.clockSec >= 45 * 60 ? 'SECOND_HALF' : 'FIRST_HALF';
      m.restart = null;
    }
    return;
  }
  if (m.phase === 'FIRST_HALF' || m.phase === 'SECOND_HALF') {
    m.clockSec += dt * 60;
    if (m.phase === 'FIRST_HALF' && m.clockSec >= 45 * 60) {
      m.clockSec = 45 * 60;
      m.phase = 'HALFTIME';
      m.stateTimer = 2.0;
    } else if (m.phase === 'SECOND_HALF' && m.clockSec >= 90 * 60) {
      m.clockSec = 90 * 60;
      m.phase = 'FULLTIME';
      m.winner = state.match.score[0] > state.match.score[1]
        ? 'CINDERVALE WIN!'
        : state.match.score[1] > state.match.score[0]
          ? 'COBALT WIN!'
          : 'IT ENDS LEVEL!';
    }
  }
}

// Quick restart after the ball leaves play: throw-in, corner or goal kick.
// The ball is placed, the nearest player of `team` takes it, play resumes.
export function startRestart(state, kind, team, x, y) {
  const m = state.match;
  m.restart = { kind, team, x, y };
  m.phase = 'RESTART';
  m.stateTimer = 0.8;
  state.ball.x = x;
  state.ball.y = y;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.ball.ownerId = -1;
  state.ball.trail.length = 0;
  const taker = nearestTo(state.players, team, x, y);
  if (taker) {
    taker.x = Math.max(20, Math.min(PITCH_W - 20, x - (team === 0 ? 14 : -14)));
    taker.y = Math.max(20, Math.min(PITCH_H - 20, y));
  }
}

export function nearestTo(players, team, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const p of players) {
    if (p.team !== team || p.role === 'GK') continue;
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

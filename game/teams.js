// teams.js — Alderwick Bowl: the two clubs, their kits, and the 6v6 2-2-1 shape.
// Everything here is original: invented club names, colours and players.

export const PITCH_W = 1080;
export const PITCH_H = 600;
export const PITCH_MID_Y = 300;
export const GOAL_HALF_W = 74;
export const CROSSBAR_Z = 38;
export const BALL_R = 7;
export const PLAYER_R = 13;

// The canvas is 1280x720; the pitch sits in the middle with stands around it.
export const VIEW_W = 1280;
export const VIEW_H = 720;

export const TEAMS = [
  {
    id: 0,
    short: 'CIN',
    name: 'Cindervale Athletic',
    shirt: '#e53935',
    shirtAlt: '#fff8e7',
    shorts: '#1f2937',
    socks: '#e53935',
    gkShirt: '#c6ff00',
    crowd: ['#e53935', '#fff8e7', '#b71c1c', '#ffcdd2'],
    attackDir: 1,
  },
  {
    id: 1,
    short: 'COB',
    name: 'Cobalt Harbour FC',
    shirt: '#1565c0',
    shirtAlt: '#4fc3f7',
    shorts: '#f8fafc',
    socks: '#1565c0',
    gkShirt: '#ffb300',
    crowd: ['#1565c0', '#4fc3f7', '#0d47a1', '#bbdefb'],
    attackDir: -1,
  },
];

// 2-2-1 shape, given as fractions of the pitch from the team's own goal.
// The goalkeeper anchors on the goal line; the shape mirrors with attackDir.
const SHAPE = [
  { role: 'GK', name: 'Halloway', number: 1, fx: 0.03, fy: 0.5 },
  { role: 'DF', name: 'Dunn', number: 4, fx: 0.22, fy: 0.28 },
  { role: 'DF', name: 'Ashford', number: 5, fx: 0.22, fy: 0.72 },
  { role: 'MF', name: 'Reyes', number: 8, fx: 0.45, fy: 0.3 },
  { role: 'MF', name: 'Okafor', number: 7, fx: 0.45, fy: 0.7 },
  { role: 'ST', name: 'Marlowe', number: 9, fx: 0.66, fy: 0.5 },
];

const AWAY_NAMES = [
  { role: 'GK', name: 'Sorren', number: 1 },
  { role: 'DF', name: 'Blythe', number: 4 },
  { role: 'DF', name: 'Anselm', number: 5 },
  { role: 'MF', name: 'Mercer', number: 8 },
  { role: 'MF', name: 'Kade', number: 7 },
  { role: 'ST', name: 'Voss', number: 9 },
];

// Build one player record. x/y are the formation anchor; the live position
// starts there and the AI steers the player away from it during play.
export function makePlayer(teamId, slot) {
  const team = TEAMS[teamId];
  const def = teamId === 0 ? SHAPE[slot] : { ...SHAPE[slot], ...AWAY_NAMES[slot] };
  const fromOwnGoal = def.fx;
  const ax = team.attackDir === 1
    ? fromOwnGoal * PITCH_W
    : PITCH_W - fromOwnGoal * PITCH_W;
  return {
    id: teamId * 10 + slot,
    team: teamId,
    role: def.role,
    name: def.name,
    number: def.number,
    anchorX: ax,
    anchorY: def.fy * PITCH_H,
    x: ax,
    y: def.fy * PITCH_H,
    vx: 0,
    vy: 0,
    facing: team.attackDir,
    stamina: 100,
    sprinting: false,
    pressing: false,
    stride: 0,
    pressTime: 0,
    pressBoostUntil: 0,
    diveVx: 0,
    diveVy: 0,
    diving: 0,
  };
}

export function makeRoster() {
  const players = [];
  for (let t = 0; t < 2; t++) {
    for (let s = 0; s < 6; s++) players.push(makePlayer(t, s));
  }
  return players;
}

// A player standing at the kickoff spot for their team.
export function kickoffSpots(teamId) {
  const dir = TEAMS[teamId].attackDir;
  const cx = PITCH_W / 2;
  return [
    { x: cx - dir * 26, y: PITCH_MID_Y },
    { x: cx - dir * 90, y: PITCH_MID_Y - 60 },
    { x: cx - dir * 90, y: PITCH_MID_Y + 60 },
    { x: cx - dir * 170, y: PITCH_MID_Y - 110 },
    { x: cx - dir * 170, y: PITCH_MID_Y + 110 },
    { x: cx - dir * 300, y: PITCH_MID_Y },
  ];
}

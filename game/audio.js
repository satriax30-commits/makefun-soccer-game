// audio.js — procedural Web Audio effects only: no audio files, no network.
// A kick thump, a crossbar clang, the referee's whistle, and a crowd swell
// built from filtered noise. The context starts on the first user gesture.

// A tiny seeded noise source, so even the audio buffers stay deterministic
// and no unseeded randomness ever touches game state.
let noiseSeed = 123456789;
function noiseSample() {
  noiseSeed = (noiseSeed * 1103515245 + 12345) & 0x7fffffff;
  return (noiseSeed / 0x7fffffff) * 2 - 1;
}

let ctx = null;
let crowdGain = null;
let crowdSrc = null;

function ensure() {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    return ctx;
  } catch {
    return null;
  }
}

export function unlockAudio() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume().catch(() => {});
}

function tone(freq, dur, type, vol, slideTo) {
  const c = ensure();
  if (!c) return;
  try {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, c.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
    g.gain.setValueAtTime(vol, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + dur + 0.02);
  } catch { /* audio is decoration; never break the game */ }
}

function noiseBurst(dur, vol, filterFreq) {
  const c = ensure();
  if (!c) return;
  try {
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = noiseSample() * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = filterFreq;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(c.destination);
    src.start();
  } catch { /* ignore */ }
}

export function sfxKick(power) {
  tone(150, 0.09, 'sine', 0.25 + power * 0.3, 60);
  noiseBurst(0.05, 0.12, 900);
}

export function sfxPost() {
  tone(620, 0.35, 'triangle', 0.22, 590);
  tone(930, 0.2, 'sine', 0.12, 900);
}

export function sfxWhistle(long) {
  const c = ensure();
  if (!c) return;
  tone(2350, long ? 0.7 : 0.25, 'square', 0.08);
  setTimeout(() => tone(2350, long ? 0.7 : 0.25, 'square', 0.08), long ? 750 : 300);
}

export function sfxCatch() {
  noiseBurst(0.08, 0.15, 1200);
}

// The crowd bed: looping filtered noise whose gain follows the roar level.
export function crowdSwell(level) {
  const c = ensure();
  if (!c) return;
  try {
    if (!crowdSrc) {
      const len = c.sampleRate * 2;
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = noiseSample();
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
      crowdSrc = c.createBufferSource();
      crowdSrc.buffer = buf;
      crowdSrc.loop = true;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 700;
      f.Q.value = 0.6;
      crowdGain = c.createGain();
      crowdGain.gain.value = 0;
      crowdSrc.connect(f).connect(crowdGain).connect(c.destination);
      crowdSrc.start();
    }
    if (crowdGain) crowdGain.gain.setTargetAtTime(0.02 + level * 0.16, c.currentTime, 0.4);
  } catch { /* ignore */ }
}

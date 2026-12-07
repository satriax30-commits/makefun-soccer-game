// input.js — keyboard and mouse: move, sprint, pass, charge a shot, press,
// switch camera, pause, restart. The mouse aims passes and shots; a held
// pass becomes a through-ball, a held shot becomes a rising lofted strike.

export function makeInput() {
  return {
    keys: new Set(),
    mouseX: 640,
    mouseY: 360,
    mouseDownLeft: false,
    mouseDownRight: false,
    passPressAt: 0,
    shootPressAt: 0,
    charging: false,
    charge: 0,
    // Callbacks the game wires up: pass(through), shoot(power), press(), etc.
    onPass: null,
    onShoot: null,
    onSecondMan: null,
    onCamera: null,
    onPause: null,
    onRestart: null,
    onAny: null,
  };
}

const PASS_KEYS = ['KeyJ', 'KeyZ'];
const SHOOT_KEYS = ['KeyK', 'Space'];
const PRESS_KEYS = ['KeyL', 'KeyE'];

export function attachInput(input, canvas) {
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    input.keys.add(e.code);
    if (input.onAny) input.onAny();
    if (PASS_KEYS.includes(e.code)) input.passPressAt = performance.now();
    if (SHOOT_KEYS.includes(e.code)) {
      input.shootPressAt = performance.now();
      input.charging = true;
      input.charge = 0;
    }
    if (PRESS_KEYS.includes(e.code) && input.onSecondMan) input.onSecondMan();
    if (e.code === 'KeyV' && input.onCamera) input.onCamera();
    if (e.code === 'KeyP' && input.onPause) input.onPause();
    if (e.code === 'KeyR' && input.onRestart) input.onRestart();
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    input.keys.delete(e.code);
    if (PASS_KEYS.includes(e.code) && input.onPass) {
      const held = performance.now() - input.passPressAt;
      input.onPass(held > 160);
    }
    if (SHOOT_KEYS.includes(e.code) && input.onShoot) {
      const held = performance.now() - input.shootPressAt;
      input.charging = false;
      input.onShoot(Math.min(1, held / 700), false);
    }
  });
  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    input.mouseX = ((e.clientX - r.left) / r.width) * 1280;
    input.mouseY = ((e.clientY - r.top) / r.height) * 720;
  });
  canvas.addEventListener('mousedown', (e) => {
    if (input.onAny) input.onAny();
    if (e.button === 0) { input.mouseDownLeft = true; input.passPressAt = performance.now(); }
    if (e.button === 2) {
      input.mouseDownRight = true;
      input.shootPressAt = performance.now();
      input.charging = true;
      input.charge = 0;
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0 && input.mouseDownLeft) {
      input.mouseDownLeft = false;
      if (input.onPass) input.onPass(performance.now() - input.passPressAt > 160);
    }
    if (e.button === 2 && input.mouseDownRight) {
      input.mouseDownRight = false;
      if (input.onShoot) {
        input.charging = false;
        input.onShoot(Math.min(1, (performance.now() - input.shootPressAt) / 700), true);
      }
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}

// The move vector from WASD / arrows, normalised.
export function moveVector(input) {
  let x = 0;
  let y = 0;
  if (input.keys.has('KeyA') || input.keys.has('ArrowLeft')) x -= 1;
  if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) x += 1;
  if (input.keys.has('KeyW') || input.keys.has('ArrowUp')) y -= 1;
  if (input.keys.has('KeyS') || input.keys.has('ArrowDown')) y += 1;
  if (x !== 0 && y !== 0) { x *= 0.7071; y *= 0.7071; }
  return { x, y };
}

export function sprintHeld(input) {
  return input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
}

// Charge builds while the shoot key is held; the game reads it every frame.
export function updateCharge(input, dt) {
  if (input.charging) input.charge = Math.min(1, input.charge + dt / 0.7);
}

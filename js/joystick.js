// Joystick táctil: devuelve un vector { x, y } que se actualiza mientras se arrastra
export function initJoystick() {
  const pad = document.getElementById('touch-joy');
  const knob = document.getElementById('joy-knob');
  const input = { x: 0, y: 0 };
  pad.hidden = !('ontouchstart' in window || navigator.maxTouchPoints > 0);

  let pid = null;
  let cx = 0;
  let cy = 0;
  const maxR = 32;

  pad.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    pid = e.pointerId;
    const rect = pad.getBoundingClientRect();
    cx = rect.left + rect.width / 2;
    cy = rect.top + rect.height / 2;
    pad.setPointerCapture(pid);
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pid) return;
    e.stopPropagation();
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > maxR) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    input.x = dx / maxR;
    input.y = -dy / maxR; // arriba = +1 adelante
  });
  const end = (e) => {
    if (e.pointerId !== pid) return;
    pid = null;
    knob.style.transform = 'translate(-50%, -50%)';
    input.x = 0;
    input.y = 0;
  };
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);

  return input;
}

// The boards have separate vertical origins on the page but share one orbit.
// Positive angles bring the left end closer. Only the viewing direction changes.
const LIMIT = 0.3;
// Milliseconds a turn takes to die down once it is let go, here and enlarged.
export const COAST = 115;
export const shelf = { angle: 0, cos: 1, sin: 0 };
let velocity = 0, released = 0;

export function stopShelf() {
  velocity = 0;
}

function turn(angle) {
  shelf.angle = Math.max(-LIMIT, Math.min(LIMIT, angle));
  if (shelf.angle !== angle) velocity = 0;
  shelf.cos = Math.cos(shelf.angle);
  shelf.sin = Math.sin(shelf.angle);
  const style = document.querySelector('.page').style;
  style.setProperty('--orbit', `${shelf.angle}rad`);
  style.setProperty('--end', shelf.angle > 0 ? -1 : 1);
}

// Run before any camera draws, so the wood and every WebGL pass move together.
export function coast(now, reduce) {
  if (reduce) velocity = 0;
  if (!velocity || now <= released) return;
  const decay = Math.exp(-(now - released) / COAST);
  released = now;
  turn(shelf.angle + velocity * COAST * (1 - decay));
  velocity *= decay;
  if (Math.abs(velocity) < 0.000008) velocity = 0;
}

export function bindShelf(page, open, reducedMotion) {
  const controls = 'a, button, input, select, textarea, [contenteditable]';
  let press, dragged = false;
  page.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest(controls)) return;
    velocity = 0;
    dragged = false;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, speed: 0 };
  });
  // Leave taps and vertical swipes to the browser. Once a drag starts, keep
  // receiving it across cards and beyond the edge of the page.
  window.addEventListener('pointermove', (e) => {
    if (press?.id !== e.pointerId) return;
    const dx = e.clientX - press.x;
    if (!dragged) {
      const dy = e.clientY - press.y;
      if (Math.hypot(dx, dy) < 6) return;
      dragged = true;
      if (Math.abs(dy) > Math.abs(dx)) {
        press = null;
        return;
      }
      page.setPointerCapture(e.pointerId);
    }
    const delta = dx / Math.min(1000, page.clientWidth);
    const speed = delta / Math.max(8, e.timeStamp - press.time);
    press.speed = 0.5 * (press.speed + speed);
    press.time = e.timeStamp;
    press.x = e.clientX;
    turn(shelf.angle + delta);
  });
  function finish(e) {
    if (press?.id !== e.pointerId) return;
    if (e.type === 'pointerup' && dragged && !reducedMotion() && e.timeStamp - press.time < 80) {
      velocity = Math.max(-0.001, Math.min(0.001, press.speed));
      released = performance.now();
    }
    press = null;
  }
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  // A touch starts with implicit capture on its target. Transferring that
  // capture to the page also bubbles a loss event from the original target.
  page.addEventListener('lostpointercapture', (e) => {
    if (e.target === page) finish(e);
  });
  page.addEventListener('click', (e) => {
    if (e.target.closest(controls) || (dragged && e.detail)) return;
    velocity = 0;
    open(e);
  });
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey ||
        e.target.closest(controls + ', dialog, .time') || document.querySelector('.viewer[open]')) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    velocity = 0;
    turn(shelf.angle + (e.key === 'ArrowLeft' ? -0.075 : 0.075));
  });
}

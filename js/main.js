// Turns each still on the page into an interactive 3D diorama and runs the
// enlarged viewer. Without WebGL (or JavaScript) the stills stay in place.

import { DioramaStage, supportsWebGL, reducedMotion } from './stage.js';
import { WORLDS, loadWorld, loadSharpLight } from './worlds.js';

const worlds = [];
const viewer = document.querySelector('.viewer');
const viewerStage = viewer?.querySelector('.viewer__stage');
let current = -1;
let animating = false;

function boot() {
  if (!supportsWebGL() || !viewer) return;
  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const world = worlds.find((w) => w.host === entry.target);
      if (!world) continue;
      world.onScreen = entry.isIntersecting;
      if (entry.isIntersecting) wake(world);
      if (world.stage && current !== world.index) world.stage.setVisible(entry.isIntersecting);
    }
  }, { rootMargin: '240px 0px' });

  document.querySelectorAll('.world[data-world]').forEach((el) => {
    const host = el.querySelector('.diorama');
    if (!WORLDS[el.dataset.world] || !host) return;
    worlds.push({
      index: worlds.length,
      slug: el.dataset.world,
      el,
      host,
      stage: null,
      title: el.querySelector('h2').textContent,
      caption: el.querySelector('.world__caption p').textContent,
      href: el.querySelector('.project-link').href,
    });
    visibility.observe(host);
  });
  if (!worlds.length) return;
  // Handy for poking at the dioramas from the browser console.
  window.__tinyWorlds = worlds;

  viewer.querySelector('[data-viewer-close]').addEventListener('click', () => closeViewer());
  viewer.querySelector('[data-viewer-prev]').addEventListener('click', () => step(-1));
  viewer.querySelector('[data-viewer-next]').addEventListener('click', () => step(1));
  viewer.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeViewer();
  });
  viewer.addEventListener('keydown', (event) => {
    if (current < 0) return;
    const keys = { ArrowLeft: [-0.35, 0], ArrowRight: [0.35, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] };
    const move = keys[event.key];
    if (move) {
      event.preventDefault();
      worlds[current].stage.nudge(...move);
    }
  });
}

/** Load a world the first time it comes near the screen. */
function wake(world) {
  world.ready ??= loadWorld(world.slug).then((assets) => {
    world.stage = new DioramaStage({ world: WORLDS[world.slug], assets });
    bring(world);
    return world;
  }).catch((error) => {
    console.error('Could not build diorama', world.slug, error);
    return null;
  });
  return world.ready;
}

function bring(world) {
  const { el, host, stage } = world;
  host.setAttribute('role', 'button');
  host.tabIndex = 0;
  host.setAttribute('aria-label', `${world.title} diorama. Drag or use the arrow keys to turn it; press Enter to take a closer look.`);
  host.append(stage.canvas);
  stage.attach(host, 'card');
  stage.setVisible(world.onScreen ?? true);
  stage.setSuspended(current >= 0);
  stage.draw();
  // Reveal the canvas once its first frame is on screen.
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-3d')));
  document.documentElement.classList.add('has-3d');
  // If the GPU drops the context, fall back to the still.
  stage.canvas.addEventListener('webglcontextlost', () => el.classList.remove('is-3d'));

  host.addEventListener('click', (event) => {
    if (stage.consumeDrag()) {
      event.preventDefault();
      return;
    }
    openViewer(world.index);
  });
  host.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openViewer(world.index);
      return;
    }
    const turn = { ArrowLeft: -0.35, ArrowRight: 0.35 }[event.key];
    if (turn) {
      event.preventDefault();
      stage.nudge(turn);
    }
  });
}

/** The enlarged view gets a sharper texture where the screen can show it. */
function sharpen(world) {
  const pixels = Math.min(window.innerWidth, window.innerHeight) * Math.min(window.devicePixelRatio || 1, 2);
  if (world.sharp || pixels < 1000 || navigator.connection?.saveData) return;
  world.sharp = true;
  loadSharpLight(world.slug).then((image) => world.stage.setLight(image), () => { world.sharp = false; });
}

function fillViewer(world) {
  viewer.querySelector('#viewer-title').textContent = world.title;
  viewer.querySelector('.viewer__caption').textContent = world.caption;
  const link = viewer.querySelector('.viewer__link');
  link.href = world.href;
  link.querySelector('.visually-hidden').textContent = `: ${world.title} on GitHub`;
  viewer.querySelector('.viewer__count').textContent = `${world.index + 1} / ${worlds.length}`;
}

function moveInto(world, host, mode) {
  host.append(world.stage.canvas);
  world.stage.attach(host, mode);
  world.stage.setVisible(true);
  world.stage.draw();
}

// Animate the canvas from one on-screen rectangle to where it is now.
function flip(canvas, from, { reverse = false, duration = 460 } = {}) {
  const to = canvas.getBoundingClientRect();
  if (reducedMotion() || !from.width || !to.width) return Promise.resolve();
  const scale = from.height / to.height;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const start = { transform: `translate(${dx}px, ${dy}px) scale(${scale})` };
  const end = { transform: 'none' };
  const animation = canvas.animate(reverse ? [end, start] : [start, end], {
    duration,
    easing: reverse ? 'cubic-bezier(.45,0,.55,1)' : 'cubic-bezier(.2,.9,.25,1.12)',
    fill: reverse ? 'forwards' : 'none',
  });
  return animation.finished.then(() => animation, () => animation);
}

async function openViewer(index) {
  if (animating || current >= 0) return;
  animating = true;
  const world = worlds[index];
  const from = world.stage.canvas.getBoundingClientRect();
  current = index;
  fillViewer(world);
  worlds.forEach((w) => w.stage?.setSuspended(w !== world));
  document.documentElement.classList.add('viewer-open');
  viewer.showModal();
  viewer.classList.add('is-open');
  moveInto(world, viewerStage, 'viewer');
  world.stage.poke(1.4);
  sharpen(world);
  await flip(world.stage.canvas, from);
  animating = false;
}

async function closeViewer() {
  if (animating || current < 0) return;
  animating = true;
  const world = worlds[current];
  const to = world.host.getBoundingClientRect();
  viewer.classList.remove('is-open');
  const animation = await flip(world.stage.canvas, to, { reverse: true, duration: 360 });
  viewer.close();
  document.documentElement.classList.remove('viewer-open');
  moveInto(world, world.host, 'card');
  animation?.cancel?.();
  worlds.forEach((w) => {
    w.stage?.setSuspended(false);
    w.stage?.setVisible(w.onScreen ?? true);
  });
  world.stage.poke(0.9);
  current = -1;
  animating = false;
  world.host.focus({ preventScroll: true });
}

async function step(direction) {
  if (animating || current < 0) return;
  animating = true;
  const from = worlds[current];
  const next = worlds[(current + direction + worlds.length) % worlds.length];
  const ready = await wake(next);
  animating = false;
  if (!ready || current < 0) return;
  moveInto(from, from.host, 'card');
  from.stage.setSuspended(true);
  current = next.index;
  next.stage.setSuspended(false);
  fillViewer(next);
  moveInto(next, viewerStage, 'viewer');
  next.stage.poke(1.2);
  sharpen(next);
}

boot();

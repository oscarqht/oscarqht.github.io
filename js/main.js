// Turns each still on the page into an interactive 3D diorama and runs the
// enlarged viewer. Without WebGL (or JavaScript) the stills stay in place.

import { DioramaStage, shelfSpot, supportsWebGL, reducedMotion } from './stage.js';
import { WORLDS, loadWorld, loadSharpPaint } from './worlds.js';
import { Room } from './room.js';
import { prepareLeaves } from './sunlight.js';
import { TimePanel } from './time-panel.js';
import { bindShelf, stopShelf } from './shelf.js';

const worlds = [];
const viewer = document.querySelector('.viewer');
const viewerStage = viewer?.querySelector('.viewer__stage');
let current = -1;
let animating = false;
let opened = -1; // the world the viewer was opened on
let shelfLight, viewerLight, timePanel, lighting;
let leaving = false; // history.back() has been asked to close the viewer
let resync = false; // the address changed while the viewer was moving

function boot() {
  if (!supportsWebGL() || !viewer) return;
  // Start fetching ahead of a scroll, but only animate canvases that can
  // reach the viewport (including the treetops above each card).
  const nearby = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const world = worlds.find((w) => w.host === entry.target);
      world.near = entry.isIntersecting;
    }
    if (shelfLight) shelfLight.dirty = true;
    loadNearby();
  }, { rootMargin: '240px 0px' });
  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const world = worlds.find((w) => w.host === entry.target);
      if (!world) continue;
      world.onScreen = entry.isIntersecting;
      if (world.stage && current !== world.index) world.stage.setVisible(entry.isIntersecting);
    }
  }, { rootMargin: '96px 0px 192px' });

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
    nearby.observe(host);
    visibility.observe(host);
  });
  if (!worlds.length) return;
  // Handy for poking at the dioramas from the browser console.
  window.__tinyWorlds = worlds;
  document.documentElement.classList.add('has-3d');
  document.querySelector('.lede span').hidden = false;
  bindShelf(document.querySelector('.page'), pickWorld, reducedMotion);

  timePanel = new TimePanel(document.body);
  shelfLight = lightUp({ parent: worlds[0].host, worlds });
  lighting = prepareLeaves();
  if (shelfLight) {
    document.documentElement.classList.add('has-light');
    shelfLight.canvas.addEventListener('webglcontextlost', () => document.documentElement.classList.remove('has-light'));
  }

  viewer.querySelector('[data-viewer-close]').addEventListener('click', () => closeViewer());
  viewer.querySelector('[data-viewer-prev]').addEventListener('click', () => step(-1));
  viewer.querySelector('[data-viewer-next]').addEventListener('click', () => step(1));
  viewer.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!timePanel.close()) closeViewer();
  });
  viewer.addEventListener('keydown', (event) => {
    if (current < 0 || animating || timePanel.root.contains(event.target)) return;
    const keys = { ArrowLeft: [-0.35, 0], ArrowRight: [0.35, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] };
    const move = keys[event.key];
    if (move) {
      event.preventDefault();
      worlds[current].stage.nudge(...move);
    }
  });
  // Back and Forward open, switch or close the viewer, and a shared link
  // opens straight on its model.
  window.addEventListener('popstate', () => {
    leaving = false;
    follow();
  });
  follow();
}

// The open model is in the address as ?world=<slug>, so it can be shared and
// the browser's Back closes it. Other parameters and the hash are left alone.
function linkedSlug() {
  return new URLSearchParams(location.search).get('world');
}

function address(slug) {
  const url = new URL(location.href);
  if (slug) url.searchParams.set('world', slug);
  else url.searchParams.delete('world');
  return url.href;
}

/** Open, switch or close the viewer to match the address. */
async function follow() {
  if (animating) {
    resync = true;
    return;
  }
  const slug = linkedSlug();
  const world = worlds.find((w) => w.slug === slug);
  if (!world) {
    if (slug !== null) history.replaceState(history.state, '', address(null));
    if (current >= 0) closeViewer({ fromHistory: true });
    return;
  }
  if (current === world.index) return;
  if (!world.stage) {
    // Wait for the model, however slow the network. It may have been closed,
    // or another one opened, by the time it is ready.
    if (await wake(world)) follow();
    else if (linkedSlug() === slug && current < 0) history.replaceState(history.state, '', address(null));
    return;
  }
  if (current >= 0) show(world);
  else openViewer(world.index, { fromHistory: true });
}

/** Let anything that came in through the address while the viewer moved catch up. */
function settle() {
  animating = false;
  if (resync) {
    resync = false;
    follow();
  }
}

function inView(el) {
  const { top, height } = el.getBoundingClientRect(), middle = top + height / 2;
  return middle >= 0 && middle <= window.innerHeight;
}

/** The light on the wall and the wood. The models get by without it. */
function lightUp(options) {
  try {
    return new Room(options);
  } catch (error) {
    console.error('Could not light the room', error);
    return null;
  }
}

// Don't decode every set of textures at once. An explicit viewer request
// can still go straight to wake(), ahead of the remaining cards.
let loading = 0;
function loadNearby() {
  if (current >= 0) return;
  for (const world of worlds) {
    if (loading >= 2) break;
    if (!world.near || world.ready) continue;
    loading++;
    wake(world).finally(() => {
      loading--;
      loadNearby();
    });
  }
}

/** Load a world the first time it comes near the screen. */
function wake(world) {
  world.ready ??= Promise.all([loadWorld(world.slug), lighting]).then(async ([assets]) => {
    const stage = new DioramaStage({ world: WORLDS[world.slug], assets });
    await stage.warm();
    world.stage = stage;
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
  host.setAttribute('aria-label', `${world.title} diorama. Left and right arrows turn all shelves. Press Enter to open this model.`);
  host.setAttribute('aria-haspopup', 'dialog');
  putOnShelf(world);
  stage.setVisible(world.onScreen ?? true);
  stage.setSuspended(current >= 0);
  // Visible cards get their first draw in the shared animation loop.
  if (!stage.visible && !stage.suspended) stage.draw();
  // Reveal the canvas once its first frame is on screen.
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-3d')));
  // If the GPU drops the context, fall back to the still.
  stage.canvas.addEventListener('webglcontextlost', () => el.classList.remove('is-3d'));

  host.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openViewer(world.index);
    }
  });
}

function pickWorld(event) {
  const { clientX: x, clientY: y } = event;
  const cards = worlds.filter((w) => w.stage?.visible && w.el.classList.contains('is-3d'));
  // Assistive clicks target the button directly. Allow taps in small gaps
  // (water, grass or the open sky between two towers) near a model's centre.
  const hit = event.detail === 0 ? worlds.find((w) => w.host.contains(event.target) && w.stage)
    : cards.find((w) => w.stage.hit(x, y)) ?? cards.find(({ host }) => {
      const spot = shelfSpot(host);
      return Math.hypot(x - spot.x, y - spot.y) < 1.65 * spot.unit;
    });
  if (hit) openViewer(hit.index);
}

/** The enlarged view gets a sharper texture where the screen can show it. */
function sharpen(world) {
  const pixels = Math.min(window.innerWidth, window.innerHeight) * Math.min(window.devicePixelRatio || 1, 2);
  if (world.sharp || pixels < 1000 || navigator.connection?.saveData) return;
  world.sharp = true;
  loadSharpPaint(world.slug).then((image) => world.stage.setPaint(image), () => { world.sharp = false; });
}

function fillViewer(world) {
  viewer.querySelector('#viewer-title').textContent = world.title;
  viewer.querySelector('.viewer__caption').textContent = world.caption;
  const link = viewer.querySelector('.viewer__link');
  link.href = world.href;
  link.querySelector('.visually-hidden').textContent = `: ${world.title} on GitHub`;
  viewer.querySelector('.viewer__count').textContent = `${world.index + 1} / ${worlds.length}`;
}

function putOnShelf(world) {
  world.el.classList.remove('is-away');
  world.host.append(world.stage.canvas);
  world.stage.attach(world.host, 'card', [worlds[world.index - 1]?.host, worlds[world.index + 1]?.host]);
}

function putInViewer(world) {
  world.el.classList.add('is-away');
  viewerStage.append(world.stage.canvas);
  world.stage.attach(viewerStage, 'viewer');
  world.stage.setVisible(true);
}

// Fly the model between its spot on the shelf and where it is in the viewer.
function flip({ stage, host }, { reverse = false, duration = 460 } = {}) {
  const { canvas } = stage;
  const from = shelfSpot(host), to = stage.spot();
  if (reducedMotion() || !from.unit || !to.unit) return Promise.resolve();
  const box = canvas.getBoundingClientRect();
  const transformOrigin = `${to.x - box.left}px ${to.y - box.top}px`;
  const start = { transformOrigin, transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.unit / to.unit})` };
  const end = { transformOrigin, transform: 'none' };
  const animation = canvas.animate(reverse ? [end, start] : [start, end], {
    duration,
    easing: reverse ? 'cubic-bezier(.45,0,.55,1)' : 'cubic-bezier(.2,.9,.25,1)',
    fill: reverse ? 'forwards' : 'none',
  });
  if (reverse) stage.returnToShelf(animation);
  return animation.finished.then(() => animation, () => animation);
}

async function openViewer(index, { fromHistory = false } = {}) {
  if (animating || leaving || current >= 0) return;
  stopShelf();
  animating = true;
  const world = worlds[index];
  if (!fromHistory) history.pushState({ tinyWorld: world.slug }, '', address(world.slug));
  // A shared link or Forward may find the shelf out of sight. Don't fly in
  // from off screen, and bring the shelf into view when closing.
  const fly = !fromHistory || inView(world.host);
  current = index;
  opened = fly ? index : -1;
  fillViewer(world);
  worlds.forEach((w) => w.stage?.setSuspended(w !== world));
  // Hiding the page's scrollbar must not make the shelves behind any wider.
  document.documentElement.style.setProperty('--scrollbar', `${window.innerWidth - document.documentElement.clientWidth}px`);
  document.documentElement.classList.add('viewer-open');
  viewer.showModal();
  viewer.classList.add('is-open');
  viewer.append(timePanel.root);
  putInViewer(world);
  viewerLight ??= lightUp({ parent: viewer.querySelector('.viewer__backdrop'), worlds, viewer: true });
  viewerLight?.setSuspended(false);
  // The shelf stays lit behind, without the model that has just left it.
  shelfLight?.draw();
  shelfLight?.setSuspended(true);
  sharpen(world);
  if (fly) await flip(world);
  settle();
}

async function closeViewer({ fromHistory = false } = {}) {
  if (animating || leaving || current < 0) return;
  if (!fromHistory) {
    // Opened on this page: step back to the shelf's address, and popstate
    // closes the viewer. Opened from a shared link: stay on the site.
    if (history.state?.tinyWorld) {
      leaving = true;
      history.back();
      return;
    }
    history.replaceState(history.state, '', address(null));
  }
  animating = true;
  const world = worlds[current];
  timePanel.close();
  // The page is still where it was. Only move it if the last model looked at is
  // another one, out of sight from there.
  if (current !== opened && !inView(world.host)) world.host.scrollIntoView({ block: 'center', behavior: 'instant' });
  // The hour may have changed since the shelf was last drawn.
  for (const other of worlds) {
    if (other !== world && other.onScreen && other.stage?.needsDraw) other.stage.draw();
  }
  shelfLight?.draw();
  viewer.classList.remove('is-open');
  world.el.classList.remove('is-away');
  const animation = await flip(world, { reverse: true, duration: 360 });
  viewer.close();
  document.documentElement.classList.remove('viewer-open');
  document.body.append(timePanel.root);
  putOnShelf(world);
  world.stage.draw();
  viewerLight?.setSuspended(true);
  shelfLight?.setSuspended(false);
  shelfLight?.draw();
  animation?.cancel?.();
  worlds.forEach((w) => {
    w.stage?.setSuspended(false);
    w.stage?.setVisible(w.onScreen ?? true);
  });
  current = -1;
  loadNearby();
  world.host.focus({ preventScroll: true });
  settle();
}

async function step(direction) {
  if (animating || leaving || current < 0) return;
  animating = true;
  const next = worlds[(current + direction + worlds.length) % worlds.length];
  // Back pressed while the next model loaded wins: follow() catches up.
  if (await wake(next) && !resync) {
    show(next);
    // The address follows along, but Back still goes straight to the shelf.
    history.replaceState(history.state, '', address(next.slug));
  }
  settle();
}

function show(next) {
  const from = worlds[current];
  putOnShelf(from);
  if (from.onScreen) from.stage.draw();
  from.stage.setSuspended(true);
  current = next.index;
  next.stage.setSuspended(false);
  fillViewer(next);
  putInViewer(next);
  sharpen(next);
}

boot();

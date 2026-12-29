// One interactive diorama: a model on its own canvas in live sun or moonlight,
// water that refracts, focuses and mirrors it, drag-to-turn controls and a
// springy jelly body.

import {
  CAUSTIC_SIZE, THREE, boltCloud, castMaterial, causticMaterial, clayMaterial, fallGeometry, fallMaterial, nearestMaterial, sharedUniforms, shieldGeometry, shieldMaterial, spriteCloud, waterGeometry, waterMaterial,
} from './materials.js';
import { light as daylight } from './daylight.js';
import { ShadeMap } from './sunlight.js';

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
export const reducedMotion = () => motionQuery.matches;

export function supportsWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGL2RenderingContext && canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

// In the enlarged view every diorama is framed against the same outline (a
// 4 x 4 base plus the tallest scenery), so all of them appear at the same scale.
const FRAME_POINTS = (() => {
  const rings = [[0, 2.8], [1.2, 2.8], [2.7, 2.55], [3.35, 2.3], [3.95, 1.35]];
  const points = [];
  for (const [y, r] of rings) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
  }
  return points;
})();

let viewerFit;
const LAYOUTS = {
  card: { maxDpr: 2 },
  // foot: share of the canvas height left below the base for its shadow.
  viewer: { fov: 22, pitch: 0.55, foot: 0.09, head: 0.05, side: 0.04, maxDpr: 2, zoom: [0.8, 2.4], pitchRange: [0.16, 1.15] },
};

// All models on a shelf are seen by one camera, each through its own window.
// styles.css says where the camera is and where each model stands, because it
// draws the shelf and the shadows from the same numbers.
export function placeOn(host) {
  const css = getComputedStyle(host);
  const place = {};
  for (const name of ['x', 'z', 'span', 'half', 'away', 'aim', 'tilt']) place[name] = parseFloat(css.getPropertyValue(`--${name}`));
  place.unit = host.clientWidth / place.span;
  return place;
}

// Height of the point that stays put while a model flies to or from the viewer.
const MIDDLE = 1.2;

/** Where a model's middle appears on the shelf, and the size of one unit there. */
export function shelfSpot(host) {
  const { x, z, away, aim, tilt, unit } = placeOn(host);
  const box = host.getBoundingClientRect();
  const y = MIDDLE - aim;
  const near = away / (away - y * Math.sin(tilt) - z * Math.cos(tilt));
  return {
    x: box.left + box.width / 2 + x * unit * (near - 1),
    y: box.top + box.height / 2 - (y * Math.cos(tilt) - z * Math.sin(tilt)) * unit * near,
    unit: unit * near,
  };
}

const clamp = THREE.MathUtils.clamp;
const stages = new Set();
/** Drawings around the models, brought up to date after them (room.js). */
export const surroundings = new Set();
let rafId = 0;

// On slower devices, draw fewer pixels rather than fewer frames.
const pace = { last: 0, drawn: 0, slow: 0, fast: 0, scale: 1 };

motionQuery.addEventListener('change', () => {
  pace.scale = 1;
  pace.slow = pace.fast = 0;
  for (const stage of stages) stage.dirty = true;
  for (const room of surroundings) room.dirty = true;
});

function keepPace(now) {
  const gap = now - pace.last;
  pace.last = now;
  if (reducedMotion() || gap > 250 || now - pace.drawn > 120) return;
  pace.slow = Math.max(0, pace.slow + (gap > 30 ? 1 : -0.6));
  // Recover a step after several seconds of headroom. A brief stall when
  // loading a new model shouldn't leave the entire page blurry.
  pace.fast = gap < 22 ? Math.min(4000, pace.fast + gap) : Math.max(0, pace.fast - 250);
  if (pace.slow >= 30 && pace.scale > 0.55) pace.scale *= 0.8;
  else if (pace.fast >= 4000 && pace.scale < 1) pace.scale = Math.min(1, pace.scale / 0.8);
  else return;
  pace.slow = pace.fast = 0;
  for (const stage of stages) if (stage.visible && !stage.suspended) stage.resize();
}

export const sharpness = () => pace.scale;

let lastIdleFrame = 0;
function tick(now) {
  rafId = requestAnimationFrame(tick);
  // Keep resting cards in sync so they don't take turns redrawing the room.
  const idleFrame = now - lastIdleFrame >= 32;
  if (idleFrame) lastIdleFrame = now;
  let drew = false;
  for (const stage of stages) if (stage.frame(now, idleFrame)) drew = true;
  for (const around of surroundings) if (around.frame(now, drew)) drew = true;
  if (drew) pace.drawn = now;
  keepPace(now);
}

function textureFrom(image, { srgb = true, mips = true, renderer }) {
  const t = new THREE.Texture(image);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.flipY = false;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.anisotropy = mips ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  t.needsUpdate = true;
  return t;
}

export class DioramaStage {
  constructor({ world, assets }) {
    this.world = world;
    this.restYaw = world.yaw ?? -0.62;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'diorama__canvas';
    this.canvas.setAttribute('aria-hidden', 'true');

    const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    this.renderer = renderer;
    this.camera = new THREE.PerspectiveCamera(20, 1, 0.5, 60);
    this.target = new THREE.Vector3();
    this.place = { x: 0, z: 0 };
    this.turn = 0;
    this.build(assets);

    // Motion state
    this.yaw = this.restYaw;
    this.yawVel = 0;
    this.prevVel = 0;
    this.lean = 0;
    this.leanVel = 0;
    this.twist = 0;
    this.twistVel = 0;
    this.nod = 0;
    this.nodVel = 0;
    this.squash = 0;
    this.squashVel = 0;
    this.squashTarget = 0;
    this.press = 0;
    this.pressVel = 0;
    this.pressTarget = 0;
    this.pressAt = new THREE.Vector3(0, 9, 0);
    this.pressDir = new THREE.Vector3(0, -1, 0);
    this.swayPhase = 0;
    this.idleMix = 0;
    this.pitch = LAYOUTS.viewer.pitch;
    this.prevPitch = this.pitch;
    this.pitchTarget = this.pitch;
    this.zoom = 1;
    this.zoomEased = 1;
    this.lastTouch = -Infinity;
    this.lastT = 0;
    this.dirty = true;
    this.visible = true;
    this.suspended = false;
    this.pointers = new Map();
    this.dragging = false;
    this.dragged = false;

    this.mode = 'card';
    this.width = 0;
    this.height = 0;
    this.fitDistance = 20;
    this.fitTargetY = 1.5;
  }

  /* ---------- Scene ---------- */

  build({ parts, paint, sky, lamps, surface }) {
    const { world, renderer } = this;
    // Without water, the pool is an empty one far above the model.
    const [x0, x1, y0, y1, bed, level] = world.water ?? [0, 0, 0, 0, 98, 99];
    this.shade = new ShadeMap(renderer);
    const shared = this.shared = { ...sharedUniforms(), ...this.shade.uniforms };
    shared.uPool.value.set(x0, x1, -y1, -y0);
    shared.uDepths.value.set(bed, level);
    shared.uRings.value = Array.from({ length: 8 }, (_, i) => new THREE.Vector4(...(world.rings?.[i] ?? [0, 0, 0, 0])));
    this.at = shared.uAt.value; // its place on the shelf, kept while it is away in the viewer
    this.paint = textureFrom(paint, { renderer });

    // The clay is drawn four times: as the sun sees it, mirrored, as seen
    // through the water, and on screen. Water and glows only exist on screen.
    this.solid = new THREE.Scene();
    this.live = new THREE.Scene();
    this.spin = new THREE.Group();
    this.liveSpin = new THREE.Group();
    this.solid.add(this.spin);
    this.live.add(this.liveSpin);

    this.clay = clayMaterial(shared, { paint: this.paint, sky: textureFrom(sky, { renderer }), lamps: textureFrom(lamps, { renderer }) });
    this.cast = castMaterial(shared, this.shade);
    this.nearest = nearestMaterial(shared);
    this.parts = {};
    for (const [name, geometry] of Object.entries(parts)) {
      const mesh = new THREE.Mesh(geometry, this.clay);
      mesh.frustumCulled = false;
      this.parts[name] = { mesh, pivot: world.pivots?.[name] };
      this.spin.add(mesh);
    }
    for (const part of Object.values(this.parts)) {
      part.mesh.matrixAutoUpdate = false;
    }
    // Subdivision adds vertices for the shader but leaves the unbent surface
    // used by the raycaster unchanged. Pick against the original triangles.
    this.pick = new THREE.Mesh(this.parts.static.mesh.geometry.userData.coarse, this.clay);
    this.pick.matrixWorld = this.parts.static.mesh.matrixWorld;

    this.lampLight = Math.min(0.09, (world.lamps ?? []).reduce((sum, lamp) => sum + lamp[3], 0) * 0.011);
    if (world.water) {
      this.level = level;
      const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
      this.behind = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthTexture: depth });
      this.mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });

      const water = new THREE.Mesh(waterGeometry(world.water, world.corner ?? 0.2), waterMaterial(shared, {
        behind: this.behind.texture,
        depth,
        mirror: this.mirror.texture,
        light: textureFrom(surface, { renderer, mips: false }),
        tint: world.tint,
      }));
      water.frustumCulled = false;
      water.renderOrder = 1;
      this.water = water;
      this.liveSpin.add(water);

      // Where the waves gather the light that falls through them.
      this.caustics = new THREE.WebGLRenderTarget(CAUSTIC_SIZE, CAUSTIC_SIZE, {
        format: this.shade.target.texture.format, type: THREE.HalfFloatType, depthBuffer: false,
      });
      shared.tCaustics.value = this.caustics.texture;
      this.net = new THREE.Scene();
      const net = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 180, 180), causticMaterial(shared));
      net.frustumCulled = false;
      this.net.add(net);
    }

    if (world.fall) {
      const geo = fallGeometry(world.fall.points, world.fall.width, world.fall.round);
      let run = 0;
      world.fall.points.forEach((p, i, all) => { if (i) run += Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1], p[2] - all[i - 1][2]); });
      const fall = new THREE.Mesh(geo, fallMaterial(shared, run, world.fall.round));
      fall.renderOrder = 2;
      this.liveSpin.add(fall);
    }
    if (world.shield) {
      const shield = new THREE.Mesh(shieldGeometry(world.shield), shieldMaterial(shared, world.shield));
      shield.frustumCulled = false;
      shield.renderOrder = 2;
      this.liveSpin.add(shield);
    }
    for (const [mode, items] of Object.entries(world.sprites ?? {})) {
      const cloud = spriteCloud(shared, items, { mode });
      if (mode === 'fall' && world.petal) cloud.material.uniforms.uTint.value.set(...world.petal);
      cloud.renderOrder = 3;
      this.liveSpin.add(cloud);
    }

    if (world.shots) {
      this.bolts = boltCloud(shared, world.shots, this.parts.plane.mesh.matrix);
      this.bolts.renderOrder = 4;
      this.liveSpin.add(this.bolts);
    }

    this.partMatrix = new THREE.Matrix4();
    this.m1 = new THREE.Matrix4();
    this.m2 = new THREE.Matrix4();
    this.ray = new THREE.Raycaster();
    this.corner = new THREE.Vector3();
  }

  // Link programs while uploading the large maps. A single upload can take
  // most of a frame, so give input and painting a turn between them.
  async warm() {
    const { renderer, camera } = this;
    const programs = renderer.extensions.has('KHR_parallel_shader_compile')
      ? [this.solid, this.live, this.net].filter(Boolean).map((scene) => renderer.compileAsync(scene, camera)) : [];
    for (const map of ['tPaint', 'tSky', 'tLamps']) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      renderer.initTexture(this.clay.uniforms[map].value);
    }
    await Promise.all(programs);
  }

  /** Swap in the sharper paint once it has loaded. */
  setPaint(image) {
    const next = textureFrom(image, { renderer: this.renderer });
    this.clay.uniforms.tPaint.value = next;
    this.paint.dispose();
    this.paint.image.close();
    this.paint = next;
    this.dirty = true;
  }

  // Boats and pads ride the swell; the propeller idles. `hover` gives a plane in
  // the air wider swings: how far it rises, rolls, turns and pitches.
  float(t) {
    const { m1, m2, partMatrix } = this;
    const place = (part, pivot, dy, rx, ry, rz) => {
      partMatrix.makeTranslation(pivot[0], pivot[2] + dy, -pivot[1]);
      partMatrix.multiply(m1.makeRotationX(rx)).multiply(m2.makeRotationZ(rz)).multiply(m1.makeRotationY(ry));
      partMatrix.multiply(m1.makeTranslation(-pivot[0], -pivot[2], pivot[1]));
      part.mesh.matrix.copy(partMatrix);
      part.mesh.matrixWorldNeedsUpdate = true;
    };
    const { plane, prop, boat, pads } = this.parts;
    if (plane) {
      const [rise, roll, yaw, pitch] = this.world.hover ?? [0.016, 0.02, 0.03, 0.016];
      place(plane, plane.pivot, Math.sin(t * 1.15) * rise, Math.sin(t * 0.9) * roll, Math.sin(t * 0.37) * yaw, Math.sin(t * 1.1 + 1) * pitch);
    }
    if (prop) {
      const [[px, py, pz], deg, off] = this.world.prop;
      const a = (deg * Math.PI) / 180;
      const x = px + Math.cos(a) * off[0], y = py + Math.sin(a) * off[0], z = pz + off[2];
      // Spin about the shaft, then follow the plane.
      m2.makeRotationAxis(this.ray.ray.direction.set(Math.cos(a), 0, -Math.sin(a)).normalize(), t * 3.4);
      partMatrix.makeTranslation(x, z, -y).multiply(m2).multiply(m1.makeTranslation(-x, -z, y));
      prop.mesh.matrix.multiplyMatrices(plane.mesh.matrix, partMatrix);
      prop.mesh.matrixWorldNeedsUpdate = true;
    }
    if (boat) place(boat, boat.pivot, Math.sin(t * 1.3 + 2) * 0.012, Math.sin(t + 3) * 0.025, Math.sin(t * 0.3) * 0.05, Math.sin(t * 1.2) * 0.02);
    if (pads) place(pads, pads.pivot, Math.sin(t * 1.0 + 4) * 0.005, 0, 0, 0);
  }

  /* ---------- Layout ---------- */

  /** `beside` holds the hosts of the models to the left and to the right. */
  attach(host, mode, beside) {
    stages.add(this);
    if (!rafId) rafId = requestAnimationFrame(tick);
    this.host = host;
    this.beside = beside;
    this.bindPointer(host);
    this.mode = mode;
    this.shade.sharp = mode === 'viewer';
    if (mode === 'card') {
      this.zoom = 1;
      this.zoomEased = 1;
    } else {
      this.zoom = 1.12;
    }
    host.style.touchAction = mode === 'card' ? 'pan-y' : 'none';
    this.resizeObserver?.disconnect();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.width = 0;
    this.resize();
  }

  // The model is framed in its host, but the canvas reaches past it on every
  // side (see styles.css), so nothing tall, wide or wobbling is cut off.
  resize() {
    if (!this.host) return;
    const { canvas } = this;
    const w = Math.max(1, Math.round(this.host.clientWidth));
    const h = Math.max(1, Math.round(this.host.clientHeight));
    const cw = Math.max(1, canvas.offsetWidth);
    const ch = Math.max(1, canvas.offsetHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, LAYOUTS[this.mode].maxDpr) * pace.scale;
    const size = [w, h, cw, ch, dpr].join();
    if (this.width && size === this.size) return;
    this.size = size;
    this.width = w;
    this.height = h;
    this.scale = pace.scale;
    this.renderer.setDrawingBufferSize(cw, ch, dpr);
    const pw = Math.floor(cw * dpr), ph = Math.floor(ch * dpr);
    this.behind?.setSize(pw, ph);
    this.mirror?.setSize(Math.max(1, pw >> 1), Math.max(1, ph >> 1));
    if (this.mode === 'card') this.stand();
    else this.fit();
    // The camera looks at the middle of the shelf, which may be beside the host.
    this.camera.setViewOffset(w, h, canvas.offsetLeft + this.place.x * (this.place.unit ?? 0), canvas.offsetTop, cw, ch);
    this.dirty = true;
  }

  // The model always stands at the origin, so its place on the shelf is taken
  // off the camera instead.
  placeCamera(distance, targetY, pitch) {
    this.target.set(-this.place.x, targetY, -this.place.z);
    this.camera.position.set(0, Math.sin(pitch) * distance, Math.cos(pitch) * distance).add(this.target);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  // Take this model's place on the shelf.
  stand() {
    const place = this.place = placeOn(this.host);
    const cam = this.camera;
    cam.clearViewOffset();
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(this.height / 2 / (place.away * place.unit)));
    cam.aspect = this.width / this.height;
    cam.updateProjectionMatrix();
    this.fitDistance = place.away;
    this.fitTargetY = place.aim;
    this.pitch = this.prevPitch = this.pitchTarget = place.tilt;
    this.at.x = place.x;
    this.at.z = place.z;
    this.shared.uTree.value.set(0, place.half);
    // Whoever stands between it and the sun on the same board keeps some of the
    // light off it.
    const level = this.host.getBoundingClientRect().top;
    this.shades = (this.beside ?? []).map((host) => {
      const next = host && Math.abs(host.getBoundingClientRect().top - level) < 4 && placeOn(host);
      return next ? [next.x - place.x, next.z - place.z, 2.5, 2.6] : [0, 0, 0, 0];
    });
    this.turn = 0;
  }

  // Find the camera distance and aim that fit the shared outline into the
  // host, with the base resting a fixed distance above the bottom edge.
  fit() {
    const layout = LAYOUTS.viewer;
    const cam = this.camera;
    // Models at the ends of the shelf are seen from one side. Keep facing that
    // side, so nothing jumps when the model leaves the shelf.
    if (this.place.unit) this.turn = Math.atan2(this.place.x, this.place.away * Math.cos(this.place.tilt) - this.place.z);
    this.place = { x: 0, z: 0 };
    this.shades = null;
    cam.clearViewOffset();
    cam.fov = layout.fov;
    cam.aspect = this.width / this.height;
    cam.updateProjectionMatrix();
    // Every model fits the same outline. Reuse the search until the viewport changes shape.
    if (viewerFit?.aspect !== cam.aspect) viewerFit = this.fitOutline(cam, layout);
    this.fitDistance = viewerFit.distance;
    this.fitTargetY = viewerFit.targetY;
    // The opening animation needs spot() now. Draw the model and its light
    // together on the next frame instead of also drawing inside the click.
    this.placeCamera(this.fitDistance / this.zoomEased, this.fitTargetY, this.pitch);
    this.shared.uTree.value.set(this.at.x, cam.aspect * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * this.fitDistance);
  }

  fitOutline(cam, layout) {
    const bottom = -1 + 2 * layout.foot;
    const top = 1 - 2 * layout.head;
    const side = 1 - 2 * layout.side;
    const v = new THREE.Vector3();
    const measure = (distance, targetY) => {
      this.placeCamera(distance, targetY, layout.pitch);
      let minY = Infinity, maxY = -Infinity, maxX = 0;
      for (const p of FRAME_POINTS) {
        v.copy(p).project(cam);
        minY = Math.min(minY, v.y);
        maxY = Math.max(maxY, v.y);
        maxX = Math.max(maxX, Math.abs(v.x));
      }
      return { minY, maxY, maxX };
    };
    let lo = 4, hi = 160;
    let best = { distance: hi, targetY: 1.5 };
    for (let i = 0; i < 26; i++) {
      const distance = (lo + hi) / 2;
      let a = -8, b = 10;
      for (let j = 0; j < 26; j++) {
        const targetY = (a + b) / 2;
        if (measure(distance, targetY).minY > bottom) a = targetY;
        else b = targetY;
      }
      const targetY = (a + b) / 2;
      const m = measure(distance, targetY);
      if (m.maxY <= top && m.maxX <= side) {
        hi = distance;
        best = { distance, targetY };
      } else {
        lo = distance;
      }
    }
    return { ...best, aspect: cam.aspect };
  }

  /** Like shelfSpot, for wherever the model is drawn right now. */
  spot() {
    const box = this.canvas.getBoundingClientRect();
    const at = new THREE.Vector3(0, MIDDLE, 0).project(this.camera);
    const beside = new THREE.Vector3(1, MIDDLE, 0).project(this.camera);
    return {
      x: box.left + ((at.x + 1) / 2) * box.width,
      y: box.top + ((1 - at.y) / 2) * box.height,
      unit: ((beside.x - at.x) / 2) * box.width,
    };
  }

  /* ---------- Input ---------- */

  // Listen on the host: the canvas overlaps captions and neighbouring models,
  // which must stay clickable.
  bindPointer(host) {
    this.listening?.abort();
    this.listening = new AbortController();
    const { signal } = this.listening;
    const on = (type, handler, options) => host.addEventListener(type, handler, { signal, ...options });
    on('pointerdown', (e) => this.onDown(e));
    on('pointermove', (e) => this.onMove(e));
    on('pointerup', (e) => this.onUp(e));
    on('pointercancel', (e) => this.onUp(e));
    on('lostpointercapture', (e) => this.onUp(e));
    on('pointerenter', (e) => {
      if (e.pointerType === 'mouse' && !this.pointers.size) this.poke(0.8);
    });
    on('wheel', (e) => this.onWheel(e), { passive: false });
    // A press held while the model changes place never ends on the new host.
    this.pointers.clear();
    this.pinch = null;
    this.dragging = false;
    this.squashTarget = this.pressTarget = 0;
  }

  touch() {
    this.lastTouch = performance.now() / 1000;
    this.dirty = true;
  }

  onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this.host.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    if (this.pointers.size === 1) {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.lastMoveAt = performance.now();
      this.dragged = false;
      this.dragging = true;
      this.yawVel = 0;
      this.squashTarget = 0.05;
      this.pressOn(e);
    } else if (this.pointers.size === 2 && this.mode === 'viewer') {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom };
    }
    this.touch();
  }

  // Push a dimple into the clay where the pointer landed.
  pressOn(e) {
    if (reducedMotion()) return;
    const box = this.canvas.getBoundingClientRect();
    const at = new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
    this.camera.updateMatrixWorld();
    this.ray.setFromCamera(at, this.camera);
    const hit = this.ray.intersectObject(this.pick, false)[0];
    if (!hit) return;
    this.pressAt.copy(this.spin.worldToLocal(hit.point.clone()));
    this.pressDir.copy(this.ray.ray.direction).applyAxisAngle(this.camera.up, -this.spin.rotation.y);
    this.pressTarget = 0.2;
  }

  onMove(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    if (this.pointers.size >= 2 && this.pinch) {
      p.x = e.clientX;
      p.y = e.clientY;
      const [a, b] = [...this.pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      this.zoom = clamp(this.pinch.zoom * (distance / Math.max(1, this.pinch.distance)), ...LAYOUTS.viewer.zoom);
      this.dragged = true;
      this.touch();
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(e.clientX - this.dragStart.x, e.clientY - this.dragStart.y) > 6 && !this.dragged) {
      this.dragged = true;
      this.squashTarget = 0.02;
      this.pressTarget = 0;
    }
    const now = performance.now();
    const dt = Math.max(8, now - this.lastMoveAt) / 1000;
    this.lastMoveAt = now;
    const k = 4.4 / Math.max(this.width, 260);
    const dyaw = dx * k;
    this.yaw += dyaw;
    this.yawVel = this.yawVel * 0.5 + (dyaw / dt) * 0.5;
    if (this.mode === 'viewer') {
      this.pitchTarget = clamp(this.pitchTarget + dy * k * 0.7, ...LAYOUTS.viewer.pitchRange);
    }
    this.touch();
  }

  onUp(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    try { this.host.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 0) {
      this.dragging = false;
      this.squashTarget = 0;
      this.pressTarget = 0;
      if (performance.now() - this.lastMoveAt > 90) this.yawVel = 0;
    }
    this.touch();
  }

  onWheel(e) {
    if (this.mode !== 'viewer') return;
    e.preventDefault();
    this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.0015), ...LAYOUTS.viewer.zoom);
    this.touch();
  }

  /** Was the last press a drag rather than a click? Resets the flag. */
  consumeDrag() {
    const dragged = this.dragged;
    this.dragged = false;
    return dragged;
  }

  /** A quick springy jiggle. */
  poke(strength = 1) {
    if (reducedMotion()) return;
    this.squashVel -= strength;
    this.dirty = true;
  }

  /** Turn by keyboard. */
  nudge(dyaw, dpitch = 0) {
    if (reducedMotion()) this.yaw += dyaw;
    else this.yawVel += dyaw * 6;
    if (this.mode === 'viewer') this.pitchTarget = clamp(this.pitchTarget + dpitch, ...LAYOUTS.viewer.pitchRange);
    this.touch();
  }

  setVisible(visible) {
    this.visible = visible;
    this.dirty = true;
  }

  setSuspended(suspended) {
    this.suspended = suspended;
    if (!suspended) this.dirty = true;
  }

  get needsDraw() {
    return this.dirty || this.drawnLight !== daylight.version;
  }

  /* ---------- Simulation and drawing ---------- */

  frame(now, idleFrame) {
    if (!this.visible || this.suspended || !this.width) {
      this.lastT = 0;
      return false;
    }
    if (this.scale !== pace.scale) this.resize();
    const t = now / 1000;
    const dt = this.lastT ? Math.min(0.05, t - this.lastT) : 1 / 60;
    this.lastT = t;
    const reduce = reducedMotion();

    if (this.dragging) {
      if (performance.now() - this.lastMoveAt > 60) this.yawVel *= Math.exp(-14 * dt);
    } else if (reduce) {
      this.yawVel = 0;
    } else {
      this.yaw += this.yawVel * dt;
      this.yawVel *= Math.exp(-3 * dt);
      if (Math.abs(this.yawVel) < 0.003) this.yawVel = 0;
    }

    const idle = !reduce && !this.dragging && t - this.lastTouch > 2.2 && this.yawVel === 0;
    if (reduce) {
      this.idleMix = 0;
      if (this.shared.uTime.value !== 0) this.dirty = true;
      this.lean = this.leanVel = this.twist = this.twistVel = this.nod = this.nodVel = 0;
      this.squash = this.squashVel = this.press = this.pressVel = 0;
    } else {
      this.idleMix += ((idle ? 1 : 0) - this.idleMix) * (1 - Math.exp(-0.9 * dt));
      this.swayPhase += dt * 0.5 * this.idleMix;
      // The top lags behind changes in spin, then wobbles back.
      const accel = this.yawVel - this.prevVel;
      const spring = (key, push, stiffness, damping, limit, rest = 0) => {
        this[key + 'Vel'] += push + (rest - this[key]) * stiffness * dt;
        this[key + 'Vel'] *= Math.exp(-damping * dt);
        this[key] = clamp(this[key] + this[key + 'Vel'] * dt, -limit, limit);
      };
      spring('lean', -accel * 0.2, 150, 5.5, 0.075);
      spring('twist', accel * 0.62, 120, 4.6, 0.3);
      spring('nod', (this.pitch - this.prevPitch) * -5, 150, 6, 0.06);
      spring('press', 0, 260, 9, 0.3, this.pressTarget);
      const breath = Math.sin(t * 2.1) * 0.006 * this.idleMix;
      this.squashVel += (this.squashTarget + breath - this.squash) * 230 * dt;
      this.squashVel *= Math.exp(-8.5 * dt);
      this.squash = clamp(this.squash + this.squashVel * dt, -0.12, 0.14);
    }
    this.prevVel = this.yawVel;
    this.prevPitch = this.pitch;

    const ease = 1 - Math.exp(-12 * dt);
    this.pitch += (this.pitchTarget - this.pitch) * ease;
    this.zoomEased += (this.zoom - this.zoomEased) * ease;

    // The idle breathing itself reaches ~0.013 units/s. It shouldn't keep
    // the model, its reflections and all the room shadows at drag speed.
    const settled = !this.dragging && this.yawVel === 0 && Math.abs(this.squashVel) < (idle ? 0.02 : 0.002)
      && Math.abs(this.leanVel) < 0.002 && Math.abs(this.twistVel) < 0.004 && Math.abs(this.pressVel) < 0.002 && Math.abs(this.nodVel) < 0.002
      && Math.abs(this.pitchTarget - this.pitch) < 0.0005 && Math.abs(this.zoom - this.zoomEased) < 0.0005;
    if (settled && !this.needsDraw) {
      // Nothing to animate when motion is reduced; idle sway runs at ~30 fps.
      if (reduce || !idleFrame) return false;
    }
    this.dirty = false;
    this.draw(reduce ? 0 : t);
    return true;
  }

  draw(t = reducedMotion() ? 0 : performance.now() / 1000) {
    const { renderer, camera, shared } = this;
    const yaw = this.yaw + this.turn + Math.sin(this.swayPhase) * 0.14 * this.idleMix;
    this.spin.rotation.y = this.liveSpin.rotation.y = yaw;
    this.float(t);
    this.bolts?.fire(t);
    this.placeCamera(this.fitDistance / this.zoomEased, this.fitTargetY, this.pitch);
    this.spin.updateMatrixWorld(true);

    shared.uTime.value = t;
    shared.uJelly.value.set(this.lean, this.squash, this.twist, this.nod);
    shared.uYaw.value.set(Math.cos(yaw), Math.sin(yaw));
    shared.uBeside.value.set(...(this.shades?.[shared.uSun.value.x < 0 ? 0 : 1] ?? [0, 0, 0, 0]));
    this.drawnLight = daylight.version;
    const poke = shared.uPoke.value;
    poke.set(this.pressAt.x, this.pressAt.y, this.pressAt.z, 0);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    poke.x = this.pressAt.x * c + this.pressAt.z * s;
    poke.z = -this.pressAt.x * s + this.pressAt.z * c;
    poke.w = this.press;
    const dir = shared.uPokeDir.value;
    dir.set(this.pressDir.x * c + this.pressDir.z * s, this.pressDir.y, -this.pressDir.x * s + this.pressDir.z * c);

    this.solid.overrideMaterial = this.cast;
    this.shade.render(renderer, this.solid, [[0, 1.75, 0, 3.5]]);
    this.solid.overrideMaterial = null;
    if (this.water) this.lookThroughWater(yaw);

    shared.uScreen.value = 1;
    renderer.setRenderTarget(null);
    renderer.clear();
    this.drawClay();
    renderer.render(this.live, camera);
  }

  // What the water needs before it can be drawn: the light its waves gather, the
  // scenery mirrored in it, and the view of what stands behind it.
  lookThroughWater(yaw) {
    const { renderer, camera, shared } = this;
    const wu = this.water.material.uniforms;
    wu.uRes.value.set(this.behind.width, this.behind.height);
    wu.uClip.value.set(camera.near, camera.far);
    const lens = camera.projectionMatrix.elements;
    wu.uLens.value.set(lens[0], lens[5], lens[8], lens[9]);

    renderer.setRenderTarget(this.caustics);
    renderer.clear();
    renderer.render(this.net, camera);

    shared.uScreen.value = 0;
    shared.uMirror.value = this.level;
    this.clay.side = THREE.BackSide;
    renderer.setRenderTarget(this.mirror);
    renderer.clear();
    renderer.render(this.solid, camera);

    shared.uMirror.value = -1;
    this.clay.side = THREE.FrontSide;
    this.frameWater(yaw);
    renderer.setRenderTarget(this.behind);
    renderer.clear();
    this.drawClay();
  }

  drawClay() {
    this.solid.overrideMaterial = this.nearest;
    this.renderer.render(this.solid, this.camera);
    this.solid.overrideMaterial = null;
    this.renderer.render(this.solid, this.camera);
  }

  // The view through the water is only needed where there is water.
  frameWater(yaw) {
    const { behind, camera, corner } = this, pool = this.shared.uPool.value, depths = this.shared.uDepths.value;
    const c = Math.cos(yaw), s = Math.sin(yaw), slack = 0.2; // room for a wobble
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (const px of [pool.x - slack, pool.y + slack]) for (const pz of [pool.z - slack, pool.w + slack]) for (const py of [depths.x - slack, depths.y + slack]) {
      corner.set(px * c + pz * s, py, -px * s + pz * c).project(camera);
      const u = clamp(corner.x * 0.5 + 0.5, 0, 1), v = clamp(corner.y * 0.5 + 0.5, 0, 1);
      x0 = Math.min(x0, u);
      x1 = Math.max(x1, u);
      y0 = Math.min(y0, v);
      y1 = Math.max(y1, v);
    }
    const left = Math.floor(x0 * behind.width), low = Math.floor(y0 * behind.height);
    behind.scissorTest = true;
    behind.scissor.set(left, low, Math.max(1, Math.ceil(x1 * behind.width) - left), Math.max(1, Math.ceil(y1 * behind.height) - low));
  }

  /** Render a still at the resting angle and return it as a PNG data URL. */
  capture() {
    const saved = {};
    for (const k of ['yaw', 'idleMix', 'squash', 'lean', 'twist', 'nod', 'press']) saved[k] = this[k];
    Object.assign(this, { yaw: this.restYaw, idleMix: 0, squash: 0, lean: 0, twist: 0, nod: 0, press: 0 });
    this.draw(0);
    const url = this.canvas.toDataURL('image/png');
    Object.assign(this, saved);
    this.dirty = true;
    return url;
  }
}

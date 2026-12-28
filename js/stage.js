// One interactive diorama: a baked world on its own canvas, live water that
// refracts and mirrors it, drag-to-turn controls and a springy jelly body.

import {
  THREE, bakedMaterial, fallGeometry, fallMaterial, shadowMaterial, sharedUniforms, spriteCloud, waterGeometry, waterMaterial,
} from './materials.js';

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
// 4 x 4 base plus the tallest scenery), so all three appear at the same scale.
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

const LAYOUTS = {
  card: { maxDpr: 2 },
  // foot: share of the canvas height left below the base for its shadow.
  viewer: { fov: 22, pitch: 0.55, foot: 0.09, head: 0.05, side: 0.04, maxDpr: 2, zoom: [0.8, 2.4], pitchRange: [0.16, 1.15] },
};

// On the shelf all models are seen by one camera, each through its own window.
// styles.css says where the camera is and where each model stands, because it
// draws the shelf and the shadows from the same numbers.
function placeOn(host) {
  const css = getComputedStyle(host);
  const place = {};
  for (const name of ['x', 'z', 'span', 'away', 'aim', 'tilt']) place[name] = parseFloat(css.getPropertyValue(`--${name}`));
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
let rafId = 0;

// On slower devices, draw fewer pixels rather than fewer frames.
const pace = { last: 0, drawn: 0, slow: 0, scale: 1 };

function keepPace(now) {
  const gap = now - pace.last;
  pace.last = now;
  if (gap > 250 || now - pace.drawn > 120 || pace.scale <= 0.55) return;
  pace.slow = Math.max(0, pace.slow + (gap > 30 ? 1 : -0.6));
  if (pace.slow < 45) return;
  pace.slow = 0;
  pace.scale *= 0.8;
  for (const stage of stages) stage.resize();
}

function tick(now) {
  rafId = requestAnimationFrame(tick);
  for (const stage of stages) if (stage.frame(now)) pace.drawn = now;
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
    this.lastRender = 0;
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

    stages.add(this);
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  /* ---------- Scene ---------- */

  build({ parts, light, shadow, surface }) {
    const { world, renderer } = this;
    const level = world.water[5];
    const shared = this.shared = sharedUniforms();
    this.localKey = new THREE.Vector3(-0.74, 1.05, 0.42).normalize();
    shared.uSun.value.copy(this.localKey).applyAxisAngle(this.camera.up, this.restYaw);
    this.lightMap = textureFrom(light, { renderer });

    // The clay is drawn three times: mirrored, as seen through the water, and
    // on screen. Water, glows and the shadow only exist on screen.
    this.solid = new THREE.Scene();
    this.live = new THREE.Scene();
    this.spin = new THREE.Group();
    this.liveSpin = new THREE.Group();
    this.solid.add(this.spin);
    this.live.add(this.liveSpin);

    this.clay = bakedMaterial(shared, this.lightMap, world.water);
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

    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.behind = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthTexture: depth });
    this.mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });

    const water = new THREE.Mesh(waterGeometry(world.water, world.corner ?? 0.2), waterMaterial(shared, {
      behind: this.behind.texture,
      depth,
      mirror: this.mirror.texture,
      light: textureFrom(surface, { renderer, mips: false }),
      water: world.water,
      rings: world.rings,
      tint: world.tint,
    }));
    water.frustumCulled = false;
    water.renderOrder = 1;
    this.water = water;
    this.liveSpin.add(water);
    this.level = level;

    const paper = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), shadowMaterial(shared, textureFrom(shadow, { renderer, srgb: false, mips: false })));
    paper.rotation.x = -Math.PI / 2;
    paper.position.y = 0.002;
    paper.renderOrder = -1;
    this.liveSpin.add(paper);
    this.paper = paper;

    if (world.fall) {
      const geo = fallGeometry(world.fall.points, world.fall.width, world.fall.round);
      let run = 0;
      world.fall.points.forEach((p, i, all) => { if (i) run += Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1], p[2] - all[i - 1][2]); });
      const fall = new THREE.Mesh(geo, fallMaterial(shared, run, world.fall.round));
      fall.renderOrder = 2;
      this.liveSpin.add(fall);
    }
    for (const [mode, items] of Object.entries(world.sprites ?? {})) {
      const cloud = spriteCloud(shared, items, { mode });
      if (mode === 'fall' && world.petal) cloud.material.uniforms.uTint.value.set(...world.petal);
      cloud.renderOrder = 3;
      this.liveSpin.add(cloud);
    }

    this.partMatrix = new THREE.Matrix4();
    this.m1 = new THREE.Matrix4();
    this.m2 = new THREE.Matrix4();
    this.ray = new THREE.Raycaster();
  }

  /** Swap in the sharper light texture once it has loaded. */
  setLight(image) {
    const next = textureFrom(image, { renderer: this.renderer });
    this.clay.uniforms.map.value = next;
    this.lightMap.dispose();
    this.lightMap = next;
    this.dirty = true;
  }

  // Boats and pads ride the swell; the propeller idles.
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
      place(plane, plane.pivot, Math.sin(t * 1.15) * 0.016, Math.sin(t * 0.9) * 0.02, Math.sin(t * 0.37) * 0.03, Math.sin(t * 1.1 + 1) * 0.016);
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

  /** `beside` is the host of the model on the side the light comes from. */
  attach(host, mode, beside) {
    this.host = host;
    this.beside = beside;
    this.bindPointer(host);
    this.mode = mode;
    // On the shelf the shadow lies on the wood, under every model (styles.css).
    this.shadow = mode === 'card' ? host.querySelector('.diorama__shadow') : null;
    this.paper.visible = mode === 'viewer';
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
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(cw, ch, false);
    const pw = Math.floor(cw * dpr), ph = Math.floor(ch * dpr);
    this.behind.setSize(pw, ph);
    this.mirror.setSize(Math.max(1, pw >> 1), Math.max(1, ph >> 1));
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
    // Its neighbour keeps some of the light off it.
    const next = this.beside && placeOn(this.beside);
    if (next && next.x !== place.x) this.shared.uBeside.value.set(next.x - place.x, next.z - place.z, 2.5, 2.6);
    else this.shared.uBeside.value.set(0, 0, 0, 0);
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
    this.shared.uBeside.value.set(0, 0, 0, 0);
    cam.clearViewOffset();
    cam.fov = layout.fov;
    cam.aspect = this.width / this.height;
    cam.updateProjectionMatrix();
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
    this.fitDistance = best.distance;
    this.fitTargetY = best.targetY;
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
    const hit = this.ray.intersectObject(this.parts.static.mesh, false)[0];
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
    this.dirty = true;
  }

  /* ---------- Simulation and drawing ---------- */

  frame(now) {
    if (!this.visible || this.suspended || !this.width) {
      this.lastT = 0;
      return false;
    }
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
    this.idleMix += ((idle ? 1 : 0) - this.idleMix) * (1 - Math.exp(-0.9 * dt));
    this.swayPhase += dt * 0.5 * this.idleMix;

    if (reduce) {
      this.lean = this.leanVel = this.twist = this.twistVel = this.nod = this.nodVel = 0;
      this.squash = this.squashVel = this.press = this.pressVel = 0;
    } else {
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

    const settled = !this.dragging && this.yawVel === 0
      && Math.abs(this.leanVel) < 0.002 && Math.abs(this.twistVel) < 0.004 && Math.abs(this.pressVel) < 0.002 && Math.abs(this.nodVel) < 0.002 && Math.abs(this.squashVel) < 0.002
      && Math.abs(this.pitchTarget - this.pitch) < 0.0005 && Math.abs(this.zoom - this.zoomEased) < 0.0005;
    if (settled && !this.dirty) {
      // Nothing to animate when motion is reduced; idle sway runs at ~30 fps.
      if (reduce || now - this.lastRender < 32) return false;
    }
    this.dirty = false;
    this.lastRender = now;
    this.draw(reduce ? 0 : t);
    return true;
  }

  draw(t = performance.now() / 1000) {
    const { renderer, camera, shared } = this;
    const yaw = this.yaw + this.turn + Math.sin(this.swayPhase) * 0.14 * this.idleMix;
    this.spin.rotation.y = this.liveSpin.rotation.y = yaw;
    this.shadow?.style.setProperty('--yaw', yaw.toFixed(4));
    this.float(t);
    this.placeCamera(this.fitDistance / this.zoomEased, this.fitTargetY, this.pitch);
    this.spin.updateMatrixWorld(true);

    shared.uTime.value = t;
    shared.uJelly.value.set(this.lean, this.squash, this.twist, this.nod);
    shared.uKey.value.copy(this.localKey).applyAxisAngle(camera.up, yaw);
    const poke = shared.uPoke.value;
    poke.set(this.pressAt.x, this.pressAt.y, this.pressAt.z, 0);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    poke.x = this.pressAt.x * c + this.pressAt.z * s;
    poke.z = -this.pressAt.x * s + this.pressAt.z * c;
    poke.w = this.press;
    const dir = shared.uPokeDir.value;
    dir.set(this.pressDir.x * c + this.pressDir.z * s, this.pressDir.y, -this.pressDir.x * s + this.pressDir.z * c);

    const wu = this.water.material.uniforms;
    wu.uRes.value.set(this.behind.width, this.behind.height);
    wu.uClip.value.set(camera.near, camera.far);

    shared.uMirror.value = this.level;
    this.clay.side = THREE.BackSide;
    renderer.setRenderTarget(this.mirror);
    renderer.clear();
    renderer.render(this.solid, camera);

    shared.uMirror.value = -1;
    this.clay.side = THREE.FrontSide;
    renderer.setRenderTarget(this.behind);
    renderer.clear();
    renderer.render(this.solid, camera);

    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(this.solid, camera);
    renderer.render(this.live, camera);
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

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

// Every diorama is framed against the same outline (a 4 x 4 base plus the
// tallest scenery), so all three appear at the same scale.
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
  // foot: share of the canvas height left below the base for its shadow.
  card: { fov: 20, pitch: 0.55, foot: 0.05, head: 0.005, side: 0.005, maxDpr: 2, zoom: [1, 1], pitchRange: [0.55, 0.55] },
  viewer: { fov: 22, pitch: 0.55, foot: 0.09, head: 0.05, side: 0.04, maxDpr: 2, zoom: [0.8, 2.4], pitchRange: [0.16, 1.15] },
};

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
    this.pitch = LAYOUTS.card.pitch;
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

    this.bindPointer();
    stages.add(this);
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  /* ---------- Scene ---------- */

  build({ parts, light, shadow, surface }) {
    const { world, renderer } = this;
    const level = world.water[5];
    const shared = this.shared = sharedUniforms();
    this.localKey = new THREE.Vector3(-0.74, 1.05, 0.42).normalize();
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

  attach(host, mode) {
    this.host = host;
    this.mode = mode;
    const layout = LAYOUTS[mode];
    this.pitchTarget = clamp(this.pitchTarget, ...layout.pitchRange);
    if (mode === 'card') {
      this.pitchTarget = layout.pitch;
      this.pitch = layout.pitch;
      this.zoom = 1;
      this.zoomEased = 1;
    } else {
      this.zoom = 1.12;
    }
    this.canvas.style.touchAction = mode === 'card' ? 'pan-y' : 'none';
    this.resizeObserver?.disconnect();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.width = 0;
    this.resize();
  }

  resize() {
    if (!this.host) return;
    const w = Math.max(1, Math.round(this.host.clientWidth));
    const h = Math.max(1, Math.round(this.host.clientHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, LAYOUTS[this.mode].maxDpr) * pace.scale;
    if (w === this.width && h === this.height && dpr === this.renderer.getPixelRatio()) return;
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const pw = Math.floor(w * dpr), ph = Math.floor(h * dpr);
    this.behind.setSize(pw, ph);
    this.mirror.setSize(Math.max(1, pw >> 1), Math.max(1, ph >> 1));
    this.fit();
    this.dirty = true;
  }

  placeCamera(distance, targetY, pitch) {
    this.target.set(0, targetY, 0);
    this.camera.position.set(0, targetY + Math.sin(pitch) * distance, Math.cos(pitch) * distance);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  // Find the camera distance and aim that fit the shared outline into the
  // canvas, with the base resting a fixed distance above the bottom edge.
  fit() {
    const layout = LAYOUTS[this.mode];
    const cam = this.camera;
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

  /* ---------- Input ---------- */

  bindPointer() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e));
    c.addEventListener('pointercancel', (e) => this.onUp(e));
    c.addEventListener('lostpointercapture', (e) => this.onUp(e));
    c.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' && !this.pointers.size) this.poke(0.8);
    });
    c.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
  }

  touch() {
    this.lastTouch = performance.now() / 1000;
    this.dirty = true;
  }

  onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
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
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* already released */ }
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
    const yaw = this.yaw + Math.sin(this.swayPhase) * 0.14 * this.idleMix;
    this.spin.rotation.y = this.liveSpin.rotation.y = yaw;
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

// Light on everything that isn't a model: the wall, the wooden shelf, and the
// floor of the enlarged view. styles.css still draws paper and wood; this lays
// a see-through sheet of light over them, with the shadow of the window, the
// leaves and every model, and the beams in between.

import { THREE, castMaterial } from './materials.js';
import { light as daylight } from './daylight.js';
import { HALL, SHADE, SUNLIGHT, ShadeMap, WALLS, WALL_Z, WAVES, lightUniforms } from './sunlight.js';
import { placeOn, reducedMotion, sharpness, surroundings } from './stage.js';
import { shelf } from './shelf.js';

const MOST = 6; // models, and boards on a phone
// Move the light in whole strips, leaving at least one above and below the screen.
const STRIP = 128;

const FRAGMENT = /* glsl */ `
  uniform float uTime, uScale, uHeight, uHalf, uFloor;
  uniform vec3 uView; // distance to the point the camera looks at, then its tilt
  uniform vec2 uOrbit;
  uniform int uBoards, uModels;
  uniform vec4 uBoard[${MOST}];  // middle on the page x and y, pixels per unit, height
  uniform vec3 uAim[${MOST}];    // the point the camera looks at
  uniform float uSeam[${MOST}];  // where the light goes over to the next board, down the page
  uniform vec4 uModel[${MOST}];  // where a model stands, and how much its lamps give
  uniform vec2 uTurn[${MOST}];
  uniform float uRound[${MOST}]; // how round the corners of its base are
  uniform vec4 uPools[${MOST}];
  uniform vec2 uPoolDepths[${MOST}];
  ${SUNLIGHT}
  ${SHADE}
  ${WALLS}
  ${WAVES}
  const vec3 TOP = vec3(0.875, 0.72, 0.53), FRONT = vec3(0.80, 0.57, 0.35), WALL = vec3(0.945, 0.87, 0.76);

  vec3 turned(vec3 w, vec2 t) { return vec3(w.x * t.x - w.z * t.y, w.y, w.x * t.y + w.z * t.x); }
  float box(vec2 p, vec2 size, float r) {
    vec2 q = abs(p) - size + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  void look(int i, vec2 px, out vec3 eye, out vec3 ray) {
    vec2 o = (px - uBoard[i].xy) / uBoard[i].z;
    vec3 up = vec3(0.0, uView.z, -uView.y), back = vec3(0.0, uView.y, uView.z);
    eye = uAim[i] + turned(back, uOrbit) * uView.x;
    ray = normalize(turned(vec3(o.x, 0.0, 0.0) - up * o.y - back * uView.x, uOrbit));
  }
  // The page stacks views of the same room. Solve for the point on the back
  // edge at this screen x, then span the gap to the next edge continuously.
  // Blending two full perspective views here would fold the window shadows.
  vec3 wallAt(int i, vec2 px, vec3 eye, vec3 ray) {
    const float wallZ = ${WALL_Z.toFixed(1)};
    if (uFloor > 0.5) return eye + ray * toWall(eye, ray, uAim[i].x);
    vec4 board = uBoard[i];
    float aim = uAim[i].y - board.w, across = (px.x - board.x) / board.z;
    float x = (across * (uView.x + uView.y * aim - uView.z * uOrbit.x * wallZ) - uView.x * uOrbit.y * wallZ)
      / max(uView.x * uOrbit.x - across * uView.z * uOrbit.y, 0.01);
    float depth = uOrbit.x * wallZ - uOrbit.y * x;
    float back = (uView.z * aim + uView.y * depth) * uView.x / (uView.x + uView.y * aim - uView.z * depth);
    float dy = px.y - board.y - back * board.z;
    int next = dy < 0.0 ? i - 1 : i + 1;
    if (next < 0 || next >= uBoards) return eye + ray * ((wallZ - eye.z) / min(ray.z, -0.01));
    vec4 other = uBoard[next];
    return vec3(x, board.w + dy * (other.w - board.w) / (other.y - board.y), wallZ);
  }
  // Sunlight that crossed a pool on its way here: tinted, and gathered into
  // moving lines by the waves.
  vec3 throughPools(vec3 p) {
    vec3 tint = vec3(1.0);
    for (int i = 0; i < uModels; i++) {
      vec3 o = turned(p - uModel[i].xyz, uTurn[i]), l = turned(uSun, uTurn[i]);
      l += (step(0.0, l) * 2.0 - 1.0) * 1e-4;
      vec3 a = (vec3(uPools[i].x, uPoolDepths[i].x, uPools[i].z) - o) / l, b = (vec3(uPools[i].y, uPoolDepths[i].y, uPools[i].w) - o) / l;
      vec3 lo = min(a, b), hi = max(a, b);
      float in_ = max(max(lo.x, lo.y), max(lo.z, 0.0)), out_ = min(hi.x, min(hi.y, hi.z)), run = out_ - in_;
      if (run <= 0.0) continue;
      vec2 e = (o + l * out_).xz;
      vec3 w = waves(e, uTime);
      float curve = (waves(e + vec2(0.02, 0.0), uTime).y - w.y + waves(e + vec2(0.0, 0.02), uTime).z - w.z) / 0.02;
      float web = 1.0 / max(1.0 - 0.25 * min(out_, 1.6) * curve, 0.3);
      tint *= mix(vec3(1.0), mix(1.0, web, 0.8) * exp(-run * vec3(1.5, 0.42, 0.24)) * vec3(0.92, 0.97, 1.0), smoothstep(0.0, 0.12, run));
    }
    return tint;
  }
  // The sheet that turns a colour into the same colour in this light.
  vec4 sheet(vec3 colour, vec3 lit, vec3 air) {
    vec3 c = pow(colour, vec3(2.2)) * lit + air;
    float m = max(c.r, max(c.g, c.b));
    c *= (m > 0.8 ? 0.8 + 0.2 * (1.0 - exp(-(m - 0.8) / 0.2)) : m) / max(m, 1e-5);
    c = pow(c, vec3(0.4545));
    vec3 k = c / colour;
    float keep = min(1.0, min(k.r, min(k.g, k.b)));
    return vec4(c - colour * keep, 1.0 - keep);
  }
  void main() {
    vec2 px = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y) / uScale;
    // Boards hang above each other, one for every model on a phone. Take the
    // one this part of the page belongs to, and let the light on the wall run
    // smoothly from one to the next.
    int i = 0;
    for (int k = 1; k < uBoards; k++) if (px.y > uSeam[k - 1]) i = k;
    int j = i;
    float off = 1e5;
    if (i > 0) { off = px.y - uSeam[i - 1]; j = i - 1; }
    if (i < uBoards - 1 && uSeam[i] - px.y < off) { off = uSeam[i] - px.y; j = i + 1; }
    float seam = i == j ? 0.0 : 0.5 - 0.5 * smoothstep(0.0, 1.5 * uBoard[i].z, off);

    vec3 eye, ray, eye2, ray2;
    look(i, px, eye, ray);
    look(j, px, eye2, ray2);
    vec3 wall = wallAt(i, px, eye, ray);
    float level = uBoard[i].w;
    vec3 top = eye + ray * (level - eye.y) / min(ray.y, -1e-4), front = eye + ray * (3.3 - eye.z) / ray.z;

    // Which of the three is seen here, with smooth edges.
    float d = box(top.xz - vec2(0.0, -0.65), vec2(uHalf, 3.95), 0.16);
    float onTop = uFloor > 0.5 ? step(dot(top - eye, ray), dot(wall - eye, ray)) : clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);
    d = max(abs(front.x) - uHalf, max(front.y - level, level - 0.42 - front.y));
    float onFront = uFloor > 0.5 ? 0.0 : clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);

    // A short phone board can also show its end grain.
    vec3 face = vec3(0.0, 0.0, 1.0);
    if (uFloor < 0.5 && abs(eye.x) > uHalf) {
      float end = sign(eye.x);
      vec3 side = eye + ray * ((uHalf - abs(eye.x)) / min(ray.x * end, -1e-5));
      d = max(abs(side.z + 0.65) - 3.95, max(side.y - level, level - 0.42 - side.y));
      float coverage = clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0);
      if (coverage > onFront) {
        front = side;
        onFront = coverage;
        face = vec3(end, 0.0, 0.0);
      }
    }
    vec3 p = onTop > 0.5 ? top : onFront > 0.5 ? front : wall;
    vec4 nearest = uFloor > 0.5 ? nearWall(p, uAim[i].x) : vec4(0.0, 0.0, 1.0, 0.0);
    vec3 nTop = vec3(0.0, 1.0, 0.0), nWall = nearest.xyz;
    vec3 n = onTop > 0.5 ? nTop : onFront > 0.5 ? face : nWall;
    vec3 sun = sunlight(p, uTime) * shade(p, n) * throughPools(p);

    // How open to the room, and to the sky: the tree takes some of that too.
    float sky = 1.0 - 0.26 * tree(p.x, atWindow(p)), dWall = sky, dTop = sky;
    vec3 glow = vec3(0.0);
    for (int k = 0; k < uModels; k++) {
      vec3 o = turned(p - uModel[k].xyz, uTurn[k]);
      float away = max(box(o.xz, vec2(2.0), uRound[k]), 0.0);
      dTop *= 1.0 - (0.5 * exp(-away * 4.0) + 0.16 * exp(-away * 1.1)) * exp(-abs(o.y) * 2.0);
      glow += vec3(1.0, 0.47, 0.15) * uModel[k].w * max(uLamps - 0.75, 0.0) * exp(-away * 1.2 - abs(o.y) * 0.4);
    }
    float shelfShade = 0.0;
    if (uFloor > 0.5) {
      // The floor of the enlarged view curves up into the wall, and lies flat
      // where that wall is left out because the eye is behind it.
      float c = 0.5 * smoothstep(0.0, 3.0, dot(eye - p, nWall) + nearest.w), bend = 3.4 - 1.2 * nWall.z;
      c = onTop > 0.5 ? c - c * smoothstep(0.0, bend, nearest.w) : mix(c, 1.0, smoothstep(0.0, bend, p.y - level));
      nTop = nWall = normalize(mix(nTop, nWall, c));
    } else {
      // Behind the wall the board has ended. Negative light there would
      // feed pow() in sheet() even where the board has zero coverage.
      dTop *= 1.0 - 0.22 * exp(-max(top.z - ${WALL_Z.toFixed(1)}, 0.0) * 1.3);
      // Trace towards the key light through each board's volume. A board can
      // cast across a page seam, so the shadow isn't limited to row i.
      vec3 dir = uSun + (step(0.0, uSun) * 2.0 - 1.0) * 1e-4;
      for (int k = 0; k < uBoards; k++) {
        float y = uBoard[k].w;
        vec3 a = (vec3(-uHalf, y - 0.42, ${WALL_Z.toFixed(1)}) - wall) / dir;
        vec3 b = (vec3(uHalf, y, 3.3) - wall) / dir;
        vec3 lo = min(a, b), hi = max(a, b);
        float enter = max(max(lo.x, lo.y), max(lo.z, 0.0));
        float leave = min(min(hi.x, hi.y), hi.z);
        float soft = min(0.08 + 0.028 * enter, 0.3);
        shelfShade = max(shelfShade, smoothstep(-soft, soft, leave - enter));
      }
      shelfShade *= 1.0 - 0.48 * uDiffuse;
      float below = level - wall.y;
      if (below > 0.0) {
        // Keep leaf shade light down there, behind the captions, and drops dim.
        float calm = smoothstep(0.0, 0.8, below) * (1.0 - 2.0 * seam);
        dWall /= mix(1.0, sky, calm);
        if (onTop + onFront < 0.5) sun = clamp(sun, vec3(0.5 * calm), vec3(mix(3.0, 1.1, calm)));
        dWall *= 1.0 - 0.2 * exp(-max(below - 0.42, 0.0) * 1.2) * smoothstep(0.3, -0.3, abs(wall.x) - uHalf);
      } else {
        dWall *= 1.0 - 0.2 * exp(below * 1.3) * smoothstep(0.3, -0.3, abs(wall.x) - uHalf);
      }
    }
    vec3 onWall = plainLight(dWall, max(dot(nWall, uSun), 0.0) * sun * (1.0 - shelfShade));
    vec3 topLit = plainLight(dTop, max(dot(nTop, uSun), 0.0) * sun) + glow;
    vec3 frontLit = plainLight(0.95 * sky, max(dot(face, uSun), 0.0) * sun) + glow * 0.4;

    vec3 air = beams(eye, ray, dot(p - eye, ray), level, uTime);
    if (seam > 0.0) air = mix(air, beams(eye2, ray2, length(wall - eye2), uBoard[j].w, uTime), seam);
    vec4 c = sheet(WALL, onWall, air);
    c = mix(c, sheet(FRONT, frontLit, air), onFront);
    c = mix(c, sheet(uFloor > 0.5 ? WALL : TOP, topLit, air), onTop);
    // A pinch of grain keeps the long, faint slopes of light free of bands.
    c.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    gl_FragColor = max(c, 0.0);
  }
`;

export class Room {
  /** Lights the shelf these worlds stand on or, with `viewer`, the enlarged view. */
  constructor({ parent, worlds, viewer = false }) {
    this.worlds = worlds;
    this.viewer = viewer;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'room-light';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.autoClear = false;
    parent.append(this.canvas);

    const many = (make) => Array.from({ length: MOST }, make);
    this.shade = new ShadeMap(this.renderer);
    this.uniforms = {
      ...lightUniforms,
      uTree: { value: new THREE.Vector2(0, 8.7) },
      uTime: { value: 0 }, uScale: { value: 1 }, uHeight: { value: 1 }, uHalf: { value: 1 }, uFloor: { value: viewer ? 1 : 0 }, uHall: { value: new THREE.Vector2(...HALL) },
      uView: { value: new THREE.Vector3() },
      uOrbit: { value: new THREE.Vector2(1, 0) },
      uBoards: { value: 1 }, uModels: { value: 0 },
      uBoard: { value: many(() => new THREE.Vector4(0, 0, 1, 0)) },
      uAim: { value: many(() => new THREE.Vector3()) },
      uSeam: { value: many(() => 0) },
      uModel: { value: many(() => new THREE.Vector4()) },
      uTurn: { value: many(() => new THREE.Vector2(1, 0)) },
      uRound: { value: many(() => 0.15) },
      uPools: { value: many(() => new THREE.Vector4()) },
      uPoolDepths: { value: many(() => new THREE.Vector2()) },
      uRings: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      ...this.shade.uniforms,
    };
    this.scene = new THREE.Scene();
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAGMENT,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    }));
    sheet.frustumCulled = false;
    this.scene.add(sheet);
    this.casting = new THREE.Scene();
    this.casts = new Map();
    this.camera = new THREE.PerspectiveCamera();
    if (!viewer) this.renderer.compile(this.scene, this.camera);
    this.last = 0;
    this.dirty = true;
    this.suspended = false;
    surroundings.add(this);
  }

  setSuspended(suspended) {
    this.suspended = suspended;
    this.dirty = true;
  }

  frame(now, drew) {
    if (this.suspended) return false;
    // Only the part near the screen is drawn, so scrolling needs a new drawing.
    const view = [Math.round(window.scrollY / STRIP), window.innerWidth, window.innerHeight].join();
    if (this.drawnLight !== daylight.version || this.view !== view) this.dirty = true;
    this.view = view;
    if (!drew && !this.dirty && (reducedMotion() || now - this.last < 32)) return false;
    this.last = now;
    return this.draw();
  }

  // Keep the shader in page coordinates without allocating a page-high buffer.
  measure(stages) {
    const { canvas, renderer, uniforms: u } = this;
    const area = (this.viewer ? canvas.parentElement : document.querySelector('.page')).getBoundingClientRect();
    if (!area.width) return null;
    const home = canvas.parentElement.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 1.5) * sharpness();
    const tall = Math.min(area.height, window.innerHeight + STRIP * 3);
    const offset = Math.max(0, Math.min(area.height - tall, (Math.round(-area.top / STRIP) - 1.5) * STRIP));
    const size = [area.left - home.left, area.top - home.top, area.width, tall, scale].map((v) => Math.round(v * 100) / 100).join();
    if (size !== this.size) {
      this.size = size;
      Object.assign(canvas.style, { left: `${area.left - home.left}px`, width: `${area.width}px`, height: `${tall}px` });
      renderer.setSize(Math.round(area.width * scale), Math.round(tall * scale), false);
      this.places = null;
    }
    canvas.style.top = `${area.top - home.top + offset}px`;
    u.uScale.value = scale;
    u.uHeight.value = renderer.domElement.height + offset * scale;

    if (this.viewer) {
      const stage = stages[0], box = stage.host.getBoundingClientRect(), { camera } = stage;
      const away = stage.fitDistance / stage.zoomEased;
      const unit = box.height / 2 / (Math.tan((camera.fov * Math.PI) / 360) * away);
      u.uBoards.value = 1;
      u.uBoard.value[0].set(box.left + box.width / 2 - area.left, box.top + box.height / 2 - area.top, unit, stage.at.y);
      u.uAim.value[0].set(stage.at.x, stage.at.y + stage.fitTargetY, stage.at.z);
      u.uView.value.set(away, Math.sin(stage.pitch), Math.cos(stage.pitch));
      u.uOrbit.value.set(Math.cos(stage.angle), Math.sin(stage.angle));
      u.uTree.value.copy(stage.shared.uTree.value);
      return area;
    }
    const boxes = this.worlds.map((world) => world.host.getBoundingClientRect());
    const feet = this.worlds.map((world) => world.el.getBoundingClientRect().bottom - area.top);
    const where = boxes.map((b, i) => [b.left - area.left, b.top - area.top, b.width, feet[i]].map(Math.round)).join();
    u.uOrbit.value.set(shelf.cos, shelf.sin);
    if (this.places && where === this.where) return area;
    this.where = where;
    this.places = this.worlds.map((world) => placeOn(world.host));
    const { away, aim, tilt } = this.places[0];
    u.uView.value.set(away, Math.sin(tilt), Math.cos(tilt));
    u.uHalf.value = this.places[0].half;
    u.uTree.value.set(0, u.uHalf.value);
    // Models that share a board share its middle.
    const boards = [];
    this.places.forEach((place, i) => {
      const x = boxes[i].left + boxes[i].width / 2 - place.x * place.unit - area.left, y = boxes[i].top + boxes[i].height / 2 - area.top;
      if (!boards.length || Math.abs(y - boards.at(-1).y) > 4) boards.push({ x, y, unit: place.unit, rise: 0, top: boxes[i].top - area.top, foot: 0 });
      place.board = boards.at(-1);
      place.board.foot = Math.max(place.board.foot, feet[i]);
    });
    // Convert the page spacing to height at the wall in the front view.
    const wallScale = (away + Math.sin(tilt) * aim - Math.cos(tilt) * WALL_Z) / (away * Math.cos(tilt));
    boards.forEach((board, i) => {
      if (i) {
        // The light changes over in the gap between the captions of one board
        // and the models on the next, and carries on at the same height.
        const above = boards[i - 1], seam = (above.foot + board.top) / 2;
        u.uSeam.value[i - 1] = seam;
        board.rise = above.rise - wallScale * (board.y - above.y) / board.unit;
      }
      u.uBoard.value[i].set(board.x, board.y, board.unit, board.rise);
      u.uAim.value[i].set(0, aim + board.rise, 0);
    });
    u.uBoards.value = boards.length;
    return area;
  }

  draw(t = reducedMotion() ? 0 : performance.now() / 1000) {
    const { renderer, uniforms: u, casting } = this;
    // Include the neighbours just outside the screen: their shadows can still
    // fall into view, even while the models themselves are paused.
    const stages = this.worlds.filter((world) => this.viewer || world.near)
      .map((world) => world.stage).filter((stage) => stage && (stage.mode === 'viewer') === this.viewer);
    if (this.viewer && !stages.length) return false;
    const area = this.measure(stages);
    if (!area) return false;

    casting.clear();
    const balls = [];
    stages.slice(0, MOST).forEach((stage, i) => {
      if (!this.viewer) {
        const rise = this.places[this.worlds.findIndex((world) => world.stage === stage)].board.rise;
        if (stage.at.y !== rise) stage.dirty = true;
        stage.at.y = rise;
      }
      const yaw = stage.spin.rotation.y, { at, shared } = stage;
      u.uModel.value[i].set(at.x, at.y, at.z, stage.lampLight);
      u.uTurn.value[i].set(Math.cos(yaw), Math.sin(yaw));
      u.uRound.value[i] = stage.world.round ? 2 : 0.15;
      u.uPools.value[i].copy(shared.uPool.value);
      u.uPoolDepths.value[i].copy(shared.uDepths.value);
      casting.add(this.caster(stage));
      balls.push([at.x, at.y + 1.75, at.z, 3.5]);
    });
    u.uModels.value = Math.min(stages.length, MOST);
    if (!balls.length) balls.push([0, 0, 0, 1]);
    casting.updateMatrixWorld(true);
    u.uTime.value = t;
    this.shade.render(renderer, casting, balls);

    // The sheet replaces every pixel of the buffer.
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
    this.dirty = false;
    this.drawnLight = daylight.version;
    return true;
  }

  // A model's parts as the sun sees them, moving along with the real ones.
  caster(stage) {
    let group = this.casts.get(stage);
    if (!group) {
      group = new THREE.Group();
      const material = castMaterial(this.shade, stage.shared.uAt);
      for (const { mesh } of Object.values(stage.parts)) {
        const copy = new THREE.Mesh(mesh.geometry.userData.coarse, material);
        copy.matrix = mesh.matrix;
        copy.matrixAutoUpdate = false;
        copy.frustumCulled = false;
        group.add(copy);
      }
      if (stage.anime) group.add(...stage.anime.casters(this.shade, stage.shared.uAt));
      this.casts.set(stage, group);
    }
    group.rotation.y = stage.spin.rotation.y;
    return group;
  }
}

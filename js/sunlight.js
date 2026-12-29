// The light everything shares. The sun (or moon) shines through a tree and a
// plain window, so one function answers "how much of it reaches this point?"
// for the wall, the shelf, the clay and the water alike, and the pattern runs
// on unbroken from one to the next. Points are in shelf units: x along the
// shelf, y up from the wood, z towards the viewer.

import * as THREE from './vendor/three.bundle.min.js';
import { light, watchLight } from './daylight.js';

/** Where the wall stands behind the shelf (the back edge of the board). */
export const WALL_Z = -4.6;
const MIDDLE = [0, 1.2, -1];

export const lightUniforms = {
  uSun: { value: new THREE.Vector3(0, 1, 0) }, // towards the sun or moon
  uKeyLight: { value: new THREE.Vector3() },
  uRoom: { value: new THREE.Vector3() },
  uLamps: { value: 1 },
  uHaze: { value: 0 },
  uWinA: { value: new THREE.Vector4() },
  uWinB: { value: new THREE.Vector4() },
  tLeaves: { value: null },
};

watchLight(({ dir: [x, y, z], key, room, lamps, haze, aside }) => {
  const u = lightUniforms;
  u.uSun.value.set(x, y, z);
  u.uKeyLight.value.set(...key);
  u.uRoom.value.set(...room);
  u.uLamps.value = lamps;
  u.uHaze.value = haze;
  // Follow the light from a point back to the glass. The window turns a little
  // towards the sun, which is what slants the bars across the wall.
  const turn = aside * 0.4;
  const n = [-Math.sin(turn), 0, Math.cos(turn)], e = [Math.cos(turn), 0, Math.sin(turn)];
  const towards = x * n[0] + z * n[2];
  const along = (x * e[0] + z * e[2]) / towards, rise = y / towards;
  const a = e.map((v, i) => v - n[i] * along), b = [0, 1, 0].map((v, i) => v - n[i] * rise);
  const off = (v) => -(v[0] * MIDDLE[0] + v[1] * MIDDLE[1] + v[2] * MIDDLE[2]);
  // The pattern slides along as the sun moves, but always finds the shelf.
  u.uWinA.value.set(...a, off(a) + 9 * along + 1.1);
  u.uWinB.value.set(...b, off(b));
});

/* ---------- Leaves ---------- */

// The tree outside as one picture: red the boughs near the glass, green the
// smaller leaves behind them, blue all of it blurred, for light seen hanging in
// the air. Every twig is painted in its own grey. The shader shows only twigs
// darker than a limit, so moving that limit makes the tree thick or thin
// without the leaves ever lining up in a pattern.
const LEAF_TILE = 14;

function leafPicture(size = 768) {
  let seed = 4711;
  const random = (from = 0, to = 1) => { seed = (seed * 16807) % 2147483647; return from + (to - from) * (seed / 2147483647); };

  const layer = (width, draw) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = width;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, width);
    ctx.globalCompositeOperation = 'darken'; // the commonest twig wins
    ctx.lineCap = 'round';
    ctx.scale(width / LEAF_TILE, width / LEAF_TILE);
    // Whatever leaves one side comes back in on the other.
    draw((x, y, reach, grey, paint) => {
      ctx.fillStyle = ctx.strokeStyle = `rgb(${Array(3).fill(Math.round(grey * 255)).join(' ')})`;
      const cx = ((x % LEAF_TILE) + LEAF_TILE) % LEAF_TILE, cy = ((y % LEAF_TILE) + LEAF_TILE) % LEAF_TILE;
      for (const dx of [-LEAF_TILE, 0, LEAF_TILE]) for (const dy of [-LEAF_TILE, 0, LEAF_TILE]) {
        const px = cx + dx, py = cy + dy;
        if (px < -reach || py < -reach || px > LEAF_TILE + reach || py > LEAF_TILE + reach) continue;
        ctx.save();
        ctx.translate(px, py);
        paint(ctx);
        ctx.restore();
      }
    });
    const pixels = ctx.getImageData(0, 0, width, width).data;
    return Float32Array.from({ length: width * width }, (_, i) => pixels[i * 4] / 255);
  };

  const leaf = (put, x, y, angle, long, grey) => {
    const wide = long * random(0.2, 0.36), curl = long * random(-0.16, 0.16);
    put(x, y, long, grey, (ctx) => {
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(long * 0.25, -wide + curl, long * 0.7, -wide * 0.8 + curl, long, 0);
      ctx.bezierCurveTo(long * 0.7, wide * 0.8 + curl, long * 0.25, wide + curl, 0, 0);
      ctx.fill();
    });
  };
  // A stem that wanders, with leaves and side twigs wherever they happen to grow.
  const grow = (put, x, y, angle, { long, thick, size, step, grey, forks = 0 }) => {
    const droop = random(-0.05, 0.08);
    for (let run = 0; run < long;) {
      const gap = step * random(0.5, 1.5), k = 1 - run / long;
      const dx = Math.cos(angle) * gap, dy = Math.sin(angle) * gap;
      put(x, y, gap, grey, (ctx) => {
        ctx.lineWidth = thick * (0.3 + 0.7 * k);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(dx, dy);
        ctx.stroke();
      });
      x += dx;
      y += dy;
      run += gap;
      if (random() < 0.88) leaf(put, x, y, angle + (random() < 0.5 ? -1 : 1) * random(0.25, 1.35), size * random(0.55, 1.35), grey);
      if (forks && random() < 0.34) {
        const side = (random() < 0.5 ? -1 : 1) * random(0.45, 1.1);
        grow(put, x, y, angle + side, { long: long * random(0.3, 0.55), thick: thick * 0.55, size, step, grey: Math.min(0.84, grey + random(0, 0.16)), forks: forks - 1 });
      }
      angle += droop + random(-0.2, 0.2);
    }
    leaf(put, x, y, angle, size * random(0.7, 1.1), grey);
  };

  const near = layer(size, (put) => {
    for (let i = 0; i < 22; i++) {
      grow(put, random(0, LEAF_TILE), random(0, LEAF_TILE), random(-0.5, 1.3), { long: random(2.2, 4.6), thick: random(0.05, 0.13), size: random(0.5, 0.85), step: 0.24, grey: random(0.02, 0.8), forks: 2 });
    }
  });
  const half = size / 2;
  const far = layer(half, (put) => {
    for (let i = 0; i < 155; i++) {
      grow(put, random(0, LEAF_TILE), random(0, LEAF_TILE), random(0, 6.283), { long: random(0.5, 1.7), thick: 0.035, size: random(0.26, 0.46), step: 0.17, grey: random(0.02, 0.84), forks: 1 });
    }
  });

  // The sun is a disc, not a point: the further the leaf, the softer its edge.
  const soften = (src, width, radius) => {
    const r = Math.max(1, Math.round((radius * width) / LEAF_TILE));
    for (let pass = 0; pass < 2; pass++) {
      for (const [step, line] of [[1, width], [width, 1]]) {
        const out = new Float32Array(src.length);
        for (let l = 0; l < width; l++) {
          let sum = 0;
          for (let i = -r; i <= r; i++) sum += src[l * line + ((i + width) % width) * step];
          for (let i = 0; i < width; i++) {
            out[l * line + i * step] = sum / (2 * r + 1);
            sum += src[l * line + ((i + r + 1) % width) * step] - src[l * line + ((i - r + width) % width) * step];
          }
        }
        src = out;
      }
    }
    return src;
  };
  const sharp = soften(near, size, 0.045), soft = soften(far, half, 0.08);
  const air = soften(Float32Array.from(far, (v, i) => Math.min(v, near[(Math.floor(i / half) * size + (i % half)) * 2])), half, 0.17);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size), { data } = image;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    // The softer layers are drawn at half the size.
    const x0 = x >> 1, y0 = y >> 1, x1 = (x0 + (x & 1)) % half, y1 = (y0 + (y & 1)) % half;
    const between = (from) => (from[y0 * half + x0] + from[y0 * half + x1] + from[y1 * half + x0] + from[y1 * half + x1]) * 63.75;
    data[i * 4] = sharp[i] * 255;
    data[i * 4 + 1] = between(soft);
    data[i * 4 + 2] = between(air);
    data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function prepareLeaves() {
  if (lightUniforms.tLeaves.value) return;
  const t = new THREE.Texture(leafPicture());
  t.wrapS = t.wrapT = 1000; // RepeatWrapping
  t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  lightUniforms.tLeaves.value = t;
}

/* ---------- Shaders ---------- */

export const SUNLIGHT = /* glsl */ `
  uniform vec3 uSun, uKeyLight, uRoom;
  uniform vec4 uWinA, uWinB;
  uniform float uLamps, uHaze;
  uniform vec2 uTree; // the middle of the view along the shelf, and half its width
  uniform sampler2D tLeaves;

  vec2 atWindow(vec3 p) { return vec2(dot(uWinA.xyz, p) + uWinA.w, dot(uWinB.xyz, p) + uWinB.w); }
  // A gap h to either side of 0; s is how soft its edges are.
  float gap(float x, float h, float s) { return smoothstep(-s, s, x + h) - smoothstep(-s, s, x - h); }
  // Pairs of tall panes with thin bars, open down to the floor.
  float panes(vec2 q, float s) {
    float x = mod(q.x, 3.9) - 1.95, y = mod(q.y, 1.9) - 0.95;
    return gap(x, 1.65, s) * (1.0 - gap(x, 0.06, s)) * (1.0 - gap(y, 0.05, s)) * (1.0 - smoothstep(6.6 - s, 6.6 + s, q.y));
  }
  // A slow breeze that comes and goes, and a quicker flutter on top.
  vec2 breeze(vec2 q, float t, float slow) {
    float gust = 0.62 + 0.38 * sin(t * 0.23 + q.x * 0.13) * sin(t * 0.37 + 1.7);
    vec2 swing = vec2(sin(t * 0.71 * slow + q.y * 0.55), 0.7 * sin(t * 0.93 * slow + q.x * 0.6 + 1.3)) * 0.15 * gust / slow;
    return swing + 0.022 * gust * vec2(sin(t * 2.9 * slow + q.x * 3.1 + q.y * 1.7), cos(t * 2.4 * slow + q.y * 3.7));
  }
  // How thick the tree is: dense over the left half of the view, with a ragged
  // edge, and only a stray twig further right.
  float tree(float x, vec2 q) {
    x = (x - uTree.x) / uTree.y + 0.15 * sin(q.y * 0.83 + 0.6) + 0.09 * sin(q.y * 1.9 - q.x * 0.7 + 2.0);
    return mix(0.75, 0.13, smoothstep(-0.55, 0.3, x));
  }
  float past(float twig, float thick, float s) { return smoothstep(thick - s, thick + s, twig); }
  /** How much of the sun reaches a point, with a green tinge through thin leaves. */
  vec3 sunlight(vec3 p, float t) {
    vec2 q = atWindow(p), slow = breeze(q + 4.0, t, 0.66);
    float open = panes(q, 0.09), thick = tree(p.x, q);
    float near = texture2D(tLeaves, (q + breeze(q, t, 1.0)) / ${LEAF_TILE.toFixed(1)}).r;
    // The leaves behind, twice: turned and scaled, so nothing repeats.
    float mid = texture2D(tLeaves, (mat2(0.86, 0.51, -0.51, 0.86) * q * 0.94 + slow + 3.1) / ${LEAF_TILE.toFixed(1)}).g;
    float far = texture2D(tLeaves, (mat2(-0.42, 0.91, -0.91, -0.42) * q * 0.71 + slow * 0.8 + 8.3) / ${LEAF_TILE.toFixed(1)}).g;
    return open * mix(vec3(0.10, 0.13, 0.05), vec3(1.0), past(near, thick, 0.16))
      * mix(vec3(0.24, 0.28, 0.16), vec3(1.0), past(mid, thick, 0.18))
      * mix(vec3(0.45, 0.48, 0.37), vec3(1.0), past(far, thick * 0.9, 0.2));
  }
  /** The same, blurred: for light in the air and in rippled reflections. The
      picture is soft already, so one size of it will do. Choosing the size here
      keeps a line from showing where one shelf's view goes over to the next. */
  float softSunlight(vec2 q, float x, vec2 sway, float s) {
    return panes(q, s) * past(textureLod(tLeaves, (q + sway) / ${LEAF_TILE.toFixed(1)}, 1.0).b, tree(x, q) * 0.8, 0.2);
  }
  // Beams in the air between the eye and a surface, as through morning mist: a
  // few sheets of haze that run along the light and face the eye, so each beam
  // keeps a clear shape. None hang below the shelf, which keeps the sun off
  // what is underneath.
  vec3 beams(vec3 eye, vec3 ray, float reach, float floor_, float t) {
    vec3 n = normalize(ray - uSun * dot(ray, uSun)), middle = vec3(0.0, floor_ + 1.5, 0.0);
    vec2 sway = breeze(atWindow(eye + ray * dot(middle - eye, n) / dot(ray, n)), t, 1.0);
    float sum = 0.0;
    for (int i = 0; i < 3; i++) {
      float s = dot(middle + vec3(0.0, 0.0, 2.6 * float(i) - 3.4) - eye, n) / dot(ray, n);
      vec3 p = eye + ray * s;
      vec2 q = atWindow(p);
      // Strongest near the window, gone by the time it has crossed the room.
      float fade = smoothstep(-15.0, 5.0, dot(p - middle, uSun));
      // A beam comes through one gap in the tree and stays the same all along.
      float x = p.x - uSun.x * (p.y - floor_ - 3.0) / max(uSun.y, 0.35);
      // Some are brighter than their neighbours, and mist drifts through them.
      float shaft = smoothstep(-0.35, 0.75, sin(q.x * 1.7 + 0.5 * q.y + t * 0.05 + float(i) * 0.7) + 0.45 * sin(q.x * 4.1 - q.y * 0.9 - t * 0.07));
      float mist = 0.85 + 0.15 * sin(p.x * 0.7 + p.y * 0.9 - t * 0.21 + float(i) * 2.1);
      sum += softSunlight(q, x, sway, 0.22) * (0.16 + 0.84 * shaft) * mist * (i == 1 ? 2.3 : 0.8) * fade * smoothstep(0.0, 0.9, reach - s) * smoothstep(-0.6, 0.5, p.y - floor_);
    }
    return uKeyLight * uHaze * sum * 0.105;
  }
  // Light on the paper and the wood, where 1 shows them just as styles.css
  // paints them; open is how much of the room a spot faces.
  vec3 plainLight(float open, vec3 sun) { return (uRoom * 1.15 * open + uKeyLight * 0.7 * sun) / 1.25; }
  const vec3 PAPER = vec3(0.90, 0.75, 0.57);
`;

// Soft shadows from a picture of the scene as the sun sees it: sharp where
// things touch, wider the further the shadow falls.
export const SHADE = /* glsl */ `
  uniform highp sampler2DShadow tShade;
  uniform sampler2D tShadeFar;
  uniform mat4 uShade;
  uniform vec3 uShadeSize; // widths of the picture across and up, and its depth
  vec2 disc(int i, float n, float spin) {
    float r = sqrt((float(i) + 0.5) / n), a = float(i) * 2.39996 + spin;
    return r * vec2(cos(a), sin(a));
  }
  float shade(vec3 p, vec3 n) {
    vec3 q = (uShade * vec4(p + n * 0.018, 1.0)).xyz * 0.5 + 0.5;
    vec2 edge = step(vec2(0.0), q.xy) * step(q.xy, vec2(1.0));
    // What lies behind every model, like the wall, gets their shadows too.
    q.z = min(q.z, 1.0);
    // Tilt the picked points along with the surface, so it never shades itself.
    vec3 m = mat3(uShade) * n * uShadeSize;
    vec2 lean = clamp(m.xy / max(abs(m.z), 0.05) * sign(m.z), -2.5, 2.5) / uShadeSize.z;
    float spin = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float bias = 0.012 / uShadeSize.z, near = 0.0, hits = 0.0;
    for (int i = 0; i < 6; i++) {
      vec2 o = disc(i, 6.0, spin) * 0.16;
      float d = texture2D(tShadeFar, q.xy + o / uShadeSize.xy).r;
      if (d < q.z - bias * 2.0 - dot(o, lean)) { near += d; hits += 1.0; }
    }
    float lit = 1.0;
    if (hits > 0.0) {
      float wide = clamp((q.z - near / hits) * uShadeSize.z * 0.12, 0.012, 0.2);
      lit = 0.0;
      for (int i = 0; i < 12; i++) {
        vec2 o = disc(i, 12.0, spin) * wide;
        lit += texture(tShade, vec3(q.xy + o / uShadeSize.xy, q.z - bias - dot(o, lean))) / 12.0;
      }
    }
    // Neighbouring pixels picked other points: share what they found.
    lit -= dFdx(lit) * (mod(floor(gl_FragCoord.x), 2.0) - 0.5);
    lit -= dFdy(lit) * (mod(floor(gl_FragCoord.y), 2.0) - 0.5);
    return mix(1.0, clamp(lit, 0.0, 1.0), edge.x * edge.y);
  }
  float quickShade(vec3 p) {
    vec3 q = (uShade * vec4(p, 1.0)).xyz * 0.5 + 0.5;
    return q.z >= 1.0 ? 1.0 : texture(tShade, vec3(q.xy, q.z - 0.02 / uShadeSize.z));
  }
`;

// The water's surface: slow swells, short ripples, and rings around whatever
// stands in it. Gives height and slope, so the light bent by the surface and
// the light thrown on the floor below come from the very same waves.
export const WAVES = /* glsl */ `
  uniform vec4 uRings[8]; // x, z, radius, strength
  vec3 waves(vec2 p, float t) {
    const vec4 W[7] = vec4[7](
      vec4(2.9, 1.6, 0.0130, 0.0), vec4(-3.3, 4.4, 0.0105, 1.7), vec4(5.6, 5.6, 0.0084, 4.1), vec4(-10.9, 3.3, 0.0066, 2.3),
      vec4(4.0, -15.2, 0.0046, 5.2), vec4(18.3, 11.7, 0.0028, 0.9), vec4(-17.0, 24.7, 0.0015, 3.3));
    vec3 s = vec3(0.0);
    vec2 bend = 0.8 * vec2(sin(p.y * 2.1 + t * 0.21), sin(p.x * 1.8 - t * 0.17 + 2.0));
    for (int i = 0; i < 7; i++) {
      vec2 k = W[i].xy;
      float f = dot(k, p) - 0.42 * sqrt(length(k)) * t + W[i].w + bend.x + (mod(float(i), 2.0) * 2.0 - 1.0) * bend.y;
      s += W[i].z * vec3(sin(f), cos(f) * k);
    }
    for (int i = 0; i < 8; i++) {
      vec4 r = uRings[i];
      if (r.w <= 0.0) continue;
      vec2 o = p - r.xy;
      float l = max(length(o), 1e-3), d = l - r.z;
      float a = r.w * 0.0038 * exp(-max(d, 0.0) * 6.0) * smoothstep(0.0, 0.04, d);
      s += a * vec3(sin(d * 42.0 - t * 2.4), cos(d * 42.0 - t * 2.4) * 42.0 * o / l);
    }
    return s;
  }
`;

// From light to what the eye sees: bright spots roll off softly instead of
// clipping, shade stays open and colours stay full. Returns display values.
export const DEVELOP = /* glsl */ `
  vec3 develop(vec3 c) {
    c = max(c, 0.0);
    float m = max(c.r, max(c.g, c.b));
    float soft = m > 0.85 ? 0.85 + 0.45 * (1.0 - exp(-(m - 0.85) / 0.45)) : m;
    c = c * (soft / max(m, 1e-5)) * 0.8 + min(c, 1.3) * 0.2;
    c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float t = y > 0.55 ? 0.55 + 0.4 * (1.0 - exp(-(y - 0.55) / 0.4)) : y + 0.06 * (1.0 - y / 0.5) * step(y, 0.5) * smoothstep(0.0, 0.25, y);
    return clamp(t + (c - y) * pow(t / max(y, 0.05), 0.6) * 1.2, 0.0, 1.0);
  }
`;

/* ---------- The scene as the sun sees it ---------- */

const FLAT = 1024, SHARP = 2048;

/** Keeps the shadow picture for a set of round-ish models. */
export class ShadeMap {
  constructor(size = FLAT) {
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    depth.compareFunction = 515; // LessEqualCompare: the sampler answers lit or not
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthTexture: depth });
    this.size = size;
    this.uniforms = {
      tShade: { value: depth },
      tShadeFar: { value: this.target.texture },
      uShade: { value: new THREE.Matrix4() },
      uShadeSize: { value: new THREE.Vector3(1, 1, 1) },
    };
    this.camera = new THREE.PerspectiveCamera();
    this.x = new THREE.Vector3();
    this.y = new THREE.Vector3();
  }

  set sharp(sharp) { this.size = sharp ? SHARP : FLAT; }

  /** Aim along the light at balls [x, y, z, radius], then draw `scene`. */
  render(renderer, scene, balls) {
    const { x, y } = this, sun = lightUniforms.uSun.value;
    x.set(sun.z, 0, -sun.x).normalize();
    y.crossVectors(sun, x);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const [bx, by, bz, r] of balls) {
      [x, y, sun].forEach((axis, i) => {
        const d = axis.x * bx + axis.y * by + axis.z * bz;
        lo[i] = Math.min(lo[i], d - r);
        hi[i] = Math.max(hi[i], d + r);
      });
    }
    const [w, h, d] = hi.map((v, i) => v - lo[i]);
    const row = (axis, i, size, sign = 1) => [(2 * sign * axis.x) / size, (2 * sign * axis.y) / size, (2 * sign * axis.z) / size, (-sign * (hi[i] + lo[i])) / size];
    this.uniforms.uShade.value.set(...row(x, 0, w), ...row(y, 1, h), ...row(sun, 2, d, -1), 0, 0, 0, 1);
    this.uniforms.uShadeSize.value.set(w, h, d);
    // A long row of models gets a wide picture, and shelves above each other a
    // tall one, so the shadows stay as sharp as those of a single model.
    this.target.setSize(this.size * (w > 10 ? 2 : 1), this.size * (h > 10 ? 2 : 1));
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear();
    renderer.render(scene, this.camera);
    renderer.setClearColor(0x000000, 0);
  }
}

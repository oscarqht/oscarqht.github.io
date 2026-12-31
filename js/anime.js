// Dawn Boulevard as the anime-world skill would draw it: sunlight in two clear
// tones with blue shade between, leaves and grass that gather into lit and shaded
// clumps, one great cloud, and light that glows and falls in shafts. Colours and
// brushwork are the skill's own (https://github.com/oscarqht/anime-world-skill),
// brought down to the size of a toy. Unlike the clay of the other worlds this one
// is painted: its colours are what the eye sees, not amounts of light.

import { CLAY_VERTEX, NOISE, THREE } from './materials.js';
import { light, watchLight } from './daylight.js';
import { SHADE, SUNLIGHT, lightUniforms } from './sunlight.js';

const GROUND = 1.08; // how high the road lies

/* ---------- The colours of the hour ---------- */

const hex = (h) => (typeof h === 'string' ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) : h);

// lit and dim multiply a colour in the sun and in the shade, lift is the blue air
// added to the shade, and edge the thin warm line between the two. sky and earth
// tint what faces up or down, near and far are the mist, and cloud goes from its
// deepest shade to full sun. tone: colour kept, how far bright spots burn out,
// glow, shafts of light.
const LOOKS = {
  day: { lit: [1.16, 1.175, 1.195], dim: [0.63, 0.71, 0.87], lift: [0.04, 0.06, 0.105], edge: [1.06, 0.93, 0.92], sky: '#9cc8ff', earth: '#c9c4b4', near: '#becff0', far: '#f0f5fc', cloud: ['#8aa8e2', '#b6cdf2', '#ecf4ff', [1.14, 1.16, 1.2]], rays: [0.93, 0.975, 1], grade: [0.955, 1, 1.065], tone: [0.86, 0.9, 0.62, 0.64] },
  evening: { lit: [1.41, 1.15, 0.92], dim: [0.7, 0.67, 0.85], lift: [0.06, 0.045, 0.1], edge: [1.1, 0.8, 0.74], sky: '#a9a6e0', earth: '#eab894', near: '#cdb0cc', far: '#ffdcbc', cloud: ['#8d86c0', '#c99fc0', '#ffb59c', [1.06, 0.92, 0.76]], rays: [1, 0.85, 0.64], grade: [1, 0.985, 1.02], tone: [0.92, 0.78, 0.7, 0.7] },
  night: { lit: [0.64, 0.79, 1.08], dim: [0.265, 0.325, 0.51], lift: [0.02, 0.035, 0.085], edge: [0.92, 0.98, 1.12], sky: '#425596', earth: '#3c4066', near: '#3a4c86', far: '#6076b2', cloud: ['#25336a', '#374a84', '#5a6fae', '#93a8da'], rays: [0.74, 0.86, 1], grade: [0.96, 1, 1.05], tone: [0.78, 0.45, 0.85, 0.3] },
  rain: { lit: [0.9, 0.935, 0.985], dim: [0.66, 0.72, 0.86], lift: [0.02, 0.03, 0.06], edge: [1, 0.99, 0.99], sky: '#a9b8cc', earth: '#a8a8ac', near: '#a9b8ca', far: '#cfd9e3', cloud: ['#8f9fb4', '#a5b4c6', '#c0ccd8', '#dae2ea'], rays: [0.93, 0.97, 1], grade: [0.97, 1, 1.04], tone: [0.8, 0.25, 0.42, 0.05] },
  snow: { lit: [1.02, 1.05, 1.11], dim: [0.62, 0.7, 0.92], lift: [0.02, 0.035, 0.08], edge: [1.02, 0.97, 0.97], sky: '#b4c8ea', earth: '#c4cbd8', near: '#bccbe2', far: '#e4ebf4', cloud: ['#9dafcc', '#b9c8de', '#d6e0ee', '#f1f5fb'], rays: [0.93, 0.97, 1], grade: [0.96, 1, 1.05], tone: [0.84, 0.55, 0.52, 0.18] },
};
const HOURS = [[0, 'night'], [5.3, 'night'], [6.5, 'evening'], [8.2, 'day'], [15.8, 'day'], [17.5, 'evening'], [18.8, 'evening'], [20, 'night'], [24, 'night']];

const NAMES = { lit: 'uLit', dim: 'uDim', lift: 'uLift', edge: 'uEdge', sky: 'uSkyTint', earth: 'uEarthTint', near: 'uNear', far: 'uFar', rays: 'uRays', grade: 'uGrade' };
const flat = (look) => [...Object.keys(NAMES).flatMap((k) => hex(look[k])), ...look.cloud.flatMap(hex), ...look.tone];
const PAINTS = Object.fromEntries(Object.entries(LOOKS).map(([name, look]) => [name, flat(look)]));
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

const look = {
  ...Object.fromEntries(Object.values(NAMES).map((name) => [name, { value: new THREE.Vector3() }])),
  uCloud: { value: Array.from({ length: 4 }, () => new THREE.Vector3()) },
  uTone: { value: new THREE.Vector4() },
  uKey: { value: 1 }, // none while the sun and the moon change places
};

watchLight(({ minutes, weather, key }) => {
  const hour = minutes / 60, i = Math.max(1, HOURS.findIndex(([h]) => h > hour)), [from, a] = HOURS[i - 1], [to, b] = HOURS[i], k = (hour - from) / (to - from);
  const dark = (a === 'night') * (1 - k) + (b === 'night') * k;
  let paint = mix(PAINTS[a], PAINTS[b], k);
  if (weather !== 'clear') {
    paint = mix(paint, PAINTS[weather === 'snow' ? 'snow' : 'rain'], 0.9 * (1 - dark));
    if (weather === 'storm') paint = paint.map((v, k) => (k < 24 || (k > 29 && k < 42) ? v * (0.74 + 0.1 * dark) : v)); // all but the rays and the grade
  }
  Object.values(NAMES).forEach((name, k) => look[name].value.fromArray(paint, k * 3));
  look.uCloud.value.forEach((v, k) => v.fromArray(paint, 30 + k * 3));
  look.uTone.value.fromArray(paint, 42);
  look.uKey.value = Math.min(1, Math.max(...key) / 0.3);
});

/* ---------- What every brush shares ---------- */

const PAINTER = /* glsl */ `
  uniform vec3 uLit, uDim, uLift, uEdge, uSkyTint, uEarthTint, uNear, uFar, uCloud[4], uRays, uGrade, uAt;
  uniform vec4 uTone;
  uniform float uKey, uBeat; // uBeat: time in twelfths of a second, as in drawn animation
  uniform vec2 uYaw;
  uniform vec3 uLampsAt[6];
  vec3 toModel(vec3 w) { return vec3(w.x * uYaw.x - w.z * uYaw.y, w.y, w.x * uYaw.y + w.z * uYaw.x); }
  vec3 plus(vec3 c, vec3 light) { return pow(pow(max(c, 0.0), vec3(2.2)) + light, vec3(0.4545)); }
  // The window and its leaves dim the sun here less than they do elsewhere.
  float throughWindow(vec3 p) { return mix(0.45, 1.0, smoothstep(0.1, 0.45, dot(sunlight(p + uAt, uTime), vec3(0.333)))); }
  // Two tones, a warm edge, and blue shade that is never grey.
  vec3 anime(vec3 c, vec3 n, float open, float brush, float sun) {
    float facing = dot(n, uSun) + brush, m = smoothstep(0.0, 0.1, facing) * sun;
    vec3 lit = c * uLit * mix(0.88, 1.05, smoothstep(0.06, 0.72, facing));
    vec3 dim = c * uDim + uLift * (0.35 + 0.65 * dot(c, vec3(0.333)));
    dim += c * uSkyTint * max(n.y, 0.0) * 0.13 + c * uEarthTint * (max(-n.y, 0.0) * 0.16 + 0.03);
    c = mix(dim, lit, m);
    c = mix(c, c * uEdge, m * (1.0 - m) * 2.4);
    return c * mix(vec3(0.60, 0.55, 0.76), vec3(1.0), open);
  }
  // What the lamps give a leaf or a blade: a cone of light, as in the bake, and a
  // little around the lamp itself.
  float lampsAt(vec3 p, vec3 n) {
    float sum = 0.0;
    for (int i = 0; i < 6; i++) {
      vec3 to = uLampsAt[i] - p;
      float l = length(to), cone = smoothstep(0.62, 0.86, to.y / l);
      sum += (0.12 + cone) * (0.4 + 0.6 * max(dot(n, to / l), 0.0)) * min(2.3 / (l * l), 5.0);
    }
    return sum;
  }
  // Lamplight takes over from the moon's in pools with a clear edge, instead of
  // adding to it: blue and orange together would only make grey.
  vec3 lamplit(vec3 c, vec3 paint, float light) {
    return mix(c, paint * vec3(1.34, 1.02, 0.62) + 0.02, (0.25 * smoothstep(0.02, 0.3, light) + 0.7 * smoothstep(0.24, 0.62, light)) * smoothstep(0.9, 1.4, uLamps));
  }
  // The far end of the road is a hundred metres off, so it is paler, and mist
  // lies where the cloud begins.
  vec3 haze(vec3 c, vec3 l) {
    float far = smoothstep(1.2, -1.9, l.z), low = exp(-max(l.y - ${GROUND}, 0.0) * 5.0) * smoothstep(-0.25, -1.3, l.z);
    return mix(c, mix(uNear, uFar, far), clamp(0.5 * far * far + 0.85 * low, 0.0, 0.92));
  }
  // Bright spots burn out towards white, darks lean to violet, colour is held back.
  vec3 finish(vec3 c) {
    float top = max(c.r, max(c.g, c.b));
    c = min(mix(c, top * mix(vec3(1.0), uRays, 0.35), smoothstep(0.84, 1.34, top) * uTone.y), 1.0);
    float l = dot(c, vec3(0.3, 0.59, 0.11));
    c = mix(vec3(l), c, uTone.x);
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.14);
    c = mix(c, vec3(0.23, 0.22, 0.38) * min(1.0, uLit.g), 0.16 * (1.0 - smoothstep(0.0, 0.3, l)));
    return c * mix(uGrade, vec3(1.0), smoothstep(0.7, 1.0, l));
  }
`;

/* ---------- One great cloud ---------- */

// The cloud is a real volume, so it is whole from every side: a box of cells laid
// out in one picture, slice next to slice. Red is the distance to its surface,
// green and blue how much light gets there from the sun and from the sky.
const CELLS = [112, 80, 48], TILES = [8, 6], LOW = [-2.35, 0.62, -2.5], SPAN = [4.7, 3.1, 1.95];
const list = (values) => values.map((v) => v.toFixed(3)).join();
// Where it swells: x, height above the road, z, radius. A tower over a broad foot.
const SWELLS = [
  [-0.4, 0.45, -1.62, 0.62], [-0.55, 0.95, -1.66, 0.52], [-0.22, 1.02, -1.68, 0.46], [-0.45, 1.42, -1.7, 0.44], [-0.3, 1.82, -1.72, 0.42], [-0.64, 1.78, -1.7, 0.32], [-0.04, 1.62, -1.72, 0.32], [-0.42, 2.1, -1.74, 0.3],
  [0.36, 0.5, -1.66, 0.5], [0.58, 0.95, -1.7, 0.36], [0.9, 0.45, -1.7, 0.46], [1.12, 0.8, -1.74, 0.28], [1.36, 0.32, -1.72, 0.4], [1.76, 0.2, -1.74, 0.3],
  [-1.06, 0.45, -1.66, 0.46], [-1.2, 0.86, -1.7, 0.3], [-1.52, 0.32, -1.7, 0.36], [-1.86, 0.16, -1.74, 0.26],
  [-0.62, 0.06, -1.16, 0.26], [-0.1, 0.05, -1.08, 0.24], [0.4, 0.06, -1.2, 0.24], [0.9, 0.06, -1.32, 0.22], [-1.1, 0.05, -1.28, 0.22], [1.4, 0.05, -1.4, 0.2],
];

const VOLUME = /* glsl */ `
  const vec3 CELLS = vec3(${list(CELLS)}), LOW = vec3(${list(LOW)}), SPAN = vec3(${list(SPAN)});
  const vec2 TILES = vec2(${list(TILES)});
  vec4 volume(sampler2D slices, vec3 p) {
    vec3 q = (p - LOW) / SPAN * CELLS - 0.5;
    float z = clamp(q.z, 0.0, CELLS.z - 1.001), i = floor(z), j = i + 1.0;
    vec2 xy = clamp(q.xy, vec2(0.0), CELLS.xy - 1.0) + 0.5, all = TILES * CELLS.xy;
    return mix(textureLod(slices, (vec2(mod(i, TILES.x), floor(i / TILES.x)) * CELLS.xy + xy) / all, 0.0),
      textureLod(slices, (vec2(mod(j, TILES.x), floor(j / TILES.x)) * CELLS.xy + xy) / all, 0.0), z - i);
  }
  float away(float red) { return (0.5 - red) * 0.4; }
  vec3 cellAt(vec2 pixel) {
    vec2 tile = floor(pixel / CELLS.xy);
    return LOW + SPAN * (vec3(pixel - tile * CELLS.xy, tile.x + tile.y * TILES.x + 0.5) / CELLS);
  }
  vec3 dice3(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
`;

// Grown once: swells melted into one body, then puffs upon puffs.
const GROW = /* glsl */ `
  uniform vec4 uSwells[${SWELLS.length}];
  ${VOLUME}
  float puffs(vec3 p) {
    vec3 i = floor(p), f = p - i;
    float d = 1.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 g = vec3(x, y, z), o = g + 0.1 + 0.8 * dice3(i + g + 40.0) - f;
      d = min(d, dot(o, o));
    }
    return 1.0 - sqrt(d);
  }
  void main() {
    vec3 p = cellAt(gl_FragCoord.xy);
    vec3 bent = p + 0.05 * sin(p.yzx * 5.3 + 1.0) + 0.03 * sin(p.zxy * 9.7);
    float d = 1.0;
    for (int i = 0; i < ${SWELLS.length}; i++) {
      vec4 s = uSwells[i];
      float a = length((bent - s.xyz) / vec3(1.0, 0.92, 0.88)) - s.w, h = clamp(0.5 + 0.5 * (d - a) / 0.14, 0.0, 1.0);
      d = mix(d, a, h) - 0.14 * h * (1.0 - h);
    }
    float up = smoothstep(${GROUND}, ${GROUND + 0.5}, p.y);
    d -= (0.6 + 0.4 * up) * (0.21 * (puffs(bent * 2.5) - 0.42) + 0.085 * (puffs(bent * 5.6 + 7.0) - 0.42) + 0.022 * (puffs(bent * 12.0 + 3.0) - 0.42));
    // Flat underneath, as clouds of this kind are.
    d = max(d, ${GROUND - 0.2} + 0.05 * sin(p.x * 3.1) - p.y);
    gl_FragColor = vec4(clamp(0.5 - d / 0.4, 0.0, 1.0), 0.0, 0.0, 1.0);
  }
`;

// Drawn again whenever the sun has moved: how much of its light, and of the sky's,
// gets to every cell.
const LIGHTEN = /* glsl */ `
  uniform sampler2D tField;
  uniform vec3 uCloudSun;
  ${VOLUME}
  void main() {
    vec3 p = cellAt(gl_FragCoord.xy);
    float red = volume(tField, p).r, sun = 0.0, sky = 0.0, s = 0.03;
    if (away(red) < 0.12) {
      for (int i = 0; i < 11; i++) {
        sun += smoothstep(0.02, -0.03, away(volume(tField, p + uCloudSun * s).r)) * s * 0.3;
        if (i < 7) sky += smoothstep(0.02, -0.03, away(volume(tField, p + vec3(0.0, s * 1.2, 0.0)).r)) * s * 0.36;
        s *= 1.3;
      }
    }
    gl_FragColor = vec4(red, exp(-sun * 13.0), exp(-sky * 5.0), 1.0);
  }
`;

// What the eye meets on its way: the light it finds in the cloud, and how much of
// the view the cloud takes.
const CLOUD = /* glsl */ `
  uniform sampler2D tCloud;
  uniform vec3 uCloudSun;
  ${VOLUME}
  float soft3(vec3 p) {
    vec3 i = floor(p), f = p - i;
    f = f * f * (3.0 - 2.0 * f);
    vec4 e = vec4(0.0, 1.0, 0.0, 0.0);
    #define AT(o) dice3(i + o + 9.0).x
    return mix(mix(mix(AT(e.xxx), AT(e.yxx), f.x), mix(AT(e.xyx), AT(e.yyx), f.x), f.y), mix(mix(AT(e.xxy), AT(e.yxy), f.x), mix(AT(e.xyy), AT(e.yyy), f.x), f.y), f.z);
  }
  // Small curls on the surface, too fine for the cells. They roll upwards.
  float curls(vec3 p) {
    vec3 q = p * 9.0 + vec3(0.0, -uBeat * 0.09, uBeat * 0.04);
    return 0.042 * (0.62 - abs(soft3(q) * 2.0 - 1.0)) + 0.018 * (0.62 - abs(soft3(q * 2.3 + 5.0) * 2.0 - 1.0));
  }
  // The whole cloud drifts to and fro, and swells a little on its way.
  vec3 meet(vec3 from, vec3 ray, float far, int steps, float fine) {
    from -= vec3(0.13 * sin(uBeat * 0.21), 0.025 * sin(uBeat * 0.33 + 1.0), 0.0);
    ray += (step(0.0, ray) * 2.0 - 1.0) * 1e-5;
    vec3 a = (LOW - from) / ray, b = (LOW + SPAN - from) / ray, lo = min(a, b), hi = max(a, b);
    float s = max(max(lo.x, max(lo.y, lo.z)), 0.0), end = min(min(hi.x, min(hi.y, hi.z)), far), light = 0.0, clear = 1.0, where = 0.0;
    for (int i = 0; i < 56; i++) {
      if (i >= steps || s >= end || clear < 0.04) break;
      vec3 p = from + ray * s;
      p += 0.022 * sin(p.yzx * 4.1 + uBeat * vec3(0.31, 0.23, 0.27));
      vec4 v = volume(tCloud, p);
      float d = away(v.r), run = max(d * 0.8, 0.018);
      if (d < 0.07) {
        if (fine > 0.5) d -= curls(p);
        float there = smoothstep(0.012, -0.03, d);
        if (there > 0.0) {
          run = 0.02;
          vec3 q = p + uCloudSun * 0.05;
          float facing = (away(volume(tCloud, q).r) - (fine > 0.5 ? curls(q) : 0.0) - d) / 0.05;
          float sun = v.g * smoothstep(-0.25, 0.5, facing), some = clear * (1.0 - exp(-there * run * 75.0));
          light += some * (0.83 * sun + 0.17 * v.b * smoothstep(${GROUND - 0.3}, ${GROUND + 1.2}, p.y));
          where += some * s;
          clear -= some;
        } else run = max(min(run, d * 0.7), 0.01);
      }
      s += run;
    }
    return vec3(vec2(light, where) / max(1.0 - clear, 1e-3), smoothstep(0.03, 0.9, 1.0 - clear));
  }
  // Four tones from shade to sun, paler towards the foot.
  vec3 cloudTint(float light, float height) {
    vec3 c = mix(uCloud[0], uCloud[1], smoothstep(0.04, 0.24, light));
    c = mix(c, uCloud[2], smoothstep(0.30, 0.46, light));
    c = mix(c, uCloud[3], smoothstep(0.52, 0.72, light));
    return mix(c, uFar, 0.6 * exp(-max(height - ${GROUND}, 0.0) * 4.0));
  }
  /** Lays the cloud over something that stands in it or behind it. */
  vec3 inCloud(vec3 c, vec3 at) {
    vec3 eye = toModel(cameraPosition), ray = at - eye;
    if (at.z > LOW.z + SPAN.z && eye.z > at.z) return c;
    float far = length(ray);
    vec3 k = meet(eye, ray / far, far, 26, 0.0);
    return mix(c, cloudTint(k.x, at.y), k.z);
  }
`;

const LOOK_AT_CLOUD = /* glsl */ `
  uniform mat4 uUnproject;
  uniform float uTime;
  varying vec2 vUv;
  ${SUNLIGHT}
  ${PAINTER}
  ${CLOUD}
  void main() {
    vec4 far = uUnproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec3 eye = toModel(cameraPosition), ray = normalize(toModel(far.xyz / far.w - cameraPosition));
    vec3 k = meet(eye, ray, 1e3, 56, 1.0), at = cameraPosition + normalize(far.xyz / far.w - cameraPosition) * k.y;
    if (k.z <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec3 c = finish(cloudTint(k.x * mix(0.62, 1.0, throughWindow(at)) * mix(0.35, 1.0, uKey), at.y));
    gl_FragColor = vec4(plus(c, beams(cameraPosition + uAt, normalize(at - cameraPosition), k.y, uAt.y, uTime) * 0.4), 1.0) * k.z;
  }
`;

/* ---------- Everything that was modelled ---------- */

const GRASS = /* glsl */ `
  uniform vec3 uRamp[7], uSunHere;
  float drift(vec2 p) { return (vnoise(p) * 0.5 + vnoise(p * 2.03 + 11.3) * 0.25 + vnoise(p * 4.1 + 5.7) * 0.125) / 0.875; }
  // One field of light and shade for the ground and for every blade that grows on
  // it. That is why tufts melt into the meadow.
  float tuft(vec2 p) { return drift(p * 5.6 + 17.0); }
  float meadow(vec2 p, float slope) {
    vec2 s = normalize(uSunHere.xz);
    float a = drift(p * vec2(0.42, 0.7) + 3.7), b = drift(p * vec2(1.7, 2.6) + 8.1) - 0.5, c = drift(p * 9.5 + 2.2) - 0.5;
    float v = 0.65 + clamp(slope, -0.4, 0.4) * 1.1 + (a - 0.5) * 1.1 + (smoothstep(0.4, 0.58, a) - 0.5) * 0.2 + b * 1.1 + c * 0.34 + (tuft(p) - tuft(p + s * 0.08)) * 1.25;
    float k = clamp(v, 0.0, 1.0);
    v = mix(v, k * k * (3.0 - 2.0 * k), 0.4);
    return v > 0.66 ? 0.66 + (v - 0.66) * 0.55 : v;
  }
  vec3 green(float v) {
    v = clamp(v, 0.0, 0.9999) * 6.0;
    int i = int(v);
    return mix(uRamp[i], uRamp[i + 1], smoothstep(0.15, 0.85, fract(v)));
  }
  vec3 grassLit(vec3 c, float sun) { return mix(c * uDim * vec3(1.02, 1.10, 0.84) + uLift * vec3(0.5, 0.75, 0.55), c * uLit * 0.9, sun); }
`;

const SOLID_FRAGMENT = /* glsl */ `
  uniform sampler2D tPaint, tSky, tLamps;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vN, vW, vP, vL;
  ${NOISE}
  ${SUNLIGHT}
  ${SHADE}
  ${PAINTER}
  ${CLOUD}
  ${GRASS}
  void main() {
    vec3 n = normalize(vN), up = toModel(n), v = cameraPosition - vW;
    float reach = length(v);
    v /= reach;
    vec3 paint = pow(texture2D(tPaint, vUv).rgb, vec3(0.4545));
    float open = smoothstep(0.02, 0.42, dot(texture2D(tSky, vUv).rgb, vec3(0.333)));
    vec2 q = abs(up.y) > 0.6 ? vL.xz : abs(up.x) > abs(up.z) ? vL.zy : vL.xy;
    float brush = vnoise(q * vec2(5.0, 9.0)) - 0.5, bristle = vnoise(q * vec2(16.0, 34.0) + 7.0) - 0.5;
    float sun = smoothstep(0.25, 0.75, shade(vP, n) + brush * 0.12) * throughWindow(vP) * uKey;
    vec3 c = anime(paint * (1.0 + brush * 0.10 + bristle * 0.06), n, open, bristle * 0.1, sun);
    // The lawns are the only things painted this green.
    float lawn = smoothstep(0.2, 0.32, paint.g - paint.b + brush * 0.1);
    if (lawn > 0.0) c = mix(c, grassLit(green(meadow(vL.xz, dot(up, uSunHere) - uSunHere.y) - 0.07 + bristle * 0.12), sun) * mix(vec3(0.66, 0.66, 0.82), vec3(1.0), open), lawn);
    c += uLit * pow(1.0 - max(dot(n, v), 0.0), 4.0) * max(dot(n, uSun) + 0.3, 0.0) * 0.1 * sun;
    // A thin line where one face turns into the next.
    c = mix(c, c * vec3(0.46, 0.41, 0.56), 0.45 * smoothstep(0.3, 1.1, length(fwidth(n))) * (1.0 - lawn));
    // Lamps are off by day, but their glass is still bright.
    float glass = 1.0 - smoothstep(0.0, 0.12, max(paint.r, max(paint.g, paint.b)));
    vec3 lamps = texture2D(tLamps, vUv).rgb * 2.0;
    c = plus(lamplit(c, paint, lamps.r / max(pow(paint.r, 2.2), 0.03) * (1.0 - glass)), lamps * uLamps * glass);
    c = finish(inCloud(haze(c, vL), vL));
    gl_FragColor = vec4(plus(c, beams(cameraPosition + uAt, -v, reach, uAt.y, uTime) * 0.4), 1.0);
  }
`;

/* ---------- Leaves ---------- */

// Clumps of leaves on cards that always face the eye. A card is lit as the part of
// the crown it belongs to, so the crown falls into lit and shaded clumps.
const CELL = 256;
const PETALS = ['#fffdf6', '#ffd3df', '#ffe488'];

function leafPicture(rnd) {
  const canvas = Object.assign(document.createElement('canvas'), { width: CELL * 2, height: CELL * 2 }), g = canvas.getContext('2d');
  const cell = (i, n, reach, from, to, wide) => {
    g.save();
    g.beginPath();
    g.rect((i % 2) * CELL, (i >> 1) * CELL, CELL, CELL);
    g.clip();
    g.translate((i % 2) * CELL + CELL / 2, (i >> 1) * CELL + CELL / 2);
    for (let k = 0; k < n; k++) {
      const a = rnd(0, 6.283), r = reach * rnd(0, 1) ** 0.62, l = rnd(from, to), w = l * wide, tone = Math.floor(rnd(70, 240));
      g.save();
      g.translate(Math.cos(a) * r, Math.sin(a) * r * 0.86);
      g.rotate(a * 0.5 + rnd(-1.1, 1.1));
      g.fillStyle = `rgb(${tone} ${tone} ${tone})`;
      g.beginPath();
      g.moveTo(-l / 2, 0);
      g.quadraticCurveTo(-l * 0.1, -w, l / 2, 0);
      g.quadraticCurveTo(-l * 0.1, w, -l / 2, 0);
      g.fill();
      g.restore();
    }
    g.restore();
  };
  cell(0, 74, 98, 34, 58, 0.36); // broad leaves
  cell(1, 90, 100, 28, 48, 0.34); // finer ones
  cell(2, 170, 104, 16, 34, 0.46); // bushes
  // And a flower, for the grass.
  g.translate(CELL * 1.5, CELL * 1.5);
  for (let k = 0; k < 7; k++) {
    g.rotate((Math.PI * 2) / 7);
    g.fillStyle = k % 2 ? '#e8e8e8' : '#d0d0d0';
    g.beginPath();
    g.ellipse(0, -62, 30, 50, 0, 0, 7);
    g.fill();
  }
  g.fillStyle = '#808080';
  g.beginPath();
  g.arc(0, 0, 24, 0, 7);
  g.fill();
  const t = new THREE.Texture(canvas);
  t.flipY = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

// One geometry out of many small pieces: `each` has the numbers of a piece, `spread`
// says which of them, or which constants of its own, every corner of it gets.
function pieces(each, wide, corners, faces, spread) {
  const many = each.length / wide, geo = new THREE.BufferGeometry(), index = new Array(many * faces.length);
  for (const [name, from] of Object.entries(spread)) {
    const values = new Float32Array(many * corners.length * from.length);
    let k = 0;
    for (let i = 0; i < each.length; i += wide) for (const own of corners) for (const pick of from) values[k++] = pick < 0 ? own[~pick] : each[i + pick];
    geo.setAttribute(name, new THREE.Float32BufferAttribute(values, from.length));
  }
  for (let i = 0; i < index.length; i++) index[i] = Math.floor(i / faces.length) * corners.length + faces[i % faces.length];
  return geo.setIndex(index);
}

function leafGeometry({ trees, bushes, pads, flowers, greens }, rnd) {
  const cards = [], colours = greens.map((l) => l.map(hex));
  const card = ([x, y, z], size, [nx, ny, nz], open, [r, g, b], cell) => { cards.push(x, y, z, size, nx, ny, nz, open, r, g, b, cell + rnd(0.02, 0.97)); };
  const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
  // A ball of cards. `round` leans their light towards the whole crown's.
  const blob = (c, size, n, s, palette, cell, round, crown = c) => {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.283), u = rnd(-0.75, 1), q = Math.sqrt(1 - u * u), r = rnd(0.42, 1) ** 0.5;
      const d = [q * Math.cos(a), u, q * Math.sin(a)], p = d.map((v, k) => c[k] + v * size[k] * r);
      const out = unit([p[0] - crown[0], p[1] - crown[1] + 0.25 * size[1], p[2] - crown[2]]);
      const pale = rnd(-0.05, 0.07), colour = palette[Math.floor(rnd(0, palette.length))].map((v) => v + (1 - v) * pale);
      card(p, s * rnd(0.75, 1.25), unit(d.map((v, k) => v * (1 - round) + out[k] * round)), Math.min(1, 0.3 + 0.55 * r * (0.5 + 0.5 * u) + 0.35 * (r - 0.6)), colour, cell);
    }
  };
  const BLOBS = 13;
  for (const [x, y, z, h, r, pick] of trees) {
    const crown = [x, y + h * 0.64, z], many = Math.round((h > 1.03 ? 430 : 300) / BLOBS);
    for (let i = 0; i < BLOBS; i++) {
      const a = i * 2.399, u = 1 - (2 * (i + 0.5)) / BLOBS, q = Math.sqrt(1 - u * u) * rnd(0.55, 0.8) * r, s = r * rnd(0.34, 0.5);
      blob([crown[0] + Math.cos(a) * q, crown[1] + u * h * 0.26, crown[2] + Math.sin(a) * q], [s, s * 0.72, s], many, 0.104, colours[pick], i % 3 ? 1 : 0, 0.42, crown);
    }
  }
  for (const [x, y, z, r, pick] of bushes) blob([x, y + r * 0.75, z], [r, r * 0.85, r], Math.round(320 * r + 14), 0.036 + 0.45 * r, colours[pick], 2, 0.3);
  for (const [x, y, z, ...size] of pads) blob([x, y + 0.02, z], size, 24, 0.058, colours[3], 1, 0.15);
  for (const [x, y, z, pick] of flowers) card([x, y, z], rnd(0.042, 0.06), [0, 0.95, 0.3], 1, hex(PETALS[pick]), 3);
  return pieces(cards, 12, [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], [0, 1, 2, 0, 2, 3], { position: [0, 1, 2], corner: [~0, ~1, 3], face: [4, 5, 6, 7], tint: [8, 9, 10, 11] });
}

const CARD = /* glsl */ `
  attribute vec3 corner;
  attribute vec4 face, tint;
  varying vec2 vUv;
  vec3 cardAt(vec3 to) {
    float turn = fract(tint.w), way = dot(position, vec3(2.8, 1.6, 2.2)), sway = sin(uBeat * 1.7 + way) * 0.6 + sin(uBeat * 2.9 + way * 2.3) * 0.4;
    vec3 at = (modelMatrix * vec4(position, 1.0)).xyz, f = normalize(to - at), r = normalize(cross(vec3(0.0, 1.0, 0.0), f));
    float a = turn * 6.283 + sway * 0.07, cell = floor(tint.w);
    vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * corner.xy;
    vUv = (vec2(mod(cell, 2.0), floor(cell / 2.0)) + vec2(corner.x + 0.5, 0.5 - corner.y) * 0.98 + 0.01) * 0.5;
    return at + (r * q.x + cross(f, r) * q.y) * corner.z + vec3(-0.8, 0.1, 0.3) * sway * 0.006;
  }
`;

const LEAF_VERTEX = /* glsl */ `
  uniform float uBeat;
  varying vec3 vP, vL, vN, vC, vMiddle;
  varying float vOpen;
  invariant gl_Position;
  ${CARD}
  void main() {
    vP = cardAt(cameraPosition);
    vMiddle = (modelMatrix * vec4(position, 1.0)).xyz;
    vL = position;
    vN = mat3(modelMatrix) * face.xyz;
    vOpen = face.w;
    vC = tint.rgb;
    gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
  }
`;

// Leaves get smaller than a pixel far away; keep the crowns as full as they are.
const LEAF_SHAPE = /* glsl */ `
  uniform sampler2D tLeaf;
  varying vec2 vUv;
  vec2 leaf() {
    vec4 t = texture2D(tLeaf, vUv);
    vec2 a = dFdx(vUv) * ${CELL * 2}.0, b = dFdy(vUv) * ${CELL * 2}.0;
    float full = t.a * (1.0 + 0.28 * max(0.0, 0.5 * log2(max(dot(a, a), dot(b, b)))));
    return vec2(t.r / max(t.a, 0.3), clamp((full - 0.5) / max(fwidth(full), 0.002) + 0.5, 0.0, 1.0));
  }
`;

const LEAF_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec3 vP, vL, vN, vC, vMiddle;
  varying float vOpen;
  uniform vec3 uSide;
  ${LEAF_SHAPE}
  ${SUNLIGHT}
  ${SHADE}
  ${PAINTER}
  ${CLOUD}
  void main() {
    float tone = leaf().x;
    vec3 clump = normalize(vN), n = normalize(clump + (vec3(tone, fract(tone * 7.3), fract(tone * 3.7)) - 0.5) * 0.55);
    vec3 p = mix(vMiddle, vP, 0.65) + clump * 0.055;
    float shadow = 0.28 * quickShade(p) + 0.18 * (quickShade(p + vec3(0.016, 0.006, 0.0)) + quickShade(p + vec3(-0.006, 0.016, 0.0)) + quickShade(p + vec3(-0.012, -0.006, 0.01)) + quickShade(p + vec3(0.006, -0.016, -0.01)));
    float facing = dot(n, uSide), sun = smoothstep(-0.02, 0.1, facing) * smoothstep(0.2, 0.7, shadow) * throughWindow(vMiddle) * uKey;
    vec3 paint = vC * (0.86 + 0.26 * tone);
    vec3 dim = paint * uDim * vec3(0.86, 0.96, 1.14) + uLift * vec3(0.7, 0.95, 1.35);
    vec3 lit = mix(paint * uLit * 0.86, paint * uLit * vec3(1.16, 1.12, 0.96) + vec3(0.05, 0.045, 0.0), smoothstep(0.42, 0.6, facing + (tone - 0.5) * 0.35));
    vec3 c = mix(dim, lit, sun);
    c = mix(c * vec3(0.74, 0.76, 0.94), c, clamp(vOpen + 0.25 * sun, 0.0, 1.0));
    c = mix(c, c * uEdge, sun * (1.0 - sun) * 1.4);
    c = lamplit(c, paint, lampsAt(vL, toModel(n)));
    c = finish(inCloud(haze(c, vL), vL));
    vec3 v = cameraPosition - vP;
    float reach = length(v);
    gl_FragColor = vec4(plus(c, beams(cameraPosition + uAt, -v / reach, reach, uAt.y, uTime) * 0.4), 1.0);
  }
`;

/* ---------- Grass ---------- */

const RAMP = ['#3c613a', '#517c3d', '#729843', '#94b046', '#b2c250', '#cdd35f', '#e6e083'];

/** Blades, sown evenly over whatever ground the lawns have. */
function grassGeometry(ground, lawns, many, rnd) {
  const p = ground.attributes.position.array, tri = ground.index.array, soil = [], sums = [];
  let area = 0;
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i] * 3, tri[i + 1] * 3, tri[i + 2] * 3], [x, y, z] = [0, 1, 2].map((k) => (p[a + k] + p[b + k] + p[c + k]) / 3);
    if (!lawns.some(([x0, x1, z0, z1, top]) => x > x0 && x < x1 && z > z0 && z < z1 && y < top)) continue;
    const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
    if (n[1] < 0.75 * l) continue;
    area += l;
    soil.push([a, b, c, n[0] / l, n[2] / l]);
    sums.push(area);
  }
  const blades = [];
  for (let i = 0; i < many; i++) {
    const pick = rnd(0, area);
    let lo = 0, hi = sums.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sums[m] < pick) lo = m + 1; else hi = m; }
    const [a, b, c, sx, sz] = soil[lo];
    let u = rnd(0, 1), v = rnd(0, 1);
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const [x, y, z] = [0, 1, 2].map((k) => p[a + k] + (p[b + k] - p[a + k]) * u + (p[c + k] - p[a + k]) * v);
    const edge = Math.max(...lawns.map(([x0, x1, z0, z1]) => Math.min(x - x0, x1 - x, z - z0, z1 - z)));
    // Which way it bends, how tall it is, and a number for its luck.
    blades.push(x, y, z, rnd(0, 6.283), rnd(0.6, 1.25) * (0.45 + 0.55 * Math.min(1, Math.max(0, edge) / 0.12)), rnd(0, 1), sx, sz);
  }
  return pieces(blades, 8, [[-0.8, 0], [0.8, 0], [-0.9, 0.5], [0.9, 0.5], [0, 1]], [0, 1, 3, 0, 3, 2, 2, 3, 4], { position: [0, 1, 2], blade: [3, 4, 5, ~1], shape: [~0, 6, 7] });
}

const GRASS_VERTEX = /* glsl */ `
  attribute vec4 blade;
  attribute vec3 shape;
  uniform float uTime;
  varying vec3 vP, vL, vC;
  ${NOISE}
  ${SUNLIGHT}
  ${PAINTER}
  ${GRASS}
  void main() {
    float up = blade.w, luck = blade.z, other = fract(blade.x * 7.13), clump = smoothstep(0.32, 0.68, tuft(position.xz));
    float tall = 0.105 * blade.y * (0.45 + 0.95 * clump);
    vec2 way = vec2(cos(blade.x), sin(blade.x));
    float gust = smoothstep(0.35, 0.75, vnoise(position.xz * 0.9 + vec2(uBeat * 0.35, -uBeat * 0.1))), flutter = sin(uBeat * 3.1 + position.x * 9.0 + position.z * 6.0 + blade.x);
    vec2 bend = way * (0.2 + 0.34 * other) + vec2(-0.92, 0.38) * (0.08 + 0.35 * gust + 0.05 * flutter);
    float most = min(length(bend), 1.4);
    vec3 p = position;
    p.xz += bend * tall * up * up;
    p.y += tall * up * (1.0 - 0.32 * most * up) - 0.006;
    vP = (modelMatrix * vec4(p, 1.0)).xyz;
    vec3 across = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vP += across * shape.x * (0.008 + 0.004 * other);
    float v = meadow(position.xz, dot(normalize(vec3(shape.y, 1.0, shape.z)), uSunHere) - uSunHere.y);
    v += up * up * (0.13 + 0.1 * (luck - 0.35) + 0.12 * step(0.9, other)) - (1.0 - up) * (0.1 + 0.05 * other) + (luck - 0.5) * 0.07 + up * (gust - 0.4) * 0.09;
    vC = green(v);
    vL = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
  }
`;

const GRASS_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec3 vP, vL, vC;
  ${NOISE}
  ${SUNLIGHT}
  ${SHADE}
  ${PAINTER}
  ${CLOUD}
  ${GRASS}
  void main() {
    float sun = smoothstep(0.25, 0.7, quickShade(vP + vec3(0.0, 0.03, 0.0))) * throughWindow(vP) * uKey;
    vec3 c = lamplit(grassLit(vC, sun), vC, lampsAt(vL, vec3(0.0, 1.0, 0.0)));
    c = finish(inCloud(haze(c, vL), vL));
    vec3 v = cameraPosition - vP;
    float reach = length(v);
    gl_FragColor = vec4(plus(c, beams(cameraPosition + uAt, -v / reach, reach, uAt.y, uTime) * 0.4), 1.0);
  }
`;

/* ---------- Light in the air ---------- */

// Shafts of sunlight between the trees. Walk from the eye to whatever it sees and
// ask along the way whether the sun gets there; then let the light through in bands
// that run along the sun and face the eye, so every shaft keeps a clear shape.
const SHAFTS = /* glsl */ `
  uniform sampler2D tDepth;
  uniform mat4 uUnproject;
  uniform float uTime;
  varying vec2 vUv;
  ${NOISE}
  ${SUNLIGHT}
  ${SHADE}
  ${PAINTER}
  void main() {
    float z = texture2D(tDepth, vUv).x;
    vec4 end = uUnproject * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
    vec3 way = end.xyz / end.w - cameraPosition, ray = normalize(way), eye = toModel(cameraPosition), here = toModel(ray) + 1e-5;
    vec3 a = (vec3(-2.4, ${GROUND}, -1.6) - eye) / here, b = (vec3(2.4, ${GROUND + 2.4}, 2.3) - eye) / here, lo = min(a, b), hi = max(a, b);
    float from = max(max(lo.x, max(lo.y, lo.z)), 0.0), to = min(min(hi.x, min(hi.y, hi.z)), z < 1.0 ? length(way) : 1e3), sum = 0.0;
    if (to > from) {
      float pace = (to - from) / 20.0, start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      for (int i = 0; i < 20; i++) {
        vec3 p = cameraPosition + ray * (from + (float(i) + start) * pace), l = toModel(p);
        vec2 rim = smoothstep(vec2(2.4), vec2(1.4), abs(l.xz));
        sum += quickShade(p) * rim.x * rim.y * smoothstep(${GROUND + 2.4}, ${GROUND + 1.3}, l.y) * pace;
      }
    }
    vec3 x = normalize(cross(vec3(0.0, 1.0, 0.0), uSun)), y = cross(uSun, x), middle = cameraPosition - vec3(0.0, ${GROUND + 1}, 0.0);
    vec2 side = normalize(vec2(-dot(ray, y), dot(ray, x)));
    float across = dot(vec2(dot(middle, x), dot(middle, y)), side), broad = vnoise(vec2(across * 1.9 + 2.6, uTime * 0.03)), fine = vnoise(vec2(across * 9.0, 4.0 + uTime * 0.05));
    float shaft = smoothstep(0.42, 0.74, broad) * (0.45 + 0.55 * fine) + 0.3 * smoothstep(0.62, 0.9, fine);
    gl_FragColor = vec4(vec3((1.0 - exp(-sum * 0.6)) * (0.04 + 0.5 * shaft)), 1.0);
  }
`;

const BRIGHT = /* glsl */ `
  uniform sampler2D tShot;
  uniform vec2 uStep;
  varying vec2 vUv;
  void main() {
    vec4 c = 0.25 * (texture2D(tShot, vUv + uStep * vec2(-0.5, -0.5)) + texture2D(tShot, vUv + uStep * vec2(0.5, -0.5)) + texture2D(tShot, vUv + uStep * vec2(-0.5, 0.5)) + texture2D(tShot, vUv + uStep * vec2(0.5, 0.5)));
    gl_FragColor = vec4(c.rgb * smoothstep(0.8, 1.0, max(c.r, max(c.g, c.b))), 1.0);
  }
`;

const SPREAD = /* glsl */ `
  uniform sampler2D tFrom;
  uniform vec2 uStep;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tFrom, vUv).rgb * 0.25;
    for (int i = 0; i < 4; i++) {
      float a = float(i) * 1.5708 + 0.6;
      c += texture2D(tFrom, vUv + vec2(cos(a), sin(a)) * uStep * 1.8).rgb * 0.125;
      c += texture2D(tFrom, vUv + vec2(cos(a + 0.785), sin(a + 0.785)) * uStep * 3.2).rgb * 0.0625;
    }
    gl_FragColor = vec4(c, 1.0);
  }
`;

const GLOW = /* glsl */ `
  uniform sampler2D tShot, tNear, tMid, tWide, tShafts;
  uniform vec3 uRays;
  uniform vec4 uTone;
  varying vec2 vUv;
  void main() {
    vec3 g = texture2D(tNear, vUv).rgb * 0.4 + texture2D(tMid, vUv).rgb * 0.36 + texture2D(tWide, vUv).rgb * 0.44;
    g = mix(g, dot(g, vec3(0.3, 0.59, 0.11)) * uRays, 0.45) * uTone.z * 0.5;
    vec3 s = uRays * texture2D(tShafts, vUv).r * uTone.w;
    // Around the model it has to be gone by the edge of the canvas.
    vec2 rim = smoothstep(vec2(0.0), vec2(0.08), min(vUv, 1.0 - vUv));
    gl_FragColor = vec4((1.0 - (1.0 - min(g, 1.0)) * (1.0 - min(s, 1.0))) * mix(rim.x * rim.y, 1.0, texture2D(tShot, vUv).a), 0.0);
  }
`;

/* ---------- Putting it together ---------- */

const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// three.js constants the small vendor bundle leaves out.
const EQUAL = 4, CUSTOM = 5, ONE = 201, ZERO = 200, ONE_MINUS_SOURCE = 203;

const alone = (mesh) => {
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return scene;
};
const sheet = (uniforms, fragmentShader, options) => alone(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...options })));
const buffer = (options) => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, ...options });

export class Anime {
  constructor({ renderer, shared, world, parts, maps }) {
    let seed = 731;
    const rnd = (from, to) => { seed = (seed * 16807) % 2147483647; return from + (to - from) * (seed / 2147483647); };
    this.renderer = renderer;
    this.sun = new THREE.Vector3();
    this.sideways = new THREE.Vector3();
    this.field = buffer();
    this.volume = buffer();
    this.view = buffer();
    this.depths = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.low = buffer({ depthBuffer: true, depthTexture: this.depths });
    this.shafts = [buffer(), buffer()];
    this.glow = [buffer(), buffer(), buffer(), buffer(), buffer()];
    for (const slices of [this.field, this.volume]) slices.setSize(CELLS[0] * TILES[0], CELLS[1] * TILES[1]);

    const lamps = world.lamps ?? [];
    const u = this.uniforms = {
      ...shared, ...look,
      uBeat: { value: 0 },
      uSunHere: { value: new THREE.Vector3(0, 1, 0) }, // the sun as the model sees it
      uSide: { value: new THREE.Vector3(0, 1, 0) }, // for the leaves
      uCloudSun: { value: new THREE.Vector3(0, 1, 0) },
      uUnproject: { value: new THREE.Matrix4() },
      uRamp: { value: RAMP.map((c) => new THREE.Vector3(...hex(c))) },
      uLampsAt: { value: Array.from({ length: 6 }, (_, i) => new THREE.Vector3(...(lamps[i]?.slice(0, 3) ?? [0, -99, 0]))) },
      tLeaf: { value: leafPicture(rnd) },
      tCloud: { value: this.volume.texture },
      tField: { value: this.field.texture },
      tDepth: { value: this.depths },
    };
    this.solid = new THREE.ShaderMaterial({ uniforms: { ...u, tPaint: { value: maps.paint }, tSky: { value: maps.sky }, tLamps: { value: maps.lamps } }, vertexShader: CLAY_VERTEX, fragmentShader: SOLID_FRAGMENT });

    this.leaves = leafGeometry(world.plants, rnd);
    this.swells = swellGeometry();
    const grown = (geometry, vertexShader, fragmentShader, options) => alone(new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: u, vertexShader, fragmentShader, side: THREE.DoubleSide, ...options })));
    // First where leaves are, with soft edges, and then their colour: once a pixel,
    // and without letting the page shine through those edges.
    this.cover = grown(this.leaves, LEAF_VERTEX, `${LEAF_SHAPE} void main() { float a = leaf().y; if (a < 0.03) discard; gl_FragColor = vec4(1.0, 1.0, 1.0, a); }`, { colorWrite: false, alphaToCoverage: true });
    this.colour = grown(this.leaves, LEAF_VERTEX, LEAF_FRAGMENT, { depthFunc: EQUAL, depthWrite: false });
    this.cut = grown(this.leaves, LEAF_VERTEX, `${LEAF_SHAPE} void main() { if (leaf().y < 0.5) discard; gl_FragColor = vec4(1.0); }`, { colorWrite: false });
    this.meadow = grown(grassGeometry(parts.static, world.lawns, 13000, rnd), GRASS_VERTEX, GRASS_FRAGMENT);

    this.grow = sheet({ uSwells: { value: SWELLS.map(([x, y, z, r]) => new THREE.Vector4(x, y + GROUND, z, r)) } }, GROW);
    this.lighten = sheet(u, LIGHTEN);
    this.lookAtCloud = sheet(u, LOOK_AT_CLOUD);
    this.sky = sheet({ tView: { value: this.view.texture } }, 'uniform sampler2D tView; varying vec2 vUv; void main() { gl_FragColor = texture2D(tView, vUv); }');
    this.walk = sheet(u, SHAFTS);
    this.step = { tFrom: { value: null }, uStep: { value: new THREE.Vector2() } };
    this.spread = sheet(this.step, SPREAD);
    this.pick = { tShot: { value: null }, uStep: { value: new THREE.Vector2() } };
    this.bright = sheet(this.pick, BRIGHT);
    this.shine = sheet({ ...look, tShot: this.pick.tShot, tNear: { value: this.glow[1].texture }, tMid: { value: this.glow[2].texture }, tWide: { value: this.glow[4].texture }, tShafts: { value: this.shafts[1].texture } }, GLOW,
      { blending: CUSTOM, blendSrc: ONE, blendDst: ONE_MINUS_SOURCE, blendSrcAlpha: ZERO, blendDstAlpha: ONE });
    this.casting = new THREE.Scene();
    this.casting.add(...this.casters({ uniforms: shared }, { value: new THREE.Vector3() }));
  }

  /** What throws the shadows of the leaves and of the cloud, in the picture `map`. */
  casters(map, at) {
    const uniforms = { ...lightUniforms, uShade: map.uniforms.uShade, uCastAt: at, uBeat: this.uniforms.uBeat, tLeaf: this.uniforms.tLeaf };
    const cast = (geometry, vertexShader, fragmentShader) => {
      const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, blending: THREE.NoBlending, side: THREE.DoubleSide }));
      mesh.frustumCulled = false;
      return mesh;
    };
    return [
      cast(this.leaves, `uniform mat4 uShade; uniform vec3 uCastAt, uSun; uniform float uBeat; ${CARD} void main() { gl_Position = uShade * vec4(cardAt((modelMatrix * vec4(position, 1.0)).xyz + uSun) + uCastAt, 1.0); }`,
        'uniform sampler2D tLeaf; varying vec2 vUv; void main() { if (texture2D(tLeaf, vUv).a < 0.5) discard; gl_FragColor = vec4(gl_FragCoord.z); }'),
      cast(this.swells, 'uniform mat4 uShade; uniform vec3 uCastAt; void main() { gl_Position = uShade * vec4((modelMatrix * vec4(position, 1.0)).xyz + uCastAt, 1.0); }', 'void main() { gl_FragColor = vec4(gl_FragCoord.z); }'),
    ];
  }

  /** Everything with a shader to prepare. */
  get scenes() {
    return [this.cover, this.colour, this.cut, this.meadow, this.casting, this.grow, this.lighten, this.lookAtCloud, this.sky, this.walk, this.spread, this.bright, this.shine];
  }

  setSize(width, height) {
    const part = (k) => [Math.max(2, Math.ceil(width / k)), Math.max(2, Math.ceil(height / k))];
    this.view.setSize(...part(2));
    this.low.setSize(...part(4));
    for (const target of this.shafts) target.setSize(...part(4));
    this.glow.forEach((target, i) => target.setSize(...part(4 * 2 ** i)));
    this.shot?.dispose();
    this.shot = new THREE.Texture({ width, height });
    this.shot.isFramebufferTexture = true;
    this.shot.generateMipmaps = false;
    this.shot.minFilter = this.shot.magFilter = THREE.LinearFilter;
    this.shot.needsUpdate = true;
    this.pick.tShot.value = this.shot;
    this.pick.uStep.value.set(2 / width, 2 / height);
    this.prepared = null;
  }

  /** Turn with the model, and move on twelves like drawn animation. */
  turn(yaw, t) {
    this.uniforms.uBeat.value = Math.floor(t * 12) / 12;
    this.yaw = yaw;
    for (const { children } of [this.cover, this.colour, this.cut, this.meadow, this.casting]) for (const mesh of children) mesh.rotation.y = yaw;
    const s = lightUniforms.uSun.value, c = Math.cos(yaw), k = Math.sin(yaw);
    this.uniforms.uSunHere.value.set(s.x * c - s.z * k, s.y, s.x * k + s.z * c);
    // The sun is behind the viewer's shoulder, which leaves little shade to see. A
    // painter would move it to the side.
    this.uniforms.uSide.value.set(s.x, s.y, s.z * 0.45).normalize();
    const side = this.sideways.set(s.x + 0.3 * Math.tanh(s.x * 5), s.y * 0.62, s.z * -0.5).normalize();
    this.uniforms.uCloudSun.value.set(side.x * c - side.z * k, side.y, side.x * k + side.z * c);
  }

  draw(scene, target, camera) {
    this.renderer.setRenderTarget(target);
    this.renderer.render(scene, camera);
  }

  /** Before anything is on screen: the cloud, and the shafts between the trees.
      At rest they change twelve times a second, like everything drawn here. */
  prepare(solid, nearest, camera) {
    const { renderer, uniforms: u } = this;
    const now = [u.uBeat.value, light.version, this.yaw, ...camera.matrixWorld.elements].join();
    if (now === this.prepared) return;
    this.prepared = now;
    u.uUnproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    if (!this.grown) this.draw(this.grow, this.field, camera);
    if (!this.grown || this.sun.distanceTo(u.uCloudSun.value) > 0.01) {
      this.draw(this.lighten, this.volume, camera);
      this.sun.copy(u.uCloudSun.value);
    }
    this.grown = true;
    this.draw(this.lookAtCloud, this.view, camera);

    renderer.setRenderTarget(this.low);
    renderer.clear();
    solid.overrideMaterial = nearest;
    renderer.render(solid, camera);
    solid.overrideMaterial = null;
    renderer.render(this.cut, camera);
    this.draw(this.walk, this.shafts[0], camera);
    this.blur(this.shafts[0], this.shafts[1], camera);
  }

  blur(from, to, camera) {
    this.step.tFrom.value = from.texture;
    this.step.uStep.value.set(1 / from.width, 1 / from.height);
    this.draw(this.spread, to, camera);
  }

  /** Behind everything else. */
  drawCloud(camera) { this.renderer.render(this.sky, camera); }

  drawCover(camera) { this.renderer.render(this.cover, camera); }

  drawPlants(camera) {
    this.renderer.render(this.colour, camera);
    this.renderer.render(this.meadow, camera);
  }

  /** Bright spots bleed into their surroundings, and the shafts go on top. */
  drawGlow(camera) {
    const { renderer, glow } = this;
    renderer.copyFramebufferToTexture(this.shot);
    this.draw(this.bright, glow[0], camera);
    for (let i = 1; i < glow.length; i++) this.blur(glow[i - 1], glow[i], camera);
    this.draw(this.shine, null, camera);
  }
}

// Balls a little smaller than the swells, for the cloud's shadow.
function swellGeometry() {
  const pos = [], index = [], around = 12, up = 7;
  for (const [x, y, z, r] of SWELLS) {
    const b = pos.length / 3;
    for (let j = 0; j <= up; j++) for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2, e = (j / up) * Math.PI, q = r * 0.94;
      pos.push(x + Math.sin(e) * Math.cos(a) * q, y + GROUND + Math.cos(e) * q * 0.92, z + Math.sin(e) * Math.sin(a) * q * 0.88);
      if (j < up && i < around) {
        const k = b + j * (around + 1) + i;
        index.push(k, k + around + 1, k + 1, k + 1, k + around + 1, k + around + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  return geo;
}

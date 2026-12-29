// Shaders for the dioramas. Blender bakes the paint, the soft light of the room
// and the glow of the lamps; these add what has to be live: sun and moon with
// their shadows, the jelly wobble, a soft sheen, and clear water that bends,
// tints, focuses and mirrors the light around it.

import * as THREE from './vendor/three.bundle.min.js';
import { DEVELOP, SHADE, SUNLIGHT, WALL_Z, WAVES, lightUniforms } from './sunlight.js';

export { THREE };

// Every material bends with the same jelly, so nothing slides apart.
const JELLY = /* glsl */ `
  uniform vec4 uJelly; // lean, squash, twist, nod
  uniform vec4 uPoke;  // world position, strength
  uniform vec3 uPokeDir;
  vec3 jelly(vec3 w) {
    float h = clamp(w.y / 4.2, 0.0, 1.15);
    float d = length(w - uPoke.xyz);
    w += uPokeDir * uPoke.w * exp(-d * d * 3.2) * smoothstep(0.0, 0.5, w.y);
    float a = uJelly.z * h * (0.6 + 0.4 * h);
    float c = cos(a), s = sin(a);
    w.xz = mat2(c, -s, s, c) * w.xz;
    w.xz *= 1.0 + uJelly.y * (0.3 + 0.85 * sin(min(h, 1.0) * 3.1416));
    w.y *= 1.0 - uJelly.y;
    float k = 4.2 * pow(h, 1.6);
    w.x += uJelly.x * k;
    w.z += uJelly.w * k;
    return w;
  }
`;

const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
`;

// Sunlight in the pool. It bends on the way in, so what lies on the bed is lit
// from a little further along the surface, and the waves gather it into bright
// lines (drawn by causticMaterial). uPool is the pool seen from above, in the
// model's own directions; uDepths is the height of its bed and its surface.
const POOL = /* glsl */ `
  uniform sampler2D tCaustics;
  uniform vec4 uPool; // x0, x1, z0, z1
  uniform vec2 uDepths, uYaw;
  uniform vec3 uAt; // where the model stands on the shelf
  const vec3 SOAK = vec3(1.15, 0.34, 0.18); // what a unit of water takes out of sunlight
  vec3 toModel(vec3 w) { return vec3(w.x * uYaw.x - w.z * uYaw.y, w.y, w.x * uYaw.y + w.z * uYaw.x); }
  vec3 caustics(vec2 p, float deep) {
    vec2 size = uPool.yw - uPool.xz + 0.24, uv = (p - uPool.xz + 0.12) / size;
    float k = clamp(deep / (uDepths.y - uDepths.x), 0.0, 1.0);
    // Colours bend by slightly different amounts.
    vec2 split = toModel(uSun).xz * 0.012 * k / size;
    vec3 c = vec3(texture2D(tCaustics, uv - split).r, texture2D(tCaustics, uv).r, texture2D(tCaustics, uv + split).r);
    return mix(vec3(1.0), c, k * 0.85);
  }
`;

const CLAY_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN, vW, vP, vL; // normal, where it is drawn, where it stands, in the model
  uniform float uMirror; // water level for the reflection pass, or -1
  invariant gl_Position;
  ${JELLY}
  void main() {
    vUv = uv;
    vL = position;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    w.xyz = jelly(w.xyz);
    vP = w.xyz;
    if (uMirror > 0.0) w.y = 2.0 * uMirror * (1.0 - uJelly.y) - w.y;
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const CLAY_FRAGMENT = /* glsl */ `
  uniform sampler2D tPaint, tSky, tLamps;
  uniform float uMirror, uTime, uScreen; // uScreen: 1 on screen, 0 for the water to use
  uniform vec4 uBeside; // the model between this one and the light: x, z, radius, height
  varying vec2 vUv;
  varying vec3 vN, vW, vP, vL;
  ${SUNLIGHT}
  ${SHADE}
  ${POOL}
  ${DEVELOP}
  float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float lumps(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec2 e = vec2(0.0, 1.0);
    return mix(
      mix(mix(hash3(i), hash3(i + e.yxx), f.x), mix(hash3(i + e.xyx), hash3(i + e.yyx), f.x), f.y),
      mix(mix(hash3(i + e.xxy), hash3(i + e.yxy), f.x), mix(hash3(i + e.xyy), hash3(i + e.yyy), f.x), f.y), f.z);
  }
  // Finger marks in the clay, for the light to catch on up close.
  vec3 handmade(vec3 n) {
    vec3 px = dFdx(vP), py = dFdy(vP);
    float h = 0.012 * (lumps(vL * 14.0) + 0.5 * lumps(vL * 29.0)) * (1.0 - smoothstep(0.008, 0.024, max(length(px), length(py))));
    vec3 a = cross(py, n), b = cross(n, px);
    float d = dot(px, a);
    return normalize(abs(d) * n - sign(d) * (dFdx(h) * a + dFdy(h) * b) + n * 1e-12);
  }
  void main() {
    if (uMirror > 0.0 && vL.y < uMirror - 0.02) discard;
    vec3 paint = texture2D(tPaint, vUv).rgb;
    vec3 room = uRoom * texture2D(tSky, vUv).rgb * 1.4;
    vec3 lamps = texture2D(tLamps, vUv).rgb * 2.0 * uLamps;
    bool mirrored = uMirror > 0.0;
    vec3 n = mirrored ? normalize(vN) : handmade(normalize(vN));
    vec3 v = cameraPosition - vW;
    float reach = length(v);
    v /= reach;
    // In the mirror the eye looks up from below the water.
    if (mirrored) v.y = -v.y;

    // Under water, follow the light back to where it came in.
    vec3 from = vP, to = uSun, through = vec3(1.0), side = n;
    float deep = uDepths.y - vL.y;
    bool wet = deep > 0.0 && vL.x > uPool.x && vL.x < uPool.y && vL.z > uPool.z && vL.z < uPool.w;
    if (wet) {
      vec3 r = refract(-uSun, vec3(0.0, 1.0, 0.0), 0.752);
      float path = deep / -r.y;
      from -= r * path;
      to = -r;
      side = vec3(0.0, 1.0, 0.0);
      through = caustics(vL.xz - toModel(r).xz * path, deep) * exp(-path * SOAK);
      vec3 dim = exp(-deep * SOAK * 0.8);
      room *= dim;
      lamps *= dim;
    }
    vec3 sun = clamp(dot(n, to), 0.0, 1.0) * sunlight(from + uAt, uTime) * (mirrored ? quickShade(from + side * 0.03) : shade(from, side)) * through;
    // The next model along the shelf keeps some of the light off this one.
    if (uBeside.z > 0.0) {
      float flatSun = length(uSun.xz);
      vec2 l = uSun.xz / flatSun, q = uBeside.xy - vP.xz;
      float aside = abs(q.x * l.y - q.y * l.x), ahead = dot(q, l);
      float over = vP.y + max(ahead - uBeside.z, 0.0) * uSun.y / flatSun;
      sun *= 1.0 - 0.85 * step(0.0, ahead) * (1.0 - smoothstep(uBeside.z * 0.5, uBeside.z * 1.1, aside)) * (1.0 - smoothstep(0.3, uBeside.w, over));
    }
    // Light thrown back up by the water dances over whatever stands beside it.
    vec3 up = vec3(-uSun.x, uSun.y, -uSun.z);
    float rise = max(-deep, 0.0) / max(up.y, 0.1);
    vec2 e = vL.xz - toModel(up).xz * rise;
    vec2 inside = smoothstep(uPool.xz - 0.05, uPool.xz + 0.1, e) * (1.0 - smoothstep(uPool.yw - 0.1, uPool.yw + 0.05, e));
    float web = max(texture2D(tCaustics, (e - uPool.xz + 0.12) / (uPool.yw - uPool.xz + 0.24)).r - 0.45, 0.0);
    sun += 0.3 * step(deep, 0.0) * inside.x * inside.y * web * exp(-rise * 0.9) * clamp(0.25 + dot(n, -up), 0.0, 1.0) * softSunlight(atWindow(vP - up * rise + uAt), vP.x + uAt.x, vec2(0.0), 0.2);

    vec3 c = paint * (room + uKeyLight * sun);
    // Soft vinyl sheen: a broad highlight and a faint rim, strongest on lit clay.
    float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0);
    c += c * rim * 0.28 + uKeyLight * sun * pow(clamp(dot(n, normalize(uSun + v)), 0.0, 1.0), 22.0) * 0.07;
    c += lamps;
    if (uScreen > 0.5) c = develop(c + beams(cameraPosition + uAt, -v, reach, uAt.y, uTime) * 0.42);
    gl_FragColor = vec4(c, 1.0);
  }
`;

export function sharedUniforms() {
  return {
    ...lightUniforms,
    uJelly: { value: new THREE.Vector4() },
    uPoke: { value: new THREE.Vector4() },
    uPokeDir: { value: new THREE.Vector3(0, -1, 0) },
    uMirror: { value: -1 },
    uScreen: { value: 1 },
    uTime: { value: 0 },
    uAt: { value: new THREE.Vector3() },
    uTree: { value: new THREE.Vector2(0, 8.7) },
    uYaw: { value: new THREE.Vector2(1, 0) },
    uBeside: { value: new THREE.Vector4() },
    uPool: { value: new THREE.Vector4() },
    uDepths: { value: new THREE.Vector2() },
    uRings: { value: [] },
    tCaustics: { value: null },
  };
}

export function clayMaterial(shared, { paint, sky, lamps }) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, tPaint: { value: paint }, tSky: { value: sky }, tLamps: { value: lamps } },
    vertexShader: CLAY_VERTEX,
    fragmentShader: CLAY_FRAGMENT,
  });
}

/** Finds the nearest clay first, so the costly shader above runs once a pixel. */
export function nearestMaterial(shared) {
  return new THREE.ShaderMaterial({ uniforms: shared, vertexShader: CLAY_VERTEX, fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }', colorWrite: false });
}

/** Draws distance from the sun, for shadows. `at` moves a model along the shelf. */
export function castMaterial(shared, map, at = { value: new THREE.Vector3() }) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uShade: map.uniforms.uShade, uCastAt: at },
    vertexShader: `uniform mat4 uShade; uniform vec3 uCastAt; ${JELLY} void main() { gl_Position = uShade * vec4(jelly((modelMatrix * vec4(position, 1.0)).xyz) + uCastAt, 1.0); }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(gl_FragCoord.z); }',
    blending: THREE.NoBlending,
    side: THREE.DoubleSide,
  });
}

/* ---------- Water ---------- */

/** A slab with a rounded front corner and soft top edges. */
export function waterGeometry([x0, x1, y0, y1, z0, z1], radius) {
  const zF = -y0, zB = -y1;
  const r = Math.max(radius, 0.012), bevel = 0.05;
  const outline = [];
  const corner = (cx, cz, a0) => {
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * Math.PI / 2;
      outline.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
    }
  };
  corner(x1 - r, zF - r, 0);
  corner(x0 + r, zF - r, Math.PI / 2);
  corner(x0 + r, zB + r, Math.PI);
  corner(x1 - r, zB + r, Math.PI * 1.5);
  const profile = [[0, z0, 0], [0, z1 - bevel, 0]];
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * Math.PI / 2;
    profile.push([bevel * (1 - Math.cos(a)), z1 - bevel + Math.sin(a) * bevel, a]);
  }
  const pos = [], nor = [], idx = [];
  const m = outline.length;
  for (const [inset, y, a] of profile) {
    for (const [x, z, nx, nz] of outline) {
      pos.push(x - nx * inset, y, z - nz * inset);
      nor.push(nx * Math.cos(a), Math.sin(a), nz * Math.cos(a));
    }
  }
  for (let k = 0; k < profile.length - 1; k++) {
    for (let i = 0; i < m; i++) {
      const a = k * m + i, b = k * m + ((i + 1) % m);
      idx.push(a, a + m, b, b, a + m, b + m);
    }
  }
  const centre = pos.length / 3;
  pos.push((x0 + x1) / 2, z1, (zF + zB) / 2);
  nor.push(0, 1, 0);
  const last = (profile.length - 1) * m;
  for (let i = 0; i < m; i++) idx.push(last + i, centre, last + ((i + 1) % m));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return geo;
}

/** Waves gathering sunlight: a net laid on the surface, drawn where its light
    lands on the bed. Where the net bunches up, the light is brighter. */
export function causticMaterial(shared) {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uPool;
      uniform vec2 uDepths, uYaw;
      uniform vec3 uSun;
      varying vec2 vFrom;
      ${WAVES}
      void main() {
        vec2 size = uPool.yw - uPool.xz + 0.24;
        vec2 p = uPool.xz - 0.12 + size * 0.5 + position.xy * (size + 0.5);
        vec3 w = waves(p, uTime);
        vec3 sun = vec3(uSun.x * uYaw.x - uSun.z * uYaw.y, uSun.y, uSun.x * uYaw.y + uSun.z * uYaw.x);
        vec3 flat_ = refract(-sun, vec3(0.0, 1.0, 0.0), 0.752);
        vec3 bent = refract(-sun, normalize(vec3(-w.y, 1.0, -w.z)), 0.752);
        vec2 q = p + (bent.xz / -bent.y - flat_.xz / -flat_.y) * (uDepths.y - uDepths.x);
        vFrom = p * 100.0;
        gl_Position = vec4((q - uPool.xz + 0.12) / size * 2.0 - 1.0, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec4 uPool;
      varying vec2 vFrom;
      void main() {
        vec2 a = dFdx(vFrom), b = dFdy(vFrom);
        vec2 pixel = (uPool.yw - uPool.xz + 0.24) / CAUSTIC_SIZE * 100.0;
        gl_FragColor = vec4(vec3(min(abs(a.x * b.y - a.y * b.x) / (pixel.x * pixel.y), 6.0)), 1.0);
      }
    `.replace('CAUSTIC_SIZE', CAUSTIC_SIZE.toFixed(1)),
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
export const CAUSTIC_SIZE = 320;

const LIVE_VERTEX = /* glsl */ `
  varying vec3 vN, vW, vL, vLN;
  varying vec2 vUv;
  varying float vEye;
  ${JELLY}
  void main() {
    vUv = uv;
    vL = position;
    vLN = normal;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    w.xyz = jelly(w.xyz);
    vW = w.xyz;
    vec4 mv = viewMatrix * w;
    vEye = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

export function waterMaterial(shared, { behind, depth, mirror, light, tint = {} }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      tBehind: { value: behind },
      tDepth: { value: depth },
      tMirror: { value: mirror },
      tLight: { value: light },
      uRes: { value: new THREE.Vector2(1, 1) },
      uClip: { value: new THREE.Vector2(0.1, 100) },
      uLens: { value: new THREE.Vector4() },
      uDeep: { value: new THREE.Color(tint.deep ?? '#356d8c') },
      uMilk: { value: new THREE.Color(tint.milk ?? '#66a0b8') },
      uPale: { value: new THREE.Color('#b2d6dc') },
    },
    vertexShader: LIVE_VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D tBehind, tDepth, tMirror, tLight;
      uniform vec2 uRes, uClip;
      uniform vec4 uLens; // the camera's zoom and shift
      uniform vec3 uDeep, uMilk, uPale;
      uniform float uTime;
      varying vec3 vN, vW, vL, vLN;
      varying float vEye;
      ${NOISE}
      ${SUNLIGHT}
      ${SHADE}
      ${POOL}
      ${WAVES}
      ${DEVELOP}
      float eye(vec2 uv) {
        float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
        return 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - z * (uClip.y - uClip.x));
      }
      /** Where a point in the scene is on screen. */
      vec2 seen(vec3 w) {
        vec3 p = (viewMatrix * vec4(w, 1.0)).xyz;
        return (p.xy * uLens.xy / -p.z - uLens.zw) * 0.5 + 0.5;
      }
      void main() {
        vec3 n = normalize(vN), ray = normalize(vW - cameraPosition);
        float top = smoothstep(0.75, 0.98, vLN.y);
        // Waves on the surface; the sides stay calm like set resin.
        vec3 wave = waves(vL.xz, uTime);
        vec2 slope = vec2(wave.y * uYaw.x + wave.z * uYaw.y, -wave.y * uYaw.y + wave.z * uYaw.x);
        vec3 nn = normalize(n - top * vec3(slope.x, 0.0, slope.y) + (1.0 - top) * 0.04 * vec3(vnoise(vL.xy * 6.0 + vL.z * 6.0) - 0.5, 0.0, vnoise(vL.zy * 6.0) - 0.5));
        if (dot(nn, ray) > -0.03) nn = normalize(nn - ray * (dot(nn, ray) + 0.03));

        // Bend the line of sight and follow it to the bed, or out of the block.
        vec3 r = refract(ray, nn, 0.752), lr = toModel(r);
        lr += (step(0.0, lr) * 2.0 - 1.0) * 1e-4;
        vec3 far = (mix(vec3(uPool.x, uDepths.x, uPool.z), vec3(uPool.y, uDepths.y + 0.001, uPool.w), step(0.0, lr)) - vL) / lr;
        float room = max(min(far.x, min(far.y, far.z)), 0.0);
        vec2 uv = gl_FragCoord.xy / uRes;
        float straight = min(max(eye(uv) - vEye, 0.0) * length(vW - cameraPosition) / vEye, room);
        // Walk along until something stands in the way, then close in on it.
        vec3 onward = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
        float pace = room / 14.0, lo = 0.0, run = room, turn = dot(r, onward);
        for (int i = 1; i <= 14; i++) {
          float s = pace * float(i), there = eye(seen(vW + r * s));
          if (there < vEye + turn * s && there > vEye - 0.01) { run = s; break; }
          lo = s;
        }
        for (int i = 0; i < 6; i++) {
          float s = 0.5 * (lo + run);
          if (eye(seen(vW + r * s)) < vEye + turn * s) run = s;
          else lo = s;
        }
        vec2 uv2 = seen(vW + r * run);
        // Never pick up something that stands in front of the water.
        float ahead = smoothstep(0.0, 0.06, eye(uv2) - vEye);
        uv2 = mix(uv, uv2, ahead);
        run = mix(straight, run, ahead);
        vec4 behind = texture2D(tBehind, uv2);

        // The water takes out red first, and glows a little where light passes
        // through it, like coloured gelatine: three stops along the way.
        vec3 down = refract(-uSun, vec3(0.0, 1.0, 0.0), 0.752), ldown = toModel(down);
        vec3 shafts = vec3(0.0);
        for (int i = 0; i < 3; i++) {
          float s = run * (float(i) + 0.5) / 3.0;
          float deep = max(uDepths.y - vL.y - lr.y * s, 0.0), back = deep / -down.y;
          vec3 from = vW + r * s - down * back;
          shafts += sunlight(from + uAt, uTime) * quickShade(from + vec3(0.0, 0.01, 0.0)) * caustics(vL.xz + lr.xz * s - ldown.xz * back, deep) * exp(-back * SOAK);
        }
        vec2 luv = (vL.xz - uPool.xz) / (uPool.yw - uPool.xz);
        vec3 open = mix(vec3(0.92, 0.94, 0.95) * mix(0.82, 1.0, smoothstep(0.2, 0.8, vLN.z)), vec3(dot(texture2D(tLight, luv).rgb, vec3(0.3, 0.59, 0.11))), top);
        vec3 sun = sunlight(vW + uAt, uTime) * shade(vW, vec3(0.0, 1.0, 0.0));
        vec3 light = (uRoom * 1.25 * open + uKeyLight * 0.27 * shafts) / 1.15;
        vec3 shine = (uRoom * 1.25 * open + uKeyLight * 0.62 * sun) / 1.15;
        // The glow is the water's own colour more than the light's.
        light = mix(light, vec3(dot(light, vec3(0.3, 0.55, 0.15))), 0.65);
        float milk = 1.0 - exp(-run * 1.1);
        // A richer tint than the paint says, to hold its own in warm sunlight.
        vec3 body = mix(uMilk, uDeep, smoothstep(0.35, 1.9, run)) * vec3(0.5, 1.02, 1.42);
        vec3 c = behind.rgb * exp(-run * vec3(2.5, 0.62, 0.18)) + body * light * milk * 0.8;

        // Reflection: the scenery from its mirrored picture, shifted by the
        // waves, and behind it the wall with its own moving light.
        float nv = clamp(-dot(nn, ray), 0.0, 1.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
        vec3 away = reflect(ray, nn);
        away.y = mix(away.y, abs(away.y), top);
        vec3 image = vW + away * 1.1;
        image.y = 2.0 * vW.y - image.y;
        vec4 m = texture2D(tMirror, seen(image)) * top;
        vec3 s = vW + uAt, hit = s + away * min((${WALL_Z.toFixed(1)} - s.z) / min(away.z, -0.08), 24.0);
        vec3 wall = PAPER * plainLight(1.0, vec3(softSunlight(atWindow(hit), hit.x, breeze(atWindow(hit), uTime, 1.0), 0.3) * max(uSun.z, 0.0) * step(away.z, -0.08)));
        float amount = mix(clamp(fresnel, 0.0, 0.5), clamp(0.07 + fresnel * 2.4, 0.0, 0.85), top);
        c = mix(c, m.rgb + wall * (1.0 - m.a), amount);

        // Rounded edges and corner catch the light.
        float edge = (1.0 - top) * smoothstep(0.08, 0.6, vLN.y);
        c = mix(c, uPale * shine, edge * 0.5);
        c += (1.0 - top) * pow(1.0 - nv, 3.0) * uPale * shine * 0.25;
        // Glints on the waves that face the brightest part of the wall.
        vec3 bright = normalize(vec3(-uSun.x, uSun.y + 0.25, -abs(uSun.z) - 0.5));
        c += top * uKeyLight * sun * (pow(clamp(dot(away, bright), 0.0, 1.0), 240.0) * 0.9 + 0.035);
        float alpha = 1.0 - (1.0 - behind.a) * (1.0 - clamp(milk * 1.35, 0.0, 0.96));
        c += beams(cameraPosition + uAt, ray, length(vW - cameraPosition), uAt.y, uTime) * 0.32;
        gl_FragColor = vec4(develop(c), alpha);
      }
    `,
    blending: THREE.NoBlending,
  });
}

/** A falling sheet of water; `points` run from the brook to the pool. */
export function fallGeometry(points, width, round = false) {
  if (round) return jetGeometry(points, width);
  const pos = [], uv = [], nor = [], idx = [];
  const n = points.length, across = 8;
  let run = 0;
  for (let i = 0; i < n; i++) {
    const [x, y, z, k = 1] = points[i];
    if (i) run += Math.hypot(y - points[i - 1][1], z - points[i - 1][2]);
    const q = points[Math.min(i + 1, n - 1)], o = points[Math.max(i - 1, 0)];
    const dy = q[1] - o[1], dz = q[2] - o[2], l = Math.hypot(dy, dz) || 1;
    for (let j = 0; j <= across; j++) {
      const u = j / across;
      const bulge = Math.sin(u * Math.PI) * 0.045;
      pos.push(x + (u - 0.5) * width * k, y + (dz / l) * bulge, z + (-dy / l) * bulge);
      nor.push((u - 0.5) * 0.8, dz / l, -dy / l);
      uv.push(u, run);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * (across + 1) + j;
      idx.push(a, a + across + 1, a + 1, a + 1, a + across + 1, a + across + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

// A round jet, for water that is seen from every side.
function jetGeometry(points, width) {
  const pos = [], uv = [], nor = [], idx = [];
  const n = points.length, around = 14;
  const at = (i) => new THREE.Vector3(...points[Math.max(0, Math.min(n - 1, i))]);
  const side = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3();
  let run = 0;
  for (let i = 0; i < n; i++) {
    const p = at(i), flow = at(i + 1).sub(at(i - 1)).normalize();
    if (i) run += p.distanceTo(at(i - 1));
    side.set(flow.z, 0, -flow.x).normalize();
    up.crossVectors(flow, side);
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2;
      out.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      nor.push(out.x, out.y, out.z);
      p.addScaledVector(out, (width / 2) * (points[i][3] ?? 1));
      pos.push(p.x, p.y, p.z);
      p.copy(at(i));
      // Stay clear of 0 and 1, where the shader fades the edges of a flat fall.
      uv.push(0.5 + 0.32 * Math.cos(a), run);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * (around + 1) + j;
      idx.push(a, a + around + 1, a + 1, a + 1, a + around + 1, a + around + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

export function fallMaterial(shared, length, round = false) {
  return new THREE.ShaderMaterial({
    // A round jet gets deeper edges, so it stands out against the pale paper.
    uniforms: { ...shared, uLength: { value: length }, uRim: { value: round ? 1 : 0 } },
    vertexShader: LIVE_VERTEX,
    fragmentShader: /* glsl */ `
      uniform float uTime, uLength, uRim;
      uniform vec3 uAt;
      varying vec2 vUv;
      varying vec3 vN, vW;
      ${NOISE}
      ${SUNLIGHT}
      void main() {
        float s = vUv.y * 2.6 - uTime * 1.5;
        float a = vnoise(vec2(vUv.x * 9.0, s)), b = vnoise(vec2(vUv.x * 21.0 + 5.0, s * 1.7));
        float streak = smoothstep(0.42, 0.85, a * 0.6 + b * 0.4);
        float foam = smoothstep(uLength - 0.3, uLength, vUv.y + 0.12 * a);
        vec3 c = mix(vec3(0.27, 0.56, 0.61), vec3(0.80, 0.91, 0.88), clamp(0.25 + streak + foam, 0.0, 1.0));
        float rim = uRim * (1.0 - 0.6 * foam) * (0.3 + 0.7 * smoothstep(0.25, 0.95, 1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW)))));
        c = mix(c, vec3(0.20, 0.52, 0.60), rim * 0.8);
        c *= (uRoom * 1.25 + uKeyLight * 0.5 * sunlight(vW + uAt, uTime)) / 1.15;
        float side = smoothstep(0.0, 0.14, vUv.x + 0.05 * (b - 0.5)) * smoothstep(1.0, 0.86, vUv.x - 0.05 * (a - 0.5));
        float alpha = side * mix(0.62, 0.96, clamp(streak + foam, 0.0, 1.0)) * smoothstep(0.0, 0.1, vUv.y);
        gl_FragColor = vec4(c, alpha);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= gl_FragColor.a;
      }
    `,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/* ---------- A shield of light ---------- */

// An upright, olive-shaped shell: `wide` and `tall` are half its size, and
// `taper` says how softly its ends come to a point.
export function shieldGeometry({ at: [x, y, z], wide, tall, taper }) {
  const across = 72, up = 56, pos = [], nor = [], idx = [];
  for (let j = 0; j <= up; j++) {
    const h = -Math.cos((j / up) * Math.PI), q = Math.max(1 - h * h, 1e-6), r = wide * q ** taper;
    const rise = (2 * taper * h * wide * q ** (taper - 1)) / tall; // how far the wall leans in here
    for (let i = 0; i <= across; i++) {
      const a = (i / across) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), l = Math.hypot(1, rise);
      pos.push(x + c * r, y + h * tall, z + s * r);
      nor.push(c / l, rise / l, s / l);
      if (j < up && i < across) {
        const k = j * (across + 1) + i;
        idx.push(k, k + across + 1, k + 1, k + 1, k + across + 1, k + across + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.setIndex(idx);
  return geo;
}

// Thin blue glass that glows by itself: clear in the middle, denser towards its
// outline, with slow threads of light running through it.
export function shieldMaterial(shared, { ground }) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uGround: { value: ground } },
    vertexShader: LIVE_VERTEX,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun, uKeyLight;
      uniform float uTime, uLamps, uGround;
      varying vec3 vN, vW, vL, vLN;
      ${NOISE}
      float threads(vec2 p) {
        float n = 0.65 * vnoise(p + 0.8 * vnoise(p * 0.7 + uTime * 0.05)) + 0.35 * vnoise(p * 2.3 - uTime * 0.07);
        return pow(1.0 - abs(n * 2.0 - 1.0), 9.0);
      }
      void main() {
        vec3 view = normalize(cameraPosition - vW), n = normalize(vN);
        if (dot(n, view) < 0.0) n = -n;
        float rim = pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 2.4);
        float side = smoothstep(0.3, 0.7, abs(vLN.x) / max(length(vLN.xz), 1e-3));
        float thread = mix(threads(vL.xy * vec2(3.4, 2.2) + vec2(0.0, uTime * 0.04)), threads(vL.zy * vec2(3.4, 2.2) + vec2(7.0, uTime * 0.04)), side);
        float foot = exp(-max(vL.y - uGround, 0.0) * 9.0);
        float a = clamp(0.15 + 0.55 * rim + thread * (0.14 + 0.3 * rim) + 0.14 * foot, 0.0, 0.85);
        vec3 c = mix(vec3(0.16, 0.42, 0.96), vec3(0.60, 0.85, 1.0), clamp(0.75 * thread + 0.55 * rim, 0.0, 1.0));
        c *= 0.76 + 0.2 * uLamps;
        float shine = pow(max(dot(n, normalize(view + uSun)), 0.0), 90.0) * 0.4 * min(uKeyLight.g, 1.0);
        gl_FragColor = vec4(c * a + shine, a);
      }
    `,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.forceSinglePass = false; // the far wall first, then the near one
  return material;
}

/* ---------- Bolts of light, and the sparks they strike ---------- */

const BOLTS = 6; // in a burst
const SPEED = 5.2; // units a second
const PAUSE = [0.16, 0.09]; // seconds between two bolts: the main gun, the other ports

/**
 * Fire from a row of ports. `bursts` lists where the bolts of every burst land:
 * the port, then six points. The first port is the main gun: four bigger bolts.
 * `carrier` moves the ports along with the thing they are part of.
 */
export function boltCloud(shared, { ports, bursts }, carrier) {
  const corner = [], info = [], idx = [];
  const quad = (...values) => {
    const b = corner.length / 2;
    for (const q of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corner.push(...q);
      info.push(...values);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  // kind: 0 a bolt, 1 the flash at the port, 2 the flash where it lands, 3 a
  // spark at the port, 4 a spark where it lands.
  ports.forEach((_, port) => {
    for (let bolt = 0; bolt < (port ? BOLTS : 4); bolt++) {
      const seed = port * 7.31 + bolt * 1.93;
      for (const kind of [0, 1, 2]) quad(port, bolt, kind, seed);
      for (let i = 0; i < 4; i++) quad(port, bolt, 3, seed + 0.137 * (i + 1));
      for (let i = 0; i < 11; i++) quad(port, bolt, 4, seed + 0.137 * (i + 5));
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((corner.length / 2) * 3), 3));
  geo.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
  geo.setAttribute('info', new THREE.Float32BufferAttribute(info, 4));
  geo.setIndex(idx);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uCarrier: { value: carrier },
      uFrom: { value: ports.map((p) => new THREE.Vector3(...p)) },
      uTo: { value: Array.from({ length: ports.length * BOLTS }, () => new THREE.Vector3()) },
      uAge: { value: ports.map(() => -1) }, // seconds since the burst began, below 0 for silence
    },
    vertexShader: /* glsl */ `
      attribute vec2 corner;
      attribute vec4 info;
      uniform mat4 uCarrier;
      uniform vec3 uFrom[${ports.length}], uTo[${ports.length * BOLTS}];
      uniform float uAge[${ports.length}];
      varying vec2 vP;
      varying float vLong, vWide, vKind, vFade, vSeed;
      ${JELLY}
      float rnd(float k) { return fract(sin(info.w * 12.9898 + k * 78.233) * 43758.5453); }
      vec4 seen(vec3 p) { return viewMatrix * vec4(jelly((modelMatrix * vec4(p, 1.0)).xyz), 1.0); }
      void main() {
        int port = int(info.x + 0.5);
        float kind = info.z, big = port == 0 ? 1.7 : 1.0;
        float age = uAge[port] - info.y * (port == 0 ? ${PAUSE[0].toFixed(2)} : ${PAUSE[1].toFixed(2)});
        vec3 from = (uCarrier * vec4(uFrom[port], 1.0)).xyz, to = uTo[port * ${BOLTS} + int(info.y + 0.5)];
        float far = distance(from, to), since = kind == 2.0 || kind == 4.0 ? age - far / ${SPEED.toFixed(1)} : age;
        vec3 at = kind == 2.0 || kind == 4.0 ? to : from, a = at, b = at;
        float wide = 0.0, fade = 0.0;
        if (uAge[port] >= 0.0 && since > 0.0) {
          if (kind == 0.0) {
            float head = age * ${SPEED.toFixed(1)}, tail = head - 0.3 * (0.8 + 0.4 * rnd(1.0)) * mix(1.0, big, 0.6);
            if (tail < far) {
              a = mix(from, to, clamp(tail / far, 0.0, 1.0));
              b = mix(from, to, clamp(head / far, 0.0, 1.0));
              wide = 0.062 * big;
              fade = 1.0;
            }
          } else if (kind < 2.5) {
            fade = exp(-since * (kind == 1.0 ? 15.0 : 9.0)) * step(since, 0.6);
            wide = (kind == 1.0 ? 0.17 : 0.2) * big * (0.75 + 0.5 * rnd(2.0));
          } else {
            // Thrown up from the ground, or out of the port, and pulled down again.
            float turn = rnd(3.0) * 6.2832, life = 0.28 + 0.42 * rnd(4.0), then = max(since - 0.045, 0.0);
            vec3 way = kind == 4.0
              ? vec3(cos(turn) * (0.25 + 0.75 * rnd(5.0)), 0.7 + 1.35 * rnd(6.0), sin(turn) * (0.25 + 0.75 * rnd(5.0)))
              : normalize(to - from) * (0.3 + 0.9 * rnd(5.0)) + 0.75 * (vec3(rnd(3.0), rnd(6.0), rnd(7.0)) - 0.5);
            way *= mix(1.0, big, 0.5);
            a = at + way * then - vec3(0.0, 2.3 * then * then, 0.0);
            b = at + way * since - vec3(0.0, 2.3 * since * since, 0.0);
            fade = clamp(1.0 - since / life, 0.0, 1.0);
            wide = 0.017;
          }
        }
        vec4 low = seen(a), high = seen(b);
        vec2 along = high.xy - low.xy;
        vLong = length(along);
        along = vLong > 1e-4 ? along / vLong : vec2(0.0, 1.0);
        vec4 mv = mix(low, high, corner.y * 0.5 + 0.5);
        mv.xy += (along * corner.y + vec2(along.y, -along.x) * corner.x) * wide;
        mv.z += kind == 1.0 || kind == 2.0 ? 0.08 : 0.01;
        vP = vec2(corner.x * wide, (corner.y * 0.5 + 0.5) * vLong + corner.y * wide);
        vWide = max(wide, 1e-4);
        vKind = kind;
        vFade = fade;
        vSeed = info.w;
        gl_Position = fade > 0.004 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      varying float vLong, vWide, vKind, vFade, vSeed;
      const vec3 HOT = vec3(1.0, 0.95, 0.82), WARM = vec3(1.0, 0.45, 0.10);
      void main() {
        float d = length(vec2(vP.x, max(max(-vP.y, vP.y - vLong), 0.0))) / vWide;
        if (vKind < 0.5) {
          // A pale core in an orange rim, with a soft glow around it.
          float body = smoothstep(0.46, 0.34, d), halo = pow(max(1.0 - d, 0.0), 2.0) * 0.6, a = max(body, halo);
          gl_FragColor = vec4(mix(WARM, HOT, smoothstep(0.34, 0.2, d)) * a, max(body, halo * 0.7));
        } else if (vKind < 2.5) {
          vec2 q = vP / vWide;
          float r = length(q), turn = atan(q.y, q.x);
          float spikes = pow(abs(cos(turn * 2.0 + vSeed * 9.0)), 22.0) + 0.6 * pow(abs(cos(turn * 3.0 + vSeed * 5.0)), 26.0);
          float a = clamp(1.5 * exp(-r * r * 26.0) + 0.6 * exp(-r * r * 5.0) + spikes * exp(-r * 3.4), 0.0, 1.0) * smoothstep(1.0, 0.7, r) * min(vFade * 1.3, 1.0);
          gl_FragColor = vec4(mix(WARM, HOT, clamp(1.6 * exp(-r * r * 12.0) * vFade, 0.0, 1.0)) * a, a * 0.75);
        } else {
          float a = smoothstep(1.0, 0.35, d) * min(vFade * 1.8, 1.0);
          gl_FragColor = vec4(mix(WARM, HOT, vFade * vFade) * a, a);
        }
      }
    `,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;

  const lists = ports.map((_, port) => bursts.filter((b) => b[0] === port));
  /** Every port picks a burst at random, again and again, and sometimes rests. */
  mesh.fire = (t) => {
    const { uAge, uTo } = material.uniforms;
    lists.forEach((list, port) => {
      const beat = 2.5 + 0.43 * port, turn = Math.floor(t / beat + port * 0.39);
      const rnd = (k) => { const v = Math.sin(turn * 12.9898 + port * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
      const since = (t / beat + port * 0.39 - turn) * beat - 0.6 * rnd(1);
      uAge.value[port] = t > 0 && list.length && rnd(2) < 0.72 ? since : -1; // time stands still at 0
      const burst = list[Math.floor(rnd(3) * list.length)];
      if (burst) for (let i = 0; i < BOLTS; i++) uTo.value[port * BOLTS + i].fromArray(burst, 1 + i * 3);
    });
  };
  return mesh;
}

/* ---------- Lamp glows, drifting specks, fire ---------- */

// Camera-facing quads: lamp halos, engine jets, fireflies, petals, chimney smoke,
// or flames and the dark smoke above them.
export function spriteCloud(shared, items, { mode, pixel = 1 }) {
  const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const pos = [], corner = [], info = [], idx = [];
  items.forEach(([x, y, z, size, seed], i) => {
    for (const q of quad) {
      pos.push(x, y, z);
      corner.push(...q);
      info.push(size, seed);
    }
    const b = i * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
  geo.setAttribute('info', new THREE.Float32BufferAttribute(info, 2));
  geo.setIndex(idx);
  const moves = {
    glow: '',
    jet: 'size *= 0.94 + 0.04 * sin(uTime * 11.0 + s * 40.0) + 0.03 * sin(uTime * 17.0 + s * 23.0);',
    fly: 'p += 0.28 * vec3(sin(uTime * 0.5 + s * 17.0), 0.7 * sin(uTime * 0.7 + s * 31.0), cos(uTime * 0.43 + s * 23.0)); fade = 0.35 + 0.65 * smoothstep(-0.3, 0.8, sin(uTime * 1.3 + s * 40.0));',
    fall: 'float f = fract(uTime * 0.045 + s); p += vec3(0.5 * sin(f * 9.0 + s * 20.0), -f * (p.y - 1.25), 0.4 * cos(f * 7.0 + s * 9.0)); fade = smoothstep(0.0, 0.06, f) * smoothstep(1.0, 0.94, f); a = uTime * (0.6 + s) + s * 9.0;',
    smoke: 'float f = fract(uTime * 0.07 + s); p += vec3(0.25 * f + 0.05 * sin(f * 8.0 + s * 9.0), f * 0.95, 0.0); size *= 0.45 + 1.5 * f; fade = smoothstep(0.0, 0.12, f) * (1.0 - f);',
    fire: 'size *= 1.0 + 0.07 * sin(uTime * 7.0 + s * 40.0) + 0.05 * sin(uTime * 11.3 + s * 23.0); p.y += size * 1.5;',
    soot: 'float f = fract(uTime * 0.075 + s); p += vec3(0.62 * f * f + 0.07 * sin(f * 7.0 + s * 9.0), f * 1.7, -0.34 * f * f + 0.05 * cos(f * 6.0 + s * 17.0)); size *= 0.55 + 1.75 * f; fade = smoothstep(0.0, 0.1, f) * pow(1.0 - f, 0.8); a = s * 40.0 + uTime * 0.12;',
  };
  const looks = {
    glow: 'float a = exp(-r * r * 4.2) * 0.5 * smoothstep(1.0, 0.6, r); a *= 0.3 + 0.8 * uLamps; gl_FragColor = vec4(vec3(1.0, 0.68, 0.27) * a, a * 0.12);',
    jet: 'float a = exp(-r * r * 4.6) * 0.62 * smoothstep(1.0, 0.6, r) * (0.45 + 0.45 * uLamps); gl_FragColor = vec4(vec3(0.38, 0.72, 1.0) * a, a * 0.12);',
    fly: 'float a = (smoothstep(0.24, 0.12, r) + 0.45 * exp(-r * r * 7.0) * smoothstep(1.0, 0.6, r)) * vFade * min(0.2 + 0.75 * uLamps, 1.0); gl_FragColor = vec4(vec3(1.0, 0.88, 0.45) * a, a * 0.75);',
    fall: 'float a = smoothstep(1.0, 0.8, length(vC * vec2(1.0, 1.9))) * vFade; gl_FragColor = vec4(mix(uTint, uTint * 1.15, vC.x * 0.5 + 0.5) * air * a, a);',
    smoke: 'float a = smoothstep(1.0, 0.2, r) * 0.42 * vFade; gl_FragColor = vec4(vec3(1.0, 0.965, 0.9) * air * a, a);',
    // A tongue of flame, licked into shape by noise that runs upwards.
    fire: 'float y = vC.y * 0.5 + 0.5, n = vnoise(vec2(vC.x * 1.6 + vSeed * 31.0, y * 2.6 - uTime * 2.3 + vSeed * 9.0)), m = vnoise(vec2(vC.x * 5.0 + vSeed * 11.0, y * 7.0 - uTime * 3.9)); float wide = 0.72 * pow(max(1.0 - y, 0.0), 0.85) * smoothstep(-0.1, 0.16, y); float deep = wide - abs(vC.x + (n - 0.5) * 1.5 * y) + (m - 0.5) * 0.5 * y; float heat = clamp(deep * 1.9 * (1.15 - y) + 0.12 * (n - 0.5), 0.0, 1.0); vec3 c = mix(vec3(0.80, 0.13, 0.04), vec3(1.0, 0.46, 0.07), smoothstep(0.04, 0.38, heat)); c = mix(c, vec3(1.0, 0.86, 0.42), smoothstep(0.48, 0.92, heat)); float a = smoothstep(0.0, 0.09, deep) * 0.96; gl_FragColor = vec4(c * a, a * 0.95);',
    soot: 'float n = vnoise(vC * 2.1 + vSeed * 40.0) * 0.65 + vnoise(vC * 4.7 + vSeed * 17.0 + uTime * 0.2) * 0.35; float a = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.9) * smoothstep(1.0, 0.8, r) * 0.9 * vFade; gl_FragColor = vec4(mix(vec3(0.14, 0.12, 0.13), vec3(0.42, 0.37, 0.36), n) * (0.35 + 0.65 * air) * a, a);',
  };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uTint: { value: new THREE.Vector3(0.96, 0.72, 0.2) } },
    vertexShader: /* glsl */ `
      attribute vec2 corner, info;
      uniform float uTime;
      varying vec2 vC;
      varying float vFade, vSeed;
      ${JELLY}
      void main() {
        vC = corner;
        float size = info.x, s = info.y, fade = 1.0, a = 0.0;
        vec3 p = position;
        ${moves[mode]}
        vFade = fade;
        vSeed = s;
        vec4 mv = viewMatrix * vec4(jelly((modelMatrix * vec4(p, 1.0)).xyz), 1.0);
        vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * corner * size;
        mv.xy += q${mode === 'fire' ? ' * vec2(1.0, 1.75)' : ''};
        ${mode === 'glow' || mode === 'jet' ? 'mv.z += 0.12;' : ''}
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `uniform vec3 uTint, uRoom, uKeyLight; uniform float uLamps, uTime; varying vec2 vC; varying float vFade, vSeed; ${NOISE} void main() { float r = length(vC); vec3 air = pow((uRoom * 1.25 + uKeyLight * 0.28) / 1.15, vec3(0.4545)); ${looks[mode]} }`,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  return mesh;
}

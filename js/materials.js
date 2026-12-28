// Shaders for the dioramas. The clay is lit in Blender and baked into one
// texture per world; these add what has to be live: the jelly wobble, a soft
// sheen, and clear water that bends, tints and mirrors what is around it.

import * as THREE from './vendor/three.bundle.min.js';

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
  // Moving web of light, as on the floor of a shallow pool.
  float web(vec2 p, float t) {
    vec2 q = p + 0.35 * vec2(vnoise(p * 1.7 + t * 0.35), vnoise(p * 1.7 - t * 0.3 + 7.0));
    float a = abs(vnoise(q * 4.0 + t * 0.25) - 0.5), b = abs(vnoise(q * 4.6 - t * 0.2 + 3.0) - 0.5);
    return pow(1.0 - clamp((a + b) * 2.1, 0.0, 1.0), 5.0);
  }
`;

const BAKED_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN, vW, vL;
  uniform float uMirror; // water level for the reflection pass, or -1
  ${JELLY}
  void main() {
    vUv = uv;
    vL = position;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    w.xyz = jelly(w.xyz);
    if (uMirror > 0.0) w.y = 2.0 * uMirror - w.y;
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const BAKED_FRAGMENT = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 uKey;
  uniform vec4 uPool;   // x0, x1, z0, z1
  uniform vec2 uDepths; // bed, surface
  uniform float uMirror, uTime;
  uniform vec4 uBeside; // the model next to this one: x, z, radius, height
  uniform vec3 uSun;    // where the light in the room comes from
  varying vec2 vUv;
  varying vec3 vN, vW, vL;
  ${NOISE}
  void main() {
    if (uMirror > 0.0 && vL.y < uMirror - 0.02) discard;
    vec3 c = texture2D(map, vUv).rgb;
    vec3 n = normalize(vN);
    vec3 v = normalize(cameraPosition - vW);
    float lum = dot(c, vec3(0.3, 0.59, 0.11));
    // Soft vinyl sheen: a broad highlight and a faint rim, strongest on lit clay.
    float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0);
    float hi = pow(clamp(dot(n, normalize(uKey + v)), 0.0, 1.0), 22.0);
    c += c * rim * 0.28 + vec3(1.0, 0.9, 0.74) * lum * hi * 0.16;
    // The next model along the shelf throws a soft shadow onto this one.
    if (uBeside.z > 0.0) {
      float flatSun = length(uSun.xz);
      vec2 l = uSun.xz / flatSun, q = uBeside.xy - vW.xz;
      float aside = abs(q.x * l.y - q.y * l.x);
      float over = vL.y + max(dot(q, l) - uBeside.z, 0.0) * uSun.y / flatSun;
      float shade = (1.0 - smoothstep(uBeside.z * 0.5, uBeside.z * 1.1, aside)) * (1.0 - smoothstep(0.3, uBeside.w, over));
      c *= mix(vec3(1.0), vec3(0.64, 0.57, 0.60), shade * smoothstep(-0.3, 0.5, dot(n, uSun)));
    }
    // Light playing over whatever stands in the water.
    if (vL.y < uDepths.y && vL.x > uPool.x && vL.x < uPool.y && vL.z > uPool.z && vL.z < uPool.w) {
      float deep = smoothstep(uDepths.y, uDepths.y - 0.5, vL.y);
      c *= mix(vec3(1.0), vec3(0.55, 0.82, 0.92), 0.35 + 0.65 * deep);
      c *= 0.94 + 0.6 * web(vL.xz * 1.35 + vL.y * 0.4, uTime) * smoothstep(uDepths.y, uDepths.y - 0.12, vL.y);
    }
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`;

export function sharedUniforms() {
  return {
    uJelly: { value: new THREE.Vector4() },
    uPoke: { value: new THREE.Vector4() },
    uPokeDir: { value: new THREE.Vector3(0, -1, 0) },
    uMirror: { value: -1 },
    uTime: { value: 0 },
    uKey: { value: new THREE.Vector3(-0.35, 0.8, 0.55) },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uBeside: { value: new THREE.Vector4() },
  };
}

export function bakedMaterial(shared, map, water) {
  const [x0, x1, y0, y1, z0, z1] = water;
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      map: { value: map },
      uPool: { value: new THREE.Vector4(x0, x1, -y1, -y0) },
      uDepths: { value: new THREE.Vector2(z0, z1) },
    },
    vertexShader: BAKED_VERTEX,
    fragmentShader: BAKED_FRAGMENT,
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

export function waterMaterial(shared, { behind, depth, mirror, light, water, rings = [], tint = {} }) {
  const [x0, x1, y0, y1] = water;
  const list = Array.from({ length: 8 }, (_, i) => new THREE.Vector4(...(rings[i] ?? [0, 0, 0, 0])));
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      tBehind: { value: behind },
      tDepth: { value: depth },
      tMirror: { value: mirror },
      tLight: { value: light },
      uRes: { value: new THREE.Vector2(1, 1) },
      uClip: { value: new THREE.Vector2(0.1, 100) },
      uRect: { value: new THREE.Vector4(x0, x1, -y1, -y0) },
      uRings: { value: list },
      uDeep: { value: new THREE.Color(tint.deep ?? '#356d8c') },
      uMilk: { value: new THREE.Color(tint.milk ?? '#66a0b8') },
      uPale: { value: new THREE.Color('#b2d6dc') },
      uSky: { value: new THREE.Color('#e6efec') },
    },
    vertexShader: LIVE_VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D tBehind, tDepth, tMirror, tLight;
      uniform vec2 uRes, uClip;
      uniform vec4 uRect;
      uniform vec4 uRings[8]; // x, z, radius, strength
      uniform vec3 uDeep, uMilk, uPale, uSky, uKey;
      uniform float uTime;
      varying vec3 vN, vW, vL, vLN;
      varying float vEye;
      ${NOISE}
      float eye(vec2 uv) {
        float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
        return 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - z * (uClip.y - uClip.x));
      }
      float swell(vec2 p) {
        float h = 0.55 * vnoise(p * 2.3 + uTime * 0.16) + 0.3 * vnoise(p * 5.1 - uTime * 0.22) + 0.12 * vnoise(p * 11.0 + uTime * 0.3);
        for (int i = 0; i < 8; i++) {
          vec4 r = uRings[i];
          if (r.w <= 0.0) continue;
          float d = length(p - r.xy) - r.z;
          h += r.w * 0.16 * sin(d * 46.0 - uTime * 2.4) * exp(-max(d, 0.0) * 7.0) * step(0.0, d);
        }
        return h;
      }
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(cameraPosition - vW);
        float top = smoothstep(0.75, 0.98, vLN.y);
        vec2 p = vL.xz;
        // Slow swell on the surface; the sides stay calm like set resin.
        float e = 0.012;
        float h0 = swell(p);
        vec2 grad = vec2(swell(p + vec2(e, 0.0)) - h0, swell(p + vec2(0.0, e)) - h0) / e;
        vec3 nn = normalize(n + top * 0.075 * vec3(-grad.x, 0.0, -grad.y) + (1.0 - top) * 0.05 * vec3(vnoise(vL.xy * 6.0 + vL.z * 6.0) - 0.5, 0.0, vnoise(vL.zy * 6.0) - 0.5));
        float nv = clamp(dot(nn, v), 0.0, 1.0);

        vec2 uv = gl_FragCoord.xy / uRes;
        float thick = max(eye(uv) - vEye, 0.0);
        vec3 vn = (viewMatrix * vec4(nn, 0.0)).xyz;
        vec2 bend = -(vn.xy - (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy * top) * min(thick, 0.9) * vec2(0.05, 0.05) * (0.4 + 0.9 * top);
        bend += grad * top * min(thick, 0.7) * 0.012;
        vec2 uv2 = uv + bend;
        float t2 = eye(uv2) - vEye;
        if (t2 < 0.02) { uv2 = uv; t2 = thick; }
        vec4 behind = texture2D(tBehind, uv2);
        thick = min(t2, 3.2) * behind.a + 0.9 * (1.0 - behind.a);

        // Beer-Lambert tint plus a little milkiness, like coloured gelatine.
        vec3 through = exp(-thick * vec3(2.5, 0.74, 0.40));
        float milk = 1.0 - exp(-thick * 1.25);
        vec2 luv = vec2((vL.x - uRect.x) / (uRect.y - uRect.x), (vL.z - uRect.z) / (uRect.w - uRect.z));
        vec3 lit = mix(vec3(0.92, 0.94, 0.95) * mix(0.82, 1.0, smoothstep(0.2, 0.8, vLN.z)), mix(texture2D(tLight, luv).rgb, vec3(dot(texture2D(tLight, luv).rgb, vec3(0.3, 0.59, 0.11))) * vec3(0.97, 1.0, 1.02), 0.7), top);
        vec3 body = mix(uMilk, uDeep, smoothstep(0.35, 1.9, thick)) * lit;
        vec3 c = behind.rgb * through + body * milk * 0.92;

        // Pale drifting patches on the surface.
        float patch1 = smoothstep(0.52, 0.72, vnoise(p * 1.9 + vec2(uTime * 0.05, -uTime * 0.03)) * 0.65 + vnoise(p * 4.3 - uTime * 0.06) * 0.35);
        c = mix(c, uPale * lit, top * (0.05 + 0.2 * patch1));
        c += top * lit * uPale * 0.2 * web(p * 0.8, uTime * 0.7);

        // Mirror of the scenery, warm sky where nothing stands.
        vec4 m = texture2D(tMirror, uv + grad * 0.012);
        vec3 refl = m.rgb + uSky * 0.95 * (1.0 - m.a);
        float f = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
        c = mix(c, refl, top * clamp(0.1 + f * 1.1, 0.0, 0.7));
        // Rounded edges and corner catch the light.
        float edge = (1.0 - top) * smoothstep(0.08, 0.6, vLN.y);
        c = mix(c, uPale * 1.05, edge * 0.55);
        c += (1.0 - top) * pow(1.0 - nv, 3.0) * uPale * 0.3;
        // Ripple crests and sun glints.
        for (int i = 0; i < 8; i++) {
          vec4 r = uRings[i];
          if (r.w <= 0.0) continue;
          float d = length(p - r.xy) - r.z;
          float w = sin(d * 46.0 - uTime * 2.4);
          c += top * uPale * r.w * 0.34 * smoothstep(0.72, 1.0, w) * exp(-max(d, 0.0) * 8.0) * step(0.0, d);
        }
        c += top * vec3(1.0, 0.95, 0.85) * pow(clamp(dot(reflect(-v, nn), normalize(uKey + vec3(0.0, -0.2, -0.9))), 0.0, 1.0), 260.0) * 0.8;
        float alpha = 1.0 - (1.0 - behind.a) * (1.0 - clamp(milk * 1.35, 0.0, 0.96));
        gl_FragColor = vec4(c, alpha);
        #include <colorspace_fragment>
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
      varying vec2 vUv;
      varying vec3 vN, vW;
      ${NOISE}
      void main() {
        float s = vUv.y * 2.6 - uTime * 1.5;
        float a = vnoise(vec2(vUv.x * 9.0, s)), b = vnoise(vec2(vUv.x * 21.0 + 5.0, s * 1.7));
        float streak = smoothstep(0.42, 0.85, a * 0.6 + b * 0.4);
        float foam = smoothstep(uLength - 0.3, uLength, vUv.y + 0.12 * a);
        vec3 c = mix(vec3(0.27, 0.56, 0.61), vec3(0.80, 0.91, 0.88), clamp(0.25 + streak + foam, 0.0, 1.0));
        float rim = uRim * (1.0 - 0.6 * foam) * (0.3 + 0.7 * smoothstep(0.25, 0.95, 1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW)))));
        c = mix(c, vec3(0.20, 0.52, 0.60), rim * 0.8);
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

/* ---------- Soft shadow on the paper, lamp glows, drifting specks ---------- */

export function shadowMaterial(shared, map) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map } },
    vertexShader: 'varying vec2 vUv; varying vec4 vClip; void main() { vUv = uv; vClip = gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      varying vec2 vUv;
      varying vec4 vClip;
      void main() {
        vec4 c = texture2D(map, vec2(vUv.x, 1.0 - vUv.y));
        float a = c.a;
        // Melt into the paper before the canvas ends.
        vec2 e = abs(vClip.xy / vClip.w);
        a *= smoothstep(1.0, 0.75, max(e.x, e.y));
        gl_FragColor = vec4(c.rgb * a, a);
      }
    `,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
}

// Camera-facing quads: lamp halos, fireflies, petals or chimney smoke.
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
    fly: 'p += 0.28 * vec3(sin(uTime * 0.5 + s * 17.0), 0.7 * sin(uTime * 0.7 + s * 31.0), cos(uTime * 0.43 + s * 23.0)); fade = 0.35 + 0.65 * smoothstep(-0.3, 0.8, sin(uTime * 1.3 + s * 40.0));',
    fall: 'float f = fract(uTime * 0.045 + s); p += vec3(0.5 * sin(f * 9.0 + s * 20.0), -f * (p.y - 1.25), 0.4 * cos(f * 7.0 + s * 9.0)); fade = smoothstep(0.0, 0.06, f) * smoothstep(1.0, 0.94, f); a = uTime * (0.6 + s) + s * 9.0;',
    smoke: 'float f = fract(uTime * 0.07 + s); p += vec3(0.25 * f + 0.05 * sin(f * 8.0 + s * 9.0), f * 0.95, 0.0); size *= 0.45 + 1.5 * f; fade = smoothstep(0.0, 0.12, f) * (1.0 - f);',
  };
  const looks = {
    glow: 'float a = exp(-r * r * 4.2) * 0.5 * smoothstep(1.0, 0.6, r); gl_FragColor = vec4(vec3(1.0, 0.68, 0.27) * a, a * 0.12);',
    fly: 'float a = (smoothstep(0.24, 0.12, r) + 0.45 * exp(-r * r * 7.0) * smoothstep(1.0, 0.6, r)) * vFade; gl_FragColor = vec4(vec3(1.0, 0.88, 0.45) * a, a * 0.75);',
    fall: 'float a = smoothstep(1.0, 0.8, length(vC * vec2(1.0, 1.9))) * vFade; gl_FragColor = vec4(mix(uTint, uTint * 1.15, vC.x * 0.5 + 0.5) * a, a);',
    smoke: 'float a = smoothstep(1.0, 0.2, r) * 0.42 * vFade; gl_FragColor = vec4(vec3(1.0, 0.965, 0.9) * a, a);',
  };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uTint: { value: new THREE.Vector3(0.96, 0.72, 0.2) } },
    vertexShader: /* glsl */ `
      attribute vec2 corner, info;
      uniform float uTime;
      varying vec2 vC;
      varying float vFade;
      ${JELLY}
      void main() {
        vC = corner;
        float size = info.x, s = info.y, fade = 1.0, a = 0.0;
        vec3 p = position;
        ${moves[mode]}
        vFade = fade;
        vec4 mv = viewMatrix * vec4(jelly((modelMatrix * vec4(p, 1.0)).xyz), 1.0);
        vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * corner * size;
        mv.xy += q;
        ${mode === 'glow' ? 'mv.z += 0.12;' : ''}
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `uniform vec3 uTint; varying vec2 vC; varying float vFade; void main() { float r = length(vC); ${looks[mode]} }`,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  return mesh;
}

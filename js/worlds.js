// What each diorama is made of besides its baked model: water, ripples, the
// waterfall, lamp glows and drifting specks. Positions are x, y (up), z.

import data from './world-data.js';
import { THREE } from './materials.js';

const BASE = new URL('../assets/worlds/', import.meta.url);

const glows = (slug, size) => (data[slug]?.lamps ?? []).map(([x, y, z, e], i) => [x, y, z, size * (0.7 + 0.5 * Math.min(e, 1.4)), i * 0.37]);
const scatter = (n, [x0, x1], [y0, y1], [z0, z1], size) => Array.from({ length: n }, (_, i) => {
  const r = (k) => ((Math.sin((i + 1) * k) * 43758.5453) % 1 + 1) % 1;
  return [x0 + (x1 - x0) * r(12.9898), y0 + (y1 - y0) * r(78.233), z0 + (z1 - z0) * r(37.719), size * (0.7 + 0.6 * r(4.31)), r(93.1)];
});

// The Merlion's jet: from its mouth, out over the quay and down into the bay.
const jet = ([x0, y0, z0], [x1, y1, z1], n = 14) => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n;
  return [x0 + (x1 - x0) * t, y0 + 0.3 * t + (y1 - y0 - 0.3) * t * t, z0 + (z1 - z0) * t, 0.55 + 1.05 * t ** 1.4];
});

export const WORLDS = {
  'captain-kopi': {
    ...data['captain-kopi'],
    corner: 0.18,
    // x, z, radius, strength: rings that spread from whatever sits in the water.
    rings: [[0.4, -0.33, 0.09, 1.2], [0.62, 1.12, 0.42, 0.9], [1.5, 0.02, 0.2, 0.55], [0.28, 0.6, 0.05, 0.35], [0.94, 0.6, 0.05, 0.35], [-0.4, 0.6, 0.05, 0.3], [0.94, 0.17, 0.05, 0.3]],
    fall: { width: 0.13, round: true, points: jet([-0.74, 2.86, -0.84], [0.4, 0.98, -0.33]) },
    sprites: { glow: glows('captain-kopi', 0.34) },
  },
  'little-wander': {
    ...data['little-wander'],
    corner: 0.22,
    tint: { deep: '#356f8a', milk: '#66a1b8' },
    rings: [[0.42, -1.06, 0.12, 1.2], [1.36, 1.12, 0.24, 0.7], [0.92, 1.44, 0.04, 0.35], [0.42, 1.44, 0.04, 0.3], [1.3, 0.4, 0.1, 0.25]],
    fall: { width: 0.3, points: [[0.42, 1.735, -1.93, 0.75], [0.42, 1.735, -1.6, 0.85], [0.42, 1.73, -1.42, 0.95], [0.42, 1.68, -1.28], [0.42, 1.5, -1.2], [0.42, 1.2, -1.15, 1.05], [0.42, 0.89, -1.12, 1.15]] },
    petal: [0.95, 0.66, 0.2],
    sprites: {
      glow: glows('little-wander', 0.42),
      fly: scatter(16, [-1.7, 1.6], [1.4, 2.3], [-1.1, 1.3], 0.055),
      fall: scatter(10, [-2, 0], [2.7, 3], [-1.6, 0], 0.036),
    },
  },
  voxelume: {
    ...data.voxelume,
    corner: 0.012,
    tint: { deep: '#376e8f', milk: '#69a1bb' },
    rings: [],
    petal: [0.96, 0.62, 0.6],
    sprites: {
      glow: glows('voxelume', 0.26),
      fall: scatter(22, [-1.9, 0.2], [2.2, 3.2], [-0.4, 1.5], 0.036),
      smoke: data.voxelume?.chimney ? Array.from({ length: 7 }, (_, i) => [...data.voxelume.chimney, 0.17, i / 7]) : [],
    },
  },
  'revenge-of-the-sip': {
    ...data['revenge-of-the-sip'],
    round: true, // half a globe, and no water
    hover: [0.028, 0.075, 0.04, 0.03],
    sprites: {
      // The lamps of the city, and Bardiche's drive.
      glow: [...glows('revenge-of-the-sip', 0.3), [0.44, 2.87, -2.14, 0.34, 0.6]],
      // Sirocco's four engines.
      jet: [[0.0, 2.15, 1.11], [0.03, 1.94, 1.03], [0.06, 2.31, 0.68], [0.09, 2.1, 0.61]].map(([x, y, z], i) => [x, y, z, 0.17, i * 0.29]),
    },
  },
  'battle-of-enfeil': {
    ...data['battle-of-enfeil'],
    hover: [0.035, 0.006, 0.05, 0.006], // Okimora, afloat
    // The same outline as in the game, sunk into the ground. No water here.
    shield: { at: [0.45, 2.31, -1.08], wide: 0.72, tall: 2.02, taper: 0.575, ground: 0.83 },
    sprites: {
      glow: [...glows('battle-of-enfeil', 0.3), [1.24, 1.05, 1.12, 0.62, 0.4]],
      // Smoke from the burning piece of wreck, and a little from the other one.
      soot: [...Array.from({ length: 16 }, (_, i) => [1.22 + 0.07 * Math.sin(i * 2.4), 0.98, 1.08 + 0.07 * Math.cos(i * 2.4), 0.26, (i + 0.5) / 16]),
        ...Array.from({ length: 7 }, (_, i) => [1.3, 1.02, -0.9, 0.13, (i + 0.2) / 7])],
      fire: [[1.08, 0.86, 1.02, 0.17, 0.13], [1.42, 0.86, 1.05, 0.15, 0.55], [1.24, 0.9, 1.06, 0.25, 0.31], [1.02, 0.76, 1.24, 0.12, 0.77], [1.36, 0.78, 1.26, 0.14, 0.92]],
    },
  },
};

// Fetch and read a file, trying again if the connection drops part-way.
async function grab(url, read, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw Object.assign(new Error(`${response.status} ${url}`), { final: response.status < 500 });
      return await response[read]();
    } catch (error) {
      if (error.final || i >= tries) throw error;
      await new Promise((resolve) => { setTimeout(resolve, 250 * 3 ** (i - 1)); });
    }
  }
}

async function picture(url) {
  const blob = await grab(url, 'blob');
  // Decode off the main thread, untouched by colour or alpha conversion.
  return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

// The jelly bends vertices, so a big flat triangle stays put while finer detail
// on top of it moves. Split long edges, or a squeeze pushes windows inside
// their walls and shows the unlit clay behind them. An edge is split by its
// length alone, so neighbouring triangles always agree and no cracks open.
const LONGEST_EDGE = 0.15;

function refine(pos, nor, tex, index) {
  const P = Array.from(pos), N = Array.from(nor), T = Array.from(tex);
  let tris = Array.from(index);
  let middles;
  const middle = (a, b) => {
    const A = a * 3, B = b * 3;
    if ((P[A] - P[B]) ** 2 + (P[A + 1] - P[B + 1]) ** 2 + (P[A + 2] - P[B + 2]) ** 2 <= LONGEST_EDGE ** 2) return -1;
    const key = Math.min(a, b) * 2 ** 24 + Math.max(a, b);
    let m = middles.get(key);
    if (m === undefined) {
      m = P.length / 3;
      middles.set(key, m);
      const x = N[A] + N[B], y = N[A + 1] + N[B + 1], z = N[A + 2] + N[B + 2], l = Math.hypot(x, y, z) || 1;
      for (let k = 0; k < 3; k++) P.push((P[A + k] + P[B + k]) / 2);
      N.push(x / l, y / l, z / l);
      T.push((T[a * 2] + T[b * 2]) / 2, (T[a * 2 + 1] + T[b * 2 + 1]) / 2);
    }
    return m;
  };
  do {
    middles = new Map();
    const next = [];
    for (let i = 0; i < tris.length; i += 3) {
      let [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]];
      let ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
      const cuts = (ab >= 0) + (bc >= 0) + (ca >= 0);
      if (cuts === 0) {
        next.push(a, b, c);
      } else if (cuts === 3) {
        next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      } else {
        // Turn the triangle until its cut edges come first.
        while (ab < 0 || (cuts === 2 && bc < 0)) {
          [a, b, c] = [b, c, a];
          [ab, bc, ca] = [bc, ca, ab];
        }
        if (cuts === 1) next.push(a, ab, c, ab, b, c);
        else next.push(ab, b, bc, a, ab, bc, a, bc, c);
      }
    }
    tris = next;
  } while (middles.size);
  return { pos: P, nor: N, tex: T, index: tris };
}

let loader;
async function model(url) {
  loader ??= new THREE.GLTFLoader().setMeshoptDecoder(THREE.MeshoptDecoder);
  const gltf = await loader.parseAsync(await grab(url, 'arrayBuffer'), '');
  const parts = {};
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    // Unpack the compact attributes into world units, so shaders and picking
    // can use positions directly.
    const source = node.geometry;
    const geometry = new THREE.BufferGeometry();
    const p = source.attributes.position, n = source.attributes.normal, uv = source.attributes.uv;
    const pos = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3), tex = new Float32Array(p.count * 2);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(node.matrixWorld).toArray(pos, i * 3);
      v.fromBufferAttribute(n, i).transformDirection(node.matrixWorld).toArray(nor, i * 3);
      tex[i * 2] = uv.getX(i);
      tex[i * 2 + 1] = uv.getY(i);
    }
    const fine = refine(pos, nor, tex, source.index.array);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(fine.pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(fine.nor, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(fine.tex, 2));
    geometry.setIndex(fine.index);
    // The same shape before it was split, plenty for the shadow it throws.
    geometry.userData.coarse = new THREE.BufferGeometry().setAttribute('position', geometry.attributes.position).setIndex(Array.from(source.index.array));
    let name = node.name;
    for (let up = node; up && !data[name]; up = up.parent) if (/^(static|plane|prop|boat|pads)/.test(up.name)) { name = up.name; break; }
    parts[name.match(/^(static|plane|prop|boat|pads)/)?.[1] ?? name] = geometry;
  });
  return parts;
}

export async function loadWorld(slug) {
  const file = (name) => new URL(`${slug}${name}`, BASE).href;
  const pictures = ['paint', 'sky', 'lamps', ...(WORLDS[slug].water ? ['surface'] : [])];
  const [parts, paint, sky, lamps, surface] = await Promise.all([model(file('.glb')), ...pictures.map((name) => picture(file(`-${name}.webp`)))]);
  return { parts, paint, sky, lamps, surface };
}

/** The sharper paint used by the enlarged view. */
export const loadSharpPaint = (slug) => picture(new URL(`${slug}-paint-4k.webp`, BASE).href);

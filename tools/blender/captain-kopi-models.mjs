// Copies the captain and the Merlion out of the Captain Kopi game, posed for
// the diorama, so captain_kopi.py can rebuild them in clay.
//
// node tools/blender/captain-kopi-models.mjs <captain-kopi checkout with npm packages installed>

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const game = resolve(process.argv[2] ?? '');
const load = (path) => import(pathToFileURL(path).href);

// The game paints its fabrics on canvases; only the shapes matter here.
const canvas = () => ({ width: 0, height: 0, style: {}, getContext: () => new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true }) });
globalThis.document ??= { createElement: canvas, createElementNS: canvas };

const three = join(createRequire(join(game, 'package.json')).resolve('three'), '..', 'three.module.js');
const THREE = await load(three);
const { mergeVertices } = await load(join(three, '..', '..', 'examples', 'jsm', 'utils', 'BufferGeometryUtils.js'));
const { createCaptain } = await load(join(game, 'src', 'captain.js'));
const { buildMerlion } = await load(join(game, 'src', 'street', 'merlion.js'));
const { V3, loft, tube } = await load(join(game, 'src', 'geo.js'));

const round = (list, k) => Array.from(list, (v) => Math.round(v * k) / k);

/** One entry per mesh: colour, depth of its fur, points and triangles. */
function parts(root) {
  const out = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.material.color) return;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    g = mergeVertices(g, 1e-4);
    const fur = o.children.find((c) => c.isInstancedMesh && c.geometry === o.geometry);
    o.geometry.computeBoundingSphere();
    out.push({
      colour: `#${o.material.color.getHexString()}`,
      pile: fur ? Math.round((fur.boundingSphere.radius - o.geometry.boundingSphere.radius) * 1e3) / 1e3 : 0,
      points: round(g.attributes.position.array, 1e3),
      faces: Array.from(g.index.array),
    });
  });
  return out;
}

/** The striped shirt and lapels are painted on in the game; cut them as shapes. */
function shirt() {
  const profile = [[0.55, 0.50], [0.58, 0.565], [0.68, 0.575], [0.85, 0.55], [1.02, 0.52], [1.18, 0.475], [1.3, 0.40], [1.4, 0.27]];
  // Texture pixel (1024 x 512) to a point just off the jacket.
  const at = (px, py, lift) => {
    const y = 0.55 + (1 - py / 512) * 0.85, i = Math.max(0, profile.findIndex(([h]) => h >= y) - 1);
    const [[y0, r0], [y1, r1]] = [profile[i], profile[i + 1]];
    const r = r0 + ((r1 - r0) * (y - y0)) / (y1 - y0) + lift, a = (1 - px / 1024) * Math.PI * 2;
    return V3(-Math.sin(a) * r, y, -Math.cos(a) * r * 0.84);
  };
  const left = (py) => 420 + (84 * py) / 232, right = (py) => 604 - (100 * py) / 232;
  const group = new THREE.Group();
  const add = (geometry, color) => group.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color })));
  for (let y = 6, blue = true; y < 226;) {
    const end = Math.min(y + (blue ? 22 : 24), 230);
    add(loft([0, 1, 2].map((i) => { const py = y + ((end - y) * i) / 2; return Array.from({ length: 9 }, (_, j) => at(left(py) + ((right(py) - left(py)) * j) / 8, py, 0.012)); }).reverse(), { caps: false, closed: false }), blue ? '#4aa3f5' : '#ffffff');
    y = end;
    blue = !blue;
  }
  const seam = (pixels, r, color) => add(tube(pixels.map(([x, y]) => at(x, y, 0.012)), r, 28, 6), color);
  seam([[604, 6], [554, 120], [504, 232], [434, 330], [430, 420], [430, 505]], 0.016, '#8f98a8');
  seam([[420, 6], [462, 120], [504, 232]], 0.016, '#8f98a8');
  seam([[626, 6], [572, 130], [522, 240], [450, 336], [446, 420], [446, 505]], 0.012, '#0a63dd');
  seam([[398, 6], [440, 110], [484, 214]], 0.012, '#0a63dd');
  return group;
}

const captain = createCaptain();
const body = captain.root.children[0];
const arm = (side) => body.children.find((o) => o.isGroup && Math.abs(o.position.x - side * 0.4) < 1e-6);
arm(1).rotation.set(0.12, 0, 2.3); // a wave
arm(-1).rotation.set(-1.2, 0, 0.12); // holding out his kopi
captain.head.rotation.set(-0.24, 0, 0.05); // looking up at whoever is looking in
body.add(shirt());

const merlion = buildMerlion().group;
merlion.position.set(0, 0, 0);
merlion.rotation.set(0, 0, 0);

captain.root.updateMatrixWorld(true);
const hand = arm(-1).localToWorld(V3(0, -0.72, 0.01)).toArray();
const data = { hand: round(hand, 1e3), captain: parts(captain.root), merlion: parts(merlion) };
const file = new URL('captain-kopi-models.json.gz', import.meta.url);
const packed = gzipSync(JSON.stringify(data), { level: 9 });
writeFileSync(file, packed);

for (const name of ['captain', 'merlion']) {
  for (const p of data[name]) {
    const axis = (k) => p.points.filter((_, i) => i % 3 === k);
    const range = [0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (const v of axis(k)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return `${lo.toFixed(2)}..${hi.toFixed(2)}`; });
    console.log(name, p.colour, `pile ${p.pile}`, `${p.faces.length / 3} tris`, range.join('  '));
  }
}
console.log('hand', data.hand, `${Math.round(packed.length / 1024)} KB`);

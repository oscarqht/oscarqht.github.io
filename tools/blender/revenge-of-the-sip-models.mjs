// Copies Sirocco and Bardiche out of Captain Kopi: Revenge of the Sip, so
// revenge_of_the_sip.py can rebuild them in clay. The small machinery that
// covers the game's hulls is left out: at this size it would only be noise.
//
// node tools/blender/revenge-of-the-sip-models.mjs <checkout with npm packages installed>

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const game = resolve(process.argv[2] ?? '');
const load = (...path) => import(pathToFileURL(join(game, 'src', 'assets', ...path)).href);
createRequire(join(game, 'package.json')).resolve('three'); // fails early without the packages

const { Builder } = await load('core', 'builder.js');
const { ALLY, FOE } = await load('core', 'palette.js');
const { sirocco } = await load('ships', 'sirocco.js');
const { bardiche } = await load('ships', 'bardiche.js');

// Paints that the ships mix for themselves.
const OWN = { blue: [0.043, 0.118, 0.239], armour: [0.367, 0.37, 0.386], ink: [0.05, 0.052, 0.058] };

const round = (v, k) => Math.round(v * k) / k;
const sub = (a, b) => a.map((v, k) => v - b[k]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// The game's chamfered block: six inset faces, then strips along the edges.
// Where the chamfer is too fine to see here, put the plain corners back.
const FACES = [[1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4], [4, 5, 7, 6], [0, 2, 3, 1]];
function plain(part, finest) {
  if (part.i.length !== 132 || part.p.length % 72) return part;
  const at = (f, k) => part.p.slice((f * 4 + k) * 3, (f * 4 + k) * 3 + 3);
  const planes = FACES.map((_, f) => { const n = cross(sub(at(f, 2), at(f, 0)), sub(at(f, 3), at(f, 1))); return [n, dot(n, at(f, 0))]; });
  const p = [];
  for (let c = 0; c < 8; c++) {
    const [[a, d], [b, e], [q, g]] = planes.filter((_, f) => FACES[f].includes(c)), det = dot(a, cross(b, q));
    if (Math.abs(det) < 1e-9) return part;
    const [u, v, w] = [cross(b, q), cross(q, a), cross(a, b)];
    p.push(...[0, 1, 2].map((k) => (d * u[k] + e * v[k] + g * w[k]) / det));
  }
  const f = FACES.findIndex((q) => q.includes(0)), chamfer = Math.hypot(...sub(p.slice(0, 3), at(f, FACES[f].indexOf(0)))) / Math.SQRT2;
  if (!(chamfer < finest)) return part;
  return { p, n: p.map((_, k) => (k % 3 ? 0 : 1)), t: Array(16).fill(0), i: FACES.flatMap(([k, l, m, o]) => [k, l, m, k, m, o]), w: null, fixed: part.fixed };
}

/** Notes every piece as it is added, in metres: its paint, points and triangles. */
class Collector extends Builder {
  constructor(seed, { paints, small, thin, finest }) {
    super(seed);
    Object.assign(this, { paints, small, thin, finest, pieces: [] });
  }

  name([r, g, b]) {
    // Compare as seen, not as light, so dark paints stay apart.
    const far = ([x, y, z]) => (Math.sqrt(x) - Math.sqrt(r)) ** 2 + (Math.sqrt(y) - Math.sqrt(g)) ** 2 + (Math.sqrt(z) - Math.sqrt(b)) ** 2;
    return Object.keys(this.paints).reduce((best, key) => (far(this.paints[key]) < far(this.paints[best]) ? key : best));
  }

  add(part, o = {}) {
    const sink = o.mat || 'hull', before = this.sinks.get(sink), from = before ? before.p.n : 0, first = before ? before.i.n : 0;
    part = plain(part, this.finest);
    super.add(part, o);
    const { p, i } = this.sinks.get(sink), base = from / 3;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let v = from; v < p.n; v++) { lo[v % 3] = Math.min(lo[v % 3], p.a[v]); hi[v % 3] = Math.max(hi[v % 3], p.a[v]); }
    const size = hi.map((v, k) => v - lo[k]).sort((a, b) => b - a);
    if (sink !== 'light' && (size[0] < this.small || size[1] < this.thin)) return this;

    // Weld the points, then sort the triangles by paint.
    const seen = new Map(), points = [], weld = [];
    for (let v = from; v < p.n; v += 3) {
      const at = [round(p.a[v], 1e3), round(p.a[v + 1], 1e3), round(p.a[v + 2], 1e3)], key = at.join();
      if (!seen.has(key)) { seen.set(key, points.length / 3); points.push(...at); }
      weld.push(seen.get(key));
    }
    const faces = {};
    for (let k = first; k < i.n; k += 3) {
      const [a, b, c] = [i.a[k], i.a[k + 1], i.a[k + 2]].map((v) => v - base), tri = [weld[a], weld[b], weld[c]];
      if (new Set(tri).size < 3) continue;
      const tint = part.c?.[a]?.tint ?? o.tint ?? this.tint;
      (faces[this.name(tint)] ??= []).push(...tri);
    }
    this.pieces.push({ kind: sink, size: round(size[0], 100), points, faces });
    return this;
  }
}

function copy(build, seed, options) {
  const b = new Collector(seed, options);
  build(b);
  const sockets = Object.fromEntries(Object.entries(b.sockets).map(([k, v]) => [k, v.toArray().map((q) => round(q, 1e3))]));
  return { sockets, pieces: b.pieces };
}

const data = {
  sirocco: copy(sirocco, 5, { paints: { ...ALLY, ink: OWN.ink }, small: 0.6, thin: 0.16, finest: 0.03 }),
  bardiche: copy(bardiche, 9, { paints: { ...FOE, ...OWN }, small: 11, thin: 2, finest: 0.7 }),
};
const file = new URL('revenge-of-the-sip-models.json.gz', import.meta.url);
writeFileSync(file, gzipSync(JSON.stringify(data), { level: 9 }));
for (const [name, { pieces }] of Object.entries(data)) {
  console.log(name, pieces.length, 'pieces', pieces.reduce((sum, q) => sum + Object.values(q.faces).reduce((n, f) => n + f.length / 3, 0), 0), 'triangles');
}

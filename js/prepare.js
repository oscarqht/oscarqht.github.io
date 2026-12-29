// The tree and the fine meshes are made once. Share one worker so several
// models arriving together don't all grow large scratch arrays at once.
let worker, idle;
let available = typeof Worker === 'function';
let queue = Promise.resolve();

function compute(mesh) {
  return mesh ? refine(mesh.pos, mesh.nor, mesh.tex, mesh.index) : leafPicture();
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    const result = compute(data);
    const arrays = data ? Object.values(result) : [result.data];
    self.postMessage(result, arrays.map((a) => a.buffer));
  };
}

function stopWorker() {
  worker?.terminate();
  worker = null;
}

async function run(mesh) {
  if (!available || (!mesh && typeof OffscreenCanvas !== 'function')) return compute(mesh);
  clearTimeout(idle);
  try {
    worker ??= new Worker(import.meta.url, { type: 'module' });
    // Keep the inputs until the reply, so a blocked worker can fall back.
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = worker.onmessageerror = reject;
      worker.postMessage(mesh);
    });
  } catch {
    stopWorker();
    available = false;
    return compute(mesh);
  } finally {
    idle = setTimeout(stopWorker, 3000);
  }
}

export function prepare(mesh = null) {
  const result = queue.then(() => run(mesh));
  queue = result.then(() => {}, () => {});
  return result;
}

// The tree outside as one picture: red the boughs near the glass, green the
// smaller leaves behind them, blue all of it blurred, for light seen hanging in
// the air. Every twig is painted in its own grey. The shader shows only twigs
// darker than a limit, so moving that limit makes the tree thick or thin
// without the leaves ever lining up in a pattern.
export const LEAF_TILE = 14;

function leafPicture(size = 768) {
  let seed = 4711;
  const random = (from = 0, to = 1) => { seed = (seed * 16807) % 2147483647; return from + (to - from) * (seed / 2147483647); };

  const layer = (width, draw) => {
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, width)
      : Object.assign(document.createElement('canvas'), { width, height: width });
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

  const image = new ImageData(size, size), { data } = image;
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
  return image;
}

// The jelly bends vertices, so a big flat triangle stays put while finer detail
// on top of it moves. Split long edges, or a squeeze pushes windows inside
// their walls and shows the unlit clay behind them. An edge is split by its
// length alone, so neighbouring triangles always agree and no cracks open.
const LONGEST_EDGE = 0.15;

function refine(pos, nor, tex, index) {
  const P = Array.from(pos), N = Array.from(nor), T = Array.from(tex);
  let tris = index;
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
  const Index = P.length / 3 >= 65535 ? Uint32Array : Uint16Array;
  return { pos: new Float32Array(P), nor: new Float32Array(N), tex: new Float32Array(T), index: new Index(tris) };
}

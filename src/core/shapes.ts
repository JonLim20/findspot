import { meanAndSd } from './stats';

/**
 * Every way of cutting the image into shapes, from thousands of small ones to a handful of big ones. Building it is
 * slow and happens once. Cutting it at a chosen number of shapes is quick, so the user can move a slider freely.
 */
export interface ShapeTree {
  /** Smallest piece each pixel belongs to, from 0. -1 where there is no data. */
  pieces: Int32Array;
  count: number;
  /** Step i joins piece gone[i] into piece kept[i]. The most alike neighbours are joined first. */
  kept: Int32Array;
  gone: Int32Array;
}

/** Width in pixels of the smallest pieces. */
const PIECE = 5;
export const FEWEST_SHAPES = 6;

/** Lowest key first. Carries two whole numbers with each key. */
class Queue {
  size = 0;
  key = 0;
  a = 0;
  b = 0;
  private keys = new Float64Array(1024);
  private as = new Int32Array(1024);
  private bs = new Int32Array(1024);

  push(key: number, a: number, b: number): void {
    if (this.size === this.keys.length) this.grow();
    const { keys, as, bs } = this;
    let i = this.size++;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (keys[up] <= key) break;
      keys[i] = keys[up];
      as[i] = as[up];
      bs[i] = bs[up];
      i = up;
    }
    keys[i] = key;
    as[i] = a;
    bs[i] = b;
  }

  /** Takes the lowest entry off the queue and leaves it in key, a and b. */
  pop(): boolean {
    if (this.size === 0) return false;
    const { keys, as, bs } = this;
    this.key = keys[0];
    this.a = as[0];
    this.b = bs[0];
    const n = --this.size;
    const key = keys[n];
    let i = 0;
    for (;;) {
      let down = 2 * i + 1;
      if (down >= n) break;
      if (down + 1 < n && keys[down + 1] < keys[down]) down++;
      if (keys[down] >= key) break;
      keys[i] = keys[down];
      as[i] = as[down];
      bs[i] = bs[down];
      i = down;
    }
    keys[i] = key;
    as[i] = as[n];
    bs[i] = bs[n];
    return true;
  }

  private grow(): void {
    const longer = <T extends Float64Array | Int32Array>(old: T, next: T): T => (next.set(old), next);
    this.keys = longer(this.keys, new Float64Array(this.keys.length * 2));
    this.as = longer(this.as, new Int32Array(this.as.length * 2));
    this.bs = longer(this.bs, new Int32Array(this.bs.length * 2));
  }
}

export function buildShapes(bands: Float32Array[], mask: Uint8Array, width: number, height: number, onProgress?: (p: number) => void): ShapeTree {
  // A common scale, so that a bright band does not outvote the others.
  const scaled = bands.map((b) => {
    const { mean, sd } = meanAndSd(b, mask);
    return b.map((v) => (v - mean) / sd);
  });
  const { pieces, count } = smallPieces(scaled, mask, width, height);
  onProgress?.(0.5);
  return { pieces, count, ...joinPieces(scaled, pieces, count, width, height, (p) => onProgress?.(0.5 + p * 0.5)) };
}

/** Small even pieces that follow edges: SNIC (Achanta and Süsstrunk 2017). */
function smallPieces(bands: Float32Array[], mask: Uint8Array, width: number, height: number): { pieces: Int32Array; count: number } {
  const d = bands.length;
  const pieces = new Int32Array(mask.length).fill(-1);
  const across = Math.max(1, Math.round(width / PIECE));
  const down = Math.max(1, Math.round(height / PIECE));
  const queue = new Queue();
  const sums: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  const sizes: number[] = [];
  const seed = (i: number): void => {
    queue.push(0, i, sizes.length);
    for (let b = 0; b < d; b++) sums.push(0);
    xs.push(0);
    ys.push(0);
    sizes.push(0);
  };
  // Colour is averaged over the bands and set against distance measured in pieces.
  const spread = 0.125 / (PIECE * PIECE);
  const grow = (): void => {
    while (queue.pop()) {
      const i = queue.a;
      const k = queue.b;
      if (pieces[i] >= 0) continue;
      pieces[i] = k;
      const x = i % width;
      const y = (i - x) / width;
      const n = ++sizes[k];
      const cx = (xs[k] += x) / n;
      const cy = (ys[k] += y) / n;
      for (let b = 0; b < d; b++) sums[k * d + b] += bands[b][i];
      const visit = (j: number, xx: number, yy: number): void => {
        if (pieces[j] >= 0 || !mask[j]) return;
        let colour = 0;
        for (let b = 0; b < d; b++) {
          const t = bands[b][j] - sums[k * d + b] / n;
          colour += t * t;
        }
        queue.push(colour / d + ((xx - cx) ** 2 + (yy - cy) ** 2) * spread, j, k);
      };
      if (x > 0) visit(i - 1, x - 1, y);
      if (x < width - 1) visit(i + 1, x + 1, y);
      if (y > 0) visit(i - width, x, y - 1);
      if (y < height - 1) visit(i + width, x, y + 1);
    }
  };
  for (let r = 0; r < down; r++) {
    for (let c = 0; c < across; c++) {
      const i = Math.floor(((r + 0.5) * height) / down) * width + Math.floor(((c + 0.5) * width) / across);
      if (mask[i]) seed(i);
    }
  }
  grow();
  // Ground cut off from every starting point, such as a gap between clouds.
  for (let i = 0; i < pieces.length; i++) {
    if (!mask[i] || pieces[i] >= 0) continue;
    seed(i);
    grow();
  }
  // Two starting points on one pixel leave an empty piece behind, so number them afresh.
  const number = new Int32Array(sizes.length).fill(-1);
  let count = 0;
  for (let i = 0; i < pieces.length; i++) if (pieces[i] >= 0) pieces[i] = number[pieces[i]] < 0 ? (number[pieces[i]] = count++) : number[pieces[i]];
  return { pieces, count };
}

/**
 * Joins the two neighbours that lose least by it, again and again (Beaulieu and Goldberg 1989). The loss is how much
 * detail disappears when both take their shared average colour, for each step of the border that goes with it
 * (Koepfler and others 1994). A long border between similar ground goes early, and a sharp edge stays.
 */
function joinPieces(bands: Float32Array[], pieces: Int32Array, count: number, width: number, height: number, onProgress: (p: number) => void): { kept: Int32Array; gone: Int32Array } {
  const d = bands.length;
  const size = new Float64Array(count);
  const mean = new Float64Array(count * d);
  const touching = Array.from({ length: count }, () => new Map<number, number>());
  const meet = (a: number, b: number): void => {
    if (a === b || a < 0 || b < 0) return;
    touching[a].set(b, (touching[a].get(b) ?? 0) + 1);
    touching[b].set(a, (touching[b].get(a) ?? 0) + 1);
  };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const a = pieces[i];
      if (a < 0) continue;
      if (x < width - 1) meet(a, pieces[i + 1]);
      if (y < height - 1) meet(a, pieces[i + width]);
      size[a]++;
      for (let b = 0; b < d; b++) mean[a * d + b] += bands[b][i];
    }
  }
  for (let a = 0; a < count; a++) for (let b = 0; b < d; b++) mean[a * d + b] /= size[a];
  /** The neighbours of each piece and, in the same places, the length of the border shared with each. */
  const beside = touching.map((t) => [...t.keys()]);
  const border = touching.map((t) => [...t.values()]);
  touching.length = 0;
  const loss = (a: number, b: number, shared: number): number => {
    let apart = 0;
    for (let k = 0; k < d; k++) apart += (mean[a * d + k] - mean[b * d + k]) ** 2;
    return (((size[a] * size[b]) / (size[a] + size[b])) * apart) / shared;
  };

  // Each piece remembers only its best neighbour and the loss of joining it. A plain of grainy ground touches thousands
  // of pieces, and queueing every one of them again after each join took minutes and filled the computer's memory.
  const friend = new Int32Array(count).fill(-1);
  const least = new Float64Array(count).fill(Infinity);
  /** 1 where the best neighbour has drifted away. The loss is then at least "least", and is worked out when its turn comes. */
  const drifted = new Uint8Array(count);
  const queue = new Queue();
  const choose = (a: number): void => {
    least[a] = Infinity;
    drifted[a] = 0;
    const [all, shared] = [beside[a], border[a]];
    for (let i = 0; i < all.length; i++) {
      const l = loss(a, all[i], shared[i]);
      if (l < least[a]) {
        least[a] = l;
        friend[a] = all[i];
      }
    }
    if (all.length) queue.push(least[a], a, 0);
  };
  for (let a = 0; a < count; a++) choose(a);
  const alive = new Uint8Array(count).fill(1);
  /** Where each neighbour of the piece being joined stands in its list, counted from 1. */
  const place = new Int32Array(count);
  const drop = (a: number, i: number): void => {
    const [all, shared] = [beside[a], border[a]];
    const [last, length] = [all.pop()!, shared.pop()!];
    if (i === all.length) return;
    all[i] = last;
    shared[i] = length;
  };
  const kept: number[] = [];
  const gone: number[] = [];
  const most = Math.max(0, count - FEWEST_SHAPES);
  const report = Math.ceil(most / 20);
  while (kept.length < most && queue.pop()) {
    // Entries made before a piece last changed are out of date. A newer one is already queued.
    if (!alive[queue.a] || queue.key !== least[queue.a]) continue;
    if (drifted[queue.a]) {
      choose(queue.a);
      continue;
    }
    let a = Math.min(queue.a, friend[queue.a]);
    let b = Math.max(queue.a, friend[queue.a]);
    if (beside[a].length < beside[b].length) [a, b] = [b, a];
    if (kept.length % report === 0) onProgress(kept.length / most);
    kept.push(a);
    gone.push(b);
    alive[b] = 0;
    const n = size[a] + size[b];
    for (let k = 0; k < d; k++) mean[a * d + k] = (mean[a * d + k] * size[a] + mean[b * d + k] * size[b]) / n;
    size[a] = n;
    drop(a, beside[a].indexOf(b));
    const [all, shared] = [beside[a], border[a]];
    for (let i = 0; i < all.length; i++) place[all[i]] = i + 1;
    beside[b].forEach((c, i) => {
      if (c === a) return;
      const from = beside[c].indexOf(b);
      if (place[c]) {
        shared[place[c] - 1] += border[b][i];
        border[c][beside[c].indexOf(a)] = shared[place[c] - 1];
        drop(c, from);
      } else {
        all.push(c);
        shared.push(border[b][i]);
        beside[c][from] = a;
      }
    });
    beside[b] = border[b] = [];
    least[a] = Infinity;
    for (let i = 0; i < all.length; i++) {
      const c = all[i];
      place[c] = 0;
      const l = loss(a, c, shared[i]);
      if (l < least[a]) {
        least[a] = l;
        friend[a] = c;
      }
      if (l < least[c]) {
        least[c] = l;
        friend[c] = a;
        drifted[c] = 0;
        queue.push(l, c, 0);
      } else if (friend[c] === a || friend[c] === b) {
        friend[c] = a;
        if (l > least[c]) drifted[c] = 1;
      }
    }
    drifted[a] = 0;
    if (all.length) queue.push(least[a], a, 0);
  }
  return { kept: Int32Array.from(kept), gone: Int32Array.from(gone) };
}

/** The image cut into about this many shapes, numbered from 1. 0 marks pixels without data. */
export function cutShapes(tree: ShapeTree, shapes: number): { labels: Int32Array; count: number } {
  const joins = Math.min(tree.kept.length, Math.max(0, tree.count - shapes));
  const into = Int32Array.from({ length: tree.count }, (_, i) => i);
  for (let i = 0; i < joins; i++) into[tree.gone[i]] = tree.kept[i];
  // Later joins only ever point at pieces that were still whole, so walking backwards settles each in one step.
  for (let i = joins - 1; i >= 0; i--) into[tree.gone[i]] = into[tree.kept[i]];
  const number = new Int32Array(tree.count);
  let count = 0;
  const labels = new Int32Array(tree.pieces.length);
  for (let i = 0; i < labels.length; i++) {
    if (tree.pieces[i] < 0) continue;
    const p = into[tree.pieces[i]];
    labels[i] = number[p] ||= ++count;
  }
  return { labels, count };
}

export type Point = [number, number];

/**
 * Walks around a shape and returns the corners of its outline, in pixels from the top left of the image. start is the
 * pixel to begin above. Beginning above a hole follows the hole instead. seen collects the upper edges passed on the way.
 */
function walk(labels: Int32Array, width: number, start: number, seen?: Uint8Array): Point[] {
  const own = labels[start];
  const height = labels.length / width;
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && labels[y * width + x] === own;
  const x0 = start % width;
  const y0 = (start - x0) / width;
  const corners: Point[] = [];
  let x = x0;
  let y = y0;
  let dx = 1;
  let dy = 0;
  // The shape is always on the right of the walker.
  do {
    if (seen && dx === 1) seen[y * width + x] = 1;
    x += dx;
    y += dy;
    const right = inside(x + (dx - dy - 1) / 2, y + (dy + dx - 1) / 2);
    const left = inside(x + (dx + dy - 1) / 2, y + (dy - dx - 1) / 2);
    if (right && !left) continue;
    corners.push([x, y]);
    [dx, dy] = right ? [dy, -dx] : [-dy, dx];
  } while (x !== x0 || y !== y0 || dx !== 1);
  return corners;
}

/** Area inside an outline. Positive for the outside of a shape, negative for a hole in it. */
function ringArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return sum / 2;
}

/** Cuts an outline into loops that never touch themselves, because mapping software rejects those that do. */
function simpleLoops(ring: Point[]): Point[][] {
  const loops: Point[][] = [];
  const path: Point[] = [];
  const place = new Map<string, number>();
  for (const p of ring) {
    const before = place.get(p.join());
    if (before !== undefined) {
      const loop = path.splice(before);
      for (const q of loop) place.delete(q.join());
      loops.push(loop);
    }
    place.set(p.join(), path.length);
    path.push(p);
  }
  return [...loops, path];
}

/** The outlines of the chosen shapes, in pixels from the top left of the image: the outside first, then any holes. */
export function outlines(labels: Int32Array, width: number, chosen: (shape: number) => boolean): Map<number, Point[][]> {
  const seen = new Uint8Array(labels.length);
  const found = new Map<number, Point[][]>();
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    if (!l || seen[i] || (i >= width && labels[i - width] === l) || !chosen(l)) continue;
    const loops = simpleLoops(walk(labels, width, i, seen));
    found.set(l, [...(found.get(l) ?? []), ...loops]);
  }
  for (const rings of found.values()) rings.sort((a, b) => ringArea(b) - ringArea(a));
  return found;
}

export interface Shape {
  pixels: number;
  areaM2: number;
  /** Area inside the outer edge in square metres, so a moat or a wall counts as the enclosure it surrounds. */
  enclosedM2: number;
  /** Sides of the smallest rectangle around it, at any angle, in metres. */
  length: number;
  width: number;
  /** Longest distance across it, in metres. */
  across: number;
}

/** Too few pixels to say what form they make. */
export const SMALLEST_SHAPE = 30;

/**
 * Measures every shape. Shape n is at n - 1 in the list. Null stands for a shape whose form cannot be judged, because
 * it is tiny or because the edge of the image or a gap cuts through it.
 */
export function measureShapes(labels: Int32Array, count: number, width: number, pixel: { x: number; y: number }): (Shape | null)[] {
  const n = labels.length;
  const pixels = new Int32Array(count + 1);
  const first = new Int32Array(count + 1).fill(-1);
  const cutOff = new Uint8Array(count + 1);
  for (let i = 0; i < n; i++) {
    const l = labels[i];
    pixels[l]++;
    if (first[l] < 0) first[l] = i;
    const x = i % width;
    if (x === 0 || x === width - 1 || i < width || i >= n - width || !labels[i - 1] || !labels[i + 1] || !labels[i - width] || !labels[i + width]) cutOff[l] = 1;
  }
  const each = pixel.x * pixel.y;
  return Array.from({ length: count }, (_, k) => {
    const l = k + 1;
    if (cutOff[l] || pixels[l] < SMALLEST_SHAPE) return null;
    const ring = walk(labels, width, first[l]);
    const box = smallestBox(stretch(ring.map(([x, y]) => [x * pixel.x, y * pixel.y])));
    return { pixels: pixels[l], areaM2: pixels[l] * each, enclosedM2: ringArea(ring) * each, ...box };
  });
}

/** The outline a rubber band would take around the points. */
function stretch(points: Point[]): Point[] {
  const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** The smallest rectangle around some points, at any angle, and the longest distance across them. */
export const smallestRectangle = (points: Point[]): { length: number; width: number; across: number } => smallestBox(stretch(points));

/** One side of the smallest rectangle always lies along a side of the outline, so trying each of them is enough. */
function smallestBox(outline: Point[]): { length: number; width: number; across: number } {
  let best = { length: 0, width: 0 };
  let least = Infinity;
  let across = 0;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length];
    const side = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const ux = (q[0] - p[0]) / side;
    const uy = (q[1] - p[1]) / side;
    let a0 = Infinity;
    let a1 = -Infinity;
    let deep = 0;
    for (const [x, y] of outline) {
      const a = (x - p[0]) * ux + (y - p[1]) * uy;
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      deep = Math.max(deep, Math.abs((y - p[1]) * ux - (x - p[0]) * uy));
      across = Math.max(across, Math.hypot(x - p[0], y - p[1]));
    }
    if ((a1 - a0) * deep < least) {
      least = (a1 - a0) * deep;
      best = { length: Math.max(a1 - a0, deep), width: Math.min(a1 - a0, deep) };
    }
  });
  return { ...best, across };
}

export type Form = 'any' | 'rectangle' | 'round' | 'long';
type RealForm = Exclude<Form, 'any'>;

/** How well a shape matches a form. 1 is a perfect rectangle or circle. For long shapes it is length over width. */
export function formScore(s: Shape, form: RealForm): number {
  switch (form) {
    case 'rectangle':
      return s.enclosedM2 / (s.length * s.width);
    case 'round':
      return s.enclosedM2 / ((Math.PI / 4) * s.across ** 2);
    case 'long':
      return s.length / s.width;
  }
}

/** The lowest score that counts as a match. closeness runs from 0 (loosely alike) to 1 (nearly perfect). */
export function formLimit(form: RealForm, closeness: number): number {
  switch (form) {
    case 'rectangle':
      return 0.65 + 0.3 * closeness;
    case 'round':
      return 0.55 + 0.3 * closeness;
    case 'long':
      return 2 ** (1 + 2 * closeness);
  }
}

/**
 * The score of a shape that matches the form closely enough, or 0. A circle fills over three quarters of its square,
 * so a shape counts as rectangular only when it is less like a circle, and the other way round.
 */
export function formMatch(s: Shape, form: RealForm, closeness: number): number {
  const score = formScore(s, form);
  const rival = form === 'rectangle' ? formScore(s, 'round') : form === 'round' ? formScore(s, 'rectangle') : 0;
  return score >= formLimit(form, closeness) && score > rival ? score : 0;
}

/** For each chosen shape, the pixel of its own that lies nearest to its middle. */
export function middles(labels: Int32Array, width: number, chosen: number[]): Map<number, { col: number; row: number }> {
  const sums = new Map(chosen.map((l) => [l, { n: 0, x: 0, y: 0, best: Infinity, at: { col: 0, row: 0 } }]));
  for (let i = 0; i < labels.length; i++) {
    const m = sums.get(labels[i]);
    if (!m) continue;
    m.n++;
    m.x += i % width;
    m.y += Math.floor(i / width);
  }
  for (let i = 0; i < labels.length; i++) {
    const m = sums.get(labels[i]);
    if (!m) continue;
    const col = i % width;
    const row = Math.floor(i / width);
    const away = (col - m.x / m.n) ** 2 + (row - m.y / m.n) ** 2;
    if (away < m.best) Object.assign(m, { best: away, at: { col, row } });
  }
  return new Map([...sums].map(([l, m]) => [l, m.at]));
}

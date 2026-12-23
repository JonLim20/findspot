import { describe, expect, it } from 'vitest';
import { bestPlaces, cutPart, DEPTH, describePlaces, innerSquares, INPUT, likeness, makePlate, place, planSearch, sayAbout, seenSquares, spread, squareAt, STEP, usualSize } from '../../src/core/alike';

const whole = (width: number, height: number) => ({ left: 0, top: 0, width, height });

/** A picture whose colour is given for each pixel. */
function paint(width: number, height: number, colour: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.set(colour(x, y), (y * width + x) * 4);
  return out;
}

describe('dividing the image', () => {
  it('puts three squares across an example and covers all of the area', () => {
    const p = planSearch(whole(600, 300), 30);
    expect([p.square, p.cols, p.rows]).toEqual([10, 60, 30]);
    expect(p.parts).toEqual([0, 28].flatMap((row) => [0, 28, 56].map((col) => ({ col, row }))));
  });
  it('takes the usual size of several examples', () => {
    expect(usualSize([{ width: 20, height: 20 }])).toBeCloseTo(20);
    expect(usualSize([{ width: 40, height: 10 }, { width: 20, height: 20 }])).toBeCloseTo(20);
  });
});

describe('the picture the model reads', () => {
  it('shows each square 14 pixels wide, with the margin beside it', () => {
    // Red rises by 1 per pixel to the right, so the colour says where a pixel came from.
    const rgba = paint(250, 250, (x, y) => [x, y, 0, 255]);
    const plan = planSearch(whole(250, 250), 21);
    const cut = cutPart(makePlate(rgba, 250, 250, plan.square), plan, { col: 5, row: 3 });
    const at = (c: number, col: number, row: number): number => cut[(c * INPUT + Math.round((row + 2.5) * 14)) * INPUT + Math.round((col + 2.5) * 14)] * 255;
    // The middle of square 5 + 10 is at pixel 15.5 times 7.
    expect(at(0, 10, 4)).toBeCloseTo(15.5 * 7 - 0.5, 0);
    expect(at(1, 10, 4)).toBeCloseTo(7.5 * 7 - 0.5, 0);
  });
  it('mirrors the image beyond its edge', () => {
    const rgba = paint(100, 100, (x) => [x * 2, 0, 0, 255]);
    const plan = planSearch(whole(100, 100), 30);
    const cut = cutPart(makePlate(rgba, 100, 100, plan.square), plan, { col: 0, row: 0 });
    const row = cut.subarray(100 * INPUT, 101 * INPUT);
    expect(row[27]).toBeCloseTo(row[28], 1);
    expect(row[10]).toBeCloseTo(row[45], 5);
  });
  it('shrinks by whole numbers first when the example is large', () => {
    const rgba = paint(400, 300, () => [10, 200, 90, 255]);
    const plan = planSearch(whole(400, 300), 150);
    const plate = makePlate(rgba, 400, 300, plan.square);
    expect([plate.by, plate.width, plate.height]).toEqual([3, 134, 100]);
    const cut = cutPart(plate, plan, { col: 0, row: 0 });
    expect(Math.max(...cut.subarray(0, 5000))).toBeCloseTo(10 / 255, 4);
    expect(cut[INPUT * INPUT + 99]).toBeCloseTo(200 / 255, 4);
  });
  it('fills hidden ground with the average colour and leaves it out of the search', () => {
    const rgba = paint(90, 60, (x) => (x < 45 ? [0, 0, 0, 0] : [100, 50, 20, 255]));
    const plan = planSearch(whole(90, 60), 30);
    expect([...makePlate(rgba, 90, 60, plan.square).rgb.subarray(0, 3)]).toEqual([100, 50, 20]);
    const seen = seenSquares(plan, rgba, 90, 60);
    expect([...seen.subarray(0, 9)]).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 1]);
  });
});

describe('describing and ranking places', () => {
  /** Squares that hold one of a few made-up things, on ground with a little noise. */
  function field(cols: number, rows: number, things: { c: number; r: number; kind: number }[]): Float32Array {
    const all = new Float32Array(cols * rows * DEPTH);
    let seed = 1;
    const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2;
    for (let i = 0; i < all.length; i++) all[i] = noise() + (i % DEPTH < 20 ? 3 : 0);
    for (const t of things) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) for (let d = 0; d < 30; d++) all[((t.r + y) * cols + t.c + x) * DEPTH + 40 * t.kind + d] += 1;
    return all;
  }
  const plan = planSearch(whole(600, 400), 30);
  const things = [{ c: 10, r: 10, kind: 1 }, { c: 40, r: 12, kind: 1 }, { c: 20, r: 30, kind: 1 }, { c: 50, r: 30, kind: 2 }];
  const middle = (t: { c: number; r: number }) => ({ x: (t.c + 0.5) * 10, y: (t.r + 0.5) * 10 });
  const seen = new Uint8Array(plan.cols * plan.rows).fill(1);
  const all = field(plan.cols, plan.rows, things);
  describePlaces(all, seen, plan.cols, plan.rows);

  it('puts the parts back in their places', () => {
    const p = planSearch(whole(400, 300), 30);
    const got = new Float32Array(p.cols * p.rows * DEPTH);
    for (const part of p.parts) {
      const tokens = new Float32Array(1026 * DEPTH);
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) tokens[(2 + y * 32 + x) * DEPTH + 7] = (part.row + y - 2) * 1000 + part.col + x - 2;
      const squares = innerSquares(tokens);
      expect(squares.length).toBe(STEP * STEP * DEPTH);
      place(got, p, part, squares);
    }
    for (const [c, r] of [[0, 0], [27, 3], [28, 27], [39, 29]]) expect(got[(r * p.cols + c) * DEPTH + 7]).toBe(r * 1000 + c);
  });

  it('gives every description length 1', () => {
    for (const i of [0, 777, 2399]) expect(Math.hypot(...all.subarray(i * DEPTH, (i + 1) * DEPTH))).toBeCloseTo(1, 4);
  });

  it('lists the others of the same kind first, and never the example itself', () => {
    const example = middle(things[0]);
    const scores = likeness(all, seen, [squareAt(plan, example.x, example.y)], []);
    expect(Math.max(...scores)).toBeCloseTo(1, 4);
    const [a, b, c] = bestPlaces(scores, plan, [example], 3);
    for (const [found, thing] of [[a, b].sort((p, q) => q.x - p.x)].flatMap(([p, q]) => [[p, things[1]], [q, things[2]]] as const)) expect(Math.hypot(found.x - middle(thing).x, found.y - middle(thing).y)).toBeLessThan(10);
    expect(b.score).toBeGreaterThan(0.8);
    expect(c.score).toBeLessThan(0.4);
  });

  it('keeps a place at the edge on the picture', () => {
    const scores = new Float32Array(plan.cols * plan.rows).fill(0.1);
    scores[scores.length - 1] = 0.9;
    const [p] = bestPlaces(scores, plan, [], 1);
    expect([Math.floor(p.x), Math.floor(p.y)]).toEqual([599, 399]);
  });

  it('moves away from what was called wrong', () => {
    const at = (t: (typeof things)[number]): number => squareAt(plan, middle(t).x, middle(t).y);
    const before = likeness(all, seen, [at(things[0])], []);
    const after = likeness(all, seen, [at(things[0])], [at(things[3])]);
    expect(after[at(things[3])]).toBeLessThan(before[at(things[3])] - 0.2);
    expect(after[at(things[1])]).toBeGreaterThan(0.7);
  });

  it('leaves hidden places without a score', () => {
    const some = seen.slice();
    some[squareAt(plan, middle(things[1]).x, middle(things[1]).y)] = 0;
    const scores = likeness(all, some, [squareAt(plan, middle(things[0]).x, middle(things[0]).y)], []);
    expect(scores.filter((v) => v !== v).length).toBe(1);
    const layer = spread(scores, plan, { width: 600, height: 400 }, (i) => i !== 5);
    expect(layer[5]).toBeNaN();
    // The best place is brightest at its own middle.
    let top = 0;
    for (let i = 0; i < layer.length; i++) if (layer[i] > layer[top] || layer[top] !== layer[top]) top = i;
    expect(Math.hypot((top % 600) - middle(things[0]).x, Math.floor(top / 600) - middle(things[0]).y)).toBeLessThan(9);
  });
});

it('says how long in round figures', () => {
  expect([3, 38, 55, 80, 130].map(sayAbout)).toEqual(['a few seconds', 'about 40 seconds', 'about a minute', 'about a minute', 'about 2 minutes']);
});

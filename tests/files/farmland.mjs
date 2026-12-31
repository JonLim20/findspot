import { PbfWriter } from 'pbf';

/** Made-up field boundaries in the format of the real archive: tiles of zoom 13 with a layer "fields". */

export const ZOOM = 13;
const STEPS = 4096;
/** Real tiles reach this far into their neighbours, and more towards the poles. */
const BESIDE = 130;

/** A field: its corners in steps of a tile, counted over the whole world, with an id of its own. */
const cut = (ring, side, at, keep) => {
  // Sutherland and Hodgman, one side at a time.
  const out = [];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const [a, b] = [keep(p[side]), keep(q[side])];
    if (a) out.push(p);
    if (a !== b) {
      const t = (at - p[side]) / (q[side] - p[side]);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])].map(Math.round));
    }
  });
  return out;
};

/** The bytes of one tile. Rings run clockwise on the screen and have no closing corner, and a hole runs the other way. */
export function fieldTile(x, y, fields) {
  const [west, north] = [x * STEPS, y * STEPS];
  const here = fields.flatMap((f) => {
    const inside = f.rings[0].some(([a, b]) => a >= west && a <= west + STEPS && b >= north && b <= north + STEPS);
    const xs = f.rings[0].map((p) => p[0]);
    const ys = f.rings[0].map((p) => p[1]);
    const meets = Math.max(...xs) > west && Math.min(...xs) < west + STEPS && Math.max(...ys) > north && Math.min(...ys) < north + STEPS;
    if (!inside && !meets) return [];
    const rings = f.rings.map((r) =>
      [[0, west - BESIDE, (v) => v >= west - BESIDE], [0, west + STEPS + BESIDE, (v) => v <= west + STEPS + BESIDE], [1, north - BESIDE, (v) => v >= north - BESIDE], [1, north + STEPS + BESIDE, (v) => v <= north + STEPS + BESIDE]]
        .reduce((ring, [side, at, keep]) => cut(ring, side, at, keep), r)
        .map(([a, b]) => [a - west, b - north]),
    );
    return [{ ...f, rings: rings.filter((r) => r.length > 2) }];
  });
  if (!here.length) return null;
  const pbf = new PbfWriter();
  const values = here.flatMap((f) => [f.id, f.score, f.area]);
  pbf.writeMessage(3, (_, w) => {
    w.writeVarintField(15, 2);
    w.writeStringField(1, 'fields');
    here.forEach((f, i) =>
      w.writeMessage(2, (__, v) => {
        v.writePackedVarint(2, [0, i * 3, 1, i * 3 + 1, 2, i * 3 + 2]);
        v.writeVarintField(3, 3);
        const zigzag = (n) => (n << 1) ^ (n >> 31);
        let [px, py] = [0, 0];
        const step = ([a, b]) => {
          const out = [zigzag(a - px), zigzag(b - py)];
          [px, py] = [a, b];
          return out;
        };
        v.writePackedVarint(4, f.rings.flatMap((r) => [9, ...step(r[0]), ((r.length - 1) << 3) | 2, ...r.slice(1).flatMap(step), 15]));
      }, null),
    );
    for (const key of ['id', 'score', 'metrics:area']) w.writeStringField(3, key);
    for (const value of values) w.writeMessage(4, (__, v) => (typeof value === 'string' ? v.writeStringField(1, value) : v.writeDoubleField(3, value)), null);
    w.writeVarintField(5, STEPS);
  }, null);
  return pbf.finish();
}

/** Fields side by side, as squares with a gap between them. Metres come from the size of the Earth at this latitude. */
export function squares({ from, columns, rows, wide, gap, name }) {
  const [x0, y0] = from;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * y0) / STEPS / 2 ** ZOOM)));
  const metres = (40_075_016.7 / STEPS / 2 ** ZOOM) * Math.cos(lat);
  return Array.from({ length: columns * rows }, (_, i) => {
    const [x, y] = [x0 + (i % columns) * (wide + gap), y0 + Math.floor(i / columns) * (wide + gap)];
    return { id: `${name}-${i}`, score: 40 + (i % 50), area: (wide * metres) ** 2, rings: [[[x, y], [x + wide, y], [x + wide, y + wide], [x, y + wide]]] };
  });
}

/** Where a place is, in steps. */
export const stepsAt = (lng, lat) => [((lng + 180) / 360) * STEPS * 2 ** ZOOM, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * STEPS * 2 ** ZOOM].map(Math.round);

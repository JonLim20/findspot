import { strToU8 } from 'fflate';

/** Writes polygons as a shapefile, the oldest format that every map program opens (ESRI Shapefile Technical Description, 1998). */

export interface Column {
  /** Ten letters at most, all in capitals. */
  name: string;
  /** Decimals of a number. Without it, the column holds text. */
  digits?: number;
  values: (string | number)[];
}

const WGS84 = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

const POLYGON = 5;

type Ring = GeoJSON.Position[];

/** Each polygon has its outside first, anticlockwise, and then its holes, clockwise. A shapefile wants the opposite, so they are turned. */
export function writeShapefile(polygons: Ring[][], columns: Column[]): { shp: Uint8Array; shx: Uint8Array; dbf: Uint8Array; prj: Uint8Array; cpg: Uint8Array } {
  const all = [Infinity, Infinity, -Infinity, -Infinity];
  const boxes = polygons.map((rings) => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of rings[0]) {
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
    all[0] = Math.min(all[0], box[0]);
    all[1] = Math.min(all[1], box[1]);
    all[2] = Math.max(all[2], box[2]);
    all[3] = Math.max(all[3], box[3]);
    return box;
  });
  if (!polygons.length) all.fill(0);
  const points = polygons.map((rings) => rings.reduce((n, r) => n + r.length, 0));
  // Of what follows the head of each record.
  const bytes = polygons.map((rings, i) => 44 + 4 * rings.length + 16 * points[i]);
  const shp = new DataView(new ArrayBuffer(100 + bytes.reduce((n, b) => n + 8 + b, 0)));
  const shx = new DataView(new ArrayBuffer(100 + 8 * polygons.length));
  for (const file of [shp, shx]) {
    file.setInt32(0, 9994);
    // Lengths and places are counted in pairs of bytes.
    file.setInt32(24, file.byteLength / 2);
    file.setInt32(28, 1000, true);
    file.setInt32(32, POLYGON, true);
    all.forEach((v, i) => file.setFloat64(36 + 8 * i, v, true));
  }
  let at = 100;
  polygons.forEach((rings, i) => {
    shx.setInt32(100 + 8 * i, at / 2);
    shx.setInt32(104 + 8 * i, bytes[i] / 2);
    shp.setInt32(at, i + 1);
    shp.setInt32(at + 4, bytes[i] / 2);
    at += 8;
    shp.setInt32(at, POLYGON, true);
    boxes[i].forEach((v, k) => shp.setFloat64(at + 4 + 8 * k, v, true));
    shp.setInt32(at + 36, rings.length, true);
    shp.setInt32(at + 40, points[i], true);
    let first = 0;
    rings.forEach((r, k) => {
      shp.setInt32(at + 44 + 4 * k, first, true);
      first += r.length;
    });
    at += 44 + 4 * rings.length;
    for (const r of rings) {
      for (let k = r.length - 1; k >= 0; k--) {
        shp.setFloat64(at, r[k][0], true);
        shp.setFloat64(at + 8, r[k][1], true);
        at += 16;
      }
    }
  });
  return { shp: new Uint8Array(shp.buffer), shx: new Uint8Array(shx.buffer), dbf: writeTable(columns, polygons.length), prj: strToU8(WGS84), cpg: strToU8('UTF-8') };
}

/** Longest text that a column of a dBASE table can hold. */
const LONGEST = 254;

function writeTable(columns: Column[], rows: number): Uint8Array {
  const cells = columns.map((c) => c.values.map((v) => (c.digits === undefined ? cutText(String(v)) : strToU8((v as number).toFixed(c.digits)))));
  const widths = cells.map((list) => list.reduce((w, b) => Math.max(w, b.length), 1));
  const head = 32 + 32 * columns.length + 1;
  const row = 1 + widths.reduce((a, b) => a + b, 0);
  const out = new Uint8Array(head + row * rows + 1).fill(32);
  const view = new DataView(out.buffer);
  out.fill(0, 0, head);
  const now = new Date();
  out.set([3, now.getFullYear() - 1900, now.getMonth() + 1, now.getDate()]);
  view.setUint32(4, rows, true);
  view.setUint16(8, head, true);
  view.setUint16(10, row, true);
  columns.forEach((c, i) => {
    const at = 32 + 32 * i;
    out.set(strToU8(c.name.slice(0, 10)), at);
    out[at + 11] = (c.digits === undefined ? 'C' : 'N').charCodeAt(0);
    out[at + 16] = widths[i];
    out[at + 17] = c.digits ?? 0;
  });
  out[head - 1] = 13;
  let at = head;
  for (let r = 0; r < rows; r++) {
    // The space in front says that the row has not been deleted.
    at++;
    cells.forEach((list, i) => {
      // Text starts at the left of its column and numbers end at the right.
      out.set(list[r], columns[i].digits === undefined ? at : at + widths[i] - list[r].length);
      at += widths[i];
    });
  }
  out[at] = 26;
  return out;
}

/** As many whole letters as fit. */
function cutText(t: string): Uint8Array {
  let bytes = strToU8(t);
  while (bytes.length > LONGEST) bytes = strToU8((t = [...t].slice(0, -1).join('')));
  return bytes;
}

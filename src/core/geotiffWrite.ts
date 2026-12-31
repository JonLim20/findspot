import { isGeographic } from './geo';
import { hexToRgb } from './render';
import type { Grid } from './types';

type Value = { tag: number; type: 1 | 2 | 3 | 4 | 12; values: number[] | string };

const SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 };

export interface GeoTiffOptions {
  grid: Grid;
  /** Whole-number labels, with a colour for each value, or decimal scores. Several arrays make a file with several bands. */
  data: Uint8Array | Float32Array | Float32Array[];
  /** Name of each band. */
  names?: string[];
  colours?: Map<number, string>;
  description: string;
  /** Further lines about the file, by name. QGIS lists them under the properties of the layer. */
  about?: Record<string, string>;
}

/** Writes a GeoTIFF that QGIS opens in the right place, with its colours or band names when given. */
export async function writeGeoTiff({ grid, data, names, colours, description, about = {} }: GeoTiffOptions): Promise<Uint8Array<ArrayBuffer>> {
  const { width, height } = grid;
  const layers = Array.isArray(data) ? data : [data];
  const each = <T>(v: T): T[] => layers.map(() => v);
  const float = layers[0] instanceof Float32Array;
  const rowsPerStrip = 64;
  const strips: Uint8Array[] = [];
  const bytesPerRow = width * (float ? 4 : 1);
  for (const layer of layers) {
    const raw = new Uint8Array(layer.buffer, layer.byteOffset, layer.byteLength);
    for (let y = 0; y < height; y += rowsPerStrip) {
      strips.push(await deflate(raw.slice(y * bytesPerRow, Math.min(height, y + rowsPerStrip) * bytesPerRow)));
    }
  }

  const tags: Value[] = [
    { tag: 256, type: 4, values: [width] },
    { tag: 257, type: 4, values: [height] },
    { tag: 258, type: 3, values: each(float ? 32 : 8) },
    { tag: 259, type: 3, values: [8] },
    { tag: 262, type: 3, values: [colours && !float ? 3 : 1] },
    { tag: 270, type: 2, values: ascii(description) },
    { tag: 273, type: 4, values: strips.map(() => 0) },
    { tag: 277, type: 3, values: [layers.length] },
    { tag: 278, type: 4, values: [rowsPerStrip] },
    { tag: 279, type: 4, values: strips.map((s) => s.length) },
    { tag: 284, type: 3, values: [layers.length > 1 ? 2 : 1] },
    { tag: 305, type: 2, values: 'Findspot' },
  ];
  if (colours && !float) {
    const map = new Array<number>(768).fill(0);
    for (const [v, hex] of colours) hexToRgb(hex).forEach((c, i) => (map[i * 256 + v] = c * 257));
    tags.push({ tag: 320, type: 3, values: map });
  }
  if (layers.length > 1) tags.push({ tag: 338, type: 3, values: new Array<number>(layers.length - 1).fill(0) });
  tags.push({ tag: 339, type: 3, values: each(float ? 3 : 1) });
  tags.push({ tag: 33550, type: 12, values: [grid.resX, grid.resY, 0] });
  tags.push({ tag: 33922, type: 12, values: [0, 0, 0, grid.left, grid.top, 0] });
  if (grid.epsg) {
    const geographic = isGeographic(grid.proj);
    tags.push({
      tag: 34735,
      type: 3,
      values: [1, 1, 0, 3, 1024, 0, 1, geographic ? 2 : 1, 1025, 0, 1, 1, geographic ? 2048 : 3072, 0, 1, grid.epsg],
    });
  } else if (grid.geoKeys?.directory.length) {
    tags.push({ tag: 34735, type: 3, values: grid.geoKeys.directory });
    if (grid.geoKeys.doubles?.length) tags.push({ tag: 34736, type: 12, values: grid.geoKeys.doubles });
    if (grid.geoKeys.ascii) tags.push({ tag: 34737, type: 2, values: grid.geoKeys.ascii });
  }
  if (names || Object.keys(about).length) {
    const plain = (t: string): string => ascii(t).replace(/[<>&"]/g, '');
    const items = [...Object.entries(about).map(([k, v]) => `<Item name="${k}">${plain(v)}</Item>`), ...(names ?? []).map((n, i) => `<Item name="DESCRIPTION" sample="${i}" role="description">${plain(n)}</Item>`)];
    tags.push({ tag: 42112, type: 2, values: `<GDALMetadata>${items.join('')}</GDALMetadata>` });
  }
  tags.push({ tag: 42113, type: 2, values: float ? 'nan' : '0' });

  const count = (t: Value): number => (typeof t.values === 'string' ? t.values.length + 1 : t.values.length);
  const ifdSize = 2 + tags.length * 12 + 4;
  let extra = 8 + ifdSize;
  const offsets = tags.map((t) => {
    const bytes = count(t) * SIZE[t.type];
    if (bytes <= 4) return 0;
    const at = extra;
    extra += bytes + (bytes % 2);
    return at;
  });
  let at = extra;
  const stripTag = tags.find((t) => t.tag === 273)!;
  stripTag.values = strips.map((s) => {
    const o = at;
    at += s.length + (s.length % 2);
    return o;
  });

  const out = new Uint8Array(at);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0x4949, true);
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, tags.length, true);
  tags.forEach((t, i) => {
    const e = 10 + i * 12;
    view.setUint16(e, t.tag, true);
    view.setUint16(e + 2, t.type, true);
    view.setUint32(e + 4, count(t), true);
    if (offsets[i]) view.setUint32(e + 8, offsets[i], true);
    let p = offsets[i] || e + 8;
    if (typeof t.values === 'string') {
      for (let k = 0; k < t.values.length; k++) out[p + k] = t.values.charCodeAt(k) & 127;
    } else {
      for (const v of t.values) {
        if (t.type === 3) view.setUint16(p, v, true);
        else if (t.type === 4) view.setUint32(p, v, true);
        else if (t.type === 12) view.setFloat64(p, v, true);
        else out[p] = v;
        p += SIZE[t.type];
      }
    }
  });
  (stripTag.values as number[]).forEach((o, i) => out.set(strips[i], o));
  return out;
}

function ascii(s: string): string {
  return s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

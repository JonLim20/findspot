// Writes a stand-in for a PlanetScope eight-band surface reflectance file, made from the practice image.
import { readFileSync, writeFileSync } from 'node:fs';
import { fromArrayBuffer } from 'geotiff';

const SIZE = 3; // metres

export async function makePlanetFile(from, to) {
  const raw = readFileSync(from);
  const image = await (await fromArrayBuffer(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))).getImage();
  const [blue, green, red, rededge, nir] = await image.readRasters();
  const w0 = image.getWidth();
  const step = image.getResolution()[0] / SIZE;
  const width = Math.floor(w0 * step);
  const height = Math.floor(image.getHeight() * step);
  // PlanetScope order: coastal, blue, green I, green, yellow, red, red edge, near-infrared.
  const bands = [blue, blue, green, green, red, red, rededge, nir];
  const pixels = new Uint16Array(width * height * 8);
  for (let y = 0, o = 0; y < height; y++) {
    const row = Math.floor(y / step) * w0;
    for (let x = 0; x < width; x++) {
      const i = row + Math.floor(x / step);
      for (const b of bands) pixels[o++] = b[i];
    }
  }
  const [left, top] = image.getOrigin();
  // Real files name their bands like this.
  const names = ['coastal_blue', 'blue', 'green_i', 'green', 'yellow', 'red', 'rededge', 'nir'];
  writeFileSync(to, tiff({ width, height, pixels, left, top, size: SIZE, epsg: image.getGeoKeys().ProjectedCSTypeGeoKey, names }));
}

/**
 * The smallest valid GeoTIFF: one uncompressed strip per 64 rows. Pixels are whole numbers of 8 or 16 bits, with the
 * bands side by side, or one after the other where they are `apart`. The first row is the northernmost, unless it is
 * `rising` from the south.
 */
export function tiff({ width, height, pixels, left, top, size, epsg, names, nodata, apart = false, rising = false }) {
  const bands = pixels.length / (width * height);
  const rows = 64;
  const bytes = pixels.BYTES_PER_ELEMENT;
  const strips = Math.ceil(height / rows);
  const planes = apart ? bands : 1;
  const plane = pixels.byteLength / planes;
  const stripBytes = plane / (height / rows);
  const everyStrip = (f) => Array.from({ length: planes * strips }, (_, k) => f(Math.floor(k / strips) * plane, (k % strips) * stripBytes));
  const total = pixels.byteLength;
  const extra = [];
  let at = 8 + total;
  const tags = [];
  const put = (tag, type, values) => {
    const size = { 2: 1, 3: 2, 4: 4, 12: 8 }[type];
    const b = Buffer.alloc(Math.max(4, size * values.length));
    values.forEach((v, i) => (type === 2 ? b.writeUInt8(v, i) : type === 3 ? b.writeUInt16LE(v, i * 2) : type === 4 ? b.writeUInt32LE(v, i * 4) : b.writeDoubleLE(v, i * 8)));
    const entry = Buffer.alloc(12);
    entry.writeUInt16LE(tag, 0);
    entry.writeUInt16LE(type, 2);
    entry.writeUInt32LE(values.length, 4);
    if (b.length <= 4) b.copy(entry, 8);
    else {
      entry.writeUInt32LE(at, 8);
      extra.push(b);
      at += b.length;
    }
    tags.push(entry);
  };
  put(256, 4, [width]);
  put(257, 4, [height]);
  put(258, 3, Array(bands).fill(bytes * 8));
  put(259, 3, [1]);
  put(262, 3, [1]);
  put(273, 4, everyStrip((from, at) => 8 + from + at));
  put(277, 3, [bands]);
  put(278, 4, [rows]);
  put(279, 4, everyStrip((_, at) => Math.min(stripBytes, plane - at)));
  put(284, 3, [apart ? 2 : 1]);
  if (bands > 1) put(338, 3, Array(bands - 1).fill(0));
  if (pixels instanceof Int8Array) put(339, 3, Array(bands).fill(2));
  if (rising) put(34264, 12, [size, 0, 0, left, 0, size, 0, top - height * size, 0, 0, 0, 0, 0, 0, 0, 1]);
  else {
    put(33550, 12, [size, size, 0]);
    put(33922, 12, [0, 0, 0, left, top, 0]);
  }
  put(34735, 3, [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, epsg]);
  // Where GDAL keeps the names of the bands.
  if (names) put(42112, 2, [...Buffer.from(`<GDALMetadata>${names.map((n, i) => `<Item name="DESCRIPTION" sample="${i}" role="description">${n}</Item>`).join('')}</GDALMetadata>\0`)]);
  if (nodata !== undefined) put(42113, 2, [...Buffer.from(`${nodata}\0`)]);
  const head = Buffer.alloc(8);
  head.write('II');
  head.writeUInt16LE(42, 2);
  head.writeUInt32LE(at, 4);
  const count = Buffer.alloc(2);
  count.writeUInt16LE(tags.length);
  return Buffer.concat([head, Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength), ...extra, count, ...tags, Buffer.alloc(4)]);
}

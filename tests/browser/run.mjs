// Drives the built site in Chrome and checks the paths a beginner and an expert would take.
//   npm run build && npm run test:browser              all offline scenarios
//   npm run test:browser -- teach compare              only some
//   npm run test:browser -- live                       real satellite archives (needs the internet)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { fromArrayBuffer } from 'geotiff';
import { chromium } from 'playwright-core';
import { zxyToTileId } from 'pmtiles';
import proj4 from 'proj4';
import { build, preview } from 'vite';
import { fieldTile, squares, stepsAt, ZOOM } from '../files/farmland.mjs';
import { makePlanetFile, tiff } from './planetFile.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '../..');
const shots = join(here, 'shots');
mkdirSync(shots, { recursive: true });

// A plain tile stands in for the map servers, so tests never load them.
const TILE = plainPng(256, [226, 232, 230]);

function plainPng(size, colour) {
  return png(size, Buffer.alloc(size * size * 3, Buffer.from(colour)));
}

/** A square picture from its red, green and blue. */
function png(size, colours) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const rows = Array.from({ length: size }, (_, y) => [Buffer.from([0]), colours.subarray(y * size * 3, (y + 1) * size * 3)]).flat();
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

/** The part of the screen where only the image is, between the panel and the list of layers. */
const MIDDLE = { x: 760, y: 190, width: 280, height: 510 };

/** Every control must explain itself, and nothing may be wider than the panel. */
async function tipped(t, screen) {
  const bare = await t.page.evaluate(() =>
    [...document.querySelectorAll('button, input, select, summary, a')]
      .filter((e) => e.checkVisibility() && !e.closest('.maplibregl-map') && !(e.getAttribute('data-tip') ?? '').trim())
      .map((e) => e.outerHTML.slice(0, 120)),
  );
  assert.deepEqual(bare, [], `no tip on ${screen}`);
  const wide = await t.page.evaluate(() => {
    const p = document.querySelector('.panel .body');
    const over = p.scrollWidth - p.clientWidth;
    if (over <= 0) return '';
    const edge = p.getBoundingClientRect().left + p.clientWidth;
    const out = [...p.querySelectorAll('*')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > edge).at(-1);
    return `${over} px too wide, at ${out?.outerHTML.slice(0, 160)}`;
  });
  assert.equal(wide, '', screen);
}

/** Questions on Analyse that are about the user's next step or about Planet's shop, and not about a technique. */
const NO_PAPERS = /right choice\?|What would a specialist do next\?|How do I order dates from Planet\?/;

const ON_ANALYSE = '.panel:has(.steps [aria-current]:text-is("Analyse"))';

/** Opens every question in turn and checks what it says. On Analyse, every answer about a technique names its sources. */
async function answered(t, screen) {
  const asks = await t.page.locator('.ask:visible').allInnerTexts();
  assert.ok(asks.length > 0, `no questions on ${screen}`);
  for (let i = 0; i < asks.length; i++) {
    await t.page.locator('.ask:visible').nth(i).click();
    assert.equal(await t.page.locator('.answer').count(), 1, 'one answer at a time');
    await tipped(t, `${screen}, ${asks[i]}`);
    const unsourced = await t.page.locator(`${ON_ANALYSE} .prompts:not(.noticed) .prompt.open:not(:has(.papers a))`).count();
    if (!NO_PAPERS.test(asks[i])) assert.equal(unsourced, 0, `nothing to read under “${asks[i]}” on ${screen}`);
  }
  await t.page.locator('.prompt.open .ask').click();
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };

/** The made-up land that the mosaic scenario photographs: fields in squares, and a clearing that appears in 2025. */
const GROUND = { left: 370000, top: 1488000, size: 20, across: 600 };
const SHADES = { coastal: [400, 600], blue: [500, 700], green: [800, 1000], red: [600, 1300], rededge1: [1500, 1700], rededge2: [2600, 1850], rededge3: [3000, 2100], nir: [3200, 2400], nir08: [3300, 2450], swir16: [1800, 2600], swir22: [900, 1700] };
const isSoil = (x, y, year) => (Math.floor(x / 40) + Math.floor(y / 40)) % 2 === 1 || (year >= 2025 && x > 260 && x < 340 && y > 260 && y < 340);

/**
 * One band of one date, with a cloud that wanders. In the third month the archive's map misses the cloud, in the
 * fifth the whole picture is cloudy, and one bright roof is called cloud every time.
 */
function photograph(year, month, asset, size = GROUND.size) {
  const { across, left, top } = GROUND;
  const pixels = new Uint16Array(across * across);
  const cx = 150 + ((month * 97) % 300);
  const cy = 150 + ((month * 151) % 300);
  for (let y = 0, i = 0; y < across; y++) {
    for (let x = 0; x < across; x++, i++) {
      const cloud = month === 5 || (Math.abs(x - cx) < 45 && Math.abs(y - cy) < 45);
      const roof = x >= 310 && x < 312 && y >= 300 && y < 302;
      if (asset === 'scl') pixels[i] = roof || (cloud && month !== 3) ? 9 : 4;
      else pixels[i] = cloud ? 7000 : SHADES[asset][isSoil(x, y, year) ? 1 : 0] + (month % 2 ? 20 : -20);
    }
  }
  return tiff({ width: across, height: across, pixels, left, top, size, epsg: 32648 });
}

/** A stand-in archive with one picture for each day, which serves whole files in the pieces that are asked for. */
async function archive(page, days, make) {
  await page.route('**/earth-search.aws.element84.com/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const [from, to] = JSON.parse(r.request().postData()).datetime.split('/').map((d) => Date.parse(d));
    const features = days
      .map((day) => ({ day, taken: `${day}T03:44:00Z` }))
      .filter((x) => Date.parse(x.taken) >= from && Date.parse(x.taken) <= to)
      .map(({ day, taken }) => ({
        id: `S2B_48PUV_${day}`,
        geometry: { type: 'Polygon', coordinates: [[[103, 13], [105, 13], [105, 14], [103, 14], [103, 13]]] },
        assets: Object.fromEntries([...Object.keys(SHADES), 'scl'].map((k) => [k, { href: `https://files.test/${day}/${k}.tif` }])),
        properties: { datetime: taken, platform: 'sentinel-2b', 'grid:code': 'MGRS-48PUV', 'proj:epsg': 32648, 'eo:cloud_cover': 20, 'earthsearch:boa_offset_applied': true },
      }));
    return r.fulfill({ json: { features, links: [] }, headers: CORS });
  });
  const made = new Map();
  await page.route('https://files.test/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const { pathname } = new URL(r.request().url());
    const [, day, asset] = pathname.match(/^\/([\d-]+)\/(\w+)\.tif$/);
    if (!made.has(pathname)) made.set(pathname, make(day, asset));
    return serve(r, made.get(pathname));
  });
}

/** Answers with the piece of a file that was asked for, or with all of it. */
function serve(r, all) {
  const [, a, b] = (r.request().headers().range ?? '').match(/bytes=(\d+)-(\d*)/) ?? [];
  if (a === undefined) return r.fulfill({ body: all, headers: CORS });
  const end = Math.min(all.length - 1, b ? Number(b) : all.length - 1);
  return r.fulfill({ status: 206, body: all.subarray(Number(a), end + 1), headers: { ...CORS, 'content-range': `bytes ${a}-${end}/${all.length}` } });
}

/**
 * A stand-in for the two archives of Source Cooperative that Findspot reads. How it answers can be changed on the way:
 * it `works`, `fails`, or has `nothing`.
 */
async function cooperative(page, folder, make) {
  const state = { answers: 'works', asked: new Set() };
  await page.route(`https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/tge-labs/${folder}/**`, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    if (state.answers !== 'works') return r.fulfill({ status: state.answers === 'fails' ? 503 : 404, headers: CORS });
    const name = new URL(r.request().url()).pathname.split(`/${folder}/`)[1];
    state.asked.add(name);
    return serve(r, make(name));
  });
  return state;
}

/** Woods 20 m tall in squares of 1 km, with open ground between them, in the file of a zoom 10 square on a web map. */
function woods(name) {
  const across = 2048;
  const size = 40075016.68557849 / 1024 / across;
  const [, key] = name.match(/^chm\/([0-3]{10})\.tif$/);
  const digits = [...key].map(Number);
  const [col, row] = [1, 2].map((bit) => digits.reduce((sum, d) => sum * 2 + (d & bit ? 1 : 0), 0));
  const left = (col - 512) * size * across;
  const top = (512 - row) * size * across;
  const pixels = new Uint8Array(across * across);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (Math.floor((left + (i % across) * size) / 1000) + Math.floor((top - Math.floor(i / across) * size) / 1000)) % 2 ? 20 : 0;
  return tiff({ width: across, height: across, pixels, left, top, size, epsg: 3857, nodata: 0 });
}

/** Made-up fingerprints of the practice image, which follow its bands and are missing along its western edge. */
async function madeUpPrints() {
  const raw = readFileSync(join(root, 'public/practice/angkor-2026-01-02.tif'));
  const image = await (await fromArrayBuffer(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))).getImage();
  const bands = await image.readRasters();
  const [width, height] = [image.getWidth(), image.getHeight()];
  const pixels = new Int8Array(width * height * 64);
  for (let n = 0; n < 64; n++) {
    const band = bands[n % bands.length];
    const [low, high] = [0.02, 0.98].map((q) => Float64Array.from(band).sort()[Math.floor(q * band.length)]);
    for (let y = 0, i = n * width * height; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const v = Math.min(1, Math.max(0, (band[(height - 1 - y) * width + x] - low) / (high - low)));
        pixels[i] = x < 40 ? -128 : Math.round(120 * Math.cos(n + 2 * v));
      }
    }
  }
  const [left, top] = image.getOrigin();
  return tiff({ width, height, pixels, left, top, size: 10, epsg: 32648, nodata: -128, apart: true, rising: true });
}

/** A number as PMTiles writes it, in as few bytes as it needs. */
function number(n) {
  const out = [];
  for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128);
  return [...out, n];
}

/** Answers with the bytes that were asked for. */
function partOf(r, file) {
  const [, a, b] = r.request().headers().range.match(/bytes=(\d+)-(\d+)/).map(Number);
  const end = Math.min(file.length - 1, b);
  return r.fulfill({ status: 206, body: file.subarray(a, end + 1), headers: { ...CORS, 'content-range': `bytes ${a}-${end}/${file.length}` } });
}

/** A stand-in for the archive of heights: one PMTiles file of the world, in which the same rolling hills repeat in every tile. */
async function hillyArchive(page) {
  const hills = Buffer.alloc(512 * 512 * 3);
  for (let i = 0; i < 512 * 512; i++) {
    const [x, y] = [i % 512, Math.floor(i / 512)];
    const height = 32768 + 60 + 25 * Math.sin((x * Math.PI) / 32) * Math.sin((y * Math.PI) / 64);
    hills.set([height >> 8, height & 255, Math.round((height % 1) * 2) * 128], i * 3);
  }
  const tile = png(512, hills);
  // One entry stands for every tile down to zoom 12: how many entries, the first tile, how many in a row, bytes, and where.
  const list = Buffer.from([1, 0, ...number((4 ** 13 - 1) / 3), ...number(tile.length), 1]);
  const head = Buffer.alloc(127);
  head.write('PMTiles');
  head[7] = 3;
  const start = 127 + list.length + 2;
  [127, list.length, 127 + list.length, 2, 0, 0, start, tile.length, 0, 1, 1].forEach((v, i) => head.writeBigUInt64LE(BigInt(v), 8 + i * 8));
  head.set([1, 1, 1, 2, 0, 12], 96);
  const file = Buffer.concat([head, list, Buffer.from('{}'), tile]);
  const asked = [];
  await page.route('**/mapterhorn/mapterhorn/*.pmtiles', (r) => {
    const name = new URL(r.request().url()).pathname.split('/').pop();
    asked.push(name);
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    if (name !== 'planet.pmtiles') return r.fulfill({ status: 404, headers: CORS });
    return partOf(r, file);
  });
  return asked;
}

/** A stand-in for the archive of field boundaries: one PMTiles file for each year, with made-up fields on the practice image. In 2020 there are fewer, and in 2017 none here. */
async function farmArchive(page) {
  const [west, north] = stepsAt(103.829, 13.449);
  const land = {
    2025: squares({ from: [west, north], columns: 9, rows: 9, wide: 560, gap: 50, name: 'new' }),
    2020: squares({ from: [west + 200, north + 200], columns: 4, rows: 4, wide: 1200, gap: 90, name: 'old' }),
    2017: squares({ from: [west - 400_000, north], columns: 2, rows: 2, wide: 800, gap: 60, name: 'far' }),
  };
  const fileOf = (fields) => {
    const places = new Set(fields.flatMap((f) => f.rings[0].map(([x, y]) => `${Math.floor(x / 4096)} ${Math.floor(y / 4096)}`)));
    const tiles = [...places].map((p) => p.split(' ').map(Number)).map(([x, y]) => ({ id: zxyToTileId(ZOOM, x, y), data: Buffer.from(fieldTile(x, y, fields)) })).sort((a, b) => a.id - b.id);
    let start = 0;
    const from = tiles.map((x) => (start += x.data.length) - x.data.length);
    const list = Buffer.from([...number(tiles.length), ...tiles.flatMap((x, i) => number(x.id - (tiles[i - 1]?.id ?? 0))), ...tiles.flatMap(() => [1]), ...tiles.flatMap((x) => number(x.data.length)), ...from.flatMap((x) => number(x + 1))]);
    const head = Buffer.alloc(127);
    head.write('PMTiles');
    head[7] = 3;
    const body = 127 + list.length + 2;
    [127, list.length, 127 + list.length, 2, 0, 0, body, start, tiles.length, tiles.length, tiles.length].forEach((v, i) => head.writeBigUInt64LE(BigInt(v), 8 + i * 8));
    head.set([1, 1, 1, 1, ZOOM, ZOOM], 96);
    return Buffer.concat([head, list, Buffer.from('{}'), ...tiles.map((x) => x.data)]);
  };
  const files = Object.fromEntries(Object.entries(land).map(([year, fields]) => [year, fileOf(fields)]));
  const state = { asked: [], answers: 'works', land };
  await page.route('**/ftw/global-data-2e/vector/**', (r) => {
    const year = new URL(r.request().url()).pathname.match(/fields-(\d+)\.pmtiles/)[1];
    state.asked.push(year);
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    if (state.answers === 'fails') return r.fulfill({ status: 503, headers: CORS });
    return partOf(r, files[year]);
  });
  return state;
}

/** One picture a month for two years. */
const cloudyArchive = (page) =>
  archive(page, [2024, 2025].flatMap((year) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}-10`)), (day, asset) => photograph(Number(day.slice(0, 4)), Number(day.slice(5, 7)), asset));

/** A picture every ten days from March to October 2025, for the season scenario. */
const GROWING = Array.from({ length: 25 }, (_, i) => new Date(Date.UTC(2025, 2, 1 + i * 10)).toISOString().slice(0, 10));
const dayOfYear = (day) => (Date.parse(day) - Date.UTC(2025, 0, 1)) / 86_400_000;

/**
 * Plant health of a made-up farm. Fields peak at different times. The buried road shows only from 20 June to 29 July,
 * the farm track all year, and the mown strip on a single date.
 */
const LINES = { road: 330, track: 345, strip: 352 };
const inLine = (x) => x >= 300 && x < 440;
function growth(x, y, day) {
  const n = dayOfYear(day);
  const peak = [130, 160, 190][(Math.floor(x / 40) + 2 * Math.floor(y / 40)) % 3];
  const noise = ((Math.imul(x * 73_856_093 + y * 19_349_663 + n * 83_492_791, 2_654_435_761) >>> 16) / 65_536 - 0.5) * 0.03;
  let v = 0.25 + 0.5 * Math.exp(-(((n - peak) / 45) ** 2)) + noise;
  if (inLine(x)) {
    if (y === LINES.road && day >= '2025-06-20' && day < '2025-07-30') v -= 0.12;
    if (y === LINES.track) v -= 0.15;
    if (y === LINES.strip && day === GROWING[8]) v -= 0.3;
  }
  return v;
}

/** One band of the farm. Every fifth date has a cloud over the north, and one date is all cloud. */
function farm(day, asset) {
  const { across, left, top, size } = GROUND;
  const k = GROWING.indexOf(day);
  const pixels = new Uint16Array(across * across);
  for (let y = 0, i = 0; y < across; y++) {
    for (let x = 0; x < across; x++, i++) {
      const cloud = k === 11 || (k % 5 === 2 && y < 230);
      const v = growth(x, y, day);
      if (asset === 'scl') pixels[i] = cloud ? 9 : 4;
      else pixels[i] = cloud ? 7000 : asset === 'nir' ? Math.round((800 * (1 + v)) / (1 - v)) : asset === 'red' ? 800 : SHADES[asset][0];
    }
  }
  return tiff({ width: across, height: across, pixels, left, top, size, epsg: 32648 });
}

/** The same farm as PlanetScope would deliver it: eight bands at 3 m around the lines, and a mask with a cloud in one corner. */
function planetFarm(day) {
  const [width, height, size] = [360, 300, 3];
  const [left, top] = [GROUND.left + 330 * GROUND.size, GROUND.top - 322 * GROUND.size];
  const at = (px, from) => Math.floor((from + (px + 0.5) * size) / GROUND.size);
  const pixels = new Uint16Array(width * height * 8);
  const mask = new Uint16Array(width * height * 8);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const v = growth(330 + at(x, 0), 322 + at(y, 0), day);
      const cloud = GROWING.indexOf(day) % 2 === 0 && x < 60 && y < 60;
      const nir = Math.round((800 * (1 + v)) / (1 - v));
      pixels.set(cloud ? Array(8).fill(6500) : [400, 500, 700, 700, 750, 800, 1500, nir], i * 8);
      mask.set(cloud ? [0, 0, 0, 0, 0, 1, 90, 0] : [1, 0, 0, 0, 0, 0, 95, 0], i * 8);
    }
  }
  const common = { width, height, left, top, size, epsg: 32648 };
  const name = `${day.replaceAll('-', '')}_031500_12_24a5_3B`;
  return [
    { name: `${name}_AnalyticMS_SR_8b.tif`, mimeType: 'image/tiff', buffer: tiff({ ...common, pixels }) },
    { name: `${name}_udm2.tif`, mimeType: 'image/tiff', buffer: tiff({ ...common, pixels: mask }) },
  ];
}

const groundAt = (x, y) => proj4('+proj=utm +zone=48 +datum=WGS84').inverse([GROUND.left + (x + 0.5) * GROUND.size, GROUND.top - (y + 0.5) * GROUND.size]);

/** Clicks the map at a pixel of the made-up land. */
async function clickGround(t, x, y) {
  const p = await t.page.evaluate((c) => window.findspotMap.project(c), groundAt(x, y));
  await t.page.mouse.click(p.x, p.y);
}

/** The middle value of a map file along each of the three lines, by name. */
async function alongLines(buffer, from = 300, to = 440) {
  const image = await (await fromArrayBuffer(buffer)).getImage();
  const [left, top] = image.getOrigin();
  const [step] = image.getResolution();
  const [v] = await image.readRasters();
  return Object.fromEntries(
    Object.entries({ ...LINES, field: 337 }).map(([name, y]) => {
      const row = Math.floor((top - (GROUND.top - (y + 0.5) * GROUND.size)) / step);
      const list = [];
      for (let x = from; x < to; x++) {
        const col = Math.floor((GROUND.left + (x + 0.5) * GROUND.size - left) / step);
        if (col >= 0 && col < image.getWidth()) list.push(v[row * image.getWidth() + col]);
      }
      return [name, list.sort((a, b) => a - b)[list.length >> 1]];
    }),
  );
}

/** A survey as Google Earth would keep it, over the practice image: the moat of Angkor Wat, a city, a walk and a hill. */
const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Survey</name>
  <Placemark><name>Moat</name><Polygon>
    <outerBoundaryIs><LinearRing><coordinates>103.859,13.4055,0 103.875,13.4055,0 103.875,13.4195,0 103.859,13.4195,0 103.859,13.4055,0</coordinates></LinearRing></outerBoundaryIs>
    <innerBoundaryIs><LinearRing><coordinates>103.8615,13.4075,0 103.8725,13.4075,0 103.8725,13.417,0 103.8615,13.417,0 103.8615,13.4075,0</coordinates></LinearRing></innerBoundaryIs>
  </Polygon></Placemark>
  <Placemark><name>City</name><Polygon><outerBoundaryIs><LinearRing><coordinates>103.8435,13.427 103.874,13.427 103.874,13.456 103.8435,13.456 103.8435,13.427</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
  <Placemark><name>Walk</name><LineString><coordinates>103.83,13.40 103.84,13.41 103.85,13.405</coordinates></LineString></Placemark>
  <Placemark><name>Phnom Bakheng</name><Point><coordinates>103.8562,13.4238,65</coordinates></Point></Placemark>
</Document></kml>`;
/** Finds in a table of their own, with a column to label them by. */
const FINDS = JSON.stringify({
  type: 'FeatureCollection',
  features: [['Sherd', 'Iron Age', [103.85, 13.445]], ['Axe', 'Neolithic', [103.865, 13.435]], ['Lintel', 'Angkorian', [103.88, 13.442]]].map(([name, period, coordinates]) => ({ type: 'Feature', properties: { name, period }, geometry: { type: 'Point', coordinates } })),
});
const pinned = (name, spots) => spots.map((p) => `<Placemark><name>${name}</name><Point><coordinates>${p}</coordinates></Point></Placemark>`).join('');
const EXAMPLES = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${pinned('Water', ['103.860,13.410', '103.860,13.415'])}${pinned('Trees', ['103.866,13.410', '103.868,13.415'])}</Document></kml>`;

/** Examples for Teach, as shares of the practice image, read off the natural colour picture. */
const LAND = {
  Forest: [[0.3, 0.1], [0.4, 0.3], [0.62, 0.2], [0.75, 0.12], [0.72, 0.4], [0.8, 0.55], [0.55, 0.42], [0.35, 0.4]],
  Fields: [[0.06, 0.8], [0.1, 0.72], [0.16, 0.9], [0.33, 0.56], [0.85, 0.75], [0.92, 0.7], [0.36, 0.62], [0.3, 0.8]],
  Water: [[0.48, 0.62], [0.48, 0.7], [0.55, 0.745], [0.64, 0.7], [0.64, 0.62], [0.55, 0.6], [0.44, 0.648], [0.5, 0.745]],
};

/** Opens them as a file of examples. */
async function openLand(t) {
  const points = Object.entries(LAND).flatMap(([name, spots]) => spots.map((at) => ({ name, at })));
  const features = await t.page.evaluate((list) => {
    const [nw, , se] = window.findspotMap.getSource('image').coordinates;
    return list.map(({ name, at: [x, y] }) => ({ type: 'Feature', properties: { class: name }, geometry: { type: 'Point', coordinates: [nw[0] + (se[0] - nw[0]) * x, nw[1] + (se[1] - nw[1]) * y] } }));
  }, points);
  await t.page.setInputFiles('#open-examples', { name: 'examples.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features })) });
  await t.page.waitForFunction(() => document.querySelectorAll('.classes li').length === 3);
}

/** Opens the practice image of 2020 as a file of the user's own, and goes on to Analyse. */
async function dropEarlier(t) {
  await t.drop({ 'angkor-2020-01-14.tif': readFileSync(join(root, 'public/practice/angkor-2020-01-14.tif')) });
  await t.page.click('#confirm-bands');
  await t.page.waitForSelector('text=Take a look around');
  await t.idle();
  await t.page.click('#next');
}

/** The same on a new page, which knows nothing of what was done before. */
async function openEarlier(t) {
  await t.page.reload();
  await t.page.waitForFunction(() => window.findspotMap?.loaded());
  await dropEarlier(t);
}

/** What was learned, saved with the button at the foot of a result, which shares a line with what the map itself is kept by. */
async function learnedAtFoot(t, label) {
  const button = t.page.locator('#save-learned');
  assert.equal((await button.innerText()).trim(), label);
  const [save, kept] = [await button.boundingBox(), await t.page.locator('#kept').boundingBox()];
  assert.equal(save.y, kept.y, 'they share a line');
  assert.ok(save.y + save.height < 860, 'in sight without scrolling');
  return t.download('#save-learned');
}

/** Works the confusion matrix and the overall accuracy out once more, from nothing but the files that the page saves. Returns the check points. */
async function recount(t) {
  await t.page.click('#part-report');
  const samples = JSON.parse((await t.download('#report-geojson')).data).features;
  const csv = (await t.download('#save-matrix')).data.toString().replace('\uFEFF', '').split('\r\n').map((l) => l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, '')));
  await t.page.click('.steps button:has-text("Download")');
  const image = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
  const [labels] = await image.readRasters();
  const recipe = JSON.parse((await t.download('#save-recipe')).data);
  const { classes } = recipe.result;
  const names = csv[1].slice(1, 1 + classes.length);
  const [left, top] = image.getOrigin();
  const pixel = image.getResolution()[0];
  const utm = proj4(`+proj=utm +zone=${recipe.image.projection.slice(-2)} +datum=WGS84`);
  const counts = names.map(() => names.map(() => 0));
  // Ground beside the examples that taught the map is not part of the test, and so has no weight either.
  const tested = labels.slice();
  for (const e of recipe.examples ?? []) {
    const [x, y] = utm.forward([e.lng, e.lat]);
    const [col, row] = [Math.floor((x - left) / pixel), Math.floor((top - y) / pixel)];
    for (let r = row - 2; r <= row + 2; r++) for (let c = col - 2; c <= col + 2; c++) if (r >= 0 && c >= 0 && r < image.getHeight() && c < image.getWidth()) tested[r * image.getWidth() + c] = 0;
  }
  const share = names.map((n) => tested.reduce((sum, v) => sum + (v === classes.find((c) => c.name.replace(/\?$/, '') === n).value ? 1 : 0), 0));
  for (const f of samples) {
    const [x, y] = utm.forward(f.geometry.coordinates);
    const label = labels[Math.floor((top - y) / pixel) * image.getWidth() + Math.floor((x - left) / pixel)];
    assert.ok(label > 0, 'every check point lies on the map');
    counts[names.indexOf(classes.find((c) => c.value === label).name.replace(/\?$/, ''))][names.indexOf(f.properties.class)]++;
  }
  assert.deepEqual(csv.slice(2, 2 + names.length).map((r) => r.slice(1, 1 + names.length).map(Number)), counts);
  const sum = (row) => row.reduce((a, b) => a + b, 0);
  const overall = counts.reduce((all, row, i) => all + (share[i] * row[i]) / sum(row), 0) / sum(share);
  const said = Number(csv.find((r) => r[0] === 'Overall accuracy')[1]);
  assert.ok(Math.abs(said - overall) < 0.0001, `each class counts by its share of the map: ${said} and not ${overall}`);
  assert.ok(Math.abs(recipe.accuracy_assessment.overall.value - overall) < 0.0001);
  return samples;
}

/**
 * Tiny stand-ins take the place of the Find by name model (tests/files/sam3), and with "card" Chrome's imitation of a
 * graphics card passes for a real one. Counts how often the large file is asked for. Opens the page afresh.
 */
async function standInModel(t, card) {
  const files = join(here, '../files/sam3');
  const weights = readFileSync(join(files, 'reader.weights'));
  const context = t.page.context();
  const asked = { large: 0, words: 0, refuse: false };
  await context.route('**/models/sam3/*', (r) => {
    const name = new URL(r.request().url()).pathname.split('/').pop();
    if (name.startsWith('words')) asked.words++;
    return r.fulfill({ contentType: 'application/octet-stream', body: readFileSync(join(files, name)) });
  });
  await t.page.route('https://huggingface.co/**', (r) => (asked.large++, asked.refuse ? r.abort() : r.fulfill({ contentType: 'application/octet-stream', body: weights, headers: CORS })));
  // The app checks the size and the fingerprint of the large file, so it is told those of the stand-in.
  await context.route(/assets\/(index|named\.worker)-.*\.js$/, async (r) => {
    const text = await (await r.fetch()).text();
    const told = text.replace(/bytes:351934362,sha256:`[0-9a-f]{64}`/, `bytes:${weights.length},sha256:\`${createHash('sha256').update(weights).digest('hex')}\``);
    assert.notEqual(told, text, 'the large file is named in the script');
    return r.fulfill({ contentType: 'text/javascript', body: told });
  });
  if (card) {
    await t.page.addInitScript(() => {
      const info = { vendor: 'intel', architecture: 'gen-12lp', device: '', description: '', isFallbackAdapter: false };
      if (window.GPUAdapter) Object.defineProperty(GPUAdapter.prototype, 'info', { get: () => info });
    });
  }
  await t.page.reload();
  await t.page.waitForFunction(() => window.findspotMap?.loaded());
  return asked;
}

const scenarios = {
  async highlight(t) {
    await t.practice();
    await t.score('Plant health');
    assert.match(await t.page.locator('.on-hills').innerText(), /cancels most of the difference in light/);
    await t.shot('explain');
    await t.run();
    assert.match(await t.panel(), /Plant health/);
    await t.page.click('text=Where should I look first?');
    const places = await t.page.locator('.spots li').count();
    assert.ok(places > 0 && places <= 10, `${places} places`);
    assert.equal(await t.page.locator('.spot-mark').count(), places);
    await t.shot('places');
    // Another score is one choice away, on the result itself.
    await t.page.selectOption('#again', 'ndwi');
    await t.page.waitForSelector('h1:text-is("Open water")');
    // The picture is one click away too, or one key held down.
    const covered = () => t.page.evaluate(() => Boolean(window.findspotMap.getLayer('result')));
    assert.equal(await covered(), true);
    await t.page.click('.segments >> text=Picture');
    assert.equal(await covered(), false);
    await t.page.click('.segments >> text=Result');
    await t.page.keyboard.down('p');
    assert.equal(await covered(), false);
    await t.page.keyboard.up('p');
    assert.equal(await covered(), true);
    // An old result never hides the picture while another method is being set up.
    await t.page.click('.back');
    await t.method('Teach');
    assert.equal(await covered(), false);
  },

  /** The recommended start: the strongest patterns, one at a time, with a table that explains itself. */
  async pca(t) {
    await t.practice();
    assert.match(await t.page.locator('.methods li').first().innerText(), /Suggested start: Highlight[\s\S]*Begin with the strongest patterns/);
    await t.method('Highlight');
    assert.match(await t.page.locator('#pca[aria-pressed=true]').innerText(), /Recommended first step[\s\S]*Strongest patterns/);
    assert.ok(await t.page.locator('.choice').count() > 5, 'the scores stay one click away');
    await t.shot('explain');
    await t.run();
    // The strongest component comes alone, and it is the one that holds the most.
    assert.equal(await t.page.locator('#component-1').getAttribute('aria-checked'), 'true');
    const held = (await t.page.locator('.components .share').allInnerTexts()).map(Number.parseFloat);
    assert.equal(held.length, 7);
    assert.deepEqual(held, held.toSorted((a, b) => b - a), 'the strongest comes first');
    const first = await t.map();
    await t.shot('component-1');
    await t.page.click('#component-2');
    const second = await t.map();
    assert.notEqual(second, first);
    await t.page.click('#component-mix');
    assert.notEqual(await t.map(), second);
    await t.page.click('#component-1');
    assert.equal(await t.map(), first);
    // One row for each band, with notes that speak of this image.
    const rows = (await t.page.locator('.pattern-table tbody tr').allInnerTexts()).join('\n');
    for (const band of ['Blue', 'Green', 'Red', 'Red edge', 'Near-infrared', 'SWIR 1', 'SWIR 2']) assert.match(rows, new RegExp(`^${band}\\s+[−\\d]`, 'm'));
    const text = await t.panel();
    for (const say of [/What the numbers mean/, /Component 1 holds \d+%/, /Plus and minus/]) assert.match(text, say);
    await t.page.locator('.pattern-table').scrollIntoViewIfNeeded();
    await t.shot('table');
    await tipped(t, 'PCA');
    await answered(t, 'PCA');
    // The map file holds what is on the map, and the recipe the whole table.
    await t.page.click('#component-mix');
    await t.page.click('text=Next: download');
    const file = await t.download('#save-tiff');
    assert.equal((await (await fromArrayBuffer(file.buffer)).getImage()).getSamplesPerPixel(), 3);
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.components.length, 7);
    assert.ok(Math.abs(recipe.result.components.reduce((sum, c) => sum + c.share, 0) - 1) < 0.001);
    assert.equal(Object.keys(recipe.result.components[0].loadings).length, 7);
  },

  /** A component that is kept as a formula shows the same picture in Look, and measures another date in the same way. */
  async component(t) {
    const { page } = t;
    await t.practice();
    await t.method('Highlight');
    await t.run();
    await page.click('#component-mix');
    assert.equal(await page.locator('#component-view').count(), 0, 'three components are not one formula');
    await page.click('#component-2');
    await page.click('text=How can a component work on another date?');
    const formula = await page.locator('.prompt.open .formula').innerText();
    assert.match(formula, /× (NIR|SWIR1)[\s\S]*− [\d.]+ × (blue|green|red)/);
    await t.shot('explained');
    await tipped(t, 'a component on other dates');
    await page.click('#component-view');
    assert.match(await page.locator('#component-kept').innerText(), /^PCA 2 of 2 Jan 2026 is among your views now/);
    await tipped(t, 'a component that is kept');
    await t.shot('kept');
    // Another one can be kept too, and the first is still known when it comes back.
    await page.click('#component-3');
    await page.waitForSelector('#component-view');
    await page.click('#component-2');
    await page.click('#component-kept >> text=See it in Look');
    assert.match(await t.panel(), /Component 2 of a principal component analysis \(PCA\), kept as a formula/);
    await t.shot('look');
    await page.click('.steps button:has-text("Analyse")');
    await page.click('#component-kept >> text=compare it with another date');
    await page.click('text=Use the practice image from January 2020');
    await page.waitForSelector('.dates >> text=14 January 2020');
    assert.match(await page.locator('#more-scores').innerText(), /PCA 2 of 2 Jan 2026/);
    await t.run();
    assert.match(await t.panel(), /PCA 2 of 2 Jan 2026/);
    await t.shot('compared');
  },

  /** What Findspot saved can be opened again under any name, and says what it is. */
  async reopen(t) {
    const { page } = t;
    await t.practice();
    await t.method('Highlight');
    await t.run();
    await page.click('#component-2');
    const component = await t.map();
    await page.click('text=Next: download');
    const score = await t.download('#save-tiff');
    const bands = await t.download('#save-bands');
    await page.click('.steps button:has-text("Analyse")');
    await page.click('text=All methods');
    await t.method('Group');
    await t.run();
    await page.click('text=Next: download');
    const groups = await t.download('#save-tiff');
    const open = async (file, name) => {
      await page.click('.steps button:has-text("Place")');
      await page.setInputFiles('#own-image', { name, mimeType: 'image/tiff', buffer: file.data });
      await page.waitForSelector('text=Is this right?');
      return t.panel();
    };
    const look = async () => {
      await page.click('#confirm-bands');
      await page.waitForSelector('text=Take a look around');
      return t.panel();
    };
    assert.match(await open(score, 'mine.tif'), /Findspot saved this file\. It holds PCA component 2, from an image of 2 January 2026\./);
    assert.equal(await page.locator('#layout').inputValue(), 'findspot');
    await tipped(t, 'a file from Findspot');
    await t.shot('component');
    assert.match(await look(), /2 January 2026[\s\S]*PCA component 2\s*one band/);
    await t.shot('component-look');
    assert.equal(await t.map(), component, 'it looks as it did when it was saved');
    assert.match(await open(groups, 'groups.tif'), /It holds [\s\S]*groups, from an image of 2 January 2026[\s\S]*label and not an amount/);
    assert.match(await open(bands, 'whole.tif'), /It holds Angkor, 2 January 2026/);
    await t.shot('bands');
    assert.match(await look(), /2 January 2026[\s\S]*Natural colour/);
  },

  /** One raster cut into ranges, with every patch as a polygon that is counted, measured and saved. */
  async threshold(t) {
    const { page } = t;
    await t.practice();
    assert.match(await page.locator('.methods li').nth(1).innerText(), /^Threshold/, 'it stands near the top of the list');
    await t.shot('list');
    await t.method('Threshold');
    await t.shot('settings');
    await tipped(t, 'Threshold, settings');
    await page.click('#raster');
    await t.shot('rasters');
    const listed = await page.locator('.raster .menu-title').allInnerTexts();
    assert.deepEqual(listed, ['The ground', 'Indices, worked out from the bands', 'Single bands']);
    await page.keyboard.press('Escape');
    const how = async () => [await page.locator('#placing').innerText(), await page.locator('#range-count').inputValue()].join().replace(/\s+/g, ' ');
    assert.match(await how(), /^Natural breaks.*,3$/);
    // Open water begins with the limit published for it, and another raster does not inherit that.
    await t.raster('Open water');
    assert.match(await how(), /^Water above 0.*,2$/);
    assert.match(await t.panel(), /McFeeters 1996/);
    await t.raster('Plant health');
    assert.match(await how(), /^Natural breaks.*,3$/);
    await t.raster('Open water');
    await page.click('#placing');
    await t.shot('placing');
    await page.keyboard.press('Escape');
    await answered(t, 'Threshold');
    await page.click('text=What exactly is calculated');
    await tipped(t, 'Threshold, all of its settings');
    await t.run();
    await t.shot('result');
    const total = async () => Number((await page.locator('#range-total').innerText()).match(/^([\d,]+) polygon/)[1].replaceAll(',', ''));
    const names = () => page.locator('.range-keys input[type=text]').evaluateAll((all) => all.map((x) => x.value));
    /** The result follows a change by itself. A busy computer takes a while, so this waits for what the page should say. */
    const says = (where, what) => page.waitForFunction(([q, text]) => new RegExp(text).test(document.querySelector(q).innerText), [where, what.source]);
    const recounted = (before) => page.waitForFunction((old) => document.querySelector('#range-total').innerText !== old, before);
    assert.deepEqual(await names(), ['Land', 'Water']);
    await page.locator('#range-total').scrollIntoViewIfNeeded();
    await t.shot('ranges');
    await tipped(t, 'Threshold, result');
    await answered(t, 'Threshold, result');
    const first = await t.map();
    const all = await total();
    const file = JSON.parse((await t.download('#polygons-geojson')).data);
    assert.equal(file.features.length, all, 'the file holds as many polygons as the page says');
    const table = (await t.download('#range-table')).data.toString().replace('\uFEFF', '').trim().split('\r\n').map((l) => l.split(','));
    const column = (name) => table[0].indexOf(name);
    for (const [i, name] of ['Land', 'Water'].entries()) {
      const mine = file.features.filter((f) => f.properties.name === name);
      assert.equal(mine.length, Number(table[i + 1][column('polygons')]));
      const area = mine.reduce((n, f) => n + f.properties.area_m2, 0);
      assert.ok(Math.abs(area / Number(table[i + 1][column('area_m2')]) - 1) < 0.001, 'their areas add up to the table');
    }
    const zip = unzipSync((await t.download('#polygons-shapefile')).data);
    assert.deepEqual(Object.keys(zip).map((n) => n.split('.').pop()).sort(), ['cpg', 'dbf', 'prj', 'shp', 'shx']);
    assert.match((await t.download('#polygons-kml')).data.toString(), /<Folder><name>Water<\/name>/);
    // Leaving out small patches, moving a limit, a name and a range that is not wanted.
    let counted = await page.locator('#range-total').innerText();
    await page.click('#drop-small');
    await recounted(counted);
    assert.ok((await total()) < all);
    await page.locator('#limit-1').focus();
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft');
    await says('#placing', /By hand/);
    assert.notEqual(await t.map(), first, 'the map follows the limit');
    await page.fill('#limit-1-value', '-0.1');
    await page.keyboard.press('Tab');
    await says('.range-keys', /−0\.1 and above/);
    assert.deepEqual(await names(), ['Land', 'Water'], 'the names stay with their ranges');
    await page.locator('.range-keys input[type=text]').nth(1).fill('Ponds and moats');
    await page.keyboard.press('Tab');
    counted = await page.locator('#range-total').innerText();
    await page.uncheck('#keep-1');
    await recounted(counted);
    await t.shot('by-hand');
    const water = await total();
    await page.click('#draw-polygons');
    await t.idle();
    await says('.layers-window', /Open water: Ponds and moats/);
    await t.shot('drawn');
    await page.click('text=Next: download');
    await t.shot('download');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.figures.polygons, water);
    assert.deepEqual(recipe.result.settings.limits, ['−0.1']);
    await t.download('#save-picture');
    await page.check('#hide-location');
    assert.equal(await page.locator('#polygons-shapefile').getAttribute('aria-disabled'), 'true');
    await page.uncheck('#hide-location');
  },

  /** Every method says at the top what it works on, and four of them can take one raster. */
  async raster(t) {
    const { page } = t;
    await t.practice();
    const methods = await page.locator('.methods li strong').allInnerTexts();
    assert.equal(methods.length, 13);
    for (const name of methods.map((n) => n.replace('Suggested start: ', ''))) {
      await t.method(name);
      const box = await page.locator('.raster').boundingBox();
      assert.match(await page.locator('.raster').innerText(), /^Raster to analyse/, name);
      assert.ok(box.y < 420, `${name} shows it without scrolling`);
      await t.shot(name.toLowerCase().replaceAll(' ', '-'));
      await page.click('text=All methods');
    }
    // A PCA component made in Highlight can be chosen in the others.
    await t.method('Highlight');
    await t.run();
    await page.click('text=All methods');
    await t.method('Threshold');
    await t.raster('PCA component 1');
    await t.run();
    assert.match(await page.locator('.panel h1').innerText(), /^PCA component 1 in 3 ranges$/);
    await t.shot('from-pca');
    await page.click('text=All methods');
    await t.method('Group');
    await t.raster('Plant health');
    await tipped(t, 'Group, from one raster');
    await t.run();
    assert.match(await t.panel(), /Made from: Plant health[\s\S]*numbered from the lowest to the highest/);
    assert.equal(await page.locator('#save-learned, .ask:has-text("same groups on another image")').count(), 0, 'groups of one raster cannot be used on another image, so nothing offers it');
    await t.shot('group-one');
    await page.click('text=All methods');
    await t.method('Shapes');
    await t.raster('Plant health');
    await t.run();
    assert.match(await t.panel(), /Made from: Plant health/);
    await page.click('text=All methods');
    await t.method('Find unusual');
    await t.raster('Plant health');
    await t.run();
    assert.match(await page.locator('.spots').innerText(), /(higher|lower) in plant health/);
    await t.shot('unusual-one');
    const layers = (await page.locator('.layers-window li .layer-name strong').allInnerTexts()).join();
    assert.match(layers, /Unlike the ground around it, from plant health[\s\S]*Shapes in your image, from plant health[\s\S]*6 groups, from plant health/);
  },

  /** Shapes and Teach made from all components and the slope as well, each with its own explanation and a name that says so. */
  async also(t) {
    const { page } = t;
    await t.practice();
    const asked = await hillyArchive(page);
    await t.method('Shapes');
    await page.click('.ask:has-text("Would PCA components or the slope help?")');
    await t.shot('question');
    await tipped(t, 'Shapes, settings');
    await answered(t, 'Shapes');
    await t.run();
    const names = () => page.locator('.layers-window li .layer-name strong').allInnerTexts();
    const shapes = async () => (await t.map(), page.locator('.technical').first().innerText());
    const plain = await t.map();
    assert.equal(await shapes(), 'Superpixels and region merging');
    assert.equal(asked.length, 0, 'no heights are read unless they are wanted');
    await page.click('text=Change settings');
    await page.check('#also-pca');
    await page.check('#also-slope');
    assert.match(await page.locator('#slope-note').innerText(), /30 m apart/);
    await page.locator('.also-use').scrollIntoViewIfNeeded();
    await t.shot('settings');
    await tipped(t, 'Shapes, with more');
    await page.click('text=What exactly is calculated');
    assert.match(await t.panel(), /PCA whitening[\s\S]*angle of the ground in degrees/);
    await t.run();
    assert.equal(await shapes(), 'Superpixels and region merging with PCA and slope');
    assert.notEqual(await t.map(), plain);
    assert.ok(asked.length > 0);
    assert.match((await names()).join(), /Shapes in your image, with PCA and slope/);
    await t.shot('shapes');
    // Moving a slider cuts the same tree again, and forgets nothing.
    await page.locator('#shape-size').fill('0.3');
    await page.waitForTimeout(400);
    assert.equal(await shapes(), 'Superpixels and region merging with PCA and slope');
    await page.click('text=Next: download');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.settings.pca_components, 7);
    assert.match(recipe.result.settings.slope_from, /satellite/);
    assert.match(recipe.result.credit, /Mapterhorn/);
    await page.click('.steps button:has-text("Analyse")');
    await page.click('text=All methods');
    // Teach has switches of its own.
    await t.method('Teach');
    for (const [name, spots] of Object.entries(LAND)) {
      await page.click(`.goal:has-text("+ ${name}")`);
      for (const [x, y] of spots) await t.clickImage(x, y);
    }
    assert.equal(await page.locator('#also-pca').isChecked(), false);
    await page.check('#also-pca');
    await page.check('#also-slope');
    assert.match(await page.locator('#slope-note').innerText(), /here already/);
    assert.match(await page.locator('#patterns-spare').innerText(), /next to no difference/, 'components bring nothing that snippets do not');
    await answered(t, 'Teach, with more');
    await t.run();
    assert.match(await page.locator('.technical').first().innerText(), /^Random forest classification with PCA and slope$/);
    assert.match((await names()).join(), /Land cover, random forest, with PCA and slope/);
    await page.click('summary:has-text("The numbers behind it")');
    assert.match(await t.panel(), /PCA component \d/);
    await tipped(t, 'Teach, a map from more');
    await t.shot('teach');
    // A saved model takes the amounts of its components along, and reads the slope of the new place.
    await page.click('.ask:has-text("Can I use this on another image")');
    assert.match(await t.panel(), /needs one more band, the slope of the ground/);
    const model = await t.download('#save-model-here');
    await page.reload();
    await page.waitForFunction(() => window.findspotMap?.loaded());
    await t.drop({ [model.name]: model.data });
    await dropEarlier(t);
    await t.method('Teach');
    await page.locator('#section-fine').evaluate((e) => (e.open = true));
    assert.match(await t.panel(), /The saved model decides what to look at: .*PCA component 1, .*slope of the ground, and how much/);
    assert.equal(await page.locator('#also-pca').count(), 0);
    await answered(t, 'Teach, with a model that has more');
    await t.run();
    assert.match(await t.panel(), /nothing was learned anew/);
    assert.match((await names()).join(), /Land cover, random forest, with PCA and slope, saved model/);
    await t.shot('model');
  },

  /** Mixing bands begins with a tip to do a PCA first, and ends with the bands that it found. */
  async mixtip(t) {
    await t.practice(false);
    await t.page.click('text=Mix your own bands');
    assert.match(await t.panel(), /Tip: do a PCA first/);
    await t.page.click('#pca-first');
    await t.page.waitForSelector('#pca[aria-pressed=true]');
    await t.run();
    await t.page.click('.steps button:has-text("Look")');
    assert.match(await t.panel(), /From your PCA/);
    const before = await t.map();
    await t.page.click('#mix-pca');
    assert.notEqual(await t.map(), before);
    const picked = await t.page.locator('#mix-0, #mix-1, #mix-2').evaluateAll((all) => all.map((e) => e.value));
    assert.equal(new Set(picked).size, 3);
    await t.shot('mixed');
    await t.page.click('#pca-again');
    await t.page.waitForSelector('.pattern-table');
    // With the prompts off, the tip is gone too.
    await t.page.click('.steps button:has-text("Look")');
    await t.page.click('header >> text=Prompts on');
    assert.equal(await t.page.locator('#mix-pca, #pca-first').count(), 0);
  },

  /** Larger and smaller pixels, by several methods, with a preview that matches and a way back. */
  async resample(t) {
    await t.practice(false);
    const before = await t.map();
    const section = t.page.locator('.more summary:has-text("Resample to another pixel size")');
    await section.click();
    await section.evaluate((e) => e.scrollIntoView());
    await t.shot('open');
    // What specialists reach for first follows the direction, until the user picks a method.
    const method = () => t.page.locator('#resample-method .choice-name').innerText();
    await t.page.click('[aria-label="New pixel size"] button:has-text("twice as wide")');
    assert.equal(await method(), 'Average');
    await t.page.fill('#pixel-size', '5');
    assert.equal(await method(), 'Bilinear');
    assert.match(await t.panel(), /no new detail/);
    await t.page.waitForSelector('#resample-preview');
    const preview = async () => (await t.page.waitForTimeout(250), t.page.locator('#resample-preview').evaluate((c) => c.toDataURL()));
    const seen = new Set();
    for (const name of ['Nearest neighbour', 'Bilinear', 'Cubic', 'Cubic B-spline', 'Lanczos']) {
      await t.page.click('#resample-method');
      await t.page.locator('[role=option]', { has: t.page.locator(`.choice-name:text-is("${name}")`) }).click();
      seen.add(await preview());
      assert.ok(await t.page.locator('.more[open] .papers a').count() > 0, `papers for ${name}`);
    }
    assert.equal(seen.size, 5, 'each method looks different');
    await t.page.locator('.before-after').scrollIntoViewIfNeeded();
    await t.shot('preview');
    await tipped(t, 'resampling');
    await answered(t, 'resampling');
    // Far too small is explained, not tried.
    await t.page.fill('#pixel-size', '0.5');
    assert.match(await t.panel(), /Findspot can hold about 24 million/);
    assert.equal(await t.page.locator('#resample').getAttribute('aria-disabled'), 'true');
    // Larger pixels, for real.
    await t.page.fill('#pixel-size', '30');
    await t.page.click('#resample-method');
    await t.page.locator('[role=option]', { has: t.page.locator('.choice-name:text-is("Average")') }).click();
    const promised = await t.page.locator('#resample-size').innerText();
    await t.page.click('#resample');
    await t.page.waitForSelector('text=Resampled to 30 m pixels');
    await t.idle();
    assert.match(await t.panel(), /Each pixel is 30 m/);
    const larger = await t.map();
    assert.notEqual(larger, before);
    await t.shot('30-m');
    await tipped(t, 'after resampling');
    // The methods and files take the new pixels over.
    await t.page.click('#next');
    await t.method('Group');
    await t.run();
    await t.page.click('.steps button:has-text("Download")');
    const file = await fromArrayBuffer((await t.download('#save-bands')).buffer);
    const image = await file.getImage();
    assert.equal(image.getResolution()[0], 30);
    assert.match(promised.replaceAll(',', ''), new RegExp(`^${image.getWidth()} by ${image.getHeight()} pixels`));
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.deepEqual(recipe.image.resampled, { method: 'average', from_pixels_of_m: 10, to_pixels_of_m: 30 });
    // Every value is the mean of the nine pixels it stands for.
    const raw = readFileSync(join(root, 'public/practice/angkor-2026-01-02.tif'));
    const old = await (await fromArrayBuffer(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))).getImage();
    const [red] = await image.readRasters({ samples: [2], window: [100, 80, 101, 81] });
    const [nine] = await old.readRasters({ samples: [2], window: [300, 240, 303, 243] });
    assert.ok(Math.abs(red[0] - nine.reduce((a, b) => a + b, 0) / 90_000) < 1e-6, `${red[0]} and ${nine}`);
    // A second date gets the same pixels, and keeps them on the way back.
    await t.page.click('.steps button:has-text("Analyse")');
    await t.page.click('.back');
    await t.method('Compare');
    await t.page.click('text=Use the practice image from January 2020');
    await t.page.waitForSelector('text=Choose another date');
    await t.run();
    await t.shot('compare');
    await t.page.click('.steps button:has-text("Look")');
    assert.match(await t.panel(), /Your 2 results belong/);
    await t.page.click('#resample-undo');
    await t.page.waitForSelector('text=Resample to another pixel size');
    await t.idle();
    assert.equal(await t.map(), before, 'back as it was');
    await t.page.click('.steps button:has-text("Analyse")');
    await t.page.waitForSelector('text=Compared with');
    await t.run();
  },

  /** One layer gets other pixels in Layers, and everything else keeps its own. */
  async resamplelayer(t) {
    const { page } = t;
    await hillyArchive(page);
    await t.practice();
    await t.score('Plant health');
    await t.run();
    await page.click('#keep');
    await page.click('.back');
    await t.method('Group');
    await t.run();
    const row = (n) => page.locator('.stack > li').filter({ has: page.locator(`.layer-name strong:text-is("${n}")`) });
    const pixels = (n) => row(n).locator('.pixels-of');
    const method = (n) => row(n).locator('.resampled-by');
    const labels = async () => {
      await page.click('.steps button:has-text("Download")');
      const image = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
      const [v] = await image.readRasters();
      const recipe = JSON.parse((await t.download('#save-recipe')).data);
      await page.click('.steps button:has-text("Analyse")');
      return { v, width: image.getWidth(), height: image.getHeight(), size: image.getResolution()[0], recipe };
    };
    const made = await labels();
    const before = await t.map();
    assert.equal(await pixels('6 groups').locator('option').first().innerText(), '10 m, as made');
    assert.equal(await method('6 groups').count(), 0, 'no method before there is a size');

    // Classes are never blended, so only two methods are on offer.
    await pixels('6 groups').selectOption('20');
    const calm = await t.map();
    assert.notEqual(calm, before);
    assert.match(await row('6 groups').innerText(), /Group · 20 m pixels/);
    assert.equal(await method('6 groups').inputValue(), 'majority');
    assert.deepEqual(await method('6 groups').locator('option').allInnerTexts(), ['Majority', 'Nearest neighbour']);
    await row('6 groups').locator('summary').click();
    assert.ok((await row('6 groups').locator('.papers a').count()) > 0, 'papers under the method');
    await tipped(t, 'A layer with other pixels');
    await t.shot('classes');
    // The file holds the commonest class of every four pixels, and the recipe says how it was made.
    const larger = await labels();
    assert.deepEqual([larger.size, larger.width], [20, Math.round(made.width / 2)]);
    assert.deepEqual(larger.recipe.result.resampled, { method: 'majority', from_pixels_of_m: 10, to_pixels_of_m: 20 });
    for (let i = 7; i < larger.v.length; i += 997) {
      const [x, y] = [(i % larger.width) * 2, Math.floor(i / larger.width) * 2];
      const four = [0, 1].flatMap((r) => [0, 1].map((c) => made.v[(y + r) * made.width + x + c])).filter((v) => v !== undefined);
      const times = (v) => four.filter((q) => q === v).length;
      assert.equal(times(larger.v[i]), Math.max(...four.map(times)), `pixel ${i}: ${larger.v[i]} of ${four}`);
    }
    await method('6 groups').selectOption('nearest');
    assert.notEqual(await t.map(), calm);
    // The first choice puts it back exactly, and nothing else ever changed.
    await pixels('6 groups').selectOption('made');
    assert.equal(await t.map(), before);
    assert.equal(await page.locator('.stack > li').count(), 2, 'nothing was cleared');

    // A score, with every method that suits it, and a size of one's own.
    await page.click('.layers-window .layer-name:has-text("Plant health")');
    const plain = await t.map();
    await pixels('Plant health').selectOption('other');
    await page.fill('.typed-size', '45');
    await page.keyboard.press('Enter');
    assert.match(await row('Plant health').innerText(), /45 m pixels/);
    assert.equal(await method('Plant health').inputValue(), 'average');
    const seen = new Set([plain]);
    for (const id of ['average', 'nearest', 'bilinear', 'cubic', 'spline', 'lanczos', 'median', 'minimum', 'maximum']) {
      await method('Plant health').selectOption(id);
      seen.add(await t.map());
    }
    assert.equal(seen.size, 10, 'each method looks different');
    // Too small is explained, and the layer stays as it was made.
    await pixels('Plant health').selectOption('other');
    await page.fill('.typed-size', '0.5');
    await page.keyboard.press('Enter');
    assert.match(await row('Plant health').innerText(), /50 cm would be too many/);
    assert.equal(await t.map(), plain);
    // Smaller pixels show on the map, which takes a finer canvas.
    await pixels('Plant health').selectOption('5');
    assert.equal(await method('Plant health').inputValue(), 'maximum', 'what the user chose stays');
    await method('Plant health').selectOption('bilinear');
    assert.match(await row('Plant health').innerText(), /no new detail/);
    assert.notEqual(await t.map(), plain);
    await t.shot('smaller');
    await pixels('Plant health').selectOption('made');
    assert.equal(await t.map(), plain);

    // A view of the picture and the lie of the land.
    await page.click('#picture-alone');
    await page.click('#copy-picture');
    const copy = 'Natural colour, copy';
    await row(copy).locator('.layer-fade').fill('1');
    const sharp = await t.map();
    await pixels(copy).selectOption('30');
    assert.notEqual(await t.map(), sharp);
    await page.click('#add-layer');
    await page.click('#add-hillshade');
    await page.waitForSelector('.light');
    const lit = await t.map();
    await pixels('Hillshade').selectOption('other');
    await page.fill('.typed-size', '100');
    await page.keyboard.press('Enter');
    assert.notEqual(await t.map(), lit);
    await tipped(t, 'Layers with other pixels');
    await t.shot('ground');
    await page.click('.ask:has-text("When does a layer need other pixels?")');
    await page.locator('.prompt.open').scrollIntoViewIfNeeded();
    await tipped(t, 'When a layer needs other pixels');
    await t.shot('when');
    writeFileSync(join(shots, 'resamplelayer-saved.png'), (await (await page.click('.steps button:has-text("Download")'), t.download('#save-picture'))).data);

    // The whole image is one click away.
    await page.click('#resample-image');
    await page.waitForSelector('#pixel-size');
    await page.waitForTimeout(300);
    const box = await page.locator('#pixel-size').boundingBox();
    assert.ok(box.y > 0 && box.y < 800, `the size box is on the screen, at ${box.y}`);
    await t.shot('whole');
  },

  /** The check of accuracy, the text beside the pointer and the files all go by the pixels that a layer shows. */
  async resampleaccuracy(t) {
    const { page } = t;
    await t.practice();
    await t.method('Group');
    await page.locator('#groups').fill('3');
    await t.run();
    await page.locator('.stack .pixels-of').selectOption('30');
    await t.idle();
    await page.click('#open-accuracy');
    await page.click('#accuracy-next');
    await page.locator('#points').fill('60');
    await page.click('#place-points');
    await t.settle();
    for (let i = 0; i < 40; i++) await page.keyboard.press(['1', '2', '3', '2', '1', '0'][i % 6]);
    await page.click('#stop-asking');
    await page.click('#accuracy-next');
    // The points are looked up in the file that the page saves, which has pixels of 30 m too.
    assert.equal((await recount(t)).length, 34);
    await page.click('#close-accuracy');
    await page.click('.steps button:has-text("Download")');
    assert.match(await t.panel(), /with the 30 m pixels it has in Layers/);
  },

  /** A large file is resampled from its own pixels, not from the coarse copy on the map. */
  async resamplefile(t) {
    const file = join(tmpdir(), '20240115_034403_ssc4_3B_AnalyticMS_SR_8b_resample.tif');
    await makePlanetFile(join(root, 'public/practice/angkor-2026-01-02.tif'), file);
    await t.page.setInputFiles('#own-image', file);
    await t.page.click('#confirm-bands');
    await t.page.waitForSelector('text=Take a look around');
    await t.idle();
    const opened = Number((await t.panel()).match(/Each pixel is (\d+) m/)[1]);
    assert.ok(opened > 3);
    // A layer is made from what is open, and says so where the file holds more.
    await t.page.click('#copy-picture');
    const size = async (metres) => {
      await t.page.selectOption('.pixels-of', 'other');
      await t.page.fill('.typed-size', String(metres));
      await t.page.keyboard.press('Enter');
    };
    await size(opened * 0.9);
    assert.match(await t.page.locator('.stack > li').innerText(), /This image has finer pixels in its file/);
    await t.page.click('.about-pixels .link');
    await t.page.waitForSelector('#pixel-size');
    await t.page.fill('#pixel-size', '10');
    assert.match(await t.panel(), /reads the image again from its own 3 m pixels/);
    await t.page.waitForSelector('#resample-preview');
    await t.page.locator('.before-after').scrollIntoViewIfNeeded();
    await t.shot('preview');
    await t.page.click('#resample');
    await t.page.waitForSelector('text=Resampled to 10 m pixels', { timeout: 90_000 });
    await t.idle();
    await t.shot('10-m');
    // The layer can still have the pixels that the image was opened with, though the image itself has others now.
    assert.equal(await t.page.locator('.pixels-of option').first().innerText(), '10 m, as the image');
    await t.page.selectOption('.pixels-of', { label: `${opened} m, as opened` });
    assert.equal(await t.page.locator('.resampled-by').count(), 0, 'nothing was resampled for it');
    await tipped(t, 'a layer with the pixels as opened');
    await t.page.click('.stack .gone');
    await t.page.click('.steps button:has-text("Download")');
    const image = await (await fromArrayBuffer((await t.download('#save-bands')).buffer)).getImage();
    assert.equal(image.getResolution()[0], 10);
    assert.equal(JSON.parse((await t.download('#save-recipe')).data).image.resampled.from_pixels_of_m, 3);
    // Pixels too small for the whole image are fine for a part of it, and the size typed is not forgotten on the way.
    await t.page.click('.steps button:has-text("Look")');
    await t.page.fill('#pixel-size', '1');
    assert.match(await t.panel(), /Findspot can hold about 5 million/);
    for (let i = 0; i < 3; i++) await t.page.click('.map-buttons button >> nth=0');
    await t.settle();
    await t.page.click('#resample-focus');
    await t.page.waitForSelector('text=Each pixel is 3 m');
    await t.idle();
    assert.equal(await t.page.inputValue('#pixel-size'), '1');
    await t.page.click('#resample');
    await t.page.waitForSelector('text=Resampled to 1 m pixels');
    await t.idle();
    await t.shot('part-1-m');
    await t.page.click('text=Show the whole image again');
    await t.idle();
    assert.match(await t.panel(), new RegExp(`Each pixel is ${opened} m`));
  },

  /** The screen can be split on every step once an image is open. */
  async split(t) {
    assert.equal(await t.page.locator('#split').count(), 0, 'nothing to split without an image');
    await t.practice(false);
    for (const step of ['Place', 'Image', 'Look', 'Analyse', 'Download']) {
      await t.page.click(`.steps button:has-text("${step}")`);
      assert.equal(await t.page.locator('#split').count(), 1, step);
    }
    await t.page.click('.steps button:has-text("Look")');
    const whole = await t.map();
    await t.page.click('#split');
    assert.notEqual(await t.map(), whole);
    const right = () => t.page.locator('#side-right').inputValue();
    assert.notEqual(await right(), await t.page.locator('#side-left').inputValue(), 'the two sides differ');
    await tipped(t, 'split screen');
    await t.shot('views');
    const other = await t.map();
    await t.page.selectOption('#side-right', { index: 4 });
    assert.notEqual(await t.map(), other);
    await t.page.click('#split');
    assert.equal(await t.map(), whole, 'and back again');
    // A result takes the right side by itself.
    await t.page.click('#next');
    await t.method('Group');
    await t.run();
    await t.page.click('#split');
    assert.match(await t.page.locator('.divider .right').innerText(), /6 groups/);
    const handle = t.page.locator('.divider [role=slider]');
    await handle.focus();
    const at = Number(await handle.getAttribute('aria-valuenow'));
    await t.page.keyboard.press('ArrowRight');
    assert.ok(Number(await handle.getAttribute('aria-valuenow')) > at);
    // The line cannot be lost under the panel.
    const from = await handle.boundingBox();
    await t.page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await t.page.mouse.down();
    await t.page.mouse.move(60, 430, { steps: 6 });
    await t.page.mouse.up();
    const [line, panel] = [await handle.boundingBox(), await t.page.locator('.panel').boundingBox()];
    assert.ok(line.x + line.width / 2 >= panel.x + panel.width);
    // On a narrower window the bar wraps and stays inside.
    await t.page.setViewportSize({ width: 1000, height: 760 });
    await t.settle();
    const bar = await t.page.locator('.map-bar').boundingBox();
    assert.ok(bar.x >= 400 && bar.x + bar.width <= 1000);
    await t.shot('narrow');
  },

  /** A basemap on one side of the line, two different ones side by side, and what happens to it when a result comes. */
  async basemap(t) {
    const [streets, satellite] = [plainPng(256, [70, 90, 210]), plainPng(256, [200, 60, 50])];
    const serve = (body) => (r) => r.fulfill({ contentType: 'image/png', body, headers: { 'access-control-allow-origin': '*' } });
    await t.page.route('https://tile.openstreetmap.org/**', serve(streets));
    await t.page.route('https://tiles.maps.eox.at/**', serve(satellite));
    await t.practice(false);
    const canvas = await t.page.locator('.maplibregl-canvas').boundingBox();
    /** The colour of the map at a place on the screen, taken as an average so that one pixel cannot decide. */
    const colour = async (x, y) => {
      await t.settle();
      await t.page.waitForTimeout(400);
      const png = (await t.page.screenshot({ clip: { x: canvas.x + x, y: canvas.y + y, width: 8, height: 8 } })).toString('base64');
      return t.page.evaluate(async (data) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const c = new OffscreenCanvas(1, 1).getContext('2d');
        c.drawImage(image, 0, 0, 1, 1);
        return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
      }, png);
    };
    const red = ([r, g, b]) => r > 150 && g < 100 && b < 100;
    const blue = ([r, , b]) => b > r + 15;
    await t.page.click('#split');
    const middle = Number(await t.page.locator('.divider [role=slider]').getAttribute('aria-valuenow')) * 14.4;
    const [left, right] = [middle - 120, middle + 120];
    const picture = await colour(left, 300);
    await t.page.selectOption('#side-right', { label: 'Satellite, 2020' });
    assert.ok(red(await colour(right, 300)), 'the basemap lies bare on the right');
    assert.deepEqual(await colour(left, 300), picture, 'and the picture stays on the left');
    assert.equal(await t.page.locator('.divider .right').innerText(), 'Satellite basemap, 2020');
    assert.match(await t.page.locator('#side-right').getAttribute('data-tip'), /10 m/);
    await tipped(t, 'split with a basemap');
    await t.shot('satellite');
    // The basemap of the other side is its own.
    await t.page.selectOption('#side-left', { label: 'Street map' });
    assert.ok(blue(await colour(left, 300)) && red(await colour(right, 300)), 'two basemaps side by side');
    await t.shot('two-basemaps');
    const handle = t.page.locator('.divider [role=slider]');
    await handle.focus();
    for (let i = 0; i < 6; i++) await t.page.keyboard.press('ArrowRight');
    assert.ok(blue(await colour(right, 300)), 'the cut follows the line');
    for (let i = 0; i < 12; i++) await t.page.keyboard.press('ArrowLeft');
    assert.ok(red(await colour(left, 300)), 'both ways');
    for (let i = 0; i < 6; i++) await t.page.keyboard.press('ArrowRight');
    await t.page.selectOption('#side-left', { label: 'Satellite, 2020' });
    await t.page.selectOption('#side-right', { label: 'Street map' });
    assert.ok(red(await colour(left, 300)) && blue(await colour(right, 300)), 'and the other way round');
    // A result goes to the side without the basemap.
    await t.page.selectOption('#side-right', { label: 'Satellite, 2020' });
    await t.page.selectOption('#side-left', { index: 0 });
    await t.page.click('#next');
    await t.method('Group');
    await t.run();
    assert.match(await t.page.locator('.divider .left').innerText(), /6 groups/);
    assert.ok(red(await colour(right, 300)), 'the basemap stays');
    await t.shot('result');
    await t.page.click('.steps button:has-text("Download")');
    assert.ok(red(await colour(right, 300)), 'also on Save');
    await t.page.click('#split');
    assert.ok(!red(await colour(right, 300)), 'and it goes when the screen is joined');
  },

  /** Views and Highlight results that the user keeps, one band laid over a picture, and each of them looked at again by itself. */
  async keep(t) {
    const { page } = t;
    await t.practice(false);
    const names = () => page.locator('.layers-window li .layer-name strong').allInnerTexts();
    const name = (n) => page.locator('.layers-window .layer-name').filter({ has: page.locator(`strong:text-is("${n}")`) });
    const add = async (what) => {
      await page.click('#add-layer');
      await page.click(`.shelf button:text-is("${what}")`);
    };
    // A picture of three bands is kept, and one band goes over it in two clicks.
    const natural = await t.map();
    await page.click('#keep');
    assert.deepEqual(await names(), ['Natural colour']);
    assert.equal(await t.map(), natural);
    assert.equal(await page.locator('#kept').count(), 1);
    await page.click('#add-layer');
    await tipped(t, 'Add a layer');
    await t.shot('add');
    await page.click('.shelf button:text-is("Near-infrared")');
    assert.deepEqual(await names(), ['Near-infrared', 'Natural colour']);
    const band = await t.map();
    assert.notEqual(band, natural);
    assert.match(await page.locator('#covered').innerText(), /Near-infrared, from Layers, lies over this view/);
    await page.selectOption('.ramp-of', { index: 2 });
    assert.notEqual(await t.map(), band);
    await page.selectOption('.ramp-of', 'usual');
    assert.equal(await t.map(), band);
    await tipped(t, 'a band in Layers');
    await t.shot('band');
    // A name shows one by itself, and the others come back together.
    await page.locator('[aria-label="Strength of Near-infrared"]').fill('0.5');
    const both = await t.map();
    assert.ok(both !== band && both !== natural);
    await name('Natural colour').click();
    assert.equal(await t.map(), natural);
    await page.click('#bring-back');
    assert.equal(await t.map(), both);
    // The settings of one layer at a time are open, and a small arrow opens those of another without moving the map.
    assert.equal(await page.locator('.stack .look').count(), 1);
    await t.layer('Near-infrared');
    assert.equal(await page.locator('.stack .look').count(), 1);
    assert.equal(await t.map(), both);
    await page.locator('[aria-label="Strength of Near-infrared"]').fill('1');
    await page.click('#covered button');
    assert.equal(await t.map(), natural);
    assert.equal(await page.locator('#covered').count(), 0);
    // Another view shows at once, whatever covered the picture before.
    await name('Near-infrared').click();
    assert.equal(await t.map(), band);
    await page.click('text=Mix your own bands');
    await page.click('text=2 bands');
    assert.notEqual(await t.map(), band);
    assert.match(await page.locator('.layers-window').innerText(), /You are looking at the picture by itself/);
    await page.click('text=Suggested views');

    // A result is only a try until it is kept, and what is kept does not change with the next try.
    await page.click('#next');
    await t.method('Highlight');
    await t.run();
    assert.match(await page.locator('.trial').innerText(), /PCA component 1\s*Not kept yet/);
    assert.deepEqual(await names(), ['Near-infrared', 'Natural colour'], 'a try has no fixed place yet');
    const first = await t.map();
    await tipped(t, 'a try');
    await page.click('#keep');
    assert.equal(await page.locator('.trial').count(), 0);
    assert.deepEqual(await names(), ['PCA component 1', 'Near-infrared', 'Natural colour']);
    await page.click('#component-2');
    const second = await t.map();
    assert.notEqual(second, first);
    assert.match(await page.locator('.trial').innerText(), /PCA component 2/);
    assert.deepEqual(await names(), ['PCA component 1', 'Near-infrared', 'Natural colour']);
    await t.shot('try');
    await page.click('.trial .keep-it');
    await name('PCA component 1').click();
    assert.equal(await t.map(), first);
    assert.equal(await page.locator('#component-1').getAttribute('aria-checked'), 'true', 'the panel follows');
    // What was kept can be found again from the panel too, and is not listed twice.
    await page.click('#component-2');
    assert.equal(await t.map(), second);
    assert.equal(await page.locator('#kept').count(), 1);
    await add('3');
    assert.deepEqual((await names()).slice(0, 3), ['PCA component 3', 'PCA component 2', 'PCA component 1']);
    await page.click('text=Change settings');
    await page.click('.choice:has-text("Open water")');
    await t.run();
    await page.selectOption('#again', 'ndmi');
    await page.waitForSelector('h1:text-is("Moisture")');
    assert.match(await page.locator('.trial').innerText(), /Moisture/);
    assert.equal((await names()).length, 5);
    // The picture is one click away, below everything.
    await page.click('#picture-alone');
    assert.equal(await t.map(), natural);
    await page.click('#bring-back');
    await t.shot('all');
    await page.click('.steps button:has-text("Look")');
    // What was kept stays on the list, and a click on it leads to the step that shows it.
    assert.equal((await names()).length, 5);
    assert.match(await page.locator('.layers-window').innerText(), /Your results show in Analyse/);
    await page.click('#to-results');
    await page.waitForSelector('.trial');
    await page.click('.steps button:has-text("Look")');
    await name('PCA component 2').click();
    await page.waitForSelector('#component-2[aria-checked="true"]');
    assert.equal(await t.map(), second);
  },

  /** The list of layers stands open beside the image, gives its room back when it is hidden, and stays the way the user left it. */
  async dock(t) {
    const { page } = t;
    /** Where the image and the list are, from left to right. */
    const where = async () => {
      await t.settle();
      return page.evaluate(() => {
        const m = window.findspotMap;
        const [a, , b] = m.getSource('image').coordinates.map((c) => m.project(c));
        return { left: Math.round(a.x), right: Math.round(b.x), width: Math.round(b.x - a.x), list: document.querySelector('.layers-window')?.getBoundingClientRect().left ?? null, panel: document.querySelector('.panel').getBoundingClientRect().right };
      });
    };
    // A narrower window keeps its room for the map until there is something to list.
    await page.setViewportSize({ width: 1100, height: 860 });
    assert.equal(await page.locator('#layers, .layers-window').count(), 0, 'nothing to list without an image');
    await t.practice(false);
    assert.equal(await page.locator('.layers-window').count(), 0);
    assert.equal(await page.locator('#layers').innerText(), 'Layers');
    await page.setViewportSize({ width: 1440, height: 860 });
    await page.waitForSelector('.layers-window');
    await page.click('#whole');
    const open = await where();
    assert.ok(open.left > open.panel && open.right < open.list, `the image lies between the panel and the list: ${JSON.stringify(open)}`);
    const beside = await t.map();
    await tipped(t, 'the list from the start');
    await t.shot('open');
    // Hidden, it leaves a button in the same corner, and the image grows into the room.
    await page.click('#close-layers');
    const hidden = await where();
    assert.equal(hidden.list, null);
    assert.ok(hidden.width > open.width * 1.2, `${hidden.width} is more than ${open.width}`);
    await tipped(t, 'the hidden list');
    await t.shot('hidden');
    // It stays hidden whatever is added, and only counts.
    await page.click('#keep');
    await page.click('#next');
    await t.method('Group');
    await t.run();
    assert.equal((await where()).list, null);
    assert.match(await page.locator('#layers').innerText(), /Layers\s*2/);
    await page.click('.segments >> text=Picture');
    await page.click('#layers');
    assert.equal((await where()).width, open.width);
    assert.equal(await t.map(), beside, 'and everything is back where it was');
    // The line of a split screen cannot be lost under it.
    await page.click('#split');
    const handle = await page.locator('.divider [role=slider]').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(1300, 430, { steps: 6 });
    await page.mouse.up();
    const line = await page.locator('.divider [role=slider]').boundingBox();
    assert.ok(line.x + line.width <= open.list, 'the handle stays beside the list');
    await page.click('#split');
    // The accuracy window takes its place for a while.
    await page.click('#open-accuracy');
    assert.equal(await page.locator('.layers-window').count(), 0);
    await page.click('#close-accuracy');
    assert.deepEqual(await where(), open);
    // A place that the user went to stays where it is.
    await page.mouse.move(700, 430);
    const zoom = await page.evaluate(() => window.findspotMap.getZoom());
    await page.mouse.wheel(0, -300);
    await page.waitForFunction((z) => window.findspotMap.getZoom() > z + 0.2 && !window.findspotMap.isMoving(), zoom);
    const near = await where();
    assert.ok(near.width > open.width);
    await page.click('#close-layers');
    assert.equal((await where()).left, near.left);
  },

  /** What a beginner stumbled over: Help, a layer under another one, numbered places without their result, and names of files. */
  async stumbles(t) {
    const { page } = t;
    await page.click('button:text-is("Help")');
    assert.equal(await page.locator('.help').evaluate((d) => d.scrollTop), 0, 'Help begins at its beginning');
    // Who made it, where the code is, and how to write to them.
    const about = page.locator('.help address');
    assert.deepEqual(await about.locator('a').evaluateAll((all) => all.map((a) => a.href)), ['https://github.com/JonLim20/findspot', 'mailto:jl2695@cam.ac.uk']);
    await about.scrollIntoViewIfNeeded();
    await t.shot('about');
    await page.click('button:text-is("Got it")');
    await t.practice();
    // One view hides the other. The list says so, and one click shows both.
    const add = async (what) => {
      await page.click('#add-layer');
      await page.locator('.shelves button', { hasText: what }).last().click();
    };
    await add('Plants glow red');
    await add('Shortwave infrared 2');
    assert.equal(await page.locator('.layers-window').evaluate((d) => d.scrollTop), 0, 'the new layer can be seen');
    const covered = await t.map();
    assert.match(await page.locator('.hidden-by').innerText(), /Hidden by “Shortwave infrared 2”/);
    await t.shot('hidden');
    await page.click('.hidden-by .link');
    assert.equal(await page.locator('.hidden-by').count(), 0);
    assert.notEqual(await t.map(), covered);
    // Numbered places come and go with their result.
    await t.method('Find unusual');
    await t.run();
    await page.waitForSelector('.spot-mark');
    await page.click('.back');
    await page.click('.methods button:has-text("Unmix")');
    assert.equal(await page.locator('.spot-mark').count(), 0);
    // Each component has a file name of its own, and the panel says where the file went beside its button.
    await page.click('.back');
    await page.click('.methods button:has-text("Highlight")');
    await t.run();
    await page.click('#component-2');
    assert.equal(await page.locator('.components h2').innerText(), 'Component 2 by itself');
    await page.click('.steps button:has-text("Download")');
    assert.match((await t.download('#save-tiff')).name, /pca-component-2/);
    assert.match(await page.locator('li:has(#save-tiff)').innerText(), /In your downloads folder/);
  },

  /** Several results on one image: their order, which of them show, and what the files take over. */
  async layers(t) {
    await t.practice();
    await t.score('Plant health');
    await t.run();
    const names = () => t.page.locator('.layers-window li .layer-name strong').allInnerTexts();
    assert.deepEqual(await names(), [], 'nothing is kept yet');
    await t.page.click('#keep');
    assert.deepEqual(await names(), ['Plant health']);
    await t.page.click('.back');
    await t.method('Group');
    await t.run();
    assert.deepEqual(await names(), ['6 groups', 'Plant health']);
    const groups = await t.map();
    // The older one comes on under the groups, so nothing changes until the order does.
    const eye = (n) => t.page.locator('.layers-window li').nth(n).locator('.eye');
    await eye(1).click();
    assert.equal(await eye(1).getAttribute('aria-pressed'), 'true');
    assert.equal(await t.map(), groups);
    await t.page.click('[aria-label="Move 6 groups down"]');
    assert.deepEqual(await names(), ['Plant health', '6 groups']);
    const plants = await t.map();
    assert.notEqual(plants, groups);
    // Fading the upper one lets the lower one through.
    await t.layer('Plant health');
    await t.page.locator('.layer-fade').first().fill('0.5');
    const both = await t.map();
    assert.ok(both !== plants && both !== groups);
    await t.page.locator('.layer-fade').first().fill('1');
    assert.equal(await t.map(), plants);
    // Dragging and the arrow keys do what the arrows do.
    const rows = t.page.locator('.layers-window li');
    const [a, b] = [await rows.nth(0).locator('.grip').boundingBox(), await rows.nth(1).boundingBox()];
    await t.page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await t.page.mouse.down();
    await t.page.mouse.move(a.x + a.width / 2, b.y + b.height - 4, { steps: 8 });
    await t.page.mouse.up();
    assert.deepEqual(await names(), ['6 groups', 'Plant health']);
    await rows.nth(1).locator('.grip').focus();
    await t.page.keyboard.press('ArrowUp');
    assert.deepEqual(await names(), ['Plant health', '6 groups']);
    await tipped(t, 'Layers');
    // The prompt offers what an expert would do next, on the real results.
    await t.page.click('.layers-window .ask');
    await t.page.click('.layers-window .options button:has-text("strongest tenth")');
    assert.notEqual(await t.map(), plants);
    await t.shot('stack');
    // Back to an earlier result with one click on its name.
    await t.page.click('.layers-window .layer-name:has-text("6 groups")');
    await t.page.waitForSelector('h1:text-is("6 groups")');
    // Two results side by side.
    await t.page.click('#split');
    await t.page.selectOption('#side-left', { label: 'Plant health' });
    await t.page.selectOption('#side-right', { label: '6 groups' });
    assert.deepEqual([await t.page.locator('.divider .left').innerText(), await t.page.locator('.divider .right').innerText()], ['Plant health', '6 groups']);
    await t.shot('side-by-side');
    await t.page.click('#split');
    // The files say which result they hold, and the recipe lists them all.
    await t.page.click('.steps button:has-text("Download")');
    assert.equal(await t.page.locator('#which-result option').count(), 2);
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.all_results_from_top.length, 2);
    writeFileSync(join(shots, 'layers-saved.png'), (await t.download('#save-picture')).data);
    await t.page.click('.steps button:has-text("Analyse")');
    // What is taken off leaves a line in its place, and one click puts it back as it was.
    const grouped = await t.map();
    await t.page.click('[aria-label="Remove 6 groups"]');
    await t.page.waitForSelector('h1:text-is("Group")');
    assert.deepEqual(await names(), ['Plant health']);
    assert.match(await t.page.locator('.stack .was').innerText(), /Removed “6 groups”/);
    await tipped(t, 'a layer that was removed');
    await t.shot('removed');
    await t.page.click('#put-back');
    await t.page.waitForSelector('h1:text-is("6 groups")');
    assert.deepEqual(await names(), ['Plant health', '6 groups']);
    assert.equal(await t.map(), grouped);
    await t.page.click('[aria-label="Remove 6 groups"]');
    await t.page.click('.back');
    await t.page.waitForSelector('.methods');
    assert.deepEqual(await names(), ['Plant health']);
    // A run with other settings gets a row of its own, and the first one stays as it was.
    await t.method('Group');
    await t.run();
    await t.page.selectOption('#again', '4');
    await t.page.waitForSelector('h1:text-is("4 groups")');
    assert.deepEqual(await names(), ['4 groups', '6 groups', 'Plant health']);
    await t.page.click('.layers-window .layer-name:has-text("6 groups")');
    await t.page.waitForSelector('h1:text-is("6 groups")');
    assert.equal(await t.page.locator('#again').inputValue(), '6', 'the panel is about this one');
  },

  /** A box, corrections, one click with three sizes, and the files that come out. */
  async hillshade(t) {
    const { page } = t;
    await t.practice(false);
    const plain = await t.map();
    const untouched = (await page.screenshot({ clip: MIDDLE })).toString('base64');
    await page.locator('#fade').fill('0');
    const bare = await t.map();
    await page.locator('#fade').fill('1');
    // Without an answer from the archive, the layer says so and offers to try again.
    await page.click('#look-hillshade');
    await page.waitForSelector('.look [role=alert]');
    assert.equal(await t.map(), plain);
    await tipped(t, 'A hillshade without heights');
    const asked = await hillyArchive(page);
    await page.click('.look .link');
    await page.waitForSelector('.light');
    assert.ok(asked.some((n) => /^6-50-29/.test(n)), 'it asks for finer heights first');
    assert.match(await page.locator('.stack li').innerText(), /Hillshade\s*Satellite heights, every 30 m/);
    // The map changes its credits when it draws the next frame.
    await page.waitForFunction(() => /Heights: Mapterhorn/.test(document.querySelector('.maplibregl-ctrl-attrib').textContent));
    assert.equal(await page.locator('#look-hillshade').count(), 0, 'one is enough');
    const lit = await t.map();
    assert.notEqual(lit, plain);
    await tipped(t, 'A hillshade');
    await t.shot('usual');
    // It belongs to the picture, and fades to the map together with it.
    await page.locator('#fade').fill('0');
    assert.equal(await t.map(), bare, 'nothing of it is left on the bare map');
    await page.locator('#fade').fill('1');
    assert.equal(await t.map(), lit);
    // Light, steepness and strength each change the picture, and going back brings the same picture back.
    await page.selectOption('.light', '90');
    assert.notEqual(await t.map(), lit);
    await page.selectOption('.light', '315');
    await page.locator('.lift input').fill('0.9');
    assert.notEqual(await t.map(), lit);
    await page.locator('.lift input').dblclick();
    assert.match(await page.locator('.lift').innerText(), /suggested/);
    assert.equal(await t.map(), lit);
    // Every way of blending looks different, and at no strength at all the picture is as it was.
    const fade = page.locator('.layer-fade').first();
    const ways = await page.locator('.blend option').evaluateAll((all) => all.map((o) => o.value));
    const looks = new Set();
    for (const way of ways) {
      await page.locator('.blend').first().selectOption(way);
      looks.add(await t.map());
    }
    assert.equal(looks.size, 14);
    await page.locator('.blend').first().selectOption('hard-light');
    assert.equal(await t.map(), lit);
    await fade.fill('0');
    const [, apart] = await t.shades(untouched);
    assert.ok(apart < 1, `blending changes the colours of the picture by ${apart}`);
    await fade.fill('0.6');
    await page.click('.layers-window .ask');
    assert.equal(await page.locator('.blend-kinds li').count(), 14);
    await page.click('.layers-window summary:has-text("in pictures")');
    await tipped(t, 'How should layers blend?');
    await t.shot('ways');
    await page.click('.layers-window .ask');
    // A copy lies right above and is lit from elsewhere, while the first one stays as it was.
    const names = () => page.locator('.layers-window li .layer-name strong').allInnerTexts();
    await page.click('[aria-label="Copy Hillshade"]');
    assert.deepEqual(await names(), ['Hillshade, copy', 'Hillshade']);
    await page.locator('.light').selectOption('45');
    await t.layer('Hillshade');
    assert.equal(await page.locator('.light').inputValue(), '315');
    await t.layer('Hillshade, copy');
    assert.equal(await page.locator('.light').inputValue(), '45');
    await page.click('[aria-label="Show Hillshade, copy"]');
    assert.equal(await t.map(), lit);
    // A copy of the picture differs from the picture nowhere, until one of them shows another view.
    await page.click('[aria-label="Show Hillshade"]');
    await page.click('#copy-picture');
    assert.deepEqual(await names(), ['Hillshade, copy', 'Hillshade', 'Natural colour, copy']);
    await page.selectOption('[aria-label="How Natural colour, copy blends"]', 'difference');
    await page.locator('[aria-label="Strength of Natural colour, copy"]').fill('1');
    const [dark] = await t.shades();
    assert.ok(dark < 2, `the same picture twice leaves ${dark}`);
    await page.selectOption('.other-view', { label: 'Plants glow red' });
    assert.deepEqual((await names()).at(-1), 'Plants glow red');
    const [bright] = await t.shades();
    assert.ok(bright > 15, `two views differ by ${bright}`);
    // Holding P shows the picture and nothing else.
    await page.keyboard.down('p');
    assert.equal(await t.map(), plain);
    await page.keyboard.up('p');
    // Results join the same stack, and the saved files say how everything was laid together.
    await page.click('#next');
    await t.method('Group');
    await t.run();
    assert.deepEqual(await names(), ['6 groups', 'Hillshade, copy', 'Hillshade', 'Plants glow red']);
    await page.click('[aria-label="Show Plants glow red"]');
    await page.click('[aria-label="Show Hillshade"]');
    await page.click('[aria-label="Move 6 groups down"]');
    await page.click('[aria-label="Move 6 groups down"]');
    await page.click('.layers-window .ask:has-text("blend")');
    await page.click('.layers-window .options button:has-text("Tint the picture")');
    await page.click('.layers-window .ask:has-text("blend")');
    await t.shot('tinted');
    await page.click('#split');
    await page.selectOption('#side-left', { label: 'Hillshade' });
    assert.equal(await page.locator('.divider .left').innerText(), 'Hillshade');
    await t.shot('beside');
    await page.click('#split');
    await page.click('.steps button:has-text("Download")');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.deepEqual(
      recipe.layers_from_top.map((l) => [l.layer, l.on_the_map, l.blend, l.strength]),
      [['Hillshade, copy', false, 'Hard light', 0.6], ['Hillshade', true, 'Hard light', 0.6], ['6 groups', true, 'Colour', 1], ['Plants glow red', false, 'Difference', 1]],
    );
    assert.match(recipe.layers_from_top[1].heights_from, /Mapterhorn/);
    writeFileSync(join(shots, 'hillshade-saved.png'), (await t.download('#save-picture')).data);
    // It is gone as soon as nobody wants it, and one click brings it back.
    await page.click('.steps button:has-text("Look")');
    for (const n of ['Hillshade, copy', 'Hillshade', 'Plants glow red']) await page.click(`[aria-label="Remove ${n}"]`);
    assert.equal(await t.map(), plain);
    const before = asked.length;
    await page.click('#look-hillshade');
    await page.waitForSelector('.light');
    assert.equal(asked.length, before, 'heights are read once for each image');
  },

  /** Steepness in degrees, from the same heights as the hillshade and in its place. */
  async slope(t) {
    const { page } = t;
    await t.practice(false);
    const plain = await t.map();
    const asked = await hillyArchive(page);
    await page.click('#look-slope');
    await page.waitForSelector('.slope-colours');
    const names = () => page.locator('.layers-window li .layer-name strong').allInnerTexts();
    const look = () => page.evaluate(() => ['.blend', '.layer-fade', '.shows'].map((q) => document.querySelector(`.look ${q}`).value));
    const key = async () => Number((await page.locator('.slope-key').innerText()).match(/([\d.]+)° or steeper/)[1]);
    assert.deepEqual(await names(), ['Slope map']);
    assert.deepEqual(await look(), ['multiply', '0.7', 'slope']);
    const steep = await t.map();
    assert.notEqual(steep, plain);
    await tipped(t, 'A slope map');
    await t.shot('usual');
    // The steepest sides of these hills rise 25 m times pi / 32 on every 18.6 m, which is 7.5 degrees.
    const usual = await key();
    assert.ok(usual >= 6 && usual <= 8, `the darkest colour begins at ${usual} degrees`);
    const read = [];
    for (let x = 700; x < 980; x += 5) {
      await page.mouse.move(x, 440);
      read.push(Number((await page.locator('.under-pointer').innerText()).match(/^Slope about (\d+)°$/)[1]));
    }
    assert.ok(Math.min(...read) <= 2 && Math.max(...read) >= 4 && Math.max(...read) <= 8, `the pointer reads ${read}`);
    // Colours and the limit change the picture, and the key follows.
    await page.selectOption('.slope-colours', 'warm');
    assert.notEqual(await t.map(), steep);
    await page.selectOption('.slope-colours', 'grey');
    await page.locator('.steepest input').fill('0.9');
    assert.ok((await key()) > 40);
    const pale = await t.map();
    assert.notEqual(pale, steep);
    await page.locator('.steepest input').dblclick();
    assert.equal(await key(), usual);
    assert.equal(await t.map(), steep);
    // One menu puts a hillshade in its place, and brings it back as it was.
    const before = asked.length;
    await page.selectOption('.shows', 'hillshade');
    assert.deepEqual(await names(), ['Hillshade']);
    assert.deepEqual(await look(), ['hard-light', '0.6', 'hillshade']);
    const lit = await t.map();
    assert.notEqual(lit, steep);
    await page.selectOption('.shows', 'slope');
    assert.equal(await t.map(), steep);
    // Both fit together, from heights that were read once.
    await page.click('#add-layer');
    assert.equal(await page.locator('#add-slope').count(), 0, 'one is enough');
    await page.click('#add-hillshade');
    assert.deepEqual(await names(), ['Hillshade', 'Slope map']);
    assert.equal(await page.locator('#look-hillshade, #look-slope').count(), 0);
    assert.equal(asked.length, before, 'heights are read once for each image');
    await page.click('.ask:has-text("read a slope map")');
    await tipped(t, 'How do I read a slope map?');
    const [seen, edge] = await page.evaluate(() => ['.layers-window .answer', '.layers-window'].map((q) => document.querySelector(q).getBoundingClientRect()));
    assert.ok(seen.top < edge.top + 120, 'the answer comes into view');
    await t.shot('read');
    await page.click('.ask:has-text("read a slope map")');
    await page.click('[aria-label="Show Slope map"]');
    assert.equal(await t.map(), lit);
    await page.click('[aria-label="Show Slope map"]');
    // Side by side, and then by itself, where its colours match its key.
    await page.click('#split');
    await page.selectOption('#side-left', { label: 'Slope map' });
    await page.selectOption('#side-right', { label: 'Hillshade' });
    assert.deepEqual([await page.locator('.divider .left').innerText(), await page.locator('.divider .right').innerText()], ['Slope map', 'Hillshade']);
    await t.shot('beside');
    await page.click('#split');
    await page.click('[aria-label="Remove Hillshade"]');
    await page.click('.layers-window .ask:has-text("blend")');
    await page.click('.layers-window .options button:has-text("by itself")');
    await t.layer('Slope map');
    assert.deepEqual(await look(), ['normal', '1', 'slope']);
    await page.click('.layers-window .ask:has-text("blend")');
    await t.shot('alone');
    await page.click('.steps button:has-text("Download")');
    const [saved] = JSON.parse((await t.download('#save-recipe')).data).layers_from_top;
    assert.deepEqual([saved.layer, saved.blend, saved.strength, saved.darkest_from_degrees], ['Slope map', 'Normal', 1, usual]);
    assert.match(saved.heights_from, /Mapterhorn/);
    writeFileSync(join(shots, 'slope-saved.png'), (await t.download('#save-picture')).data);
  },

  /** Heights of trees from an open map, as a layer of their own. */
  async trees(t) {
    const { page } = t;
    await t.practice(false);
    const plain = await t.map();
    const archive = await cooperative(page, 'meta-chm-v2', woods);
    archive.answers = 'fails';
    await page.click('#look-trees');
    await page.waitForSelector('.look [role=alert]');
    assert.match(await page.locator('.look [role=alert]').innerText(), /The archive of tree heights did not answer/);
    archive.answers = 'works';
    await page.click('.look [role=alert] button');
    await page.waitForSelector('.tree-key');
    const names = () => page.locator('.layers-window li .layer-name strong').allInnerTexts();
    assert.deepEqual(await names(), ['Tree heights']);
    assert.equal(await page.locator('#look-trees').count(), 0, 'one is enough');
    const green = await t.map();
    assert.notEqual(green, plain);
    await tipped(t, 'Tree heights');
    await t.shot('usual');
    const read = new Set();
    for (let x = 700; x < 980; x += 5) {
      await page.mouse.move(x, 440);
      read.add(await page.locator('.under-pointer').innerText());
    }
    assert.ok(read.has('Trees about 20 m tall') && read.has('No trees, or no data'), [...read].join());
    await page.waitForFunction(() => /Tree heights: Meta and WRI, imagery © 2016 Vantor/.test(document.querySelector('.maplibregl-ctrl-attrib').textContent));
    // Colours and the limit change the picture, and the key follows.
    const key = async () => Number((await page.locator('.tree-key').innerText()).match(/(\d+) m or taller/)[1]);
    const usual = await key();
    await page.selectOption('.tree-colours', 'bright');
    assert.notEqual(await t.map(), green);
    await page.selectOption('.tree-colours', 'green');
    await page.locator('.steepest input').fill('0.9');
    assert.ok((await key()) > 50);
    assert.notEqual(await t.map(), green);
    await page.locator('.steepest input').dblclick();
    assert.equal(await key(), usual);
    assert.equal(await t.map(), green);
    await page.click('.ask:has-text("What can tree heights tell me?")');
    await tipped(t, 'What can tree heights tell me?');
    await t.shot('told');
    await page.click('.ask:has-text("What can tree heights tell me?")');
    // Where the heights come from is in plain sight, and how they were made is one click away, also for users who switched the questions off.
    const source = page.locator('.trees-source');
    assert.match(await source.locator('> p').innerText(), /^Source: Canopy Height Maps, version 2, by Meta and the World Resources Institute\./);
    await source.locator('summary').click();
    const method = await source.locator('.more-body').innerText();
    for (const part of [/The pictures\..*Vantor/, /The model\..*laser scans/, /How far off they are\. 3 m on average/, /averaged to one every 3\.3 m\. Findspot corrects nothing/, /To cite the data: Meta and World Resources Institute.*Accessed \d+ \w+ \d{4}\. Free to use/, /Brandt and others,? \(?2026/, /Tolan and others,? \(?2024/]) assert.match(method, part);
    const links = await source.locator('a').evaluateAll((all) => all.map((a) => a.href));
    assert.ok(links.includes('https://registry.opendata.aws/dataforgood-fb-forestsv2/') && links.includes('https://creativecommons.org/licenses/by/4.0/') && links.includes('https://arxiv.org/abs/2603.06382'), links.join());
    await tipped(t, 'How these heights were made');
    assert.equal(await source.evaluate((e) => e.scrollWidth - e.clientWidth), 0, 'the method fits in its layer');
    await source.locator('summary').scrollIntoViewIfNeeded();
    await t.shot('method');
    await source.locator('summary').click();
    // It blends with the picture, and stands on a side of the split screen, like every other layer.
    await page.click('.layers-window .ask:has-text("blend")');
    await page.click('.layers-window .options button:has-text("Tint the picture with the trees")');
    await page.click('.layers-window .ask:has-text("blend")');
    assert.notEqual(await t.map(), green);
    await t.shot('tinted');
    await page.click('#split');
    await page.selectOption('#side-left', { label: 'Tree heights' });
    assert.equal(await page.locator('.divider .left').innerText(), 'Tree heights');
    await page.click('#split');
    await page.click('.steps button:has-text("Download")');
    const [saved] = JSON.parse((await t.download('#save-recipe')).data).layers_from_top;
    assert.deepEqual([saved.layer, saved.blend, saved.strength, saved.darkest_from_m], ['Tree heights', 'Colour', 1, usual]);
    assert.match(saved.credit, /^Meta and World Resources Institute \(WRI\) - 2026\. Version 2 High Resolution Canopy Height Maps \(CHMv2\)\. Source imagery for CHM © 2016 Vantor\. Accessed \d+ \w+ \d{4}$/);
    writeFileSync(join(shots, 'trees-saved.png'), (await t.download('#save-picture')).data);
    // They are read once for each image, and a place that the archive does not cover is said to have none.
    const before = archive.asked.size;
    await page.click('.steps button:has-text("Look")');
    await page.click('[aria-label="Remove Tree heights"]');
    assert.equal(await t.map(), plain);
    await page.click('#look-trees');
    await page.waitForSelector('.tree-key');
    assert.equal(archive.asked.size, before);
    archive.answers = 'nothing';
    await t.drop({ 'sea.tif': tiff({ width: 200, height: 200, pixels: new Uint16Array(200 * 200 * 4).map((_, i) => 300 + (i % 97)), left: 500000, top: 900000, size: 10, epsg: 32648 }) });
    await page.click('text=Yes, open it');
    await page.waitForSelector('text=Take a look around');
    if (!(await names()).includes('Tree heights')) await page.click('#look-trees');
    await page.waitForSelector('.layers-window >> text=No data here');
    assert.equal(await source.count(), 1, 'an empty answer has a source too');
    await t.shot('none');
  },

  /** Field boundaries: an archive that first does not answer, other years, their use as a study area, and who traced them. */
  async fields(t) {
    const { page } = t;
    await t.practice(false);
    const plain = await t.map();
    const archive = await farmArchive(page);
    const state = () => page.locator('#fields-state').innerText();
    const ready = (pattern) => page.waitForFunction((x) => new RegExp(x).test(document.querySelector('#fields-state')?.textContent ?? ''), pattern);
    archive.answers = 'fails';
    await page.click('#look-fields');
    await page.waitForSelector('#fields [role=alert]');
    assert.match(await page.locator('#fields [role=alert]').innerText(), /The archive of field boundaries did not answer/);
    assert.equal(await state(), 'Not read');
    archive.answers = 'works';
    await page.click('#fields [role=alert] button');
    await ready('81 fields, traced by a model');
    assert.equal(await page.locator('#fields strong').first().innerText(), 'Field boundaries, 2025');
    assert.match(await page.locator('#fields').innerText(), /Your image is from 2026\. Fields may have been joined/);
    assert.equal(await page.locator('#look-fields').count(), 0, 'one is enough');
    assert.equal(await page.locator('#more-files').count(), 0, 'they are no file of the user');
    const now = await t.map();
    assert.notEqual(now, plain);
    await page.waitForFunction(() => /Fields: Fields of The World, CC BY 4\.0/.test(document.querySelector('.maplibregl-ctrl-attrib').textContent));
    await tipped(t, 'Field boundaries');
    await t.shot('usual');
    await t.clickMap(0.5, 0.95);
    await page.mouse.move(...(await t.onScreen(0.5, 0.5)));
    assert.match(await page.locator('.under-pointer').innerText(), /Field of 42 ha/);
    // Their look is that of any other shapes, and they can carry their size.
    await page.click('#fields .layer-name');
    await tipped(t, 'The look of field boundaries');
    assert.deepEqual(await page.locator('#fields .look select option').allInnerTexts(), ['None', 'Names', 'Size in hectares', 'Certainty, 0 to 100']);
    await page.selectOption('#fields .look select', 'column Size in hectares');
    await page.locator('#fields input[aria-label^="Line width"]').fill('4');
    assert.notEqual(await t.map(), now);
    await t.shot('labels');
    await page.click('#fields .look >> text=Put the usual look back');
    assert.equal(await t.map(), now);
    await page.click('#fields .layer-name');
    // Who traced them is in plain sight, and how is one click away, also for users who switched the questions off.
    const source = page.locator('.about-fields');
    assert.match(await source.locator('> p').innerText(), /^Source: Fields of The World, 2nd edition, with Taylor Geospatial\. Traced by a model, not surveyed\./);
    await source.locator('summary').click();
    const method = await source.locator('.more-body').innerText();
    for (const part of [/The pictures\. Sentinel-2/, /The model\./, /What was left out\..*0\.09 ha/, /Certainty is the average chance/, /Do not compare years\./, /To cite the data: Fields of The World.* 2025\. CC BY 4\.0\. Accessed \d+ \w+ \d{4}\. Free to use/, /Kerner and others,? \(?2024/]) assert.match(method, part);
    const links = await source.locator('a').evaluateAll((all) => all.map((a) => a.href));
    assert.ok(links.includes('https://source.coop/ftw/global-data-2e') && links.includes('https://creativecommons.org/licenses/by/4.0/') && links.includes('https://arxiv.org/abs/2409.16252'), links.join());
    await tipped(t, 'How these fields were traced');
    assert.equal(await source.evaluate((e) => e.scrollWidth - e.clientWidth), 0, 'the method fits in its layer');
    await source.locator('summary').scrollIntoViewIfNeeded();
    await t.shot('method');
    await source.locator('summary').click();
    await page.click('.ask:has-text("What can field boundaries tell me?")');
    await tipped(t, 'What can field boundaries tell me?');
    await t.shot('told');
    await page.click('.ask:has-text("What can field boundaries tell me?")');
    // Another year, and one with none. What was read is not asked for again.
    await page.selectOption('#field-year', '2020');
    await ready('^16 fields');
    assert.notEqual(await t.map(), now);
    await page.selectOption('#field-year', '2017');
    await ready('None here');
    assert.match(await page.locator('#fields').innerText(), /traced no fields here in 2017\. That does not prove that there were none/);
    assert.equal(await page.locator('#only-fields').count(), 0);
    await page.selectOption('#field-year', '2025');
    await ready('^81 fields');
    assert.equal(await t.map(), now);
    // The methods can stay inside the fields.
    await page.click('#only-fields');
    assert.equal(await page.locator('#only-fields').innerText(), 'Your study area');
    await page.click('#next');
    await t.score('Plants');
    assert.match(await t.panel(), /Only inside “Field boundaries, 2025”/);
    await t.run();
    await t.shot('inside');
    await page.click('.steps button:has-text("Download")');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    const [saved] = recipe.own_layers;
    assert.deepEqual([saved.name, saved.contents, saved.year, saved.whole_image, saved.source], ['Field boundaries, 2025', '81 areas', 2025, true, 'https://source.coop/ftw/global-data-2e']);
    assert.match(saved.credit, /^Fields of The World and Taylor Geospatial.*2025\. CC BY 4\.0\. Accessed/);
    const map = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
    const [scores] = await map.readRasters();
    const share = scores.filter((v) => v === v && v > -9000).length / scores.length;
    assert.ok(share > 0.5 && share < 0.92, `${share} of the image lies in a field`);
    writeFileSync(join(shots, 'fields-saved.png'), (await t.download('#save-picture')).data);
    // A model traced them, so they are no ground truth, and they lie below the user's own files.
    await page.click('.steps button:has-text("Look")');
    await t.drop({ 'survey.kml': KML });
    await page.waitForSelector('.own-layers li:has-text("survey")');
    assert.deepEqual(await page.locator('.own-layers .layer-name strong').allInnerTexts(), ['survey', 'Field boundaries, 2025']);
    const order = await page.evaluate(() => window.findspotMap.getStyle().layers.filter((l) => /^own \d+ (line|label)$/.test(l.id)).map((l) => l.id));
    assert.deepEqual(order.map((id) => id.split(' ')[2]), ['line', 'line', 'label', 'label']);
    const [first] = await page.evaluate(() => window.findspotMap.queryRenderedFeatures().filter((f) => /^Field of/.test(f.properties.name ?? '') && / line$/.test(f.layer.id)).map((f) => f.layer.id));
    assert.equal(order[0], first);
    // Of a very large image only a part is read, and the user can say which.
    await page.click('#only-fields');
    await t.drop({ 'wide.tif': tiff({ width: 640, height: 640, pixels: new Uint16Array(640 * 640 * 4).map((_, i) => 300 + (i % 97)), left: 340000, top: 1490000, size: 120, epsg: 32648 }) });
    await page.click('text=Yes, open it');
    await page.waitForSelector('text=Take a look around');
    await page.waitForSelector('#fields-part');
    assert.match(await page.locator('#fields-part').innerText(), /^Your image is large, so these are the fields of 38 by 38 km of it\./);
    const before = await state();
    await page.evaluate(() => window.findspotMap.jumpTo({ center: [103.86, 13.42], zoom: 12 }));
    await page.click('#fields-part button');
    await ready('^81 fields');
    assert.notEqual(before, await state());
    await t.shot('part');
    await page.click('[aria-label="Remove Field boundaries, 2025"]');
    assert.equal(await page.locator('#fields').count(), 0);
    assert.equal(await page.locator('#look-fields').count(), 1);
  },

  /** The three ways in which Teach can look at texture, from one set of examples. */
  async texture(t) {
    const { page } = t;
    await t.practice();
    await t.method('Teach');
    await openLand(t);
    await page.click('.ask:has-text("How does it see texture?")');
    await tipped(t, 'How does it see texture?');
    assert.match(await page.locator('.answer').innerText(), /Snippets are cut from your image[\s\S]*Rolf and others,? \(?2021/);
    assert.equal(await page.locator('.answer .options .on').innerText().then((x) => x.split('\n')[0]), 'Snippets of your image');
    await page.locator('.answer .picture').scrollIntoViewIfNeeded();
    await t.shot('asked');
    const maps = {};
    for (const [way, label] of [['snippets', 'Snippets of your image'], ['rough', 'Rough and even'], ['off', 'None']]) {
      if (!(await page.locator('.answer').count())) await page.click('.ask:has-text("How does it see texture?")');
      await page.click(`.answer .options button:has(strong:text-is("${label}"))`);
      await page.click('.ask:has-text("How does it see texture?")');
      if (way === 'snippets') {
        await page.click('#section-fine > summary');
        assert.equal(await page.locator('[aria-label="Texture"] [aria-checked=true] .choice-name').innerText(), 'Snippets');
        await tipped(t, 'Teach, fine settings');
        await page.evaluate(() => document.querySelector('[aria-label="Texture"]').scrollIntoView({ block: 'center' }));
        await t.shot('choice');
        await page.click('#section-papers > summary');
        assert.match(await page.locator('#section-papers').innerText(), /random convolutional features, a method also known as MOSAIKS/);
      }
      const began = Date.now();
      await t.run();
      const text = await t.panel();
      const [, right] = text.match(/it got (\d+) of 24 right/);
      console.log(`        ${way}: ${right} of 24 right, ${((Date.now() - began) / 1000).toFixed(1)} s`);
      assert.ok(right >= 17, `${way}: only ${right} of 24 right`);
      const relied = Object.keys(JSON.parse(await page.evaluate(() => JSON.stringify([...document.querySelectorAll('.relied li, .bars li')].map((e) => e.textContent)))));
      maps[way] = { map: await t.map(), relied: relied.length };
      if (way === 'snippets') {
        assert.match(text, /It relied most on [^.]*snippets of the image/i);
        assert.match(text, /Rolf and others/);
        await t.shot('result');
      }
      await page.click('.steps button:has-text("Download")');
      assert.equal(JSON.parse((await t.download('#save-recipe')).data).result.settings.texture, way);
      await page.click('.steps button:has-text("Analyse")');
      await page.click('text=Add examples');
    }
    assert.equal(new Set(Object.values(maps).map((x) => x.map)).size, 3, 'each way gives a map of its own');
    // The same image and examples give the same map again.
    await page.click('.ask:has-text("How does it see texture?")');
    await page.click('.answer .options button:has(strong:text-is("Snippets of your image"))');
    await t.run();
    assert.equal(await t.map(), maps.snippets.map);
  },

  /** Teach with 64 more numbers for each pixel, from an archive that first does not answer. */
  async fingerprints(t) {
    const { page } = t;
    const file = await madeUpPrints();
    const archive = await cooperative(page, 'aef', () => file);
    await t.practice();
    await t.method('Teach');
    await openLand(t);
    const size = page.locator('#fingerprint-size');
    assert.equal(await size.count(), 0, 'nothing is looked up before it is wanted');
    await page.click('.ask:has-text("What are satellite fingerprints?")');
    await tipped(t, 'What are satellite fingerprints?');
    await t.shot('asked');
    await page.click('.options button:has-text("Use them")');
    await page.click('.ask:has-text("What are satellite fingerprints?")');
    await page.waitForFunction(() => /About \d+ MB to download/.test(document.querySelector('#fingerprint-size')?.textContent ?? ''));
    assert.equal(archive.asked.size, 0, 'the size is known before anything is read');
    assert.equal(await page.locator('#fingerprint-year').inputValue(), '2025');
    assert.match(await t.panel(), /Your image is from 2026, and the newest fingerprints are of 2025/);
    await tipped(t, 'Teach with fingerprints');
    assert.match(await page.locator('#texture-spare').textContent(), /texture made no difference/);
    archive.answers = 'fails';
    await page.click('#run');
    await page.waitForSelector('.problem >> text=The archive of satellite fingerprints did not answer');
    await t.shot('no-answer');
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.working').count(), 0, 'no part of the download goes on by itself');
    assert.match(t.errors.join(), /^\w+: The archive of satellite fingerprints did not answer/);
    t.errors.length = 0;
    archive.answers = 'works';
    await t.run();
    assert.equal(await page.locator('.problem').count(), 0);
    assert.deepEqual([...archive.asked].map((x) => x.replace(/x\w{16}-/, 'x-')), ['v1/annual/2025/48N/x-0000000000-0000000000.tiff']);
    const text = await t.panel();
    assert.match(text, /Random forest classification with AlphaEarth embeddings/);
    const [, right] = text.match(/it got (\d+) of 24 right/);
    assert.ok(right >= 18, `only ${right} of 24 right`);
    await page.waitForFunction(() => /Fingerprints: AlphaEarth Foundations, Google and Google DeepMind/.test(document.querySelector('.maplibregl-ctrl-attrib').textContent));
    await tipped(t, 'A map made with fingerprints');
    await t.shot('result');
    // Another way to learn takes the fingerprints that are here already.
    archive.answers = 'fails';
    await page.click('text=Add examples');
    assert.match(await size.innerText(), /^Downloaded already\./);
    await page.click('.choice:has-text("Support vector machine"), button:has-text("Support vector machine")');
    await t.run();
    assert.match(await t.panel(), /Support vector machine[\s\S]*with AlphaEarth embeddings/);
    // Without them it is a map of its own.
    await page.click('text=Add examples');
    await page.click('#fingerprints');
    await t.run();
    assert.doesNotMatch(await t.panel(), /AlphaEarth/);
    assert.deepEqual(await page.locator('.stack .layer-name strong').allInnerTexts(), ['Land cover, support vector machine', 'Land cover, support vector machine, with fingerprints', 'Land cover, random forest, with fingerprints']);
    await page.click('.layer-name:has-text("Land cover, random forest, with fingerprints")');
    await page.click('.steps button:has-text("Download")');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.settings.fingerprints, 2025);
    assert.equal(recipe.result.credit, 'The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind');
    // Ground without a fingerprint is left blank.
    const map = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
    const [labels] = await map.readRasters();
    const blank = labels.reduce((n, v, i) => n + (v === 0 && i % map.getWidth() < 40 ? 1 : 0), 0);
    assert.equal(blank, 40 * map.getHeight());
    assert.ok(labels.filter((v) => v === 0).length < blank * 1.01);
    writeFileSync(join(shots, 'fingerprints-saved.png'), (await t.download('#save-picture')).data);
  },

  async outline(t) {
    await t.practice();
    await t.method('Outline');
    await tipped(t, 'Outline, before');
    await t.shot('explain');
    await t.page.click('#run');
    await t.page.waitForSelector('#trace', { timeout: 120_000 });
    await t.idle();
    await t.dragImage([0.455, 0.575], [0.665, 0.77]);
    await t.traced(1);
    await t.shot('box');
    // The moat of Angkor Wat is about 1.5 by 1.3 km along its outer edge.
    const whole = await t.hectares(0);
    assert.ok(whole > 160 && whole < 220, `the moat and what it encloses came to ${whole} ha`);
    // A click inside takes ground away, and a click can be undone.
    await t.clickImage(0.555, 0.645);
    await t.page.waitForSelector('.click-mark.less');
    await t.traced(1);
    const less = await t.hectares(0);
    assert.ok(less < whole * 0.7, `${less} ha were left of ${whole}`);
    await t.shot('less');
    await t.page.keyboard.press('Control+z');
    assert.equal(await t.hectares(0), whole);
    // Ground outside is added.
    await t.clickImage(0.44, 0.648);
    await t.page.waitForSelector('.click-mark.more');
    await t.traced(1);
    const more = await t.hectares(0);
    assert.ok(more > whole && more < whole * 1.3, `${whole} ha grew to ${more}`);
    await t.shot('more');
    await t.page.click('.banner >> text=Undo');
    assert.equal(await t.hectares(0), whole);
    await t.page.fill('.outlined input', 'Angkor Wat, outer edge of the moat');
    // One click far away starts another feature, and offers three sizes.
    await t.clickImage(0.12, 0.45);
    await t.traced(2);
    assert.equal(await t.page.locator('.outlined input').nth(1).inputValue(), 'Feature 2');
    assert.equal(await t.page.locator('.outlined .choice').count(), 3);
    const middling = await t.hectares(1);
    await t.shot('click');
    await t.page.click('.outlined .choice >> nth=2');
    assert.ok((await t.hectares(1)) > middling);
    await t.shot('large');
    await tipped(t, 'Outline, result');
    await answered(t, 'Outline, result');
    // Holding the space bar moves the map and draws nothing.
    const middle = () => t.page.evaluate(() => window.findspotMap.getCenter().toArray());
    const before = await middle();
    await t.page.locator('.maplibregl-canvas').focus();
    await t.page.keyboard.down(' ');
    await t.dragImage([0.6, 0.5], [0.5, 0.5]);
    await t.page.keyboard.up(' ');
    await t.settle();
    assert.notDeepEqual(await middle(), before);
    await t.traced(2);
    await t.page.click('text=Next: download');
    await t.shot('save');
    const { features } = JSON.parse((await t.download('#save-outlines')).data);
    assert.equal(features.length, 2);
    assert.equal(features[0].properties.name, 'Angkor Wat, outer edge of the moat');
    assert.ok(Math.abs(features[0].properties.area_m2 / 1e4 - whole) < 1);
    assert.match(features[0].properties.image, /Sentinel-2.*2 January 2026/);
    const lngs = features[0].geometry.coordinates.flat(Infinity).filter((_, i) => i % 2 === 0);
    assert.ok(Math.min(...lngs) > 103.84 && Math.max(...lngs) < 103.89, 'the outline lies on Angkor Wat');
    const tif = await t.download('#save-tiff');
    const image = await (await fromArrayBuffer(tif.buffer)).getImage();
    const [numbers] = await image.readRasters();
    for (const n of [1, 2]) assert.ok(numbers.includes(n), `feature ${n} is in the GeoTIFF`);
    assert.ok((await t.download('#save-picture')).data.length > 100_000);
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.figures.outlines.length, 2);
    assert.equal(recipe.result.figures.outlines[0].box_in_pixels.length, 4);
    // The model sees the picture as it is on the map, so another band or other colours are read afresh.
    await t.page.click('.steps >> text=Look');
    await t.page.click('text=Mix your own bands');
    await t.page.click('text=1 band');
    await t.page.selectOption('#mix-0', 'nir');
    await t.page.click('.steps >> text=Analyse');
    await t.zoomTo(0.55, 0.67, 0);
    await t.page.click('#trace');
    await t.dragImage([0.455, 0.575], [0.665, 0.77]);
    await t.page.waitForSelector('.banner >> text=Reading this part of the picture');
    await t.traced(3);
    const infrared = await t.hectares(2);
    assert.ok(infrared > 160 && infrared < 220, `in near-infrared the moat and what it encloses came to ${infrared} ha`);
    await t.shot('one-band');
    await t.page.click('text=Next: download');
    const third = JSON.parse((await t.download('#save-outlines')).data).features[2];
    assert.equal(third.properties.traced_on, 'Near-infrared only');
  },

  /** Outline, Find alike and Find by name look at the map as it is shown. What they look at is named, and saved with what they find. */
  async reads(t) {
    const { page } = t;
    const reads = () => page.locator('#reads p >> nth=0').innerText();
    /** The mean colour of the example that Find alike cuts from its picture. It is drawn a moment after a change, so this waits until it is no longer what it was. */
    const cutout = async (before = [0, 0, 0]) => {
      const drawn = await page.waitForFunction((old) => {
        const c = document.querySelector('.examples canvas');
        const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        const mean = [0, 1, 2].map((k) => data.filter((_, i) => i % 4 === k).reduce((a, b) => a + b, 0) / (data.length / 4));
        return mean.some((v, k) => v !== old[k]) && mean;
      }, before);
      return drawn.jsonValue();
    };
    const apart = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    await t.practice();
    await t.method('Highlight');
    await t.run();
    await page.click('text=All methods');
    // The picture comes first, and the PCA is in the list of rasters.
    await t.method('Outline');
    const plain = await t.map();
    assert.match(await reads(), /^The model reads: natural colour/);
    await tipped(t, 'Outline, what it reads');
    await answered(t, 'Outline, what it reads');
    await t.raster('PCA component 1');
    assert.match(await reads(), /^The model reads: PCA component 1/);
    const pca = await t.map();
    assert.notEqual(pca, plain);
    await t.shot('pca');
    await page.click('#run');
    await page.waitForSelector('#trace', { timeout: 120_000 });
    await t.idle();
    assert.equal(await t.map(), pca, 'the PCA stays on the map');
    assert.match(await reads(), /PCA component 1/);
    await t.dragImage([0.455, 0.575], [0.665, 0.77]);
    await t.traced(1);
    await t.shot('traced-on-pca');
    // The next one is traced on the picture with a slope map over it, and the first stays on the map.
    await t.raster('Natural colour');
    assert.match(await reads(), /natural colour/);
    assert.equal(await page.locator('.outline-mark').count(), 1);
    await hillyArchive(page);
    await page.click('.ask:has-text("Which picture should the model read?")');
    await page.click('.options button:has-text("A slope map over the picture")');
    await page.waitForFunction(() => /slope map over natural colour/.test(document.querySelector('#reads').innerText) && !document.querySelector('#reads [role=status]'));
    assert.equal(await page.getAttribute('.options button:has-text("A slope map over the picture")', 'aria-pressed'), 'true');
    await t.dragImage([0.455, 0.575], [0.665, 0.77]);
    await t.traced(2);
    await t.shot('slope');
    await page.click('text=Next: download');
    const { features } = JSON.parse((await t.download('#save-outlines')).data);
    assert.deepEqual(features.map((f) => f.properties.traced_on), ['PCA component 1', 'Slope map (multiply, 70% strength) over natural colour']);
    for (const f of features) assert.ok(f.properties.area_with_holes_m2 > 1.6e6 && f.properties.area_with_holes_m2 < 2.2e6, `the moat and what it encloses came to ${f.properties.area_with_holes_m2} square metres`);
    // Find alike cuts its examples from the very same picture.
    await page.click('.steps >> text=Analyse');
    await page.click('text=All methods');
    await t.method('Find alike');
    assert.match(await reads(), /slope map over natural colour/);
    await page.click('#mark');
    await t.dragImage([0.756, 0.162], [0.794, 0.202]);
    await page.waitForSelector('.examples canvas');
    const shaded = await cutout();
    await page.click('[aria-label="Show Slope map"]');
    assert.match(await reads(), /reads: natural colour/);
    const bare = await cutout(shaded);
    assert.ok(bare.every((v, k) => v > shaded[k] + 1), `the slope map darkens what the model gets, from ${bare} to ${shaded}`);
    await t.raster('PCA component 1');
    const mixed = await cutout(bare);
    assert.ok(apart(mixed, bare) > 20, `the PCA has colours of its own, ${mixed} and not ${bare}`);
    await page.click('#run');
    await page.waitForSelector('.finds li', { timeout: 240_000 });
    await t.idle();
    // The places are judged on the picture that was searched.
    assert.match(await t.panel(), /The model read: PCA component 1, /);
    assert.equal(await page.isChecked('#likeness-map'), false);
    const judged = await t.map();
    await t.shot('finds-on-pca');
    await page.click('#likeness-map');
    assert.notEqual(await t.map(), judged);
    await page.click('#likeness-map');
    assert.equal(await t.map(), judged);
    // Classes are answers and no picture, so they are left out, and the panel says so.
    await page.click('text=All methods');
    await t.method('Group');
    await t.run();
    await page.click('text=All methods');
    await t.method('Outline');
    assert.match(await reads(), /natural colour/);
  },

  /** One temple in the forest leads to the others, and the user's answers put the rest in a new order. */
  async alike(t) {
    await t.practice();
    await t.method('Find alike');
    await tipped(t, 'Find alike, before');
    assert.equal(await t.page.getAttribute('#run', 'aria-disabled'), 'true');
    await t.page.click('#mark');
    // A click is not a box.
    await t.clickImage(0.3, 0.3);
    await t.page.waitForSelector('.banner >> text=Press and drag');
    await t.dragImage([0.756, 0.162], [0.794, 0.202]);
    await t.page.waitForSelector('.examples canvas');
    assert.match(await t.page.locator('#how-long').innerText(), /a few seconds|about .* (seconds|minute)/);
    await answered(t, 'Find alike, before');
    await t.shot('example');
    // With the example off the screen, there is nothing to go by.
    await t.page.click('.choice:has-text("What is on the screen")');
    await t.zoomTo(0.2, 0.8, 1.5);
    await t.page.waitForSelector('text=None of your examples is on the screen');
    await t.page.click('.choice:has-text("The whole image")');
    // A search can be stopped half way and started again.
    await t.page.click('#run');
    await t.page.waitForSelector('.working >> text=Reading the image', { timeout: 60_000 });
    await t.page.click('.working >> text=Stop');
    await t.idle();
    assert.equal(await t.page.locator('.problem').count(), 0);
    await t.page.click('#run');
    await t.page.waitForSelector('.finds li', { timeout: 240_000 });
    await t.idle();
    const ids = () => t.page.locator('.controls > .finds .see b').allInnerTexts();
    assert.deepEqual(await ids(), ['1', '2', '3', '4', '5', '6']);
    assert.equal(await t.page.locator('.spot-mark').count(), 6);
    await t.shot('finds');
    await tipped(t, 'Find alike, result');
    await answered(t, 'Find alike, result');
    // Answers are counted, can be taken back, and start a new round.
    assert.equal(await t.page.getAttribute('#learn', 'aria-disabled'), 'true');
    const say = (n, answer) => t.page.click(`.controls > .finds li:nth-child(${n}) .${answer}`);
    await say(1, 'yes');
    await say(2, 'yes');
    await say(3, 'no');
    await say(4, 'no');
    await say(4, 'no');
    assert.match(await t.page.locator('#tally').innerText(), /2 of the 3 you have checked are right/);
    await t.page.click('#learn');
    assert.deepEqual(await ids(), ['7', '8', '9', '10', '11', '12']);
    assert.match(await t.page.locator('#tally').innerText(), /In the last round it was 2 of 3/);
    assert.deepEqual(await t.page.locator('.spot-mark.right').allInnerTexts(), ['1', '2']);
    assert.deepEqual(await t.page.locator('.spot-mark.wrong').allInnerTexts(), ['3']);
    await t.page.click('#more-finds');
    assert.equal((await ids()).length, 12);
    // The examples and answers, and the places listed, come out as areas for other map programs.
    const file = async (button) => JSON.parse((await t.download(button)).data).features;
    await t.page.locator('.map-files').scrollIntoViewIfNeeded();
    await t.shot('files');
    const samples = await file('#samples-geojson');
    assert.deepEqual(samples.map((f) => `${f.properties.name}: ${f.properties.class}`), ['Example 1: Like the example', 'Place 1: Like the example', 'Place 2: Like the example', 'Place 3: Not like it']);
    const found = await file('#finds-geojson');
    assert.equal(found.length, 15);
    assert.deepEqual(found.slice(0, 4).map((f) => `${f.properties.your_answer}, ${f.properties.listed_in}`), ['right, round 1', 'right, round 1', 'wrong, round 1', 'not checked, round 2']);
    for (const f of [...samples, ...found]) {
      const [[west, south], , [east, north]] = f.geometry.coordinates[0];
      assert.ok(west > 103.8 && east < 103.95 && south > 13.38 && north < 13.5 && east > west && north > south, `${f.properties.name} lies on the image`);
    }
    const kml = String((await t.download('#finds-kml')).data);
    assert.deepEqual(kml.match(/<Folder><name>[^<]*/g).map((x) => x.slice(14)), ['Right', 'Wrong', 'Not checked']);
    assert.equal(kml.match(/<Placemark>/g).length, 15);
    assert.match((await t.download('#samples-kml')).name, /find-alike-sample-areas.*\.kml$/);
    await t.page.click('.controls > .finds .see >> nth=0');
    await t.settle();
    await t.shot('close');
    await t.page.click('#likeness-map');
    await t.page.waitForSelector('.legend');
    await t.shot('map');
    await tipped(t, 'Find alike, likeness');
    // The likeness takes the user's own colours, like any other score.
    await t.page.click('text=Colours and range');
    await t.page.click('#score-ramp');
    await t.page.click('[role=option]:has-text("Viridis")');
    await t.page.fill('#score-low-value', '0.3');
    await t.page.press('#score-low-value', 'Enter');
    assert.match(await t.page.locator('.legend .right b').first().innerText(), /^0\.\d\d$/);
    await t.shot('colours');
    await t.page.click('text=Next: download');
    await t.shot('save');
    await tipped(t, 'Find alike, download');
    assert.equal((await file('#samples-geojson')).length, 4);
    await t.page.click('#hide-location');
    for (const id of ['samples', 'finds']) for (const kind of ['geojson', 'kml']) assert.equal(await t.page.getAttribute(`#${id}-${kind}`, 'aria-disabled'), 'true');
    await t.page.click('#hide-location');
    const { features } = JSON.parse((await t.download('#save-places')).data);
    assert.equal(features.length, 15);
    assert.deepEqual(features.slice(0, 4).map((f) => f.properties.your_answer), ['right', 'right', 'wrong', 'not checked']);
    for (const f of features) assert.ok(f.properties.likeness < 1 && f.geometry.coordinates[0] > 103.8 && f.geometry.coordinates[0] < 103.95);
    const tif = await t.download('#save-tiff');
    const [values] = await (await (await fromArrayBuffer(tif.buffer)).getImage()).readRasters();
    assert.ok(values.some((v) => v > 0.5) && values.some((v) => v < 0.1), 'the GeoTIFF holds the likeness');
    assert.ok((await t.download('#save-picture')).data.length > 100_000);
    const { figures, colours } = JSON.parse((await t.download('#save-recipe')).data).result;
    assert.deepEqual(figures.places, { right: 2, wrong: 1, not_checked: 12 });
    assert.deepEqual(figures.rounds, [{ checked: 3, right: 2 }]);
    assert.equal(colours.colour_ramp, 'viridis');
    assert.equal(colours.colours_from, 0.3);
    assert.equal(figures.examples_west_south_east_north.length, 1);
    // A second example starts a new search, and the answers given so far still count.
    await t.page.click('.steps >> text=Analyse');
    await t.page.click('text=Change the examples');
    await t.zoomTo(0.7, 0.5, -1.5);
    await t.page.click('#mark');
    await t.dragImage([0.862, 0.316], [0.892, 0.352]);
    await t.page.waitForFunction(() => document.querySelectorAll('.examples canvas').length === 2);
    await t.page.click('#run');
    await t.page.waitForSelector('.finds li', { timeout: 240_000 });
    await t.idle();
    assert.equal((await ids())[0], '4');
    assert.match(await t.page.locator('#tally').innerText(), /2 of the 3 you have checked are right/);
    await t.shot('second');
  },

  /** Words and boxed examples, each match with its outline. The model needs a graphics card and a large download, so it says so first. */
  async named(t) {
    const { page } = t;
    // Chrome only imitates a graphics card here, so the app says that the method cannot run and points to another.
    await t.practice();
    await t.method('Find by name');
    await page.waitForSelector('#no-card');
    assert.equal(await page.getAttribute('#run', 'aria-disabled'), 'true');
    await tipped(t, 'Find by name, no card');
    await t.shot('no-card');
    await page.click('#to-alike');
    await page.waitForSelector('.panel >> text=Similarity search');

    // With a card, the warning comes first, and nothing is fetched before it is read.
    const asked = await standInModel(t, true);
    await t.practice();
    await t.method('Find by name');
    await page.waitForSelector('#before-named');
    const warning = await page.locator('#before-named').innerText();
    assert.match(warning, /works your graphics card hard[\s\S]*Intel gen-12lp[\s\S]*2 GB of memory[\s\S]*downloads about 40 MB[\s\S]*image stays here[\s\S]*licence/);
    await tipped(t, 'Find by name, before');
    await answered(t, 'Find by name, before');
    await t.shot('warning');
    assert.match(await page.locator('.run').innerText(), /Type a word/);
    await page.click('.chips button:text-is("mound")');
    assert.match(await page.locator('.run').innerText(), /tick its box/);
    assert.equal(await page.getAttribute('#run', 'aria-disabled'), 'true');
    assert.equal(asked.large, 0);
    await page.click('#agree-model');
    assert.equal(await page.locator('#before-named').count(), 0);
    await t.shot('ready');
    const found = async () => {
      const began = Date.now();
      await page.click('#run');
      await page.waitForFunction(() => !document.querySelector('.problem'));
      await page.waitForSelector('#found, .problem', { timeout: 120_000 }).catch(async (e) => {
        throw new Error(`after two minutes it was still at "${(await page.locator('.working').allInnerTexts()).join()}"`, { cause: e });
      });
      assert.deepEqual(await page.locator('.problem').allInnerTexts(), []);
      await t.idle();
      console.log(`        named: a search took ${((Date.now() - began) / 1000).toFixed(0)} s`);
      return Number(/^(\d+) places? fits? /.exec(await page.locator('#found').innerText())?.[1] ?? 0);
    };
    /** The pixels that the map file of the result marks, with every guess shown. */
    const marked = async () => {
      await page.click('.steps >> text=Analyse');
      await page.locator('#least-sure').fill('0.2');
      await page.click('text=Next: download');
      const image = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
      return Uint8Array.from((await image.readRasters())[0], (v) => (v > 0 ? 1 : 0));
    };
    const sum = (v) => v.reduce((x, y) => x + y, 0);

    // A download that fails says so and can be tried again.
    asked.refuse = true;
    await page.click('#run');
    await page.waitForSelector('.problem >> text=The model could not be fetched');
    await t.idle();
    t.errors.length = 0;
    asked.refuse = false;

    const first = await found();
    assert.ok(first > 20 && first < 150, `${first} bright places`);
    assert.equal(asked.large, 2);
    assert.equal(await page.locator('.panel .outlined > li:visible').count(), 12);
    assert.equal(await page.locator('.stack .layer-name strong').first().innerText(), `${first} × mound`);
    await t.shot('result');
    await tipped(t, 'Find by name, result');
    await answered(t, 'Find by name, result');
    // The slider shows more or fewer, and a wrong one can be taken off and brought back.
    const count = async () => Number(/^(\d+) place/.exec(await page.locator('#found').innerText())?.[1] ?? 0);
    await page.locator('#least-sure').fill('0.95');
    const surest = await count();
    await page.locator('#least-sure').fill('0.2');
    const most = await count();
    assert.ok(surest < first && most > first, `${surest}, ${first} and ${most} places`);
    await page.locator('#least-sure').fill('0.5');
    await page.click('[aria-label="Place 1"] >> xpath=../button[last()]');
    assert.equal(await count(), first - 1);
    assert.match(await page.locator('.controls').innerText(), /You took 1 off/);
    await page.click('#bring-back');
    assert.equal(await count(), first);
    // Every place comes out as an outline for other map programs.
    const { features } = JSON.parse((await t.download('#found-areas-geojson')).data);
    assert.equal(features.length, first);
    assert.equal(features[0].properties.asked_for, 'mound');
    assert.ok(features.every((f, i) => f.properties.sureness >= 0.5 && f.properties.area_m2 > 0 && (!i || f.properties.sureness <= features[i - 1].properties.sureness)), 'the surest comes first');
    const lngs = features.flatMap((f) => f.geometry.coordinates.flat(Infinity).filter((_, i) => i % 2 === 0));
    assert.ok(Math.min(...lngs) > 103.8 && Math.max(...lngs) < 103.95, 'the places lie on the image');
    assert.equal(String((await t.download('#found-areas-kml')).data).match(/<Placemark>/g).length, first);
    await page.click('text=Next: download');
    await t.shot('save');
    await tipped(t, 'Find by name, download');
    const { result } = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(result.settings.asked_for, 'mound');
    assert.match(result.settings.model, /SAM 3/);
    assert.equal(result.figures.places.length, first);
    const once = await marked();

    // The whole image in closer parts marks the same ground.
    await page.click('.steps >> text=Analyse');
    await page.click('text=Ask for something else');
    await page.click('.choice:has-text("The whole image")');
    await t.zoomTo(0.5, 0.5, 1.1);
    const parts = Number(/^(\d+) parts/.exec(await page.locator('#how-many-parts').innerText())[1]);
    assert.ok(parts >= 4 && parts <= 30, `${parts} parts`);
    await found();
    await t.shot('parts');
    const closer = await marked();
    // Closer parts show more detail, so the edges differ, but moving one map by a pixel makes the match worse.
    const shared = (by) => sum(once.map((v, i) => v & (closer[i + by] ?? 0)));
    const wide = 800;
    assert.ok(shared(0) / sum(once) > 0.75, `${shared(0)} of ${sum(once)} pixels are the same`);
    for (const by of [-1, 1, -wide, wide]) assert.ok(shared(by) < shared(0), `the two maps are ${by} pixels apart`);

    // A word that is not on the list needs one more file, and Enter starts the search.
    await page.click('.steps >> text=Analyse');
    await page.click('text=Ask for something else');
    await page.click('.choice:has-text("What is on the screen")');
    assert.equal(asked.words, 0);
    await page.fill('#ask-word', 'Bright  tight');
    await page.press('#ask-word', 'Enter');
    await page.waitForSelector('#found:has-text("fit “bright tight”")', { timeout: 60_000 });
    await t.idle();
    assert.equal(asked.words, 1);
    assert.equal(asked.large, 2, 'the browser keeps the large file');

    // Nothing found leads to what else could be tried.
    await page.click('text=Ask for something else');
    await page.fill('#ask-word', 'pyramid');
    assert.equal(await found(), 0);
    assert.match(await page.locator('#found').innerText(), /sees nothing here that fits “pyramid”/);
    await tipped(t, 'Find by name, nothing');
    await t.shot('nothing');
    await page.click('text=Box an example instead');
    assert.match(await page.locator('.run').innerText(), /Mark an example/);
    await t.zoomTo(0.5, 0.5, -1.1);
    await page.click('#mark');
    await t.dragImage([0.3, 0.62], [0.34, 0.66]);
    await page.waitForSelector('.examples canvas');
    await tipped(t, 'Find by name, example');
    await t.shot('example');
    // A run can be stopped, and the next one starts afresh.
    await page.click('#run');
    await page.click('.working >> text=Stop');
    await t.idle();
    assert.equal(await page.locator('.problem').count(), 0);
    assert.ok((await found()) > 0);
    assert.match(await t.panel(), /Places like your example/);
    await t.shot('alike');

    // On the next visit the model is here, the warning is folded away, and the model can be deleted.
    await page.reload();
    await page.waitForFunction(() => window.findspotMap?.loaded());
    await t.practice();
    await t.method('Find by name');
    await page.click('summary:has-text("Uses your graphics card and about 2 GB of memory")');
    assert.match(await t.panel(), /takes up 40 MB in this browser/);
    await tipped(t, 'Find by name, later visit');
    await page.click('#forget-model');
    await page.waitForSelector('summary:has-text("First run: about 40 MB to download")');
    assert.equal(await page.evaluate(() => caches.has('findspot-models')), false);
  },

  /** Two places side by side, and the score that tells them apart. */
  async spots(t) {
    await t.practice(false);
    await t.clickImage(0.55, 0.745);
    assert.match(await t.page.locator('.spot-card').innerText(), /This spot reflects[\s\S]*Click a second spot/);
    await t.clickImage(0.72, 0.4);
    const card = await t.page.locator('.spot-card').innerText();
    assert.match(card, /A and B differ most in near-infrared/);
    assert.match(card, /open water \(NDWI\), 0\.\d+ against −0\.\d+/);
    assert.equal(await t.page.locator('.spot-mark').count(), 2);
    assert.equal(await t.page.locator('.profile polyline').count(), 2);
    await tipped(t, 'Spots');
    await t.page.click('text=The figures');
    await t.shot('two');
    // Two places in the same forest are alike, and the app says so instead of naming a score.
    for (let i = 0; i < 3; i++) await t.clickImage(0.72 + i * 0.002, 0.4);
    assert.equal(await t.page.locator('.spot-keys button').count(), 4, 'four at most');
    await t.page.click('.spot-keys button >> nth=3');
    assert.equal(await t.page.locator('.spot-mark').count(), 3);
    // A click beside the image says why nothing happened.
    await t.page.evaluate(() => window.findspotMap.zoomTo(window.findspotMap.getZoom() - 1, { duration: 0 }));
    await t.page.mouse.click(1060, 150);
    await t.page.waitForSelector('.banner:has-text("outside your image")');
    // With its help open the card is tall, and still leaves the spots in sight, under the list of layers and without it.
    for (const list of ['shown', 'hidden']) {
      await t.page.click('.spot-card >> text=Clear');
      if (list === 'hidden') await t.page.click('#close-layers');
      await t.page.click('#whole');
      await t.settle();
      await t.clickImage(0.55, 0.745);
      await t.clickImage(0.72, 0.4);
      await t.page.click('.spot-card .ask');
      const tall = await t.page.locator('.spot-card').boundingBox();
      if (list === 'shown') assert.ok(tall.x > (await t.onScreen(1, 0.5))[0], 'under the list, the card leaves the whole image free');
      for (const mark of await t.page.locator('.spot-mark').all()) {
        const m = await mark.boundingBox();
        const [x, y] = [m.x + m.width / 2, m.y + m.height / 2];
        assert.ok(x < tall.x || x > tall.x + tall.width || y < tall.y || y > tall.y + tall.height, `the card covers a spot with the list ${list}`);
      }
      await t.shot(`list-${list}`);
      await t.page.click('.spot-card .ask');
    }
    // The card folds to its first line, and shows the index that it names on the map right there, with its value at each spot.
    const named = await t.page.locator('.verdict strong').innerText();
    await t.page.click('#show-best');
    assert.ok((await t.page.locator('#view').innerText()).toLowerCase().startsWith(named.toLowerCase()), 'it shows the index that it names');
    assert.match(await t.page.locator('#spot-view').innerText(), new RegExp(`^${named} \\(\\w+\\):\\s*A −?0\\.\\d+\\s*B −?0\\.\\d+$`, 'i'));
    assert.equal(await t.page.locator('#show-best').count(), 0, 'it is on the map already');
    const unfolded = await t.page.locator('.spot-card').boundingBox();
    await t.page.click('#fold-spots');
    const fold = await t.page.locator('.spot-card').boundingBox();
    assert.ok(fold.height < 100 && fold.height < unfolded.height / 2, `folded from ${unfolded.height} to ${fold.height}`);
    assert.equal(await t.page.locator('.spot-mark').count(), 2, 'the spots stay on the map');
    await tipped(t, 'The folded card of the spots');
    await t.shot('folded');
    await t.page.click('#fold-spots');
    // The pointer reads the index too, and says nothing over a colour picture.
    const over = await t.onScreen(0.55, 0.745);
    await t.page.mouse.move(...over);
    await t.page.waitForSelector('.under-pointer:has-text("Plant health (NDVI): ")');
    await t.page.click('#view');
    await t.page.click('.menu-list >> text=Natural colour');
    await t.page.mouse.move(over[0] + 3, over[1]);
    await t.page.waitForTimeout(200);
    assert.equal(await t.page.locator('.under-pointer').count(), 0);
    await t.page.click('#next');
    await t.method('Highlight');
    await t.page.click('text=Which index suits my question?');
    assert.match(await t.page.locator('.options li').nth(1).innerText(), new RegExp(`my last two spots[^]*${named}`, 'i'));
  },

  /** From one date to the next without going back to the list. */
  async dates(t) {
    await cloudyArchive(t.page);
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    await t.page.click('#next');
    await t.page.click('[data-source=sentinel2]');
    await t.page.fill('#date-from', '2025-01-01');
    await t.page.fill('#date-to', '2025-12-31');
    await t.page.selectOption('#sort', 'oldest');
    await t.page.click('.pictures button >> nth=1');
    await t.page.waitForSelector('text=Take a look around');
    await t.idle();
    await t.settle();
    const date = () => t.page.locator('#image-when').innerText();
    const first = await date();
    await t.clickImage(0.5, 0.5);
    const zoom = await t.page.evaluate(() => {
      const m = window.findspotMap;
      m.jumpTo({ zoom: m.getZoom() + 1 });
      return m.getZoom();
    });
    await t.shot('one');
    await t.page.click('#keep');
    await t.page.click('#next');
    await t.method('Group');
    await t.run();
    await t.page.click('.steps button:has-text("Look")');
    await t.page.click('.step-date:has-text("Later")');
    await t.page.waitForFunction((old) => document.querySelector('#image-when').innerText !== old, first);
    await t.idle();
    // A picture comes along. A result stays with the image that it was made from, and the way back is said.
    assert.equal(await t.page.locator('.stack > li').count(), 1);
    assert.match(await t.page.locator('.left-behind').innerText(), /One layer was made from .*, and stayed with that image/);
    await tipped(t, 'Layers of another date');
    await t.shot('left-behind');
    const second = await date();
    await t.page.click('#back-to-results');
    await t.page.waitForFunction((old) => document.querySelector('#image-when').innerText === old, first);
    await t.idle();
    assert.equal(await t.page.locator('.stack > li').count(), 2, 'with everything that was in Layers');
    assert.equal(await t.page.locator('.left-behind').count(), 0);
    await t.page.click('.step-date:has-text("Later")');
    await t.page.waitForFunction((now) => document.querySelector('#image-when').innerText === now, second);
    await t.idle();
    await t.page.click('#let-go');
    assert.equal(await t.page.locator('.left-behind').count(), 0);
    assert.equal(await t.page.evaluate(() => window.findspotMap.getZoom()), zoom, 'the map stays where it was');
    assert.equal(await t.page.locator('.spot-mark').count(), 1, 'the spot is read again');
    await t.page.click('#whole');
    await t.page.waitForFunction((z) => window.findspotMap.getZoom() < z - 0.9 && !window.findspotMap.isMoving(), zoom);
    await t.page.click('.step-date:has-text("Earlier")');
    await t.page.waitForFunction((old) => document.querySelector('#image-when').innerText === old, first);
    await t.idle();
    await t.page.click('.steps button >> nth=1');
    assert.match(await t.page.locator('.pictures li').nth(1).innerText(), /Open now/);
    await t.shot('list');
  },

  async group(t) {
    await t.practice();
    await t.method('Group');
    await t.run();
    const names = t.page.locator('.keys input[type=text]');
    assert.equal(await names.count(), 6);
    await names.first().fill('Moats and ponds');
    await names.first().press('Enter');
    await t.page.locator('.keys .alone').first().click();
    await t.shot('one-group');
    await t.page.locator('.keys .alone').first().click();
    await t.shot('result');
    await t.page.click('text=Next: download');
    await t.shot('save');

    const tif = await t.download('#save-tiff');
    const image = await (await fromArrayBuffer(tif.buffer)).getImage();
    assert.deepEqual([image.getWidth(), image.getHeight()], [800, 720]);
    assert.equal(image.getGeoKeys().ProjectedCSTypeGeoKey, 32648);
    assert.deepEqual(image.getOrigin().slice(0, 2), [372800, 1487900]);
    const png = await t.download('#save-picture');
    assert.equal(png.data.subarray(1, 4).toString(), 'PNG');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.classes[0].name, 'Moats and ponds');
    assert.equal(recipe.place, 'Angkor, Cambodia');

    await t.page.click('text=Drop a pin');
    await t.clickMap(0.6, 0.5);
    await t.page.fill('.pins input', 'Check this embankment');
    const pins = JSON.parse((await t.download('#save-places')).data);
    const exact = pins.features[0].geometry.coordinates;
    assert.equal(pins.features[0].properties.note, 'Check this embankment');

    await t.page.click('#hide-location');
    assert.equal(await t.page.getAttribute('#save-tiff', 'aria-disabled'), 'true');
    const hidden = await t.download('#save-places');
    assert.notDeepEqual(JSON.parse(hidden.data).features[0].geometry.coordinates, exact);
    const quiet = await t.download('#save-recipe');
    assert.doesNotMatch(`${quiet.name} ${quiet.data} ${hidden.name}`, /angkor/i);
    await t.download('#save-picture');
  },

  async teach(t) {
    await t.practice();
    await t.method('Teach');
    const run = t.page.locator('#run');
    assert.equal(await run.getAttribute('aria-disabled'), 'true');
    for (const [name, spots] of Object.entries(LAND)) {
      await t.page.click(`.goal:has-text("+ ${name}")`);
      for (const [x, y] of spots) await t.clickImage(x, y);
    }
    // Clicking an example again takes it away.
    await t.clickImage(...LAND.Water[7]);
    assert.match(await t.panel(), /7 of 20/);
    assert.match(await t.page.locator('.banner').innerText(), /Removed an example of Water[^]*Put it back/);
    await tipped(t, 'an example that was removed');
    await t.page.keyboard.press('Control+z');
    assert.doesNotMatch(await t.panel(), /7 of 20/, 'a click can be taken back');
    await t.page.click('.banner >> text=Undo');
    assert.match(await t.panel(), /7 of 20/);
    await t.shot('examples');
    // Examples can be kept, and come back from their file.
    const kept = await t.download('#keep-examples');
    const points = JSON.parse(kept.data).features;
    assert.equal(points.length, 23);
    assert.equal(points[0].properties.class, 'Forest');
    for (let i = 0; i < 3; i++) await t.page.click('.classes li button:text-is("×") >> nth=0');
    assert.equal(await t.page.locator('.classes li').count(), 0);
    await t.page.setInputFiles('#open-examples', { name: kept.name, mimeType: 'application/geo+json', buffer: kept.data });
    await t.page.waitForFunction(() => document.querySelectorAll('.classes li').length === 3);
    // Undo takes the whole file back, and then the last class that was removed.
    await t.page.click('#undo-examples');
    assert.equal(await t.page.locator('.classes li').count(), 0);
    await t.page.click('#undo-examples');
    assert.equal(await t.page.locator('.classes li').count(), 1);
    assert.match(await t.panel(), /7 of 20/);
    await t.page.keyboard.press('Control+z');
    await t.page.keyboard.press('Control+z');
    assert.match(await t.panel(), /8 of 20[\s\S]*8 of 20[\s\S]*7 of 20/);
    assert.match(await t.panel(), /8 of 20[\s\S]*8 of 20[\s\S]*7 of 20/);
    // All the water was clicked around one moat, and that is the only thing a specialist would stop at.
    assert.deepEqual(await t.page.locator('.noticed .ask').allInnerTexts(), ['?\nYour water examples are all in one part of the image. Does that matter?']);
    await t.run();
    const text = await t.panel();
    const [, right, of] = text.match(/it got (\d+) of (\d+) right/);
    assert.ok(right / of > 0.7, `only ${right} of ${of} right`);
    assert.match(text, /right\. That is (weak|fair|good)/, 'and says whether that is good');
    assert.match(text, /marked as unreliable/);
    await t.shot('result');
    await t.page.click('#unreliable');
    await t.shot('without-stripes');
    // A colour changed on the map changes the examples too.
    await t.page.locator('.keys li:has-text("Forest") input[type=color]').fill('#ff8000');
    // Back to the examples, with stripes on the picture where the map is unsure.
    await t.page.click('text=Add examples');
    assert.match(await t.page.locator('.segments .on').innerText(), /Unsure places/);
    await t.shot('unsure');
    const forest = await t.page.locator('.classes input[type=text]').evaluateAll((all) => all.findIndex((e) => e.value === 'Forest'));
    assert.equal(await t.page.locator('.classes input[type=color]').nth(forest).inputValue(), '#ff8000');
    // Without its water the map would call the moats something else, and the app asks about that.
    const water = await t.page.locator('.classes input[type=text]').evaluateAll((all) => all.findIndex((e) => e.value === 'Water'));
    await t.page.locator('.classes li').nth(water).locator('button:text-is("×")').click();
    await t.page.click('.noticed .ask:has-text("open water")');
    await t.page.click('.options button:has-text("Add a class for water")');
    assert.match(await t.page.locator('.banner').innerText(), /places that are water/);
  },

  /** Saves a trained model, and uses it on an image of six years earlier: as it is, with more examples, and after a mistake. */
  async trained(t) {
    const files = join(shots, 'trained-files');
    mkdirSync(files, { recursive: true });
    const keep = async (button, as) => {
      const f = await t.download(button);
      writeFileSync(join(files, as), f.data);
      return f;
    };
    await t.practice();
    await t.method('Teach');
    await openLand(t);
    await t.run();
    // The button is in sight without opening anything, and once more where the use of the file is explained.
    const foot = await learnedAtFoot(t, 'Save the trained model');
    await t.page.click('.ask:has-text("Can I use this on another image")');
    await t.shot('question');
    const model = await t.download('#save-model-here');
    assert.ok(model.data.equals(foot.data) && model.name === foot.name, 'both save the same file');
    assert.match(model.name, /^findspot-angkor-.*-model\.onnx$/);
    // Opened where it was made, it does not count its own examples twice.
    await t.page.click('text=Add examples');
    await t.page.setInputFiles('#open-model', { name: model.name, mimeType: 'application/octet-stream', buffer: model.data });
    await t.page.waitForSelector('#trained-model');
    assert.match(await t.page.locator('#model-plan').innerText(), /make the map as it is/);
    assert.equal(await t.page.locator('.classes li').count(), 3);
    assert.match(await t.panel(), /8 of 20[\s\S]*8 of 20[\s\S]*8 of 20/);
    await t.page.click('#trained-model >> text=Put away');
    assert.equal(await t.page.locator('.classes li').count(), 3, 'classes with examples of their own stay');
    await t.page.click('.steps button:has-text("Download")');
    await t.shot('save');
    await t.page.click('#hide-location');
    const again = await keep('#save-model', 'model.onnx');
    assert.doesNotMatch(`${again.name} ${again.data.toString('latin1')}`, /angkor/i, 'nothing in it tells where it comes from');
    const table = (await keep('#save-table', 'training.csv')).data.toString().trim().split('\r\n');
    assert.match(table[0], /^class,class_id,example,blue,green,red,.*ndvi.*like_snippet_01,.*unlike_snippet_32$/);
    assert.ok(table.length > 200 && table.length <= 24 * 9 + 1);
    await t.page.click('#hide-location');
    await keep('#save-tiff', 'map-2026.tif');
    await keep('#save-bands', 'bands-2026.tif');

    // On a new page, without an image, it waits.
    await t.page.reload();
    await t.page.waitForFunction(() => window.findspotMap?.loaded());
    await t.drop({ [model.name]: model.data });
    assert.match(await t.page.locator('.workspace').innerText(), /It waits in Teach/);
    await dropEarlier(t);
    await t.method('Teach');
    assert.match(await t.page.locator('#trained-model').innerText(), /random forest, 3 classes from 24 examples on .*2 January 2026/);
    await tipped(t, 'Teach with a trained model');
    await t.page.locator('#trained-model').scrollIntoViewIfNeeded();
    await t.shot('opened');
    await answered(t, 'Teach with a trained model');
    await t.page.click('#section-fine summary');
    assert.match(await t.panel(), /The saved model decides what to look at: blue, green.*the snippets it cut from its first image/);
    await t.shot('fine');
    // Specks are tidied up after the model has done its work, so the file cannot know of it.
    await t.page.locator('#tidy').fill('0');
    await t.run();
    assert.match(await t.panel(), /nothing was learned anew/);
    await t.page.click('summary:has-text("The numbers behind it")');
    assert.match(await t.panel(), /say nothing about this one/);
    await tipped(t, 'the map of a trained model');
    await answered(t, 'the map of a trained model');
    await t.shot('applied');
    await t.page.click('.steps button:has-text("Download")');
    await keep('#save-tiff', 'map-2020.tif');
    await keep('#save-bands', 'bands-2020.tif');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.settings.learned_again, false);

    // It goes on learning from new examples, also of a class that it did not know.
    await t.page.click('.steps button:has-text("Analyse")');
    await t.page.click('text=Add examples');
    const fields = await t.page.locator('.classes input[type=text]').evaluateAll((all) => all.findIndex((e) => e.value === 'Fields'));
    await t.page.locator('.classes li').nth(fields).locator('button:text-is("Add")').click();
    for (const [x, y] of [[0.2, 0.75], [0.9, 0.8], [0.12, 0.6]]) await t.clickImage(x, y);
    assert.match(await t.page.locator('#model-plan').innerText(), /learn again from its own examples and 3 new ones/);
    assert.match(await t.panel(), /11 of 20/);
    await t.page.locator('.classes').scrollIntoViewIfNeeded();
    await t.shot('more-examples');
    await t.run();
    assert.match(await t.panel(), /It learned from 24 examples in your trained model and 3 on this image/);
    assert.match(await t.panel(), /had not seen, from both images, it got \d+ of 27 right\.\s*\n/);
    await t.shot('learned-on');
    assert.equal(await t.page.locator('.layers-window .stack .layer-name:has-text("Land cover")').count(), 2, 'the map of the saved model is still there');
    // Put away, only the class with examples here is left.
    await t.page.click('text=Add examples');
    await t.page.click('#trained-model >> text=Put away');
    assert.equal(await t.page.locator('.classes li').count(), 1);

    // Files that are something else, or damaged, change nothing and say why.
    for (const [name, data, why] of [['other.onnx', Buffer.from('not a model'), /not an ONNX model/], ['short.onnx', model.data.subarray(0, model.data.length / 2), /damaged/]]) {
      await t.page.setInputFiles('#open-model', { name, mimeType: 'application/octet-stream', buffer: data });
      await t.page.waitForSelector('[role=alert]');
      assert.match(await t.page.locator('[role=alert]').first().innerText(), why);
      assert.equal(await t.page.locator('#trained-model').count(), 0);
    }
  },

  /** The same groups on a second image. */
  async regroup(t) {
    const files = join(shots, 'trained-files');
    mkdirSync(files, { recursive: true });
    await t.practice();
    await t.method('Group');
    await t.run();
    // Two groups become one, and the file knows.
    const names = t.page.locator('.keys input[type=text]');
    const second = await names.nth(1).inputValue();
    await names.first().fill(second);
    await names.first().press('Enter');
    await t.page.waitForFunction(() => document.querySelectorAll('.keys li').length === 5);
    const kept = await names.evaluateAll((all) => all.map((e) => e.value));
    const foot = await learnedAtFoot(t, 'Save the groups');
    await t.page.click('.ask:has-text("same groups on another image")');
    const groups = await t.download('#save-model-here');
    assert.ok(groups.data.equals(foot.data), 'both save the same file');
    writeFileSync(join(files, 'groups.onnx'), groups.data);
    await openEarlier(t);
    // Dropped on the page, a file goes to the method that it belongs to.
    await t.drop({ [groups.name]: groups.data });
    await t.page.waitForSelector('#saved-groups');
    await tipped(t, 'Group with saved groups');
    await t.shot('groups');
    await answered(t, 'Group with saved groups');
    await t.page.click('#section-fine summary');
    await t.page.locator('#tidy').fill('0');
    await t.run();
    assert.equal(await t.page.locator('.panel h1').innerText(), '5 saved groups');
    assert.deepEqual((await names.evaluateAll((all) => all.map((e) => e.value))).sort(), kept.sort());
    await t.page.click('summary:has-text("The numbers behind it")');
    await tipped(t, 'the saved groups');
    await answered(t, 'the saved groups');
    await t.shot('groups-applied');
    await t.page.click('text=Next: download');
    writeFileSync(join(files, 'groups-2020.tif'), (await t.download('#save-tiff')).data);
  },

  /** Looks for the materials of one image in another, by the table that Unmix saves. */
  async spectra(t) {
    await t.practice();
    await t.method('Unmix');
    await t.run();
    const foot = await learnedAtFoot(t, 'Save the spectra');
    await t.page.click('.ask:has-text("Can I look for these materials in another image?")');
    assert.ok((await t.download('#save-spectra-here')).data.equals(foot.data), 'both save the same file');
    await t.page.click('text=Next: download');
    const spectra = await t.download('#save-spectra');
    assert.ok(spectra.data.equals(foot.data), 'and so does the Download step');
    const materials = spectra.data.toString().split('\r\n')[0].split(',').slice(3);
    assert.equal(materials.length, 4);
    await openEarlier(t);
    await t.drop({ 'spectra.csv': spectra.data });
    await t.page.waitForSelector('h1:text-is("Unmix")');
    assert.equal(await t.page.locator('.choice[aria-checked=true]').innerText(), 'A table of spectra\n4 in the table');
    await tipped(t, 'Unmix with a table');
    await t.shot('spectra');
    await t.run();
    assert.deepEqual(await t.page.locator('.keys input[type=text]').evaluateAll((all) => all.map((e) => e.value)), materials);
    await answered(t, 'the mixture of a table');
    await t.shot('spectra-applied');
    await t.page.click('.back');

    await t.method('Find material');
    await t.page.click('.choice:has-text("A spectrum from a file")');
    await t.page.selectOption('#which-spectrum', '1');
    assert.match(await t.panel(), /Usual ground here/);
    await tipped(t, 'Find material with a table');
    await answered(t, 'Find material with a table');
    await t.shot('spectrum');
    await t.run();
    assert.equal((await t.page.locator('.panel h1').innerText()).toLowerCase(), `find ${materials[1].toLowerCase()}`);
    assert.doesNotMatch(await t.panel(), /your clicks/i);
    await tipped(t, 'a material from a table');
    await answered(t, 'a material from a table');
    await learnedAtFoot(t, 'Save the spectra');
    await t.shot('spectrum-applied');
    // A table for another sensor says so, and cannot be run.
    await t.page.click('text=Change settings');
    await t.page.setInputFiles('#open-spectra', { name: 'field.csv', mimeType: 'text/csv', buffer: Buffer.from('band;Chalk\nred;0,4\nnir;0,5\n') });
    await t.page.waitForFunction(() => /say nothing about/.test(document.querySelector('.panel').innerText));
    assert.equal(await t.page.locator('#run').getAttribute('aria-disabled'), 'true');
    await t.shot('misfit');
  },

  /** The same examples through a support vector machine, beside the map that the trees made. */
  async machine(t) {
    await t.practice();
    assert.match(await t.page.locator('.methods li:has(strong:text-is("Teach"))').innerText(), /Random forest or support vector machine/);
    await t.method('Teach');
    assert.equal(await t.page.locator('[aria-label="How it learns"] [aria-checked=true]').innerText(), 'Random forest\nMany small trees vote');
    await openLand(t);
    await t.run();
    assert.match(await t.panel(), /Random forest classification/);

    // The other way, chosen among the settings.
    await t.page.click('text=Add examples');
    await t.page.click('.choice:has-text("Support vector machine")');
    assert.match(await t.panel(), /Support vector machine classification[\s\S]*The widest gap is found/);
    await answered(t, 'Teach with a support vector machine');
    await t.page.click('summary:has-text("Fine settings")');
    assert.equal(await t.page.locator('#trees').count(), 0);
    assert.equal(await t.page.locator('#svm-cost').count(), 0, 'it finds its own settings first');
    await t.page.click('summary:has-text("What exactly is calculated")');
    assert.match(await t.panel(), /radial basis function/);
    await tipped(t, 'the settings of the support vector machine');
    await t.shot('explain');
    await t.run();
    const score = async () => {
      const [, right, of] = (await t.panel()).match(/it got (\d+) of (\d+) right/);
      assert.equal(of, '24', 'every example is tested');
      return right / of;
    };
    assert.match(await t.panel(), /Support vector machine classification/);
    assert.ok((await score()) > 0.7, `only ${await score()} right`);
    await t.page.click('summary:has-text("The numbers behind it")');
    assert.match(await t.panel(), /Support vectors\s+\d+/);
    await tipped(t, 'the result of a support vector machine');
    await t.shot('result');
    // Both maps are in the layers, under names that tell them apart.
    assert.deepEqual(await t.page.locator('.stack .layer-name strong').allInnerTexts(), ['Land cover, support vector machine', 'Land cover, random forest']);

    // Settings by hand.
    await t.page.click('text=Add examples');
    await t.page.click('#svm-tune');
    await t.page.locator('#svm-cost').fill('3');
    await t.page.locator('#svm-gamma').fill('-2');
    assert.match(await t.panel(), /C: 1,000[\s\S]*Gamma: 1\/4 of the usual/);
    await tipped(t, 'settings by hand');
    await t.shot('by-hand');
    await t.run();
    const recipe = JSON.parse((await (async () => { await t.page.click('text=Next: download'); return t.download('#save-recipe'); })()).data);
    assert.equal(recipe.result.settings.learner, 'support vector machine');
    assert.equal(recipe.result.settings.cost, 1000);
    assert.equal(recipe.result.settings.settings_chosen_by_testing, false);
    assert.ok(recipe.result.figures.machine.vectors > 2);
    assert.equal(recipe.examples.length, 24);

    // And back to the trees, from the result itself.
    await t.page.click('.steps >> text=Analyse');
    await t.page.selectOption('#again', 'forest');
    await t.page.waitForSelector('.panel >> text=Random forest classification');
    await t.idle();
    assert.equal(await t.page.locator('.stack .layer-name').count(), 2, 'the new forest takes the place of the old one');
  },

  /** The colours of classes: one by one, as a set, back again, and in everything that is saved. */
  async colours(t) {
    await t.practice();
    await t.method('Group');
    await t.run();
    const pickers = t.page.locator('.keys input[type=color]');
    assert.equal(await pickers.count(), 6);
    const all = () => pickers.evaluateAll((list) => list.map((e) => e.value));
    const usual = await all();
    /** How many pixels of the result have each colour. */
    const painted = () =>
      t.page.evaluate(() => {
        const c = window.findspotMap.getSource('result').canvas;
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const n = {};
        for (let i = 0; i < d.length; i += 4) {
          const hex = `#${[d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          n[hex] = (n[hex] ?? 0) + 1;
        }
        return n;
      });
    const before = await painted();
    assert.equal(await t.page.locator('#usual-colours').count(), 0);
    await tipped(t, 'the key');
    await pickers.first().fill('#ff00ff');
    const after = await painted();
    assert.equal(after['#ff00ff'], before[usual[0]], 'the same places in the new colour');
    assert.equal(after[usual[0]], undefined);
    // Two colours that cannot be told apart are pointed out.
    await pickers.nth(1).fill('#fe02fd');
    assert.match(await t.page.locator('.legend .note').innerText(), /look almost the same/);
    await t.shot('look-the-same');
    await pickers.nth(1).fill('#ff8000');
    assert.equal(await t.page.locator('.legend .note').count(), 0);
    await t.shot('changed');

    await t.page.click('text=Next: download');
    assert.deepEqual((await all()).slice(0, 2), ['#ff00ff', '#ff8000']);
    const tif = await t.download('#save-tiff');
    const image = await (await fromArrayBuffer(tif.buffer)).getImage();
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    const { value, color } = recipe.result.classes[0];
    assert.equal(color, '#ff00ff');
    const map = await image.fileDirectory.loadValue('ColorMap');
    assert.deepEqual([0, 1, 2].map((i) => map[i * 256 + value] / 257), [255, 0, 255], 'the colour table that QGIS reads');
    const png = await t.download('#save-picture');
    const shown = await t.page.evaluate(async (data) => {
      const b = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (x) => x.charCodeAt(0))]));
      const c = new OffscreenCanvas(b.width, b.height).getContext('2d');
      c.drawImage(b, 0, 0);
      const d = c.getImageData(0, 0, b.width, b.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i + 1] === 0 && d[i + 2] === 255) n++;
      return n;
    }, png.data.toString('base64'));
    assert.ok(shown > 100, `${shown} pixels of the saved picture have the new colour`);

    // Another number of groups keeps the colour of a kind of ground that is found again.
    await t.page.click('.steps button >> nth=3');
    await t.page.selectOption('#again', '5');
    await t.page.waitForFunction(() => document.querySelectorAll('.keys li').length === 5);
    await t.idle();
    const firstName = await t.page.locator('.keys input[type=text]').first().inputValue();
    if (firstName === recipe.result.classes[0].name) assert.equal((await all())[0], '#ff00ff');

    await t.page.click('.ask:has-text("Which colours should I choose?")');
    await tipped(t, 'choosing colours');
    await t.page.click('.options button:has-text("Easy to tell apart")');
    assert.equal(new Set(await all()).size, 5);
    assert.equal(await t.page.locator('.options .on').innerText().then((x) => x.split('\n')[0]), 'Easy to tell apart');
    await t.shot('far-apart');
    await t.page.click('#usual-colours');
    assert.equal(await t.page.locator('#usual-colours').count(), 0);
    assert.match(await t.page.locator('.options .on').innerText(), /The usual colours/);

    // Colours for change hold for the next score too.
    await t.page.click('text=All methods');
    await t.method('Compare');
    await t.page.click('text=Use the practice image from January 2020');
    await t.page.waitForSelector('.dates >> text=14 January 2020');
    await t.run();
    if (!(await t.page.locator('.answer').count())) await t.page.click('.ask:has-text("Which colours should I choose?")');
    await t.page.click('.options button:has-text("Red and blue")');
    const change = ['#ca0020', '#f4a582', '#f7f7f7', '#92c5de', '#0571b0'];
    assert.deepEqual(await all(), change);
    assert.match(await t.page.locator('.stack > .active .chip').getAttribute('style'), /202, 0, 32.*5, 113, 176/, 'the list of layers follows');
    await t.shot('change');
    const title = await t.page.locator('.panel h1').innerText();
    const other = await t.page.locator('#again option').evaluateAll((list) => list.find((o) => !o.selected).value);
    await t.page.selectOption('#again', other);
    await t.page.waitForFunction((old) => document.querySelector('.panel h1').innerText !== old, title);
    await t.idle();
    assert.deepEqual(await all(), change);
  },

  /** Lists what does not match its surroundings, with what sets each place apart, and does it again another way. */
  async unusual(t) {
    await t.practice();
    await t.method('Find unusual');
    await tipped(t, 'Find unusual');
    await t.shot('explain');
    await answered(t, 'Find unusual');
    await t.run();
    // The ten strongest come at once, the strongest first, each with its size and what differs.
    const places = await t.page.locator('.spots li').allInnerTexts();
    assert.equal(places.length, 10);
    const scores = places.map((x) => Number(x.match(/(\d+\.\d+), /)[1]));
    assert.deepEqual(scores, scores.toSorted((a, b) => b - a), 'the strongest comes first');
    for (const x of places) assert.match(x, /brighter|darker|higher|lower/, x);
    assert.match(await t.panel(), /A score of 1 is what one place in a hundred reaches/);
    assert.equal(await t.page.locator('.spot-mark').count(), 10);
    await t.shot('places');
    await tipped(t, 'unusual places');
    await answered(t, 'unusual places');
    await t.page.click('summary:has-text("The numbers behind it")');
    assert.match(await t.panel(), /1 stands for, at 1 px[\s\S]*at 9 px/);
    await t.page.locator('summary:has-text("The numbers behind it")').scrollIntoViewIfNeeded();
    await t.shot('numbers');
    // One size alone, and then the whole image, each kept as a layer of its own.
    const first = await t.map();
    await t.page.selectOption('#again', '3');
    await t.page.waitForFunction(() => /Only one pixel in a hundred/.test(document.querySelector('.panel').innerText));
    await t.idle();
    assert.notEqual(await t.map(), first);
    await t.page.selectOption('#again', 'image');
    await t.page.waitForSelector('h1:text-is("Unlike the rest of the image")');
    await t.idle();
    await t.shot('whole-image');
    await t.page.click('text=Next: download');
    const tiff = await t.download('#save-tiff');
    const [v] = await (await (await fromArrayBuffer(tiff.buffer)).getImage()).readRasters();
    const all = v.filter((x) => !Number.isNaN(x)).sort();
    assert.ok(Math.abs(all[Math.floor(all.length * 0.99)] - 1) < 0.02, 'one pixel in a hundred scores above 1');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.settings.compared_with, 'whole image');
  },

  /** Clicks on the moat find the moat, by amount and by kind, and the clicks can be taken back. */
  async material(t) {
    await t.practice();
    await t.method('Find material');
    const run = t.page.locator('#run');
    assert.equal(await run.getAttribute('aria-disabled'), 'true', 'nothing to look for yet');
    await t.shot('empty');
    // The first click on the map counts, without a button before it.
    await t.clickImage(...LAND.Water[0]);
    assert.match(await t.page.locator('.banner').innerText(), /where the material lies/);
    assert.equal(await t.page.locator('.spot-card').count(), 0, 'it is not taken for a question about the spot');
    for (const [x, y] of LAND.Water.slice(1, 5)) await t.clickImage(x, y);
    await t.page.waitForFunction(() => document.querySelectorAll('.spot-mark').length === 5);
    // Clicking a place again takes it away, and that can be taken back too.
    await t.clickImage(...LAND.Water[4]);
    assert.equal(await t.page.locator('.spot-mark').count(), 4);
    await t.page.keyboard.press('Control+z');
    assert.equal(await t.page.locator('.spot-mark').count(), 5);
    await t.page.click('.banner >> text=Undo');
    assert.equal(await t.page.locator('.spot-mark').count(), 4);
    await t.clickImage(...LAND.Water[4]);
    await t.page.click('.banner >> text=Done');
    await t.page.fill('#material-name', 'Open water');
    assert.match(await t.panel(), /Your clicks on average/);
    assert.ok(await t.page.locator('p.line-key').evaluate((e) => e.clientHeight >= e.scrollHeight), 'the key under the chart has room for its words');
    await tipped(t, 'Find material');
    await t.shot('clicks');
    await answered(t, 'Find material');
    await t.run();
    assert.equal(await t.page.locator('.panel h1').innerText(), 'Find open water');
    await t.shot('result');
    await t.page.click('text=Where should I look first?');
    assert.ok(await t.page.locator('.spots li').count() > 0);
    await tipped(t, 'the material');
    await answered(t, 'the material');
    await t.page.click('summary:has-text("The numbers behind it")');
    assert.match(await t.panel(), /stands out from the usual ground by \d/);
    // By kind, as a second layer.
    await t.page.selectOption('#again', 'kind');
    await t.page.waitForFunction(() => /ACE/.test(document.querySelector('.panel').innerText));
    await t.idle();
    await t.shot('kind');
    // The file knows water from forest at places that were not clicked.
    await t.page.click('text=Next: download');
    const at = async () => {
      const image = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
      const [v] = await image.readRasters();
      return (spots) => spots.map(([x, y]) => v[Math.floor(y * image.getHeight()) * image.getWidth() + Math.floor(x * image.getWidth())]);
    };
    const kind = await at();
    assert.ok(Math.min(...kind(LAND.Water.slice(5))) > Math.max(...kind(LAND.Forest)), 'water scores above forest');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.clicks_on_the_material.length, 5);
    assert.equal(recipe.result.settings.material, 'Open water');
  },

  /** Takes the pixels apart, looks at one material alone, renames and recolours it, and saves every share. */
  async unmix(t) {
    await t.practice();
    await t.method('Unmix');
    await tipped(t, 'Unmix');
    await t.shot('explain');
    await answered(t, 'Unmix');
    await t.run();
    assert.equal(await t.page.locator('.keys li').count(), 4);
    await t.shot('mix');
    await tipped(t, 'the mixture');
    await answered(t, 'the mixture');
    const shares = (await t.page.locator('.keys li span[data-tip]').allInnerTexts()).map((x) => Number.parseFloat(x.replace(/[^\d.]/g, '')));
    assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - 100) <= 3, `the shares add up to ${shares}`);
    const mixed = await t.map();
    await t.page.locator('.keys input[type=color]').first().fill('#ff00aa');
    assert.notEqual(await t.map(), mixed, 'the map takes the new colour');
    await t.page.locator('.keys input[type=text]').first().fill('My ground');
    await t.page.keyboard.press('Enter');
    await t.page.locator('.keys .alone').first().click();
    await t.page.waitForSelector('h1:text-is("Share of my ground")');
    await t.shot('one');
    await t.page.click('text=Where should I look first?');
    assert.ok(await t.page.locator('.spots li').count() > 0);
    await t.page.click('#mix-misfit');
    await t.page.waitForSelector('h1:text-is("What the materials do not explain")');
    await t.shot('misfit');
    await tipped(t, 'the misfit');
    await t.page.click('#mix-all');
    await t.page.click('summary:has-text("The numbers behind it")');
    await t.page.locator('summary:has-text("The numbers behind it")').scrollIntoViewIfNeeded();
    await t.shot('numbers');
    // Whatever the map shows, the file holds each share and the misfit.
    await t.page.click('text=Next: download');
    await t.shot('save');
    const image = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
    assert.equal(image.getSamplesPerPixel(), 5);
    const bands = await image.readRasters();
    for (const i of [1000, 90_000, 200_000]) assert.ok(Math.abs(bands[0][i] + bands[1][i] + bands[2][i] + bands[3][i] - 1) < 1e-4);
    assert.match(JSON.stringify([await image.getGDALMetadata(0), await image.getGDALMetadata(4)]), /Share of My ground[\s\S]*Misfit/);
    const picture = await t.download('#save-picture');
    writeFileSync(join(shots, 'unmix-picture.png'), picture.data);
    // Three materials, and then the classes of Teach in place of those that it found.
    await t.page.click('.steps button:has-text("Analyse")');
    await t.page.selectOption('#again', '3');
    await t.page.waitForFunction(() => document.querySelectorAll('.keys li').length === 3);
    await t.idle();
    await t.page.click('.back');
    await t.method('Teach');
    await openLand(t);
    await t.page.click('.back');
    await t.method('Unmix');
    await t.page.click('text=Change settings');
    await t.page.click('.choice:has-text("Your examples in Teach")');
    await t.shot('examples');
    await t.run();
    assert.deepEqual((await t.page.locator('.keys input[type=text]').evaluateAll((all) => all.map((e) => e.value))).sort(), ['Fields', 'Forest', 'Water']);
    await t.shot('from-examples');
  },

  async compare(t) {
    await t.practice();
    assert.equal(await t.page.locator('.methods .tag').count(), 0, 'nothing is suggested until someone asks');
    await t.page.click('text=Which method suits my question?');
    await t.page.click('.goal:has-text("Changes over time")');
    assert.match(await t.page.locator('.methods li:has(strong:text-is("Compare"))').innerText(), /Suits your question/);
    assert.equal(await t.page.locator('.methods li').count(), 13, 'every method stays open');
    await t.shot('suggestions');
    await t.method('Compare');
    await t.page.click('text=Use the practice image from January 2020');
    await t.page.waitForSelector('.dates >> text=14 January 2020');
    // Either date can be looked at before and after the comparison.
    const pixel = () => t.page.evaluate(() => [...window.findspotMap.getSource('image').canvas.getContext('2d').getImageData(60, 300, 1, 1).data].join());
    const now = await pixel();
    await t.page.click('.segments >> text=14 Jan 2020');
    assert.notEqual(await pixel(), now, 'the other date is on the map');
    await t.shot('other-date');
    await t.page.click('.segments >> text=2 Jan 2026');
    assert.equal(await pixel(), now);
    await t.shot('explain');
    await t.run();
    assert.match(await t.panel(), /from 14 January 2020 to 2 January 2026/);
    // Ground without a clear change is left clear, so that the place can be recognised, until the user wants it coloured.
    const clear = await t.map();
    await t.page.click('#show-plain');
    assert.notEqual(await t.map(), clear);
    await t.page.click('#show-plain');
    assert.equal(await t.map(), clear);
    // The bar over the map stays on one line, with both dates in it.
    assert.deepEqual(await t.page.locator('.segments button').allInnerTexts(), ['14 Jan 2020', '2 Jan 2026', 'Result']);
    assert.ok((await t.page.locator('.map-bar').boundingBox()).height < 60, 'the bar takes one line');
    await t.page.click('text=Where should I look first?');
    await t.shot('result');
    await t.page.click('text=Next: download');
    const handle = t.page.locator('.divider [role=slider]');
    const from = await handle.boundingBox();
    await t.page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await t.page.mouse.down();
    await t.page.mouse.move(760, 430, { steps: 6 });
    await t.page.mouse.up();
    assert.equal(await handle.getAttribute('aria-valuenow'), String(Math.round((760 / 1440) * 100)));
    await t.shot('divider');
  },

  async shapes(t) {
    await t.practice();
    await t.page.click('text=Which method suits my question?');
    await t.page.click('.goal:has-text("Enclosures and regular shapes")');
    assert.match(await t.page.locator('.methods li:has(strong:text-is("Shapes"))').innerText(), /Suits your question/);
    await t.method('Shapes');
    await t.shot('explain');
    await t.run();
    const number = async () => Number((await t.page.locator('.lit').innerText()).replace(/,/g, '').match(/\d+/)[0]);
    // The map follows the slider a moment later, and how long that takes depends on the computer.
    const slide = async (id, v) => {
      const before = await t.page.locator('.lit').innerText();
      await t.page.locator(id).fill(String(v));
      await t.page.waitForFunction((old) => document.querySelector('.lit').innerText !== old, before);
    };
    await t.shot('every-shape');
    const middle = await number();
    await slide('#shape-size', 0.2);
    assert.ok((await number()) > middle * 3, 'smaller shapes are more numerous');
    await t.shot('smaller');
    await slide('#shape-size', 0.5);
    assert.equal(await number(), middle, 'the same place on the slider gives the same shapes');

    await t.page.click('.choice:has-text("Rectangular")');
    await t.page.waitForSelector('h1:text-is("Rectangular shapes")');
    const roughly = await number();
    await slide('#shape-closeness', 0.8);
    assert.ok((await number()) < roughly, 'a closer match leaves fewer shapes');
    await slide('#shape-closeness', 0.4);
    await t.page.click('text=Where should I look first?');
    assert.equal(await t.page.locator('.spot-mark').count(), Math.min(10, roughly));
    await t.shot('rectangles');
    // The island of Angkor Wat, inside its moat.
    await t.clickImage(0.6, 0.63);
    assert.match(await t.page.locator('.under-pointer').innerText(), /^[\d.]+ ha, 1(\.\d)? km by \d{3} m\. Fills \d{2}% of a rectangle$/);
    await t.page.click('.choice:has-text("Long and thin")');
    await t.page.waitForSelector('h1:text-is("Long and thin shapes")');
    assert.equal(await t.page.locator('.spot-mark').count(), 0, 'old numbers go when the shapes change');
    await t.shot('long');

    await t.page.click('text=Next: download');
    const lit = await number();
    const saved = JSON.parse((await t.download('#save-shapes')).data);
    assert.equal(saved.features.length, lit);
    const one = saved.features[0];
    assert.ok(one.properties.length_m / one.properties.width_m > 3);
    assert.deepEqual(one.geometry.coordinates[0].at(0), one.geometry.coordinates[0].at(-1), 'rings are closed');
    const [lng, lat] = one.geometry.coordinates[0][0];
    assert.ok(lng > 103.8 && lng < 103.95 && lat > 13.38 && lat < 13.46, `${lng}, ${lat} is at Angkor`);
    await t.download('#save-tiff');
    await t.download('#save-picture');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.settings.form, 'long');
    await t.shot('save');
    await t.page.click('#hide-location');
    assert.equal(await t.page.getAttribute('#save-shapes', 'aria-disabled'), 'true');
  },

  /** A file laid out like PlanetScope's eight-band product: 3 m pixels, 2,666 by 2,400. */
  async planet(t) {
    const file = join(tmpdir(), '20260102_031500_12_24a5_3B_AnalyticMS_SR_8b.tif');
    await makePlanetFile(join(root, 'public/practice/angkor-2026-01-02.tif'), file);
    await t.page.setInputFiles('#own-image', file);
    await t.page.waitForSelector('text=Is this right?');
    assert.match(await t.panel(), /This looks like PlanetScope, 8 bands, because the file names its bands/);
    await t.shot('confirm');
    await t.page.click('#confirm-bands');
    await t.page.waitForSelector('text=Take a look around');
    await t.see('Plants glow red');
    await t.shot('look');
    assert.match(await t.panel(), /2 January 2026/);
    // Planet's own numbers for the bands work in a formula.
    await t.page.click('text=Make your own index');
    await t.page.click('text=Type any formula');
    await t.page.fill('#formula', '(B8 - B6) / (B8 + B6)');
    await t.page.waitForSelector('text=This is plant health (NDVI)');
    await t.page.click('text=Suggested views');
    // With little memory the whole scene is read coarsely at first, then a part of it in full detail.
    const zoom = () => t.page.evaluate(() => window.findspotMap.getZoom());
    const before = await zoom();
    await t.page.evaluate(() => {
      const plus = document.querySelector('.map-buttons button');
      plus.click();
      plus.click();
    });
    await t.settle();
    assert.ok(Math.abs((await zoom()) - before - 2) < 0.01, 'two quick clicks zoom in twice');
    await t.page.click('text=Focus on what I see');
    await t.idle();
    assert.match(await t.panel(), /Each pixel is 3 m/);
    await t.shot('focus');
    await t.page.click('text=Show the whole image again');
    await t.idle();
    // An outline from the user's own file is a quicker way to the right part.
    await t.drop({ 'Survey.kml': KML });
    await t.page.selectOption('.own-layers select', { label: 'Moat' });
    await t.page.click('text=Use as study area');
    await t.page.click('#focus-study');
    await t.idle();
    assert.match(await t.panel(), /Each pixel is 3 m/);
    await t.page.click('.own-layers >> text=Your study area');
    await t.page.click('.own-layers .gone');
    await t.page.click('text=Show the whole image again');
    await t.idle();
    assert.match(await t.panel(), /Each pixel is 9 m/);
    for (let i = 0; i < 2; i++) await t.page.click('.map-buttons button >> nth=0');
    await t.settle();
    await t.page.click('text=Focus on what I see');
    await t.idle();
    await t.page.click('#next');
    await t.method('Group');
    await t.run();
    await t.shot('group');
    await t.page.click('.back');
    await t.method('Shapes');
    await t.run();
    await t.page.click('.choice:has-text("Rectangular")');
    await t.page.waitForSelector('h1:text-is("Rectangular shapes")');
    await t.shot('shapes');
    // An outline keeps its size when the image is opened with other pixels, and can be corrected where it was traced.
    const outline = async () => {
      await t.page.click('#run');
      await t.page.waitForSelector('#trace', { timeout: 120_000 });
      await t.idle();
    };
    await t.page.click('.back');
    await t.method('Outline');
    await outline();
    await t.dragImage([0.3, 0.3], [0.7, 0.7]);
    await t.traced(1);
    const fine = await t.hectares(0);
    await t.shot('outline-fine');
    await t.page.click('.steps button >> nth=2');
    await t.page.click('text=Show the whole image again');
    await t.idle();
    await t.page.click('#next');
    await outline();
    await t.traced(1);
    assert.equal(await t.hectares(0), fine);
    await t.page.click('.outlined .number');
    await t.page.waitForSelector('text=This was traced on an image with other pixels');
    await t.shot('outline-coarse');
    // A closer look at another part leaves it out of sight, and still saves it.
    await t.page.click('.steps button >> nth=2');
    await t.page.evaluate(() => {
      const m = window.findspotMap;
      const [nw, , se] = m.getSource('image').coordinates;
      m.jumpTo({ center: [nw[0] * 0.88 + se[0] * 0.12, nw[1] * 0.88 + se[1] * 0.12], zoom: m.getZoom() + 0.5 });
    });
    await t.settle();
    await t.page.click('text=Focus on what I see');
    await t.idle();
    await t.page.click('#next');
    await outline();
    await t.page.waitForSelector('text=One more lies outside this image');
    await t.dragImage([0.3, 0.3], [0.7, 0.7]);
    await t.traced(1);
    await t.shot('outline-away');
    await t.page.click('text=Next: download');
    const { features } = JSON.parse((await t.download('#save-outlines')).data);
    assert.deepEqual(features.map((f) => f.properties.name).sort(), ['Feature 1', 'Feature 2']);
  },

  /** Coordinates as a map writes them, an area that is too small, a name of one's own, and the keyboard from step to step. */
  async firststeps(t) {
    const { page } = t;
    const asked = [];
    page.on('request', (r) => /nominatim|photon/.test(r.url()) && asked.push(r.url()));
    await page.fill('#place', '13°24\'45"N 103°52\'0"E');
    assert.match(await page.locator('ul.found').innerText(), /13\.4125, 103\.8667/);
    await page.keyboard.press('Enter');
    assert.match(await page.locator('.summary').innerText(), /8 km by 8 km/);
    assert.equal(await page.locator('#small-area').count(), 0);
    assert.deepEqual(asked, [], 'nobody else is told');
    // A box of a few hundred metres holds next to no pixels.
    await page.evaluate(() => window.findspotMap.jumpTo({ center: [103.8667, 13.4125], zoom: 15 }));
    await page.click('text=Draw a box on the map');
    await page.mouse.move(800, 300);
    await page.mouse.down();
    await page.mouse.move(980, 460, { steps: 5 });
    await page.mouse.up();
    assert.match(await page.locator('#small-area').innerText(), /This is a small area\. Its shorter side is only about \d+ pixels/);
    await tipped(t, 'A small area');
    await t.shot('small');
    await page.click('#widen');
    assert.match(await page.locator('.summary').innerText(), /Your area[^]*8 km by 8 km/);
    assert.equal(await page.locator('#small-area').count(), 0);
    // Files carry the name that the user gives.
    await t.practice(false);
    await page.click('.steps button:has-text("Place")');
    await page.click('#name-area');
    await tipped(t, 'Naming the area');
    await page.fill('#area-name', 'West Baray, north bank');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.summary strong').innerText(), 'West Baray, north bank');
    // With the keyboard alone, each step begins at its heading.
    await page.click('.steps button:has-text("Look")');
    await page.focus('#next');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement.textContent === 'Choose a method');
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => document.activeElement.closest('.panel .body') !== null), 'and Tab goes on from there');
    await t.method('Group');
    await page.waitForFunction(() => document.activeElement.textContent === 'Group');
    // The hint under a greyed-out button leads to the control that it names.
    await page.click('.back');
    await t.method('Compare');
    await page.click('#blocked');
    await page.waitForFunction(() => {
      const [dates, body] = ['.settings .dates', '.panel .body'].map((q) => document.querySelector(q).getBoundingClientRect());
      return dates.top >= body.top - 2 && dates.bottom < body.bottom;
    });
    await page.click('.back');
    await t.method('Group');
    await t.run();
    await page.click('#to-download');
    assert.match((await t.download('#save-picture')).name, /west-baray/i);
    // Escape closes this window as it does Help.
    await page.click('#open-accuracy');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.accuracy').count(), 0);
  },

  async box(t) {
    await t.page.click('text=Draw a box on the map');
    await t.page.mouse.move(800, 300);
    await t.page.mouse.down();
    await t.page.mouse.move(980, 460, { steps: 5 });
    await t.shot('drawing');
    await t.page.mouse.up();
    await t.page.waitForSelector('.summary');
    assert.match(await t.panel(), /very large area/);
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    assert.match(await t.panel(), /13\.4100, 103\.8700/);
    await t.shot('typed');
  },

  /** The user's own points, lines and areas: dropped on the page, laid over everything, and used as the study area. */
  async own(t) {
    const names = () => t.page.locator('.own-layers strong').allInnerTexts();
    await t.drop({ 'Survey.kml': KML }, async () => {
      assert.match(await t.page.locator('.drop-message').innerText(), /Drop your files[\s\S]*KML/);
      await t.shot('drop');
    });
    await t.page.waitForSelector('.own-layers');
    assert.equal(await t.page.locator('.drop-message').count(), 0);
    assert.deepEqual(await names(), ['Survey']);
    assert.match(await t.panel(), /KML, 2 areas, 1 line, 1 point/);
    await t.settle();
    // The map went there, and the shapes on it say their names.
    const at = await t.page.evaluate(() => window.findspotMap.project([103.8562, 13.4238]));
    await t.page.mouse.move(at.x, at.y);
    await t.page.waitForSelector('text=Phnom Bakheng');
    await tipped(t, 'Place, with a file');
    // One of its areas becomes the study area, and an image is looked for there.
    await t.page.selectOption('.own-layers select', { label: 'Moat' });
    await t.page.click('text=Use as study area');
    assert.match(await t.page.locator('.summary').innerText(), /Moat[\s\S]*stay inside its outline/);
    await t.shot('study-area');
    // What cannot be read is said plainly, and nothing else is lost.
    await t.drop({ 'notes.docx': 'nothing of use' });
    await t.page.waitForSelector('.problem');
    assert.match(await t.page.locator('.problem').innerText(), /notes\.docx/);
    assert.deepEqual(await names(), ['Survey']);
    // The file and the study area stay when an image opens.
    await t.practice();
    await t.page.waitForSelector('.layers-window .own-layers >> text=Your study area');
    await t.method('Group');
    assert.equal(await t.page.locator('#stay-inside').isChecked(), true);
    await tipped(t, 'Group, with a study area');
    await t.shot('group');
    await t.run();
    assert.match(await t.panel(), /Only inside “Moat”, your study area/);
    // Nothing is coloured outside the moat, and everything is inside it.
    const inside = await t.filled();
    assert.ok(Math.abs(inside.share - 0.0249) < 0.0015, `${inside.share} of the image is grouped`);
    inside.box.forEach((v, i) => assert.ok(Math.abs(v - [0.46, 0.567, 0.676, 0.782][i]) < 0.01, `${inside.box} is not the moat`));
    await t.shot('inside');
    await t.page.click('text=Next: download');
    const kept = JSON.parse((await t.download('#save-recipe')).data).result.only_inside;
    assert.equal(kept.name, 'Moat');
    assert.equal(kept.outline.coordinates[0].length, 2, 'the outline and the hole in it');
    await t.page.click('.steps button:has-text("Analyse")');
    // The whole picture is one click away.
    await t.page.click('text=Change settings');
    await t.page.click('#stay-inside');
    await t.run();
    assert.doesNotMatch(await t.panel(), /your study area/);
    assert.ok((await t.filled()).share > 0.9);
    // More files, in the formats that surveys come in.
    await t.drop({ 'survey.gpkg': readFileSync(join(here, '../files/survey.gpkg')), 'moats.zip': readFileSync(join(here, '../files/moats-indian-1960.zip')) });
    await t.page.waitForFunction(() => document.querySelectorAll('.layers-window .own-layers > li').length === 4);
    await tipped(t, 'Layers, with files');
    await t.shot('layers');
    // An eye takes one off the map, and the cross off the list.
    const before = await t.map();
    await t.page.locator('.own-layers .eye').first().click();
    assert.notEqual(await t.map(), before);
    await t.page.locator('.own-layers .gone').first().click();
    assert.equal((await names()).length, 3);
    // The files that are saved hold them too, unless the place is a secret.
    await t.page.click('.steps button:has-text("Download")');
    writeFileSync(join(shots, 'own-picture.png'), (await t.download('#save-picture')).data);
    const facts = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(facts.own_layers.length, 3);
    assert.equal(facts.result.only_inside, undefined);
    await t.page.click('#hide-location');
    const hidden = (await t.download('#save-recipe')).data.toString();
    assert.doesNotMatch(hidden, /103\.8\d|Moat|Survey/i);
    writeFileSync(join(shots, 'own-picture-hidden.png'), (await t.download('#save-picture')).data);
  },

  /** A click on one of the user's own files opens the settings of its look, and a click on any name brings the map there. */
  async ownlook(t) {
    const { page } = t;
    await t.practice();
    await t.drop({ 'Survey.kml': KML, 'finds.geojson': FINDS });
    const row = (n) => page.locator('.layers-window .own-layers > li').filter({ has: page.locator(`strong:text-is("${n}")`) });
    const on = (id, name) => page.evaluate(([i, n]) => {
      const m = window.findspotMap;
      const layer = m.getStyle().layers.filter((l) => l.id.endsWith(` ${i}`) && l.id.startsWith('own ')).at(n);
      return { ...layer.paint, ...layer.layout };
    }, [id, name]);
    const seen = (part, n) => page.evaluate(([p, i]) => {
      const m = window.findspotMap;
      const layer = m.getStyle().layers.filter((l) => l.id.endsWith(` ${p}`) && l.id.startsWith('own ')).at(i);
      return m.queryRenderedFeatures({ layers: [layer.id] }).map((f) => f.properties.text ?? f.properties.name);
    }, [part, n]);
    const zoom = () => page.evaluate(() => window.findspotMap.getZoom());
    const set = (label, value) => page.locator(`.own-layers [aria-label="${label}"]`).fill(String(value));

    // The click goes there, and opens the settings for what is in the file.
    const whole = await zoom();
    await row('Survey').locator('.layer-name').click();
    await t.settle();
    assert.notEqual(await zoom(), whole);
    assert.deepEqual(await row('Survey').locator('.named > span').allInnerTexts(), ['Colour', 'Line', 'Width', 'Fill colour', 'Fill strength', 'Point size', 'Point shape', 'Labels']);
    await tipped(t, 'the look of a file');
    await t.shot('open');

    // Every setting shows on the map at once.
    let before = await t.map();
    const changes = async (what) => {
      const now = await t.map();
      assert.notEqual(now, before, `${what} did not show on the map`);
      before = now;
    };
    await set('Colour of Survey', '#ffe600');
    await changes('the colour');
    await row('Survey').locator('[aria-label="Dashed"]').click();
    await changes('dashes');
    await set('Line width of Survey', 4);
    await changes('the width');
    await set('Fill colour of Survey', '#00c2ff');
    await changes('the colour of the fill');
    assert.equal((await on('fill', 0))['fill-opacity'], 0.3, 'a fill that nobody could see gets stronger');
    await set('Fill strength of Survey', 0.6);
    await changes('the strength of the fill');
    assert.equal((await on('line', 0))['line-color'], '#ffe600');
    await row('Survey').locator('[aria-label="Star"]').click();
    await set('Point size of Survey', 24);
    await changes('the point');
    assert.deepEqual(await seen('mark', 0), ['Phnom Bakheng']);
    assert.deepEqual(await seen('point', 0), []);
    await page.selectOption('.own-layers [aria-label="Labels of Survey"]', { label: 'Names' });
    await changes('the labels');
    assert.deepEqual((await seen('label', 0)).sort(), ['City', 'Moat', 'Phnom Bakheng', 'Walk']);
    await t.shot('changed');

    // Another file has settings of its own, for what is in it. Only one is open at a time.
    await row('finds').locator('.layer-name').click();
    assert.equal(await page.locator('.own-layers .look').count(), 1);
    assert.deepEqual(await row('finds').locator('.named > span').allInnerTexts(), ['Colour', 'Point size', 'Point shape', 'Labels']);
    assert.deepEqual(await page.locator('.own-layers [aria-label="Labels of finds"] option').allInnerTexts(), ['None', 'Names', 'period']);
    await row('finds').locator('[aria-label="Triangle"]').click();
    await page.selectOption('.own-layers [aria-label="Labels of finds"]', { label: 'period' });
    await t.settle();
    assert.deepEqual((await seen('label', 1)).sort(), ['Angkorian', 'Iron Age', 'Neolithic']);
    await t.shot('second');
    // The second click closes them, and leaves the map where it is.
    await t.zoomTo(0.4, 0.4, 1);
    const near = await zoom();
    await row('finds').locator('.layer-name').click();
    await t.settle();
    assert.equal(await page.locator('.own-layers .look').count(), 0);
    assert.equal(await zoom(), near);

    // A newer version of the file keeps the look that the user gave it.
    await t.drop({ 'Survey.kml': KML });
    assert.equal((await on('line', 0))['line-color'], '#ffe600');
    assert.equal((await on('label', 0)).visibility, 'visible');

    // The saved picture and the recipe have the same look, and a secret place has no names in it.
    await page.click('.steps button:has-text("Download")');
    writeFileSync(join(shots, 'ownlook-picture.png'), (await t.download('#save-picture')).data);
    const looks = JSON.parse((await t.download('#save-recipe')).data).own_layers.map((l) => l.look);
    assert.deepEqual(looks[0], { colour: '#ffe600', line: 'dashed', line_width: 4, fill_colour: '#00c2ff', fill_strength: 0.6, point_shape: 'star', point_size: 24, labels: 'names' });
    assert.deepEqual(looks[1], { colour: looks[1].colour, point_shape: 'triangle', point_size: 11, labels: 'period' });
    await page.click('#hide-location');
    writeFileSync(join(shots, 'ownlook-picture-hidden.png'), (await t.download('#save-picture')).data);

    // Names in a script that the map cannot write by itself are there too.
    await t.drop({ 'moats.zip': readFileSync(join(here, '../files/moats-indian-1960.zip')) });
    await row('moats_indian1960').locator('.layer-name').click();
    await page.selectOption('.own-layers [aria-label="Labels of moats_indian1960"]', { label: 'Names' });
    await t.settle();
    const khmer = (await seen('label', 2)).find((x) => /[\u1780-\u17ff]/.test(x));
    assert.ok(khmer);
    assert.ok(await page.evaluate((x) => window.findspotMap.hasImage(`label ${x}`), khmer));
    await t.shot('khmer');

    // One click undoes it all but the colour. An area without a fill still says its name.
    await row('Survey').locator('.layer-name').click();
    await page.click('text=Put the usual look back');
    assert.equal(await page.locator('text=Put the usual look back').count(), 0);
    assert.equal((await on('line', 0))['line-dasharray'], undefined);
    await set('Fill strength of Survey', 0);
    await t.settle();
    const at = await page.evaluate(() => window.findspotMap.project([103.8685, 13.4182]));
    await page.mouse.move(at.x, at.y);
    await page.waitForSelector('.under-pointer:has-text("Moat")');
  },

  /** A click on the name of a picture or a result shows all of it. The eye leaves the map where it is. */
  async gothere(t) {
    const { page } = t;
    await t.practice();
    const place = () => page.evaluate(() => { const m = window.findspotMap; return [m.getZoom(), ...m.getCenter().toArray()].map((v) => Number(v.toFixed(3))); });
    const whole = await place();
    const name = (n) => page.locator('.layers-window .layer-name').filter({ has: page.locator(`strong:text-is("${n}")`) });
    const comesBack = async (what, click) => {
      await t.zoomTo(0.2, 0.3, 2);
      assert.notDeepEqual(await place(), whole);
      await click();
      await t.settle();
      assert.deepEqual(await place(), whole, `${what} did not bring the map to it`);
    };
    await comesBack('the open image', () => page.click('#picture-alone'));
    await t.score('Plant health');
    await t.run();
    await comesBack('a try', () => name('Plant health').click());
    await page.click('.keep-it');
    await comesBack('a result', () => name('Plant health').click());
    await page.click('.steps button:has-text("Look")');
    await comesBack('a result, from Look', () => name('Plant health').click());
    await page.waitForSelector(ON_ANALYSE);
    // The eye is for comparing one spot, so it stays there.
    await t.zoomTo(0.2, 0.3, 2);
    const close = await place();
    await page.locator('.stack .eye').first().click();
    await page.locator('.stack .eye').first().click();
    await t.settle();
    assert.deepEqual(await place(), close);
  },

  /** A large image of the user's own opens at the study area, and the examples for Teach come from any file. */
  async ownimage(t) {
    await t.drop({ 'Survey.kml': KML });
    await t.page.waitForSelector('.own-layers');
    await t.page.selectOption('.own-layers select', { label: 'Moat' });
    await t.page.click('text=Use as study area');
    await t.drop({ 'my-image.tif': readFileSync(join(root, 'public/practice/angkor-2026-01-02.tif')) });
    await t.page.waitForSelector('text=Is this right?');
    assert.match(await t.panel(), /the part around your study area, “Moat”/);
    await t.page.click('#confirm-bands');
    await t.page.waitForSelector('text=Take a look around');
    await t.idle();
    await t.settle();
    const width = () => t.page.evaluate(() => { const [nw, ne] = window.findspotMap.getSource('image').coordinates; return ne[0] - nw[0]; });
    assert.ok((await width()) < 0.04, 'only a part is open');
    await t.shot('part');
    await t.page.click('text=Show the whole image again');
    await t.idle();
    await t.settle();
    assert.ok((await width()) > 0.07);
    await t.page.click('#next');
    await t.method('Teach');
    await t.page.setInputFiles('#open-examples', { name: 'examples.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(EXAMPLES) });
    await t.page.waitForFunction(() => document.querySelectorAll('.classes li').length === 2);
    await t.shot('examples');
  },

  /** An image in the British National Grid, which lies about 90 m from where satellites see the same ground, and one in a system that nobody knows. */
  async national(t) {
    const size = 120;
    const pixels = Uint16Array.from({ length: size * size * 4 }, (_, i) => 500 + ((i >> 2) % size) * 10 + (i % 4) * 300);
    const at = { width: size, height: size, pixels, left: 412200 - size * 5, top: 142200 + size * 5, size: 10 };
    await t.drop({ 'lost.tif': tiff({ ...at, epsg: 27701 }) });
    await t.page.waitForSelector('.problem');
    assert.match(await t.page.locator('.problem').innerText(), /does not recognise this file’s map projection/);
    t.errors.length = 0;
    await t.drop({ 'stones.tif': tiff({ ...at, epsg: 27700 }) });
    await t.page.waitForSelector('text=Is this right?');
    assert.match(await t.panel(), /older or national map system, EPSG:27700\. Findspot has moved it/);
    await tipped(t, 'Is this right, with an old map system');
    await t.shot('confirm');
    await t.page.click('#confirm-bands');
    await t.page.waitForSelector('text=Take a look around');
    await t.idle();
    await t.settle();
    const middle = await t.page.evaluate(() => {
      const c = window.findspotMap.getSource('image').coordinates;
      return [0, 1].map((k) => c.reduce((sum, p) => sum + p[k], 0) / 4);
    });
    // Where PROJ puts the middle of it, to within 10 m.
    assert.ok(Math.abs(middle[0] + 1.826849) < 0.00014 && Math.abs(middle[1] - 51.178906) < 0.00009, `the image is at ${middle}`);
    assert.match(await t.panel(), /EPSG:27700/);
    await t.shot('look');
  },

  /** Satellite archives and place search that do not answer. */
  async offline(t) {
    await t.page.fill('#place', 'Angkor Wat');
    await t.page.press('#place', 'Enter');
    await t.page.waitForSelector('text=Place search is not answering');
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    await t.page.click('#next');
    await t.page.click('[data-source=sentinel2]');
    await t.page.waitForSelector('text=The image archive is not answering');
    await t.shot('no-archive');
  },

  /** The site is updated while the page is open, and the files of the older version are gone. */
  async updated(t) {
    await t.practice();
    await t.method('Highlight');
    await t.run();
    await t.page.context().route('**/assets/**', (r) => r.fulfill({ status: 404, body: '' }));
    await t.page.route((u) => u.pathname === '/', (r) => r.fulfill({ contentType: 'text/html', body: '<script type="module" src="./assets/index-newer.js"></script>' }));
    for (const name of ['Group', 'Shapes']) {
      await t.page.click('.back');
      await t.method(name);
      await t.run();
      assert.equal(await t.page.locator('.problem').count(), 0, `${name} still runs`);
    }
    await t.page.click('.back');
    await t.method('Outline');
    await t.page.click('#run');
    await t.page.waitForSelector('.problem >> text=Findspot was updated after you opened this page');
    await t.shot('reload');
    assert.equal(await t.page.locator('#reload').count(), 1);
    t.errors.length = 0;
  },

  /** A stand-in archive that answers in pages, to check the list of pictures and its filters. */
  async scenes(t) {
    const day = (n) => new Date(Date.UTC(2026, 11, 20) - n * 5 * 86_400_000);
    const scene = (n) => ({
      id: `S2B_48PUV_${n}`,
      geometry: { type: 'Polygon', coordinates: [[[103, 13], [105, 13], [105, 14], [103, 14], [103, 13]]] },
      assets: Object.fromEntries(['coastal', 'blue', 'green', 'red', 'rededge1', 'nir', 'swir16', 'swir22', 'scl', 'visual'].map((k) => [k, { href: `https://files.test/${n}/${k}.tif` }])),
      // Clear in the first four months of the year and cloudy otherwise.
      properties: { datetime: day(n).toISOString(), platform: 'sentinel-2b', 'grid:code': 'MGRS-48PUV', 'proj:epsg': 32648, 'eo:cloud_cover': day(n).getUTCMonth() < 4 ? 3 : 75 },
    });
    await t.page.route('**/earth-search.aws.element84.com/**', (r) => {
      const { next, datetime } = JSON.parse(r.request().postData());
      const [from, to] = datetime.split('/').map((d) => Date.parse(d));
      const all = Array.from({ length: 260 }, (_, n) => scene(n)).filter((x) => Date.parse(x.properties.datetime) >= from && Date.parse(x.properties.datetime) <= to);
      const start = Number(next ?? 0);
      const features = all.slice(start, start + 200);
      return r.fulfill({ json: { features, links: start + 200 < all.length ? [{ rel: 'next', body: { next: String(start + 200) } }] : [] }, headers: { 'access-control-allow-origin': '*' } });
    });
    await t.page.route('**/earth-search.aws.element84.com/**', (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }) : r.fallback()));
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    await t.page.click('#next');
    // The whole catalogue comes first, and each source says who made it and where it is read from.
    assert.equal(await t.page.locator('[data-source]').count(), 7);
    assert.match(await t.page.locator('[data-source=sentinel2]').innerText(), /ESA Copernicus[\s\S]*Earth Search[\s\S]*2015 to now/);
    assert.equal(await t.page.getAttribute('[data-source=naip]', 'aria-disabled'), 'true', 'no United States photos in Cambodia');
    await t.shot('sources');
    await t.page.click('text=Which source suits my question?');
    await t.page.click('.options button:has-text("land cover")');
    await t.page.waitForSelector('.pictures li');
    const count = async () => (await t.page.locator('.body section h2').last().innerText()).match(/^[\d,]+( of [\d,]+)?/)[0];
    await t.page.click('.chips >> text=All years');
    await t.page.waitForFunction(() => /^260/.test([...document.querySelectorAll('.body section h2')].at(-1)?.innerText ?? ''));
    assert.match(await t.page.locator('.pictures li').first().innerText(), /3%[\s\S]*Sentinel-2B, tile 48PUV/, 'a clear one is first');
    await t.page.click('.months button >> nth=6');
    const july = await count();
    assert.match(july, /^\d\d of 260$/);
    await t.page.fill('#max-cloud', '10');
    await t.page.waitForSelector('text=None match these months');
    await t.shot('none');
    await t.page.click('text=Show them all');
    assert.equal(await count(), '260');
    await t.page.selectOption('#sort', 'oldest');
    assert.match(await t.page.locator('.pictures li').first().innerText(), /2023/);
    await t.page.click('text=Which season?');
    await t.page.click('.answer .options button');
    assert.match(await count(), /^\d+ of 260$/);
    await t.shot('season');
    await t.page.fill('#date-from', '2026-01-01');
    await t.page.waitForFunction(() => !/260/.test([...document.querySelectorAll('.body section h2')].at(-1)?.innerText ?? '260'));
    assert.equal(await t.page.inputValue('#date-from'), '2026-01-01');
    await t.page.click('.back');
    assert.equal(await t.page.locator('[data-source]').count(), 7);
  },

  /** Images open in full detail. A large area is labelled before anything is downloaded, and the wait for the list shows. */
  async detail(t) {
    const { page } = t;
    const box = async (km) => {
      await page.evaluate((km) => window.findspotMap.fitBounds([103.83 - km / 217, 13.43 - km / 221, 103.83 + km / 217, 13.43 + km / 221], { duration: 0, padding: { left: 470, right: 60, top: 90, bottom: 60 } }), km);
      await t.settle();
      await page.click('text=Draw a box on the map');
      const [a, b] = await page.evaluate((km) => [[-1, 1], [1, -1]].map(([x, y]) => window.findspotMap.project([103.83 + (x * km) / 217, 13.43 + (y * km) / 221])), km);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 4 });
      await page.mouse.up();
      await page.waitForSelector('.summary');
    };
    await archive(page, ['2026-01-10', '2026-02-10'], (day, asset) => photograph(2026, Number(day.slice(5, 7)), asset, 10));
    let answer;
    const asked = new Promise((go) => (answer = go));
    await page.route('**/earth-search.aws.element84.com/**', async (r) => (await asked, r.fallback()));
    await box(10);
    assert.equal(await page.locator('#wide-area').count(), 0);
    await box(32);
    assert.match(await page.locator('#wide-area').innerText(), /^Large area/);
    await tipped(t, 'Place, with a large area');
    await page.click('#next');
    await page.click('[data-source=sentinel2]');
    // While the archive has not answered, the list shows where its pictures will stand.
    await page.waitForSelector('.waiting-for:has-text("Asking Earth Search for pictures")');
    assert.ok((await page.locator('.to-come li').count()) > 1);
    assert.ok(await page.locator('.to-come .thumb').first().isVisible());
    await t.shot('searching');
    answer();
    await page.waitForSelector('.pictures:not(.to-come) button');
    await page.waitForSelector('.to-come', { state: 'detached' });
    assert.equal(await page.locator('.waiting-for').count(), 0);
    // The label says how much there is to download, and larger pixels need less.
    const note = page.locator('#large-area');
    const megabytes = async () => Number((await note.innerText()).match(/about (\d+) MB/)[1]);
    assert.match(await note.innerText(), /^Large area[\s\S]*1\d million pixels of 10 m/);
    const full = await megabytes();
    await tipped(t, 'Image, with a large area');
    await t.shot('label');
    await note.locator('button:has-text("20 m")').click();
    assert.match(await note.innerText(), /pixels of 20 m/);
    assert.ok((await megabytes()) < full);
    await page.click('.pictures button >> nth=0');
    await page.waitForSelector('text=Take a look around');
    await t.idle();
    assert.match(await t.panel(), /Each pixel is 20 m/);
    await page.click('.steps button:has-text("Image")');
    await note.locator('button:has-text("10 m")').click();
    await page.click('.pictures button >> nth=0');
    await page.waitForFunction(() => /Each pixel is 10 m/.test(document.querySelector('.panel').innerText), null, { timeout: 90_000 });
    await t.idle();
    await t.shot('full');
  },

  /** Many cloudy dates become one clear picture, which must match the ground beneath them. */
  async mosaic(t) {
    await cloudyArchive(t.page);
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    await t.page.click('#next');
    await t.page.click('[data-source=landsatMss]');
    assert.equal(await t.page.getAttribute('.chips button:has-text("Mosaic")', 'aria-disabled'), 'true');
    await t.page.click('.back');
    await t.page.click('[data-source=sentinel2]');
    await t.page.fill('#date-from', '2025-01-01');
    await t.page.fill('#date-to', '2025-12-31');
    await t.page.click('text=Mosaic of a period');
    const make = t.page.locator('#make-mosaic:not([aria-disabled])');
    await make.waitFor();
    assert.equal(await make.innerText(), 'Combine 11 dates', 'the month that is all cloud is skipped');
    assert.equal(await t.page.locator('.dot').count(), 12);
    await t.shot('panel');

    // Months, dots, the list and the limit all change the same choice, and none of them starts the cloud check again.
    await t.page.click('.months button >> nth=0');
    assert.equal(await make.innerText(), 'Open this date');
    await t.page.click('.months button >> nth=0');
    await t.page.locator('.dot.used').first().click();
    assert.equal(await make.innerText(), 'Combine 10 dates');
    await t.page.click('text=Choose dates by hand');
    await t.page.click('text=Undo my change');
    assert.equal(await make.innerText(), 'Combine 11 dates');
    await t.page.click('text=Choose dates by hand');
    await t.page.fill('#mosaic-cloud', '100');
    assert.equal(await make.innerText(), 'Combine 11 dates', 'a picture with nothing clear in it is never read');
    await t.page.fill('#mosaic-cloud', '0');
    assert.match(await t.page.locator('#make-mosaic').innerText(), /^(Open this date|Combine [2-9] dates)$/, 'a strict limit leaves few');
    await t.page.fill('#mosaic-cloud', '50');
    await t.page.click('text=Finer cloud settings');
    await tipped(t, 'Mosaic');
    await answered(t, 'Mosaic');
    await t.shot('settings');

    await make.click();
    await t.page.waitForSelector('text=Take a look around');
    await t.idle();
    await t.shot('look');
    await t.see('Clear dates');
    await t.clickImage(0.5, 0.5);
    assert.match(await t.page.locator('.spot-card').innerText(), /from \d+ clear dates/);
    await t.shot('looks');
    // Coastal blue is there to look at. Its pixels are coarse, so the methods leave it out until the user asks for it.
    await t.see('Shallow water');
    assert.deepEqual(await t.page.locator('.lights strong').allInnerTexts(), ['Red', 'Green', 'Coastal blue']);
    await t.shot('shallow-water');
    await t.page.click('#next');
    await t.method('Group');
    const picked = () => t.page.locator('.chips[aria-label="Bands to use"] button.on').allInnerTexts();
    await t.page.click('text=Fine settings');
    assert.deepEqual(await picked(), ['Blue', 'Green', 'Red', 'Red edge', 'Near-infrared', 'Shortwave infrared 1', 'Shortwave infrared 2']);
    await t.page.click('.ask:has-text("Which bands should I use?")');
    await t.page.click('.options button:has-text("Use all of them")');
    assert.equal((await picked()).length, 8);
    await t.page.click('.options button:has-text("All but coastal blue")');
    assert.equal((await picked()).length, 7);
    await t.page.click('.back');

    await t.page.click('.steps button >> nth=4');
    const file = await t.download('#save-bands');
    assert.match(file.name, /-bands\.tif$/);
    const image = await (await fromArrayBuffer(file.buffer)).getImage();
    const [left, top] = image.getOrigin();
    const [step] = image.getResolution();
    const [, , green, red] = await image.readRasters();
    let worst = 0;
    for (let y = 0; y < image.getHeight(); y++) {
      for (let x = 0; x < image.getWidth(); x++) {
        const gx = Math.floor((left + (x + 0.5) * step - GROUND.left) / GROUND.size);
        const gy = Math.floor((GROUND.top - top + (y + 0.5) * step) / GROUND.size);
        const i = y * image.getWidth() + x;
        const soil = isSoil(gx, gy, 2025) ? 1 : 0;
        for (const [band, shades] of [[green, SHADES.green], [red, SHADES.red]]) worst = Math.max(worst, Math.abs(band[i] - shades[soil] / 10_000));
      }
    }
    assert.ok(worst < 0.0021, `off by up to ${worst}, so cloud got in`);
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(JSON.stringify(recipe).match(/2025-\d\d-10/g).length >= 11, true);

    // The clearing of 2025 is what differs from the same months of 2024.
    await t.page.click('.steps button >> nth=3');
    await t.method('Compare');
    await t.page.click('#second-mosaic');
    await t.page.waitForSelector('#run:not([aria-disabled])');
    await tipped(t, 'Compare with a mosaic');
    await t.shot('second');
    await t.run();
    assert.match(await t.panel(), /2024[\s\S]*2025/);
    await t.shot('change');

    // The file opens again as a picture of one's own, with its bands known.
    await t.page.click('.steps button >> nth=1');
    if (await t.page.locator('.back').count()) await t.page.click('.back');
    await t.page.setInputFiles('#own-image-2', { name: file.name, mimeType: 'image/tiff', buffer: file.data });
    await t.page.waitForSelector('text=Is this right?');
    await t.shot('again');
  },

  /** A road under the crops shows for five weeks. The track beside it is always there, and a mown strip shows once. */
  async season(t) {
    await archive(t.page, GROWING, farm);
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    await t.page.click('#next');
    await t.page.click('[data-source=sentinel2]');
    await t.page.fill('#date-from', '2025-08-01');
    await t.page.fill('#date-to', '2025-08-31');
    await t.page.click('.pictures button >> nth=0');
    await t.page.waitForSelector('text=Take a look around');
    await t.idle();
    await t.page.click('#next');
    await t.method('Seasonal change');
    await t.shot('explain');
    await t.page.fill('#season-from', '2025-03-01');
    await t.page.fill('#season-to', '2025-10-31');
    const ready = t.page.locator('#run:not([aria-disabled])');
    await ready.waitFor();
    assert.match(await t.panel(), /24 used/, 'the date that is all cloud is skipped');
    assert.match(await t.panel(), /Must show on 3 clear dates in a row/);
    await t.page.click('text=Fine settings');
    await t.page.click('text=What exactly is calculated');
    await tipped(t, 'Season');
    await answered(t, 'Season');

    // Fewer dates than it needs, and a gap, are pointed out before anything is run.
    await t.page.fill('#season-from', '2025-09-25');
    await t.page.waitForFunction(() => /Must show on 1|any 1 clear date/.test(document.querySelector('.panel').innerText) && !document.querySelector('#run[aria-disabled]'));
    assert.match(await t.panel(), /Only 4 dates. Is that enough\?/);
    await t.page.fill('#season-from', '2025-10-15');
    await t.page.waitForSelector('text=it takes at least 4');
    await t.page.fill('#season-from', '2025-03-01');
    await ready.waitFor();
    await t.shot('dates');

    await t.run();
    assert.equal(await t.page.locator('.panel h1').innerText(), 'Brief marks in plant health');
    await tipped(t, 'Season result');
    await answered(t, 'Season result');
    await t.shot('either');
    await t.page.click('#season-down');
    const map = async () => {
      await t.page.click('.steps button:has-text("Download")');
      const file = await t.download('#save-tiff');
      await t.page.click('.steps button:has-text("Analyse")');
      return alongLines(file.buffer);
    };
    const down = await map();
    assert.ok(down.road > 2.5, `the buried road stands out: ${JSON.stringify(down)}`);
    for (const k of ['track', 'strip', 'field']) assert.ok(down[k] < 1.2, `${k} does not: ${JSON.stringify(down)}`);
    await t.page.click('#season-up');
    assert.ok((await map()).road < 1.2, 'nothing on the road was higher');
    await t.page.click('#season-when');
    await t.shot('when');
    assert.match(await t.page.locator('.keys').innerText(), /July/);

    // Two clicks give two curves, which part while the road shows.
    await t.page.evaluate((center) => window.findspotMap.jumpTo({ center, zoom: 15 }), groundAt(370, LINES.road + 8));
    await t.settle();
    await clickGround(t, 380, LINES.road);
    await clickGround(t, 380, LINES.road + 5);
    const card = t.page.locator('.season-card');
    assert.match(await card.innerText(), /from (19|29) June 2025 to (19|29) July 2025, lower than the ground beside it/);
    assert.match(await card.innerText(), /Never clearly stood out/);
    await tipped(t, 'Season curves');
    await t.shot('curves');
    const csv = (await t.download('#save-curves')).data.toString().trim().split('\n');
    assert.equal(csv.length, 25);
    assert.equal(csv[0], 'date,area_lower_quarter,area_middle,area_upper_quarter,A,A_times_usual_scatter,B,B_times_usual_scatter');
    await t.page.click('#most-apart');
    assert.match(await t.page.locator('.panel h1').innerText(), /^Plant health on \d+ (June|July) 2025$/);
    await t.shot('apart');
    const said = () => t.page.locator('.one-date strong').innerText();
    const day = await said();
    await t.page.click('#day-after');
    assert.notEqual(await said(), day);
    await t.page.fill('#season-day', '0');
    await t.page.waitForFunction(() => document.querySelector('.one-date strong').textContent === '1 March 2025');
    await t.page.locator('.season-card .pick').nth(12).click();
    await tipped(t, 'Season, one date');
    // The picture of that day comes up beside the map.
    await t.page.click('#see-day');
    await t.idle();
    await t.page.waitForSelector('.divider, .split-line, [role=slider]');
    await t.shot('picture');
    await t.page.click('#hide-curves');
    await t.page.click('#show-curves');
    for (const v of ['swing', 'high', 'low', 'parts']) {
      await t.page.click(`#season-${v}`);
      await tipped(t, `Season, ${v}`);
      await t.shot(v);
    }

    // Everything can be kept, and nothing gives the place away once it is hidden.
    await t.page.click('.steps button:has-text("Download")');
    await t.shot('save');
    const colours = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
    assert.equal(colours.getSamplesPerPixel(), 3);
    const stack = await (await fromArrayBuffer((await t.download('#save-stack')).buffer)).getImage();
    assert.equal(stack.getSamplesPerPixel(), 24);
    assert.match((await t.download('#save-picture')).name, /\.png$/);
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.settings.dates_in_a_row, 3);
    assert.equal(recipe.result.figures.sources.length, 24);
    await t.page.click('label:has(#hide-location), #hide-location');
    assert.ok(!/48PUV/.test((await t.download('#save-recipe')).data.toString()), 'no tile names once the place is hidden');

    // Another score needs little more from the archive, and both results stay.
    await t.page.click('.steps button:has-text("Analyse")');
    await t.page.selectOption('#again', { label: 'Moisture (NDMI)' });
    await t.page.waitForFunction(() => /moisture/i.test(document.querySelector('.panel h1').textContent));
    await t.idle();
    await t.shot('layers');
    assert.match(await t.page.locator('.layers-window').innerText(), /plant health[\s\S]*2025/i);

    // A season and its copy can show different things of the same dates, under a hillshade and beside a basemap.
    const names = () => t.page.locator('.layers-window li .layer-name strong').allInnerTexts();
    await hillyArchive(t.page);
    await t.page.click('#add-layer');
    await t.page.click('#add-hillshade');
    await t.page.waitForSelector('.light');
    const [, season] = await names();
    assert.match(season, /^Brief marks in moisture/);
    await t.page.click(`.layers-window li:has(strong:text-is("${season}")) >> text="${season}"`);
    await t.page.click(`[aria-label="Copy ${season}"]`);
    await t.page.click('#season-low');
    assert.deepEqual((await names()).slice(0, 3), ['Hillshade', `${season}, copy`, 'When moisture was lowest, 2025'], 'the copy still shows what it did');
    await t.page.selectOption('#side-left', { label: 'Street map' });
    await t.shot('meets');
    // A result of another method takes its place in the stack, and the saved files know them all.
    await t.page.click('.back');
    await t.method('Unmix');
    await t.run();
    assert.equal((await names()).length, 5);
    await t.shot('unmixed');
    await t.page.click('.steps button:has-text("Download")');
    const all = JSON.parse((await t.download('#save-recipe')).data).layers_from_top;
    assert.deepEqual(new Set(all.map((l) => l.layer)), new Set(await names()));
    writeFileSync(join(shots, 'season-saved.png'), (await t.download('#save-picture')).data);
  },

  /** The same farm in the user's own PlanetScope files, each with its mask. */
  async seasonfiles(t) {
    const files = [6, 8, 10, 12, 13, 14, 16, 18, 20].map((k) => planetFarm(GROWING[k]));
    await t.page.setInputFiles('#own-image', files[3][0]);
    await t.page.waitForSelector('text=Is this right?');
    await t.page.click('#confirm-bands');
    await t.page.waitForSelector('text=Take a look around');
    await t.page.click('#next');
    await t.method('Seasonal change');
    assert.match(await t.panel(), /You have 1/);
    await t.page.setInputFiles('#season-files', files.flat());
    await t.idle();
    await t.page.waitForSelector('#run:not([aria-disabled])');
    assert.equal(await t.page.locator('.season-files li').count(), 9, 'the open image is not counted twice');
    assert.equal(await t.page.locator('.season-files li:has-text("with its cloud mask")').count(), 9);
    await tipped(t, 'Season with own files');
    await answered(t, 'Season with own files');
    // A date is needed, and can be typed.
    const first = t.page.locator('.season-files li').first();
    await first.locator('input').fill('');
    assert.match(await t.page.locator('.season-files').innerText(), /Type its date/);
    await t.page.locator('.season-files li:has-text("Type its date") input').fill(GROWING[6]);
    // The road is 20 m wide, and that is seven of these pixels.
    await t.page.fill('#season-width', '7');
    await t.page.fill('#season-row', '3');
    await t.shot('files');
    await t.run();
    await t.page.click('#season-down');
    await t.shot('down');
    await t.page.click('.steps button:has-text("Download")');
    const lines = await alongLines((await t.download('#save-tiff')).buffer, 335, 380);
    assert.ok(lines.road > 2.5 && lines.track < 1.2 && lines.field < 1.2, JSON.stringify(lines));
    const stack = await (await fromArrayBuffer((await t.download('#save-stack')).buffer)).getImage();
    assert.equal(stack.getSamplesPerPixel(), 9);
    const all = await stack.readRasters();
    assert.ok(Number.isNaN(all[0][20 * stack.getWidth() + 20]) && !Number.isNaN(all[0][100 * stack.getWidth() + 100]), 'the mask takes the cloud out');
  },

  /** Someone who knows the field: prompts off, own bands, own settings, and the figures behind the map. */
  async expert(t) {
    await t.practice(false);
    assert.ok((await t.page.locator('.ask').count()) > 0);
    assert.match(await t.page.locator('#look-aim').innerText(), /search for contrast/);
    await t.page.click('#prompts');
    assert.equal(await t.page.locator('.ask, #look-aim').count(), 0);
    await t.page.click('text=Mix your own bands');
    await t.page.selectOption('#mix-0', 'swir2');
    await t.page.selectOption('#mix-1', 'nir');
    assert.match(await t.panel(), /Shortwave infrared 2 shown as red, near-infrared as green and blue as blue/);
    await t.page.fill('#contrast', '0.3');
    await t.shot('mix');
    await t.page.click('#next');
    await t.method('Group');
    assert.equal(await t.page.locator('.diagram').isVisible(), false, 'explanations start closed when prompts are off');
    await t.page.fill('#groups', '8');
    await t.page.click('text=Fine settings');
    await t.page.click('.chips >> text=Blue');
    await t.run();
    await t.page.click('text=The numbers behind it');
    assert.equal(await t.page.locator('table tbody tr').count(), 8);
    assert.equal(await t.page.locator('table thead th').count(), 7, 'six bands are left');
    await t.shot('numbers');
    // Two groups given one name become one.
    const names = t.page.locator('.keys input[type=text]');
    const before = await t.page.locator('.keys li .small').allInnerTexts();
    await names.nth(1).fill(await names.nth(0).inputValue());
    await names.nth(1).press('Enter');
    await t.page.waitForFunction(() => document.querySelectorAll('.keys li').length === 7);
    const share = (x) => Number(x.replace('under 1%', '0').replace('%', ''));
    const joined = share(await t.page.locator('.keys li .small').first().innerText());
    assert.ok(Math.abs(joined - share(before[0]) - share(before[1])) <= 1, `${before[0]} and ${before[1]} make ${joined}%`);
    await t.page.click('text=Next: download');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.classes.length, 7);
    assert.ok(!recipe.result.settings.bands.includes('blue'));
    assert.match(recipe.result.settings.joined, / into /);
    // The choice is remembered on the next visit.
    t.page.on('dialog', (d) => d.accept());
    await t.page.reload();
    await t.page.waitForSelector('#prompts:has-text("Prompts off")');
  },

  /** One, two or three bands, with the colours and the limits of a single one. */
  async bands(t) {
    await t.practice(false);
    // What a band is, shown with bands of this very image, and a second click brings back the picture from before.
    const known = await t.map();
    await t.page.click('.ask:has-text("What is a band?")');
    assert.equal(await t.page.locator('.band-pictures button').count(), 4);
    await t.page.locator('.band-pictures button').nth(3).click();
    assert.notEqual(await t.map(), known);
    await t.shot('what-is-a-band');
    await t.page.locator('.band-pictures button').nth(3).click();
    assert.equal(await t.map(), known);
    await t.page.click('.ask:has-text("What is a band?")');
    // What a channel is, and what each of the three shows in the view that is open.
    const channel = t.page.locator('.prompt:has(.ask:has-text("What is a channel"))');
    const shows = () => channel.locator('.three-lights').innerText();
    await channel.locator('.ask').click();
    assert.match(await channel.innerText(), /three kinds of cells/);
    assert.match(await shows(), /Red shows red\s+Green shows green\s+Blue shows blue/);
    await t.see('Plants glow red');
    assert.match(await shows(), /Red shows near-infrared\s+Green shows red\s+Blue shows green/);
    await channel.scrollIntoViewIfNeeded();
    await tipped(t, 'channels');
    await t.shot('what-is-a-channel');
    await t.see('Built-up ground');
    assert.match(await shows(), /needs no channels/);
    await channel.locator('.ask').click();
    // The list opens on what is on the map, and the arrow keys step through it whether it is open or closed.
    await t.see('Towns and roads');
    assert.match(await t.panel(), /what is built stands out in purple/);
    // The mixes that others know by name, each with its own description and papers. This image has no coastal blue.
    for (const [name, red, green, blue] of [
      ['Plants and bare ground', 'Shortwave infrared 2', 'Near-infrared', 'Red'],
      ['Near natural, less haze', 'Shortwave infrared 2', 'Near-infrared', 'Green'],
      ['Through haze', 'Shortwave infrared 2', 'Shortwave infrared 1', 'Near-infrared'],
      ['Plants glow orange', 'Near-infrared', 'Shortwave infrared 1', 'Blue'],
      ['Shades of green', 'Shortwave infrared 1', 'Near-infrared', 'Red'],
      ['Land and water', 'Near-infrared', 'Shortwave infrared 1', 'Red'],
    ]) {
      await t.see(name);
      assert.deepEqual(await t.page.locator('.lights strong').allInnerTexts(), [red, green, blue], name);
      assert.ok((await t.page.locator('.explain .papers a').count()) >= 2, name);
    }
    await t.shot('more-mixes');
    await t.page.click('#view');
    assert.equal(await t.page.locator('[data-name="Shallow water"]').count(), 0);
    await t.page.keyboard.press('Escape');
    await t.see('Towns and roads');
    await t.page.press('#view', 'ArrowUp');
    assert.match(await t.page.locator('#view').innerText(), /Fields and moisture/);
    // Each view says which band it shows in red, green and blue, in the list and in a drawing.
    const lights = () => t.page.locator('.lights strong').allInnerTexts();
    assert.deepEqual(await lights(), ['Shortwave infrared 1', 'Near-infrared', 'Blue']);
    assert.deepEqual(await t.page.locator('.spectrum .band:not(.idle)').allInnerTexts(), ['Blue', 'NIR', 'SWIR 1']);
    assert.equal(await t.page.locator('.channels path').count(), 3);
    await t.page.click('#view');
    assert.deepEqual(await t.page.locator('[data-name="Plants glow red"] .channel-note').innerText().then((x) => x.trim().split(/\s+/)), ['NIR', 'red', 'green']);
    await t.shot('views');
    await t.page.keyboard.press('b');
    await t.page.keyboard.press('Enter');
    assert.match(await t.page.locator('#view').innerText(), /Built-up ground/);
    assert.equal(await t.page.locator('.menu-list').count(), 0);
    assert.equal(await t.page.locator('.on-hills').count(), 1, 'an index says what slopes do to it');
    assert.equal(await lights().then((x) => x.length), 0);
    assert.match(await t.page.locator('.one-score').innerText(), /shortwave infrared 1 − near-infrared/);
    await t.shot('built-up');
    // Every paper opens in a new tab.
    const links = await t.page.locator('.papers a').evaluateAll((all) => all.map((a) => [a.href, a.target]));
    assert.ok(links.length > 0 && links.every(([href, target]) => href.startsWith('https://') && target === '_blank'));

    await t.page.click('text=Mix your own bands');
    await t.page.click('text=1 band');
    await t.page.selectOption('#mix-0', 'nir');
    assert.equal(await t.page.locator('#mix-1').count(), 0);
    assert.equal(await t.page.locator('#contrast').count(), 0, 'a single band has its own range instead');
    const plain = await t.map();
    await t.page.click('#layer-ramp');
    await t.page.click('[role=option]:has-text("Viridis")');
    const coloured = await t.map();
    assert.notEqual(plain, coloured);
    await t.page.click('text=Reverse');
    assert.notEqual(await t.map(), coloured);
    await t.page.click('text=Reverse');
    const usual = Number(await t.page.inputValue('#layer-high-value'));
    await t.page.click('.clips button:has-text("5%")');
    const high = Number(await t.page.inputValue('#layer-high-value'));
    assert.ok(high < usual, `${high} is below ${usual}`);
    await t.page.fill('#layer-low-value', '20');
    await t.page.press('#layer-low-value', 'Enter');
    await t.page.fill('#layer-high-value', '30');
    await t.page.press('#layer-high-value', 'Enter');
    assert.equal(await t.page.inputValue('#layer-low-value'), '20');
    assert.equal(await t.page.locator('.clips .on').count(), 0);
    // Handles work from the keyboard too.
    await t.page.press('#layer-high', 'ArrowRight');
    assert.ok(Number(await t.page.inputValue('#layer-high-value')) >= 30);
    const before = await t.map();
    await t.page.click('#layer-hide');
    assert.notEqual(await t.map(), before);
    await t.shot('one');
    // The band keeps its colours when the user looks at something else and comes back.
    await t.page.click('text=2 bands');
    assert.equal(await t.page.locator('.layer').count(), 0);
    await t.page.selectOption('#mix-1', 'swir1');
    await t.page.selectOption('#mix-pair', 'green-magenta');
    assert.match(await t.panel(), /Green where near-infrared is stronger, and magenta where shortwave infrared 1 is stronger/);
    await t.shot('two');
    await t.page.click('text=1 band');
    assert.match(await t.page.locator('#layer-ramp').innerText(), /Viridis/);
    // It goes into the picture and the recipe.
    await t.page.click('.steps button >> nth=4');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.deepEqual(recipe.view.bands, ['nir']);
    assert.equal(recipe.view.colour_ramp, 'viridis');
    assert.equal(recipe.view.colours_from, 0.2);
    assert.equal(recipe.view.values_outside, 'hidden');
    await t.download('#save-picture');
    await t.page.click('.steps button >> nth=2');
    await t.page.click('text=Put the usual colours and range back');
    assert.match(await t.page.locator('#layer-ramp').innerText(), /Usual colours/);
    await t.page.click('text=Suggested views');
    assert.match(await t.page.locator('#view').innerText(), /Built-up ground/, 'back to the view that was open before');
  },

  /** An index of one's own: two bands, a published one, and any formula. */
  async index(t) {
    await t.practice(false);
    await t.page.click('text=Make your own index');
    assert.match(await t.panel(), /This is plant health \(NDVI\)/);
    await t.page.selectOption('#pair-1', 'swir1');
    assert.match(await t.panel(), /This is moisture \(NDMI\)/);
    await t.page.click('[aria-label="Swap the two bands"]');
    assert.match(await t.panel(), /This is built-up ground \(NDBI\)/);
    await t.page.selectOption('#pair-1', 'blue');
    assert.match(await t.panel(), /SWIR1 is stronger/);
    await t.shot('pair');

    await t.page.click('text=Type any formula');
    await t.page.click('#published');
    await t.page.click('[role=option]:has-text("CIg")');
    assert.equal(await t.page.inputValue('#formula'), 'NIR / green - 1');
    await t.page.waitForSelector('.papers a:has-text("Gitelson and others 2003")');
    const cig = await t.map();
    assert.match(await t.page.locator('.on-hills').innerText(), /cancels most of the difference in light/);
    await t.page.fill('#formula', 'NIR - green');
    await t.page.waitForSelector('.on-hills:has-text("does not cancel")');
    await t.shot('hills');
    await t.page.fill('#formula', 'NIR / green - 1');
    await t.page.waitForSelector('.on-hills:has-text("cancels most")');
    assert.equal(await t.map(), cig);
    // Half a formula is explained, and the last good picture stays.
    await t.page.fill('#formula', '(NIR - red) / (NIR + ');
    await t.page.waitForSelector('.wrong:has-text("Something is missing after")');
    assert.equal(await t.map(), cig);
    await t.page.fill('#formula', 'NIR + infared');
    await t.page.waitForSelector('.wrong:has-text("does not know “infared”")');
    await t.page.fill('#formula', 'Mine = (B8 - B4) / ');
    await t.page.click('.keys-pad >> text=SWIR1');
    await t.page.waitForSelector('.formula:has-text("(NIR − red) ÷ SWIR1")');
    assert.notEqual(await t.map(), cig);
    // Pressed straight after typing, before the page has caught up with the name.
    await t.page.evaluate(() => {
      const name = document.querySelector('#index-name');
      name.value = 'Marks';
      name.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#keep-index').click();
    });
    await t.page.waitForSelector('#keep-index:has-text("Saved")');
    await t.shot('formula');
    await t.page.click('text=Suggested views');
    await t.see('Marks');

    // Leaving in the middle of typing does not bring the index back over the next view, however quickly it happens.
    await t.page.evaluate(async () => {
      document.querySelector('#way-index').click();
      await new Promise((done) => setTimeout(done));
      const formula = document.querySelector('#formula');
      formula.value += ' + 0';
      formula.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#way-ready').click();
    });
    await t.page.waitForTimeout(700);
    assert.equal(await t.page.locator('#way-ready[aria-selected=true]').count(), 1);

    // It is a score like any other: Highlight, its colours, Compare and the files all take it.
    await t.page.click('text=Make your own index');
    await t.page.click('#index-highlight');
    assert.match(await t.page.locator('#more-scores').innerText(), /Marks/);
    await t.run();
    assert.match(await t.panel(), /Marks/);
    const plain = await t.map();
    await t.page.click('text=Colours and range');
    await t.page.click('#score-ramp');
    await t.page.click('[role=option]:has-text("Magma")');
    assert.notEqual(await t.map(), plain);
    await t.shot('highlight');
    await t.page.click('text=Next: download');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.equal(recipe.result.formula, '(NIR − red) ÷ SWIR1 + 0');
    assert.equal(recipe.result.colours.colour_ramp, 'magma');
    await t.page.click('.steps button >> nth=3');
    await t.page.click('.back');
    await t.method('Compare');
    await t.page.click('text=Use the practice image from January 2020');
    await t.page.waitForSelector('#run:not([aria-disabled])');
    await t.page.click('#more-scores');
    await t.page.click('[role=option]:has-text("CIg")');
    await t.run();
    assert.match(await t.panel(), /Change in chlorophyll, green/);
    // What was kept is there on the next visit.
    t.page.on('dialog', (d) => d.accept());
    await t.page.reload();
    await t.practice(false);
    await t.see('Marks');
  },

  /** The long list of published indices: found by word, by topic and by two spots, and taken to wherever an index is asked for. */
  async catalogue(t) {
    const cards = () => t.page.locator('.index-list:not(.missing) .index-card').evaluateAll((all) => all.map((e) => e.dataset.index));
    const open = (id) => t.page.click(`.index-list:not(.missing) [data-index="${id}"]`);
    await t.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await t.practice(false);
    const first = await t.map();
    await t.page.locator('#browse-indices').scrollIntoViewIfNeeded();
    const was = await t.page.locator('.panel .body').evaluate((e) => e.scrollTop);
    await t.page.click('#browse-indices');
    await t.page.waitForSelector('h1:text-is("Find an index")');
    await t.page.waitForSelector('#library-credit a:text-is("Awesome Spectral Indices")');
    assert.match(await t.page.locator('#library-credit').innerText(), /Montero and others 2023, MIT licence/);
    assert.equal((await cards())[0], 'NDVI', 'the usual ones first');
    await tipped(t, 'The list of indices');
    await answered(t, 'The list of indices');
    await t.shot('list');
    // Every small picture shows ground.
    const empty = await t.page.locator('.index-card canvas').evaluateAll((all) => all.filter((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 4 === 3).some((a) => a === 0)).length);
    assert.equal(empty, 0);

    // By a word, and by a topic. A click shows it on the map, and Look keeps it.
    await t.page.fill('#find-index', 'moisture');
    assert.ok((await cards()).includes('MSI'));
    await open('MSI');
    await t.page.waitForSelector('.about-index .lesson');
    assert.notEqual(await t.map(), first);
    const about = await t.page.locator('.about-index').innerText();
    assert.match(about, /SWIR1 ÷ NIR/);
    assert.match(about, /Findspot has not tested this index/);
    // The page on it explains the bands, the formula, what it gives on common ground, and where it misleads.
    assert.deepEqual(await t.page.locator('.lesson h4').allInnerTexts(), ['Why these bands', 'How the formula works', 'What it gives on common ground', 'Where it misleads']);
    assert.deepEqual(await t.page.locator('.lesson .curves text.on').allTextContents(), ['NIR', 'SWIR1'], 'the bands it uses are marked');
    assert.deepEqual(await t.page.locator('.lesson-scores th').allInnerTexts().then((x) => x.map((y) => y.trim())), ['Dry, bare soil', 'Thin, dry plants', 'Clear water', 'Green crop']);
    assert.match(about, /Montero and others 2023/);
    await tipped(t, 'One index');
    await t.shot('one');
    await t.page.click('#copy-references');
    await t.page.waitForSelector('#copy-references:text-is("Copied")');
    assert.match(await t.page.evaluate(() => navigator.clipboard.readText()), /^Hunt[^]*https:\/\/doi\.org\/[^]*Montero, D\.[^]*10\.1038\/s41597-023-02096-0$/);
    await t.page.fill('#find-index', 'nothing like this');
    await t.page.waitForSelector('.note:has-text("No index matches that")');
    await t.page.click('.library >> text=Clear');
    await t.page.click('.topics >> text=Snow');
    assert.ok((await cards()).includes('S3'));
    await t.page.click('.topics >> text=All');
    await t.page.click('#order-name');
    const names = await cards();
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en')));
    assert.equal(names.length, 20);
    await t.page.click('#more-indices-shown');
    assert.equal((await cards()).length, 40);
    // What this image cannot make stays in sight, with the reason and the source.
    await t.page.click('#missing-indices');
    await t.page.click('.missing [data-index="CARI"]');
    assert.match(await t.page.locator('.missing').innerText(), /Needs a spectrometer[^]*Why these bands[^]*carotenoids[^]*Zhou and others 2017/);
    await tipped(t, 'Indices that this image cannot make');
    await t.shot('missing');
    await t.page.click('#missing-indices');

    // By two spots on the map, which can be clicked while the list is open. The page of an index then sets them beside common ground.
    await t.page.click('#order-apart');
    await t.page.waitForSelector('#need-spots');
    await t.clickImage(0.55, 0.745);
    await t.clickImage(0.72, 0.4);
    await t.page.waitForSelector('#apart-note');
    assert.match(await t.page.locator('#order-apart').innerText(), /Tells A from B/);
    const shares = await t.page.locator('.index-gap > i > i').evaluateAll((all) => all.map((e) => Math.round(parseFloat(e.style.width) / 5)));
    assert.ok(shares[0] >= 18, 'water and forest lie at the two ends of the best score');
    assert.deepEqual(shares, [...shares].sort((a, b) => b - a));
    await tipped(t, 'Indices by two spots');
    await t.shot('apart');
    const water = await cards();
    // Another pair gives another order.
    await t.clickImage(0.1, 0.72);
    assert.notDeepEqual(await cards(), water);
    assert.match(await t.page.locator('#order-apart').innerText(), /Tells B from C/);
    // Going back finds the panel and the map as they were. What was opened in the list was only a look.
    await t.page.click('#library-back');
    assert.ok(Math.abs((await t.page.locator('.panel .body').evaluate((e) => e.scrollTop)) - was) < 2);
    await t.page.click('.spot-card >> text=Clear');
    await t.page.mouse.move(5, 5);
    assert.equal(await t.map(), first);
    for (const [x, y] of [[0.55, 0.745], [0.72, 0.4], [0.1, 0.72]]) await t.clickImage(x, y);
    // To keep one, the user takes it.
    await t.page.click('#browse-indices');
    await t.page.fill('#find-index', 'MSI');
    await open('MSI');
    await t.page.click('#take-index');
    assert.match(await t.page.locator('#view').innerText(), /Moisture Stress Index\s*MSI/);
    assert.match(await t.panel(), /Hunt/);
    await t.shot('look');
    // The card of the spots leads to the same order.
    await t.page.click('#sort-indices');
    await t.page.waitForSelector('#apart-note');
    await t.page.fill('#find-index', 'GVMI');
    await open('GVMI');
    assert.equal(await t.page.locator('.lesson-scores tr:has-text("Your spot")').count(), 3);
    await t.page.click('#take-index');
    assert.match(await t.page.locator('#view').innerText(), /Global Vegetation Moisture Index/);
    // Its page is there on Look too, folded up until somebody wants it.
    assert.equal(await t.page.locator('.lesson:visible').count(), 0);
    await t.page.click('text=How this index works');
    await t.page.waitForSelector('.lesson .curves');
    await tipped(t, 'Look, with the page of an index');
    await t.shot('lesson');

    // Its formula can be changed, and is still known for what it is.
    await t.page.click('#browse-indices');
    await t.page.fill('#find-index', 'WDRVI');
    await open('WDRVI');
    await t.page.click('#change-index');
    assert.match(await t.page.inputValue('#formula'), /^\(0\.1 \* NIR - red\)/);
    assert.match(await t.panel(), /This is wide dynamic range vegetation index \(WDRVI\)/);
    await t.page.click('#browse-indices');
    await t.page.fill('#find-index', 'BNDVI');
    await open('BNDVI');
    await t.page.click('#take-index');
    assert.equal(await t.page.inputValue('#formula'), '(NIR - blue) / (NIR + blue)');
    await t.page.click('text=Suggested views');

    // Layers, Highlight and Compare take one too.
    await t.page.click('#add-layer');
    await t.page.click('#more-layers');
    await t.page.fill('#find-index', 'EVI2');
    await open('EVI2');
    await t.page.click('#take-index');
    assert.match(await t.page.locator('.layers-window').innerText(), /Two-Band Enhanced Vegetation Index/);
    await t.page.click('#next');
    await t.method('Highlight');
    await t.page.click('#browse-indices');
    await tipped(t, 'The list of indices, from Highlight');
    await t.page.fill('#find-index', 'EMBI');
    await open('EMBI');
    await t.shot('highlight');
    await t.page.click('#take-index');
    assert.match(await t.page.locator('#more-scores').innerText(), /Enhanced Modified Bare Soil Index/);
    await t.run();
    assert.match(await t.panel(), /Enhanced Modified Bare Soil Index/);
    await t.page.click('.steps button:has-text("Download")');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.match(recipe.result.formula, /SWIR1/);
    assert.match(recipe.result.formula_from[0], /https:\/\/doi\.org\//);
    assert.match(recipe.result.formula_from[1], /^Montero, D\./);
    await t.page.click('.steps button:has-text("Analyse")');
    await t.page.click('.back');
    await t.method('Compare');
    await t.page.click('text=Use the practice image from January 2020');
    await t.page.waitForSelector('#run:not([aria-disabled])');
    await t.page.click('#browse-indices');
    await t.page.fill('#find-index', 'MSI');
    await open('MSI');
    await t.page.click('#take-index');
    // Leaving for another step puts the list away.
    await t.page.click('#browse-indices');
    await t.page.click('.steps button:has-text("Look")');
    await t.page.waitForSelector('text=Take a look around');
    await t.page.click('.steps button:has-text("Analyse")');
    await t.run();
    assert.match(await t.panel(), /Change in moisture stress index/i);
    // What was looked at is there on the next visit.
    t.page.on('dialog', (d) => d.accept());
    await t.page.reload();
    await t.practice(false);
    await t.see('Moisture Stress Index');
    // Help cites the catalogue and every paper behind it.
    await t.page.click('header >> text=Help');
    await t.page.click('text=/The \\d+ papers behind its indices/');
    assert.ok((await t.page.locator('.help .references li').count()) > 330);
    await t.shot('help');
  },

  /** Every method names its sources, whatever the user has folded away or switched off, and so does every result. */
  async reading(t) {
    await t.practice();
    const cited = () => t.page.locator('.panel .papers a:visible').allInnerTexts();
    const names = await t.page.locator('.methods strong').allInnerTexts();
    assert.equal(names.length, 13);
    await t.page.click('header >> text=Prompts on');
    for (const [i, name] of names.entries()) {
      await t.page.locator('.methods button').nth(i).click();
      const unfolded = t.page.locator('.panel details[open] > summary');
      while (await unfolded.count()) await unfolded.first().click();
      assert.ok((await cited()).length >= 2, `sources of ${name}, with everything folded`);
      for (const title of ['Fine settings', 'What exactly is calculated']) {
        const part = t.page.locator(`.panel details:has(summary:text-is("${title}"))`);
        if (!(await part.count())) continue;
        await part.locator('summary').click();
        assert.ok(await part.locator('.papers a:visible').count() > 0, `sources of ${name}, ${title}`);
      }
      await tipped(t, `${name}, everything open`);
      await t.page.click('.back');
    }
    // A result says what to read about the method, and about the score it used.
    const run = async (name) => {
      await t.method(name);
      await t.page.click('#run');
      await t.page.waitForSelector('.papers.brief');
      await t.idle();
      return t.page.locator('.papers.brief').innerText();
    };
    assert.match(await run('Highlight'), /^Read more: Jolliffe and Cadima 2016, Peña-Villasenín/);
    await t.page.selectOption('#again', 'ndvi');
    await t.page.waitForSelector('.papers.brief a:text-is("Tucker 1979")');
    await t.page.hover('.papers.brief a:text-is("Tucker 1979")');
    await t.page.waitForSelector('.tip:has-text("Where this index comes from. Tucker")');
    await t.shot('result');
    await t.page.click('.back');
    assert.match(await run('Unmix'), /Keshava and Mustard 2002/);
    await t.page.click('.back');
    assert.match(await run('Shapes'), /Zingman and others 2016/);
  },

  /** Bands that only a few indices need are read when the list of indices is open, and a reading that fails can be tried again. */
  async morebands(t) {
    const asked = [];
    let down = true;
    await archive(t.page, ['2024-02-15', '2025-02-15'], (day, asset) => (asked.push(asset), photograph(Number(day.slice(0, 4)), Number(day.slice(5, 7)), asset)));
    await t.page.route(/files\.test\/.*\/rededge2\.tif/, (r) => (down ? r.abort() : r.fallback()));
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    await t.page.click('#next');
    await t.page.click('[data-source=sentinel2]');
    await t.page.fill('#date-from', '2025-01-01');
    await t.page.fill('#date-to', '2025-02-28');
    await t.page.click('.pictures button >> nth=0');
    await t.page.waitForSelector('text=Take a look around');
    await t.idle();
    assert.ok(asked.includes('red') && !asked.some((a) => ['rededge2', 'rededge3', 'nir08'].includes(a)), 'the picture opens without the bands that few people need');

    await t.page.click('#browse-indices');
    await t.page.waitForSelector('#read-more-bands:text-is("Try again")');
    assert.match(await t.page.locator('#more-bands').innerText(), /The bands for 30 of these could not be read/);
    await tipped(t, 'The list of indices, with bands missing');
    await t.page.fill('#find-index', 'S2REP');
    await t.page.click('[data-index="S2REP"]');
    assert.equal(await t.page.getAttribute('#take-index', 'aria-disabled'), 'true');
    // Everything about it can be read meanwhile.
    assert.match(await t.page.locator('.lesson').innerText(), /The steep climb from red to near-infrared[^]*Dry, bare soil/);
    await t.shot('waiting');
    t.errors.length = 0;
    down = false;
    const before = await t.map();
    await t.page.click('#read-more-bands');
    await t.page.waitForSelector('#take-index:not([aria-disabled])');
    assert.equal(await t.page.locator('#more-bands').count(), 0);
    assert.notEqual(await t.map(), before, 'it shows on the map as soon as its bands are there');
    assert.deepEqual(await t.page.locator('.lesson .curves text.on').allTextContents(), ['Red', 'RE', 'RE2', 'RE3']);
    await tipped(t, 'An index of bands read later');
    await t.shot('read');
    await t.page.click('#take-index');
    assert.match(await t.page.locator('#view').innerText(), /Sentinel-2 Red-Edge Position/);
    // Its scores mean nothing beyond the wavelengths of leaves, so the colours keep to those.
    assert.deepEqual(await Promise.all(['#layer-low-value', '#layer-high-value'].map((x) => t.page.inputValue(x).then(Number))), [705, 735]);

    // Highlight and Compare work it out too, and Compare reads the same bands for its second date.
    await t.page.click('#next');
    await t.method('Highlight');
    await t.page.locator('#more-scores').click();
    await t.page.click('[role=option]:has-text("Sentinel-2 Red-Edge Position")');
    await t.run();
    await t.page.click('.steps button:has-text("Download")');
    const recipe = JSON.parse((await t.download('#save-recipe')).data);
    assert.deepEqual(recipe.image.bands_read_for_indices, ['rededge2', 'rededge3', 'nirNarrow']);
    await t.page.click('.steps button:has-text("Analyse")');
    await t.page.click('.back');
    await t.method('Compare');
    asked.length = 0;
    await t.page.click('.pictures button >> nth=0');
    await t.page.waitForSelector('text=Choose another date');
    await t.page.click('#browse-indices');
    await t.page.fill('#find-index', 'S2REP');
    await t.page.click('[data-index="S2REP"]');
    await t.page.click('#take-index');
    await t.run();
    assert.ok(asked.includes('rededge3'), 'the second date gets the bands as well');
    assert.equal(await t.page.locator('.panel h1').innerText(), 'Change in Sentinel-2 red-edge position');
    assert.match(await t.panel(), /Dropped a lot\s+2%[^]*No clear change\s+98%/, 'only the clearing changed');
    await t.shot('compare');
  },

  /** Every control on every screen must explain itself. */
  async tips(t) {
    const check = (screen) => tipped(t, screen);
    const answers = (screen) => answered(t, screen);
    await check('Place');
    // Findspot introduces itself first, unless the prompts are off.
    assert.match(await t.page.locator('#welcome').innerText(), /^See what the eye cannot/);
    await t.page.click('header >> text=Prompts on');
    assert.equal(await t.page.locator('#welcome').count(), 0);
    await t.page.click('header >> text=Prompts off');
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    await t.page.click('#next');
    await check('Image, all sources');
    await answers('Image, all sources');
    await t.page.click('[data-source=sentinel2]');
    await t.page.waitForSelector('text=The image archive is not answering');
    await t.page.click('text=About this source');
    await check('Image, one source');
    await answers('Image, one source');
    await t.page.click('.steps button >> nth=0');
    await t.practice(false);
    await check('Look');
    await answers('Look');
    await t.page.click('#view');
    await check('Look, the list of views');
    assert.equal(await t.page.locator('[role=option]:not([data-tip])').count(), 0);
    await t.page.keyboard.press('Escape');
    await t.page.click('text=Mix your own bands');
    for (const n of ['2 bands', '1 band', '3 bands']) {
      await t.page.click(`text=${n}`);
      await check(`Look, ${n}`);
      await answers(`Look, ${n}`);
    }
    await t.page.click('text=Make your own index');
    await check('Look, two bands compared');
    await answers('Look, two bands compared');
    await t.page.click('text=Type any formula');
    await t.page.click('#published');
    await check('Look, published indices');
    await t.page.keyboard.press('Escape');
    await t.page.click('#keep-index');
    await check('Look, a formula');
    await t.page.click('#next');
    await check('Analyse');
    assert.equal(await t.page.locator(ON_ANALYSE).count(), 1);
    await answers('Analyse');
    for (const name of ['Highlight', 'Group', 'Teach', 'Compare', 'Shapes', 'Outline', 'Find alike']) {
      await t.method(name);
      for (const title of ['Fine settings', 'What exactly is calculated']) {
        const more = t.page.locator(`details:has(summary:text-is("${title}"))`);
        if ((await more.count()) && !(await more.evaluate((d) => d.open))) await more.locator('summary').click();
      }
      await check(name);
      await answers(name);
      await t.shot(name.toLowerCase());
      await t.page.click('.back');
    }
    await t.page.click('.steps button >> nth=4');
    await check('Download');
    await answers('Download');
    await t.page.click('header >> text=Help');
    await check('Help');
    await t.shot('help');
    // A tip inside the help window lies above it.
    const link = t.page.locator('.help a:visible').first();
    // Scrolling closes a tip, so the window has to stand still before the pointer comes.
    await link.scrollIntoViewIfNeeded();
    await t.page.waitForTimeout(200);
    await link.hover();
    await t.page.waitForSelector('.tip');
    assert.equal(await t.page.locator('.tip').evaluate((e) => e.matches(':popover-open')), true);
    await t.page.click('text=Got it');
    // Tips stand beside the panel and never cover it.
    await t.page.hover('.steps button >> nth=3');
    await t.page.waitForSelector('.tip.at-right');
    const [tip, panel] = [await t.page.locator('.tip').boundingBox(), await t.page.locator('.panel').boundingBox()];
    assert.ok(tip.x >= panel.x + panel.width);
  },

  /** The graphics card must count votes exactly as the processor does. Chrome imitates a card where there is none. */
  async graphics(t) {
    const entry = join(tmpdir(), 'findspot-graphics.ts');
    writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'src/worker/graphics.ts'))}; export * from ${JSON.stringify(join(root, 'src/core/forest.ts'))};`);
    const [{ output }] = await build({ root, configFile: false, logLevel: 'error', build: { write: false, minify: false, target: 'es2022', lib: { entry, formats: ['es'] } } });
    const said = await t.page.evaluate(async (code) => {
      const { graphicsCard, graphicsHelper, trainForest, applyForest } = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      if (!(await graphicsCard(true))) return 'no card';
      if (await graphicsCard()) return 'took an imitation for a real card';
      // Three kinds of ground in four bands, with a hole in the picture.
      const size = 60_000;
      let seed = 1;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const kind = Uint8Array.from({ length: size }, () => random() * 3);
      const bands = Array.from({ length: 4 }, (_, b) => Float32Array.from(kind, (k) => ((k * (b + 1)) % 3) * 0.05 + random() * 0.15));
      const mask = Uint8Array.from({ length: size }, (_, i) => (i > 20_000 && i < 29_000 ? 0 : 1));
      const rows = Array.from({ length: 300 }, (_, i) => i * 50);
      const { trees } = trainForest({ x: Float32Array.from(rows.flatMap((i) => bands.map((b) => b[i]))), y: Uint8Array.from(rows, (i) => kind[i]), group: Int32Array.from(rows), features: 4, classes: 3 }, { trees: 60 });
      const pieces = [[0, 7_000], [7_000, 25_000], [25_000, 28_000], [28_000, size]].map(([from, to]) => ({ from, to }));
      const card = { labels: new Uint8Array(size), unsure: new Uint8Array(size) };
      let done = 0;
      await graphicsHelper(true).label(
        trees,
        ({ from, to }) => ({ bands: bands.map((b) => b.slice(from, to)), mask: mask.slice(from, to) }),
        (out, { from }) => (card.labels.set(out.labels, from), card.unsure.set(out.unsure, from)),
      )({ left: pieces, pace: () => 0, done: () => done++ });
      const cores = applyForest({ trees }, bands, mask);
      const differ = (key) => cores[key].filter((v, i) => v !== card[key][i]).length;
      return { done, labels: differ('labels'), unsure: differ('unsure'), sure: cores.unsure.filter((v) => v).length };
    }, output[0].code);
    if (said === 'no card') return console.log('        this Chrome has no graphics card and does not imitate one, so nothing was compared');
    assert.deepEqual({ ...said, sure: 0 }, { done: 4, labels: 0, unsure: 0, sure: 0 });
    assert.ok(said.sure > 100, 'the trees should disagree somewhere, or this compares little');
  },

  async small(t) {
    await t.page.setViewportSize({ width: 390, height: 800 });
    await t.page.waitForSelector('text=Findspot needs a bigger screen');
    assert.equal(await t.page.locator('.workspace').isVisible(), false);
    await t.shot('phone');
  },

  /** The whole of an accuracy assessment with random check points, from an empty window to the saved table. */
  async accuracy(t) {
    const w = t.page.locator('.accuracy');
    await t.practice();
    await t.page.click('#open-accuracy');
    assert.match(await w.innerText(), /There is no map to test yet/);
    await t.method('Group');
    await t.page.locator('#groups').fill('3');
    await t.run();
    await tipped(t, 'accuracy, map');
    await answered(t, 'accuracy, map');
    await t.shot('map');

    // The points come from every class, and the map hides while the user says what is there.
    await t.page.click('#accuracy-next');
    await t.page.locator('#points').fill('60');
    await tipped(t, 'accuracy, ground truth');
    await t.shot('plan');
    const covered = () => t.page.evaluate(() => Boolean(window.findspotMap.getLayer('result')));
    const zoom = () => t.page.evaluate(() => window.findspotMap.getZoom());
    const [before] = [await zoom()];
    await t.page.click('#place-points');
    assert.equal(await covered(), false, 'the answer of the map is hidden');
    await t.settle();
    assert.ok((await zoom()) > before + 2, 'close enough to see a pixel');
    await tipped(t, 'accuracy, asking');
    await t.shot('asking');
    const at = () => t.page.locator('#asking-at').innerText();
    for (let i = 0; i < 40; i++) await t.page.keyboard.press(['1', '2', '3', '2', '1', '0'][i % 6]);
    assert.equal(await at(), 'Point 41 of 60');
    // A slip can be mended, and the questions then go on where they stopped.
    await t.page.keyboard.press('Backspace');
    assert.equal(await at(), 'Point 40 of 60');
    await t.page.locator('.answers button').nth(2).click();
    assert.equal(await at(), 'Point 41 of 60');
    await t.page.click('#stop-asking');
    await t.settle();
    assert.equal(await covered(), true, 'the map is back');
    assert.ok(Math.abs((await zoom()) - before) < 0.01, 'and so is the view');
    assert.match(await w.innerText(), /40 of 60 points answered/);
    await t.shot('stopped');
    await t.page.click('#more-points');
    assert.match(await w.innerText(), /40 of 110 points answered/);

    // Everything in the table is worked out here once more, from the files that the page saves.
    await t.page.click('#accuracy-next');
    await tipped(t, 'accuracy, matrix');
    await answered(t, 'accuracy, matrix');
    await t.shot('matrix');
    await t.page.click('#part-report');
    await tipped(t, 'accuracy, report');
    assert.match(await t.page.locator('#report-text').innerText(), /34 check points drawn at random within each class.*6 points could not be judged.*Overall accuracy is/);
    assert.equal((await recount(t)).length, 34);

    // A cell leads to its places. The rings go when the user is done.
    await t.page.click('.steps button:has-text("Analyse")');
    await t.page.click('#part-matrix');
    await t.page.locator('#matrix .miss button').first().click();
    await t.page.click('#look-first');
    await t.shot('cell');
    const rings = () => t.page.evaluate(() => window.findspotMap.querySourceFeatures('truth-ring').length);
    assert.ok((await rings()) > 0);
    await t.page.click('#look-done');
    await t.settle();
    assert.equal(await rings(), 0);
    // Closing the window keeps the work.
    await t.page.click('#close-accuracy');
    assert.equal(await w.count(), 0);
    await t.page.click('#open-accuracy');
    assert.match(await t.page.locator('#overall').innerText(), /%/);
  },

  /** What was made apart, used together: a study area, larger pixels, a support vector machine, a colour of one's own and the check of accuracy. */
  async together(t) {
    await t.drop({ 'Survey.kml': KML });
    await t.page.waitForSelector('.own-layers');
    await t.page.selectOption('.own-layers select', { label: 'City' });
    await t.page.click('text=Use as study area');
    await t.practice(false);
    const resample = async (metres) => {
      await t.page.locator('.more:not([open]) summary:has-text("Resample to another pixel size")').click({ timeout: 2000 }).catch(() => {});
      await t.page.fill('#pixel-size', String(metres));
      await t.page.click('#resample');
      await t.page.waitForSelector(`text=Resampled to ${metres} m pixels`);
      await t.idle();
    };
    await resample(20);
    await t.page.click('#next');
    await t.method('Teach');
    await openLand(t);
    await t.page.click('.choice:has-text("Support vector machine")');
    assert.equal(await t.page.locator('#stay-inside').isChecked(), true);
    await t.run();
    assert.match(await t.panel(), /Support vector machine classification[\s\S]*Only inside “City”, your study area/);
    assert.ok((await t.filled()).share < 0.3, 'nothing outside the city is mapped');

    // The questions beside the result lead to the accuracy window, at the part that they speak of.
    for (const [ask, link] of [['What would a specialist do next?', '.options button:has-text("Test it at random places")'], ['How far can I trust this?', '.to-accuracy']]) {
      await t.page.click(`.ask:has-text("${ask}")`);
      if (link !== '.to-accuracy') await t.shot('what-next');
      await t.page.locator('.prompts').locator(link).click();
      assert.match(await t.page.locator('.accuracy').innerText(), /Which map do you want to test\?[\s\S]*support vector machine/);
      await t.page.click('#close-accuracy');
      await t.page.click(`.ask:has-text("${ask}")`);
    }
    // The check points stay inside the study area, and the matrix has the colours of the map.
    await t.page.click('#open-accuracy');
    await t.page.locator('.keys li:has-text("Forest") input[type=color]').fill('#ff8000');
    await t.page.click('#accuracy-next');
    await t.page.locator('#points').fill('60');
    await t.page.click('#place-points');
    await t.settle();
    await t.shot('asking');
    for (let i = 0; i < 60; i++) await t.page.keyboard.press(['1', '1', '2', '3'][i % 4]);
    await t.page.click('#part-matrix');
    await t.page.locator('.keys li:has-text("Water") input[type=color]').fill('#ff00ff');
    const colours = await t.page.locator('#matrix tbody th .dot').evaluateAll((l) => l.map((e) => getComputedStyle(e).backgroundColor));
    assert.ok(colours.includes('rgb(255, 128, 0)') && colours.includes('rgb(255, 0, 255)'), `${colours}`);
    await tipped(t, 'the matrix of a map in a study area');
    await t.shot('matrix');
    const points = await recount(t);
    assert.equal(points.length, 60);

    // Another pixel size clears the maps and keeps the answers, which then test the next map.
    await t.page.click('.steps button:has-text("Look")');
    await resample(40);
    await t.page.click('#part-matrix');
    assert.match(await t.page.locator('.accuracy').innerText(), /There is no map to test yet/);
    await t.page.click('.steps button:has-text("Analyse")');
    if (await t.page.locator('.back').count()) await t.page.click('.back');
    await t.method('Teach');
    await t.page.click('.choice:has-text("Random forest")');
    await t.run();
    // Where the points fall is a matter of chance. One of them drops out only for a reason: an example of the map lies within two of the larger pixels, or it stands in a larger pixel that the edge of the city cuts through.
    const tested = await t.page.locator('.accuracy').innerText();
    const [judged, beside] = [/judged by (\d+) points/, /(\d+) points? beside examples that taught the map/].map((x) => Number(tested.match(x)?.[1] ?? 0));
    const fromEdge = ({ geometry: { coordinates: [lng, lat] } }) => Math.min(...[lng - 103.8435, 103.874 - lng].map((d) => d * 111_320 * Math.cos((lat * Math.PI) / 180)), ...[lat - 13.427, 13.456 - lat].map((d) => d * 110_640));
    const atEdge = points.filter((f) => fromEdge(f) < 45).length;
    assert.ok(judged > 0 && judged + beside <= 60 && judged + beside >= 60 - atEdge, `of 60 points ${judged} are judged and ${beside} stand beside examples, but only ${atEdge} stand at the edge`);
    await t.shot('another-map');
  },

  /** Points, areas and files as ground truth, the split, a map taught with one half and tested with the other. */
  async truth(t) {
    const w = t.page.locator('.accuracy');
    await t.practice();
    await t.page.click('#open-accuracy');
    await t.page.click('#part-truth');
    await t.page.click('.choice:has-text("Points you know")');
    for (const name of ['Forest', 'Water', 'Bare ground']) {
      await t.page.fill('#new-truth-class', name);
      await t.page.keyboard.press('Enter');
    }
    await t.shot('classes');
    // Clicks add points, a click on a point removes it, and undo brings it back.
    const count = async (n) => assert.equal(await t.page.locator('.places li').count(), n, `${n} places`);
    const mark = async (name, spots) => {
      await t.page.click(`.answers button:has-text("${name}")`);
      for (const p of spots) await t.clickImage(...p);
    };
    await t.page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    await mark('Forest', [[0.3, 0.1], [0.36, 0.14], [0.42, 0.1], [0.3, 0.24], [0.36, 0.3], [0.43, 0.35], [0.5, 0.2], [0.48, 0.3]]);
    await t.page.click('details:has-text("Your 8 points") summary');
    await count(8);
    await t.clickImage(0.3, 0.1);
    await count(7);
    await t.page.keyboard.press('Control+z');
    await count(8);
    await mark('Bare ground', [[0.23, 0.45], [0.2, 0.62], [0.3, 0.5], [0.27, 0.7], [0.1, 0.72], [0.34, 0.6], [0.15, 0.8], [0.2, 0.9]]);
    await tipped(t, 'accuracy, points');
    await t.shot('points');
    await t.page.click('.choice:has-text("Areas you draw")');
    await t.page.click('.answers button:has-text("Water")');
    for (const p of [[0.04, 0.38], [0.13, 0.38], [0.13, 0.42]]) await t.clickImage(...p);
    await t.page.mouse.move(...(await t.onScreen(0.04, 0.46)));
    await t.shot('drawing');
    await t.page.mouse.dblclick(...(await t.onScreen(0.04, 0.46)));
    await count(17);
    // Escape first drops the corners, and then stops.
    await t.clickImage(0.3, 0.44);
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.locator('.banner').count(), 1);
    await count(17);
    for (const p of [[0.03, 0.47], [0.1, 0.47], [0.1, 0.475], [0.03, 0.475]]) await t.clickImage(...p);
    await t.page.keyboard.press('Enter');
    await count(18);
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.locator('.banner').count(), 0);
    await tipped(t, 'accuracy, areas');
    await answered(t, 'accuracy, areas');

    // Half of them teach. The samples go to a file and come back from it with their classes and their part in the test.
    await t.page.click('#accuracy-next');
    await t.page.locator('#train-share').fill('0.7');
    await t.page.click('#split-places');
    await tipped(t, 'accuracy, split');
    await answered(t, 'accuracy, split');
    await t.shot('split');
    const rows = () => t.page.locator('.accuracy .plan tbody tr').allInnerTexts();
    const before = await rows();
    assert.deepEqual(before.map((r) => r.trim().split(/\s*\t\s*/)), [['Forest', '6', '2'], ['Water', '1', '1'], ['Bare ground', '6', '2']]);
    await t.page.click('#part-report');
    const json = await t.download('#report-geojson');
    const kml = await t.download('#report-kml');
    assert.match(json.name, /samples.*\.geojson$/);
    const features = JSON.parse(json.data).features;
    assert.deepEqual([features.length, features.filter((f) => f.geometry.type === 'Polygon').length, features.filter((f) => f.properties.use === 'training').length], [18, 2, 13]);
    for (const [name, file] of [['Back.geojson', json], ['Again.kml', kml]]) {
      await t.page.click('#part-truth');
      await t.page.click('.choice:has-text("Areas you draw")');
      await t.page.click('#clear-places');
      await t.page.click('.choice:has-text("A file")');
      await t.drop({ [name]: file.data });
      assert.equal(await t.page.locator('#class-column').inputValue(), 'class');
      await tipped(t, `accuracy, ${name}`);
      if (name === 'Again.kml') await t.shot('file');
      await t.page.click('#take-file');
      await t.page.click('#part-split');
      assert.deepEqual(await rows(), before, name);
    }

    // The training places become Teach's examples, and the others test its map.
    await t.page.click('#to-teach');
    await t.page.waitForSelector('h1:has-text("Teach")');
    await t.shot('teach');
    await t.run();
    await t.page.click('#part-matrix');
    const total = async () => (await t.page.locator('#matrix tbody td button').allInnerTexts()).reduce((sum, n) => sum + Number(n.replace(/\D/g, '')), 0);
    assert.match(await w.innerText(), /These places were chosen, not drawn at random/);
    assert.ok((await total()) > 5, 'every pixel of an area counts');
    await t.page.click('.chips button:has-text("Count each area once")');
    assert.equal(await total(), 5);
    await tipped(t, 'accuracy, places');
    await t.shot('places');

    // Another map as ground truth: the same one with other numbers, and its upper part all forest.
    await t.page.click('.steps button:has-text("Download")');
    const image = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
    const [labels] = await image.readRasters();
    const [width, height] = [image.getWidth(), image.getHeight()];
    const [left, top] = image.getOrigin();
    const facts = JSON.parse((await t.download('#save-recipe')).data);
    const code = [0];
    for (const c of facts.result.classes) code[c.value] = { Forest: 10, Water: 80, 'Bare ground': 60 }[c.name];
    const pixels = Uint16Array.from(labels, (v, i) => (i < width * 200 ? 10 : code[v]));
    const agree = labels.reduce((n, v, i) => n + (v && pixels[i] === code[v] ? 1 : 0), 0) / labels.filter((v) => v).length;
    await t.page.click('#part-truth');
    await t.page.setInputFiles('#truth-map', { name: 'official.tif', mimeType: 'image/tiff', buffer: tiff({ width, height, pixels, left, top, size: 10, epsg: Number(facts.image.projection.slice(5)) }) });
    await t.page.waitForSelector('text=official.tif');
    await t.idle();
    // Its numbers are those of WorldCover, and tree cover is another word for forest.
    assert.equal(await t.page.locator('[aria-label="Class of Tree cover"] option:checked').innerText(), 'Forest');
    await tipped(t, 'accuracy, another map');
    await t.shot('raster');
    await t.page.click('#part-matrix');
    await t.page.click('.chips button:has-text("Another map")');
    await t.page.click('label[for=leave-taught]');
    assert.equal(await t.page.locator('#overall').innerText(), `${Math.round(agree * 100)}%`);
    assert.equal(await total(), labels.filter((v) => v).length);
    await t.shot('raster-matrix');

    // It can teach as well, and Teach can give up some of its own examples for the test.
    await t.page.click('#part-split');
    await t.page.click('#raster-points');
    assert.deepEqual((await rows()).map((r) => r.trim().split(/\s*\t\s*/).slice(0, 2)), [['Forest', '56'], ['Bare ground', '56'], ['Water', '51']]);
    const kept = async () => Number((await w.innerText()).match(/Teach has (\d+) examples/)[1]);
    const had = await kept();
    await t.page.click('#hold-back');
    assert.ok((await kept()) < had, 'some of its examples now test');
    await t.shot('held-back');
  },
};

/** Needs the internet, so it runs only when asked for. */
const online = {
  async live(t) {
    await t.page.fill('#place', 'Angkor Wat');
    await t.page.click('.search button');
    await t.page.waitForSelector('.found button');
    assert.match(await t.page.locator('.found button').first().innerText(), /Angkor Wat[\s\S]*Cambodia/);
    await t.shot('found');
    await t.page.click('.found button >> nth=0');
    await t.page.click('#next');
    await t.page.click('[data-source=sentinel2]');
    await t.page.waitForSelector('.pictures li');
    await t.page.waitForSelector('.thumb.ready');
    await t.page.waitForTimeout(4000);
    await t.shot('pictures');
    await t.page.click('.pictures button >> nth=0');
    await t.page.waitForSelector('text=Take a look around', { timeout: 90_000 });
    await t.idle();
    await t.shot('look');
    await t.page.click('#next');
    await t.method('Compare');
    await t.page.waitForSelector('.pictures li');
    await t.page.click('.pictures button >> nth=0');
    await t.page.waitForSelector('text=Choose another date', { timeout: 90_000 });
    await t.run();
    await t.shot('change');
  },

  /** Tree heights and satellite fingerprints of the practice image, from their archives. */
  async world(t) {
    await t.practice(false);
    await t.page.click('#look-trees');
    await t.page.waitForSelector('.tree-key', { timeout: 120_000 });
    await t.idle();
    await t.shot('trees');
    const seen = new Set();
    for (let x = 700; x < 980; x += 20) {
      await t.page.mouse.move(x, 440);
      seen.add(await t.page.locator('.under-pointer').innerText());
    }
    assert.ok([...seen].some((x) => /^Trees about \d+ m tall$/.test(x)), [...seen].join());
    await t.page.click('#next');
    await t.method('Teach');
    await openLand(t);
    await t.run();
    const score = async () => Number((await t.panel()).match(/it got (\d+) of 24 right/)[1]);
    const before = await score();
    await t.shot('without-fingerprints');
    await t.page.click('text=Add examples');
    await t.page.click('#fingerprints');
    await t.page.waitForFunction(() => /About \d+ MB to download/.test(document.querySelector('#fingerprint-size')?.textContent ?? ''));
    console.log(await t.page.locator('#fingerprint-size').innerText());
    await t.shot('switched-on');
    const began = Date.now();
    await t.page.click('#run');
    await t.page.waitForSelector('text=What it shows', { timeout: 200_000 });
    await t.idle();
    console.log(`${before} of 24 right without fingerprints, ${await score()} with them, ${((Date.now() - began) / 1000).toFixed(0)} s`);
    assert.match(await t.panel(), /Random forest classification with AlphaEarth embeddings[\s\S]*It relied most on satellite fingerprints/);
    assert.deepEqual(await t.page.locator('.stack .layer-name strong').allInnerTexts(), ['Land cover, random forest, with fingerprints', 'Land cover, random forest', 'Tree heights']);
    await t.shot('with-fingerprints');
  },

  /** Field boundaries around the practice image, from their archive. */
  async farms(t) {
    const { page } = t;
    await t.practice(false);
    await page.click('#look-fields');
    await page.waitForFunction(() => /traced by a model/.test(document.querySelector('#fields-state')?.textContent ?? ''), null, { timeout: 120_000 });
    const state = await page.locator('#fields-state').innerText();
    console.log(await page.locator('#fields strong').first().innerText(), state);
    assert.ok(Number(state.replace(/\D/g, '')) > 300, state);
    await t.shot('fields');
    const seen = new Set();
    for (let x = 480; x < 640; x += 3) {
      await page.mouse.move(x, 640);
      seen.add(await page.evaluate(() => document.querySelector('.under-pointer')?.innerText ?? ''));
    }
    assert.ok([...seen].some((x) => /Field of [\d.]+ ha/.test(x)), [...seen].join());
    await page.click('#fields .layer-name');
    await page.locator('#fields .about-fields summary').click();
    await t.shot('method');
  },

  /** The streets of the Roman town of Venta Icenorum, which showed in the crops of the dry summer of 2018. */
  async venta(t) {
    await t.page.fill('#place', '52.583, 1.291');
    await t.page.click('.found button');
    await t.page.click('#next');
    await t.page.click('[data-source=sentinel2]');
    await t.page.fill('#date-from', '2018-06-20');
    await t.page.fill('#date-to', '2018-07-15');
    await t.page.waitForSelector('.thumb.ready');
    await t.page.click('.pictures button >> nth=0');
    await t.page.waitForSelector('text=Take a look around', { timeout: 90_000 });
    await t.idle();
    await t.page.click('#next');
    await t.method('Seasonal change');
    await t.shot('explain');
    await t.page.fill('#season-from', '2018-03-01');
    await t.page.fill('#season-to', '2018-10-31');
    await t.page.waitForSelector('#run:not([aria-disabled])', { timeout: 120_000 });
    await t.shot('dates');
    await t.page.click('#run');
    await t.page.waitForSelector('text=What it shows', { timeout: 300_000 });
    await t.idle();
    await t.page.evaluate(() => window.findspotMap.jumpTo({ center: [1.2905, 52.583], zoom: 15.6 }));
    await t.page.click('#season-down');
    await t.settle();
    // A street that runs from north to south, and the field beside it.
    await t.page.mouse.click(734, 418);
    await t.page.mouse.click(786, 418);
    await t.shot('streets');
    const card = await t.page.locator('.season-card').innerText();
    assert.match(card, /A\s+Stood out clearly from 2\d June 2018 to \d August 2018, lower than the ground beside it/);
    assert.match(card, /B\s+Never clearly stood out/);
  },

  /** Threshold on a real image: Hickling Broad in Norfolk, a lake of about 1.3 square kilometres among reeds. */
  async broad(t) {
    const { page } = t;
    await page.fill('#place', '52.7400, 1.5800');
    await page.click('.found button');
    await page.click('#next');
    await page.click('[data-source=sentinel2]');
    await page.fill('#date-from', '2023-05-01');
    await page.fill('#date-to', '2023-09-30');
    await page.waitForSelector('.thumb.ready');
    await page.click('.pictures button >> nth=0');
    await page.waitForSelector('text=Take a look around', { timeout: 90_000 });
    await t.idle();
    await page.click('#next');
    await t.method('Threshold');
    await t.raster('Open water');
    await t.shot('settings');
    await t.run();
    await page.click('#drop-small');
    await page.waitForTimeout(400);
    await t.shot('water');
    const { features } = JSON.parse((await t.download('#polygons-geojson')).data);
    const water = features.map((f) => f.properties).filter((p) => p.name === 'Water').sort((a, b) => b.area_ha - a.area_ha);
    console.log(`${water.length} polygons of water, the largest ${water.slice(0, 3).map((p) => p.area_ha).join(', ')} ha`);
    await page.click('text=Change settings');
    await t.raster('Slope of the ground');
    await t.run();
    await page.click('#placing');
    await page.click('[role=option]:has-text("Slope classes of the FAO")');
    await page.waitForTimeout(600);
    await t.shot('slope');
    console.log(await page.locator('.range-keys').innerText());
  },

  /** Maiden Castle: a component on two dates, shapes from the slope of fine heights, and a component opened again. */
  async hillfort(t) {
    const { page } = t;
    await page.fill('#place', '50.6945, -2.4700');
    await page.click('.found button');
    await page.click('#next');
    await page.click('[data-source=sentinel2]');
    await page.fill('#date-from', '2023-05-01');
    await page.fill('#date-to', '2023-09-30');
    await page.waitForSelector('.thumb.ready');
    await page.click('.pictures button >> nth=0');
    await page.waitForSelector('text=Take a look around', { timeout: 90_000 });
    await t.idle();
    await page.click('#next');
    await t.method('Highlight');
    await t.run();
    await page.click('#component-2');
    await t.shot('component');
    await page.click('#component-view');
    console.log(await page.locator('#component-kept').innerText());
    await page.click('text=Next: download');
    const saved = await t.download('#save-tiff');
    await page.click('.steps button:has-text("Analyse")');
    await page.click('text=All methods');
    await t.method('Shapes');
    await page.check('#also-pca');
    await page.check('#also-slope');
    console.log(await page.locator('#slope-note').innerText());
    const began = Date.now();
    await page.click('#run');
    await page.waitForSelector('text=What it shows', { timeout: 200_000 });
    await t.idle();
    console.log(`shapes from components and slope: ${((Date.now() - began) / 1000).toFixed(0)} s`);
    await page.evaluate(() => { window.findspotMap.jumpTo({ center: [-2.47, 50.6945], zoom: 14.2 }); });
    await t.shot('shapes');
    await page.click('text=All methods');
    await t.method('Compare');
    await page.waitForSelector('.pictures li');
    await page.click('.pictures button >> nth=1');
    await page.waitForSelector('text=Choose another date', { timeout: 90_000 });
    await page.click('#more-scores');
    await page.click('[role=option]:has-text("PCA 2 of")');
    await t.run();
    assert.match(await t.panel(), /PCA 2 of \d+ \w+ 2023/);
    await t.shot('compared');
    await page.click('.steps button:has-text("Place")');
    await page.setInputFiles('#own-image', { name: 'renamed.tif', mimeType: 'image/tiff', buffer: saved.data });
    await page.waitForSelector('text=Is this right?');
    assert.match(await t.panel(), /It holds PCA component 2, from an image of \d+ \w+ 2023/);
    await page.click('#confirm-bands');
    await page.waitForSelector('text=Take a look around');
    await t.idle();
    await t.shot('reopened');
  },
};

/** Where a whole file opens coarsely, because the computer has little memory, and a part of it in full detail. */
const SMALL_COMPUTER = ['planet', 'resamplefile'];

async function tools(browser, name, address) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const errors = [];
  rmSync(join(shots, `${name}-FAILED.png`), { force: true });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/ERR_|Failed to load resource|TypeError: Failed to fetch/.test(m.text()) && errors.push(m.text()));
  if (!(name in online)) {
    await page.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname), (r) =>
      /\.(png|jpg)$/.test(new URL(r.request().url()).pathname) ? r.fulfill({ contentType: 'image/png', body: TILE, headers: { 'access-control-allow-origin': '*' } }) : r.abort(),
    );
  }
  // How finely images open depends on the memory of the computer, so every run pretends to have the same.
  await page.addInitScript((gigabytes) => Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => gigabytes }), SMALL_COMPUTER.includes(name) ? 1 : 8);
  await page.goto(`${address}?debug`);
  await page.waitForFunction(() => window.findspotMap?.loaded());
  const t = {
    page,
    errors,
    panel: () => page.locator('.panel').innerText(),
    idle: () => page.waitForFunction(() => !document.querySelector('.working')),
    settle: () => page.evaluate(() => new Promise((done) => (window.findspotMap.loaded() && !window.findspotMap.isMoving() ? done() : window.findspotMap.once('idle', done)))),
    async shot(label) {
      await t.settle();
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(shots, `${name}-${label}.png`) });
    },
    async practice(analyse = true) {
      await page.click('.practice');
      await page.waitForSelector('text=Take a look around');
      await t.idle();
      await page.waitForTimeout(200);
      await t.settle();
      if (analyse) await page.click('#next');
    },
    /** Picks one of the suggested views on the Look step. */
    async see(label) {
      await page.click('#view');
      await page.click(`[role=option] .choice-name:text("${label}")`);
      await page.waitForFunction((x) => document.querySelector('#view .choice-name').textContent.includes(x), label);
    },
    /** A fingerprint of what the map shows, to tell whether a control changed the picture. Leaves out the sides where tips and the layers stand. */
    async map() {
      await t.settle();
      await page.waitForTimeout(150);
      return createHash('sha1').update(await page.screenshot({ clip: MIDDLE })).digest('hex');
    },
    /** The mean shade of the map, 0 to 255, and how far it is on average from an earlier one. */
    async shades(before) {
      await t.settle();
      await page.waitForTimeout(150);
      const now = (await page.screenshot({ clip: MIDDLE })).toString('base64');
      return page.evaluate(
        async (pictures) => {
          const [a, b] = await Promise.all(
            pictures.map(async (p) => {
              const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${p}`)).blob());
              const c = new OffscreenCanvas(image.width, image.height).getContext('2d');
              c.drawImage(image, 0, 0);
              return c.getImageData(0, 0, image.width, image.height).data;
            }),
          );
          let [sum, apart] = [0, 0];
          for (let i = 0; i < a.length; i++) if (i % 4 < 3) (sum += a[i]), (apart += b ? Math.abs(a[i] - b[i]) : 0);
          return [(sum / a.length) * (4 / 3), (apart / a.length) * (4 / 3)];
        },
        [now, before].filter(Boolean),
      );
    },
    method: (label) => page.click(`.methods button:has(strong:text-is("${label === 'Highlight' ? 'Suggested start: Highlight' : label}"))`),
    /** Opens Highlight and picks one score, past the strongest patterns that it begins with. */
    async score(label) {
      await t.method('Highlight');
      await page.click(`.choice:has-text("${label}")`);
    },
    /** Chooses what the open method works on. */
    async raster(label) {
      await page.click('#raster');
      await page.locator(`.raster [role=option]:has(.choice-name:text-is("${label}"))`).first().click();
    },
    async run() {
      await page.click('#run');
      await page.waitForSelector('text=/What it shows|What the numbers mean/', { timeout: 90_000 });
      await t.idle();
    },
    async clickMap(x, y) {
      await page.mouse.click(x * 1440, y * 860);
    },
    /** Where a place in the image, given as shares of its width and height, is on the screen. */
    onScreen(x, y) {
      return page.evaluate(([fx, fy]) => {
        const m = window.findspotMap;
        const c = m.getSource('image').coordinates.map((p) => m.project(p));
        const top = [c[0].x + (c[1].x - c[0].x) * fx, c[0].y + (c[1].y - c[0].y) * fx];
        const low = [c[3].x + (c[2].x - c[3].x) * fx, c[3].y + (c[2].y - c[3].y) * fx];
        return [top[0] + (low[0] - top[0]) * fy, top[1] + (low[1] - top[1]) * fy];
      }, [x, y]);
    },
    async clickImage(x, y) {
      await page.mouse.click(...(await t.onScreen(x, y)));
    },
    async dragImage(from, to) {
      await page.mouse.move(...(await t.onScreen(...from)));
      await page.mouse.down();
      await page.mouse.move(...(await t.onScreen(...to)), { steps: 5 });
      await page.mouse.up();
    },
    /** Puts a place in the image in the middle of the map, this many levels closer than now. */
    async zoomTo(x, y, closer) {
      await page.evaluate(([fx, fy, z]) => {
        const m = window.findspotMap;
        const [nw, , se] = m.getSource('image').coordinates;
        m.jumpTo({ center: [nw[0] + (se[0] - nw[0]) * fx, nw[1] + (se[1] - nw[1]) * fy], zoom: m.getZoom() + z });
      }, [x, y, closer]);
      await t.settle();
    },
    /** Waits until the model has answered, which can take many seconds when it must look at a new part of the picture. */
    async traced(features) {
      await page.waitForFunction((n) => document.querySelectorAll('.outlined > li').length === n && !document.querySelector('.banner .spin'), features, { timeout: 90_000 });
    },
    /** The area in the list of outlines, in hectares. */
    async hectares(n) {
      const text = await page.locator('.outlined > li').nth(n).locator('.figure').innerText();
      return Number.parseFloat(text) * (/km/.test(text) ? 100 : 1);
    },
    /** Opens the settings of a layer in the list, which closes those of the one before. */
    async layer(name) {
      const arrow = page.locator(`[aria-label="Look of ${name}"]`);
      if ((await arrow.getAttribute('aria-expanded')) !== 'true') await arrow.click();
    },
    /** Drops files on the page as the user would, by name and content. Whatever happens while they hang over it comes in between. */
    async drop(files, meanwhile) {
      const list = Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data).toString('base64') }));
      const held = await page.evaluateHandle((all) => {
        const d = new DataTransfer();
        for (const f of all) d.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name));
        return d;
      }, list);
      await page.dispatchEvent('.maplibregl-canvas', 'dragover', { dataTransfer: held });
      await meanwhile?.();
      await page.dispatchEvent('.maplibregl-canvas', 'drop', { dataTransfer: held });
      await t.idle();
    },
    /** How much of the image the map file of the result fills, and between which shares of its width and height. */
    async filled() {
      await page.click('.steps button:has-text("Download")');
      const image = await (await fromArrayBuffer((await t.download('#save-tiff')).buffer)).getImage();
      const [v] = await image.readRasters();
      const [w, h] = [image.getWidth(), image.getHeight()];
      const box = [1, 1, 0, 0];
      let n = 0;
      v.forEach((x, i) => {
        if (!x || Number.isNaN(x)) return;
        n++;
        const [a, b] = [(i % w) / w, Math.floor(i / w) / h];
        box.splice(0, 4, Math.min(box[0], a), Math.min(box[1], b), Math.max(box[2], a), Math.max(box[3], b));
      });
      await page.click('.steps button:has-text("Analyse")');
      return { share: n / v.length, box };
    },
    async download(button) {
      const [d] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
      const data = readFileSync(await d.path());
      return { name: d.suggestedFilename(), data, buffer: data.buffer.slice(data.byteOffset, data.byteOffset + data.length) };
    },
    close: () => context.close(),
  };
  return t;
}

const asked = process.argv.slice(2);
const all = { ...scenarios, ...online };
const names = asked.length ? asked : Object.keys(scenarios);
const server = await preview({ root, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'warn' });
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const browser = await chromium.launch({ channel: 'chrome', proxy, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] });
let failed = 0;
const queue = [...names];
/** These run a deep learning model, which wants every core for itself. Side by side on a small computer, one of them can run out of time. */
const HEAVY = ['outline', 'reads', 'alike', 'named'];
let busy = false;
const next = () => queue.splice(queue.findIndex((name) => !busy || !HEAVY.includes(name)) >>> 0, 1)[0];
const worker = async () => {
  for (let name = next(); name; name = next()) {
    const heavy = HEAVY.includes(name);
    busy ||= heavy;
    const began = Date.now();
    let t;
    try {
      t = await tools(browser, name, server.resolvedUrls.local[0] ?? server.resolvedUrls.network[0]);
      await all[name](t);
      assert.deepEqual(t.errors, [], 'errors in the browser console');
      console.log(`ok      ${name}  ${((Date.now() - began) / 1000).toFixed(1)} s`);
    } catch (e) {
      failed++;
      console.log(`FAILED  ${name}  ${String(e.message ?? e).slice(0, 900)}\n        ${String(e.stack).split('\n').find((l) => /run\.mjs/.test(l) && /scenarios|Object\./.test(l))?.trim() ?? ''}`);
      await t?.page.screenshot({ path: join(shots, `${name}-FAILED.png`) }).catch(() => {});
    }
    await t?.close();
    if (heavy) busy = false;
  }
};
await Promise.all([worker(), worker(), worker()]);
await browser.close();
await server.close();
console.log(`${names.length - failed} of ${names.length} passed`);
process.exit(failed ? 1 : 0);

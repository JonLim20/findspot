// Drives the built site in Chrome and checks every path a beginner would take.
//   npm run build && npm run test:browser              all offline scenarios
//   npm run test:browser -- teach compare              only some
//   npm run test:browser -- live                       real satellite archives (needs the internet)
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { fromArrayBuffer } from 'geotiff';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { makePlanetFile } from './planetFile.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '../..');
const shots = join(here, 'shots');
mkdirSync(shots, { recursive: true });

// A plain tile stands in for the map servers, so tests never load them.
const TILE = plainPng(256, [226, 232, 230]);

function plainPng(size, colour) {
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
  const row = Buffer.from([0, ...Array(size).fill(colour).flat()]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

const scenarios = {
  async highlight(t) {
    await t.practice();
    await t.method('Highlight');
    await t.shot('explain');
    await t.run();
    assert.match(await t.panel(), /Plant health/);
    await t.page.click('text=Where should I look first?');
    const places = await t.page.locator('.spots li').count();
    assert.ok(places > 0 && places <= 10, `${places} places`);
    assert.equal(await t.page.locator('.spot-mark').count(), places);
    await t.shot('places');
    await t.page.click('text=Change settings');
    await t.page.click('.choice:has-text("Strongest patterns")');
    await t.run();
    assert.match(await t.panel(), /hold \d+% of all the variation/);
    await t.shot('patterns');
  },

  async group(t) {
    await t.practice();
    await t.method('Group');
    await t.run();
    const names = t.page.locator('.keys input');
    assert.equal(await names.count(), 6);
    await names.first().fill('Moats and ponds');
    await names.first().press('Enter');
    await t.page.locator('.swatch').first().click();
    await t.shot('one-group');
    await t.page.locator('.swatch').first().click();
    await t.shot('result');
    await t.page.click('text=Check and save');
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
    await t.clickMap(0.8, 0.5);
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
    // Positions as shares of the practice image, read off the natural colour picture.
    const examples = {
      Forest: [[0.3, 0.1], [0.4, 0.3], [0.62, 0.2], [0.75, 0.12], [0.72, 0.4], [0.8, 0.55], [0.55, 0.42], [0.35, 0.4]],
      Fields: [[0.06, 0.8], [0.1, 0.72], [0.16, 0.9], [0.33, 0.56], [0.85, 0.75], [0.92, 0.7], [0.36, 0.62], [0.3, 0.8]],
      Water: [[0.48, 0.62], [0.48, 0.7], [0.55, 0.745], [0.64, 0.7], [0.64, 0.62], [0.55, 0.6], [0.44, 0.648], [0.5, 0.745]],
    };
    for (const [name, spots] of Object.entries(examples)) {
      await t.page.click(`.goal:has-text("+ ${name}")`);
      for (const [x, y] of spots) await t.clickImage(x, y);
    }
    // Clicking an example again takes it away.
    await t.clickImage(...examples.Water[7]);
    assert.match(await t.panel(), /7 of 20/);
    await t.shot('examples');
    await t.run();
    const text = await t.panel();
    const [, right, of] = text.match(/it got (\d+) of (\d+) right/);
    assert.ok(right / of > 0.7, `only ${right} of ${of} right`);
    assert.match(text, /marked as unreliable/);
    await t.shot('result');
    await t.page.click('#unreliable');
    await t.shot('without-stripes');
  },

  async compare(t) {
    await t.practice();
    await t.page.click('.goal:has-text("Changes over time")');
    assert.match(await t.page.locator('.methods li:has(strong:text-is("Compare"))').innerText(), /Good place to start/);
    assert.equal(await t.page.locator('.methods li').count(), 5, 'every method stays open');
    await t.shot('suggestions');
    await t.method('Compare');
    await t.page.click('text=Use the practice image from January 2020');
    await t.page.waitForSelector('.dates >> text=14 January 2020');
    await t.shot('explain');
    await t.run();
    assert.match(await t.panel(), /from 14 January 2020 to 2 January 2026/);
    await t.page.click('text=Where should I look first?');
    await t.shot('result');
    await t.page.click('text=Check and save');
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
    await t.page.click('.goal:has-text("Enclosures and regular shapes")');
    assert.match(await t.page.locator('.methods li:has(strong:text-is("Shapes"))').innerText(), /Good place to start/);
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

    await t.page.click('text=Check and save');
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
    assert.match(await t.panel(), /PlanetScope, 8 bands/);
    await t.shot('confirm');
    await t.page.click('#confirm-bands');
    await t.page.waitForSelector('text=Take a look around');
    await t.page.click('text=Plants glow red');
    await t.shot('look');
    assert.match(await t.panel(), /2 January 2026/);
    // The whole scene is read coarsely at first, then a part of it in full detail.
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

  /** Satellite archives and place search that do not answer. */
  async offline(t) {
    await t.page.fill('#place', 'Angkor Wat');
    await t.page.press('#place', 'Enter');
    await t.page.waitForSelector('text=Place search is not answering');
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    await t.page.click('#next');
    await t.page.waitForSelector('text=The image archive is not answering');
    await t.shot('no-archive');
  },

  /** Every control on every screen must explain itself. */
  async tips(t) {
    const check = async (screen) => {
      const bare = await t.page.evaluate(() =>
        [...document.querySelectorAll('button, input, select, summary, a')]
          .filter((e) => e.checkVisibility() && !e.closest('.maplibregl-map') && !(e.getAttribute('data-tip') ?? '').trim())
          .map((e) => e.outerHTML.slice(0, 120)),
      );
      assert.deepEqual(bare, [], `no tip on ${screen}`);
      const wide = await t.page.evaluate(() => {
        const p = document.querySelector('.panel .body');
        return p.scrollWidth - p.clientWidth;
      });
      assert.ok(wide <= 0, `${screen} is ${wide} px too wide`);
    };
    await check('Place');
    await t.page.fill('#place', '13.41, 103.87');
    await t.page.click('.found button');
    await t.page.click('#next');
    await t.page.waitForSelector('text=The image archive is not answering');
    await check('Image');
    await t.page.click('.steps button >> nth=0');
    await t.practice(false);
    await check('Look');
    await t.page.click('#next');
    await check('Analyse');
    for (const name of ['Highlight', 'Group', 'Teach', 'Compare', 'Shapes']) {
      await t.method(name);
      await t.page.click('.more summary');
      await check(name);
      await t.shot(name.toLowerCase());
      await t.page.click('.back');
    }
    await t.page.click('.steps button >> nth=4');
    await check('Save');
    await t.page.click('header >> text=Help');
    await check('Help');
    await t.shot('help');
    await t.page.click('text=Got it');
    await t.page.hover('.steps button >> nth=3');
    await t.page.waitForSelector('.tip');
  },

  async small(t) {
    await t.page.setViewportSize({ width: 390, height: 800 });
    await t.page.waitForSelector('text=Findspot needs a bigger screen');
    assert.equal(await t.page.locator('.workspace').isVisible(), false);
    await t.shot('phone');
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
};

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
    method: (label) => page.click(`.methods button:has(strong:text-is("${label}"))`),
    async run() {
      await page.click('#run');
      await page.waitForSelector('text=What it shows', { timeout: 90_000 });
      await t.idle();
    },
    async clickMap(x, y) {
      await page.mouse.click(x * 1440, y * 860);
    },
    /** Clicks a place given as shares of the image's width and height. */
    async clickImage(x, y) {
      const at = await page.evaluate(([fx, fy]) => {
        const m = window.findspotMap;
        const c = m.getSource('image').coordinates.map((p) => m.project(p));
        const top = [c[0].x + (c[1].x - c[0].x) * fx, c[0].y + (c[1].y - c[0].y) * fx];
        const low = [c[3].x + (c[2].x - c[3].x) * fx, c[3].y + (c[2].y - c[3].y) * fx];
        return [top[0] + (low[0] - top[0]) * fy, top[1] + (low[1] - top[1]) * fy];
      }, [x, y]);
      await page.mouse.click(...at);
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
const browser = await chromium.launch({ channel: 'chrome', proxy, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const queue = [...names];
const worker = async () => {
  for (let name = queue.shift(); name; name = queue.shift()) {
    const began = Date.now();
    let t;
    try {
      t = await tools(browser, name, server.resolvedUrls.local[0] ?? server.resolvedUrls.network[0]);
      await all[name](t);
      assert.deepEqual(t.errors, [], 'errors in the browser console');
      console.log(`ok      ${name}  ${((Date.now() - began) / 1000).toFixed(1)} s`);
    } catch (e) {
      failed++;
      console.log(`FAILED  ${name}  ${String(e.message ?? e).slice(0, 900)}`);
      await t?.page.screenshot({ path: join(shots, `${name}-FAILED.png`) }).catch(() => {});
    }
    await t?.close();
  }
};
await Promise.all([worker(), worker(), worker()]);
await browser.close();
await server.close();
console.log(`${names.length - failed} of ${names.length} passed`);
process.exit(failed ? 1 : 0);

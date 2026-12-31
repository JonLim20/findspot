import { batch } from '@preact/signals';
import { showResult, sayOnMap, whileBusy } from './actions';
import { sayWhen } from './core/describe';
import { converter, gridBox } from './core/geo';
import { covers, frameAround, fromPolygons, holds, measure, pieceFrom, sameGrid, suits, toModel, toPolygons, type Correction, type Frame, type Piece, type PixelBox } from './core/outline';
import { PlainError } from './core/raster';
import { renderView } from './core/render';
import type { AnalysisResult, Grid, LngLat, LngLatBox, Scene } from './core/types';
import * as s from './state';
import { Outliner, type Answer } from './worker/outliner';

/** The Outline method: a box or a click on the map goes to the model, and its answer comes back as a feature that can be corrected. */

let outliner: Outliner | null = null;
let starting: Promise<Outliner> | null = null;

/** Starts the model, or returns the one that is running. */
function ready(report: (p: number | null, label: string) => void = () => {}): Promise<Outliner> {
  if (outliner) return Promise.resolve(outliner);
  if (starting) return starting;
  const next = new Outliner();
  const mine = next
    .load(report)
    .then(
      () => (outliner = next),
      (e) => {
        next.stop();
        throw e;
      },
    )
    .finally(() => {
      if (starting === mine) starting = null;
    });
  starting = mine;
  stopStarting = () => next.stop();
  return mine;
}
let stopStarting = (): void => {};

/** Frees the memory the model takes, about 300 MB. The next use starts it again from the browser's own copy. */
export function stopOutliner(): void {
  stopStarting();
  starting = outliner = null;
}

/** The model sees the picture just as it is on the map, so a view in which the edge is clear helps it as much as it helps the eye. */
let shown: { key: string; scene: Scene; rgba: Uint8ClampedArray<ArrayBuffer>; view: string } | null = null;
export function picture(scene: Scene): NonNullable<typeof shown> {
  const view = s.view.value!;
  const key = [scene.id, view.id, view.bands.join('+'), view.measure, view.pair, JSON.stringify(view.style), s.brightness.value, s.clip.value, s.hideCloud.value].join('|');
  if (shown?.key !== key || shown.scene !== scene) shown = { key, scene, rgba: renderView(scene, view, s.brightness.value, s.hideCloud.value, s.clip.value), view: view.name };
  return shown;
}

export function cut(rgba: Uint8ClampedArray, f: Frame, width: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(f.width * f.height * 4);
  for (let y = 0; y < f.height; y++) {
    const from = ((f.top + y) * width + f.left) * 4;
    out.set(rgba.subarray(from, from + f.width * 4), y * f.width * 4);
  }
  return out;
}

/** Has the model read a part of the picture, and returns the name it goes by. */
async function readPart(model: Outliner, scene: Scene, f: Frame): Promise<string> {
  const p = picture(scene);
  const key = [p.key, f.left, f.top, f.width, f.height].join('|');
  s.outlineDoing.value = 'reading';
  await model.read(key, f, () => cut(p.rgba, f, scene.grid.width));
  return key;
}

const toPixels = (g: Grid, [lng, lat]: LngLat): [number, number] => {
  const [x, y] = converter(g.proj).fromLngLat(lng, lat);
  return [(x - g.left) / g.resX, (g.top - y) / g.resY];
};

/** A box on the map in pixels of the image, trimmed to it. Null when the two do not meet. */
export function boxInPixels(g: Grid, b: LngLatBox): PixelBox | null {
  const corners = [[b[0], b[1]], [b[0], b[3]], [b[2], b[1]], [b[2], b[3]]].map((c) => toPixels(g, c as LngLat));
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const box = { left: Math.max(0, Math.min(...xs)), top: Math.max(0, Math.min(...ys)), right: Math.min(g.width, Math.max(...xs)), bottom: Math.min(g.height, Math.max(...ys)) };
  return box.right - box.left > 0 && box.bottom - box.top > 0 ? box : null;
}

/** The part of the image that is on the screen. */
let seen: LngLatBox | null = null;
const frameInView = (g: Grid): Frame => frameAround(g, (seen && boxInPixels(g, seen)) ?? { left: 0, top: 0, right: g.width, bottom: g.height });

export function runOutline(view: LngLatBox | null): Promise<void> {
  const scene = s.scene.value!;
  seen = view;
  return whileBusy(
    'Getting Outline ready',
    async (signal, report) => {
      signal.addEventListener('abort', stopOutliner);
      try {
        const model = await ready(report).catch((e) => {
          if (signal.aborted) throw e;
          console.error(e);
          throw new PlainError('The outline model could not be loaded. Check that you are online, and try again.', { cause: e });
        });
        carryOver(scene);
        report(null, model.graphics ? 'Reading the picture' : 'Reading the picture, which takes a few seconds on this computer');
        await readPart(model, scene, frameInView(scene.grid));
        showResult(outlineResult(scene));
        s.mapMode.value = 'outline';
      } finally {
        signal.removeEventListener('abort', stopOutliner);
        s.outlineDoing.value = null;
      }
    },
    () => void runOutline(view),
  );
}

// Clicks can come faster than the model answers, so each waits for the one before it.
let line: Promise<void> = Promise.resolve();
function inLine(work: (model: Outliner, scene: Scene) => Promise<void>): Promise<void> {
  const scene = s.scene.value!;
  const wanted = (): boolean => s.scene.value === scene && s.openMethod.value === 'outline';
  line = line.then(async () => {
    if (!wanted()) return;
    try {
      await work(await ready(), scene);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      console.error(e);
      stopOutliner();
      if (wanted()) s.problem.value = { message: 'The outline model stopped. Your outlines are safe. Draw the box again to go on.' };
    } finally {
      s.outlineDoing.value = null;
    }
  });
  return line;
}

/** Reads what is on the screen before it is needed, once the user has zoomed or moved to somewhere the model has not seen closely. */
export function lookAhead(view: LngLatBox | null): void {
  seen = view;
  const scene = s.scene.value;
  if (!scene || !outliner || s.outlineDoing.value || s.mapMode.value !== 'outline') return;
  const f = frameInView(scene.grid);
  const middle = { left: f.left + f.width * 0.15, top: f.top + f.height * 0.15, right: f.left + f.width * 0.85, bottom: f.top + f.height * 0.85 };
  const known = outliner.framesOf(picture(scene).key).some((k) => holds(k, middle) && Math.max(k.width, k.height) <= Math.max(f.width, f.height) * 4);
  if (!known) void inLine(async (model) => void (await readPart(model, scene, f)));
}

const usable = (scene: Scene): ((i: number) => boolean) => {
  const { rgba } = picture(scene);
  return (i) => rgba[i * 4 + 3] > 0;
};

/** The closest look at the box that the model has had, or a new one with some room around the box. */
function frameFor(model: Outliner, scene: Scene, box: PixelBox): Frame {
  const known = model.framesOf(picture(scene).key).filter((f) => suits(f, box));
  return known.sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? frameAround(scene.grid, box, 3);
}

const sized = (piece: Piece, grid: Grid): Pick<s.Outline, 'piece' | 'size' | 'cut'> => {
  const { cut: runsOff, ...size } = measure(piece, grid);
  return { piece, size, cut: runsOff };
};

/** The number it will have in the list, or the next one that no other name has taken. */
function freeName(): string {
  const used = new Set([...s.outlines.value, ...s.outlinesAway.value].map((o) => o.name));
  for (let n = s.outlines.value.length + 1; ; n++) if (!used.has(`Feature ${n}`)) return `Feature ${n}`;
}

/** Traces whatever fills a box that the user drew. */
export function traceBox(drawn: LngLatBox): Promise<void> {
  return inLine(async (model, scene) => {
    const box = boxInPixels(scene.grid, drawn);
    if (!box) return sayOnMap('That is outside your image');
    if (Math.max(box.right - box.left, box.bottom - box.top) < 3) return sayOnMap('That is under 3 pixels wide, too small to trace');
    const frame = frameFor(model, scene, box);
    const key = await readPart(model, scene, frame);
    s.outlineDoing.value = 'tracing';
    const [a] = await model.trace({ key, points: [toModel(frame, box.left, box.top), toModel(frame, box.right, box.bottom)], labels: [2, 3], before: null, several: false });
    const piece = pieceFrom(a.scores, frame, scene.grid, usable(scene), []);
    if (!piece) return sayOnMap('Nothing stood out in that box. Try a slightly bigger one');
    add(scene, { frame, box, clicks: [], scores: a.scores, sizes: null, ...sized(piece, scene.grid) });
  });
}

/** Traces whatever lies under a click, or corrects the outline that is being worked on. */
export function traceAt(at: LngLat, how: 'judge' | 'add' | 'less' = 'judge'): Promise<void> {
  return inLine(async (model, scene) => {
    const [x, y] = toPixels(scene.grid, at);
    if (!(x >= 0 && y >= 0 && x < scene.grid.width && y < scene.grid.height)) return sayOnMap('That is outside your image');
    if (!usable(scene)(Math.floor(y) * scene.grid.width + Math.floor(x))) return sayOnMap('There is no picture at that spot');
    const o = s.outlines.value.find((v) => v.id === s.outlineActive.value);
    if (o?.frame && (how !== 'judge' || isNear(o.piece, x, y))) return correct(model, scene, o, { x, y, add: how === 'judge' ? !covers(o.piece, Math.floor(x), Math.floor(y)) : how === 'add' });
    const click = { left: x, top: y, right: x, bottom: y };
    const inView = frameInView(scene.grid);
    const frame = holds(inView, click) ? inView : frameAround(scene.grid, click, 1);
    const key = await readPart(model, scene, frame);
    s.outlineDoing.value = 'tracing';
    const answers = await model.trace({ key, points: [toModel(frame, x, y)], labels: [1], before: null, several: true });
    const clicks = [{ x, y, add: true }];
    const sizes = answers
      .map((a: Answer) => ({ scores: a.scores, piece: pieceFrom(a.scores, frame, scene.grid, usable(scene), clicks) }))
      .filter((a): a is { scores: Float32Array; piece: Piece } => a.piece !== null)
      .sort((a, b) => filled(a.piece) - filled(b.piece));
    if (!sizes.length) return sayOnMap('Nothing stood out there. Try drawing a box');
    // On known sites the middle size was right more often than the other two.
    const middle = sizes[sizes.length >> 1];
    add(scene, { frame, box: null, clicks, scores: middle.scores, sizes, ...sized(middle.piece, scene.grid) });
  });
}

const filled = (p: Piece): number => p.mask.reduce((a, b) => a + b, 0);

/** A click further from an outline than the outline is wide is surely about something else. */
function isNear(p: Piece, x: number, y: number): boolean {
  const reach = Math.max(p.width, p.height, 6);
  return x > p.left - reach && x < p.left + p.width + reach && y > p.top - reach && y < p.top + p.height + reach;
}

async function correct(model: Outliner, scene: Scene, o: s.Outline, click: Correction): Promise<void> {
  const same = o.picture === picture(scene).key;
  const spot = { left: click.x, top: click.y, right: click.x, bottom: click.y };
  let frame = o.frame!;
  if (!holds(frame, spot)) {
    const { left, top, width, height } = o.piece;
    frame = frameAround(scene.grid, { left: Math.min(left, click.x), top: Math.min(top, click.y), right: Math.max(left + width, click.x), bottom: Math.max(top + height, click.y) }, 1.6);
  }
  const key = await readPart(model, scene, frame);
  s.outlineDoing.value = 'tracing';
  const clicks = [...o.clicks, click];
  const corners = o.box ? [toModel(frame, o.box.left, o.box.top), toModel(frame, o.box.right, o.box.bottom)] : [];
  const [a] = await model.trace({
    key,
    points: [...corners, ...clicks.map((c) => toModel(frame, c.x, c.y))],
    labels: [...(o.box ? [2, 3] : []), ...clicks.map((c) => (c.add ? 1 : 0))],
    // An answer from another part or another view of the picture would not line up.
    before: same && frame === o.frame ? o.scores : null,
    several: false,
  });
  const piece = pieceFrom(a.scores, frame, scene.grid, usable(scene), clicks);
  if (!piece) return sayOnMap('That would leave nothing, so it was not done');
  const next = { ...o, ...sized(piece, scene.grid), frame, clicks, scores: a.scores, sizes: null, picture: picture(scene).key, view: picture(scene).view, image: imageOf(scene) };
  change(s.outlines.value.map((v) => (v.id === o.id ? next : v)), o.id);
}

const imageOf = (scene: Scene): string => `${scene.sensorName}, ${sayWhen(scene)}`;

function add(scene: Scene, o: Omit<s.Outline, 'id' | 'name' | 'grid' | 'view' | 'image' | 'picture' | 'home'>): void {
  const p = picture(scene);
  const next = { ...o, id: s.newId(), name: freeName(), grid: scene.grid, view: p.view, image: imageOf(scene), picture: p.key, home: null };
  change([...s.outlines.value, next], next.id);
}

function change(next: s.Outline[], active: number | null): void {
  batch(() => {
    s.outlineHistory.value = [...s.outlineHistory.value.slice(-99), { outlines: s.outlines.value, active: s.outlineActive.value }];
    s.outlines.value = next;
    s.outlineActive.value = active;
    s.unsavedOutlines.value = next.length > 0;
    refresh();
  });
}

function refresh(): void {
  // A copy keeps the outlines as they were when it was made.
  const live = s.results.value.find((l) => l.result.method === 'outline' && !l.copy);
  if (live) s.changeLayer(live.id, { result: outlineResult(s.scene.value!) });
}

export function undoOutline(): void {
  const past = s.outlineHistory.value;
  const last = past.at(-1);
  if (!last) return;
  batch(() => {
    s.outlines.value = last.outlines;
    s.outlineActive.value = last.active;
    s.outlineHistory.value = past.slice(0, -1);
    refresh();
  });
}

export function pickOutline(id: number | null): void {
  batch(() => {
    s.outlineActive.value = id;
    refresh();
  });
}

export function removeOutline(id: number): void {
  change(s.outlines.value.filter((o) => o.id !== id), s.outlineActive.value === id ? null : s.outlineActive.value);
}

/** Typing a name is not a step to undo. */
export function nameOutline(id: number, name: string): void {
  batch(() => {
    s.outlines.value = s.outlines.value.map((o) => (o.id === id ? { ...o, name } : o));
    s.unsavedOutlines.value = true;
    refresh();
  });
}

/** Takes the small, middle or large answer to a single click. */
export function pickSize(id: number, n: number): void {
  const o = s.outlines.value.find((v) => v.id === id);
  const chosen = o?.sizes?.[n];
  if (!o || !chosen) return;
  change(s.outlines.value.map((v) => (v.id === id ? { ...o, ...sized(chosen.piece, o.grid), scores: chosen.scores } : v)), id);
}

/**
 * Lays the outlines over an image with other pixels, such as a closer look at a part. Each keeps the size it had where
 * it was traced, and can be corrected again once that image is back.
 */
function carryOver(scene: Scene): void {
  const all = [...s.outlines.value, ...s.outlinesAway.value];
  if (!s.outlinesAway.value.length && all.every((o) => sameGrid(o.grid, scene.grid))) return;
  const here: s.Outline[] = [];
  const away: s.Outline[] = [];
  for (const o of all.sort((a, b) => a.id - b.id)) {
    const home = { ...(o.home ?? o), name: o.name };
    if (sameGrid(home.grid, scene.grid)) {
      here.push(home);
      continue;
    }
    const piece = fromPolygons(toPolygons(home.piece, home.grid), scene.grid);
    if (piece) here.push({ ...home, piece, grid: scene.grid, frame: null, box: null, clicks: [], scores: null, sizes: null, home });
    else away.push(home);
  }
  batch(() => {
    s.outlines.value = here;
    s.outlinesAway.value = away;
    s.outlineHistory.value = [];
    s.outlineActive.value = null;
  });
}

function outlineResult(scene: Scene): AnalysisResult {
  const list = s.outlines.value;
  const round = (b: PixelBox): number[] => [b.left, b.top, b.right, b.bottom].map((v) => Number(v.toFixed(1)));
  return {
    method: 'outline',
    title: list.length === 1 ? list[0].name : 'Outlined features',
    technical: 'Segment Anything (MobileSAM)',
    grid: scene.grid,
    kind: 'outlines',
    outlines: { list, active: s.outlineActive.value },
    meaning: [list.length === 1 ? 'One feature traced by the model from your box and clicks.' : `${list.length} features traced by the model from your boxes and clicks.`],
    checks: [
      'The model follows what looks like one object. Whether that is what was built, dug or left behind is for you to decide.',
      'It has no reliable way to say how sure it is. Go round each edge by eye before you use its area.',
      'An edge can be no sharper than the pixels. A feature a few pixels wide has a rough area at best.',
    ],
    settings: { model: 'MobileSAM (Zhang and others 2023), weights stored in half precision' },
    figures: {
      outlines: list.map((o) => ({
        name: o.name,
        area_m2: Math.round(o.size.areaM2),
        length_m: Math.round(o.size.length),
        width_m: Math.round(o.size.width),
        runs_off_image: o.cut,
        traced_on: `${o.view}, ${o.image}`,
        box_in_pixels: o.box && round(o.box),
        clicks_in_pixels: o.clicks.map((c) => ({ x: Number(c.x.toFixed(1)), y: Number(c.y.toFixed(1)), adds: c.add })),
      })),
    },
  };
}

/** The part of the map that holds an outline, with some room. */
export function boxOf(o: Pick<s.Outline, 'piece' | 'grid'>): LngLatBox {
  const { left, top, width, height } = o.piece;
  const room = Math.max(width, height) * 0.6;
  const g = o.grid;
  return gridBox({ ...g, left: g.left + (left - room) * g.resX, top: g.top - (top - room) * g.resY, width: width + room * 2, height: height + room * 2 });
}

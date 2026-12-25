import { afterEach, describe, expect, it } from 'vitest';
import { notice } from '../../src/core/checks';
import { COVER, EMPTY } from '../../src/core/composite';
import {
  contrastMap, dayOf, findRun, followCourse, followPlace, isoOf, longestGap, marginOf, NEVER, ordinary, partsOf, sayPixel, Smoother, spreadOut, standOut, stepsFor, strongestRuns, together, usualInRow,
  type Looking, type Season,
} from '../../src/core/season';
import { seededRandom } from '../../src/core/stats';
import type { AnalysisResult, Grid, Scene } from '../../src/core/types';
import { addLayer, nameOf } from '../../src/layers';
import { periodAround } from '../../src/season';
import { bandsFor, byDay, MOST_READINGS, pairName, seasonGrid, type SeasonFile } from '../../src/sources/season';
import * as s from '../../src/state';
import { followRows, scoreRows, type ScoreInput } from '../../src/worker/seasonRows';

const W = 48;
const H = 40;
/** Every eight days from 1 March. */
const DATES = Array.from({ length: 26 }, (_, d) => isoOf(dayOf('2025-03-01') + d * 8));

/** One field through a year, with whatever a test adds to it. */
function field(add: (x: number, y: number, d: number) => number, scatter = 0.02): Float32Array[] {
  const r = seededRandom(7);
  return DATES.map((_, d) => {
    const crop = 0.3 + 0.45 * Math.exp(-(((d - 11) / 6) ** 2));
    return Float32Array.from({ length: W * H }, (_, i) => crop + (r() + r() - 1) * scatter + add(i % W, Math.floor(i / W), d));
  });
}

const NARROW: Looking = { width: 2, inRow: 3 };
const follow = (v: Float32Array[], looking = NARROW) => strongestRuns(standOut(v, W, H, 0, 0, ordinary(v, W, H, looking), looking), looking.inRow);
const row = (v: Float32Array | Uint8Array, y: number): number[] => [...v.slice(y * W + 6, y * W + W - 6)].sort((a, b) => a - b);
const middle = (v: number[]): number => v[v.length >> 1];

describe('marks that come and go', () => {
  it('finds a line that was lower for five dates, and says when', () => {
    const m = follow(field((_, y, d) => (y === 20 && d >= 12 && d <= 16 ? -0.08 : 0)));
    expect(middle(row(m.down, 20))).toBeGreaterThan(3);
    expect(middle(row(m.up, 20))).toBeLessThan(0.5);
    expect(middle(row(m.down, 10))).toBeLessThan(0.8);
    for (const at of row(m.downAt, 20)) expect(at).toBeGreaterThanOrEqual(12);
    for (const at of row(m.downAt, 20)) expect(at).toBeLessThanOrEqual(16);
  });

  it('tells a line from specks', () => {
    expect(together(follow(field(() => 0)).down, W, H)).toBeLessThan(0.1);
    expect(together(follow(field((x, y, d) => (y === 20 && x > 8 && x < 39 && d >= 12 && d <= 16 ? -0.08 : 0))).down, W, H)).toBeGreaterThan(0.6);
    expect(together(new Float32Array(20).fill(NaN), 5, 4)).toBe(0);
  });

  it('knows higher from lower', () => {
    const m = follow(field((_, y, d) => (y === 20 && d >= 12 && d <= 16 ? 0.08 : 0)));
    expect(middle(row(m.up, 20))).toBeGreaterThan(3);
    expect(middle(row(m.down, 20))).toBeLessThan(0.5);
  });

  it('leaves out what is always there, and what shows on one date only', () => {
    const m = follow(field((_, y, d) => (y === 12 ? -0.15 : y === 28 && d === 14 ? -0.4 : 0)));
    expect(middle(row(m.down, 12))).toBeLessThan(0.8);
    expect(middle(row(m.down, 28))).toBeLessThan(0.8);
    // Someone who asks for one date gets it.
    expect(middle(row(follow(field((_, y, d) => (y === 28 && d === 14 ? -0.4 : 0)), { width: 2, inRow: 1 }).down, 28))).toBeGreaterThan(3);
  });

  it('is not troubled by dates under cloud', () => {
    const v = field((_, y, d) => (y === 20 && d >= 10 && d <= 17 ? -0.08 : 0));
    for (const d of [3, 11, 13, 21]) v[d].fill(NaN);
    v[15].fill(NaN, 0, 22 * W);
    const m = follow(v);
    expect(middle(row(m.down, 20))).toBeGreaterThan(3);
    expect([10, 12, 14, 16, 17]).toContain(middle(row(m.downAt, 20)));
  });

  it('says nothing where too few dates were clear', () => {
    const v = field(() => 0);
    v.forEach((x, d) => d > 2 && x.fill(NaN, 0, 5 * W));
    const m = follow(v);
    expect(m.down[W + 8]).toBeNaN();
    expect(m.downAt[W + 8]).toBe(NEVER);
    expect(m.down[30 * W + 8]).not.toBeNaN();
  });

  it('finds a wide place only when it is asked for places of any size', () => {
    const wide = field((x, y, d) => (x >= 8 && x < 26 && y >= 10 && y < 28 && d >= 12 && d <= 16 ? -0.15 : 0));
    const at = 19 * W + 17;
    expect(follow(wide).down[at]).toBeLessThan(1);
    expect(follow(wide, { width: null, inRow: 3 }).down[at]).toBeGreaterThan(3);
  });

  it('comes to the same whether the work is shared out or not', () => {
    const v = field((x, y, d) => (y === 20 && d >= 12 && d <= 16 ? -0.08 : x === 30 && d < 9 ? 0.06 : 0));
    for (const looking of [NARROW, { width: 5, inRow: 2 }, { width: null, inRow: 3 }]) {
      const shared = { dates: DATES, steps: stepsFor(DATES), ordinary: ordinary(v, W, H, looking), looking, width: W };
      const whole = followRows(shared, v, 0, 0);
      const reach = marginOf(looking);
      for (const [from, to] of [[0, 13], [13, 27], [27, H]]) {
        const above = Math.min(from, reach);
        const below = Math.min(H - to, reach);
        const part = followRows(shared, v.map((x) => x.slice((from - above) * W, (to + below) * W)), above, below);
        const same = (a: Float32Array | Uint8Array, b: Float32Array | Uint8Array): void => a.forEach((x, i) => expect(x).toBeCloseTo(b[from * W + i], 4));
        same(part.marks.down, whole.marks.down);
        same(part.marks.up, whole.marks.up);
        same(part.marks.downAt, whole.marks.downAt);
        same(part.course.swing, whole.course.swing);
      }
    }
  });

  it('gives one place the number that the map has', () => {
    const v = field((_, y, d) => (y === 20 && d >= 12 && d <= 16 ? -0.08 : 0));
    const o = ordinary(v, W, H, NARROW);
    const m = follow(v);
    for (const at of [20 * W + 15, 20 * W, 5 * W + 40]) {
      const p = followPlace(v, W, H, at, DATES, stepsFor(DATES), o, NARROW);
      expect(p.run?.strength ?? 0).toBeCloseTo(Math.max(m.up[at], m.down[at]), 4);
    }
    const p = followPlace(v, W, H, 20 * W + 15, DATES, stepsFor(DATES), o, NARROW);
    expect(p.run).toMatchObject({ from: 12, to: 16, higher: false });
  });

  it('makes a run as long as it lasted', () => {
    const z = [0, 0.2, -0.1, 2, NaN, 4, 5, 4.5, 2.2, 0.3, 0];
    expect(findRun(z, 3)).toEqual({ from: 3, to: 8, higher: true, strength: 4 });
    expect(findRun([1, 2, NaN, NaN], 1)).toBeNull();
  });

  it('asks for more dates in a row when there are many', () => {
    expect([4, 7, 8, 19, 20, 60].map(usualInRow)).toEqual([1, 1, 2, 2, 3, 3]);
  });
});

describe('the course of a season', () => {
  const one = (v: number[]): Float32Array[] => v.map((x) => new Float32Array([x]));

  it('draws a smooth line that follows the season and not the scatter', () => {
    const r = seededRandom(3);
    const truth = DATES.map((_, d) => 0.3 + 0.4 * Math.exp(-(((d - 12) / 6) ** 2)));
    const steps = stepsFor(DATES);
    const line = new Smoother(steps, DATES);
    expect(line.fit(one(truth.map((x) => x + (r() - 0.5) * 0.1)), 0)).toBe(true);
    const off = DATES.map((d, k) => Math.abs(line.curve[Math.round((dayOf(d) - steps.from) / steps.days)] - truth[k]));
    expect(Math.max(...off)).toBeLessThan(0.06);
  });

  it('solves the same equations as writing them out in full', () => {
    const dates = [0, 9, 20, 33, 41, 60].map((d) => isoOf(dayOf('2024-05-01') + d));
    const steps = { ...stepsFor(dates), stiff: 3 };
    const v = [0.2, 0.5, 0.4, 0.8, 0.7, 0.1];
    const line = new Smoother(steps, dates);
    line.fit(one(v), 0);
    // (W + stiffness × D'D) z = W y, where D takes second differences.
    const n = steps.count;
    const w = Array(n).fill(0);
    const y = Array(n).fill(0);
    dates.forEach((d, k) => {
      const t = Math.min(n - 1, Math.round((dayOf(d) - steps.from) / steps.days));
      w[t]++;
      y[t] += v[k];
    });
    const z = [...line.curve];
    const second = Array.from({ length: n - 2 }, (_, t) => z[t] - 2 * z[t + 1] + z[t + 2]);
    for (let t = 0; t < n; t++) {
      const back = (second[t] ?? 0) - 2 * (second[t - 1] ?? 0) + (second[t - 2] ?? 0);
      expect(w[t] * z[t] + steps.stiff * back).toBeCloseTo(y[t], 6);
    }
  });

  it('says how far and when a place rose and fell', () => {
    const steps = stepsFor(DATES);
    const c = followCourse(one(DATES.map((_, d) => 0.3 + 0.4 * Math.exp(-(((d - 12) / 6) ** 2)))), DATES, steps);
    expect(c.swing[0]).toBeGreaterThan(0.35);
    expect(c.swing[0]).toBeLessThan(0.42);
    expect(Math.abs(steps.from + c.highAt[0] * steps.days - dayOf(DATES[12]))).toBeLessThan(6);
    expect(c.thirds[1][0]).toBeGreaterThan(c.thirds[0][0]);
  });

  it('does not guess beyond the first and last clear date', () => {
    const steps = stepsFor(DATES);
    const c = followCourse(one(DATES.map((_, d) => (d < 8 || d > 18 ? NaN : d))), DATES, steps);
    expect(c.swing[0]).toBeCloseTo(10, 0);
    expect(isoOf(steps.from + c.lowAt[0] * steps.days) >= DATES[7]).toBe(true);
  });
});

describe('dates and parts of a year', () => {
  it('names months over a year and parts of months over a few weeks', () => {
    const year = partsOf('2025-03-01', '2025-10-31');
    expect(year.parts[year.partAt('2025-07-14')].name).toMatch(/July/);
    const short = partsOf('2025-06-05', '2025-07-20');
    expect(short.parts[short.partAt('2025-06-06')].name).not.toBe(short.parts[short.partAt('2025-06-28')].name);
    for (const { parts, partAt } of [year, short]) {
      expect(new Set(parts.map((p) => p.color)).size).toBe(parts.length);
      expect(partAt('2025-06-30')).toBeLessThan(parts.length);
    }
  });

  it('finds the longest time without a date', () => {
    expect(longestGap(['2025-03-01', '2025-03-11', '2025-05-01', '2025-05-06'])).toEqual({ from: '2025-03-11', to: '2025-05-01', days: 51 });
    expect(longestGap(['2025-03-01'])).toBeNull();
  });

  it('suggests the year around the image, and never the future', () => {
    expect(periodAround({ date: '2018-07-02' } as Scene, '2026-12-23')).toEqual({ from: '2018-01-01', to: '2019-01-01' });
    expect(periodAround({ date: '2026-12-01' } as Scene, '2026-12-23')).toEqual({ from: '2025-12-23', to: '2026-12-23' });
    expect(periodAround({ date: null } as Scene, '2026-12-23').to).toBe('2026-12-23');
  });

  it('points out too few dates and long gaps, and says nothing when all is well', () => {
    const ask = (dates: string[]) => notice({ method: 'season', scene: { cloud: new Uint8Array(4).fill(1) } as unknown as Scene, hideCloud: true, dates }).map((n) => n.id);
    expect(ask(DATES)).toEqual([]);
    expect(ask(DATES.slice(0, 5))).toEqual(['few']);
    expect(ask([...DATES.slice(0, 9), ...DATES.slice(16)])).toEqual(['gap']);
  });
});

describe('reading the dates', () => {
  it('asks for the bands of the score and those that show cloud', () => {
    expect(bandsFor({ needs: ['nir', 'red'] }, ['blue', 'green', 'red', 'nir'], true)).toEqual(['nir', 'red', 'blue']);
    expect(bandsFor({ needs: ['nir', 'red'] }, ['green', 'red', 'nir'], true)).toEqual(['nir', 'red', 'green']);
    expect(bandsFor({ needs: ['nir', 'red'] }, ['blue', 'red', 'nir'], false)).toEqual(['nir', 'red']);
  });

  it('follows coarse dates on coarse pixels, and lays them back over the image', () => {
    const scene: Grid = { proj: '+proj=utm +zone=31 +datum=WGS84', left: 500_000, top: 5_800_000, resX: 3, resY: 3, width: 20, height: 14 };
    const { grid, by } = seasonGrid(scene, 10);
    expect(by).toBe(3);
    expect([grid.width, grid.height]).toEqual([7, 5]);
    const back = spreadOut(Float32Array.from({ length: 35 }, (_, i) => i), grid, by, scene);
    expect(back[0]).toBe(0);
    expect(back[3 * 20 + 19]).toBe(7 + 6);
    expect(back[13 * 20]).toBe(28);
    expect(seasonGrid(scene, 3).by).toBe(1);
  });

  it('follows many dates of a large image on pixels that all fit at once', () => {
    const large: Grid = { proj: '+proj=utm +zone=31 +datum=WGS84', left: 500_000, top: 5_800_000, resX: 10, resY: 10, width: 4000, height: 4000 };
    expect(seasonGrid(large, 10, 4)).toMatchObject({ by: 1, shared: false });
    const { grid, by, shared } = seasonGrid(large, 10, 60);
    expect(by).toBeGreaterThan(1);
    expect(shared).toBe(true);
    expect(grid.width * grid.height * 60).toBeLessThanOrEqual(MOST_READINGS);
  });

  it('pairs masks with images by their names', () => {
    expect(pairName('20250612_023456_12_2489_3B_udm2.tif')).toBe(pairName('20250612_023456_12_2489_3B_AnalyticMS_SR_8b.tif'));
    expect(pairName('20250612_023456_12_2489_3B_udm2_clip.tif')).toBe(pairName('20250612_023456_12_2489_3B_AnalyticMS_SR_8b_harmonized_clip.tif'));
    expect(pairName('20250612_023456_12_2489_3B_udm2.tif')).not.toBe(pairName('20250613_023456_12_2489_3B_AnalyticMS_SR_8b.tif'));
    expect(pairName('field june udm2.tif')).toBe(pairName('field june.tif'));
  });

  it('counts scenes from one day as one date', () => {
    const file = (id: number, date: string | null): SeasonFile => ({ id, date, mask: null }) as SeasonFile;
    const days = byDay([file(1, '2025-06-12'), file(2, '2025-06-01'), file(3, '2025-06-12'), file(4, null)]);
    expect(days.map((d) => [d.date, d.files.length])).toEqual([['2025-06-01', 1], ['2025-06-12', 2]]);
  });

  it('scores each date, and leaves out cloud, haze that the map missed, and ground outside', () => {
    const n = 6 * 6;
    const make = (v: number): Int16Array[] => DATES.slice(0, 9).map(() => new Int16Array(n).fill(v));
    const [nir, red, blue] = [make(4000), make(1000), make(500)];
    const cover = DATES.slice(0, 9).map(() => new Uint8Array(n).fill(COVER.clear));
    cover[2][0] = COVER.cloud;
    nir[4][1] = red[4][1] = blue[4][1] = 6500;
    red[5][2] = EMPTY;
    const input: ScoreInput = { measure: 'ndvi', keys: ['nir', 'red', 'blue'], bands: [nir, red, blue], cover, width: 6, height: 6, mask: { remove: { cloud: true, thin: true, shadow: true, snow: true }, margin: 0, specks: 0 }, findMissed: true, scale: 10_000 };
    const { values, dropped } = scoreRows(input, 0, 0);
    expect(values[0][0]).toBeCloseTo(0.6, 5);
    expect(values[2][0]).toBeNaN();
    expect(values[4][1]).toBeNaN();
    expect(values[5][2]).toBeNaN();
    expect(dropped).toBe(1);
    expect(scoreRows({ ...input, findMissed: false }, 0, 0).values[4][1]).toBeCloseTo(0, 5);
  });
});

describe('a finished season', () => {
  const season = (measure: string, bytes = 4): Season => ({ measure, values: [{ byteLength: bytes }] }) as unknown as Season;
  const result = (measure: string, year: number, bytes?: number): AnalysisResult => ({ method: 'season', kind: 'score', title: 'Brief marks', settings: { score: measure, from: `${year}-01-01`, to: `${year}-12-31` }, season: season(measure, bytes) }) as unknown as AnalysisResult;

  afterEach(() => void (s.layers.value = []));

  it('keeps two years and two scores apart, and replaces the same one', () => {
    for (const r of [result('ndvi', 2018), result('ndvi', 2022), result('ndmi', 2018), result('ndvi', 2018)]) addLayer(r);
    expect(s.layers.value.length).toBe(3);
    expect(s.results.value.map((l) => nameOf(l.result))).toContain('Brief marks, 2022');
  });

  it('lets go of the oldest season when all of them no longer fit in memory', () => {
    for (const y of [2018, 2019, 2020]) addLayer(result('ndvi', y, 300e6));
    expect(s.results.value.map((l) => l.result.settings.from)).toEqual(['2020-01-01', '2019-01-01']);
    addLayer(result('ndvi', 2021, 2000e6));
    expect(s.results.value.map((l) => l.result.settings.from), 'the newest always stays').toEqual(['2021-01-01']);
  });

  it('counts the dates of a copy only once, and drops them with the season they belong to', () => {
    addLayer(result('ndvi', 2018, 400e6));
    const [first] = s.results.value;
    s.layers.value = [{ ...first, id: s.newId(), copy: 1 }, first];
    addLayer(result('ndvi', 2019, 200e6));
    expect(s.layers.value.length, 'all three fit').toBe(3);
    addLayer(result('ndvi', 2020, 200e6));
    expect(s.results.value.map((l) => l.result.settings.from)).toEqual(['2020-01-01', '2019-01-01']);
  });

  it('says in words what a pixel of the map means', () => {
    const x = { shown: 'either', marks: { up: [0.2, 3], down: [2.5, 0], upAt: [NEVER, 1], downAt: [0, NEVER] }, looks: [{ date: '2025-06-12' }, { date: '2025-07-01' }] } as unknown as Season;
    expect(sayPixel(x, 2.5, 0)).toBe('Lower for a while, by 2.5 times the usual scatter. Most on 12 June 2025');
    expect(sayPixel(x, 3, 1)).toMatch(/^Higher .* 1 July 2025$/);
    expect(sayPixel(x, 0.4, 0)).toBe('Did not stand out');
    expect(sayPixel(x, NaN, 0)).toBe('Not clear often enough');
    expect(sayPixel({ ...x, shown: 'swing' }, 2, 0)).toBeNull();
  });

  it('shows one date against the ground beside it', () => {
    const v = Float32Array.from({ length: 15 * 15 }, (_, i) => (i % 15 === 7 ? 0.5 : 0.7) + Math.floor(i / 15) * 0.01);
    const c = contrastMap(v, 15, 15, 2);
    expect(c[7 * 15 + 7]).toBeCloseTo(-0.2, 1);
    expect(Math.abs(c[7 * 15 + 3])).toBeLessThan(0.02);
  });
});

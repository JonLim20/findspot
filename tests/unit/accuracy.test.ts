import { describe, expect, it } from 'vitest';
import { allocate, assess, atLeast, commonest, drawSample, expectedMargin, marginOf, nameCodes, splitPlaces, type Unit } from '../../src/core/accuracy';
import { seededRandom } from '../../src/core/stats';

/** One place for each count in a matrix, drawn class by class from the map. */
const fromMatrix = (m: number[][]): Unit[] => {
  let cluster = 0;
  return m.flatMap((row, map) => row.flatMap((n, truth) => Array.from({ length: n }, () => ({ map, truth, n: 1, cluster: cluster++, stratum: map }))));
};

describe('accuracy of a map whose classes are the strata', () => {
  // The worked example of Olofsson and others (2014), section 5: deforestation, forest gain, stable forest, stable non-forest.
  const sizes = [200_000, 150_000, 3_200_000, 6_450_000];
  const a = assess(fromMatrix([[66, 0, 5, 4], [0, 55, 8, 12], [1, 0, 153, 11], [2, 1, 9, 313]]), 4, sizes)!;

  it('gives the published accuracies', () => {
    expect(a.overall.value).toBeCloseTo(0.947, 3);
    expect(marginOf(a.overall)).toBeCloseTo(0.018, 3);
    expect(a.users.map((e) => e!.value.toFixed(2))).toEqual(['0.88', '0.73', '0.93', '0.96']);
    expect(a.users.map((e) => marginOf(e!)!.toFixed(2))).toEqual(['0.07', '0.10', '0.04', '0.02']);
    expect(a.producers.map((e) => e!.value.toFixed(2))).toEqual(['0.75', '0.85', '0.93', '0.96']);
    expect(marginOf(a.producers[0]!)).toBeCloseTo(0.21, 2);
  });

  it('gives the published area of deforestation, 21,158 ha with a margin of 6,158 ha', () => {
    const hectares = (share: number): number => (share * 10_000_000 * 30 * 30) / 10_000;
    expect(hectares(a.ground[0].value)).toBeCloseTo(21_158, -1);
    // The paper leaves out that places are drawn without putting any back, which matters by under a hectare here.
    expect(Math.abs(hectares(marginOf(a.ground[0])!) - 6158)).toBeLessThan(2);
  });

  it('has shares that add up to 1, and splits the error into two parts', () => {
    expect(a.shares.flat().reduce((x, y) => x + y)).toBeCloseTo(1, 9);
    expect(a.mapped[2]).toBeCloseTo(0.32, 6);
    expect(a.quantity + a.allocation).toBeCloseTo(1 - a.overall.value, 9);
    expect(a.guess.index).toBe(3);
  });
});

describe('accuracy when the sample was drawn for another map', () => {
  // The worked example of Stehman (2014): 40 pixels from strata A to D.
  const [s, m, r] = ['AAAAAAAAAABBBBBBBBBBCCCCCCCCCCDDDDDDDDDD', 'AAAAAAABBBABBBBBBBBBBBCCCCCCBBDDDDDDDDDD', 'AAAAACBABCABBBBBAABBCCCCCDDBBADDDDDDDCCB'];
  const units = [...s].map((h, i): Unit => ({ map: 'ABCD'.indexOf(m[i]), truth: 'ABCD'.indexOf(r[i]), n: 1, cluster: i, stratum: 'ABCD'.indexOf(h) }));
  const a = assess(units, 4, [40_000, 30_000, 20_000, 10_000])!;

  it('gives the published estimates and standard errors', () => {
    expect([a.overall.value, a.overall.se!].map((v) => v.toFixed(3))).toEqual(['0.630', '0.085']);
    expect([a.users[1]!.value, a.users[1]!.se!].map((v) => v.toFixed(3))).toEqual(['0.574', '0.125']);
    expect(a.producers[1]!.value).toBeCloseTo(0.794, 3);
    expect(a.producers[1]!.se).toBeCloseTo(0.1165, 3);
    expect([a.ground[0].value, a.ground[0].se!].map((v) => v.toFixed(3))).toEqual(['0.350', '0.082']);
    expect([a.ground[2].value, a.ground[2].se!].map((v) => v.toFixed(3))).toEqual(['0.200', '0.064']);
  });

  it('leaves out places where the map says nothing, but keeps the way they were drawn', () => {
    const b = assess(units.map((u) => (u.stratum === 3 ? { ...u, map: -1 } : u)), 4, [40_000, 30_000, 20_000, 10_000])!;
    expect(b.counts.flat().reduce((x, y) => x + y)).toBe(30);
    expect(b.overall.value).toBeCloseTo((0.63 - 0.1 * 0.7) / 0.9, 6);
  });
});

describe('accuracy without a random sample', () => {
  const matrix = [[45, 4], [6, 45]];

  it('counts every place the same', () => {
    const a = assess(fromMatrix(matrix), 2)!;
    expect(a.overall.value).toBeCloseTo(0.9, 9);
    expect(a.overall.se).toBeCloseTo(Math.sqrt((0.9 * 0.1) / 99), 9);
    expect(a.users[0]!.value).toBeCloseTo(45 / 49, 9);
    expect(a.producers[0]!.value).toBeCloseTo(45 / 51, 9);
    // Cohen's kappa by hand: chance is .49 × .51 + .51 × .49.
    expect(a.kappa).toBeCloseTo((0.9 - 0.4998) / (1 - 0.4998), 9);
    expect(a.quantity).toBeCloseTo(0.02, 9);
    expect(a.allocation).toBeCloseTo(0.08, 9);
  });

  it('trusts a few areas of many pixels no more than a few places', () => {
    const areas: Unit[] = [[90, 10], [40, 60], [100, 0], [70, 30]].flatMap(([right, wrong], cluster) => [
      { map: 0, truth: 0, n: right, cluster, stratum: 0 },
      { map: 1, truth: 0, n: wrong, cluster, stratum: 0 },
    ]);
    const a = assess(areas, 2)!;
    expect(a.overall.value).toBeCloseTo(0.75, 9);
    expect(a.overall.places).toBe(4);
    // The four areas score .9, .4, 1 and .7. Their mean has this standard error, against .02 for 400 separate points.
    expect(a.overall.se).toBeCloseTo(Math.sqrt((0.15 ** 2 + 0.35 ** 2 + 0.25 ** 2 + 0.05 ** 2) / 3 / 4), 9);
    expect(assess(areas.slice(0, 2), 2)!.overall.se).toBeNull();
  });

  it('has no margin when every pixel was compared', () => {
    expect(assess([{ map: 0, truth: 0, n: 900, cluster: 0, stratum: 0 }, { map: 0, truth: 1, n: 100, cluster: 0, stratum: 0 }], 2, null, true)!.overall).toMatchObject({ value: 0.9, se: 0 });
  });

  it('gives no score to a class that is nowhere, and 0 to one that is never found', () => {
    const a = assess(fromMatrix([[10, 3, 0], [0, 0, 0], [0, 0, 0]]), 3)!;
    expect(a.users[1]).toBeNull();
    expect(a.producers[1]!.value).toBe(0);
    expect(a.f1).toEqual([expect.closeTo(20 / 23, 9), null, null]);
    expect(assess([], 3)).toBeNull();
    expect(assess([{ map: -1, truth: 0, n: 1, cluster: 0, stratum: 0 }], 1)).toBeNull();
  });

  it('does not promise everything after a run of right answers', () => {
    expect(atLeast(50)).toBeCloseTo(0.942, 3);
    expect(atLeast(5)).toBeCloseTo(0.549, 3);
  });
});

describe('drawing check points', () => {
  const labels = Uint8Array.from({ length: 10_000 }, (_, i) => (i < 100 ? 0 : i < 300 ? 1 : i < 4000 ? 2 : 3));

  it('shares points out in three ways', () => {
    expect(allocate([200, 3700, 6000], 150, 'equal')).toEqual([50, 50, 50]);
    expect(allocate([200, 3700, 6000], 99, 'anywhere')).toEqual([2, 37, 60]);
    expect(allocate([200, 3700, 6000], 150, 'balanced')).toEqual([27, 53, 70]);
    expect(allocate([4, 0, 6000], 100, 'equal')).toEqual([4, 0, 96]);
    expect(allocate([4, 3], 100, 'equal')).toEqual([4, 3]);
    for (const how of ['equal', 'balanced', 'anywhere'] as const) expect(allocate([317, 11, 5222, 90], 137, how).reduce((a, b) => a + b)).toBe(137);
  });

  it('takes the wanted number from each class, none twice, and none that is to be skipped', () => {
    const skip = Uint8Array.from(labels, (_, i) => (i % 2 ? 1 : 0));
    const drawn = drawSample(labels, [[1], [2], [3]], [20, 30, 500], skip, seededRandom(3));
    expect(drawn).toHaveLength(550);
    expect(new Set(drawn.map((d) => d.pixel)).size).toBe(550);
    for (const d of drawn) {
      expect(labels[d.pixel]).toBe(d.stratum + 1);
      expect(d.pixel % 2).toBe(0);
    }
    expect(drawn.slice(0, 60).some((d) => d.stratum !== drawn[0].stratum)).toBe(true);
    expect(drawSample(labels, [[1], [2], [3]], [20, 30, 500], skip, seededRandom(3))).toEqual(drawn);
    expect(drawSample(labels, [[1, 2, 3]], [9900], null, seededRandom(1))).toHaveLength(9900);
  });

  it('gives every pixel of a class the same chance', () => {
    const hits = new Array<number>(10).fill(0);
    const random = seededRandom(11);
    for (let i = 0; i < 4000; i++) for (const d of drawSample(new Uint8Array(10).fill(1), [[1]], [3], null, random)) hits[d.pixel]++;
    for (const h of hits) expect(Math.abs(h - 1200)).toBeLessThan(110);
  });

  it('expects the margin that the finished sample then has', () => {
    const sizes = [5000, 5000];
    const a = assess(fromMatrix([[85, 15], [15, 85]]), 2, sizes)!;
    // The sums know that 200 of 10,000 pixels were taken, which the forecast leaves out.
    expect(expectedMargin(sizes, [100, 100])).toBeCloseTo(marginOf(a.overall)! / Math.sqrt(0.98), 9);
  });
});

describe('training and testing', () => {
  const random = seededRandom(5);
  const list = Array.from({ length: 100 }, (_, id) => ({ id, classId: id % 4 === 0 ? 1 : 2, x: random() * 1000, y: random() * 1000 }));

  it('keeps close to the wanted share in every class', () => {
    const train = splitPlaces(list, 0.7, 1);
    const count = (c: number): number => list.filter((p) => p.classId === c && train.has(p.id)).length;
    expect(Math.abs(count(1) - 17.5)).toBeLessThan(2);
    expect(Math.abs(count(2) - 52.5)).toBeLessThan(2);
    expect(splitPlaces(list, 0.7, 1)).toEqual(train);
    expect(splitPlaces(list, 0.7, 2)).not.toEqual(train);
    expect(splitPlaces(list, 0, 1).size).toBe(0);
  });

  it('never puts neighbours on different sides', () => {
    const pairs = list.flatMap((p) => [p, { ...p, id: p.id + 1000, x: p.x + 3 }]);
    const train = splitPlaces(pairs, 0.5, 4);
    expect(train.size).toBeGreaterThan(60);
    for (const p of list) expect(train.has(p.id)).toBe(train.has(p.id + 1000));
  });

  it('lets a class that lies in one clump teach', () => {
    const clump = Array.from({ length: 20 }, (_, id) => ({ id, classId: 1, x: id * 4, y: 0 }));
    expect(splitPlaces(clump, 0.5, 1).size).toBe(20);
    expect(splitPlaces(clump, 0, 1).size).toBe(0);
  });

  it('leaves something to test with', () => {
    const few = [0, 1, 2].map((id) => ({ id, classId: 1, x: id * 100, y: 0 }));
    expect(splitPlaces(few, 0.9, 1).size).toBe(2);
    expect(splitPlaces(few, 0.1, 1).size).toBe(1);
  });
});

describe('ground truth from a map of classes', () => {
  it('takes the commonest class in each block', () => {
    const fine = Float32Array.from([1, 1, 2, NaN, 1, 3, NaN, NaN, 4, 4, 5, 5, 4, 4, 5, 6]);
    expect([...commonest(fine, 2, 2, 2)]).toEqual([1, NaN, 4, 5]);
  });

  it('knows what the codes mean when the file or the product says so', () => {
    const own = nameCodes([1, 2, 3], 'Your land cover map (Random forest classification). 1 = Forest; 2 = Bare ground; 3 = Water Image: Sentinel-2 2026-01-02. Made with Findspot 0.1.0.');
    expect(own.names.get(1)).toBe('Forest');
    expect(own.names.get(2)).toBe('Bare ground');
    expect(nameCodes([10, 40, 80]).names.get(40)).toBe('Cropland');
    expect(nameCodes([10, 40, 80]).worldcover).toBe(true);
    expect(nameCodes([1, 2, 3]).names.size).toBe(0);
    expect(nameCodes([10, 20]).worldcover).toBe(false);
  });
});

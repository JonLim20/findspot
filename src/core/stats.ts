/** Values below which the given shares of valid pixels fall. Uses an even sample, which is plenty for display. */
export function percentiles(data: Float32Array, shares: number[], mask?: Uint8Array | null, sampleSize = 60_000): number[] {
  const step = Math.max(1, Math.floor(data.length / sampleSize));
  const picked: number[] = [];
  for (let i = 0; i < data.length; i += step) {
    const v = data[i];
    if (v === v && (!mask || mask[i])) picked.push(v);
  }
  if (picked.length === 0) return shares.map(() => 0);
  const sorted = Float64Array.from(picked).sort();
  return shares.map((p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))]);
}

export function meanAndSd(data: Float32Array, mask: Uint8Array): { mean: number; sd: number } {
  let n = 0;
  let sum = 0;
  let sq = 0;
  for (let i = 0; i < data.length; i++) {
    if (!mask[i]) continue;
    n++;
    sum += data[i];
    sq += data[i] * data[i];
  }
  if (n === 0) return { mean: 0, sd: 1 };
  const mean = sum / n;
  return { mean, sd: Math.sqrt(Math.max(1e-12, sq / n - mean * mean)) };
}

/** 1 where every band has a value and the pixel is not hidden as cloud. */
export function validMask(bands: Float32Array[], hide?: Uint8Array | null): Uint8Array {
  const n = bands[0]?.length ?? 0;
  const mask = new Uint8Array(n).fill(1);
  for (const b of bands) for (let i = 0; i < n; i++) if (!Number.isFinite(b[i])) mask[i] = 0;
  if (hide) for (let i = 0; i < n; i++) if (hide[i]) mask[i] = 0;
  return mask;
}

/** Repeatable random numbers, so the same settings always give the same map. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How many pixels have each number, from 0 to 255. */
export function countLabels(labels: Uint8Array): number[] {
  const counts = new Array<number>(256).fill(0);
  for (const l of labels) counts[l]++;
  return counts;
}

/** Mean of the surrounding square, ignoring gaps. Runs in time independent of the radius. */
export function boxMean(data: Float32Array, width: number, height: number, radius: number): Float32Array {
  const sum = new Float64Array((width + 1) * (height + 1));
  const cnt = new Float64Array((width + 1) * (height + 1));
  const w1 = width + 1;
  for (let y = 0; y < height; y++) {
    let rs = 0;
    let rc = 0;
    for (let x = 0; x < width; x++) {
      const v = data[y * width + x];
      if (v === v) {
        rs += v;
        rc++;
      }
      sum[(y + 1) * w1 + x + 1] = sum[y * w1 + x + 1] + rs;
      cnt[(y + 1) * w1 + x + 1] = cnt[y * w1 + x + 1] + rc;
    }
  }
  const out = new Float32Array(data.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (data[i] !== data[i]) {
        out[i] = NaN;
        continue;
      }
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const s = sum[y1 * w1 + x1] - sum[y0 * w1 + x1] - sum[y1 * w1 + x0] + sum[y0 * w1 + x0];
      const c = cnt[y1 * w1 + x1] - cnt[y0 * w1 + x1] - cnt[y1 * w1 + x0] + cnt[y0 * w1 + x0];
      out[i] = s / c;
    }
  }
  return out;
}

/** Replaces isolated labels with the commonest label around them. 0 stays 0. */
export function tidyLabels(labels: Uint8Array, width: number, height: number, passes: number): Uint8Array {
  let cur = labels;
  const counts = new Uint8Array(256);
  for (let p = 0; p < passes; p++) {
    const next = cur.slice();
    for (let y = 0; y < height; y++) {
      const up = Math.max(0, y - 1);
      const down = Math.min(height - 1, y + 1);
      for (let x = 0; x < width; x++) {
        const own = cur[y * width + x];
        if (own === 0) continue;
        const left = Math.max(0, x - 1);
        const right = Math.min(width - 1, x + 1);
        let most = 0;
        let best = own;
        for (let yy = up; yy <= down; yy++) {
          for (let i = yy * width + left; i <= yy * width + right; i++) {
            const l = cur[i];
            if (l && ++counts[l] > most) {
              most = counts[l];
              best = l;
            }
          }
        }
        for (let yy = up; yy <= down; yy++) for (let i = yy * width + left; i <= yy * width + right; i++) counts[cur[i]] = 0;
        // Change only on a clear majority so that thin lines such as roads and walls survive.
        if (most >= 5) next[y * width + x] = best;
      }
    }
    cur = next;
  }
  return cur;
}

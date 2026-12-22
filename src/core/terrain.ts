import { boxMean } from './stats';

/** Slope in degrees and shaded relief from several directions, using Horn's 3 by 3 method. */
export function terrain(height: Float32Array, width: number, rows: number, sizeX: number, sizeY: number, radius: number): { slope: Float32Array; shade: Float32Array; relief: Float32Array } {
  const slope = new Float32Array(height.length).fill(NaN);
  const shade = new Float32Array(height.length).fill(NaN);
  const suns = [225, 270, 315, 360].map((az) => {
    const a = (az * Math.PI) / 180;
    const el = (35 * Math.PI) / 180;
    return [Math.sin(a) * Math.cos(el), Math.cos(a) * Math.cos(el), Math.sin(el)] as const;
  });
  const at = (x: number, y: number, fallback: number): number => {
    const v = height[Math.min(rows - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
    return v === v ? v : fallback;
  };
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const e = height[i];
      if (e !== e) continue;
      const a = at(x - 1, y - 1, e);
      const b = at(x, y - 1, e);
      const c = at(x + 1, y - 1, e);
      const d = at(x - 1, y, e);
      const f = at(x + 1, y, e);
      const g = at(x - 1, y + 1, e);
      const h = at(x, y + 1, e);
      const k = at(x + 1, y + 1, e);
      const east = (c + 2 * f + k - a - 2 * d - g) / (8 * sizeX);
      const north = (a + 2 * b + c - g - 2 * h - k) / (8 * sizeY);
      slope[i] = (Math.atan(Math.hypot(east, north)) * 180) / Math.PI;
      const len = Math.sqrt(east * east + north * north + 1);
      let s = 0;
      for (const [sx, sy, sz] of suns) s += Math.max(0, (-east * sx - north * sy + sz) / len);
      shade[i] = s / suns.length;
    }
  }
  const smooth = boxMean(height, width, rows, radius);
  const relief = new Float32Array(height.length);
  for (let i = 0; i < relief.length; i++) relief[i] = height[i] - smooth[i];
  return { slope, shade, relief };
}

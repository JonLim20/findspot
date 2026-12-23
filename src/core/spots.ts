/** Joins touching marked pixels into patches and returns the largest, with their centre and mean score. */
export function largestPatches(
  marked: Uint8Array,
  score: Float32Array,
  width: number,
  height: number,
  options: { keep: number; minPixels: number; /** Puts the patch with the highest score first, at its highest pixel, instead of the largest. */ strongest?: boolean },
): { col: number; row: number; pixels: number; score: number }[] {
  const seen = new Uint8Array(marked.length);
  const stack: number[] = [];
  const found: { col: number; row: number; pixels: number; score: number }[] = [];
  for (let start = 0; start < marked.length; start++) {
    if (!marked[start] || seen[start]) continue;
    const members: number[] = [];
    stack.push(start);
    seen[start] = 1;
    let sx = 0;
    let sy = 0;
    let sum = 0;
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      const x = i % width;
      const y = (i - x) / width;
      sx += x;
      sy += y;
      sum += score[i];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          const j = yy * width + xx;
          if (marked[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
    }
    if (members.length < options.minPixels) continue;
    if (options.strongest) {
      const top = members.reduce((a, b) => (score[b] > score[a] ? b : a));
      found.push({ col: top % width, row: Math.floor(top / width), pixels: members.length, score: score[top] });
      continue;
    }
    // A ring's average position falls in its empty middle, so use the member nearest to it.
    const cx = sx / members.length;
    const cy = sy / members.length;
    let best = members[0];
    let bestD = Infinity;
    for (const i of members) {
      const dx = (i % width) - cx;
      const dy = Math.floor(i / width) - cy;
      const q = dx * dx + dy * dy;
      if (q < bestD) {
        bestD = q;
        best = i;
      }
    }
    found.push({ col: best % width, row: Math.floor(best / width), pixels: members.length, score: sum / members.length });
  }
  return found.sort((a, b) => (options.strongest ? b.score - a.score : b.pixels - a.pixels)).slice(0, options.keep);
}

import { useLayoutEffect, useRef } from 'preact/hooks';
import { converter, gridBox, pixelSizeM, sharedBox } from '../core/geo';
import { computeMeasure, type Measure } from '../core/measures';
import { paintScore } from '../core/render';
import { usualRange } from '../core/separate';
import type { Band, LngLatBox, Scene } from '../core/types';

/** A few thousand pixels of the open picture, to show many scores of the same ground at once. */
export interface Cutting {
  scene: Scene;
  bands: Scene['bands'];
  more?: Scene['more'];
  width: number;
  height: number;
}

/** Fewer pixels than this across would show squares and no ground. */
const FEWEST = 24;

/** Cuts out the middle of what is on the screen, or of the whole picture where the screen shows none of it. */
export function cutOut(scene: Scene, screen: LngLatBox | null, width: number, height: number, hideCloud: boolean): Cutting {
  const g = scene.grid;
  const metres = pixelSizeM(g);
  const seen = screen && sharedBox(screen, gridBox(g));
  let [left, top, right, bottom] = [0, 0, g.width, g.height];
  if (seen) {
    const { fromLngLat } = converter(g.proj);
    const corners = [[seen[0], seen[1]], [seen[0], seen[3]], [seen[2], seen[1]], [seen[2], seen[3]]].map(([lng, lat]) => fromLngLat(lng, lat));
    const cols = corners.map(([x]) => (x - g.left) / g.resX);
    const rows = corners.map(([, y]) => (g.top - y) / g.resY);
    [left, right] = [Math.max(0, Math.min(...cols)), Math.min(g.width, Math.max(...cols))];
    [top, bottom] = [Math.max(0, Math.min(...rows)), Math.min(g.height, Math.max(...rows))];
  }
  // Metres on the ground for each pixel of the small picture.
  const scale = Math.max(Math.min(((right - left) * metres.x) / width, ((bottom - top) * metres.y) / height), (FEWEST * metres.x) / width);
  const from = new Int32Array(width * height);
  for (let j = 0; j < height; j++) {
    const row = Math.floor((top + bottom) / 2 + ((j + 0.5 - height / 2) * scale) / metres.y);
    for (let i = 0; i < width; i++) {
      const col = Math.floor((left + right) / 2 + ((i + 0.5 - width / 2) * scale) / metres.x);
      const at = row * g.width + col;
      from[j * width + i] = col >= 0 && row >= 0 && col < g.width && row < g.height && !(hideCloud && scene.cloud?.[at]) ? at : -1;
    }
  }
  const cut = (b: Band): Band => ({ ...b, data: Float32Array.from(from, (at) => (at < 0 ? NaN : b.data[at])) });
  return { scene, width, height, bands: scene.bands.map(cut), more: scene.more?.map(cut) };
}

/** A score on that piece of ground, in the colours it would have on the map. */
export function SmallPicture({ measure, of }: { measure: Measure; of: Cutting }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const out = new Uint8ClampedArray(of.width * of.height * 4);
    paintScore(out, computeMeasure(measure, of), usualRange(of.scene, measure), measure.ramp);
    ref.current!.getContext('2d')!.putImageData(new ImageData(out, of.width, of.height), 0, 0);
  }, [measure, of]);
  return <canvas ref={ref} width={of.width} height={of.height} aria-hidden="true" />;
}

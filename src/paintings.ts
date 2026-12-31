import type { Grid } from './core/types';
import { renderResult } from './core/render';
import { readable } from './layers';
import { seenLand, seenResult, seenTrees, viewPainting } from './pixels';
import { reliefPainting } from './relief';
import * as s from './state';
import { treesPainting } from './trees';

/** Finished pictures of the layers. The map and the models that look at it share them, so that both see the same. */

/** A finished picture with a number of its own, which changes each time it is painted again. */
export interface Painting {
  canvas: HTMLCanvasElement;
  version: number;
}

let painted = 0;

/** Keeps finished pictures, and paints one again only when something it depends on has changed. */
export class Paintings {
  private readonly kept = new Map<string | number, { painting: Painting; from: unknown[] }>();

  get(id: string | number, grid: Grid, from: unknown[], paint: () => Uint8ClampedArray<ArrayBuffer>): Painting {
    const old = this.kept.get(id);
    if (old && old.from.length === from.length && old.from.every((v, i) => v === from[i])) return old.painting;
    const painting: Painting = { canvas: old?.painting.canvas ?? document.createElement('canvas'), version: ++painted };
    painting.canvas.width = grid.width;
    painting.canvas.height = grid.height;
    painting.canvas.getContext('2d')!.putImageData(new ImageData(paint(), grid.width, grid.height), 0, 0);
    this.kept.set(id, { painting, from });
    return painting;
  }

  /** Lets go of what is not on the list. */
  keepOnly(ids: (string | number)[]): void {
    for (const id of this.kept.keys()) if (!ids.includes(id)) this.kept.delete(id);
  }
}

const paintings = new Paintings();

/** Lets go of the pictures of layers that are gone. */
export function forgetPaintings(): void {
  paintings.keepOnly(s.layers.value.flatMap((l) => [l.id, `unsure ${l.id}`, `main ${l.id}`, `second ${l.id}`]));
}

interface How {
  /** The date that a view of the picture is painted from. */
  picture: 'main' | 'second';
  /** Whether only the doubtful places of a result are marked. */
  unsure?: boolean;
  /** Whether another result lies below, which a shade would discolour. */
  noShade?: boolean;
}

/** A layer as the map shows it, on its own pixels and at full strength. Null while its heights are still being read. */
export function paintLayer(l: s.Layer, { picture, unsure = false, noShade = false }: How): { picture: Painting; grid: Grid } | null {
  if (l.kind === 'relief') {
    const land = seenLand(l);
    if (!land) return null;
    const { from, paint } = reliefPainting(l, land);
    return { picture: paintings.get(l.id, land.grid, from, paint), grid: land.grid };
  }
  if (l.kind === 'trees') {
    const canopy = seenTrees(l);
    if (!canopy) return null;
    const { from, paint } = treesPainting(l, canopy);
    return { picture: paintings.get(l.id, canopy.grid, from, paint), grid: canopy.grid };
  }
  if (l.kind === 'picture') {
    const { grid, from, paint } = viewPainting(l, picture);
    return { picture: paintings.get(`${picture} ${l.id}`, grid, from, paint), grid };
  }
  const layer = s.styleOf(l);
  const r = seenResult(l);
  const working = s.step.value === 'analyse' && Boolean(l.result.outlines);
  // Only marks have a shade around them. Without this, a picture would be painted again whenever something below it changes.
  const bare = noShade && !readable(l);
  const painting = paintings.get(unsure ? `unsure ${l.id}` : l.id, r.grid, [r, l.onlyClass, l.topShare, l.showUnreliable, l.showPlain, unsure, layer, working, bare], () => renderResult(r, { like: l.result, only: l.onlyClass, topShare: l.topShare, showUnreliable: l.showUnreliable, showPlain: l.showPlain, onlyUnreliable: unsure, layer, working, noShade: bare }));
  return { picture: painting, grid: r.grid };
}

import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { percentiles } from '../../core/stats';
import type { Band, BandKey, Scene } from '../../core/types';
import * as s from '../../state';
import { Prompt } from '../parts';
import { showOneBand } from './OwnMix';

/** What a band is. Nearly everything the app explains rests on this one word. */

const bandsOf = (scene: Scene): Band[] => scene.bands.filter((b) => b.key !== 'shade');

function sayBand(scene: Scene): string {
  const n = bandsOf(scene).length;
  if (scene.kind === 'radar') return 'A band is one picture of the place out of several taken together. Radar sends out pulses and listens to their echo, and each band is one way of listening.';
  if (scene.kind === 'elevation') return 'A band is one picture of the place out of several that lie on top of each other. Here they are the height, the steepness, and the small bumps and hollows.';
  return `A band is the picture in one kind of light, such as red, or near-infrared, which our eyes cannot see. This image has ${n}.`;
}

/** The word itself, wherever an explanation leans on it. Resting on it says what it means. */
export function BandWord({ children }: { children: ComponentChildren }) {
  const scene = s.scene.value;
  if (!scene) return <>{children}</>;
  return (
    <button type="button" class="term" data-tip={sayBand(scene)}>
      {children}
    </button>
  );
}

/** A text in which the first "band" or "bands" explains itself. */
export function withBands(text: string): ComponentChildren {
  const at = text.search(/\bbands?\b/i);
  if (at < 0) return text;
  const word = text.slice(at).match(/^\w+/)![0];
  return (
    <>
      {text.slice(0, at)}
      <BandWord>{word}</BandWord>
      {text.slice(at + word.length)}
    </>
  );
}

/** What stands out in each kind of light, in the few words that fit under a small picture. */
const SHOWS: Partial<Record<BandKey, string>> = {
  blue: 'Haze shows first',
  green: 'Close to what we see',
  red: 'Plants are dark',
  rededge: 'Plants begin to glow',
  nir: 'Plants are bright, water is black',
  swir1: 'Damp ground is dark',
  swir2: 'Dry and burnt ground is bright',
  vv: 'Rough ground and walls are bright',
  vh: 'Trees and bushes are bright',
  height: 'High ground is bright',
  slope: 'Steep ground is bright',
  relief: 'Banks are bright, hollows are dark',
};

/** Those that look least like each other, so that the difference shows at a glance. */
function telling(scene: Scene): Band[] {
  const bands = bandsOf(scene);
  const has = (k: BandKey): boolean => bands.some((b) => b.key === k);
  const keys = (['green', 'red', 'nir', has('swir1') ? 'swir1' : 'rededge', 'vv', 'vh', 'height', 'slope', 'relief'] as BandKey[]).filter(has);
  return (keys.length > 1 ? keys.map((k) => bands.find((b) => b.key === k)!) : bands).slice(0, 4);
}

export function WhatIsABand() {
  const scene = s.scene.value!;
  const bands = bandsOf(scene);
  const shown = telling(scene);
  const v = s.view.value;
  return (
    <Prompt id="what-band" ask="What is a band?">
      {scene.kind === 'optical' ? (
        <p>
          A band is the picture in one kind of light. A phone camera records three: red, green and blue. This image has {bands.length}
          {bands.some((b) => ['nir', 'nir2', 'swir1', 'swir2'].includes(b.key)) ? ', and some of them, such as near-infrared, are light that our eyes cannot see.' : '.'}
        </p>
      ) : (
        <p>{sayBand(scene)}</p>
      )}
      {shown.length > 1 && (
        <>
          <p>Here is the same place in {shown.length === bands.length ? 'each of them' : `${['two', 'three', 'four'][shown.length - 2]} of them`}. {scene.kind === 'optical' ? 'Where the ground reflects a lot of that light, the picture is bright.' : 'Bright means a high value.'} Click one to see it large.</p>
          <ul class="band-pictures">
            {shown.map((b) => {
              const on = v?.id === 'mix' && v.bands.length === 1 && v.bands[0] === b.key;
              return (
                <li key={b.key}>
                  <button type="button" class={on ? 'on' : ''} aria-pressed={on} data-tip={on ? 'Goes back to the view you had before.' : `Shows only ${b.label} on the map. Click it again to go back.`} onClick={() => showOneBand(on ? null : b.key)}>
                    <Small scene={scene} band={b} />
                    <strong>{b.label.replace(/ \d$/, '')}</strong>
                    {SHOWS[b.key] && <span>{SHOWS[b.key]}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p>
        {bands.length > 2
          ? 'A screen can show only three at a time, one as red, one as green and one as blue. That is all a view is. An index compares two or more of them and gives each place one number.'
          : 'A view puts them on the screen in colour, and an index turns them into one number for each place.'}
      </p>
    </Prompt>
  );
}

const SIDE = 150;

/** The whole image in one band, small and in grey. */
function Small({ scene, band }: { scene: Scene; band: Band }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height } = scene.grid;
  // A square out of the middle, so that long images do not become slivers.
  const side = Math.min(width, height);
  const limits = useMemo(() => percentiles(band.data, [0.02, 0.98], scene.cloud?.map((v) => 1 - v), 20_000), [scene, band]);
  useLayoutEffect(() => {
    const g = ref.current!.getContext('2d')!;
    const picture = g.createImageData(SIDE, SIDE);
    const [low, high] = limits;
    for (let y = 0, i = 0; y < SIDE; y++) {
      const row = Math.floor((height - side) / 2 + ((y + 0.5) * side) / SIDE);
      for (let x = 0; x < SIDE; x++, i += 4) {
        const v = band.data[row * width + Math.floor((width - side) / 2 + ((x + 0.5) * side) / SIDE)];
        if (v !== v) continue;
        picture.data.fill(((v - low) / (high - low || 1)) * 255, i, i + 3);
        picture.data[i + 3] = 255;
      }
    }
    g.putImageData(picture, 0, 0);
  }, [scene, band]);
  return <canvas ref={ref} width={SIDE} height={SIDE} />;
}

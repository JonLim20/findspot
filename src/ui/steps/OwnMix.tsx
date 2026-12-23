import { batch } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { tellingBands } from '../../core/bandsets';
import { list } from '../../core/describe';
import { measureById } from '../../core/measures';
import type { BandKey } from '../../core/types';
import { leaders } from '../../core/patterns';
import { pcaFirst } from '../../core/suggest';
import { lower, PAIRS, type Mix, type PairId, type View } from '../../core/views';
import * as s from '../../state';
import { Papers } from '../Papers';
import { Button, Options, Prompt, type Option } from '../parts';
import { withBands } from './Bands';
import { mixThese, openPca } from './MethodHelp';

const usable = () => s.scene.value!.bands.filter((b) => b.key !== 'shade');

/** Opens the mixer on what is already on the map, so that the picture does not jump. */
export function startMix(from: View): void {
  const bands = usable().map((b) => b.key);
  if (!s.mix.value) {
    const shown = (from.measure ? measureById(from.measure).needs : from.bands).filter((k) => bands.includes(k));
    const fill = [...shown, ...bands.filter((k) => !shown.includes(k)), bands[0], bands[0]].slice(0, 3) as Mix['bands'];
    s.mix.value = { count: Math.min(3, from.bands.length === 1 || bands.length < 2 ? 1 : bands.length < 3 ? 2 : 3) as Mix['count'], bands: fill, pair: 'red-cyan' };
  }
  s.viewId.value = 'mix';
}

/** What was on the map before a band was shown by itself, to go back to. */
let before: { view: string; mix: Mix | null } | null = null;

/** Shows a single band on the map, or with null goes back to what was there before. */
export function showOneBand(key: BandKey | null): void {
  batch(() => {
    const now = s.view.value!;
    if (!key) {
      if (before?.mix) s.mix.value = before.mix;
      s.viewId.value = before && s.views.value.some((v) => v.id === before!.view) ? before.view : (s.readyView.value ?? s.views.value[0].id);
      before = null;
      return;
    }
    if (now.id !== 'mix' || now.bands.length > 1) before = { view: now.id, mix: s.mix.value };
    if (now.group !== 'mix' && now.group !== 'index') s.readyView.value = now.id;
    const others = usable().map((b) => b.key).filter((k) => k !== key);
    const [, second, third] = s.mix.value?.bands ?? [key, others[0] ?? key, others[1] ?? key];
    s.mix.value = { count: 1, bands: [key, second, third], pair: s.mix.value?.pair ?? 'red-cyan' };
    s.viewId.value = 'mix';
  });
}

const COUNTS: { count: Mix['count']; name: string; say: string; tip: string }[] = [
  { count: 1, name: '1 band', say: 'One band by itself, from low to high. The plainest way to judge it. You choose its colours and its range below.', tip: 'Shows a single band. You can then choose its colour ramp and clip its values.' },
  { count: 2, name: '2 bands', say: 'Two bands in two colours. Where both are equally strong the picture is even in colour, and it takes one colour where one band is stronger.', tip: 'Shows two bands against each other, each in its own colour.' },
  { count: 3, name: '3 bands', say: 'Three bands as red, green and blue, which is how a screen makes every colour. It holds the most, and takes the most practice to read.', tip: 'Shows any three bands as red, green and blue.' },
];

/** The layer's own colours and range go right below the band they belong to. */
export function OwnMix({ children }: { children?: ComponentChildren }) {
  const mix = s.mix.value!;
  const bands = usable();
  const set = (part: Partial<Mix>): void => {
    s.mix.value = { ...mix, ...part };
    s.viewId.value = 'mix';
  };
  const colours = mix.count === 1 ? ['Band'] : mix.count === 2 ? PAIRS[mix.pair].names.map((n) => n[0].toUpperCase() + n.slice(1)) : ['Red', 'Green', 'Blue'];
  const dots = mix.count === 1 ? [] : mix.count === 2 ? PAIRS[mix.pair].colours : ['#ff0000', '#00ff00', '#0000ff'];
  return (
    <>
      <PcaFirst />
      <div class="chips counts" role="group" aria-label="How many bands to show">
        {COUNTS.map((c) => {
          const off = c.count > bands.length;
          return (
            <button type="button" key={c.count} class={mix.count === c.count ? 'on' : ''} aria-pressed={mix.count === c.count} aria-disabled={off || undefined} data-tip={off ? `This image has only ${bands.length} band${bands.length === 1 ? '' : 's'}.` : c.tip} onClick={() => !off && set({ count: c.count })}>
              {c.name}
            </button>
          );
        })}
      </div>
      <p class="small">{withBands(COUNTS[mix.count - 1].say)}</p>
      <div class={`mix of-${mix.count}`}>
        {colours.map((colour, i) => (
          <label key={i} class="small" for={`mix-${i}`}>
            <span>
              {dots[i] && <i class="dot-key" style={{ background: dots[i] }} />} {colour}
            </span>
            <select
              id={`mix-${i}`}
              data-tip={mix.count === 1 ? 'The band to show. The up and down arrow keys step through them all.' : `The band to show in ${colour.toLowerCase()}.`}
              value={mix.bands[i]}
              onChange={(e) => {
                const next = [...mix.bands] as Mix['bands'];
                next[i] = e.currentTarget.value as BandKey;
                set({ bands: next });
              }}
            >
              {bands.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {mix.count === 2 && (
        <label class="small row" for="mix-pair">
          Colours
          <select id="mix-pair" class="slim grow" value={mix.pair} data-tip={PAIRS[mix.pair].tip} onChange={(e) => set({ pair: e.currentTarget.value as PairId })}>
            {(Object.keys(PAIRS) as PairId[]).map((p) => (
              <option key={p} value={p}>
                {PAIRS[p].name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div class="explain">
        <p>{s.view.value?.tip}</p>
        <Papers list={[mix.count > 1 ? { id: 'riebeek', on: 'how to read a picture in colours we cannot see' } : { id: 'crameri', on: 'how colours mislead, and which do not' }]} />
      </div>
      {children}
      <div class="prompts">
        <Prompt id="which-bands-to-mix" ask="Which bands should I mix?">
          <BandsToMix set={set} />
        </Prompt>
      </div>
    </>
  );
}

/** Which bands to mix is easier to say once the image has shown where its differences lie. */
function PcaFirst() {
  const scene = s.scene.value!;
  if (!s.prompts.value || !pcaFirst(scene)) return null;
  const done = s.results.value.find((l) => l.result.pca)?.result.pca;
  const three = done && leaders(done, 3);
  const now = s.mix.value!;
  if (three?.length === 3) {
    const mixed = now.count === 3 && three.every((k, i) => now.bands[i] === k);
    return (
      <div class="advice">
        <p>
          <strong>From your PCA:</strong> the bands that count most in its first three components are {list(three.map((k) => lower(scene.bands.find((b) => b.key === k)!.label)))}. Each stands for a different pattern, so together they are a good mix to try.
        </p>
        <div class="row">
          <Button id="mix-pca" pressed={mixed} tip="Shows these three bands as red, green and blue." onClick={() => mixThese(three)}>
            {mixed ? 'On the map' : 'Mix these three'}
          </Button>
          <Button kind="quiet" id="pca-again" tip="Goes back to the components and their table, in Analyse." onClick={openPca}>
            See the PCA again
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div class="advice">
      <p>
        <strong>Tip: do a PCA first.</strong> Principal component analysis (PCA) boils all the bands down to a few pictures, called components, that hold most of the differences in this image. It is where the next step, Analyse, begins. Its table then says which bands are worth mixing.
      </p>
      <Button id="pca-first" tip="Goes to Analyse, with the principal component analysis ready to run. Your own mix is kept for when you come back." onClick={openPca}>
        Go to the PCA
      </Button>
    </div>
  );
}

function BandsToMix({ set }: { set: (part: Partial<Mix>) => void }) {
  const scene = s.scene.value!;
  const now = s.mix.value!;
  const label = (k: BandKey): string => scene.bands.find((b) => b.key === k)!.label;
  const items: Option[] = [];
  const offer = (keys: BandKey[] | null, what: string, why: string): void => {
    if (!keys) return;
    const count = keys.length as Mix['count'];
    items.push({ label: `${what}: ${list(keys.map(label))}`, why, on: now.count === count && keys.every((k, i) => now.bands[i] === k), pick: () => set({ count, bands: [...keys, ...now.bands.slice(count)] as Mix['bands'] }) });
  };
  offer(tellingBands(scene, 3), 'The three that show most', 'In this very image, no other three vary so much while repeating each other so little.');
  offer(tellingBands(scene, 2), 'The two that show most', 'The same test for two. Whatever stands out in one colour differs in one band and not in the other.');
  if (scene.bands.some((b) => b.key === 'nir')) offer(['nir'], 'One to begin with', 'Plants are bright in it and water is black, so differences in growth stand out without any mixing.');
  return (
    <>
      <p>Bands next to each other, such as green and red, often show nearly the same picture. Mix bands that lie far apart, and leave out the ones that only repeat another.</p>
      <Options items={items} />
      <Papers list={[{ id: 'sheffield', on: 'the test used here to choose bands' }]} />
    </>
  );
}

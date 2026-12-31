import { batch } from '@preact/signals';
import { readInstead, readOver, sayRead } from '../../asShown';
import { sayDate, sayWhen } from '../../core/describe';
import type { MethodId } from '../../core/types';
import { lower } from '../../core/views';
import { layerName, looksAtMap, readable } from '../../layers';
import { chooseRaster, IMAGE, imageItem, rasterGroups, rasterOf, takesOne } from '../../raster';
import * as s from '../../state';
import { Menu, type MenuItem } from '../Menu';
import { Papers } from '../Papers';
import { Hint, Options, Prompt, type Option } from '../parts';
import { AlsoUse } from './AlsoUse';
import { ModelReads } from './ModelReads';

/** The first thing in every method: what it is to work on. Where a method needs all bands or more than one date, it says so and why. */

const WHAT = 'A raster is a picture made of pixels that each hold a number: a band, an index such as NDVI, a slope map, or a layer that Findspot made.';

/** Why a method takes the whole image and not one raster. */
const WHY: Partial<Record<MethodId, string>> = {
  highlight: 'This method makes rasters out of the bands. Whatever you make here can then be chosen in the other methods.',
  material: 'It knows a material by its mix of bands. One raster alone would confuse it with everything of the same value.',
  group: 'Your saved groups were learned from bands, so Findspot looks for them in the same bands here.',
  unmix: 'It works out shares from how the bands differ. It needs at least as many bands as there are materials.',
  teach: 'It learns what sets your classes apart from all bands together, and works out indices from them by itself.',
  compare: 'It takes one date from the other. The index you choose below is worked out for both.',
  season: 'It reads every clear date in the period you choose below, and works out one index for each.',
};

const ABOUT: Partial<Record<MethodId, string>> = {
  threshold: 'Threshold cuts one raster, so choose the one in which the ground you are after differs most from the rest.',
  group: 'All bands is the usual choice. With one raster, Group sorts its values alone.',
  shapes: 'All bands is the usual choice. One raster helps where a feature shows in that alone.',
  unusual: 'All bands is the usual choice. With one raster, it looks for places much higher or lower than the ground around them.',
};

function OneRaster({ id }: { id: MethodId }) {
  const scene = s.scene.value!;
  const item = rasterOf(id);
  const groups = rasterGroups(scene).map((g) => ({ ...g, items: g.items as MenuItem[] }));
  const about = ABOUT[id];
  return (
    <>
      <Menu id="raster" label="Raster to analyse" tip="Choose what this method works on. Up and down arrow keys step through the list." value={item.id} groups={[...(takesOne(id) ? [{ items: [imageItem(scene)] }] : []), ...groups]} onPick={(x) => chooseRaster(id, x)} />
      {item.about && item.id !== IMAGE && <p class="small muted">{item.about}</p>}
      {about && <p class="small muted">{about}</p>}
    </>
  );
}

/** Outline, Find alike and Find by name look at the map as a picture, so choosing a raster changes the map. */
function OnePicture() {
  const over = readOver();
  const items = (list: s.Layer[]): MenuItem[] => list.map((l) => ({ id: `layer ${l.id}`, name: layerName(l), note: 'in Layers', tip: `Puts ${lower(layerName(l))} on the map, and the model then looks at that.` }));
  const views = (groups: string[]): MenuItem[] => s.views.value.filter((v) => groups.includes(v.group)).map((v) => ({ id: `view ${v.id}`, name: v.name, note: v.technical, tip: v.tip }));
  const stack = over.length > 1;
  const value = stack ? 'stack' : over.length ? `layer ${over[0].id}` : `view ${s.view.value!.id}`;
  const pick = (id: string): void => {
    if (id === 'stack') return;
    if (id.startsWith('layer ')) return readInstead(Number(id.slice(6)));
    batch(() => {
      readInstead(null);
      s.viewId.value = id.slice(5);
    });
  };
  return (
    <Menu
      id="raster"
      label="Raster to analyse"
      tip="Choose the picture that the model looks at. The map changes with it, because the model gets what you see."
      value={value}
      groups={[
        ...(stack ? [{ items: [{ id: 'stack', name: 'The layers as they lie now', tip: `The model gets ${sayRead()}.` }] }] : []),
        { title: 'Your image', items: views(['colour', 'mix']) },
        { title: 'Made in Findspot', items: items(s.layers.value.filter((l) => (s.isResult(l) || s.covers(l)) && readable(l))) },
        { title: 'One index', items: views(['score', 'catalogue', 'own', 'index']) },
        { title: 'Other mixes', items: views(['more', 'dates']) },
      ]}
      onPick={pick}
    />
  );
}

/** What a method that takes everything works on, in the place where the others have their list. */
function Whole({ id }: { id: MethodId }) {
  const scene = s.scene.value!;
  const second = s.second.value?.scene;
  const what =
    id === 'season' ? 'Many dates of this place'
    : id === 'compare' ? 'Your image and a second date'
    : imageItem(scene).name;
  const which = id === 'season' ? '' : id === 'compare' ? `${sayWhen(scene)}${second ? ` and ${second.date ? sayDate(second.date) : 'the second image'}` : ', and one you choose below'}` : `${scene.sensorName}, ${sayWhen(scene)}`;
  return (
    <div class="whole" id="raster">
      <p>
        <strong>{what}</strong> {which && <span class="choice-note">{which}</span>}
      </p>
      <p class="small muted">{WHY[id]}</p>
    </div>
  );
}

export function RasterChoice({ id }: { id: MethodId }) {
  const pictured = looksAtMap(id);
  const single = id === 'threshold' || (takesOne(id) && !(id === 'group' && s.sorted.value));
  return (
    <section class="raster" aria-label="Raster to analyse">
      <div class="row between">
        <span class="label">
          Raster to analyse <Hint tip={WHAT} />
        </span>
        <button type="button" class="link small" id="other-image" data-tip="Goes back to the Image step, where you can open another date, another satellite or a file of your own. Your results stay with the image they were made from." onClick={() => (s.step.value = 'image')}>
          Another image
        </button>
      </div>
      {pictured ? <OnePicture /> : single ? <OneRaster id={id} /> : <Whole id={id} />}
      {pictured && <ModelReads />}
      {(id === 'teach' || id === 'shapes') && !(id === 'teach' && s.trained.value) && (id === 'teach' || rasterOf('shapes').id === IMAGE) && <AlsoUse of={id} />}
    </section>
  );
}

/** When one raster says more than all the bands, and which. */
export function WhichRaster({ id }: { id: 'threshold' | 'group' | 'shapes' | 'unusual' }) {
  const items = rasterGroups(s.scene.value!).flatMap((g) => g.items);
  const now = rasterOf(id).id;
  const option = (raster: string, why: string): Option[] => {
    const x = items.find((i) => i.id === raster && !i.off);
    return x ? [{ label: `${x.name}${x.note && x.note !== 'one band' ? ` (${x.note})` : ''}`, why, on: now === raster, pick: () => chooseRaster(id, raster) }] : [];
  };
  const pca = items.find((x) => x.measure?.startsWith('component'));
  const list: Option[] = [
    ...(id === 'threshold' ? [] : [{ label: 'All bands', why: { group: 'To sort ground of every kind. Two kinds that share one value of an index often differ in another band.', shapes: 'To find edges of every kind, above all moats, ponds and fields.', unusual: 'To find what is odd in any way at all, also by its mix of colours.' }[id], on: now === IMAGE, pick: () => chooseRaster(id, IMAGE) }]),
    ...option('index ndvi', 'For plants: how much of the area is green, and where crops grow better or worse.'),
    ...option('index ndwi', 'For open water: ponds, moats, canals and flooded fields.'),
    ...option('index bsi', 'For bare ground: ploughing, clearance, tracks and spoil.'),
    ...option('index gli', 'For plants in a picture without infrared light.'),
    ...option('slope', 'For ground too steep to plough or build on, terraces, banks and the sides of mounds.'),
    ...option('index relief', 'For low mounds and shallow ditches, which stand a little above or below the ground around them.'),
    ...option('index rough', 'For radar: smooth water and wet fields are low, buildings and trees are high.'),
    ...(pca ? option(pca.id, 'For a pattern that you saw in a component and want to measure. Its values mean nothing outside this image, so its limits cannot be used on another.') : []),
  ];
  return (
    <Prompt id="which-raster" ask="Which raster should I choose?">
      <p>{WHAT}</p>
      <Options items={list} />
      <p>
        <strong>How to tell a good one.</strong> {id === 'threshold' ? 'What you are after should be clearly lighter or darker than all the rest, everywhere in the image. In the chart below it then makes a hump of its own, with a dip where the limit belongs. If there is only one hump, no limit will part the two cleanly, and another raster may.' : 'Show it on the map first. If you can see the feature in it more clearly than in natural colour, the method probably can too.'}
      </p>
      <p>Anything you make under Highlight, such as another index or a PCA component, appears in this list as long as it is in Layers.</p>
      <Papers list={[{ id: 'montero', on: 'which indices there are, with the formula and the source of each' }]} />
    </Prompt>
  );
}

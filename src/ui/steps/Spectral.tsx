import { analysisBands, findSpots } from '../../actions';
import { sayShare } from '../../core/describe';
import { averageOf } from '../../core/material';
import { percentiles } from '../../core/stats';
import type { AnalysisResult, BandKey, Mixture, Scene } from '../../core/types';
import { SIZES } from '../../core/unusual';
import { spectraNow } from '../../models';
import {
  canUndoPlace, changeMaterial, changePlaces, classesToUnmix, GOOD_CLICKS, MATERIAL_COLOUR, materialReadings, materialsWanted, mostMaterials, runMaterial, runUnmix, runUnusual, sayPixels, showPart, takeSpots, undoPlace,
} from '../../spectral';
import * as s from '../../state';
import { shortBand } from '../bandNames';
import { Lines, sayIn, type Line } from '../Lines';
import { Papers } from '../Papers';
import { Button, Choice, Hint, Icon, Options, Prompt, Slider, Toggle } from '../parts';
import { OpenSpectra } from './Saved';

/** Settings, results and questions of Find unusual, Find material and Unmix. */

/** Widths a user can ask for, in pixels. */
const WIDTHS = [1, 3, 5, 9, 15];

export function spectralMissing(id: 'unusual' | 'material' | 'unmix'): string | null {
  const scene = s.scene.value!;
  const bands = scene.bands.filter((b) => b.key !== 'shade').length;
  if (id === 'material') {
    if (bands < 2) return 'This image has a single band. Telling one material from another takes at least two.';
    if (s.materialFrom.value === 'file') return s.spectra.value ? (spectraNow(materialReadings.value.bands, s.spectra.value.picked)!.problem ?? null) : 'Open a table of spectra and this will be ready.';
    return materialReadings.value.list.some((x) => x.values) ? null : 'Click the material on the map and this will be ready.';
  }
  if (id === 'unmix') {
    if (scene.kind !== 'optical') return 'Unmix needs an optical image. Light from the parts of a pixel adds up, and radar echoes and heights do not.';
    if (bands < 3) return 'This image has too few bands. Unmix needs at least three.';
    if (s.mixFrom.value === 'file') {
      const f = s.spectra.value;
      if (!f) return 'Open a table of spectra and this will be ready.';
      return f.model.materials.length < 2 ? 'This table has only one material. Unmix needs at least two.' : spectraNow(analysisBands(scene))!.problem;
    }
    if (s.mixFrom.value === 'examples' && classesToUnmix(scene).length < 2) return 'Ready once Teach has two classes with an example in this image.';
  }
  return null;
}

// ---------- Find unusual ----------

export function UnusualSettings() {
  const scene = s.scene.value!;
  const against = s.oddAgainst.value;
  const size = s.oddSize.value;
  return (
    <>
      <div class="field">
        <span class="label">Compare each place with</span>
        <Choice
          label="Compare each place with"
          value={against}
          options={[
            { id: 'ground', name: 'The ground around it', note: 'local', tip: 'Finds things that do not match what lies beside them, even if there are many like them elsewhere. The usual choice for a survey.' },
            { id: 'image', name: 'The whole image', note: 'global', tip: 'Finds ground that is rare in the image as a whole, however large the patch, such as one burnt field or a single quarry.' },
          ]}
          onChange={(v) => (s.oddAgainst.value = v)}
        />
      </div>
      {against === 'ground' && (
        <div class="field">
          <span class="label">
            About how wide is it? <Hint tip="The size of the thing you are after, from side to side. A guess is enough. If you say nothing, it tries four sizes and keeps the strongest answer at each place." />
          </span>
          <div class="chips" role="radiogroup" aria-label="About how wide is it?">
            <button type="button" role="radio" aria-checked={size === null} class={size === null ? 'on' : ''} data-tip={`Tries ${SIZES.map((n) => sayPixels(n, scene)).join(', ')} and keeps the strongest answer at each place.`} onClick={() => (s.oddSize.value = null)}>
              Any size
            </button>
            {WIDTHS.map((n) => (
              <button type="button" role="radio" key={n} aria-checked={size === n} class={size === n ? 'on' : ''} data-tip={`${n === 1 ? 'A single pixel' : `${n} pixels`}. Something half as wide or twice as wide will mostly be missed.`} onClick={() => (s.oddSize.value = n)}>
                {sayPixels(n, scene)}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function UnusualFine() {
  const scene = s.scene.value!;
  if (s.oddAgainst.value !== 'ground') return null;
  return (
    <Slider id="ring" label={`Looks ${sayPixels(s.oddRing.value, scene)} around each place`} tip="Width of the ring of ground that each place is compared with. A wide one knows its ground better. A narrow one keeps to the same field, and picks up more of the grain of the image." min={6} max={30} step={1} value={s.oddRing.value} low="Nearby" high="Far around" onInput={(v) => (s.oddRing.value = v)} />
  );
}

export const runUnusualAndList = async (): Promise<void> => {
  const before = s.result.value;
  await runUnusual();
  // The list is the point of this method. The slider under the result brings the whole score back.
  if (s.result.value !== before && s.result.value?.odd) findSpots();
};

export function UnusualPrompts() {
  const scene = s.scene.value!;
  const pick = (n: number | null) => ({ pick: () => void (s.oddSize.value = n), on: s.oddSize.value === n });
  return (
    <>
      <Prompt id="which-surroundings" ask="The ground around it, or the whole image?">
        <Options
          items={[
            { label: 'The ground around it', why: 'For small things that stand alone. A pale patch in a dark field is found, even if there are many pale fields elsewhere.', pick: () => void (s.oddAgainst.value = 'ground'), on: s.oddAgainst.value === 'ground' },
            { label: 'The whole image', why: 'For ground that is rare here, at any size. A burnt field is found whole, but a small pale patch is not if pale soil is common.', pick: () => void (s.oddAgainst.value = 'image'), on: s.oddAgainst.value === 'image' },
          ]}
        />
        <p>Both take seconds, so specialists run the two and lay them over each other in Layers.</p>
        <Papers list={[{ id: 'changChiang', on: 'what is unlike its surroundings, and what is rare in the image' }]} />
      </Prompt>
      {s.oddAgainst.value === 'ground' && (
        <Prompt id="how-wide" ask="Should I say how wide it is?">
          <p>If you know, yes. In our tests with patches hidden in real images, trying every size found about three quarters of what the right size found.</p>
          <Options
            items={[
              { label: 'Any size', why: 'For a first survey, when you do not know what is there.', ...pick(null) },
              { label: sayPixels(3, scene), why: 'For the smallest things this image can show with some certainty.', ...pick(3) },
              { label: sayPixels(9, scene), why: 'For things you could make out by eye.', ...pick(9) },
            ]}
          />
          <p>Be careful with a single pixel. Faults in the picture are that small too.</p>
          <Papers list={[{ id: 'liuChang', on: 'looking for several sizes at once' }]} />
        </Prompt>
      )}
    </>
  );
}

// ---------- Find material ----------

const averages = new WeakMap<Scene, Map<string, number>>();
/** The middle value of a band over the image, to set the clicks against. */
function usual(scene: Scene, key: BandKey): number {
  const known = averages.get(scene) ?? new Map<string, number>();
  averages.set(scene, known);
  if (!known.has(key)) known.set(key, percentiles(scene.bands.find((b) => b.key === key)!.data, [0.5], scene.cloud?.map((v) => 1 - v), 20_000)[0]);
  return known.get(key)!;
}

export function MaterialSettings() {
  const scene = s.scene.value!;
  const { bands, list } = materialReadings.value;
  const on = s.mapMode.value === 'material';
  const read = list.filter((x) => x.values !== null);
  const fresh = s.spotReadings.value.filter((x) => !s.materialPlaces.value.some((p) => p.at.join() === x.at.join()));
  const chart = bands.length > 1 && read.length > 0;
  const file = s.materialFrom.value === 'file';
  return (
    <>
      <div class="field">
        <span class="label">What to look for</span>
        <Choice
          label="What to look for"
          value={s.materialFrom.value}
          options={[
            { id: 'clicks', name: 'What I click', note: 'on the map', tip: 'You click places where the material lies in this image. The usual way.' },
            { id: 'file', name: 'A spectrum from a file', note: s.spectra.value ? `${s.spectra.value.model.materials.length} in the table` : 'saved or measured', tip: 'Uses what the material reflected in another image or in the field. For looking for the same thing elsewhere, or where you cannot click any.' },
          ]}
          onChange={(v) => ((s.materialFrom.value = v), (s.mapMode.value = 'none'))}
        />
      </div>
      {file && <MaterialFromFile />}
      {!file && <div class="field">
        <span class="label">
          {list.length ? `Your clicks: ${list.length}` : 'Click the material on the map'} <Hint tip={`Places where the material lies. One is enough to try. About ${GOOD_CLICKS}, on different patches, are steadier, because a single place can be shaded, damp or mixed.`} />
        </span>
        {list.length > 0 && (
          <ul class="spot-keys">
            {list.map((x, i) => (
              <li key={x.id}>
                <button type="button" data-tip={`Click ${i + 1}${x.values ? '' : ', which cannot be read in this image'}. Press to take it away.`} onClick={() => changePlaces(s.materialPlaces.value.filter((p) => p.id !== x.id))}>
                  <i style={{ background: x.values ? MATERIAL_COLOUR : '#8a989b' }}>{i + 1}</i> ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {chart && (
          <>
            <Lines bands={bands} units={scene.units} label="What your clicks reflect, beside the usual ground of the image" lines={linesOf(scene, bands.map((b) => b.key), read.map((x) => ({ id: x.id, values: x.values! })))} />
            <p class="small muted line-key">
              <span>
                <i style={{ background: MATERIAL_COLOUR }} /> Your clicks on average
              </span>
              <span>
                <i class="dashed" /> Usual ground
              </span>
            </p>
          </>
        )}
        {!list.length && !on && <p class="small">Your first click on the map counts. Where the material is purest is best.</p>}
        <div class="row">
          <Button id="mark-material" kind={list.length || on ? 'plain' : 'main'} pressed={on} tip={on ? 'Stop clicking and use the map normally. The Escape key does the same.' : 'Then click places on the map where the material lies. Click one again to remove it.'} onClick={() => (s.mapMode.value = on ? 'none' : 'material')}>
            {on ? 'Click it on the map' : list.length ? 'Add more clicks' : 'Click it on the map'}
          </Button>
          {canUndoPlace.value && !on && (
            <Button kind="quiet" tip="Take back the last change to your clicks. Ctrl+Z does the same." onClick={undoPlace}>
              Undo
            </Button>
          )}
        </div>
        {fresh.length > 0 && !list.length && (
          <button type="button" class="link small" id="take-spots" data-tip="Uses the places whose bands you read in Look. Take away any that are not the material." onClick={() => takeSpots(fresh.map((x) => x.id))}>
            Use the {fresh.length === 1 ? 'spot' : `${fresh.length} spots`} you clicked in Look
          </button>
        )}
      </div>}
      <div class="field">
        <label class="label" for="material-name">
          What do you call it? <Hint tip="Only a name for the result and its files. You can leave it empty. With another name, the next result does not replace this one." />
        </label>
        <input id="material-name" type="text" maxLength={40} placeholder={file && s.spectra.value ? s.spectra.value.model.materials[s.spectra.value.picked].name : 'Such as slag, white clay or reeds'} value={s.materialName.value} data-tip="A name for the result. It does not change what is found." onInput={(e) => (s.materialName.value = e.currentTarget.value)} />
      </div>
      <div class="field">
        <span class="label">Score by</span>
        <Choice
          label="Score by"
          value={s.materialBy.value}
          options={[
            { id: 'amount', name: 'How much of it', note: 'matched filter', tip: 'About the share of each pixel that the material fills. A little of it scores low and a lot scores high. The usual choice.' },
            { id: 'kind', name: 'How closely it matches', note: 'ACE', tip: 'Whether a pixel differs from the usual ground in the same way as your clicks, however faintly. For traces, and for material that is lit unevenly.' },
          ]}
          onChange={(v) => (s.materialBy.value = v)}
        />
      </div>
    </>
  );
}

/** The spectrum to look for, chosen from the opened table, with its line on the chart. */
function MaterialFromFile() {
  const scene = s.scene.value!;
  const f = s.spectra.value;
  const { bands } = materialReadings.value;
  const now = f && spectraNow(bands, f.picked)!;
  const [it] = now?.materials ?? [];
  return (
    <div class="field">
      {f && (
        <>
          <label class="row small" for="which-spectrum">
            Material
            <select id="which-spectrum" class="slim" value={f.picked} data-tip={`The materials in “${f.name}”. Choose the one to look for.`} onChange={(e) => (s.spectra.value = { ...f, picked: Number(e.currentTarget.value) })}>
              {f.model.materials.map((m, i) => (
                <option key={i} value={i}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          {now!.problem && <p class="small warn">{now!.problem}</p>}
          {it && (
            <>
              <Lines bands={bands} units={scene.units} label={`What ${it.name} reflects, beside the usual ground of the image`} lines={[{ id: 'usual', name: 'usual ground', color: '#6f8286', values: bands.map((b) => usual(scene, b.key)), dashed: true }, { id: 'known', name: it.name, color: MATERIAL_COLOUR, values: it.values }]} />
              <p class="small muted line-key">
                <span>
                  <i style={{ background: MATERIAL_COLOUR }} /> {it.name}
                </span>
                <span>
                  <i class="dashed" /> Usual ground here
                </span>
              </p>
            </>
          )}
        </>
      )}
      <p class="row small links">
        <OpenSpectra use="material" />
      </p>
    </div>
  );
}

const linesOf = (scene: Scene, keys: BandKey[], clicks: { id: number; values: number[] }[]): Line[] => [
  { id: 'usual', name: 'usual ground', color: '#6f8286', values: keys.map((k) => usual(scene, k)), dashed: true },
  ...clicks.map((c, i) => ({ id: c.id, name: `click ${i + 1}`, color: MATERIAL_COLOUR, values: c.values, faint: true })),
  { id: 'average', name: 'your clicks', color: MATERIAL_COLOUR, values: averageOf(clicks.map((c) => c.values)) },
];

export const MaterialFine = () => (
  <Toggle id="wide-clicks" label="Read the eight pixels around each click too" tip="Steadier, because a single pixel holds chance. Switch it off for things only a pixel or two wide, or their surroundings are read as well." on={s.materialWide.value} onChange={(v) => (s.materialWide.value = v)} />
);

export function MaterialPrompts() {
  const by = (v: 'amount' | 'kind') => ({ pick: () => void (s.materialBy.value = v), on: s.materialBy.value === v });
  return (
    <>
      {s.materialFrom.value === 'clicks' && <Prompt id="good-clicks" ask="Where should I click?">
        <ul class="plain">
          <li>
            <strong>Where it is purest.</strong> The middle of the largest patch, away from its edge, trees and shade.
          </li>
          <li>
            <strong>On different patches.</strong> Five clicks on five patches say more than five on one. In our tests, more than five brought little.
          </li>
          <li>
            <strong>Watch the chart.</strong> A thin line that runs apart from the others is a click on something else. Where your line lies on the dashed one, nothing sets the material apart, and the scores will be rough.
          </li>
          <li>
            <strong>One material at a time.</strong> Wet and dry soil of one kind are two materials to the satellite. Give each its own name and run them one after the other.
          </li>
        </ul>
        <Papers list={[{ id: 'sivitskis', on: 'a material learned from slag heaps that had been surveyed on foot' }]} />
      </Prompt>}
      <Prompt id="clicks-or-file" ask="My clicks, or a spectrum from a file?">
        <Options
          items={[
            { label: 'My clicks', why: 'If you can point to the material in this image. It is then seen in the same light and season as everything else, which gives the surest scores.', pick: () => void (s.materialFrom.value = 'clicks'), on: s.materialFrom.value === 'clicks' },
            { label: 'A spectrum from a file', why: 'If you know the material from another image, or from a spectrometer in the field, and not where it lies here. Damp, dust and season change what it reflects, so expect rougher scores.', pick: () => void ((s.materialFrom.value = 'file'), (s.mapMode.value = 'none')), on: s.materialFrom.value === 'file' },
          ]}
        />
        <Papers list={[{ id: 'somers', on: 'how much one material varies from place to place' }]} />
      </Prompt>
      <Prompt id="which-match" ask="How much of it, or how closely it matches?">
        <Options
          items={[
            { label: 'How much of it (matched filter)', why: 'When amounts matter, or when you do not know which to choose. In our tests it had the edge for everything but very common ground such as forest.', ...by('amount') },
            { label: 'How closely it matches (ACE)', why: 'For traces that fill only part of a pixel, and where shade or slope changes the brightness. In our tests it was a little better at half a pixel of material.', ...by('kind') },
          ]}
        />
        <p>A place that scores high in both is a stronger lead. Each keeps its own result in Layers.</p>
        <Papers list={[{ id: 'kraut', on: 'the cosine estimator, ACE' }, { id: 'manolakisBest', on: 'why these two hold their own against newer methods' }]} />
      </Prompt>
    </>
  );
}

// ---------- Unmix ----------

export function UnmixSettings() {
  const scene = s.scene.value!;
  const classes = s.mixFrom.value === 'examples' || s.examples.value.length ? classesToUnmix(scene) : [];
  const most = mostMaterials(scene);
  return (
    <>
      <div class="field">
        <span class="label">Where the pure materials come from</span>
        <Choice
          label="Where the pure materials come from"
          value={s.mixFrom.value}
          options={[
            { id: 'image', name: 'Found in the image', note: 'the purest ground in it', tip: 'Looks for the places that differ most from each other, each made of one kind of ground. Nothing to prepare.' },
            { id: 'examples', name: 'Your examples in Teach', note: classes.length ? `${classes.length} with examples` : 'none yet', tip: 'Uses the average of your examples of each class. Best when you know places that hold nothing but one kind of ground.' },
            { id: 'file', name: 'A table of spectra', note: s.spectra.value ? `${s.spectra.value.model.materials.length} in the table` : 'saved or measured', tip: 'Uses materials that you saved from another image, or that were measured in the field. The shares are then of the same materials in every image, so that dates can be compared.' },
          ]}
          onChange={(v) => (s.mixFrom.value = v)}
        />
      </div>
      {s.mixFrom.value === 'image' ? (
        most >= 2 && <Slider id="materials" label={`Number of materials: ${materialsWanted(scene)}`} tip={`Fewer give a simple picture. More explain the image better, but soon two of them are nearly the same. With ${most} bands it can tell ${most} apart at most.`} min={2} max={most} step={1} value={materialsWanted(scene)} low="Simpler" high="Finer" onInput={(v) => (s.mixCount.value = v)} />
      ) : s.mixFrom.value === 'file' ? (
        <div class="field">
          <SpectraToUnmix most={most} />
          <p class="row small links">
            <OpenSpectra use="unmix" />
          </p>
        </div>
      ) : (
        <p class="small muted">{classes.length ? `${classes.slice(0, most).map((c) => c.name).join(', ')}.${classes.length > most ? ` Only the first ${most} are used.` : ''}` : 'Teach has no examples in this image yet.'}</p>
      )}
    </>
  );
}

function SpectraToUnmix({ most }: { most: number }) {
  const f = s.spectra.value;
  if (!f) return null;
  const { problem } = spectraNow(analysisBands(s.scene.value!))!;
  const names = f.model.materials.map((m) => m.name);
  return problem ? <p class="small warn">{problem}</p> : <p class="small muted">{`${names.slice(0, most).join(', ')}.${names.length > most ? ` Only the first ${most} are used.` : ''}`}</p>;
}

export function UnmixPrompts() {
  const scene = s.scene.value!;
  const most = mostMaterials(scene);
  const pick = (n: number) => ({ pick: () => void ((s.mixCount.value = n), (s.mixFrom.value = 'image')), on: s.mixFrom.value === 'image' && materialsWanted(scene) === n });
  return (
    <>
      <Prompt id="how-many-materials" ask="How many materials should I ask for?">
        <p>Fewer than you expect. Most of what a satellite sees can be made from soil, plants and dark ground or water, and specialists seldom use more than seven.</p>
        <Options
          items={[
            { label: '3', why: 'Soil, plants and dark ground. The classic choice for a wide area.', ...pick(3) },
            { label: '4', why: 'Room for a second soil or for dry plants. In our tests this did better than three.', ...pick(4) },
            { label: '5', why: 'When the misfit of four still shows a clear pattern.', ...pick(5) },
          ].filter((x) => Number(x.label) <= most)}
        />
        <p>Look at the chart in the result. If two lines run nearly together, ask for one fewer.</p>
        <Papers list={[{ id: 'small', on: 'soil, plants and dark ground in nearly every image' }, { id: 'changDu', on: 'estimating how many kinds of ground an image can tell apart' }]} />
      </Prompt>
      <Prompt id="which-pure" ask="Found in the image, my own examples, or a table?">
        <Options
          items={[
            { label: 'Found in the image', why: 'A quick start. The purest ground in the image may still be a mixture, so read the names as guesses.', pick: () => void (s.mixFrom.value = 'image'), on: s.mixFrom.value === 'image' },
            { label: 'My examples in Teach', why: 'More trustworthy if you can point to pure places: the middle of a pond, a bare field, closed forest. The classes have to cover everything in the image.', pick: () => void (s.mixFrom.value = 'examples'), on: s.mixFrom.value === 'examples' },
            { label: 'A table of spectra', why: 'To follow the same materials through several images. Save the spectra from the first result, and use them on the others. Season and damp change them, so check the misfit in each image.', pick: () => void (s.mixFrom.value = 'file'), on: s.mixFrom.value === 'file' },
          ]}
        />
        <Papers list={[{ id: 'somers', on: 'why one line on the chart never fits a material everywhere' }]} />
      </Prompt>
    </>
  );
}

/** The materials that were found, to name, recolour and look at one by one. */
export function MixtureParts({ m }: { m: Mixture }) {
  return (
    <section class="controls">
      <h2>What the pixels are made of</h2>
      <p class="small">
        {m.from === 'image' ? 'The purest kinds of ground in this image, and their share of all of it. The names are guesses, so rename what you recognise.' : m.from === 'file' ? 'The materials in your table, and their share of the whole image.' : 'Your classes from Teach, and their share of the whole image.'}
      </p>
      <ul class="keys">
        {m.materials.map((x, i) => (
          <li key={i} class={typeof m.shown === 'number' && m.shown !== i + 1 ? 'dim' : ''}>
            <input type="color" value={x.color} aria-label={`Colour of ${x.name}`} data-tip="Click to choose another colour. The map follows at once, and the files you save have it too." onInput={(e) => changeMaterial(i, { color: e.currentTarget.value })} />
            <input
              type="text"
              value={x.name}
              aria-label="Material name"
              data-tip="A question mark means Findspot is guessing. Type a better name."
              onChange={(e) => {
                const name = e.currentTarget.value.trim();
                if (name) changeMaterial(i, { name });
                else e.currentTarget.value = x.name;
              }}
            />
            <span class="small muted" data-tip={`All the ${x.name.replace(/\?$/, '').toLowerCase()} in this image, put together, would fill this share of it.`}>
              {sayShare(x.share)}
            </span>
            <button type="button" class="alone" aria-pressed={m.shown === i + 1} aria-label={`Show only ${x.name}`} data-tip={m.shown === i + 1 ? 'Show all the materials together again.' : 'Show how much of each pixel this one fills.'} onClick={() => showPart(m.shown === i + 1 ? 'mix' : i + 1)}>
              <Icon name="eye" />
            </button>
          </li>
        ))}
      </ul>
      <div class="chips" role="group" aria-label="What the map shows of it">
        <button type="button" id="mix-all" class={m.shown === 'mix' ? 'on' : ''} aria-pressed={m.shown === 'mix'} data-tip="Gives every pixel the colours of its materials, blended by their shares." onClick={() => showPart('mix')}>
          All together
        </button>
        <button type="button" id="mix-misfit" class={m.shown === 'misfit' ? 'on' : ''} aria-pressed={m.shown === 'misfit'} data-tip="Shows where the materials cannot explain the picture. Something that is not on the list lies there." onClick={() => showPart('misfit')}>
          What is left unexplained
        </button>
      </div>
      <PureLines m={m} />
    </section>
  );
}

function PureLines({ m }: { m: Mixture }) {
  const scene = s.scene.value!;
  const bands = m.bands.map((k) => scene.bands.find((b) => b.key === k)!);
  return (
    <>
      <p class="label">
        What each one reflects <Hint tip="One line for each material, across the bands. Plants jump up from red to near-infrared, soil climbs steadily, and water is low everywhere. Two lines that run together are hard to tell apart." />
      </p>
      <Lines bands={bands} units={scene.units} label="What each pure material reflects. The same figures are in the table below." lines={m.materials.map((x, i) => ({ id: i, name: x.name.replace(/\?$/, ''), color: x.color, values: x.values }))} />
    </>
  );
}

/** The key of the blended picture, where its colours cannot be changed. */
export const MixtureKey = ({ m }: { m: Mixture }) => (
  <ul class="keys">
    {m.materials.map((x, i) => (
      <li key={i}>
        <span class="dot" style={{ background: x.color }} />
        <span class="grow">{x.name}</span>
        <span class="small muted">{sayShare(x.share)}</span>
      </li>
    ))}
  </ul>
);

// ---------- Results ----------

/** Runs it again at once with another of the settings that people change most. */
export function SpectralAgain({ r }: { r: AnalysisResult }) {
  const scene = s.scene.value!;
  const busy = s.busy.value !== null;
  if (r.odd) {
    const now = r.odd.against === 'image' ? 'image' : r.odd.sizes.length > 1 ? 'any' : String(r.odd.sizes[0]);
    return (
      <label class="row small again" for="again">
        Try another size
        <select
          id="again"
          class="slim"
          disabled={busy}
          value={now}
          data-tip="Looks again at once for things of this size, or compares with the whole image instead. The result you have stays in Layers."
          onChange={(e) => {
            const v = e.currentTarget.value;
            s.oddAgainst.value = v === 'image' ? 'image' : 'ground';
            if (v !== 'image') s.oddSize.value = v === 'any' ? null : Number(v);
            void runUnusualAndList();
          }}
        >
          <option value="any">Any size</option>
          {WIDTHS.map((n) => (
            <option key={n} value={n}>
              About {sayPixels(n, scene)} wide
            </option>
          ))}
          <option value="image">Against the whole image</option>
        </select>
      </label>
    );
  }
  if (r.method === 'material') {
    return (
      <label class="row small again" for="again">
        Score it by
        <select id="again" class="slim" disabled={busy} value={r.settings.scored_by === 'matched filter' ? 'amount' : 'kind'} data-tip="Scores the same material in the other way at once. The result you have stays in Layers, so you can compare the two." onChange={(e) => ((s.materialBy.value = e.currentTarget.value as 'amount' | 'kind'), void runMaterial())}>
          <option value="amount">How much of it</option>
          <option value="kind">How closely it matches</option>
        </select>
      </label>
    );
  }
  if (r.mixture?.from !== 'image') return null;
  return (
    <label class="row small again" for="again">
      Try another number
      <select id="again" class="slim" disabled={busy} value={r.mixture.materials.length} data-tip="Unmixes the image again at once, with this many materials. The result you have stays in Layers, so you can compare the two." onChange={(e) => ((s.mixCount.value = Number(e.currentTarget.value)), (s.mixFrom.value = 'image'), void runUnmix())}>
        {Array.from({ length: mostMaterials(scene) - 1 }, (_, i) => i + 2).map((n) => (
          <option key={n} value={n}>
            {n} materials
          </option>
        ))}
      </select>
    </label>
  );
}

export function SpectralResultPrompts({ r }: { r: AnalysisResult }) {
  if (r.odd) {
    return (
      <Prompt id="read-odd" ask="How should I go through the list?">
        <ul class="plain">
          <li>
            <strong>From the top down.</strong> Click a place in the list, and the map goes there and shows the picture. Each lies just below its number, to the left.
          </li>
          <li>
            <strong>Rule out the everyday.</strong> Lone trees, roofs, vehicles, wells and ponds come up in every survey. What is left is the interesting part.
          </li>
          <li>
            <strong>Read how it differs.</strong> Darker in every band can be shade or damp ground. Darker in red but brighter in near-infrared is greener growth.
          </li>
          <li>
            <strong>Stop when it turns into noise.</strong> After a few in a row where you can see nothing, the rest will not be better.
          </li>
        </ul>
        <Papers list={[{ id: 'tilton', on: 'sites compared with the ground around them' }]} />
      </Prompt>
    );
  }
  if (r.mixture) {
    return (
      <Prompt id="right-materials" ask="Are these the right materials?">
        <ul class="plain">
          <li>
            <strong>Check each one by itself.</strong> Press the eye beside it. Where it is close to 100%, the picture should show nothing but that kind of ground.
          </li>
          <li>
            <strong>Compare the lines on the chart.</strong> Two that run nearly together will swap shares at random. Ask for one fewer.
          </li>
          <li>
            <strong>Look at what is left unexplained.</strong> A field or a river that shows up there needs a material of its own. Even speckle is only grain.
          </li>
        </ul>
        <Papers list={[{ id: 'small', on: 'which materials to expect in a Sentinel-2 image' }]} />
      </Prompt>
    );
  }
  return null;
}

const round = (v: number): number => Number(v.toPrecision(3));

/** The figures behind a result, for those who report it. */
export function SpectralNumbers({ r }: { r: AnalysisResult }) {
  const scene = s.scene.value!;
  const f = r.figures ?? {};
  if (r.odd) {
    const marks = Object.entries(f.one_stands_for as Record<string, number>);
    return (
      <dl>
        <dt>Strongest score</dt>
        <dd>
          {f.strongest as number} <Hint tip="A score of 1 is what one place in a hundred reaches." />
        </dd>
        {marks.map(([size, v]) => (
          <>
            <dt>1 stands for, at {size}</dt>
            <dd>
              {round(v)} <Hint tip="Mahalanobis distance, the square root of the RX score: how far a place lies from its surroundings, counted in the amounts by which they vary." />
            </dd>
          </>
        ))}
      </dl>
    );
  }
  if (r.mixture) {
    const m = r.mixture;
    return (
      <>
        <p>
          What each pure material reflects. The average misfit is {sayIn(scene.units, f.average_misfit as number)}. <Hint tip="How far the best mixture is from what the satellite saw, as a root mean square over the bands. For a good fit it is about as small as the noise of the image, often below 1% reflectance." />
        </p>
        <Table keys={m.bands} rows={m.materials.map((x) => ({ name: x.name, color: x.color, values: x.values }))} scene={scene} />
      </>
    );
  }
  const keys = f.bands as BandKey[];
  return (
    <>
      <p>
        Your material stands out from the usual ground by {round(f.stands_out_by as number)} <Hint tip="Mahalanobis distance between the material and the average of the image. Below about 3 the scores are rough. One divided by it is how far the matched filter wanders where there is none of the material." />
      </p>
      <Table keys={keys} rows={[{ name: f.spectrum ? 'Your spectrum' : 'Your clicks', color: MATERIAL_COLOUR, values: (f.spectrum ?? f.average_of_clicks) as number[] }, { name: 'Usual ground', color: '#6f8286', values: keys.map((k) => usual(scene, k)) }]} scene={scene} />
    </>
  );
}

function Table({ keys, rows, scene }: { keys: BandKey[]; rows: { name: string; color: string; values: number[] }[]; scene: Scene }) {
  return (
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">Band</th>
            {rows.map((x, i) => (
              <th scope="col" key={i} data-tip={x.name}>
                <span class="dot" style={{ background: x.color }} /> <span class="visually-hidden">{x.name}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {keys.map((k, b) => (
            <tr key={k}>
              <th scope="row">{shortBand(k)}</th>
              {rows.map((x, i) => (
                <td key={i}>{sayIn(scene.units, x.values[b])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What exactly is calculated, for those who want to know or to cite it. */
export function SpectralDetail({ id }: { id: 'unusual' | 'material' | 'unmix' }) {
  if (id === 'unusual') {
    return (
      <>
        <p>
          The score is the RX detector: the Mahalanobis distance between a place and its surroundings. It takes the difference in every band and divides it by how the surroundings vary, also in how their bands rise and fall together. The place is averaged over a square of the size you choose. A gap of one pixel is left around it, and then comes a ring 12 pixels wide unless you change it. For “Any size” this is done at 1, 3, 5 and 9 pixels. Each picture is divided by the value that one place in a hundred reaches, and the highest score at each pixel is kept.
        </p>
        <p>
          We tried it on four images. With a ring of only 2 pixels it picked up the grain of the picture. From about 7 pixels on, the strongest places were things one can see: lone buildings, single trees in fields, pale patches and clearings in forest. Comparing with the whole image almost never found small patches that we had hidden in ordinary ground.
        </p>
      </>
    );
  }
  if (id === 'material') {
    return (
      <>
        <p>
          The usual ground is the average of all pixels and how their bands vary together. The matched filter looks for the one weighted sum of bands that brings out your material most strongly against that. It is scaled so that your clicks score 1 and the average ground 0. The cosine estimator, ACE, uses the same weights, but divides by how far a pixel is from the usual ground in any direction. That leaves only the direction, which is the kind of material.
        </p>
        <p>
          We tried it on six Sentinel-2 images against the ESA WorldCover map, with five clicks at random on trees, buildings, bare ground or water. Shown one pixel of the right kind and one of another, the matched filter scored the right one higher 90% of the time, ACE 89%, and the older spectral angle 83%. With the material in only a quarter of the pixel it was 76% and 78%.
        </p>
      </>
    );
  }
  return (
    <>
      <p>
        Each pixel is taken to be the average of the pure materials, weighted by the area each one covers. Findspot averages patches of 3 by 3 pixels, keeps the more even half of them, and lets N-FINDR choose the ones that enclose the most of all others. The hundredth of the image nearest to each of these corners is averaged, because the most extreme pixel is often a glint or a fault. Shares are then found by least squares. They cannot be negative and add up to 100%, and every combination of materials is tried, so the answer is exact.
      </p>
      <p>
        We compared its green plants with those in aerial photos of three places in the western United States. With four materials, the share in a 10 m pixel was wrong by 6 to 18 percentage points on average. A plain score such as plant health (NDVI) showed just as well where there is more and where there is less, but it does not give a percentage.
      </p>
    </>
  );
}


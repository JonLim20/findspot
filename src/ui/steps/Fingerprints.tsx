import { PRINT_YEARS, PRINTS_CREDIT } from '../../sources/fingerprints';
import { printPlan, printsAreHere, printYear } from '../../prints';
import * as s from '../../state';
import { Papers } from '../Papers';
import { Options, Prompt, Toggle } from '../parts';

/** Satellite fingerprints in Teach: the switch, what it will download, and when a specialist would use them. */

const [FIRST_YEAR, LAST_YEAR] = [PRINT_YEARS[0], PRINT_YEARS.at(-1)!];

export function FingerprintChoice() {
  const on = s.teachPrints.value;
  // A trained model has settled this.
  const model = s.trained.value?.model;
  if (model) return model.prints === null ? null : <div class="field"><span class="label">Satellite fingerprints, which your model goes by</span><ToRead /></div>;
  return (
    <div class="field">
      <Toggle
        id="fingerprints"
        label="Learn from satellite fingerprints too"
        tip="Adds 64 numbers for every 10 m of ground, which a model by Google DeepMind worked out from a whole year of satellite images. In our tests they helped most when examples were few. They are downloaded when you make the map."
        on={on}
        onChange={(v) => (s.teachPrints.value = v)}
      />
      {on && <ToRead />}
    </div>
  );
}

/** What will be read, before anything is. */
function ToRead() {
  const plan = printPlan.value;
  const year = printYear.value;
  const own = Number(s.scene.value!.date?.slice(0, 4) ?? NaN);
  return (
    <>
      <label class="row small" for="fingerprint-year">
        Fingerprints of
        <select id="fingerprint-year" class="slim" value={year} data-tip="Fingerprints sum up a whole calendar year. The year of your image is usually right, unless the ground changed during it." onChange={(e) => (s.teachPrintYear.value = Number(e.currentTarget.value))}>
          {PRINT_YEARS.map((y) => (
            <option key={y} value={y}>
              {y}
              {y === own ? ', as your image' : ''}
            </option>
          ))}
        </select>
      </label>
      <p class="small muted" id="fingerprint-size">
        {!plan
          ? 'Looking up what there is of this place.'
          : 'failed' in plan
            ? plan.failed
            : !plan.files.length
              ? 'There are none of this place in that year. They cover land and the water near it. The map will be made without them.'
              : `${printsAreHere.value ? 'Downloaded already.' : `About ${plan.megabytes.toLocaleString('en-GB')} MB to download.`}${plan.metres > 15 ? ` Read about every ${Math.round(plan.metres)} m instead of 10 m, because the ${plan.by > 1 ? 'area is large' : 'pixels of your image are that large'}.` : ''} Your image is not sent anywhere.`}
      </p>
      {own !== year && Number.isFinite(own) && (
        <p class="small">
          Your image is from {own}
          {own < FIRST_YEAR ? `, and fingerprints begin in ${FIRST_YEAR}` : own > LAST_YEAR ? `, and the newest fingerprints are of ${LAST_YEAR}` : ''}. Put no examples where the ground has changed between the two.
        </p>
      )}
    </>
  );
}

export function WhatAreFingerprints() {
  const pick = (on: boolean) => ({ pick: () => void (s.teachPrints.value = on), on: s.teachPrints.value === on });
  return (
    <Prompt id="fingerprints" ask="What are satellite fingerprints?">
      <p>
        One image shows one day. A model by Google DeepMind, AlphaEarth Foundations, read whole years of optical, radar and other satellite measurements, and summed up each year of every 10 m of land in 64 numbers. Ground that behaves alike through the year gets similar numbers. No single number means anything by itself, but Teach can learn from all of them together.
      </p>
      {s.trained.value ? (
        <p>Your trained model has settled this. Put it away to choose for yourself.</p>
      ) : (
        <Options
          items={[
            { label: 'Use them', why: 'When you have few examples, or when classes look alike on the day of your image and differ through the year, such as two crops.', ...pick(true) },
            { label: 'Leave them out', why: 'When the day itself is the point, such as a flood or a mark in crops, or when you look for something smaller than 10 m.', ...pick(false) },
          ]}
        />
      )}
      <p>
        We tried them on six Sentinel-2 images and checked the maps against the ESA WorldCover map. With 8 examples in each class, a random forest agreed with that map at 78 places out of 100 with fingerprints. Without them it was 69 with snippets as its texture, and 64 with rough and even. With 20 examples it was 81, 74 and 69. With fingerprints, the choice of texture made no difference. We have not tested them on archaeological sites, or on images sharper than 10 m.
      </p>
      <p>Look at the edges of the map with care. A narrow road or bank inside a 10 m square shares its fingerprint with whatever lies beside it.</p>
      <Papers list={[{ id: 'alphaEarth', on: 'how the fingerprints were made and tested' }]} />
    </Prompt>
  );
}

/** For “What exactly is calculated”. */
export function FingerprintDetail() {
  if (!s.teachPrints.value) return null;
  return (
    <p>
      Satellite fingerprints are the yearly embeddings of AlphaEarth Foundations, with 64 bands at 10 m. Findspot turns the stored whole numbers back into values from -1 to 1 and adds them to the bands and indices as 64 more. Nothing is blended between two fingerprints, and ground without one is left blank. In “What it relied on”, the 64 are added up.{' '}
      <a href={PRINTS_CREDIT.url} target="_blank" rel="noreferrer" data-tip="About the archive that the fingerprints are read from. Opens in a new tab.">
        {PRINTS_CREDIT.text}
      </a>
      .
    </p>
  );
}

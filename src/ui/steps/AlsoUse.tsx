import { canUse, type Takes } from '../../alsoUse';
import type { Reading } from '../../core/papers';
import type { AlsoUsed } from '../../core/types';
import { reliefNow } from '../../relief';
import { HEIGHTS_CREDIT } from '../../sources/heights';
import * as s from '../../state';
import { Papers } from '../Papers';
import { Options, Prompt, Toggle, type Option } from '../parts';

/** What Teach and Shapes can use besides the bands: the switches, when a specialist would want them, and what is calculated. */

const PATTERNS = {
  teach: { label: 'All PCA components too', tip: 'Adds every component of a principal component analysis to the bands. The bands repeat each other and the components do not, which makes classes easier to tell apart. In our tests the map was then right at 2 more places in 100.' },
  shapes: { label: 'All PCA components, instead of the bands', tip: 'Bands that show nearly the same, such as green and red, have a vote each. Components do not repeat each other, so a faint difference counts as much as a strong one. In our tests the shapes fitted known sites better at 19 of 28.' },
};
const SLOPE = {
  teach: { label: 'Slope of the ground', tip: 'Adds how steep the ground is, worked out from open heights. It helps where classes lie on different slopes, such as terraces and valley floors. The heights are read when you make the map.' },
  shapes: { label: 'Slope of the ground', tip: 'Adds how steep the ground is, worked out from open heights, so that banks, ditches and mounds make edges of their own. On flat ground it brings little. The heights are read when you run it.' },
};

export function AlsoUse({ of }: { of: Takes }) {
  const can = canUse(s.scene.value!.bands);
  const { patterns, slope } = s.alsoUse[of];
  if (!can.patterns && !can.slope) return null;
  return (
    <div class="field also-use">
      <span class="label">Use as well</span>
      {can.patterns && <Toggle id="also-pca" {...PATTERNS[of]} on={patterns.value} onChange={(v) => (patterns.value = v)} />}
      {can.slope && <Toggle id="also-slope" {...SLOPE[of]} on={slope.value} onChange={(v) => (slope.value = v)} />}
      {can.slope && slope.value && (
        <p class="small muted" id="slope-note">
          {reliefNow() ? 'The heights are here already. ' : ''}
          {!reliefNow() || s.relief.value!.detail === 'satellite'
            ? `${reliefNow() ? 'They' : 'In about 30 countries the heights come from surveys. Elsewhere they'} come from satellites, 30 m apart. That is too coarse for most banks and mounds, and the edge of a wood looks steep.`
            : 'They are fine enough for the pixels of this image.'}
        </p>
      )}
    </div>
  );
}

export function WhatElse({ of }: { of: Takes }) {
  const can = canUse(s.scene.value!.bands);
  const { patterns, slope } = s.alsoUse[of];
  if (!can.patterns && !can.slope) return null;
  const set = (p: boolean, d: boolean) => ({ on: (patterns.value && can.patterns) === p && (slope.value && can.slope) === d, pick: () => void ((patterns.value = p), (slope.value = d)) });
  const items: Option[] =
    of === 'teach'
      ? [
          { label: 'The bands alone', why: 'The place to begin. Bands, their indices and texture say most of it.', ...set(false, false) },
          { label: 'All PCA components as well', why: 'When two classes keep getting mixed up. It costs only a little time.', ...set(true, false) },
          { label: 'The slope as well', why: 'When your classes lie on different ground, such as terraces, banks and valley floors.', ...set(false, true) },
        ]
      : [
          { label: 'The bands alone', why: 'The place to begin, and the best choice for moats, ponds and fields on flat ground.', ...set(false, false) },
          { label: 'All PCA components', why: 'When a feature you can see will not come out as one shape, because it differs in only one or two bands.', ...set(true, false) },
          { label: 'The slope as well', why: 'For hillforts, mounds and tells, in a country with fine heights.', ...set(false, true) },
        ];
  return (
    <Prompt id="what-else" ask="Would PCA components or the slope help?">
      <Options items={items.filter((_, i) => i === 0 || (i === 1 ? can.patterns : can.slope))} />
      {can.patterns && (
        <p>
          <strong>Why all the components?</strong>{' '}
          {of === 'teach'
            ? 'The first three hold most of what varies in the image, but what sets two classes apart is often faint and sits in a later one. In our tests, three components in place of the bands made the map wrong at 6 to 8 more places in 100. All of them beside the bands made it right at 2 more. A support vector machine gained 1 to 2. A little more of the map was striped as unreliable, 27% instead of 23%.'
            : 'Each is put on the same scale, so a component that holds little counts as much as the first. That is the point: it lets a faint difference draw an edge. It also lets grain in, so expect more ragged edges in a noisy image.'}
        </p>
      )}
      {of === 'teach' ? (
        can.slope && <p>In the same tests the slope made the map of a random forest right at 1 more place in 100, and that of a support vector machine no better. They were about plants, water, towns and bare ground. We have not tested it on classes that are about the form of the land.</p>
      ) : (
        <>
          <p>We tried it on 27 known sites in Sentinel-2 images, and compared the best shape at any size with the true outline. This much of the two overlapped on average:</p>
          <ul class="plain">
            <li>
              <strong>Hillforts, mounds, tells and pyramids.</strong> 52% with the bands, 63% with all components, 70% with the slope beside the bands, and 74% with both.
            </li>
            <li>
              <strong>Moats, ponds and tombs with water around them.</strong> 78% with the bands and the same with all components. The slope made it worse, 72%.
            </li>
          </ul>
        </>
      )}
      <Papers list={alsoPapers(of, { patterns: can.patterns ? 1 : 0, slope: can.slope ? 'national' : undefined })} />
    </Prompt>
  );
}

/** What to read about each of them. */
export const alsoPapers = (of: Takes, { patterns, slope }: AlsoUsed): Reading[] => [
  ...(patterns ? [of === 'teach' ? ({ id: 'rodriguez', on: 'trees that learn from components, set against a random forest' } as const) : ({ id: 'kessy', on: 'putting what repeats itself on a scale of its own' } as const)] : []),
  ...(slope ? [of === 'teach' ? ({ id: 'khatami', on: 'how much data from other sources adds to a map, over many studies' } as const) : ({ id: 'verhagen', on: 'cutting the land into forms by its heights' } as const)] : []),
];

/** For “What exactly is calculated”. */
export function AlsoDetail({ of }: { of: Takes }) {
  const can = canUse(s.scene.value!.bands);
  const { patterns, slope } = s.alsoUse[of];
  return (
    <>
      {can.patterns && patterns.value && (
        <p>
          The components are those of a principal component analysis of the bands you use, on the same ground. {of === 'teach' ? 'All of them join the bands, indices and texture, each as one more number for every pixel.' : 'All of them stand in for the bands, and each is divided by its own spread (PCA whitening).'}
        </p>
      )}
      {can.slope && slope.value && (
        <p>
          The slope is the angle of the ground in degrees, from the open heights of{' '}
          <a href={HEIGHTS_CREDIT.url} target="_blank" rel="noreferrer" data-tip="The surveys and agencies that these open heights come from. Opens in a new tab.">
            {HEIGHTS_CREDIT.name}
          </a>
          , laid onto the pixels of your image. It counts as one more band. Places without heights, such as open sea, count as level.
        </p>
      )}
    </>
  );
}

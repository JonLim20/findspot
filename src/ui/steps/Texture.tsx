import { SNIPPET_BANDS, SNIPPETS } from '../../core/snippets';
import type { Reading } from '../../core/papers';
import * as s from '../../state';
import { SnippetsPicture } from '../diagrams';
import { Papers } from '../Papers';
import { Choice, Hint, Options, Prompt } from '../parts';

/** How Teach sees the texture of the ground: the choice, what a specialist would make of it, and what is calculated. */

const WAYS: { id: s.Texture; name: string; note: string; tip: string }[] = [
  { id: 'snippets', name: 'Snippets', note: 'Compared with your image', tip: `Cuts ${SNIPPETS} tiny squares from your own image and scores how much the ground around each pixel looks like each of them. Told kinds of ground apart best in our tests.` },
  { id: 'rough', name: 'Rough and even', note: 'Two simple scores', tip: 'Adds how rough and how even the ground looks around each pixel. Quicker, and easier to explain.' },
  { id: 'off', name: 'None', note: 'Colour only', tip: 'Looks at each pixel by itself. Keeps the edges of narrow things sharp.' },
];

export function TextureChoice() {
  return (
    <div class="field">
      <span class="label">
        Texture <Hint tip="What Teach sees of the ground around each pixel, besides the pixel’s own colour. It helps tell forest from fields, and blurs edges a little." />
      </span>
      <Choice label="Texture" value={s.teachTexture.value} options={WAYS} onChange={(id) => (s.teachTexture.value = id)} />
      {s.teachPrints.value && s.teachTexture.value !== 'off' && (
        <p class="small muted" id="texture-spare">
          With satellite fingerprints, texture made no difference in our tests on images of 10 m. None is the quickest.
        </p>
      )}
    </div>
  );
}

/** The work behind the way that is chosen. */
export const texturePapers = (): Reading[] => (s.teachTexture.value === 'snippets' ? [{ id: 'rolf', on: 'texture from snippets of the images themselves' }] : s.teachTexture.value === 'rough' ? [{ id: 'haralick', on: 'measuring texture' }] : []);

export function HowItSeesTexture() {
  const pick = (id: s.Texture) => ({ pick: () => void (s.teachTexture.value = id), on: s.teachTexture.value === id });
  return (
    <Prompt id="texture" ask="How does it see texture?">
      <p>By itself, a pixel is only a colour. Woodland and a green field can have the same colour and still look different, because one is speckled and the other is smooth. So Teach also looks at the ground around each pixel.</p>
      <figure class="picture">
        <SnippetsPicture />
        <figcaption>
          <span>Snippets are cut from your image</span>
          <span>Each is held against every place</span>
          <span>How alike they are becomes a score</span>
        </figcaption>
      </figure>
      {s.trained.value ? (
        <p>Your trained model has settled this. Put it away to choose for yourself.</p>
      ) : (
        <Options
          items={[
            { label: 'Snippets of your image', why: `A sound first choice. Findspot cuts ${SNIPPETS} squares of 3 by 3 pixels at random places, and scores every place by how much it looks like each of them. So your own ground decides what counts as texture.`, ...pick('snippets') },
            { label: 'Rough and even', why: 'When you must be able to explain every number in a report. There are two: how much neighbouring pixels differ, and how even the ground is.', ...pick('rough') },
            { label: 'None', why: 'When you look for something only a few pixels wide, such as a narrow bank. Texture is measured over 5 to 7 pixels, so it blurs such things.', ...pick('off') },
          ]}
        />
      )}
      <p>
        We tried all three on six Sentinel-2 images and checked the maps against the ESA WorldCover map. With 8 examples in each class, a random forest was right at 69 places out of 100 with snippets, at 64 with rough and even, and at 62 with colour only. With 20 examples it was 74, 69 and 67. A support vector machine gained less, about 2 places out of 100. Together with satellite fingerprints, all three came out alike. We have not tested them on archaeological sites, or on images sharper than 10 m.
      </p>
      <Papers list={[{ id: 'rolf', on: 'where the idea of snippets comes from, and maps of forest, roads and more made with it' }, { id: 'haralick', on: 'the older way, by measures of texture' }]} />
    </Prompt>
  );
}

/** For “What exactly is calculated”. */
export function TextureDetail() {
  const way = s.teachTexture.value;
  if (way === 'off') return null;
  if (way === 'rough') return <p>Texture is measured on the brightness of all bands together, in 32 steps, over 5 by 5 pixels. How rough is the contrast of Haralick and others, which grows with the steps between neighbouring pixels. How even is their homogeneity, which is 1 where neighbours are all the same. Both join the bands.</p>;
  return (
    <p>
      Texture comes from random convolutional features, a method also known as MOSAIKS. {SNIPPETS} patches of 3 by 3 pixels, in all bands at once, are cut at random places, and they are the same ones every time you run it. Each is brought to a mean of 0 and a length of 1. Then whatever the patches have in common is taken out (whitening), so that each looks for something of its own. Every place in the image is multiplied by every patch. What comes out above 1 goes into one score, and what falls short of 1 into another. Both are averaged over 5 by 5 pixels, without what lies under cloud. The {SNIPPET_BANDS} scores join the bands. In “What it relied on”, they are added up.
    </p>
  );
}

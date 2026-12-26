import { useEffect, useRef, useState } from 'preact/hooks';
import { sayPixel, trim } from '../core/describe';
import { methodsFor } from '../core/layerPixels';
import { gridOfSize, mapPixel, ownGrid, resampleMethod, sameSize, type ResampleId } from '../core/resample';
import { layerName, isOn } from '../layers';
import { choose, heldBy, madeWith, newPixels } from '../pixels';
import { MOST_PIXELS, wrongSize } from '../sources/resampled';
import * as s from '../state';
import { Papers } from './Papers';
import { More, Named, Options, Prompt, type Option } from './parts';
import { FAMILIES, readSize, sizeIdeas, type SizeIdea } from './pixelSizes';

/** The width of the pixels that a layer has unless the user gives it others. A picture follows the open image, and trees are read with pixels of their own. */
const usualWidth = (l: s.Layer): number => mapPixel(l.kind === 'picture' ? s.scene.value!.grid : madeWith(l)).x;

/** The pixel size of one layer and, once it has one of its own, the method behind it. */
export function LayerPixels({ l, name }: { l: s.Layer; name: string }) {
  const [typing, setTyping] = useState(false);
  const held = heldBy(l);
  if (!held) return null;
  const from = madeWith(l);
  const old = mapPixel(from).x;
  const usual = usualWidth(l);
  // A layer can also have come to match the image, because that was given the same pixels.
  const chosen = l.pixels && !sameSize(l.pixels.metres, usual) ? l.pixels.metres : undefined;
  const ideas = [...sizeIdeas(from), { metres: old, name: 'as opened' }].filter((x) => !sameSize(x.metres, usual));
  if (chosen && !ideas.some((x) => sameSize(x.metres, chosen))) ideas.push({ metres: chosen, name: '' });
  ideas.sort((a, b) => a.metres - b.metres);
  const now = newPixels(l);
  const wrong = chosen ? wrongSize(gridOfSize(from, chosen)) : null;
  const size = (x: SizeIdea) => (
    <option key={x.metres} value={String(x.metres)}>
      {[sayPixel(x.metres), x.short ?? x.name].filter(Boolean).join(', ')}
    </option>
  );
  const [smaller, larger] = [ideas.filter((x) => x.metres < usual), ideas.filter((x) => x.metres > usual)];
  const pick = (value: string): void => {
    setTyping(value === 'other');
    if (value !== 'other') choose(l, value === 'made' ? null : { metres: Number(value) });
  };
  return (
    <>
      <Named is="Pixels">
        <select class="slim pixels-of" aria-label={`Pixels of ${name}`} data-tip="How wide its pixels are on the ground. Another size changes this layer alone, and the first choice puts it back." value={typing ? 'other' : chosen ? String(ideas.find((x) => sameSize(x.metres, chosen))!.metres) : 'made'} onChange={(e) => pick(e.currentTarget.value)}>
          <option value="made">
            {sayPixel(usual)}, {s.isResult(l) ? 'as made' : l.kind === 'trees' ? 'as read' : 'as the image'}
          </option>
          {smaller.length > 0 && <optgroup label="Smaller">{smaller.map(size)}</optgroup>}
          {larger.length > 0 && <optgroup label="Larger">{larger.map(size)}</optgroup>}
          <option value="other">Another size…</option>
        </select>
      </Named>
      {typing ? (
        <Named is="Width in metres">
          <TypedSize name={name} start={chosen ?? usual} done={(v) => (setTyping(false), v && choose(l, { metres: v }))} />
        </Named>
      ) : (
        now?.method && (
          <Named is="Resampled by">
            <select class="slim resampled-by" aria-label={`Resampling method of ${name}`} data-tip={`${held === 'classes' ? 'Halfway between two classes there is no third, so nothing can be blended here. ' : 'How each new value is worked out. '}${resampleMethod(now.method).name}: ${resampleMethod(now.method).what}`} value={now.method} onChange={(e) => choose(l, { method: e.currentTarget.value as ResampleId })}>
              {FAMILIES.map((f) => ({ ...f, methods: methodsFor(held).filter((m) => m.family === f.id) }))
                .filter((f) => f.methods.length)
                .map((f) => (
                  <optgroup key={f.id} label={f.title}>
                    {f.methods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
            </select>
          </Named>
        )
      )}
      {wrong && !typing && (
        <p class="small" role="status">
          {wrong === 'many' ? `Pixels of ${sayPixel(chosen!)} would be too many here. Findspot can hold about ${trim(MOST_PIXELS / 1e6)} million, so choose larger ones.` : `Pixels of ${sayPixel(chosen!)} would leave almost nothing to see. Choose smaller ones.`}
        </p>
      )}
      {now?.method && !typing && <About l={l} method={now.method} smaller={mapPixel(now.to).x < old * 0.99} />}
    </>
  );
}

/** Takes the size once the user is done typing, so that "1" on the way to "15" changes nothing. */
function TypedSize({ name, start, done }: { name: string; start: number; done: (v: number | null) => void }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.select(), []);
  return (
    <input
      ref={box}
      type="text"
      inputMode="decimal"
      class="typed-size"
      aria-label={`Width of the pixels of ${name} in metres`}
      data-tip="Any size in metres, such as 7.5. For 50 cm, type 0.5. Press Enter to use it."
      defaultValue={String(Number(start.toFixed(3)))}
      onKeyDown={(e) => (e.key === 'Enter' ? done(readSize(e.currentTarget.value)) : e.key === 'Escape' && done(null))}
      onBlur={(e) => done(sameSize(readSize(e.currentTarget.value) ?? start, start) ? null : readSize(e.currentTarget.value))}
    />
  );
}

/** What the method does to this layer, for whoever opens it. */
function About({ l, method, smaller }: { l: s.Layer; method: ResampleId; smaller: boolean }) {
  const m = resampleMethod(method);
  const { grid } = s.scene.value!;
  // Only the whole image can be read again from its source.
  const finer = !s.isResult(l) && l.kind !== 'trees' && mapPixel(ownGrid(grid)).x < mapPixel(grid).x * 0.99;
  return (
    <div class="about-pixels">
      {smaller && (
        <p class="small muted">
          Smoother, but with no new detail.
          {finer && (
            <>
              {' '}
              This image has finer pixels in its file.{' '}
              <ToWholeImage tip="Goes to Look, where the image is read again from its own pixels.">Use those</ToWholeImage>
            </>
          )}
        </p>
      )}
      <More title={`About ${m.name}`} tip="What this method does, what to look out for, and where to read more.">
        <p>{m.what}</p>
        <p>
          <strong>Mind:</strong> {m.mind}
        </p>
        <Papers list={m.papers} />
      </More>
    </div>
  );
}

/** Goes to the part of Look that gives the whole image other pixels. */
export function ToWholeImage({ id, tip, children }: { id?: string; tip: string; children: string }) {
  return (
    <button type="button" id={id} class="link" data-tip={tip} onClick={() => s.seek('pixels', 'look')}>
      {children}
    </button>
  );
}

/** When a specialist would do it, with the layers on the map as examples. */
export function WhyPixels({ list }: { list: s.Layer[] }) {
  const able = list.filter((l) => isOn(l) && heldBy(l));
  if (!able.length) return null;
  const items: Option[] = [];
  const offer = (l: s.Layer | undefined, metres: number, method: ResampleId, label: string, why: string): void => {
    if (!l || wrongSize(gridOfSize(madeWith(l), metres))) return;
    const now = newPixels(l);
    items.push({ label, why, on: now !== null && now.method === method && sameSize(mapPixel(now.to).x, metres), pick: () => choose(l, { metres, method }) });
  };
  const map = able.find((l) => heldBy(l) === 'classes');
  const other = able.find((l) => l.kind !== 'relief' && l.kind !== 'trees' && (heldBy(l) === 'values' || heldBy(l) === 'bands'));
  if (map) offer(map, usualWidth(map) * 2, 'majority', `Calm the speckle in “${layerName(map)}”`, 'Pixels twice as wide, by Majority. Single odd pixels give way to the class around them, and so do things that really are that small.');
  if (other && usualWidth(other) < 20) offer(other, 30, 'average', `See “${layerName(other)}” about as Landsat would`, 'Pixels of 30 m, by Average. If a feature still shows, it is worth looking for in the free Landsat images, which go back to the 1980s.');
  return (
    <div class="prompts">
      <Prompt id="layer-pixels" ask="When does a layer need other pixels?">
        <ul class="plain">
          <li>
            <strong>To compare two layers.</strong> Give the finer one the pixels of the coarser one. Then what differs is the ground, and not the detail.
          </li>
          <li>
            <strong>To calm a busy map.</strong> Larger pixels take out speckle.
          </li>
          <li>
            <strong>Not for more detail.</strong> Smaller pixels only look smoother.
          </li>
        </ul>
        {items.length > 0 && <Options items={items} />}
        <p>
          Only the layer changes, with the files and the accuracy check made from it. A new analysis still uses the pixels of the open image. <ToWholeImage tip="Goes to Look, where you give the whole image larger or smaller pixels.">Resample the image itself</ToWholeImage> to change those.
        </p>
      </Prompt>
    </div>
  );
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { readerOf } from '../../actions';
import { sayMillions, sayPixel, trim } from '../../core/describe';
import { boxCentre, converter } from '../../core/geo';
import { gridOfSize, mapPixel, ownGrid, RESAMPLE_METHODS, resampleMethod, sameSize, usualMethod, type ResampleId } from '../../core/resample';
import { renderView } from '../../core/render';
import type { Grid, Scene } from '../../core/types';
import { viewOn } from '../../core/views';
import { openedScene, resample, sourceFor, undoResampling } from '../../resampling';
import { MANY_PIXELS } from '../../sources/detail';
import { fits, MOST_PIXELS, sampleAround, wrongSize, type Sample } from '../../sources/resampled';
import * as s from '../../state';
import { focusOnView } from '../MapView';
import { Menu } from '../Menu';
import { Papers } from '../Papers';
import { Button, Choice, Hint, More, Options, Prompt } from '../parts';
import { FAMILIES, readSize, sizeIdeas, type SizeIdea } from '../pixelSizes';

const whole = (n: number): string => n.toLocaleString('en-GB');

/** The image's own pixels too, where it was opened with larger ones. */
function ideasFor({ grid }: Scene): SizeIdea[] {
  const own = mapPixel(ownGrid(grid)).x;
  return sizeIdeas(grid, own < mapPixel(grid).x * 0.99 ? [{ metres: own, name: 'the image’s own' }] : []);
}

/** Larger or smaller pixels for the open image, worked out by a method of the user's choice. */
export function PixelSize() {
  const scene = s.scene.value!;
  const first = openedScene.value!;
  const now = mapPixel(scene.grid).x;
  const opened = mapPixel(first.grid).x;
  const { resampled } = scene;
  const results = s.results.value.length;
  return (
    <More name="pixels" title={resampled ? `Resampled to ${sayPixel(now)} pixels` : 'Resample to another pixel size'} tip="Gives the image larger or smaller pixels, by nearest neighbour, bilinear, cubic, average and other methods.">
      <p>
        {resampled
          ? `Made from ${sayPixel(mapPixel(resampled.from).x)} pixels with ${resampleMethod(resampled.method).name}. Every analysis now uses the new pixels. To take the image to QGIS or ArcGIS, download Image bands on the last step.`
          : `The pixels are ${sayPixel(now)} wide now. Larger ones match a coarser satellite and calm noise. Smaller ones line up with a finer image. The method decides how each new value is worked out.`}
      </p>
      {resampled && (
        <Button id="resample-undo" tip="Puts the image back as it was opened. Results made from the new pixels are cleared." onClick={() => void undoResampling()}>
          Back to {sayPixel(opened)} pixels
        </Button>
      )}
      {results > 0 && (
        <p class="note">
          {results === 1 ? 'Your result belongs' : `Your ${results} results belong`} to the pixels on the map now, so another pixel size clears {results === 1 ? 'it' : 'them'}. Download what you want to keep first, or change one layer by itself: “Pixels” stands under its name in Layers. Examples, pins and traced outlines stay.
        </p>
      )}
      <Chooser first={first} />
    </More>
  );
}

function Chooser({ first }: { first: Scene }) {
  const scene = s.scene.value!;
  const opened = mapPixel(first.grid).x;
  const ideas = useMemo(() => ideasFor(first), [first]);
  const metres = s.pixelSize.value ?? opened * 2;
  const to = gridOfSize(first.grid, metres);
  const from = sourceFor(metres);
  const old = mapPixel(from).x;
  const ratio = metres / old;
  const method = s.pixelMethod.value ?? usualMethod(ratio);
  const m = resampleMethod(method);
  const tooMany = wrongSize(to) === 'many';
  const tooFew = wrongSize(to) === 'few';
  const same = scene.resampled ? scene.resampled.method === method && sameSize(mapPixel(scene.grid).x, metres) : sameSize(opened, metres) && method !== 'spline';
  const size = to.width * to.height;
  const again = from !== first.grid;
  const notes: string[] = [];
  if (again) {
    const own = sameSize(old, mapPixel(ownGrid(first.grid)).x);
    notes.push(`Findspot opened this large image with ${sayPixel(opened)} pixels. For this it reads the image again from ${own ? 'its own' : 'finer'} ${sayPixel(old)} pixels, which keeps ${own ? 'all' : 'much more of'} the detail.`);
  }
  if (ratio < 0.99) notes.push('Smaller pixels can look smoother, but they hold no new detail. Nothing smaller than an old pixel will appear.');
  if (ratio < 0.99 && m.family === 'sum') notes.push('With smaller pixels, this method gives nearly the same as Nearest neighbour.');
  if (method === 'majority' && first.units !== 'raw') notes.push('Majority is meant for maps of classes. For an image like this one, Average or Median says more.');
  const more = size / (first.grid.width * first.grid.height);
  if (!tooMany && size > MANY_PIXELS / 4 && more > 1.5) notes.push(`That is ${sayMillions(size)} pixels, so analyses can take about ${Math.round(more)} times as long.`);
  return (
    <>
      <div class="label">
        New pixel size <Hint tip="The width of one pixel on the ground. Findspot always starts from the image as it was opened, so trying several sizes does no harm." />
      </div>
      <Choice label="New pixel size" value={ideas.find((x) => sameSize(x.metres, metres))?.metres.toString() ?? null} onChange={(id) => (s.pixelSize.value = Number(id))} options={ideas.map((x) => sizeOption(first, x))} />
      <div class="limit">
        <label for="pixel-size">Or type a size</label>
        <SizeBox metres={metres} />
        <span>m</span>
      </div>
      <div class="label">
        Resampling method <Hint tip="How the value of each new pixel is worked out from the old ones." />
      </div>
      <Menu
        id="resample-method"
        label="Resampling method"
        tip="Opens the list of methods. With the list closed, the up and down arrow keys step through them, and the preview follows."
        value={method}
        groups={FAMILIES.map((f) => ({ title: f.title, items: RESAMPLE_METHODS.filter((x) => x.family === f.id).map((x) => ({ id: x.id, name: x.name, note: x.technical, about: x.use, tip: x.what })) }))}
        onPick={(id) => (s.pixelMethod.value = id as ResampleId)}
      />
      <div class="explain">
        <p>{m.what}</p>
        <p>
          <strong>Mind:</strong> {m.mind}
        </p>
        <Papers list={m.papers} />
      </div>
      {!tooMany && !tooFew && <Preview first={first} metres={metres} method={method} />}
      {tooMany ? (
        <div class="note" role="status">
          <p>
            That would make {whole(to.width)} by {whole(to.height)} pixels, and Findspot can hold about {trim(MOST_PIXELS / 1e6)} million. Choose larger ones, or zoom in to a smaller part and keep only that.
          </p>
          <Button id="resample-focus" tip="Keeps only the part of the image you can see now, in the finest detail available. The whole image stays one click away." onClick={() => void focusOnView().then(() => (s.pixelSize.value = metres))}>
            Focus on what I see
          </Button>
        </div>
      ) : tooFew ? (
        <p class="note" role="status">
          That would leave only {whole(to.width)} by {whole(to.height)} pixels. Choose smaller ones.
        </p>
      ) : (
        <>
          <p class="small" id="resample-size">
            {whole(to.width)} by {whole(to.height)} pixels. {ratio > 1.01 ? `Each new one covers about ${trim(ratio * ratio)} old ones.` : ratio < 0.99 ? `Each old one becomes about ${trim(1 / (ratio * ratio))} new ones.` : ''}
          </p>
          {notes.map((n) => (
            <p key={n} class="small muted">
              {n}
            </p>
          ))}
        </>
      )}
      <Button kind="main" id="resample" disabled={tooMany || tooFew || same || s.busy.value !== null} tip={same ? 'The map shows exactly this already. Choose another size or method.' : 'Works out the new pixels for every band. You can go back at any time.'} onClick={() => void resample(metres, method)}>
        {same ? `The map shows ${sayPixel(metres)} pixels` : `Resample to ${sayPixel(metres)}`}
      </Button>
      <div class="prompts">
        <WhichMethod ratio={ratio} method={method} />
        <WhenToResample />
      </div>
    </>
  );
}

function sizeOption(first: Scene, { metres, name }: SizeIdea) {
  const off = !fits(gridOfSize(first.grid, metres));
  return { id: String(metres), name: sayPixel(metres), note: name, off, tip: off ? 'Too many pixels for the whole image. Type this size below to see how to get there.' : `Makes each pixel ${sayPixel(metres)} wide.` };
}

/** Keeps what is being typed until it is a size, so that "0." is not wiped on the way to "0.5". */
function SizeBox({ metres }: { metres: number }) {
  const [text, setText] = useState<string | null>(null);
  const shown = String(Number(metres.toFixed(3)));
  const type = (value: string): void => {
    setText(value);
    s.pixelSize.value = readSize(value) ?? s.pixelSize.value;
  };
  return <input id="pixel-size" type="text" inputMode="decimal" value={text ?? shown} data-tip="Any size in metres, such as 7.5. For 50 cm, type 0.5." onInput={(e) => type(e.currentTarget.value)} onBlur={() => setText(null)} />;
}

/** A small part of the user's own image, before and after, that follows the map and every choice. */
function Preview({ first, metres, method }: { first: Scene; metres: number; method: ResampleId }) {
  const [sample, setSample] = useState<Sample | null>(null);
  const source = s.source.value;
  const from = sourceFor(metres);
  const again = from !== first.grid;
  const box = s.onScreen.value;
  // An archive would have to be asked again at every step.
  const distant = again && source?.type !== 'file';
  useEffect(() => {
    if (distant) return;
    const control = new AbortController();
    const start = window.setTimeout(() => {
      const [x, y] = box ? converter(first.grid.proj).fromLngLat(...boxCentre(box)) : [first.grid.left, first.grid.top];
      const old = mapPixel(from).x;
      const across = Math.min(Math.max(20 * old, 7 * metres), Math.max(160 * old, metres));
      sampleAround(again ? { grid: from, read: readerOf(source!, control.signal, () => {}) } : first, gridOfSize(first.grid, metres), method, { x, y }, across).then(
        (got) => !control.signal.aborted && setSample(got),
        (e: unknown) => !control.signal.aborted && (console.warn('Preview', e), setSample(null)),
      );
    }, 60);
    return () => {
      window.clearTimeout(start);
      control.abort();
    };
  }, [first, metres, method, box, distant]);
  if (distant) return <p class="small muted">There is no preview, because Findspot would have to fetch this image’s finer pixels first.</p>;
  if (!sample) return null;
  return (
    <figure class="before-after">
      <Cutting scene={sample.before} frame={sample.after.grid} whole={first} label={`Old pixels, ${sayPixel(mapPixel(sample.before.grid).x)}`} />
      <Cutting scene={sample.after} frame={sample.after.grid} whole={first} label={`New pixels, ${sayPixel(mapPixel(sample.after.grid).x)}`} id="resample-preview" />
      <figcaption class="small muted">The middle of the map, up close. Move the map to try another place.</figcaption>
    </figure>
  );
}

const SIDE = 360;

function Cutting({ scene, frame, whole, label, id }: { scene: Scene; frame: Grid; whole: Scene; label: string; id?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = s.view.value!;
  const [brightness, hide, clip] = [s.brightness.value, s.hideCloud.value, s.clip.value];
  useLayoutEffect(() => {
    const { width, height, left, top, resX, resY } = scene.grid;
    const small = document.createElement('canvas');
    small.width = width;
    small.height = height;
    small.getContext('2d')!.putImageData(new ImageData(renderView(scene, viewOn(scene, view), brightness, hide, clip, whole), width, height), 0, 0);
    const c = canvas.current!.getContext('2d')!;
    const x = SIDE / (frame.width * frame.resX);
    const y = SIDE / (frame.height * frame.resY);
    c.clearRect(0, 0, SIDE, SIDE);
    // Every pixel keeps its hard edges, because they are the point here.
    c.imageSmoothingEnabled = false;
    c.drawImage(small, (left - frame.left) * x, (frame.top - top) * y, width * resX * x, height * resY * y);
  }, [scene, view, brightness, hide, clip, whole]);
  return (
    <div>
      <canvas ref={canvas} id={id} width={SIDE} height={SIDE} role="img" aria-label={label} />
      <span class="small">{label}</span>
    </div>
  );
}

function WhichMethod({ ratio, method }: { ratio: number; method: ResampleId }) {
  const pick = (id: ResampleId) => ({ on: method === id, pick: () => void (s.pixelMethod.value = id) });
  return (
    <Prompt id="resample-which" ask="Which method should I choose?">
      <p>Ask two things: are the new pixels larger or smaller, and are the values measurements or names?</p>
      <Options
        items={[
          { label: 'Larger pixels: Average', why: 'A coarser satellite sees the mean of all the ground in its pixel, so this comes closest to what it would have seen.', ...pick('average') },
          { label: 'Smaller pixels: Bilinear', why: 'Smooth, and it never makes up a value beyond its neighbours. Cubic looks crisper, but it can.', ...pick('bilinear') },
          { label: 'Classes or codes: Nearest neighbour', why: 'If 1 is water and 3 is forest, a blend of the two would say 2, which may be houses. For larger pixels, Majority is the alternative.', ...pick('nearest') },
        ]}
      />
      <p>{ratio > 1 ? 'You are making pixels larger. Bilinear and Cubic also work here, because Findspot widens them so that no old pixel is skipped.' : 'You are making pixels smaller, so look at edges in the preview. They show best how the methods differ.'}</p>
    </Prompt>
  );
}

function WhenToResample() {
  return (
    <Prompt id="resample-when" ask="When is resampling worth it?">
      <ul class="plain">
        <li>
          <strong>To compare two satellites.</strong> Bring the finer image to the pixels of the coarser one. The other way round, only the finer one has the detail, and that would look like change.
        </li>
        <li>
          <strong>To calm noise.</strong> Averaging 2 by 2 pixels halves random grain. It also hides whatever is that small.
        </li>
        <li>
          <strong>To work faster.</strong> Pixels twice as wide are a quarter as many, so every method finishes sooner. Try things out with those, then go back.
        </li>
        <li>
          <strong>Not for more detail.</strong> No method can bring back what the sensor did not see.
        </li>
      </ul>
      <p>Each resampling changes the values a little, so specialists do it once and from the original. Findspot does the same, however many sizes you try. You need not resample for Compare, which gives the second image the pixels of the first by itself.</p>
    </Prompt>
  );
}

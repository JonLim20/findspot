import { useEffect, useRef } from 'preact/hooks';
import { A_ROUND, judge, judgedBefore, learn, likelySeconds, MOST_PARTS, nextSearch, placesFound, removeWanted, runAlike, sampleAreas, suggestMore, thisRound, wantedInside } from '../../alike';
import { sayAbout } from '../../core/alike';
import { boxAround, gridBox, lngLatToPixel, pixelSizeM } from '../../core/geo';
import { marksGeoJson, marksKml, type Mark } from '../../core/samples';
import type { Spot } from '../../core/types';
import { picture } from '../../outlining';
import { revealLayer } from '../../layers';
import * as s from '../../state';
import { flyTo } from '../MapView';
import { fileStem, saveFile } from '../export';
import { Button, Choice, Hint, Icon, More, Toggle } from '../parts';

/** A square cut from the picture as it is on the map, with the place itself framed in the middle. */
export function Cutout({ x, y, size }: { x: number; y: number; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scene = s.scene.value!;
  const { rgba } = picture(scene);
  const side = Math.max(6, Math.round(size * 2.2));
  useEffect(() => {
    const c = ref.current!;
    c.width = c.height = side;
    const { width, height } = scene.grid;
    const left = Math.round(x - side / 2);
    const top = Math.round(y - side / 2);
    const out = new Uint8ClampedArray(side * side * 4);
    for (let r = 0; r < side; r++) {
      const from = Math.max(0, -left);
      const to = Math.min(side, width - left);
      if (top + r < 0 || top + r >= height || to <= from) continue;
      const at = (top + r) * width + left;
      out.set(rgba.subarray((at + from) * 4, (at + to) * 4), (r * side + from) * 4);
    }
    c.getContext('2d')!.putImageData(new ImageData(out, side, side), 0, 0);
  }, [rgba, x, y, side]);
  return (
    <span class="cutout">
      <canvas ref={ref} />
      <i />
    </span>
  );
}

/** The examples the user has marked, and where to search. */
export function AlikeSettings() {
  const scene = s.scene.value!;
  const inside = wantedInside(scene);
  const on = s.mapMode.value === 'alike';
  const search = nextSearch.value;
  const plan = 'plan' in search ? search.plan : null;
  const tooMany = plan !== null && plan.parts.length > MOST_PARTS;
  return (
    <>
      <div class="field">
        <span class="label">
          {inside.length ? `Your example${inside.length === 1 ? '' : 's'}` : 'Mark an example'} <Hint tip="Something you know, such as one mound, pond or enclosure. Findspot looks for other places that look like it." />
        </span>
        {inside.length > 0 && (
          <ul class="examples">
            {inside.map((e, i) => (
              <li key={e.id}>
                <button type="button" aria-label={`Example ${i + 1}`} data-tip="Zoom to this example." onClick={() => flyTo(s.wanted.value.find((w) => w.id === e.id)!.box)}>
                  <Cutout x={e.x} y={e.y} size={Math.sqrt(e.width * e.height)} />
                </button>
                <Button kind="quiet" tip={`Remove example ${i + 1}.`} onClick={() => removeWanted(e.id)}>
                  ×
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Button id="mark" kind={inside.length || on ? 'plain' : 'main'} pressed={on} tip={on ? 'Stop marking and use the map normally. The Escape key does the same.' : 'Then drag a box around it on the map, close to its edge.'} onClick={() => (s.mapMode.value = on ? 'none' : 'alike')}>
          {on ? 'Drag a box on the map' : inside.length ? 'Mark another' : 'Mark an example'}
        </Button>
      </div>
      {inside.length > 0 && (
        <>
          <div class="field">
            <span class="label">Where to search</span>
            <Choice
              label="Where to search"
              value={s.searchWhere.value}
              options={[
                { id: 'image', name: 'The whole image', tip: 'Reads the image from edge to edge.' },
                { id: 'screen', name: 'What is on the screen', tip: 'Reads only the part you can see beside this panel. Zoom in to make it quicker. One of your examples has to be in it.' },
              ]}
              onChange={(v) => (s.searchWhere.value = v as 'image' | 'screen')}
            />
          </div>
          {plan && !tooMany && (
            <p class="small muted" id="how-long">
              This will take {sayAbout(likelySeconds(plan))}
              {s.readingPace.value === null && ' on most laptops'}.
            </p>
          )}
        </>
      )}
      <p class="small muted">The first time, your browser fetches the model, about 26 MB, and keeps it. The model runs on this computer, and your image never leaves it.</p>
    </>
  );
}

/** Moves the map only when some of the places are off the screen. */
function showAll(): void {
  const view = s.onScreen.value;
  const inView = (p: Spot): boolean => view !== null && p.lngLat[0] > view[0] && p.lngLat[0] < view[2] && p.lngLat[1] > view[1] && p.lngLat[1] < view[3];
  if (!thisRound.value.every(inView)) flyTo(gridBox(s.scene.value!.grid));
}

export async function searchAlike(): Promise<void> {
  const before = s.result.value;
  await runAlike();
  if (s.result.value !== before) showAll();
}

/** What stops a search from starting, in words that say what to do about it. */
export function alikeMissing(): string | null {
  const search = nextSearch.value;
  if ('missing' in search) return search.missing === 'example' ? 'Mark an example above and this will be ready.' : 'None of your examples is on the screen. Move the map until one is, or search the whole image.';
  if (search.plan.parts.length > MOST_PARTS) return `For an example this small, this is too much ground to search at once. ${s.searchWhere.value === 'image' ? 'Zoom in and choose “What is on the screen”' : 'Zoom in further'}, or mark something larger.`;
  return null;
}

function Find({ p }: { p: Spot }) {
  const { grid } = s.scene.value!;
  const at = lngLatToPixel(grid, p.lngLat);
  const px = pixelSizeM(grid);
  const side = Math.sqrt(p.areaM2);
  return (
    <li class={p.verdict ?? ''}>
      <button type="button" class="see" aria-label={`Place ${p.id}`} data-tip={`Zoom to place ${p.id}. Likeness ${p.score.toFixed(2).replace('-', '−')}.`} onClick={() => flyTo(boxAround(p.lngLat, (side * 5) / 1000))}>
        {at && <Cutout x={at.col + 0.5} y={at.row + 0.5} size={side / Math.sqrt(px.x * px.y)} />}
        <b>{p.id}</b>
      </button>
      <span class="verdict" role="group" aria-label={`Is place ${p.id} right?`}>
        <button type="button" class="yes" aria-pressed={p.verdict === 'right'} data-tip="This is the kind of place I am looking for. Click again to take it back." onClick={() => judge(p.id, 'right')}>
          Yes
        </button>
        <button type="button" class="no" aria-pressed={p.verdict === 'wrong'} data-tip="This is something else. Click again to take it back." onClick={() => judge(p.id, 'wrong')}>
          No
        </button>
      </span>
    </li>
  );
}

/** How many of the places the user has judged are right, in words. */
export function sayTally(list: Spot[]): string | null {
  const judged = list.filter((p) => p.verdict);
  if (!judged.length) return null;
  const right = judged.filter((p) => p.verdict === 'right').length;
  return `${right} of the ${judged.length} you have checked ${right === 1 ? 'is' : 'are'} right.`;
}

/** The places found, for the user to judge. */
export function AlikeControls() {
  const now = thisRound.value;
  const before = judgedBefore.value;
  const answered = now.some((p) => p.verdict);
  const map = s.showing.value === 'result';
  const rounds = s.alikeRounds.value;
  const last = rounds.at(-1);
  return (
    <section class="controls">
      <p class="lead">{rounds.length ? 'Findspot has learned from your answers. Are these right?' : 'These places look most like your example. Say Yes or No to each, then look again.'}</p>
      {now.length > 0 ? (
        <ol class="finds">
          {now.map((p) => (
            <Find key={p.id} p={p} />
          ))}
        </ol>
      ) : (
        <p class="note">There is nothing more to suggest here.</p>
      )}
      <div class="row">
        <Button id="learn" kind={answered ? 'main' : 'plain'} disabled={!answered} tip={answered ? 'Puts every place in a new order: closer to the ones you called right, and further from the ones you called wrong. It takes a moment.' : 'Say Yes or No to a few places first.'} onClick={() => (learn(), showAll())}>
          Look again
        </Button>
        <Button id="more-finds" kind="quiet" tip={`Lists the next ${A_ROUND} in the order they are in now.`} onClick={() => (suggestMore(), showAll())}>
          Show more
        </Button>
      </div>
      {(answered || before.length > 0) && (
        <p id="tally" role="status">
          {sayTally(s.spots.value)}
          {last && last.judged > 0 && ` In the last round it was ${last.right} of ${last.judged}.`}
        </p>
      )}
      {before.length > 0 && (
        <More name="judged" title={`Places you have checked (${before.length})`} tip="Your answers so far. You can still change them.">
          <ol class="finds small-finds">
            {before.map((p) => (
              <Find key={p.id} p={p} />
            ))}
          </ol>
        </More>
      )}
      <Toggle id="likeness-map" label="Show the likeness of every place" tip="Colours the whole area by how much each place looks like your examples. Useful for seeing where such places cluster." on={map} onChange={(v) => (v ? revealLayer(s.layerId.value!) : (s.showing.value = 'picture'))} />
      <AlikeFiles />
    </section>
  );
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The areas behind the search and the places it listed, as squares for other map programs. */
export function AlikeFiles() {
  const answers = s.spots.value.filter((p) => p.verdict).length;
  const boxes = wantedInside(s.scene.value!).length;
  return (
    <div class="map-files">
      <strong>Download as map files</strong>
      <MapFiles id="samples" name="Sample areas" note={[count(boxes, 'example'), count(answers, 'answer')].join(', ')} what="The boxes you drew and the places you said Yes or No to, each as an area with its class. They open again in Check accuracy too." make={sampleAreas} />
      <MapFiles id="finds" name="Places found" note={count(s.spots.value.length, 'place')} what="Every place on the list with its likeness and your answer. Each square is as large as your example. It shows where to look, and is not the outline of what is there." make={placesFound} />
    </div>
  );
}

export function MapFiles({ id, name, note, what, make, method = 'find alike' }: { method?: string; id: string; name: string; note: string; what: string; make: () => Mark[] }) {
  const hide = s.hideLocation.value;
  const save = (kind: 'geojson' | 'kml'): void => {
    const marks = make();
    const [text, type] = kind === 'kml' ? [marksKml(marks, `Findspot, ${name.toLowerCase()}`), 'application/vnd.google-earth.kml+xml'] : [marksGeoJson(marks), 'application/geo+json'];
    saveFile(`${fileStem(`${method} ${name}`)}.${kind}`, new Blob([text], { type }));
    s.unsavedVerdicts.value = false;
  };
  const tip = (rest: string): string => (hide ? 'Switched off while the exact location is hidden. The switch is on the Download step.' : `${what} ${rest}`);
  return (
    <div class="row between">
      <span>
        {name}
        <span class="small muted">{note}</span>
      </span>
      <span class="row">
        <Button id={`${id}-geojson`} disabled={hide} tip={tip('GeoJSON, for QGIS and ArcGIS.')} onClick={() => save('geojson')}>
          <Icon name="download" /> GeoJSON
        </Button>
        <Button id={`${id}-kml`} disabled={hide} tip={tip('KML, for Google Earth.')} onClick={() => save('kml')}>
          <Icon name="download" /> KML
        </Button>
      </span>
    </div>
  );
}

import { useMemo, useRef, useState } from 'preact/hooks';
import { recolour } from '../../actions';
import { sayArea, sayShare } from '../../core/describe';
import { pixelSizeM } from '../../core/geo';
import { limitsFor } from '../../core/knownLimits';
import { cite } from '../../core/papers';
import type { PolygonFormat } from '../../core/polygons';
import { barsOf, FEWEST_RANGES, MOST_RANGES, type Placing } from '../../core/threshold';
import type { AnalysisResult, RangeFacts } from '../../core/types';
import { inUnit, sayLimit } from '../../core/units';
import { lower } from '../../core/views';
import { rasterNow, rasterOf } from '../../raster';
import * as s from '../../state';
import { changeCount, changeCut, colourOf, counting, cuttingNow, drawPolygons, MOST_DRAWN, moveLimit, nameRange, planCut, polygonFile, rangeName, rangeTable, sayRange, unitFor } from '../../threshold';
import { CSV, fileStem, saveFile } from '../export';
import { Menu } from '../Menu';
import { Papers } from '../Papers';
import { Button, Hint, Icon, Options, Prompt, Slider } from '../parts';

/** Threshold: where to cut a raster, what each range holds, and the polygons that come out. */

const count = (n: number): string => n.toLocaleString('en-GB');
const polygons = (n: number): string => `${count(n)} polygon${n === 1 ? '' : 's'}`;

const PLACES: { id: Exclude<Placing, 'known' | 'hand'>; name: string; note: string; about: string; tip: string }[] = [
  { id: 'breaks', name: 'Natural breaks', note: 'Jenks, Otsu', about: 'Keeps values that lie close together in one range.', tip: 'Tries every set of limits and keeps the one that leaves the least variation inside the ranges. With two ranges this is Otsu’s threshold.' },
  { id: 'equal', name: 'Equal steps', note: 'equal interval', about: 'Every range covers the same span of values.', tip: 'Cuts the span between the lowest and the highest value into equal parts. A few extreme pixels, one in a thousand at each end, are not counted for this.' },
  { id: 'areas', name: 'Equal areas', note: 'quantile', about: 'Every range covers the same amount of ground.', tip: 'Puts the same number of pixels in every range. Good for “the greenest quarter”. It always finds some, even where nothing stands out.' },
  { id: 'steps', name: 'Steps from the average', note: 'standard deviation', about: 'Shows what is unusually high or low.', tip: 'Every range is one standard deviation wide, evenly to both sides of the average. The outer ranges hold what is unusual for this image.' },
];

/** The chart, the limits and how they are placed. The same before a run and on its result. */
function Cutter({ cut }: { cut: Pick<RangeFacts, 'raster' | 'spread' | 'limits' | 'by' | 'names' | 'ramp' | 'values' | 'hide' | 'keep' | 'tidy' | 'smallest'> }) {
  const n = cut.limits.length + 1;
  const now = cuttingNow();
  const known = limitsFor(cut.raster.measure, s.scene.value!);
  const using = cut.by === 'known' ? known.find((k) => k.limits.join() === cut.limits.join()) : undefined;
  const value = using ? `known ${using.id}` : cut.by === 'known' ? 'hand' : cut.by;
  const place = (id: string): void => {
    const k = known.find((x) => `known ${x.id}` === id);
    if (k) return changeCut({ by: 'known', count: k.limits.length + 1, limits: k.limits, names: k.names, keep: [] });
    if (id === 'hand') return changeCut({ by: 'hand', count: n, limits: cut.limits, names: cut.names });
    changeCut({ by: id as Placing, limits: [], names: [] });
  };
  const asked = now.by !== 'known' && now.by !== 'hand' ? now.count : n;
  return (
    <>
      <Slider id="range-count" label={`Number of ranges: ${asked}`} tip="Two ranges part what you are after from everything else. More ranges show steps in between." min={FEWEST_RANGES} max={MOST_RANGES} step={1} value={asked} onInput={changeCount} />
      {n < asked && (
        <p class="small muted" role="status">
          This raster has too few different values for {asked} ranges, so there {n === 1 ? 'is only one' : `are ${n}`}.
        </p>
      )}
      <div class="field">
        <span class="label">
          Where the limits go <Hint tip="A limit is the value at which one range ends and the next begins. This decides everything that follows, so it is worth trying more than one way." />
        </span>
        <Menu
          id="placing"
          label="Where the limits go"
          tip="How the limits are placed. The chart and the ranges follow at once."
          value={value}
          groups={[
            { items: [...PLACES, { id: 'hand', name: 'By hand', about: 'Drag them on the chart, or type them below it.', tip: 'Keeps the limits where they are now, for you to move. Dragging or typing one does the same.' }] },
            { title: 'Published limits', items: known.map((k) => ({ id: `known ${k.id}`, name: k.name, note: cite(k.paper.id), about: `${k.limits.length === 1 ? 'Limit' : 'Limits'}: ${k.limits.map((v) => sayLimit(v, unitFor(cut.raster))).join(', ')}`, tip: k.about })) },
          ]}
          onPick={place}
        />
        {using && (
          <>
            <p class="small muted">{using.about}</p>
            <Papers list={[using.paper]} brief />
          </>
        )}
      </div>
      <Chart cut={cut} />
    </>
  );
}

const BARS = 72;

/** How many pixels have each value, in the colours of the ranges, with a handle on every limit. */
function Chart({ cut }: { cut: Parameters<typeof Cutter>[0]['cut'] }) {
  const { spread, limits, raster } = cut;
  const unit = unitFor(raster);
  // While a limit is dragged past the end, the chart must not grow under the hand.
  const from = Math.min(spread.low, limits[0] ?? spread.low);
  const to = Math.max(spread.high, limits.at(-1) ?? spread.high, from + 1e-9);
  const bars = useMemo(() => {
    const list = barsOf(spread, from, to, BARS);
    const top = Math.sqrt(Math.max(...list, 1));
    // Square roots keep small humps in sight beside a tall one.
    return list.map((x) => Math.sqrt(x) / top);
  }, [spread, from, to]);
  const n = limits.length + 1;
  const colours = Array.from({ length: n }, (_, k) => colourOf(cut as RangeFacts, k));
  const at = (v: number): number => ((v - from) / (to - from)) * 100;
  const step = (to - from) / 1000;
  const strip = `linear-gradient(90deg, ${colours.map((c, k) => `${c} ${k ? at(limits[k - 1]) : 0}%, ${c} ${k < n - 1 ? at(limits[k]) : 100}%`).join(', ')})`;
  return (
    <div class="field">
      <div class="spread ranges" data-tip="How many pixels have each value, from low on the left to high on the right. Each hump is a kind of ground. Drag a handle to move the limit between two ranges.">
        <svg viewBox={`0 0 ${BARS} 20`} preserveAspectRatio="none" aria-hidden="true">
          {bars.map((b, i) => {
            const v = from + ((i + 0.5) / BARS) * (to - from);
            return <rect key={i} x={i + 0.06} width={0.88} y={20 - b * 20} height={b * 20} style={{ fill: colours[limits.filter((l) => v >= l).length] }} />;
          })}
          {limits.map((l, k) => (
            <path key={k} d={`M${(at(l) / 100) * BARS} 0V20`} class="cut" vector-effect="non-scaling-stroke" />
          ))}
        </svg>
        <div class="ramp" style={{ background: strip }} />
        {limits.map((l, k) => (
          <input
            key={k}
            type="range"
            id={`limit-${k + 1}`}
            aria-label={`Limit ${k + 1}`}
            aria-valuetext={sayLimit(l, unit)}
            data-tip={`The limit between “${rangeName(cut, k)}” and “${rangeName(cut, k + 1)}”. Drag it, or use the arrow keys.`}
            min={from}
            max={to}
            step={step}
            value={l}
            onInput={(e) => moveLimit(limits, k, Number(e.currentTarget.value), spread)}
          />
        ))}
      </div>
      <div class="row between small muted ends">
        <span>{sayLimit(Number(from.toPrecision(3)), unit)}</span>
        <span class="right">{sayLimit(Number(to.toPrecision(3)), unit)}</span>
      </div>
      {limits.length > 0 && (
        <div class="row small limits" role="group" aria-label="Limits">
          <span class="label">{limits.length === 1 ? 'Limit' : 'Limits'}</span>
          {limits.map((l, k) => (
            <label key={k} class="limit">
              <input id={`limit-${k + 1}-value`} type="number" step="any" aria-label={`Limit ${k + 1}, as a number`} data-tip="Type an exact value, such as one from a paper. A pixel right on the limit belongs to the range above it." value={inUnit(l, unit)} onChange={(e) => e.currentTarget.value !== '' && moveLimit(limits, k, Number(e.currentTarget.value) / unit.times, spread)} />
            </label>
          ))}
          {unit.sign.trim() && <span>{unit.sign.trim()}</span>}
        </div>
      )}
    </div>
  );
}

/** Beyond this, working out an index only to draw its chart would freeze the page. */
const MOST_AHEAD = 2e7;

export function ThresholdSettings() {
  const scene = s.scene.value!;
  const item = rasterOf('threshold');
  const small = scene.grid.width * scene.grid.height <= MOST_AHEAD;
  const c = useMemo(cuttingNow, [s.cutting.value, item.id, scene]);
  const raster = useMemo(() => (small ? rasterNow(item) : null), [item.id, scene, s.hideCloud.value, s.outside.value, s.layers.value, s.relief.value, s.trees.value]);
  const spread = useMemo(() => (raster ? (planCut(raster, c)?.spread ?? null) : null), [raster]);
  const cut = useMemo(() => (raster && spread ? planCut(raster, c, spread) : null), [raster, spread, c]);
  if (cut) return <Cutter cut={cut} />;
  return (
    <>
      <Slider id="range-count" label={`Number of ranges: ${c.count}`} tip="Two ranges part what you are after from everything else. More ranges show steps in between." min={FEWEST_RANGES} max={MOST_RANGES} step={1} value={c.count} onInput={changeCount} />
      <p class="small muted">{raster && !spread ? 'This raster has no values here. Cloud or the outline of your study area may cover all of it.' : 'Findspot reads the raster when you press the button. You then see its values on a chart, with a handle on every limit.'}</p>
    </>
  );
}

/** Sizes of patches worth leaving out, in pixels. */
const SMALLEST = [1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000];

function sizeOf(pixels: number, each: number): string {
  return `${count(pixels)} pixels (${sayArea(pixels * each)})`;
}

/** What is done to the patches before they become polygons. */
export function PatchSettings() {
  const now = cuttingNow();
  const grid = s.result.value?.ranges && s.methodFace.value === 'result' ? s.result.value.grid : s.scene.value!.grid;
  const px = pixelSizeM(grid);
  const each = px.x * px.y;
  const at = Math.max(0, SMALLEST.findLastIndex((n) => n <= now.smallest));
  return (
    <>
      <Slider id="smallest" label={now.smallest > 1 ? `Leave out patches under ${sizeOf(now.smallest, each)}` : 'Leave out small patches: none'} tip="Drops patches with fewer pixels than this. They get no polygon and stay clear on the map. Choose the size of the smallest thing you would trust." min={0} max={SMALLEST.length - 1} step={1} value={at} low="Keep all" high="Only large ones" onInput={(v) => changeCut({ smallest: SMALLEST[v] })} />
      <Slider id="range-tidy" label={`Tidy up single specks: ${['off', 'once', 'twice', 'three times'][now.tidy]}`} tip="Gives a lone pixel the range of at least five of the nine pixels around it, so that patches have smoother edges and fewer holes. Off shows the ranges exactly as the limits cut them." min={0} max={3} step={1} value={now.tidy} low="Raw" high="Smooth" onInput={(v) => changeCut({ tidy: v })} />
    </>
  );
}

export function ThresholdResult({ r }: { r: AnalysisResult }) {
  const f = r.ranges!;
  const all = f.counts.reduce((n, c) => n + c.patches, 0);
  const single = f.counts.reduce((n, c) => n + c.single, 0);
  return (
    <>
      <section class="controls">
        <Cutter cut={f} />
      </section>
      <Ranges r={r} />
      <section class="controls">
        {single / (all || 1) > 0.3 && single > 20 && f.smallest === 1 && (
          <p class="note small">
            <span>
              {count(single)} of these {polygons(all)} are a single pixel. Most are mixed ground on an edge, or chance.
            </span>
            <button type="button" class="link" id="drop-small" data-tip="Leaves out every patch smaller than this. The slider below changes it or takes it back." onClick={() => changeCut({ smallest: 5 })}>
              Leave out patches under 5 pixels
            </button>
          </p>
        )}
        <PatchSettings />
      </section>
      <PolygonFiles r={r} />
    </>
  );
}

/** Every range with its colour, name, number of polygons and area. */
function Ranges({ r }: { r: AnalysisResult }) {
  const l = s.layer.value!;
  const f = r.ranges!;
  const px = pixelSizeM(r.grid);
  const each = px.x * px.y;
  const only = s.onlyClass.value;
  const unit = unitFor(f.raster);
  const waiting = counting.value;
  const total = f.counts.reduce((n, c, k) => (f.keep[k] ? { patches: n.patches + c.patches, pixels: n.pixels + c.pixels - c.droppedPixels } : n), { patches: 0, pixels: 0 });
  return (
    <div class="legend">
      <ul class="keys range-keys" aria-busy={waiting}>
        {f.counts.map((c, k) => {
          const name = rangeName(f, k);
          const kept = f.keep[k];
          const pixels = c.pixels - c.droppedPixels;
          return (
            <li key={k} class={!kept || (only && only !== k + 1) ? 'dim' : ''}>
              <div class="row">
                <input type="color" value={colourOf(f, k)} disabled={!kept} aria-label={`Colour of ${name}`} data-tip="Click to choose another colour. The map, the chart and the files follow." onInput={(e) => recolour(l.id, new Map([[k + 1, e.currentTarget.value]]))} />
                <input type="text" value={name} aria-label={`Name of range ${k + 1}`} data-tip="Click to name this range, such as Water. The name goes onto every polygon in the files. Empty it to go back to the values." onChange={(e) => (nameRange(k, e.currentTarget.value === rangeName({ ...f, names: [] }, k) ? '' : e.currentTarget.value), (e.currentTarget.value = e.currentTarget.value.trim() || rangeName({ ...f, names: [] }, k)))} />
                <button type="button" class="alone" disabled={!kept} aria-pressed={only === k + 1} aria-label={`Show only ${name}`} data-tip={only === k + 1 ? 'Show everything again.' : 'Show only this one on the map.'} onClick={() => (s.onlyClass.value = only === k + 1 ? null : k + 1)}>
                  <Icon name="eye" />
                </button>
                <input type="checkbox" id={`keep-${k + 1}`} checked={kept} aria-label={`Make polygons of ${name}`} data-tip={kept ? 'Untick it to leave this range out of the map and the files. Its area is still counted.' : 'Tick it to make polygons of this range again.'} onChange={(e) => changeCut({ keep: f.keep.map((x, i) => (i === k ? e.currentTarget.checked : x)) })} />
              </div>
              <p class="small muted">
                {f.names[k] && `${sayRange(f.limits, k, unit)} · `}
                {kept ? `${polygons(c.patches)} · ` : ''}
                <span data-tip={`${count(pixels)} pixels, each ${sayArea(each)}.`}>{sayArea(pixels * each)}</span> · {sayShare(pixels / f.spread.count)}
                {kept && c.patches > 1 && ` · largest ${sayArea(c.largest * each)}`}
              </p>
            </li>
          );
        })}
      </ul>
      <p class="small" id="range-total" role="status">
        {waiting ? 'Counting again…' : (
          <>
            <strong>{polygons(total.patches)}</strong> in all, covering {sayArea(total.pixels * each)}.
          </>
        )}
      </p>
    </div>
  );
}

const FORMATS: { id: PolygonFormat; name: string; ending: string; tip: string }[] = [
  { id: 'shapefile', name: 'Shapefile', ending: '-polygons.zip', tip: 'For ArcGIS Pro, QGIS and nearly every other map program. One zip that holds the .shp, .dbf, .shx, .prj and .cpg files. Unzip it for ArcGIS Pro. QGIS opens it as it is.' },
  { id: 'geojson', name: 'GeoJSON', ending: '-polygons.geojson', tip: 'One plain file for QGIS, web maps, R and Python. ArcGIS Pro turns it into a layer with its tool JSON To Features.' },
  { id: 'kml', name: 'KML', ending: '-polygons.kml', tip: 'For Google Earth, with a folder for each range in its colour. Large numbers of polygons make it slow.' },
];

/** The polygons to take away, or to lay over the map here. Also on the Download step. */
export function PolygonFiles({ r }: { r: AnalysisResult }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<{ text: string; of: RangeFacts['counts'] } | null>(null);
  const setSaid = (text: string | null): void => setLast(text ? { text, of: r.ranges!.counts } : null);
  // It counts polygons, so it goes when they change.
  const said = last?.of === r.ranges!.counts ? last.text : null;
  const control = useRef<AbortController | null>(null);
  const hide = s.hideLocation.value;
  const total = r.ranges!.counts.reduce((n, c) => n + c.patches, 0);
  const off = hide || total === 0 || busy !== null || counting.value;
  const why = hide ? 'Switched off while the exact location is hidden. The switch is on the Download step.' : total === 0 ? 'There are no polygons. Tick a range above, or keep smaller patches.' : null;
  const save = async (x: (typeof FORMATS)[number]): Promise<void> => {
    control.current?.abort();
    control.current = new AbortController();
    setBusy(x.id);
    setSaid(null);
    try {
      const stem = fileStem();
      saveFile(`${stem}${x.ending}`, await polygonFile(r, x.id, `${stem}-polygons`, control.current.signal, () => undefined));
      setSaid(`Downloaded ${polygons(total)} as ${x.name}.`);
    } catch (e) {
      console.error(e);
      setSaid('The file could not be made. Leave out small patches first, so that there are fewer polygons.');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div class="map-files" id="polygon-files">
      <strong>
        Download the polygons <Hint tip="One polygon for each patch, with its range, name, average value, area in square metres and hectares, perimeter and number of pixels. Positions are longitude and latitude (WGS 84)." />
      </strong>
      <div class="row">
        {FORMATS.map((x) => (
          <Button key={x.id} id={`polygons-${x.id}`} disabled={off} tip={why ?? x.tip} onClick={() => void save(x)}>
            <Icon name="download" /> {busy === x.id ? 'Writing…' : x.name}
          </Button>
        ))}
      </div>
      <div class="row">
        <Button id="range-table" tip="One line for each range: number of polygons, area, share of the image, and the average and largest polygon, for a spreadsheet. It holds no positions." onClick={() => (saveFile(`${fileStem()}-table.csv`, new Blob([rangeTable(r)], { type: CSV })), setSaid('Downloaded the table of ranges.'))}>
          <Icon name="download" /> Table (CSV)
        </Button>
        <Button id="draw-polygons" disabled={total === 0 || total > MOST_DRAWN || counting.value} tip={total > MOST_DRAWN ? `More than ${count(MOST_DRAWN)} outlines would make the map slow. Leave out small patches first.` : total === 0 ? 'There are no polygons.' : 'Lays the polygons over the map as outlines, one layer for each range. They stay when you move the limits, and one of them can become your study area.'} onClick={() => void drawPolygons()}>
          <Icon name="layers" /> Put in Layers
        </Button>
      </div>
      {said && (
        <p class="small muted" role="status">
          {said}
        </p>
      )}
    </div>
  );
}

/** Questions before a run. */
export function ThresholdPrompts() {
  const scene = s.scene.value!;
  const item = rasterOf('threshold');
  const now = cuttingNow();
  const known = limitsFor(item.measure, scene);
  const pick = (count: number, by: Placing = 'breaks') => ({ on: now.count === count && now.by === by, pick: () => changeCut({ count, by, limits: [], names: [], keep: [] }) });
  return (
    <>
      <Prompt id="where-limits" ask="Where should the limits go?">
        <Options
          items={[
            { label: 'Let the values decide', why: 'Natural breaks. Where the chart has humps, the limits land in the dips between them. A good start when you know nothing yet.', on: now.by === 'breaks', pick: () => changeCut({ by: 'breaks', limits: [], names: [] }) },
            ...known.map((k) => ({ label: `Begin with published limits: ${lower(k.name)}`, why: k.about, on: now.by === 'known' && now.limits.join() === k.limits.join(), pick: () => changeCut({ by: 'known', count: k.limits.length + 1, limits: k.limits, names: k.names, keep: [] }) })),
            { label: 'Ask for a share of the ground', why: 'Equal areas. “The greenest fifth” is five ranges, of which you keep the highest. It says nothing about whether that fifth is special.', on: now.by === 'areas', pick: () => changeCut({ by: 'areas', limits: [], names: [] }) },
          ]}
        />
        <ul class="plain">
          <li>
            <strong>The surest way is from places you know.</strong> Rest the pointer on a pond, a field and a track in the image and read their values. Put the limit between the lowest value of what you want and the highest value of what you do not.
          </li>
          <li>
            <strong>Natural breaks need two humps.</strong> The method always returns a limit, even where the values make one smooth hill. It also leans towards the larger hump, so when water covers little of the area, the limit can land in the middle of the land.
          </li>
          <li>
            <strong>For open water, 0 did better in our tests.</strong> In Sentinel-2 images of six places, water above 0 in NDWI overlapped the water of the WorldCover map by 76% on average. Natural breaks with two ranges came to 45%. They did as well at two places and took land for water at the other four. That map is made from the same satellite, so this is a check and no proof.
          </li>
          <li>
            <strong>Published limits still need a look.</strong> At one reservoir in Brazil, the best limits for a water index were −0.33 on average with Landsat 8 and −0.36 with Sentinel-2. Otsu’s method gave −0.06 and −0.12 on the same images, and measured the lake less well.
          </li>
          <li>
            <strong>Say how you chose.</strong> A map made with limits can be repeated by anyone who knows them. The files you save hold them.
          </li>
        </ul>
        <Papers list={[{ id: 'reis', on: 'how far limits for water move between dates and satellites' }, { id: 'ji', on: 'why one limit for water does not fit all images' }, { id: 'sezgin', on: '40 ways to place a limit, compared' }]} />
      </Prompt>
      <Prompt id="how-many-ranges" ask="How many ranges do I need?">
        <Options
          items={[
            { label: 'Two', why: 'For one question with a yes or no, such as water or not. This is thresholding in the strict sense, and the easiest to check and to defend.', ...pick(2) },
            { label: 'Three', why: 'For a middle range of doubtful ground. Keep the sure range as polygons, and look at the doubtful one yourself.', ...pick(3) },
            { label: 'Five', why: 'For a map of steps, such as from bare to dense plants. The limits between them are a convention, not edges in the ground.', ...pick(5) },
          ]}
        />
        <p>Every limit you add cuts patches into smaller ones, so the number of polygons grows quickly. Six ranges of a quiet field are six shades of the same field.</p>
        <Papers list={[{ id: 'fisher', on: 'how to split values into a given number of groups with the least variation inside' }]} />
      </Prompt>
      <Prompt id="what-is-polygon" ask="How do pixels become polygons?">
        <p>
          Findspot goes through the image and joins every pixel to its neighbour above, below, left and right if both are in the same range. What hangs together that way is one patch, and its outer edge is drawn as one polygon. If other ground lies inside it, such as an island in a pond, the polygon has a hole there, and the hole is not counted in its area.
        </p>
        <ul class="plain">
          <li>
            <strong>Pixels that meet only at a corner stay apart.</strong> A thin channel that runs diagonally can break into several polygons for that reason. Tidy up single specks mends some of these breaks.
          </li>
          <li>
            <strong>The edges are stepped,</strong> because they follow the sides of the pixels. That keeps the areas true to the count of pixels. In QGIS and ArcGIS Pro you can smooth or simplify them afterwards, which changes the areas a little.
          </li>
          <li>
            <strong>A polygon is not always a thing.</strong> Two ponds that touch are one polygon, and one pond with a causeway is two. Count things only after a look at the picture.
          </li>
        </ul>
        <Papers list={[{ id: 'rosenfeld', on: 'finding connected parts of a picture, where the method comes from' }]} />
      </Prompt>
    </>
  );
}

/** Questions about a finished map of ranges. */
export function ThresholdResultPrompts({ r }: { r: AnalysisResult }) {
  const px = pixelSizeM(r.grid);
  const side = Math.sqrt(px.x * px.y);
  const metres = (m: number): string => `${Number(m.toPrecision(2))} m`;
  /** Share by which the area of a round patch changes when its edge moves by half a pixel. */
  const off = (pixels: number): string => sayShare(Math.sqrt(Math.PI / pixels));
  return (
    <>
      <Prompt id="exact-areas" ask="How exact are the counts and areas?">
        <p>
          The arithmetic is exact: an area is the number of pixels times {sayArea(px.x * px.y)}. What the pixels stand for is less so.
        </p>
        <ul class="plain">
          <li>
            <strong>Edges.</strong> A pixel on an edge holds a bit of both sides and goes wholly to one. If the true edge lies up to half a pixel ({metres(side / 2)}) further in or out, a round patch of 20 pixels can be wrong by about {off(20)}, one of 500 pixels by {off(500)}, and one of 10,000 pixels by {off(10000)}.
          </li>
          <li>
            <strong>Limits.</strong> Move each limit a little and watch the areas above. That difference is part of the uncertainty, and often the largest part.
          </li>
          <li>
            <strong>Counts are the weakest number.</strong> One pixel more or less can join two patches or split one. A count only means something together with the smallest patch you kept.
          </li>
          <li>
            <strong>The edge of the image cuts patches.</strong> Those have “yes” under at_image_edge in the files, and their true area is larger.
          </li>
          <li>
            <strong>Slopes.</strong> Areas are measured on the flat, as on a map. The ground itself is larger where it is steep.
          </li>
        </ul>
        <Papers list={[{ id: 'olofsson', on: 'correcting the area of a class for the mistakes in the map, and saying how sure it is' }]} />
      </Prompt>
      <Prompt id="in-arcgis" ask="How do I go on in ArcGIS Pro or QGIS?">
        <ul class="plain">
          <li>
            <strong>ArcGIS Pro.</strong> Download the shapefile and unzip it. In the Catalog pane, go to the folder and drag the .shp file onto the map. Choose Symbology, Unique Values and the field NAME to colour it by range.
          </li>
          <li>
            <strong>QGIS.</strong> Drag the zip or the GeoJSON onto the map. In the properties of the layer, choose Symbology, Categorized and the column NAME or name.
          </li>
          <li>
            <strong>Use the area columns.</strong> Positions are in degrees, so a program that measures the shapes without a projection gives square degrees. AREA_M2 and AREA_HA are in the file already.
          </li>
          <li>
            <strong>The same by hand in ArcGIS Pro</strong> is three tools: Reclassify, then Raster to Polygon with Simplify polygons switched off, then Calculate Geometry Attributes for the areas. The table of ranges is what Summary Statistics would give.
          </li>
        </ul>
        <Papers list={[{ id: 'rosenfeld', on: 'the step that turns pixels into counted patches in all of these programs' }]} />
      </Prompt>
    </>
  );
}

/** For “What exactly is calculated”. */
export function ThresholdDetail() {
  return (
    <>
      <p>
        <strong>1. The limits.</strong> Natural breaks sorts an even sample of up to 200,000 values into 1,024 fine steps and tries every way of cutting them into your number of ranges. It keeps the one with the smallest sum of squared distances between each value and the average of its range (Fisher’s exact method, known in mapping as Jenks). With two ranges, that is the same as Otsu’s threshold, which looks for the largest difference between the two sides. The outermost thousandth of values at each end counts as the end itself, so that a few glints do not get a range of their own. Limits are rounded to about a thousandth of the span.
      </p>
      <p>
        <strong>2. The ranges.</strong> A pixel belongs to range k when its value is at least limit k − 1 and less than limit k. A value right on a limit goes to the range above. Places under cloud, outside your study area or without data belong to none, and are not part of the shares.
      </p>
      <p>
        <strong>3. The patches.</strong> If you ask for it, single specks first take the range of most of their neighbours. Then pixels of the same range that share a side are joined (connected components with 4 neighbours), and patches below your smallest size are left out. Their ground is not given to a neighbour. It stays empty, and the table says how much it was.
      </p>
      <p>
        <strong>4. The polygons.</strong> The edge of each patch is followed along the sides of its pixels. Area is the number of pixels times the size of one pixel on the ground, measured in the middle of the image. The perimeter adds up all edges, those of holes too. Because it follows the steps of the pixels, it is too long: by about a quarter for a round patch, and by up to 41% for an edge that runs diagonally.
      </p>
    </>
  );
}

/** Figures for a report. */
export function ThresholdNumbers({ r }: { r: AnalysisResult }) {
  const f = r.ranges!;
  const unit = unitFor(f.raster);
  const { sorted, mean, sd, least, most } = f.spread;
  const fit = useMemo(() => fitOf(sorted, f.limits), [sorted, f.limits]);
  const say = (v: number): string => sayLimit(Number(v.toPrecision(3)), unit);
  return (
    <dl>
      <dt>Lowest and highest value</dt>
      <dd>
        {say(least)} and {say(most)}
      </dd>
      <dt>Average and spread</dt>
      <dd>
        {say(mean)} and {say(sd)} <Hint tip="The mean and the standard deviation of all pixels that have a value." />
      </dd>
      <dt>Variation between the ranges</dt>
      <dd>
        {sayShare(fit)} <Hint tip="Goodness of variance fit: the share of all variation in the raster that lies between the ranges and not inside them. 100% would mean that every range holds a single value. Natural breaks makes it as high as it can be. More ranges always raise it, so compare it only for the same number." />
      </dd>
      <dt>Pixels with a value</dt>
      <dd>{count(f.spread.count)}</dd>
    </dl>
  );
}

/** Share of the variation that lies between the ranges. */
function fitOf(sorted: Float64Array, limits: number[]): number {
  let [n, sum, squares, k, inside, total, all] = [0, 0, 0, 0, 0, 0, 0];
  const close = (): void => {
    if (n) inside += squares - (sum * sum) / n;
    [n, sum, squares] = [0, 0, 0];
  };
  for (const v of sorted) {
    while (k < limits.length && v >= limits[k]) (close(), k++);
    n++;
    sum += v;
    squares += v * v;
    total += v;
    all += v * v;
  }
  close();
  const whole = all - (total * total) / (sorted.length || 1);
  return whole > 0 ? Math.max(0, 1 - inside / whole) : 1;
}

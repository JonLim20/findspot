import { BASEMAPS, basemapById, type BasemapId } from '../basemaps';
import { sayDate, sayWhen } from '../core/describe';
import type { Scene } from '../core/types';
import { chooseSide, isTrial, layerName, showResults, splitScreen } from '../layers';
import { layersShown } from './Layers';
import * as s from '../state';
import { middleOfMap } from './MapView';
import { Button, Icon } from './parts';

/** A mosaic's whole period is too long for a button, so its first and last year stand in. */
export function shortWhen(scene: Scene): string {
  if (!scene.mosaic) return scene.date ? sayDate(scene.date) : scene.title;
  const [from, to] = [scene.mosaic.from.slice(0, 4), scene.mosaic.to.slice(0, 4)];
  return from === to ? `Mosaic ${from}` : `Mosaic ${from} to ${to}`;
}

/**
 * Switches between the picture and whatever was made from it, splits the screen, and opens the list of results. It sits
 * on the map, because comparing by eye is something to do over and over at every point of the work.
 */
export function MapBar() {
  const scene = s.scene.value;
  const late = s.step.value === 'analyse' || s.step.value === 'save';
  const own = s.step.value === 'place' ? 0 : s.ownLayers.value.length;
  if (!scene && !own) return null;
  const split = s.split.value;
  // What the user is only trying out is not on the list yet.
  const n = s.layers.value.filter((l) => !isTrial(l) && (late || !s.isResult(l))).length + own;
  const open = layersShown();
  return (
    <div class="map-bar">
      {!scene ? null : split ? (
        <>
          <SideChoice side="left" />
          <SideChoice side="right" />
        </>
      ) : (
        late && (
          <>
            <Segments scene={scene} />
            <select id="bar-view" class="slim" aria-label="How the picture is shown" data-tip="How the picture is shown. Some things stand out in one view and hide in another. It never changes a result." value={s.view.value?.id} onChange={(e) => (s.viewId.value = e.currentTarget.value)}>
              {s.views.value.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </>
        )
      )}
      {scene && <Button kind="quiet" id="split" pressed={split} tip={split ? 'Shows one picture over the whole map again.' : 'Puts two things side by side with a line that you can drag: two views, two dates, a result and the picture, or any of them and a basemap.'} onClick={() => splitScreen(split ? null : middleOfMap())}>
        <Icon name="split" /> Split screen
      </Button>}
      {(n > 0 || scene) && (
        <Button kind="quiet" id="layers" pressed={open} tip={open ? 'Hides the list of layers.' : 'Lists what you kept and everything else that lies over the picture. Look at one again, add another, blend them together, or put them in another order.'} onClick={() => (s.layersOpen.value = !open)}>
          <Icon name="layers" /> Layers {n > 0 && <span class="count">{n}</span>}
        </Button>
      )}
    </div>
  );
}

function Segments({ scene }: { scene: Scene }) {
  const r = s.result.value;
  const other = s.second.value?.scene;
  const parts: { id: s.Showing; name: string; tip: string }[] = [];
  const comparing = other && (s.openMethod.value === 'compare' || r?.method === 'compare');
  const quick = ' Hold down the P key for a quick look at the picture.';
  /** The results and views that hide the picture. */
  const seen = s.layers.value.filter((l) => l.shown && (s.isResult(l) || s.covers(l)));
  const several = seen.length > 1;
  const views = seen.some((l) => !s.isResult(l));
  if (comparing) {
    const dates = [
      { id: 'picture' as const, scene },
      { id: 'second' as const, scene: other },
    ].sort((a, b) => (a.scene.date ?? '').localeCompare(b.scene.date ?? ''));
    parts.push(...dates.map((d) => ({ id: d.id, name: shortWhen(d.scene), tip: `The picture from ${sayWhen(d.scene)}. Switch between the two dates and watch one place to see what really changed.` })));
  } else if (r || views) parts.push({ id: 'picture', name: 'Picture', tip: `The picture on its own.${quick}` });
  // While another method is being set up, the result on the map is an older one.
  const old = r && s.step.value === 'analyse' && s.openMethod.value && s.openMethod.value !== r.method;
  if (r && !(old && comparing)) {
    if (!old && r.unreliable && (r.unreliableShare ?? 0) > 0) parts.push({ id: 'unsure', name: 'Unsure places', tip: 'The picture with stripes where the map is unreliable. This is where new examples help most.' });
    parts.push({ id: 'result', name: views ? (several ? 'Layers' : 'Layer') : several ? 'Results' : old ? 'Last result' : r.method === 'compare' ? 'Change' : r.method === 'alike' ? 'Likeness' : 'Result', tip: several || views ? `What lies over the picture, as Layers has it.${quick}` : `The result over the picture.${quick}` });
  }
  if (views && !parts.some((p) => p.id === 'result')) parts.push({ id: 'result', name: several ? 'Layers' : 'Layer', tip: `What Layers has over the picture.${quick}` });
  const now: s.Showing = s.under.value === 'second' ? 'second' : s.over.value !== 'none' ? s.over.value : s.faces.value?.left.layers.some(s.covers) ? 'result' : 'picture';
  if (parts.length < 2) return null;
  return (
    <div class="segments" role="group" aria-label="What the map shows">
      {parts.map((p) => (
        <button type="button" key={p.id} class={now === p.id ? 'on' : ''} aria-pressed={now === p.id} data-tip={p.tip} onClick={() => (p.id === 'result' ? showResults() : (s.showing.value = p.id))}>
          {p.name}
        </button>
      ))}
    </div>
  );
}

/** What one side of the split screen shows. */
function SideChoice({ side }: { side: 'left' | 'right' }) {
  const what = s.sidesNow.value[side];
  const r = s.result.value;
  const list = s.results.value;
  const rest = s.layers.value.filter((l) => !s.isResult(l));
  const other = s.second.value?.scene;
  const base = s.isBase(what) ? basemapById(what.slice(5) as BasemapId) : null;
  const value = what === 'picture' ? `view ${s.view.value?.id}` : what;
  return (
    <label class="side-choice" for={`side-${side}`}>
      {side === 'left' ? 'Left' : 'Right'}
      <select id={`side-${side}`} class="slim" data-tip={base ? `${base.label}. ${base.about}` : `What the ${side} side of the line shows. Pick another view, another date, a result or a basemap.`} value={value} onChange={(e) => chooseSide(side, e.currentTarget.value as s.Side)}>
        <optgroup label={other ? `Picture from ${shortWhen(s.scene.value!)}` : 'Picture'}>
          {s.views.value.map((v) => (
            <option key={v.id} value={`view ${v.id}`}>
              {v.name}
            </option>
          ))}
        </optgroup>
        {other && (
          <optgroup label="Second date">
            <option value="second">{shortWhen(other)}</option>
          </optgroup>
        )}
        {list.length > 0 && (
          <optgroup label="Results">
            {(list.length > 1 || rest.some(s.covers)) && <option value="results">{rest.some(s.covers) ? 'Layers' : 'Results'}, as stacked</option>}
            {list.length === 1 && !rest.some(s.covers) && <option value="results">{layerName(list[0])}</option>}
            {r?.unreliable && (r.unreliableShare ?? 0) > 0 && <option value="unsure">Unsure places only</option>}
            {(list.length > 1 || rest.some(s.covers)) &&
              list.map((l) => (
                <option key={l.id} value={`layer ${l.id}`}>
                  {layerName(l)}
                </option>
              ))}
          </optgroup>
        )}
        {rest.length > 0 && (
          <optgroup label="One layer alone">
            {rest.map((l) => (
              <option key={l.id} value={`layer ${l.id}`}>
                {layerName(l)}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Basemap">
          {BASEMAPS.map((b) => (
            <option key={b.id} value={`base ${b.id}`}>
              {b.label}
            </option>
          ))}
        </optgroup>
      </select>
    </label>
  );
}

/** A name for one side, short enough to stand beside the line. */
export function sideName(side: 'left' | 'right'): string {
  const face = s.faces.value![side];
  if (face.base) return basemapById(face.base).name;
  if (face.unsure) return 'Unsure places';
  const seen = face.layers.filter((l) => s.isResult(l) || s.covers(l));
  if (seen.length > 1) return `${seen.length} ${seen.every(s.isResult) ? 'results' : 'layers'}`;
  if (seen.length) return layerName(seen[0]);
  const alone = s.layers.value.find((l) => `layer ${l.id}` === s.sidesNow.value[side]);
  if (alone) return layerName(alone);
  if (s.second.value && (face.picture === 'second' || s.sidesNow.value.left === 'second' || s.sidesNow.value.right === 'second' || s.result.value?.method === 'compare')) return shortWhen(face.picture === 'second' ? s.second.value.scene : s.scene.value!);
  return face.view.name;
}

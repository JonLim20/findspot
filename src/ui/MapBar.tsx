import { sayDate, sayWhen } from '../core/describe';
import type { Scene } from '../core/types';
import * as s from '../state';

/** A mosaic's whole period is too long for a button, so its first and last year stand in. */
export function shortWhen(scene: Scene): string {
  if (!scene.mosaic) return scene.date ? sayDate(scene.date) : scene.title;
  const [from, to] = [scene.mosaic.from.slice(0, 4), scene.mosaic.to.slice(0, 4)];
  return from === to ? `Mosaic ${from}` : `Mosaic ${from} to ${to}`;
}

/**
 * Switches between the picture and whatever was made from it, and changes how the picture is shown. It sits on the
 * map, because comparing the two by eye is something to do over and over at every point of the work.
 */
export function MapBar() {
  const scene = s.scene.value;
  if (!scene || (s.step.value !== 'analyse' && s.step.value !== 'save')) return null;
  const r = s.result.value;
  const other = s.second.value?.scene;
  const line = s.divider.value !== null;
  const parts: { id: s.Showing; name: string; tip: string }[] = [];
  const comparing = other && (s.openMethod.value === 'compare' || r?.method === 'compare');
  const quick = ' Hold down the P key for a quick look at the picture.';
  if (comparing) {
    const dates = [
      { id: 'picture' as const, scene },
      { id: 'second' as const, scene: other },
    ].sort((a, b) => (a.scene.date ?? '').localeCompare(b.scene.date ?? ''));
    parts.push(...dates.map((d) => ({ id: d.id, name: shortWhen(d.scene), tip: `The picture from ${sayWhen(d.scene)}. Switch between the two dates and watch one place to see what really changed.` })));
  } else if (r && !line) parts.push({ id: 'picture', name: 'Picture', tip: `The picture on its own.${quick}` });
  // While another method is being set up, the result on the map is an older one.
  const old = r && s.step.value === 'analyse' && s.openMethod.value && s.openMethod.value !== r.method;
  if (r && !line && !(old && comparing)) {
    if (!old && r.unreliable && (r.unreliableShare ?? 0) > 0) parts.push({ id: 'unsure', name: 'Unsure places', tip: 'The picture with stripes where the map is unreliable. This is where new examples help most.' });
    parts.push({ id: 'result', name: old ? 'Last result' : r.method === 'compare' ? 'Change' : r.method === 'alike' ? 'Likeness' : 'Result', tip: `The result over the picture.${quick}` });
  }
  const now: s.Showing = s.under.value === 'second' ? 'second' : s.over.value === 'none' || line ? 'picture' : s.over.value;
  return (
    <div class="map-bar">
      {parts.length > 1 && (
        <div class="segments" role="group" aria-label="What the map shows">
          {parts.map((p) => (
            <button type="button" key={p.id} class={now === p.id ? 'on' : ''} aria-pressed={now === p.id} data-tip={p.tip} onClick={() => (s.showing.value = p.id)}>
              {p.name}
            </button>
          ))}
        </div>
      )}
      <select id="bar-view" class="slim" aria-label="How the picture is shown" data-tip="How the picture is shown. Some things stand out in one view and hide in another. It never changes a result." value={s.view.value?.id} onChange={(e) => (s.viewId.value = e.currentTarget.value)}>
        {s.views.value.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </select>
    </div>
  );
}

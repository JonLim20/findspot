import { focusOn } from '../../actions';
import { sayDate, sayDetail, sayShare, sayWhen } from '../../core/describe';
import { boxesOverlap, boxSizeKm, gridBox, pixelSizeM } from '../../core/geo';
import * as s from '../../state';
import { visibleBox } from '../MapView';
import { Button, Choice, Hint, More, Slider, Toggle } from '../parts';

export function LookStep() {
  const scene = s.scene.value!;
  const px = pixelSizeM(scene.grid);
  const size = Math.max(px.x, px.y);
  const coarse = size > scene.nativeRes * 1.3;
  const here = boxSizeKm(gridBox(scene.grid));
  const all = s.wholeBox.value && boxSizeKm(s.wholeBox.value);
  const focused = all && here.width * here.height < all.width * all.height * 0.85;
  const cloudy = scene.cloud ? scene.cloud.reduce((a, b) => a + b, 0) / scene.cloud.length : 0;
  return (
    <>
      <h1>Take a look around</h1>
      <p class="lead">
        {scene.date ? `${sayWhen(scene)}. ` : ''}
        {sayDetail(size)}.
      </p>
      {scene.notes.map((n) => (
        <p key={n} class="note">
          {n}
        </p>
      ))}
      <Choice label="Ways to see it" value={s.view.value?.id ?? null} options={s.views.value.map((v) => ({ id: v.id, name: v.name, note: v.technical, tip: v.tip }))} onChange={(id) => (s.viewId.value = id)} />
      <p class="explain">{s.view.value?.tip}</p>
      <SpotCard />
      {coarse && (
        <div class="note">
          <p>
            The image holds finer detail than this ({sayDetail(scene.nativeRes).replace('Each pixel is ', '').split(',')[0]} pixels). Zoom in to a part you like, then focus on it.
          </p>
          <Button
            tip="Reads only the part of the image you can see now, in the finest detail available."
            onClick={() => {
              const b = visibleBox();
              const whole = gridBox(scene.grid);
              if (!b || !boxesOverlap(b, whole)) return;
              void focusOn([Math.max(b[0], whole[0]), Math.max(b[1], whole[1]), Math.min(b[2], whole[2]), Math.min(b[3], whole[3])]);
            }}
          >
            Focus on what I see
          </Button>
        </div>
      )}
      {focused && (
        <Button tip="Goes back to everything the image covers. Large images show less detail that way." onClick={() => void focusOn(s.wholeBox.value!)}>
          Show the whole image again
        </Button>
      )}
      {scene.cloud && cloudy > 0.002 && (
        <Toggle
          id="hide-cloud"
          label={scene.mosaic ? `Hide places with too few clear dates (${sayShare(cloudy)} of your area)` : `Hide cloud and its shadow (${sayShare(cloudy)} of your area)`}
          tip={scene.mosaic ? 'Leaves these places out of the picture and of every analysis, because too few dates were clear there.' : 'Uses the satellite’s own cloud map and leaves those places out of every analysis. It is not perfect: bright roofs and pale soil are sometimes mistaken for cloud.'}
          on={s.hideCloud.value}
          onChange={(v) => (s.hideCloud.value = v)}
        />
      )}
      <Slider id="brightness" label="Brightness" tip="Changes only how the picture looks. It never affects the analysis." value={s.brightness.value} min={-1} max={1} step={0.05} low="Darker" high="Brighter" onInput={(v) => (s.brightness.value = v)} />
      <Slider id="fade" label="Fade to the map" tip="Fades the image so that you can see the map and its place names underneath." value={s.imageOpacity.value} min={0} max={1} step={0.05} low="Map" high="Image" onInput={(v) => (s.imageOpacity.value = v)} />
      <More title="About this image" tip="Where the image came from and what is in it.">
        <dl>
          <dt>Source</dt>
          <dd>{scene.sensorName}</dd>
          {scene.mosaic && (
            <>
              <dt>Made by</dt>
              <dd>{{ mean: 'Average (mean)', median: 'Middle value (median)', typical: 'Most typical date (medoid)', newest: 'Newest clear date' }[scene.mosaic.blend]}</dd>
              <dt>Dates</dt>
              <dd>{scene.mosaic.dates.map((d) => sayDate(d)).join(', ')}</dd>
            </>
          )}
          <dt>Bands</dt>
          <dd>{scene.bands.filter((b) => b.key !== 'shade').map((b) => b.label).join(', ')}</dd>
          <dt>Values</dt>
          <dd>{{ reflectance: 'Surface reflectance, comparable between dates', raw: 'Raw brightness, not calibrated', decibels: 'Radar echo in decibels', metres: 'Metres above sea level' }[scene.units]}</dd>
          <dt>Size</dt>
          <dd>
            {boxSizeKm(gridBox(scene.grid)).width.toFixed(1)} by {boxSizeKm(gridBox(scene.grid)).height.toFixed(1)} km, {scene.grid.width} by {scene.grid.height} pixels
          </dd>
          {scene.credit && (
            <>
              <dt>Credit</dt>
              <dd>{scene.credit}</dd>
            </>
          )}
        </dl>
      </More>
    </>
  );
}

/** What one spot reflects, as bars. */
function SpotCard() {
  const r = s.spotReading.value;
  const scene = s.scene.value!;
  const what = {
    optical: { ask: 'how strongly that spot reflects each kind of light', title: 'This spot reflects', tip: 'Each bar is one band. Plants are low in red and high in near-infrared. Water is low everywhere. Bare soil climbs steadily.' },
    radar: { ask: 'how strongly that spot echoes the radar', title: 'This spot echoes', tip: 'Echo strength in decibels. Calm water is around −20 or lower, and buildings are close to 0.' },
    elevation: { ask: 'the height and steepness there', title: 'The ground here', tip: 'Height and local relief are in metres. Steepness is in degrees.' },
  }[scene.kind];
  if (!r) return <p class="small muted">Click anywhere on the image to see {what.ask}.</p>;
  const signed = scene.units === 'decibels' || scene.units === 'metres';
  const top = Math.max(...r.values.map((v) => Math.abs(v.value)), 1e-6);
  const show = (v: number): string => (scene.units === 'reflectance' ? `${Math.round(v * 100)}%` : v.toFixed(scene.units === 'raw' ? 0 : 1));
  return (
    <figure class="spot">
      <figcaption class="row between">
        <span>
          {what.title} <Hint tip={what.tip} />
        </span>
        <Button kind="quiet" tip="Close this chart." onClick={() => (s.spotReading.value = null)}>
          Close
        </Button>
      </figcaption>
      <ul>
        {r.values.map((v) => (
          <li key={v.label}>
            <span>{v.label}</span>
            {!signed && (
              <span class="track">
                <i style={{ width: `${Math.max(1, (Math.max(0, v.value) / top) * 100)}%` }} />
              </span>
            )}
            <b>{show(v.value)}</b>
          </li>
        ))}
      </ul>
      {r.looks !== undefined && <p class="small muted">Worked out from {r.looks} clear date{r.looks === 1 ? '' : 's'}.</p>}
    </figure>
  );
}

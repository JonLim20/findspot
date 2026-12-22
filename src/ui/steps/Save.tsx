import { useState } from 'preact/hooks';
import * as s from '../../state';
import { fileStem, makeBandsFile, makeGeoTiff, makePicture, placesFile, recipe, saveFile, shapesFile } from '../export';
import { flyToPoint } from '../MapView';
import { Button, Hint, Icon, Toggle } from '../parts';
import { Legend } from './Analyse';

export function SaveStep() {
  const r = s.result.value;
  const [saved, setSaved] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const places = s.spots.value.length + s.pins.value.length;
  const hide = s.hideLocation.value;

  const save = async (name: string, what: string, make: () => Blob | Promise<Blob>): Promise<void> => {
    setFailed(false);
    try {
      saveFile(`${fileStem()}${name}`, await make());
      setSaved(what);
    } catch (e) {
      console.error(e);
      setFailed(true);
    }
  };
  return (
    <>
      <h1>Check it, then keep it</h1>
      {r ? (
        <>
          <p class="lead">Compare the result with the picture before you save. Drag the line on the map from side to side.</p>
          <Toggle id="divider" label="Show the before and after line" tip="Puts a line across the map. The picture is on its left and your result is on its right." on={s.divider.value !== null} onChange={(v) => (s.divider.value = v ? 0.62 : null)} />
          <Legend />
        </>
      ) : (
        <p class="note">You have not run a method yet. You can still save the picture as it looks now, or go back to Analyse.</p>
      )}
      <Pins />
      <section>
        <h2>Download</h2>
        <Toggle id="hide-location" label="Hide the exact location" tip="For sensitive sites. Leaves out the place name and rounds coordinates to about 10 km. Files for QGIS are switched off, because they always hold the exact position. The picture itself may still be recognisable." on={hide} onChange={(v) => (s.hideLocation.value = v)} />
        <ul class="downloads">
          <li>
            <Button kind="main" id="save-picture" tip="A PNG image with title, key, scale bar and credit, ready for a report or slide." onClick={() => void save('.png', 'The picture', makePicture)}>
              <Icon name="download" /> Picture
            </Button>
            <span class="small muted">For reports and slides</span>
          </li>
          <li>
            <Button id="save-tiff" disabled={!r || hide} tip={!r ? 'Run a method first.' : hide ? 'Switched off while the exact location is hidden.' : r.shapes ? 'A GeoTIFF that opens in the right place in QGIS or ArcGIS. Each pixel holds the number of its shape.' : 'A GeoTIFF that opens in the right place, with its colours, in QGIS or ArcGIS.'} onClick={() => void save('.tif', 'The map file', makeGeoTiff)}>
              <Icon name="download" /> Map file
            </Button>
            <span class="small muted">For QGIS and ArcGIS (GeoTIFF)</span>
          </li>
          {r?.shapes && (
            <li>
              <Button id="save-shapes" disabled={hide} tip={hide ? 'Switched off while the exact location is hidden.' : 'The shapes shown on the map as outlines, each with its area, length and width, as GeoJSON.'} onClick={() => void save('-shapes.geojson', 'The outlines', shapesFile)}>
                <Icon name="download" /> Outlines
              </Button>
              <span class="small muted">For QGIS and ArcGIS (GeoJSON)</span>
            </li>
          )}
          <li>
            <Button id="save-bands" disabled={hide} tip={hide ? 'Switched off while the exact location is hidden.' : 'Every band of the open image or mosaic as a GeoTIFF, for your own work in QGIS or ArcGIS. You can also open it here again.'} onClick={() => void save('-bands.tif', 'The image file', makeBandsFile)}>
              <Icon name="download" /> Image bands
            </Button>
            <span class="small muted">The image itself (GeoTIFF)</span>
          </li>
          <li>
            <Button id="save-places" disabled={places === 0} tip={places ? 'Your pins and any suggested places, as GeoJSON.' : 'Drop a pin first, or ask “Where should I look first?” on a result.'} onClick={() => void save('-places.geojson', 'The places', placesFile)}>
              <Icon name="download" /> Places to check
            </Button>
            <span class="small muted">{places ? `${places} place${places === 1 ? '' : 's'} (GeoJSON)` : 'None marked yet'}</span>
          </li>
          <li>
            <Button id="save-recipe" tip="A small text file with the image, date, method and settings, so that you or a colleague can repeat the work or cite it." onClick={() => void save('-recipe.json', 'The recipe', recipe)}>
              <Icon name="download" /> Recipe
            </Button>
            <span class="small muted">How it was made, for your notes</span>
          </li>
        </ul>
        {saved && (
          <p class="small done" role="status">
            <Icon name="check" /> {saved} is in your downloads folder.
          </p>
        )}
        {failed && <p class="small" role="alert">That file could not be made. Try again, or save one of the others.</p>}
      </section>
    </>
  );
}

function Pins() {
  const placing = s.mapMode.value === 'pin';
  return (
    <section>
      <h2>
        Your notes <Hint tip="Pin anything that looks wrong, or that you want to visit. Pins are saved with Places to check." />
      </h2>
      {s.pins.value.length > 0 && (
        <ol class="pins">
          {s.pins.value.map((p, i) => (
            <li key={p.id}>
              <button type="button" class="pin-letter" data-tip="Zoom to this pin." onClick={() => flyToPoint(p.at)}>
                {String.fromCharCode(65 + (i % 26))}
              </button>
              <input type="text" value={p.note} placeholder="What did you notice?" aria-label={`Note for pin ${String.fromCharCode(65 + (i % 26))}`} data-tip="Write what you noticed here." onInput={(e) => (s.pins.value = s.pins.value.map((x) => (x.id === p.id ? { ...x, note: e.currentTarget.value } : x)))} />
              <Button kind="quiet" tip="Remove this pin." onClick={() => (s.pins.value = s.pins.value.filter((x) => x.id !== p.id))}>
                ×
              </Button>
            </li>
          ))}
        </ol>
      )}
      <Button tip="Then click the map where you want the pin." pressed={placing} onClick={() => (s.mapMode.value = placing ? 'none' : 'pin')}>
        <Icon name="pin" /> {placing ? 'Click the map to place it' : 'Drop a pin'}
      </Button>
    </section>
  );
}

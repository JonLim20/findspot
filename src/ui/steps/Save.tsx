import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { isOn, layerName, openLayer } from '../../layers';
import { sayPixels } from '../../pixels';
import { curvesFile } from '../../season';
import * as s from '../../state';
import { ToAccuracy } from '../accuracy/ToAccuracy';
import { featuresFile, fileStem, makeBandsFile, makeGeoTiff, makePicture, makeSeasonStack, modelFile, placesFile, recipe, saveFile, shapesFile, spectraFile, trainingFile } from '../export';
import { flyToPoint, LETTERS } from '../MapView';
import { Button, Hint, Icon, Prompt, Toggle } from '../parts';
import { AlikeFiles, sayTally } from './Alike';
import { Legend } from './Analyse';
import { NamedFiles } from './Named';
import { MODEL_NAME } from './Saved';
import { PolygonFiles } from './Threshold';

export function SaveStep() {
  const r = s.result.value;
  const several = s.results.value.length > 1;
  const [saved, setSaved] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const places = s.spots.value.length + s.pins.value.length;
  const hide = s.hideLocation.value;

  const save = async (name: string, what: string, make: () => Blob | Promise<Blob>, stem = fileStem()): Promise<void> => {
    setFailed(false);
    try {
      saveFile(`${stem}${name}`, await make());
      setSaved(what);
      if (name === '-places.geojson') s.unsavedPins.value = s.unsavedVerdicts.value = false;
      if (name === '-outlines.geojson') s.unsavedOutlines.value = false;
      if (name === '-recipe.json' && r?.method === 'teach' && !hide) s.unsavedExamples.value = false;
    } catch (e) {
      console.error(e);
      setFailed(true);
    }
  };
  return (
    <>
      <h1>Check it, then download it</h1>
      {r ? (
        <>
          <p>{s.split.value ? 'Drag the line on the map to compare its two sides. Above the map you choose what each side shows.' : 'Split screen, above the map, puts the picture and the result side by side.'}</p>
          {several && (
            <div class="field">
              <label for="which-result">
                Result to download <Hint tip="The picture shows every result that is switched on in Layers, in that order. The map file holds one result, the one you pick here." />
              </label>
              <select id="which-result" data-tip="The map file, the outlines and the places are made from this result." value={s.layerId.value ?? undefined} onChange={(e) => openLayer(Number(e.currentTarget.value), s.results.value.filter((l) => l.shown).length < 2)}>
                {s.results.value.map((l) => (
                  <option key={l.id} value={l.id}>
                    {layerName(l)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {r.method === 'alike' && <p>{sayTally(s.spots.value) ?? 'You have not said yet which of these places are right. The files will say so.'}</p>}
          {(r.method !== 'alike' || isOn(s.layer.value!)) && <Legend />}
          <HowToCheck />
        </>
      ) : (
        <p class="note">You have not run a method yet. You can still download the picture as it looks now, or go back to Analyse.</p>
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
            <Said what="The picture" saved={saved}>For reports and slides</Said>
          </li>
          <li>
            <Button id="save-tiff" disabled={!r || hide} tip={!r ? 'Run a method first.' : hide ? 'Switched off while the exact location is hidden.' : r.shapes || r.outlines ? `A GeoTIFF that opens in the right place in QGIS or ArcGIS. Each pixel holds the number of its ${r.shapes ? 'shape' : 'feature'}.` : 'A GeoTIFF that opens in the right place, with its colours, in QGIS or ArcGIS.'} onClick={() => void save('.tif', 'The map file', makeGeoTiff)}>
              <Icon name="download" /> Map file
            </Button>
            <Said what="The map file" saved={saved}>For QGIS and ArcGIS (GeoTIFF){r && sayPixels(s.layer.value!) && `, with the ${sayPixels(s.layer.value!)} it has in Layers`}</Said>
          </li>
          {r?.season && (
            <li>
              <Button id="save-stack" disabled={hide} tip={hide ? 'Switched off while the exact location is hidden.' : 'The index on every date, as one GeoTIFF with a band for each. For your own work on the season in QGIS, R or Python.'} onClick={() => void save('-dates.tif', 'The file with all dates', makeSeasonStack)}>
                <Icon name="download" /> All dates
              </Button>
              <Said what="The file with all dates" saved={saved}>One band per date (GeoTIFF)</Said>
            </li>
          )}
          {r?.season && (
            <li>
              <Button id="save-season-curves" tip="The value of the whole area on every date, and of each place you clicked, as a table for a spreadsheet. It holds no positions." onClick={() => void save('-curves.csv', 'The curves', () => curvesFile(r.season!, LETTERS))}>
                <Icon name="download" /> Curves
              </Button>
              <Said what="The curves" saved={saved}>For a spreadsheet (CSV)</Said>
            </li>
          )}
          {r?.method === 'outline' && r.outlines && (
            <li>
              <Button id="save-outlines" disabled={hide || !r.outlines.list.length} tip={hide ? 'Switched off while the exact location is hidden.' : r.outlines.list.length ? 'Your traced features with their names, areas, lengths and widths, as GeoJSON.' : 'Trace a feature first.'} onClick={() => void save('-outlines.geojson', 'The outlines', featuresFile)}>
                <Icon name="download" /> Outlines
              </Button>
              <Said what="The outlines" saved={saved}>For QGIS and ArcGIS (GeoJSON)</Said>
            </li>
          )}
          {r?.shapes && (
            <li>
              <Button id="save-shapes" disabled={hide} tip={hide ? 'Switched off while the exact location is hidden.' : 'The shapes shown on the map as outlines, each with its area, length and width, as GeoJSON.'} onClick={() => void save('-shapes.geojson', 'The outlines', shapesFile)}>
                <Icon name="download" /> Outlines
              </Button>
              <Said what="The outlines" saved={saved}>For QGIS and ArcGIS (GeoJSON)</Said>
            </li>
          )}
          {r?.ranges && (
            <li class="whole-row">
              <PolygonFiles r={r} />
            </li>
          )}
          {r?.model && (
            <li>
              <Button id="save-model" tip="What was learned here, as one file (ONNX). Open it on another image, in Teach or in Group, or run it in QGIS or Python. It holds what the example pixels reflect, but no positions." onClick={() => void save('-model.onnx', 'The model', modelFile)}>
                <Icon name="download" /> {MODEL_NAME[r.model.method]}
              </Button>
              <Said what="The model" saved={saved}>For other images, QGIS and Python (ONNX)</Said>
            </li>
          )}
          {r?.model?.method === 'teach' && (
            <li>
              <Button id="save-table" tip="Every pixel that taught the map, with its class, bands and indices, as a table. Teach any other method with it in R, Python or a spreadsheet. It holds no positions." onClick={() => void save('-training.csv', 'The training table', trainingFile)}>
                <Icon name="download" /> Training table
              </Button>
              <Said what="The training table" saved={saved}>For R, Python or a spreadsheet (CSV)</Said>
            </li>
          )}
          {(r?.mixture || r?.method === 'material') && (
            <li>
              <Button id="save-spectra" tip="What each material reflects in every band, as a table. Open it in Unmix or Find material on another image, or in a spreadsheet, R or Python. It holds no positions." onClick={() => void save('-spectra.csv', 'The spectra', spectraFile)}>
                <Icon name="download" /> Spectra
              </Button>
              <Said what="The spectra" saved={saved}>To look for the same in other images (CSV)</Said>
            </li>
          )}
          <li>
            <Button id="save-bands" disabled={hide} tip={hide ? 'Switched off while the exact location is hidden.' : 'Every band of the open image or mosaic as a GeoTIFF, for your own work in QGIS or ArcGIS. You can also open it here again.'} onClick={() => void save('-bands.tif', 'The image file', makeBandsFile, fileStem(s.scene.value?.title))}>
              <Icon name="download" /> Image bands
            </Button>
            <Said what="The image file" saved={saved}>The image itself (GeoTIFF)</Said>
          </li>
          <li>
            <Button id="save-places" disabled={places === 0} tip={places ? (r?.method === 'alike' ? 'Your pins and the suggested places as points, each with its likeness and your Yes or No, as GeoJSON.' : 'Your pins and any suggested places, as GeoJSON.') : 'Drop a pin first, or ask “Where should I look first?” on a result.'} onClick={() => void save('-places.geojson', 'The places', placesFile)}>
              <Icon name="download" /> Places to check
            </Button>
            <Said what="The places" saved={saved}>{places ? `${places} place${places === 1 ? '' : 's'} (GeoJSON)` : 'None marked yet'}</Said>
          </li>
          <li>
            <Button id="save-recipe" tip="A small text file with the image, date, method and settings, so that you or a colleague can repeat the work or cite it." onClick={() => void save('-recipe.json', 'The recipe', recipe)}>
              <Icon name="download" /> Recipe
            </Button>
            <Said what="The recipe" saved={saved}>How it was made, for your notes</Said>
          </li>
        </ul>
        {r?.method === 'alike' && <AlikeFiles />}
        {r?.naming && r.outlines!.list.length > 0 && <NamedFiles count={r.outlines!.list.length} />}
        <div class="prompts">
          <WhichFile />
          <HideOrNot />
        </div>
        {failed && <p class="small" role="alert">That file could not be made. Try again, or save one of the others.</p>}
      </section>
    </>
  );
}

/** What a file is for, and once it is made, where it went. */
const Said = ({ what, saved, children }: { what: string; saved: string | null; children: ComponentChildren }) =>
  saved === what ? (
    <span class="small done" role="status">
      <Icon name="check" /> In your downloads folder
    </span>
  ) : (
    <span class="small muted">{children}</span>
  );

function HowToCheck() {
  return (
    <Prompt id="how-check" ask="How should I check a result?">
      <ul class="plain">
        <li>
          <strong>Look where you do not expect trouble.</strong> Checking only the promising places makes any map look good. <ToAccuracy /> draws places at random for you, and counts how often the map is right.
        </li>
        <li>
          <strong>Look for what it missed.</strong> Find a feature you already know and see whether the result shows it. If it does not, you know how much weight an empty area deserves.
        </li>
        <li>
          <strong>Explain it another way.</strong> For each find, name the dullest cause you can think of, such as a track, a field edge or a leaking pipe, and see whether the picture rules it out.
        </li>
        <li>
          <strong>Write it down.</strong> Drop a pin on each place you are sure or unsure about. The pins are saved with your notes.
        </li>
      </ul>
      <p>Drag the line on the map to put the picture and the result side by side.</p>
    </Prompt>
  );
}

function WhichFile() {
  return (
    <Prompt id="which-file" ask="Which files do I need?">
      <ul class="plain">
        <li>
          <strong>To show someone:</strong> the picture. It has a title, a key and a scale bar, and shows the layers as they lie on the map.
        </li>
        <li>
          <strong>To carry on in QGIS or ArcGIS:</strong> the map file. It holds the values themselves, so you can measure and combine them there.
        </li>
        <li>
          <strong>To work on the picture itself there:</strong> image bands. This is also how to keep a mosaic, since no archive holds it.
        </li>
        <li>
          <strong>To map another image in the same way:</strong> the trained model from Teach, the groups from Group, or the spectra from Unmix and Find material. Each method opens its own file again. The training table is for teaching a method in another program.
        </li>
        <li>
          <strong>To go and look:</strong> places to check. Phones and GPS apps that read GeoJSON can open it.
        </li>
        <li>
          <strong>To publish or repeat:</strong> always the recipe as well. It lists the scenes, bands, settings and figures, which is what a reviewer will ask for.
        </li>
      </ul>
    </Prompt>
  );
}

function HideOrNot() {
  return (
    <Prompt id="hide-or-not" ask="Should I hide the location?">
      <p>Hide it before sharing anything about a site that is not yet public or protected. Looters read reports too, and a coordinate cannot be taken back. Keep an exact copy for yourself, and for the authority that looks after the site.</p>
      <p>A picture can give a place away without any coordinates, through a river bend or a road junction. Look at it as a stranger would before you post it.</p>
    </Prompt>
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

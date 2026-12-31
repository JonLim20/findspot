import { useEffect, useRef, useState } from 'preact/hooks';
import { openPractice, pickFile, setArea } from '../../actions';
import { dropStudy } from '../../ownLayers';
import { AddFiles, OwnLayers } from '../OwnLayers';
import { sayKm } from '../../core/describe';
import { boxAround, boxSizeKm } from '../../core/geo';
import type { LngLat } from '../../core/types';
import { findPlaces, placeFromCoordinates, type Place } from '../../sources/places';
import { MANY_PIXELS, pixelsIn } from '../../sources/detail';
import * as s from '../../state';
import { flyTo, visibleBox } from '../MapView';
import { Button, Hint, Icon } from '../parts';
import { SlowLabel } from './Detail';

export function PlaceStep() {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      {s.prompts.value && (
        <p id="welcome">
          <strong>See what the eye cannot.</strong> Findspot is a powerful tool to get and analyse open{' '}
          <button type="button" class="term" data-tip="Pictures taken in several kinds of light at once. Some of them, such as near-infrared, are invisible to us and tell plants, soil and water apart.">
            multispectral
          </button>{' '}
          imagery, and to learn the principles of environmental remote sensing as you go.
        </p>
      )}
      <h1>Where do you want to look?</h1>
      <PlaceSearch />
      <div class="stack">
        <Button tip="Then press and drag across the map to mark the area you want to study." pressed={s.mapMode.value === 'draw'} onClick={() => (s.mapMode.value = s.mapMode.value === 'draw' ? 'none' : 'draw')}>
          <Icon name="box" /> Draw a box on the map
        </Button>
        <Button
          tip="Uses everything you can see on the map right now as your area."
          onClick={() => {
            const b = visibleBox();
            if (b) setArea(b, '');
          }}
        >
          <Icon name="view" /> Use what the map shows now
        </Button>
        <Button tip="Opens a GeoTIFF such as a PlanetScope, Maxar or drone image. It stays on your computer and is never uploaded." onClick={() => file.current?.click()}>
          <Icon name="file" /> Open my own image
        </Button>
        <input
          ref={file}
          id="own-image"
          type="file"
          accept=".tif,.tiff,.gtiff,image/tiff"
          hidden
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) void pickFile(f);
          }}
        />
        <AddFiles id="own-files">
          <Icon name="outline" /> Add points, lines or areas
          <span class="small muted">KML, GeoJSON, GPX, GeoPackage, shapefile</span>
        </AddFiles>
        <p class="small muted">You can also drop files anywhere on this page.</p>
      </div>
      {s.ownLayers.value.length > 0 && <OwnLayers />}
      <AreaSummary />
      <button type="button" class="practice" data-tip="Opens a small, cloud-free satellite image of Angkor so you can try every step without searching. About 5 MB." onClick={() => void openPractice()}>
        <img src={`${import.meta.env.BASE_URL}practice/angkor.jpg`} alt="" width="84" height="76" />
        <span>
          <strong>New to this? Practise on Angkor</strong>
          <span class="muted small">A ready-made image with temples, moats, forest and fields.</span>
        </span>
      </button>
    </>
  );
}

function PlaceSearch() {
  const [text, setText] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'chosen'>('idle');
  const control = useRef<AbortController | null>(null);

  const look = async (): Promise<void> => {
    control.current?.abort();
    if (text.trim().length < 2) return;
    const c = (control.current = new AbortController());
    setState('busy');
    try {
      setPlaces(await findPlaces(text.trim(), c.signal));
      setState('idle');
    } catch {
      if (!c.signal.aborted) setState('failed');
    }
  };
  const type = (value: string): void => {
    control.current?.abort();
    setText(value);
    setState('idle');
    const typed = placeFromCoordinates(value);
    setPlaces(typed && [typed]);
  };

  const choose = (p: Place): void => {
    setText(p.name);
    setPlaces(null);
    setState('chosen');
    const size = boxSizeKm(p.box);
    // A whole country is too much to analyse at once, and a single house too little.
    const box = size.width > 25 || size.height > 25 ? boxAround(p.centre, 12) : size.width < 2 && size.height < 2 ? boxAround(p.centre, 5) : p.box;
    setArea(box, p.name, null, p.centre);
    flyTo(box);
  };
  return (
    <form
      class="search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (places?.length) choose(places[0]);
        else void look();
      }}
    >
      <label for="place" class="visually-hidden">
        Place name or coordinates
      </label>
      <Icon name="search" />
      <input id="place" type="search" autocomplete="off" placeholder="A place, or 13.41, 103.87" value={text} data-tip={`Type a town, site or landmark, then press Enter. Latitude and longitude work too, in decimals or like 13°24'45"N 103°52'0"E, and Findspot reads those without asking anyone.`} onInput={(e) => type(e.currentTarget.value)} />
      {text.trim().length > 1 && !places && state !== 'chosen' && (
        <button type="submit" class="btn quiet" data-tip="Look this name up on OpenStreetMap. The service sees the name you typed.">
          {state === 'busy' ? 'Looking' : 'Search'}
        </button>
      )}
      {places && (
        <ul class="found">
          {places.length === 0 && <li class="muted pad">No place by that name. Try a nearby town, or type coordinates.</li>}
          {places.map((p) => (
            <li key={`${p.name}${p.centre}`}>
              <button type="button" data-tip="Go here and mark an area around it." onClick={() => choose(p)}>
                <strong>{p.name}</strong>
                <span class="muted small">{p.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {state === 'failed' && <p class="small muted pad">Place search is not answering. Try again in a minute, or move the map by hand and draw a box.</p>}
    </form>
  );
}

/** Kilometres. Below this a satellite picture has too few pixels to show much, and a method has little to compare. */
const SMALL = 2;
const WIDER = 8;

/** What the area is called, to change with a click. Files that are downloaded carry the name. */
function AreaName() {
  const [writing, setWriting] = useState(false);
  const name = s.placeName.value;
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (writing) field.current?.select();
  }, [writing]);
  if (!writing)
    return (
      <>
        <strong>{name || 'Your area'}</strong>{' '}
        <button type="button" id="name-area" class="link small" data-tip="The files you download carry this name. It is not sent anywhere." onClick={() => setWriting(true)}>
          {name ? 'Rename' : 'Give it a name'}
        </button>
      </>
    );
  return (
    <input
      ref={field}
      id="area-name"
      type="text"
      maxLength={60}
      aria-label="Name of this area"
      placeholder="Name of this area"
      data-tip="The files you download carry this name. It is not sent anywhere."
      defaultValue={name}
      onKeyDown={(e) => (e.key === 'Enter' ? e.currentTarget.blur() : e.key === 'Escape' && ((e.currentTarget.value = name), e.currentTarget.blur()))}
      onBlur={(e) => {
        s.placeName.value = e.currentTarget.value.trim();
        setWriting(false);
      }}
    />
  );
}

export function AreaSummary() {
  const a = s.area.value;
  if (!a) return <p class="muted small">Nothing chosen yet. An area of 5 to 15 km across is a good size to begin with.</p>;
  const size = boxSizeKm(a);
  const huge = size.width > 400 || size.height > 400;
  const shorter = Math.min(size.width, size.height);
  // An own image has the pixels it has, however small its area is.
  const small = shorter < SMALL && s.source.value?.type !== 'file';
  const across = Math.max(1, Math.round((shorter * 100) / (shorter < 0.2 ? 1 : 10)) * (shorter < 0.2 ? 1 : 10));
  const widen = (): void => {
    const middle: LngLat = [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2];
    const box = boxAround(middle, WIDER);
    setArea(box, s.placeName.value, null, s.foundPlace.value?.at ?? null);
    flyTo(box);
  };
  return (
    <div class="summary">
      <div>
        <AreaName />{' '}
        <span class="muted">
          {' '}
          {sayKm(size.width)} by {sayKm(size.height)}
        </span>{' '}
        <Hint tip="The outline on the map shows the area Findspot will read. Draw another box to change it." />
      </div>
      {s.studyArea.value && s.studyArea.value.areas.length > 0 && (
        <p class="small">
          The methods will stay inside its outline.{' '}
          <button type="button" class="link" data-tip="Drops the outline, so that the methods use everything in the box around it." onClick={dropStudy}>
            Use the whole box
          </button>
        </p>
      )}
      {small && (
        <p class="small" id="small-area">
          This is a small area. Its shorter side is only about {across} pixels in a picture from Sentinel-2, the finest free source for the whole world.{' '}
          {!s.studyArea.value && (
            <button type="button" id="widen" class="link" data-tip="Keeps the same middle and takes in the ground around it. Methods work better when they see what is usual there." onClick={widen}>
              Make it {WIDER} km wide
            </button>
          )}
        </p>
      )}
      {huge ? (
        <p class="small">This is a very large area. Pick something under 400 km across, or a single picture will not cover it.</p>
      ) : (
        // By the 10 m pixels of Sentinel-2, the finest source for the whole world.
        pixelsIn(a, 10) > MANY_PIXELS && (
          <p class="small" id="wide-area">
            <SlowLabel>Large area</SlowLabel> At full detail, a picture of it can take minutes to open. The next step says how much there is to download.
          </p>
        )
      )}
    </div>
  );
}

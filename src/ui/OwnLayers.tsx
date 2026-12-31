import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { sayContents } from '../core/vectors';
import { changeOwn, dropStudy, enclosing, openFiles, removeOwn, setStudy, studyFrom, whyNot, working } from '../ownLayers';
import { SAY_FORMATS, VECTOR_FILES } from '../sources/vectors';
import * as s from '../state';
import { FieldsRow } from './Fields';
import { flyTo } from './MapView';
import { Button, Icon, Toggle } from './parts';
import { isLearned, openLearned } from './steps/Saved';
import { Sample, VectorLook } from './VectorLook';

/** Opens files wherever they came from, and shows where they are. */
export async function openAndGo(files: File[]): Promise<void> {
  const learned = files.find(isLearned);
  if (learned && !s.busy.value) return openLearned(learned);
  const box = await openFiles(files);
  if (box) flyTo(box);
}

/** A button that chooses files, for those who would rather not drag them. */
export function AddFiles({ id, kind = 'plain', children }: { id: string; kind?: 'plain' | 'quiet'; children: ComponentChildren }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button kind={kind} tip={`Opens ${SAY_FORMATS} files, such as known sites, survey points or the outline of your study area. For a shapefile, choose its .shp, .dbf and .prj together, or a zip. Nothing is uploaded.`} disabled={s.busy.value !== null} onClick={() => file.current?.click()}>
        {children}
      </Button>
      <input
        ref={file}
        id={id}
        type="file"
        accept={VECTOR_FILES}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          void openAndGo(files);
        }}
      />
    </>
  );
}

/** The user's own points, lines and areas, the topmost first, and field boundaries below them. */
export function OwnLayers() {
  // One at a time, so that the list stays short.
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul class="own-layers">
      {[...s.ownLayers.value].reverse().map((l) => {
        const Kind = l.fields ? FieldsRow : Row;
        return <Kind key={l.id} l={l} open={open === l.id} onOpen={(yes) => setOpen(yes ? l.id : null)} />;
      })}
    </ul>
  );
}

/** Beyond this a menu is no way to find anything. */
const MOST_CHOICES = 500;

function Row({ l, open, onOpen }: { l: s.OwnLayer; open: boolean; onOpen: (yes: boolean) => void }) {
  const areas = enclosing(l);
  const now = s.studyArea.value?.layer === l.id ? s.studyArea.value : null;
  const [picked, setPicked] = useState<number | null>(null);
  const feature = now ? now.feature : picked;
  const study = studyFrom(l, feature !== null && l.features[feature] ? feature : null);
  const problem = now ? null : whyNot(study);
  const busy = s.busy.value !== null;
  return (
    <li class={l.shown ? '' : 'off'}>
      <button type="button" class="eye" aria-pressed={l.shown} aria-label={`Show ${l.name}`} data-tip={l.shown ? 'On the map. Click to take it off.' : 'Not on the map. Click to put it back.'} onClick={() => changeOwn(l.id, { shown: !l.shown })}>
        <Icon name={l.shown ? 'eye' : 'closed'} />
      </button>
      <button
        type="button"
        class="layer-name"
        aria-expanded={open}
        data-tip={open ? 'Close these settings.' : 'Go to it on the map, and change its colour, lines, fill, points or labels here. Rest the pointer on a shape on the map to see its name.'}
        onClick={() => {
          onOpen(!open);
          if (open) return;
          // Settings for something out of sight would seem to do nothing.
          if (!l.shown) changeOwn(l.id, { shown: true });
          flyTo(l.box);
        }}
      >
        <Sample l={l} />
        <span>
          <strong>{l.name}</strong>
          <span class="small muted">
            {l.format}, {sayContents(l.features)}
          </span>
        </span>
        <Icon name={open ? 'up' : 'down'} />
      </button>
      <button type="button" class="gone" aria-label={`Remove ${l.name}`} data-tip="Take it off the map and off this list. Your file is not touched." onClick={() => removeOwn(l.id)}>
        ×
      </button>
      {open && <VectorLook l={l} />}
      {/* Points and lines can only say where to look for an image, and here one is open already. */}
      {(areas.length > 0 || !working()) && (
        <div class="as-area">
          {areas.length > 1 && (
            <select
              class="slim"
              aria-label={`Which part of ${l.name}`}
              data-tip="Which area to use: one of them, or all together."
              disabled={busy}
              value={feature ?? 'all'}
              onChange={(e) => {
                const next = e.currentTarget.value === 'all' ? null : Number(e.currentTarget.value);
                setPicked(next);
                const other = studyFrom(l, next);
                if (now && !whyNot(other)) go(other);
              }}
            >
              <option value="all">All {areas.length.toLocaleString('en-GB')} areas</option>
              {areas.slice(0, MOST_CHOICES).map((a) => (
                <option key={a.index} value={a.index}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            class={`btn small ${now ? 'on' : ''}`}
            aria-pressed={now !== null}
            aria-disabled={busy || problem !== null || undefined}
            data-tip={now ? 'This is your study area. Click to drop its outline and keep the box around it.' : (problem ?? (study.areas.length ? 'Findspot then looks for images here, and the methods stay inside the outline. You can switch that off for each method.' : 'Findspot then looks for images of the box around these. To keep the methods inside an outline, use a file with areas.'))}
            onClick={() => {
              if (busy || problem) return;
              if (now) dropStudy();
              else go(study);
            }}
          >
            {now && <Icon name="check" />}
            {now ? 'Your study area' : 'Use as study area'}
          </button>
        </div>
      )}
      {l.notes.map((n) => (
        <p key={n} class="small muted">
          {n}
        </p>
      ))}
    </li>
  );
}

function go(study: s.StudyArea): void {
  setStudy(study);
  flyTo(study.box);
}

/** Whether a method looks only inside the study area. It stands with each method, because it changes what the method finds. */
export function StayInside() {
  const study = s.studyArea.value;
  const fit = s.studyFit.value;
  if (!study || !fit) return null;
  if (!fit.enough) return <p class="small muted">“{study.name}” covers only {fit.inside === 1 ? 'one pixel' : `${fit.inside} pixels`} of this image, which is too few to analyse alone. The methods use the whole picture.</p>;
  return <Toggle id="stay-inside" label={`Only inside “${study.name}”`} tip="Leaves out everything outside your study area, so that the ground around it does not sway the result. Switch it off to use the whole picture." on={s.stayInside.value} onChange={(v) => !s.busy.value && (s.stayInside.value = v)} />;
}

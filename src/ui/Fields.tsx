import { CERTAINTY, SIZE } from '../core/fields';
import { boxSizeKm } from '../core/geo';
import { chooseFieldYear, fetchFields, fieldsLayer, fieldYear, readFieldsAround } from '../fields';
import { changeOwn, dropStudy, removeOwn, setStudy, studyFrom, working } from '../ownLayers';
import { citeFields, FIELDS_CREDIT, FIELD_YEARS } from '../sources/fields';
import * as s from '../state';
import { flyTo, visibleBox } from './MapView';
import { Papers } from './Papers';
import { Icon, More, Prompt } from './parts';
import { Sample, VectorLook } from './VectorLook';

/** Field boundaries in Layers: what is shown, for which year, who traced them, and how far they can be trusted. */

export const FIELDS_TIP = 'Shows the edges of farm fields, which a model traced from a year of Sentinel-2 pictures. Good for telling modern edges from old ones, and for keeping a method to farmland. Findspot asks a public archive for the fields of this area. Your image is not sent anywhere.';

export function FieldsRow({ l, open, onOpen }: { l: s.OwnLayer; open: boolean; onOpen: (yes: boolean) => void }) {
  return (
    <li id="fields" class={l.shown ? '' : 'off'}>
      <button type="button" class="eye" aria-pressed={l.shown} aria-label={`Show ${l.name}`} data-tip={l.shown ? 'On the map. Click to take it off.' : 'Not on the map. Click to put it back.'} onClick={() => changeOwn(l.id, { shown: !l.shown })}>
        <Icon name={l.shown ? 'eye' : 'closed'} />
      </button>
      <button
        type="button"
        class="layer-name"
        aria-expanded={open}
        data-tip={open ? 'Close these settings.' : 'Go to them on the map, and change their colour, lines or fill here, or write their size on them. Rest the pointer on a field on the map to see how large it is.'}
        onClick={() => {
          onOpen(!open);
          if (open) return;
          if (!l.shown) changeOwn(l.id, { shown: true });
          flyTo(l.box);
        }}
      >
        <Sample l={l} />
        <span>
          <strong>{l.name}</strong>
          <span class="small muted" id="fields-state">
            {saysNow(l)}
          </span>
        </span>
        <Icon name={open ? 'up' : 'down'} />
      </button>
      <button type="button" class="gone" aria-label={`Remove ${l.name}`} data-tip="Take them off the map and off this list. You can add them again at any time." onClick={() => removeOwn(l.id)}>
        ×
      </button>
      {open && l.features.length > 0 && <VectorLook l={l} />}
      <About l={l} />
    </li>
  );
}

/** How far it is, or how many there are. */
function saysNow(l: s.OwnLayer): string {
  const wait = s.fieldsWait.value;
  if (wait && 'progress' in wait) return `Reading the fields, ${Math.round(wait.progress * 100)}%`;
  if (wait) return 'Not read';
  const n = l.features.length;
  return !l.fields!.read ? '' : n ? `${n.toLocaleString('en-GB')} ${n === 1 ? 'field' : 'fields'}, traced by a model` : 'None here';
}

function About({ l }: { l: s.OwnLayer }) {
  const wait = s.fieldsWait.value;
  const { read } = l.fields!;
  const year = fieldYear.value;
  const own = Number(s.scene.value?.date?.slice(0, 4) ?? NaN);
  const study = s.studyArea.value?.layer === l.id;
  const busy = s.busy.value !== null;
  const km = read?.part && boxSizeKm(read.part);
  return (
    <>
      <div class="as-area">
        <label class="row small" for="field-year">
          Fields of
          <select id="field-year" class="slim" value={year} data-tip="The year of your image is usually right. Each year was traced by itself, so do not take a difference between two years for a change on the ground." onChange={(e) => chooseFieldYear(Number(e.currentTarget.value))}>
            {FIELD_YEARS.map((y) => (
              <option key={y} value={y}>
                {y}
                {y === own ? ', as your image' : ''}
              </option>
            ))}
          </select>
        </label>
        {l.features.length > 0 && working() && (
          <button
            type="button"
            id="only-fields"
            class={`btn small ${study ? 'on' : ''}`}
            aria-pressed={study}
            aria-disabled={busy || undefined}
            data-tip={study ? 'The methods stay inside the fields. Click to let them use the whole picture again.' : 'The methods then look only at ground inside a field, so that woods, towns and water do not sway the result. You can switch that off for each method.'}
            onClick={() => {
              if (busy) return;
              if (study) dropStudy();
              else setStudy(studyFrom(l, null));
            }}
          >
            {study && <Icon name="check" />}
            {study ? 'Your study area' : 'Use as study area'}
          </button>
        )}
      </div>
      {wait && 'failed' in wait && (
        <p class="small" role="alert">
          {wait.failed}{' '}
          <button type="button" class="link" data-tip="Asks the archive of field boundaries once more." onClick={() => void fetchFields()}>
            Try again
          </button>
        </p>
      )}
      {!wait && read && !l.features.length && <p>The model traced no fields here in {read.year}. That does not prove that there were none, so try another year too.</p>}
      {Number.isFinite(own) && own !== year && <p>Your image is from {own}. Fields may have been joined, split or moved since.</p>}
      {km && !wait && (
        <p id="fields-part">
          Your image is large, so these are the fields of {Math.round(km.width)} by {Math.round(km.height)} km of it. Those at the edge of that part can be cut off.{' '}
          <button
            type="button"
            class="link"
            data-tip="Move the map to the place you want first. The fields around its middle are then read instead."
            onClick={() => {
              const b = visibleBox();
              if (b) readFieldsAround([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
            }}
          >
            Read them around the middle of the map
          </button>
        </p>
      )}
      <Source year={read?.year ?? year} />
    </>
  );
}

const Away = ({ to, tip, children }: { to: string; tip: string; children: string }) => (
  <a href={to} target="_blank" rel="noreferrer" data-tip={`${tip} Opens in a new tab.`}>
    {children}
  </a>
);

/** Who made the boundaries, and how. It is part of the layer and not a question, because the questions can be switched off. */
function Source({ year }: { year: number }) {
  return (
    <div class="about-fields">
      <p class="muted">
        Source:{' '}
        <Away to={FIELDS_CREDIT.url} tip="The page of this data, with who made it and how to download it.">
          Fields of The World, 2nd edition
        </Away>
        , with Taylor Geospatial. Traced by a model, not surveyed.
      </p>
      <More title="How these fields were traced" tip="The pictures and the model behind them, what they leave out, and how to cite them.">
        <p>
          <strong>The pictures.</strong> Sentinel-2, with pixels of 10 m. For each quarter of {year}, many dates were joined into one picture without cloud. The model looked at all four, in red, green, blue and near-infrared light, because fields next to each other often differ in one season and look alike in another.
        </p>
        <p>
          <strong>The model.</strong> A deep learning model of the project Fields of The World gave every 2.5 m of ground two chances: that it lies inside a field, and that it lies on a border. Ground inside the same borders became one field. The examples that the project has published for such models are from 24 countries in Europe, Africa, Asia and South America.
        </p>
        <p>
          <strong>What was left out.</strong> Pieces under 0.09 ha or over 500 ha, and pieces that three maps of cropland hardly show as cropland at all.
        </p>
        <p>
          <strong>Certainty</strong> is the average chance of lying inside a field, over the whole field. It is good for ranking fields. A certainty of 80 does not mean that 80 out of 100 such fields are real. Its makers never measured that.
        </p>
        <p>
          <strong>How right it is.</strong> This second edition has not been checked against the ground. The first one was, for 2024, with the field registers of three countries. Of the ground that it called field, 90% was field in Austria, 87% in Latvia and 65% in Finland. That test did not ask whether the borders between fields were right.
        </p>
        <p>
          <strong>Look out for</strong> narrow strips and small plots that were joined into one, and for fields that are missing. In our own look at six places, large fields in England and Italy followed the picture well, and strips in the Khabur valley in Syria ran together. A field here says nothing about who owns the land.
        </p>
        <p>
          <strong>Do not compare years.</strong> Each one was traced by itself. Around Angkor we counted 6,397 fields in 2020 and 1,458 in 2024, and the ground is unlikely to have changed that much. 2017 was made in an older way, and the pictures of 2017 to 2019 have gaps.
        </p>
        <p>
          <strong>What Findspot does.</strong> It reads the part under your image from the copy on Source Cooperative, joins fields that lie across two map tiles, and leaves out corners that move an edge by less than 2 m. It adds no fields and takes none away.
        </p>
        <p>
          <strong>To cite the data:</strong> {citeFields(year)}. Free to use with this credit, under{' '}
          <Away to="https://creativecommons.org/licenses/by/4.0/" tip="What this licence allows.">
            CC BY 4.0
          </Away>
          .
        </p>
        <Papers list={[{ id: 'firstFields', on: 'how the first edition of this map was made and checked' }, { id: 'kerner', on: 'the examples behind such models, and how well models do' }]} />
      </More>
    </div>
  );
}

/** What a specialist would use them for. */
export function ReadFields() {
  if (!fieldsLayer.value?.features.length) return null;
  return (
    <div class="prompts">
      <Prompt id="read-fields" ask="What can field boundaries tell me?">
        <ul class="plain">
          <li>
            <strong>Which edges are modern.</strong> If something that a method lights up runs along a field’s border, it is most likely the border.
          </li>
          <li>
            <strong>Where crop marks can show.</strong> Each field has its own crop, sown and cut on its own days. Compare ground within one field, and not across its border.
          </li>
          <li>
            <strong>What fields bend around.</strong> A border that curves for no clear reason can follow something older, such as a bank or a ditch. Near Aquileia in Italy, parts of the land still show the grid that Roman surveyors laid out. It is a lead to check, not a find.
          </li>
          <li>
            <strong>How the land is divided.</strong> Click the name of the layer and choose “{SIZE}” under Labels. “{CERTAINTY}” shows which fields to doubt.
          </li>
        </ul>
        <Papers list={[{ id: 'traviglia', on: 'finding the lines of Roman land division in today’s landscape' }]} />
      </Prompt>
    </div>
  );
}

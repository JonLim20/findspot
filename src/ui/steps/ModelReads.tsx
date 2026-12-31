import { batch } from '@preact/signals';
import { couldRead, inSentence, leftOut, notYet, readInstead, readOver, sayRead } from '../../asShown';
import { isOn, layerName, moveLayer } from '../../layers';
import { addRelief } from '../../relief';
import * as s from '../../state';
import { Papers } from '../Papers';
import { Button, Hint, Options, Prompt, type Option } from '../parts';

/** What a model that looks at the map gets to see, and which picture suits it. */

export function ModelReads() {
  const over = readOver();
  const other = couldRead();
  const late = notYet();
  const out = leftOut();
  const wait = s.reliefWait.value;
  const failed = wait && 'failed' in wait;
  return (
    <div class="reads" id="reads">
      <p>
        The model reads: <strong>{sayRead()}</strong> <Hint tip="The model gets the map just as you see it: the picture, with any index, PCA, slope map or hillshade that is switched on in Layers. What is drawn on it is left out, such as outlines, places and classes." />
      </p>
      {late.length > 0 && (
        <p class="small muted" role="status">
          {failed && late.some((l) => l.kind === 'relief') ? `The ${inSentence(layerName(late[0]))} could not be read, so the model does without it.` : `The ${inSentence(layerName(late[0]))} is still being read. Wait for it, or the model will do without it.`}
        </p>
      )}
      {out.length > 0 && <p class="small muted">{layerName(out[0])} is left out. It is an answer drawn on the ground, not a picture of it.</p>}
      {over.length > 0 ? (
        <Button id="read-picture" kind="quiet" tip="Takes the results and views off the map. The model then gets the picture with the view chosen above the map. They stay in Layers." onClick={() => readInstead(null)}>
          Read the picture alone
        </Button>
      ) : (
        other && (
          <Button id="read-other" kind="quiet" tip="Puts this layer on the map, and the model then gets what you see there." onClick={() => readInstead(other.id)}>
            Read {inSentence(layerName(other))} instead
          </Button>
        )
      )}
    </div>
  );
}

/** Lays a slope map over the picture, or brings back the one that is there. */
function withSlope(): void {
  const there = s.layers.value.find((l) => l.kind === 'relief' && l.shows === 'slope');
  if (there) return s.changeLayer(there.id, { shown: !there.shown });
  batch(() => {
    addRelief('slope');
    // Under what was traced or found, so that it does not darken the lines.
    const made = s.layers.value[0];
    const marks = s.layers.value.findLastIndex((l) => s.isResult(l) && l.result.outlines && isOn(l));
    if (marks > 0) moveLayer(made.id, marks);
  });
}

type Looks = 'outline' | 'alike' | 'named';

const WHY: Record<Looks, Record<string, string>> = {
  outline: {
    natural: 'The model learned from ordinary photos, so this is the usual start.',
    plants: 'Often better for moats and for marks in crops, because water turns dark and plants turn bright.',
    soil: 'For bare ground, where natural colour looks the same all over.',
    farm: 'For damp ground and field edges.',
    shade: 'For banks, mounds and terraces.',
    radar: 'Where cloud or trees hide the ground. Radar speckle makes ragged edges.',
    ndvi: 'For marks that are only a difference in plant health.',
    ndwi: 'For open water, which stands out from everything else.',
  },
  alike: {
    natural: 'The model learned from ordinary photos, so this is the usual start.',
    plants: 'When your example stands out by its plants or by water. In our tests it did about as well as natural colour.',
    shade: 'For banks, mounds and terraces.',
    radar: 'Where cloud or trees hide the ground.',
  },
  named: {
    natural: 'The model learned its words from ordinary photos, so this is the usual start, and the best one for a word.',
    plants: 'With a boxed example that stands out by its plants or by water.',
    shade: 'With a boxed example of a bank, mound or terrace.',
    radar: 'With a boxed example, where cloud or trees hide the ground.',
  },
};

/** The slope map helps with what stands up from the ground, and only as far as the heights are fine enough. */
const SLOPE: Record<Looks, string> = {
  outline: 'For what stands up or is cut into the ground. In our tests one box around a hillfort then gave a fit of 77% instead of 69%, and around a mound 71% instead of 62%. Moats and other flat places lost a little, 84% instead of 86%.',
  alike: 'For what stands up from the ground, where the heights are finer than what you look for. Among the mounds at Moundville the first 24 places then held 11 right ones instead of 8. With heights 30 m apart it did not help.',
  named: 'For what stands up from the ground. It helped Outline and Find alike in our tests. It has not been tried with this method.',
};

const CHOOSE: Record<Looks, string> = {
  outline: 'If you can hardly see the edge, neither can the model, so choose the picture in which it is clearest to you.',
  alike: 'So choose the picture in which your example is clearest to you.',
  named: 'So choose the picture in which the things you are after are clearest to you.',
};

export function WhichPicture({ id }: { id: Looks }) {
  const now = s.view.value;
  const why = WHY[id];
  const over = readOver();
  const slope = s.layers.value.some((l) => l.kind === 'relief' && l.shows === 'slope' && l.shown);
  const other = over[0] ?? couldRead();
  const items: Option[] = [
    ...s.views.value.filter((v) => why[v.id]).map((v) => ({ label: v.name, why: why[v.id], pick: () => (readInstead(null), void (s.viewId.value = v.id)), on: !over.length && now?.id === v.id })),
    ...(s.scene.value!.kind === 'elevation' ? [] : [{ label: 'A slope map over the picture', why: SLOPE[id], pick: withSlope, on: slope }]),
    ...(other ? [{ label: layerName(other), why: 'From Layers. A PCA or an index can bring out an edge that natural colour hides. On average a PCA did no better in our tests: it helped at one place and harmed at the next.', pick: () => readInstead(over.length ? null : other.id), on: over.length > 0 }] : []),
  ];
  return (
    <Prompt id="which-view" ask="Which picture should the model read?">
      <p>
        The model gets the map just as you see it, without anything drawn on it. {CHOOSE[id]} You can change it at any time, above the map and in Layers.
      </p>
      <Options items={items} />
      {id === 'outline' && <p>In our tests no single picture was best everywhere. Tracing a feature on two or three of them and keeping the best outline gained more than any one of them did. After two corrections by click, the choice mattered little.</p>}
      <Papers
        list={
          id === 'outline'
            ? [{ id: 'jiSam', on: 'where such a model does well, and where it does not' }, { id: 'landauer', on: 'the same kind of model on hillshades of 1,136 hillforts, about 60% of them outlined correctly' }, { id: 'lauricella', on: 'pits of looters that showed best in one component of a PCA' }]
            : [{ id: 'corley', on: 'how models that learned from ordinary photos do on satellite images' }, { id: 'somrak', on: 'which pictures of the relief a model learns ancient buildings from best' }]
        }
      />
    </Prompt>
  );
}

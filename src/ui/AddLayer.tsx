import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { addComponent, analysed } from '../actions';
import { countFor } from '../core/library';
import { finely } from '../core/patterns';
import type { Scene } from '../core/types';
import { bandView, lower, type View } from '../core/views';
import { addView, buildsOn, isFull, isOn, isTrial, keepLayer, keptView, layerName, MOST_LAYERS, RELIEF_NAMES, showPicture, TREES_NAME } from '../layers';
import { addFields, fieldsLayer, FIELDS_NAME } from '../fields';
import { addRelief } from '../relief';
import * as s from '../state';
import { addTrees } from '../trees';
import { FIELDS_TIP } from './Fields';
import { openLibrary } from './Library';
import { AddFiles } from './OwnLayers';
import { Button, Hint, Icon } from './parts';
import { SHOWS } from './bandNames';

/** Every way to put something into Layers. */

export const FULL = `There are ${MOST_LAYERS} layers already, which is as many as fit. Remove one first.`;

export interface ViewShelf {
  id: 'bands' | 'colours' | 'scores';
  title: string;
  tip: string;
  views: View[];
}

/** The views that a layer can show, with every band by itself. */
export function viewShelves(scene: Scene): ViewShelf[] {
  const bands = scene.bands.filter((b) => b.key !== 'shade').map((b) => bandView(scene, b.key));
  const single = (v: View): boolean => !v.measure && v.bands.length === 1 && v.bands[0] !== 'shade';
  const of = (...groups: View['group'][]): View[] => s.views.value.filter((v) => groups.includes(v.group) && !single(v));
  return [
    { id: 'bands' as const, title: 'One band', tip: 'The picture in a single kind of light, or a single measurement, from dark to bright.', views: bands },
    { id: 'colours' as const, title: 'Colour pictures', tip: 'Two or three bands together, each in a colour of its own.', views: of('colour', 'more', 'mix', 'dates') },
    { id: 'scores' as const, title: 'Indices', tip: 'Several bands turned into one score for each place. Highlight has more of them, with a key and a map file to download.', views: of('score', 'catalogue', 'own', 'index') },
  ].filter((x) => x.views.length);
}

/** Stands at the top of Layers. What the user picks lies over everything else, and the picture stays as it is. */
export function AddLayer() {
  const [open, setOpen] = useState(false);
  const scene = s.scene.value;
  if (!scene) return null;
  const full = isFull();
  const late = s.step.value === 'analyse' || s.step.value === 'save';
  const pca = late ? analysed()?.pca : null;
  const ground = missingRelief();
  const box = useRef<HTMLDivElement>(null);
  const add = (run: () => void) => (): void => {
    run();
    setOpen(false);
    // The new layer lies on top, and what was clicked can stand far down the list.
    box.current?.closest('.layers-window')?.scrollTo(0, 0);
  };
  return (
    <div class="add-layer" ref={box}>
      <Button id="add-layer" pressed={open} disabled={full} tip={full ? FULL : 'Lay something else over what is on the map: one band, another view, an index, a hillshade, a slope map, tree heights or field boundaries. What you have stays below it.'} onClick={() => setOpen(!open)}>
        <Icon name="plus" /> Add a layer
      </Button>
      {open && !full && (
        <div class="shelves">
          {viewShelves(scene).map((x) => (
            <Shelf key={x.id} title={x.title} tip={x.tip}>
              {x.views.map((v) => (
                <button type="button" key={v.id} data-tip={sayView(scene, v)} onClick={add(() => addView(s.styledView(v)))}>
                  {v.name}
                </button>
              ))}
              {x.id === 'scores' && countFor(scene) > 0 && (
                <button type="button" id="more-layers" data-tip="Opens every published index that this image can make, to search and to sort, in the panel." onClick={add(() => openLibrary('layer'))}>
                  Find another…
                </button>
              )}
            </Shelf>
          ))}
          {pca && (
            <Shelf title="Strongest patterns" tip="The components of the analysis you ran in Highlight. A higher share means that more of the differences in the image are in it.">
              {pca.explained.map((share, i) => (
                <button type="button" key={i} data-tip={`Component ${i + 1} by itself. It holds ${finely(share)} of all the differences in the image.`} onClick={add(() => addComponent(i + 1))}>
                  {i + 1}
                </button>
              ))}
              {pca.explained.length > 1 && (
                <button type="button" data-tip="The first components together, in colour." onClick={add(() => addComponent('mix'))}>
                  {pca.explained.length > 2 ? 'First three in colour' : 'Both in colour'}
                </button>
              )}
            </Shelf>
          )}
          {(ground.length > 0 || !hasTrees() || !fieldsLayer.value) && (
            <Shelf title="The ground" tip="The lie of the land, and the trees and fields on it, from open maps of the whole world.">
              {ground.map((shows) => (
                <button type="button" key={shows} id={`add-${shows}`} data-tip={sayRelief(shows)} onClick={add(() => addRelief(shows))}>
                  {RELIEF_NAMES[shows]}
                </button>
              ))}
              {!hasTrees() && (
                <button type="button" id="add-trees" data-tip={TREES_TIP} onClick={add(addTrees)}>
                  {TREES_NAME}
                </button>
              )}
              {!fieldsLayer.value && (
                <button type="button" id="add-fields" data-tip={FIELDS_TIP} onClick={add(addFields)}>
                  {FIELDS_NAME}
                </button>
              )}
            </Shelf>
          )}
          <Shelf title="My own file" tip="Known sites, survey points or outlines, over the map at every step. The file stays on your computer.">
            <AddFiles id="layer-files" kind="quiet">
              Points, lines or areas…
            </AddFiles>
          </Shelf>
        </div>
      )}
    </div>
  );
}

function Shelf({ title, tip, children }: { title: string; tip: string; children: ComponentChildren }) {
  return (
    <div class="shelf" role="group" aria-label={title}>
      <span class="small muted">
        {title} <Hint tip={tip} />
      </span>
      <div class="chips">{children}</div>
    </div>
  );
}

function sayView(scene: Scene, v: View): string {
  const shows = v.bands.length === 1 && scene.kind !== 'elevation' ? SHOWS[v.bands[0]] : undefined;
  return shows ? `Only ${lower(v.name)}. ${shows}.` : v.tip;
}

type Relief = s.ReliefLayer['shows'];
const RELIEF_TIPS: Record<Relief, string> = {
  hillshade: 'Shows hills, banks and hollows in light and shade, from open heights of the whole world.',
  slope: 'Shows how steep the ground is, in degrees, from open heights of the whole world. Edges of banks and terraces stand out whichever way they run.',
};
const sayRelief = (shows: Relief): string => `${RELIEF_TIPS[shows]} Findspot asks a public archive for the heights of this area. Your image is not sent anywhere.`;
const missingRelief = (): Relief[] => (['hillshade', 'slope'] as const).filter((shows) => !s.layers.value.some((l) => l.kind === 'relief' && l.shows === shows));

const TREES_TIP = 'Shows how tall the trees are, from the open Canopy Height Maps of Meta and the World Resources Institute, which a model made from sharp satellite pictures. Good for telling woods from banks, and for finding gaps in forest. Findspot asks a public archive for the trees of this area. Your image is not sent anywhere.';
const hasTrees = (): boolean => s.layers.value.some((l) => l.kind === 'trees');

/** The way to a hillshade, a slope map, tree heights and field boundaries from the Look step, until all of them are there. */
export function AddRelief() {
  const missing = missingRelief();
  if (!s.scene.value || (!missing.length && hasTrees() && fieldsLayer.value)) return null;
  const full = isFull();
  return (
    <div class="add-relief">
      {missing.map((shows) => (
        <Button key={shows} kind="quiet" id={`look-${shows}`} disabled={full} tip={full ? FULL : sayRelief(shows)} onClick={() => addRelief(shows)}>
          <Icon name="plus" /> Add a {RELIEF_NAMES[shows].toLowerCase()}
        </Button>
      ))}
      {!hasTrees() && (
        <Button kind="quiet" id="look-trees" disabled={full} tip={full ? FULL : TREES_TIP} onClick={addTrees}>
          <Icon name="plus" /> Add {TREES_NAME.toLowerCase()}
        </Button>
      )}
      {!fieldsLayer.value && (
        <Button kind="quiet" id="look-fields" tip={FIELDS_TIP} onClick={addFields}>
          <Icon name="plus" /> Add {FIELDS_NAME.toLowerCase()}
        </Button>
      )}
    </div>
  );
}

/** Says that something is in Layers, and leads there. */
function Kept({ grows = false }: { grows?: boolean }) {
  return (
    <button type="button" id="kept" class="btn in-layers" data-tip={grows ? 'It is in Layers, so you can look at it again at any time. A new run brings it up to date. To keep both, copy it there first. Click to see the list.' : 'It is in Layers, so you can look at it again at any time. Click to see the list.'} onClick={() => (s.layersOpen.value = true)}>
      <Icon name="check" /> Kept in Layers
    </button>
  );
}

/** On a result: keeps it, or says that it is kept. */
export function KeepResult() {
  const l = s.layer.value;
  if (!l) return null;
  if (!isTrial(l)) return <Kept grows={buildsOn(l.result) && !l.copy} />;
  const full = isFull();
  return (
    <Button kind="main" id="keep" disabled={full} tip={full ? FULL : 'Puts this in Layers as it looks now. It stays like that whatever you try next.'} onClick={() => keepLayer(l.id)}>
      Keep in Layers
    </Button>
  );
}

/** The same for the view that the Look step shows. */
export function KeepView() {
  const v = s.view.value;
  if (!v) return null;
  if (keptView(v)) return <Kept />;
  const full = isFull();
  return (
    <div class="keep-view">
      <Button id="keep" disabled={full} tip={full ? FULL : 'Puts this view in Layers as it looks now. You can then choose another view, and compare or blend the two.'} onClick={() => addView(v)}>
        <Icon name="layers" /> Keep in Layers
      </Button>
      {s.prompts.value && <p class="small muted">Keep a view to come back to it, or to lay it over another one.</p>}
    </div>
  );
}

/** On the Look step: says why the map does not show the view that the panel is about. */
export function Covered() {
  const v = s.view.value;
  const top = s.split.value ? undefined : s.layers.value.find((l) => s.covers(l) && isOn(l));
  if (!v || !top || top === keptView(v)) return null;
  return (
    <p id="covered" class="note">
      {layerName(top)}, from Layers, lies over this view.{' '}
      <button type="button" class="link" data-tip="Takes what covers the picture off the map. It stays in Layers." onClick={showPicture}>
        Show {lower(v.name)}
      </button>
    </p>
  );
}

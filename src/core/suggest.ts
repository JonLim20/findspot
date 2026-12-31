import type { MethodId, Scene } from './types';
import { MEASURES, measureProblem } from './measures';

export type GoalId = 'unsure' | 'faint' | 'form' | 'odd' | 'more' | 'same' | 'edge' | 'kinds' | 'landcover' | 'amounts' | 'change' | 'water' | 'ground';

export interface Goal {
  id: GoalId;
  label: string;
  tip: string;
}

export const GOALS: Goal[] = [
  { id: 'faint', label: 'Faint or buried features', tip: 'Crop marks, old walls, ditches and other traces that are hard to see in a normal picture.' },
  { id: 'form', label: 'Enclosures and regular shapes', tip: 'Moats, ponds, walls, fields and anything else with a clear form.' },
  { id: 'odd', label: 'Something that does not belong', tip: 'Anything that differs from the ground around it, when you do not know beforehand what it will be.' },
  { id: 'more', label: 'More places like one I know', tip: 'Other mounds, ponds or enclosures that look like one you have already found.' },
  { id: 'same', label: 'Where else a soil or stone lies', tip: 'The same soil, stone or kind of plant elsewhere in the image, even thinly spread.' },
  { id: 'edge', label: 'The exact edge of something', tip: 'An outline of something you can already see, to measure it or take it to QGIS.' },
  { id: 'kinds', label: 'Kinds of ground', tip: 'A quick sort of the area without knowing it beforehand.' },
  { id: 'landcover', label: 'A land cover map', tip: 'A map of classes you choose, such as forest, fields and water.' },
  { id: 'amounts', label: 'How much of each thing there is', tip: 'Shares, such as 30% plants and 70% bare soil, where a land cover map gives each place one name.' },
  { id: 'change', label: 'Changes over time', tip: 'Differences between two dates.' },
  { id: 'water', label: 'Water and damp ground', tip: 'Rivers, moats, ponds, floods and moist soil.' },
  { id: 'ground', label: 'Bare or disturbed ground', tip: 'Digging, ploughing, clearance, fire and erosion.' },
];

/**
 * A suggestion never hides or blocks a method. It adds a sentence to each one, and marks one or two as
 * good places to start.
 */
export interface Suggestion {
  method: MethodId;
  /** True for the one or two methods worth trying first. */
  start: boolean;
  reason: string;
}

type SceneFacts = Pick<Scene, 'bands' | 'units' | 'kind' | 'nativeRes'>;

/**
 * Whether the strongest patterns (PCA) are the place to begin. For heights they are not: height, slope and relief all
 * come from the same numbers, so mixing them again says nothing new.
 */
export const pcaFirst = (scene: SceneFacts): boolean => scene.kind !== 'elevation' && scene.bands.filter((b) => b.key !== 'shade').length > 1;

export function suggestMethods(goal: GoalId, scene: SceneFacts): Suggestion[] {
  const start: Partial<Record<MethodId, string>> = {};
  const best = bestMeasure(goal, scene)?.name ?? 'A single index';
  /** Highlight comes first whatever the question is. What it can do for this one goes behind that. */
  const highlight = (then: string): string => `${pcaFirst(scene) ? 'Begin with the strongest patterns (PCA). They show what differs most in your image, before you decide what to look for.' : `Begin with ${best.toLowerCase()}. It is quick, and needs nothing from you.`} ${then}`.trim();
  const directly = (what: string): string => highlight(pcaFirst(scene) ? `${best} then picks out ${what} directly.` : '');
  start.highlight = highlight('');
  const also: Record<MethodId, string> = {
    highlight: '',
    threshold: 'Cuts one index, band or slope map at values you choose, and counts and measures every patch as a polygon.',
    group: 'A fast overview, with nothing to prepare.',
    teach: 'Takes a few minutes of clicking examples, and gives you classes you named yourself.',
    compare: 'Worth trying once you have a second date in mind.',
    season: 'Reads many dates of this place, so it takes a few minutes of downloading and shows what no single date can.',
    shapes: 'Picks out whole features by their form, with nothing to prepare.',
    outline: 'For something you can already see. It traces the edge so that you can measure it and take it to QGIS.',
    alike: 'For when you have found one and want to know where the others are.',
    named: 'For computers with a graphics card. You type a word or box an example, and every match gets an outline.',
    unusual: 'A short list of places that do not match the ground around them, with nothing to prepare.',
    material: 'Follows one soil, stone or plant across the image, from a few clicks on it.',
    unmix: 'Says how much of each pixel is soil, plants or water, where Group and Teach give it one name.',
  };
  switch (goal) {
    case 'faint':
      start.highlight = highlight('Faint traces often show up as small differences in plants or soil.');
      also.compare = 'Marks can appear in one season and vanish in another, so a second date may help.';
      start.season = 'Marks in crops may show for only a few weeks. It follows every place through the year and picks out those that stood out for a while.';
      also.group = 'Can separate slightly different ground, but faint traces may get lost inside a bigger group.';
      also.shapes = 'Works best on features with a clear edge, so very faint ones may be missed.';
      also.outline = 'Useful once you have found a trace. The model needs an edge that you can see too.';
      also.alike = 'Useful once you have found a clear one. It misses what can hardly be seen in the picture.';
      also.unusual = 'Lists small places that differ from the ground around them. You need not know what you are looking for.';
      also.material = 'If the trace is a soil of its own, click it where it is clear and see where else it turns up.';
      break;
    case 'form':
      start.shapes = 'It cuts the image into whole pieces and lights up the rectangular, round, or long and thin ones.';
      start.highlight = highlight('This may make an outline easier to see.');
      also.outline = 'Traces one enclosure or pond that you point at, where Shapes searches the whole image.';
      also.group = 'Sorts by colour alone, so it does not know one form from another.';
      also.named = 'Goes by a word, such as “circle” or “building”, and outlines every match. It needs a graphics card.';
      also.alike = 'Shapes goes by form alone. This goes by the whole look of an example that you mark.';
      also.unusual = 'Goes by colour and size, and not by form. Good for a building or pond that stands alone.';
      break;
    case 'odd':
      start.unusual = 'It compares every place with the ground around it, and lists the ten that differ most.';
      start.highlight = highlight('Something that stands alone may already show in one of them.');
      also.group = 'Shows the ordinary kinds of ground, which helps you judge whether an odd place is really odd.';
      also.compare = 'For something that was not there before. It lights up what is new since another date.';
      also.season = 'For something that looks ordinary most of the year and stands out for a few weeks.';
      also.shapes = 'For something that gives itself away by its form, such as a circle among square fields.';
      break;
    case 'more':
      start.alike = 'You mark one, and it lists the places that look most like it.';
      also.material = 'For when what you know is a soil or a stone, and not a thing with a form.';
      start.highlight = highlight('If what you found stands out in one of them, the others may too.');
      also.teach = 'Takes longer, and suits things that cover much of the image, such as one kind of field.';
      also.named = 'Takes a box around one, or a word, and gives each match its outline. It needs a graphics card.';
      also.shapes = 'If they all share a form, such as round or rectangular, this finds the others without an example.';
      also.unusual = 'If what you found differs from everything around it, the others may be on this list.';
      break;
    case 'same':
      start.material = 'You click it in a few places, and it shows how much of the same material lies in every pixel.';
      start.highlight = highlight('One of them may follow that material by itself.');
      also.unmix = 'Finds the main materials without being shown any. Yours may be among them if it covers whole pixels.';
      also.teach = 'For when you want a map of everything else as well.';
      also.group = 'May put the material in a group of its own, if there is much of it.';
      also.alike = 'Goes by the look of a place, so it suits things with a form better than a soil.';
      break;
    case 'edge':
      also.threshold = 'Draws an edge wherever a value crosses your limit, over the whole image at once.';
      start.outline = 'You draw a box around it and a vision model traces its edge, ready to measure or save.';
      start.highlight = highlight('This may make an edge easier to see before you trace it.');
      also.named = 'Outlines all things of one kind at once, from a word or one example. It needs a graphics card.';
      also.shapes = 'Outlines everything in the image at once, with nothing to draw. The edges are rougher.';
      also.group = 'Its borders run where the colour changes, which is not always where the feature ends.';
      also.teach = 'For the edge of a whole kind of ground, such as a forest, and not of one feature.';
      break;
    case 'amounts':
      also.threshold = 'For the area of one kind of ground that a single index sets apart, such as green plants or open water, in hectares.';
      start.unmix = 'It works out how much of every pixel is soil, plants, water and so on, as a percentage.';
      start.highlight = highlight('This also hints at how many things there are to tell apart.');
      also.material = 'For the amount of one thing only, which you click on the map.';
      also.teach = 'Gives each pixel one name, and the area of each class in hectares or square kilometres.';
      also.group = 'Gives each pixel one group, and the share of the image that each group covers.';
      break;
    case 'kinds':
      start.group = 'It sorts the whole area by itself, so you can see what is there before deciding anything.';
      also.teach = 'A good next step once Group has shown you what is there.';
      also.unmix = 'For ground that is a bit of everything. It gives shares where Group gives one name per pixel.';
      start.highlight = highlight('This also hints at how many kinds of ground there are.');
      break;
    case 'landcover':
      also.threshold = 'For a map of one or two classes that a single index sets apart. It needs no examples, only a limit that you can defend.';
      start.teach = 'You choose the classes and show a few examples of each, so the map uses your categories.';
      also.group = 'Handy as a first look, to see which classes the image can tell apart.';
      also.unmix = 'Better than classes where plants and soil share every pixel, as in dry land.';
      also.material = 'For when only one class matters to you, and the rest can stay unnamed.';
      start.highlight = highlight('This also hints at which classes the image can tell apart.');
      break;
    case 'change':
      start.compare = 'It lines up two dates and marks where they differ.';
      also.season = 'Where Compare sets one date against another, this follows every date in between and says when something happened.';
      start.highlight = highlight('That is a good way to get to know one date before you compare two.');
      break;
    case 'water':
      start.threshold = 'Water stands apart from land in one index, so a single limit is often enough to map it, and every pond and channel gets its area.';
      start.highlight = directly('water and damp ground');
      also.compare = 'Shows where water has come or gone between two dates.';
      also.season = 'Shows when each place was at its wettest and its driest.';
      also.group = 'Usually puts open water in a group of its own.';
      also.shapes = 'Outlines ponds, moats and channels as whole pieces.';
      also.outline = 'Water has a clear edge, so a single pond or moat is quick to trace and measure.';
      also.named = 'Type “pond” or “river”, and it outlines each one it sees. It needs a graphics card.';
      also.alike = 'Mark one pond or moat, and it lists the others that look like it.';
      break;
    case 'ground':
      start.highlight = directly('open ground');
      start.compare = 'New digging, clearance and burning are clearest when you compare before and after.';
      also.teach = 'Useful if you can point to a few known examples.';
      also.unusual = 'Fresh digging and spoil often differ from everything around them.';
      also.material = 'Click the soil that was dug up, and see where else it lies.';
      also.unmix = 'Shows how much bare soil there is between the plants, pixel by pixel.';
      also.season = 'Shows when the ground was bare, which is when marks in the soil itself can be seen.';
      also.shapes = 'Outlines clearings and pits as whole pieces, if their edges are clear.';
      also.alike = 'Mark one pit or clearing, and it lists the others that look like it.';
      break;
    case 'unsure':
      start.group = 'It needs nothing from you and gives a quick feel for the area.';
      break;
  }
  if (scene.bands.length < 3 && scene.kind !== 'elevation') {
    also.group = 'Works, though this image has few bands, so groups may be coarse.';
    also.teach = 'Works, though more bands would help it tell classes apart.';
  }
  return (['highlight', 'threshold', 'group', 'unusual', 'material', 'unmix', 'teach', 'compare', 'season', 'shapes', 'outline', 'alike', 'named'] as const).map((method) => ({
    method,
    start: method in start,
    reason: start[method] ?? also[method],
  }));
}

/** Best first index for a goal, among those the image can support. */
export function bestMeasure(goal: GoalId, scene: SceneFacts) {
  const order: Record<GoalId, string[]> = {
    unsure: ['ndvi', 'gli', 'rough', 'relief'],
    faint: ['ndvi', 'ndre', 'gli', 'relief', 'rvi'],
    form: ['ndvi', 'gli', 'relief', 'rough'],
    odd: ['ndvi', 'gli', 'rough', 'relief'],
    more: ['ndvi', 'gli', 'rough', 'relief'],
    same: ['bsi', 'ndvi', 'gli', 'rough', 'slope'],
    edge: ['ndvi', 'gli', 'relief', 'rough'],
    kinds: ['ndvi', 'gli', 'rough', 'slope'],
    landcover: ['ndvi', 'gli', 'rvi', 'slope'],
    amounts: ['ndvi', 'gli', 'rvi', 'slope'],
    change: ['ndvi', 'gli', 'rough', 'relief'],
    water: ['ndwi', 'ndmi', 'rough', 'relief', 'gli'],
    ground: ['bsi', 'nbr', 'redness', 'rough', 'slope'],
  };
  for (const id of order[goal]) {
    const m = MEASURES.find((x) => x.id === id)!;
    if (m.kinds.includes(scene.kind) && !measureProblem(m, scene)) return m;
  }
  return null;
}

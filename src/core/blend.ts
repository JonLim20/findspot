/** Ways to blend a layer with everything below it. The ids are the names that web pages use, which are also those of Photoshop and QGIS. */
export type BlendMode = 'normal' | 'multiply' | 'darken' | 'color-burn' | 'screen' | 'lighten' | 'color-dodge' | 'plus-lighter' | 'overlay' | 'soft-light' | 'hard-light' | 'color' | 'luminosity' | 'difference';

export interface Blending {
  id: BlendMode;
  name: string;
  group: 'plain' | 'darker' | 'lighter' | 'contrast' | 'colour' | 'compare';
  /** What a canvas calls it. */
  draw: GlobalCompositeOperation;
  /** What happens to the colours, in plain words. */
  does: string;
  /** The grey, from 0 to 1, that leaves what lies below as it is. Null where no grey does. */
  neutral: number | null;
}

export const BLENDINGS: Blending[] = [
  { id: 'normal', name: 'Normal', group: 'plain', draw: 'source-over', does: 'Covers what lies below, as far as its strength allows.', neutral: null },
  { id: 'multiply', name: 'Multiply', group: 'darker', draw: 'multiply', does: 'Darkens what lies below, like two slides on one light table. White changes nothing.', neutral: 1 },
  { id: 'darken', name: 'Darken', group: 'darker', draw: 'darken', does: 'Keeps the darker of the two at every place.', neutral: 1 },
  { id: 'color-burn', name: 'Colour burn', group: 'darker', draw: 'color-burn', does: 'Darkens strongly and makes colours richer. White changes nothing.', neutral: 1 },
  { id: 'screen', name: 'Screen', group: 'lighter', draw: 'screen', does: 'Lightens what lies below, like two projectors on one wall. Black changes nothing.', neutral: 0 },
  { id: 'lighten', name: 'Lighten', group: 'lighter', draw: 'lighten', does: 'Keeps the lighter of the two at every place.', neutral: 0 },
  { id: 'color-dodge', name: 'Colour dodge', group: 'lighter', draw: 'color-dodge', does: 'Lightens strongly and makes colours richer. Black changes nothing.', neutral: 0 },
  { id: 'plus-lighter', name: 'Add', group: 'lighter', draw: 'lighter', does: 'Adds the two together, so bright places soon turn white. Black changes nothing.', neutral: 0 },
  { id: 'soft-light', name: 'Soft light', group: 'contrast', draw: 'soft-light', does: 'Lightens or darkens what lies below a little. Middle grey changes nothing.', neutral: 0.5 },
  { id: 'overlay', name: 'Overlay', group: 'contrast', draw: 'overlay', does: 'Gives what lies below more contrast, and leaves its darkest and lightest places alone.', neutral: 0.5 },
  { id: 'hard-light', name: 'Hard light', group: 'contrast', draw: 'hard-light', does: 'Lights and shades what lies below as if this layer were a lamp. Middle grey changes nothing.', neutral: 0.5 },
  { id: 'color', name: 'Colour', group: 'colour', draw: 'color', does: 'Tints what lies below. Its light and dark stay, so its detail still shows.', neutral: null },
  { id: 'luminosity', name: 'Brightness', group: 'colour', draw: 'luminosity', does: 'Gives what lies below the light and dark of this layer, and keeps its colours.', neutral: null },
  { id: 'difference', name: 'Difference', group: 'compare', draw: 'difference', does: 'Black where the two are the same. The brighter a place, the more they differ.', neutral: 0 },
];

export const BLEND_GROUPS: { id: Blending['group']; title: string }[] = [
  { id: 'plain', title: 'No blending' },
  { id: 'darker', title: 'Makes darker' },
  { id: 'lighter', title: 'Makes lighter' },
  { id: 'contrast', title: 'Lights and shades' },
  { id: 'colour', title: 'Mixes colour and brightness' },
  { id: 'compare', title: 'Compares' },
];

export const blending = (id: BlendMode): Blending => BLENDINGS.find((b) => b.id === id)!;

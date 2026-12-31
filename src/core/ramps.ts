/** The usual colours of the scores, from low to high. */
export const PLANTS = ['#f6f1dc', '#dbe3ae', '#a9cd7d', '#6aad58', '#2f8445', '#0c5a35', '#043821'];
export const WATER = ['#f4f1e6', '#d3e6e6', '#9dcfdf', '#5fb0d3', '#2f87bd', '#155d97', '#0a3768'];
export const SOIL = ['#f3f3ea', '#ecdcb9', '#dfbd84', '#c99655', '#a96f35', '#7e4b23', '#4f2c16'];
export const BURN = ['#eef3ea', '#eedcb8', '#efb67a', '#e5854a', '#c9532f', '#8f2c22', '#4d1418'];
export const RADAR = ['#f2f2ee', '#d3dbe0', '#a8bac6', '#7c97a9', '#54748a', '#33526a', '#173245'];
export const TOWN = ['#f1f3ee', '#dcd9e3', '#bcb1cf', '#9a86b8', '#775c9f', '#533a7d', '#2f1c52'];

export type RampId = 'grey' | 'viridis' | 'magma' | 'cividis' | 'batlow' | 'greens' | 'blues' | 'vik' | 'turbo';

export interface Ramp {
  name: string;
  /** What the colours are known as elsewhere, or how they run. */
  note: string;
  tip: string;
  /** From the lowest value to the highest. */
  stops: string[];
  /** Has a neutral middle, so it suits values on both sides of something, such as above and below average. */
  middle?: true;
}

/**
 * Colour ramps for a single band. Viridis, Magma and Cividis come from Matplotlib (CC0), Batlow and Vik from the
 * Scientific colour maps of F. Crameri (MIT) and Turbo from Google (Apache 2.0), each thinned to a few stops.
 */
export const RAMPS: Record<RampId, Ramp> = {
  grey: { name: 'Grey', note: 'dark to light', tip: 'Black for low, white for high. Best for seeing form and fine texture, because the eye reads brightness more sharply than colour.', stops: ['#14181a', '#f7f8f7'] },
  viridis: { name: 'Viridis', note: 'blue to yellow', tip: 'Even steps from dark blue to yellow. Equal differences look equal, it survives grey printing, and people with colour blindness can read it.', stops: ['#440154', '#482576', '#414487', '#355f8d', '#2a788e', '#21918c', '#22a884', '#42be71', '#7ad151', '#bddf26', '#fde725'] },
  magma: { name: 'Magma', note: 'black to cream', tip: 'Even steps from black through red to cream. High values glow, so small bright features are easy to spot.', stops: ['#000004', '#150e38', '#3b0f70', '#641a80', '#8c2981', '#b73779', '#de4968', '#f66e5c', '#fe9f6d', '#fecf92', '#fcfdbf'] },
  cividis: { name: 'Cividis', note: 'navy to yellow', tip: 'Made so that people with and without colour blindness see nearly the same picture. A safe choice for a report.', stops: ['#00224e', '#0c3470', '#35456c', '#4f576c', '#666970', '#7d7c78', '#948e77', '#ada272', '#c8b866', '#e5cf52', '#fee838'] },
  batlow: { name: 'Batlow', note: 'navy to pink', tip: 'Even steps through more colours than Viridis, which helps to tell middle values apart.', stops: ['#011959', '#103d5f', '#185562', '#30685c', '#577647', '#828231', '#b38e2f', '#e09651', '#fba689', '#fdb9c2', '#faccfa'] },
  greens: { name: 'Greens', note: 'cream to green', tip: 'Pale for low and dark green for high. Reads at once as more or less plant growth.', stops: ['#f6f1dc', '#dbe3ae', '#a9cd7d', '#6aad58', '#2f8445', '#0c5a35', '#043821'] },
  blues: { name: 'Blues', note: 'cream to blue', tip: 'Pale for low and dark blue for high. Reads at once as drier or wetter.', stops: ['#f4f1e6', '#d3e6e6', '#9dcfdf', '#5fb0d3', '#2f87bd', '#155d97', '#0a3768'] },
  vik: { name: 'Vik', note: 'blue, white, brown', tip: 'Two colours that meet in a white middle. For values on both sides of something, such as above and below average. Set the two ends evenly around that middle.', stops: ['#020a27', '#253e5d', '#426b8a', '#6996b1', '#b0c8d6', '#f7f5f4', '#dabfb1', '#bc8970', '#925d48', '#5d3028', '#270408'], middle: true },
  turbo: { name: 'Turbo', note: 'rainbow', tip: 'Many colours, so single values are easy to pick out. It also draws edges that are not in the ground and is hard to read with colour blindness, so check what you see in another ramp.', stops: ['#30123b', '#434eba', '#4685fa', '#28bceb', '#1ae4b6', '#55fa76', '#a4fc3c', '#d9e436', '#faba39', '#fb8122', '#e5470b', '#b91e02', '#7a0403'] },
};

export const RAMP_IDS = Object.keys(RAMPS) as RampId[];

/** How a picture of one band or one score is coloured. Anything left out keeps its usual value. */
export interface LayerStyle {
  ramp?: RampId;
  /** Runs the ramp the other way. */
  flip?: boolean;
  /** Values that take the first and the last colour, in the band's own units. */
  range?: [number, number];
  /** Without a range: the share of pixels beyond each end of the ramp, from 0 to 0.5. */
  cut?: number;
  /** Leaves values outside the range out of the picture instead of giving them the end colours. */
  hideOutside?: boolean;
}

/** The colour at a place along a ramp, from 0 to 1. */
export function mixRamp(stops: string[], at: number): string {
  const x = Math.min(1, Math.max(0, at)) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(x));
  if (stops.length < 2) return stops[0];
  const part = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(part(stops[k], i) + (part(stops[k + 1], i) - part(stops[k], i)) * (x - k)).toString(16).padStart(2, '0')).join('')}`;
}

export function stopsFor(usual: string[], style?: LayerStyle): string[] {
  const stops = style?.ramp ? RAMPS[style.ramp].stops : usual;
  return style?.flip ? [...stops].reverse() : stops;
}

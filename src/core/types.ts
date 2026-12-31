import type { Frame, Piece } from './outline';
import type { SavedModel } from './model';
import type { ResampleId } from './resample';
import type { Season } from './season';
import type { Form, Shape, ShapeTree } from './shapes';
import type { Placing, RangeCount, Spread } from './threshold';

/** Names Findspot uses for bands, whichever satellite or file they came from. */
export type BandKey =
  | 'coastal' | 'blue' | 'greenI' | 'green' | 'yellow' | 'red'
  | 'rededge' | 'rededge2' | 'rededge3' | 'nir' | 'nirNarrow' | 'nir2' | 'swir1' | 'swir2' | 'heat'
  | 'vv' | 'vh'
  | 'height' | 'slope' | 'relief' | 'shade'
  | `band${number}`;

export interface Band {
  key: BandKey;
  /** Plain name shown to the user. */
  label: string;
  /** NaN marks pixels without data. */
  data: Float32Array;
}

/** A north-up pixel grid in a map projection. */
export interface Grid {
  /** Definition understood by proj4. */
  proj: string;
  /** EPSG code when there is one; needed for tidy exports. */
  epsg?: number;
  /** Raw GeoTIFF keys of a local file, reused on export when there is no EPSG code. */
  geoKeys?: RawGeoKeys;
  /** Left edge and top edge, in projection units. */
  left: number;
  top: number;
  /** Pixel size, both positive. */
  resX: number;
  resY: number;
  width: number;
  height: number;
  /** How many of the source's own pixels go into each side of one of these, where a large image was opened with larger ones. */
  step?: number;
}

export interface RawGeoKeys {
  directory: number[];
  doubles?: number[];
  ascii?: string;
}

export type SensorKind = 'optical' | 'radar' | 'elevation';
export type Units = 'reflectance' | 'raw' | 'decibels' | 'metres';

export interface Scene {
  id: string;
  title: string;
  /** ISO date (yyyy-mm-dd) or null when unknown. */
  date: string | null;
  sensorId: string;
  sensorName: string;
  kind: SensorKind;
  units: Units;
  grid: Grid;
  bands: Band[];
  /** Bands that only a few indices need. They are read when one of those is asked for, and nothing else uses them. */
  more?: Band[];
  /** The bands of that kind that its source has. */
  canRead?: BandKey[];
  /** 1 where the satellite's own quality layer reports cloud or cloud shadow. */
  cloud: Uint8Array | null;
  /** Finest pixel size the source holds, in metres. */
  nativeRes: number;
  credit: string;
  /** Where the pixels came from, for the recipe file. */
  sources: string[];
  /** Plain warnings to show beside the image. */
  notes: string[];
  /** Set when the picture was made from several dates. "date" is then the middle of the period. */
  mosaic?: MosaicFacts;
  /** Set when the user changed the pixel size. */
  resampled?: Resampled;
}

export interface Resampled {
  method: ResampleId;
  /** The pixels it was made from. */
  from: Grid;
}

export interface MosaicFacts {
  from: string;
  to: string;
  dates: string[];
  blend: 'mean' | 'median' | 'typical' | 'newest';
  /** Clear dates behind each pixel. */
  looks: Uint8Array;
  /** Share of looks left out as cloud or shadow that the satellite's own map had missed. */
  missed: number;
  settings: Record<string, unknown>;
}

/** West, south, east, north in degrees. */
export type LngLatBox = [number, number, number, number];
export type LngLat = [number, number];

/** How Teach learns from the examples. */
export type Learner = 'forest' | 'svm';

export type MethodId = 'highlight' | 'threshold' | 'group' | 'teach' | 'compare' | 'shapes' | 'outline' | 'alike' | 'named' | 'unusual' | 'material' | 'unmix' | 'season';

export interface ClassInfo {
  /** Value in the label raster, from 1. */
  value: number;
  name: string;
  color: string;
  /** The colour Findspot gave it, to go back to. */
  usual: string;
  /** What it stands for, if another run can find the same again. That run then takes the colour the user gave it. */
  same?: string;
  /** The class of the user's examples that it was learned from. */
  taught?: number;
  /** Share of analysed pixels, 0 to 1. */
  share: number;
  areaM2: number;
  /** A careful guess such as "Looks like water", or a description. */
  hint?: string;
}

export interface Spot {
  id: number;
  lngLat: LngLat;
  areaM2: number;
  /** Mean score in the patch. */
  score: number;
  /** How it differs from what lies around it, in a few words. */
  about?: string;
  /** What the user said about a place that Find alike suggested. Null until they have. */
  verdict?: 'right' | 'wrong' | null;
  /** The round of answers in which Find alike listed it, from 1. 0 means an earlier search. */
  round?: number;
}

/** The image cut into shapes at the size the user chose. */
export interface ShapeCut {
  /** Kept so that another size needs no new run. */
  tree: ShapeTree;
  /** Number of the shape each pixel belongs to, from 1. 0 marks no data. */
  ids: Int32Array;
  /** Shape n is at n - 1. Null when its form cannot be judged. */
  list: (Shape | null)[];
  form: Form;
  /** How well shape n matches the form, at n. 0 when it does not match closely enough, or when no form was chosen. */
  match: Float32Array;
}

/** How Threshold cut a raster, so that the user can move the limits without another run. */
export interface RangeFacts {
  /** What was cut: its name, and what its values are, which decides how they are written. */
  raster: { id: string; name: string; band?: BandKey; measure?: string };
  values: Float32Array;
  hide: Uint8Array | null;
  spread: Spread;
  /** The colours from low to high that the ranges are taken from. */
  ramp: string[];
  /** The values between the ranges, the lowest first. */
  limits: number[];
  by: Placing;
  /** Names that came with published limits, or that the user typed. Null stands for the values themselves. */
  names: (string | null)[];
  keep: boolean[];
  tidy: number;
  smallest: number;
  counts: RangeCount[];
}

/** What a method was given besides the bands themselves. */
export interface AlsoUsed {
  /** How many components of the PCA. */
  patterns?: number;
  /** How good the heights are that the slope was worked out from. */
  slope?: 'national' | 'satellite' | 'enough';
}

/** A feature the user traced with the outline model. */
export interface OutlinedFeature {
  id: number;
  name: string;
  piece: Piece;
  size: Shape;
  /** True when it runs off the image, so that its true size is larger. */
  cut: boolean;
}

/** A thing that Find by name marked. */
export interface FoundFeature extends OutlinedFeature {
  /** From 0 to 1. It ranks the finds of one search, and is not a chance of being right. */
  sure: number;
}

/** Everything Find by name marked, so that the user can ask for more or fewer without another run. */
export interface Naming {
  /** The word that was asked for, or null when an example was boxed instead. */
  word: string | null;
  /** The surest first. */
  all: FoundFeature[];
  /** The parts of the image that were looked at. */
  parts: Frame[];
  /** The least sureness that is shown. */
  least: number;
  /** Finds that the user took off the list. */
  gone: number[];
}

/** What a principal component analysis found, for its table and for showing any one component. */
export interface PcaTable {
  bands: BandKey[];
  /** The scale that each band was put on. */
  mean: number[];
  sd: number[];
  /** Share of all the variation in the image, by component. */
  explained: number[];
  /** loadings[c][b]: how much of band b goes into component c. */
  loadings: number[][];
  /** How much of each component's picture is pattern rather than grain, from 0 to 1. */
  pattern: number[];
  /** The component on the map, from 1, or the first three in colour. */
  shown: number | 'mix';
}

/** How Find unusual looked, to say more about any one place later. */
export interface OddFacts {
  /** What each place was compared with. */
  against: 'ground' | 'image';
  bands: BandKey[];
  /** Widths in pixels that were tried, and which of them stood out most at each pixel, counted from 0. */
  sizes: number[];
  best: Uint8Array | null;
  ring: number;
  /** Set when it looked at one raster and not at the bands. */
  one?: { label: string; data: Float32Array };
}

/** One pure material of a mixture. */
export interface Material {
  name: string;
  color: string;
  /** The colour Findspot gave it, to go back to. */
  usual: string;
  /** What it reflects in each band. */
  values: number[];
  /** Its share of the whole image, 0 to 1. */
  share: number;
}

/** What Unmix found, for its table and for showing any one material. */
export interface Mixture {
  bands: BandKey[];
  materials: Material[];
  /** shares[m]: how much of each pixel material m fills, 0 to 1. */
  shares: Float32Array[];
  /** How far the best mixture still is from the image, in the units of the bands. */
  misfit: Float32Array;
  /** Whether the materials were found in the image, or come from the user's examples or from a file. */
  from: 'image' | 'examples' | 'file';
  /** The material on the map, from 1, or all of them in their colours, or the misfit. */
  shown: number | 'mix' | 'misfit';
}

export interface AnalysisResult {
  method: MethodId;
  title: string;
  technical: string;
  grid: Grid;
  /** 'classes' uses labels, 'score' uses values, 'colour' uses rgb, 'shapes' uses shapes, 'outlines' uses outlines. */
  kind: 'classes' | 'score' | 'colour' | 'shapes' | 'outlines';
  labels?: Uint8Array;
  classes?: ClassInfo[];
  values?: Float32Array;
  range?: [number, number];
  ramp?: string[];
  lowLabel?: string;
  highLabel?: string;
  /** The first three components for a colour picture. */
  rgb?: [Float32Array, Float32Array, Float32Array];
  pca?: PcaTable;
  odd?: OddFacts;
  mixture?: Mixture;
  season?: Season;
  shapes?: ShapeCut;
  /** What the method was given besides the bands themselves. */
  also?: AlsoUsed;
  ranges?: RangeFacts;
  /** The one raster that a method worked on which usually takes every band. */
  raster?: { name: string };
  outlines?: { list: OutlinedFeature[]; /** The one being worked on. */ active: number | null };
  naming?: Naming;
  /** 1 where the method itself says not to trust the map. */
  /** Whether ground without a class is shaded, so that the few places that have one stand out. */
  dim?: boolean;
  /** The class that says nothing happened there. It is left clear until the user wants it coloured, so that the place itself can be seen. */
  plain?: number;
  unreliable?: Uint8Array;
  unreliableShare?: number;
  /** Sentences explaining the result. */
  meaning: string[];
  /** Something about this very result that the user must not miss. */
  warning?: string;
  /** What to check before relying on it. */
  checks: string[];
  settings: Record<string, string | number | boolean | string[]>;
  /** The study area that the method was kept inside, if any. */
  inside?: { name: string; areas: LngLat[][][] };
  /** Whom to credit for what went into it besides the open image. */
  credit?: string;
  /** Where the examples lay that taught it. A test at the same spots would flatter the map. */
  taught?: LngLat[];
  /** Extra numbers for the recipe file. */
  figures?: Record<string, unknown>;
  /** What was learned on the way, to save and use on other images. */
  model?: SavedModel;
}

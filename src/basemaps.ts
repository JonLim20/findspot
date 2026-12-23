/** The maps that can lie behind an image or fill one side of the split screen. A later one is drawn over an earlier one. */
export const BASEMAPS = [
  {
    id: 'map',
    /** What stands beside the line of the split screen. */
    name: 'Street map',
    /** What stands in a list of basemaps. */
    label: 'Street map',
    about: 'Roads, water and place names from OpenStreetMap, drawn by volunteers. Many ruins and monuments are on it, but one that is missing may still be there.',
    tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxzoom: 19,
    credit: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    paint: { 'raster-saturation': -0.65, 'raster-contrast': -0.12, 'raster-brightness-min': 0.1 },
  },
  {
    id: 'satellite',
    name: 'Satellite basemap, 2020',
    label: 'Satellite, 2020',
    about: 'The world without clouds, put together by EOX from many Sentinel-2 images of 2020. Its pixels are 10 m, so it cannot show more detail than that, and it is not the view of any one day.',
    tiles: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
    maxzoom: 14,
    credit: '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)',
    paint: {},
  },
] as const;

export type BasemapId = (typeof BASEMAPS)[number]['id'];

export const basemapById = (id: BasemapId): (typeof BASEMAPS)[number] => BASEMAPS.find((b) => b.id === id)!;

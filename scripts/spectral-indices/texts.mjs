// What Findspot says about the indices of the catalogue beyond uses.txt, and how it works each one out.

/** What a high and a low score mean, and the colours the score is shown in. The generator checks each against typical ground. */
export const ENDS = {
  cover: ['More plant cover', 'Bare ground, buildings or water', 'PLANTS'],
  green: ['Greener plants', 'Bare or reddish ground', 'PLANTS'],
  chl: ['More chlorophyll', 'Little chlorophyll, or no leaves', 'PLANTS'],
  wet: ['More water in the leaves', 'Dry plants or dry ground', 'WATER'],
  dry: ['Dry plants, bare soil or buildings', 'More water in the leaves', 'SOIL'],
  water: ['Water', 'Dry land', 'WATER'],
  land: ['Dry land', 'Water', 'SOIL'],
  snow: ['Snow or ice', 'Bare ground and plants', 'WATER'],
  burnt: ['Burnt ground', 'Plants', 'BURN'],
  unburnt: ['Living plants', 'Burnt or bare ground', 'PLANTS'],
  town: ['Buildings, roads and bare ground', 'Plants or water', 'TOWN'],
  hard: ['Buildings, roads and bare ground, but water too', 'Plants', 'TOWN'],
  bare: ['Bare soil', 'Plants or water', 'SOIL'],
};

/** Indices that are the same score, for the same use, as one that Findspot describes at length. */
export const BUILT_IN = {
  NDVI: 'ndvi', MSAVI2: 'msavi', NDREI: 'ndre', GLI: 'gli', NDWI: 'ndwi', NDMI: 'ndmi', BI: 'bsi', NDBI: 'ndbi', PISI: 'pisi', RI: 'redness', CSM: 'clay', DpRVIVV: 'rvi',
  CIG: 'cig', CIRE: 'cire', GNDVI: 'gndvi', EVI: 'evi', SAVI: 'savi', SR: 'sr', MTVI2: 'mtvi2', GEMI: 'gemi', VARI: 'vari', MNDWI: 'mndwi', NDSI: 'ndsi', IOR: 'iron', BAI: 'bai',
};

/** Kept as entries of their own although their usual numbers make them equal to another index, because they are there to be changed. */
export const TO_BE_SET = ['OCVI', 'TSAVI', 'ATSAVI', 'WDVI', 'SAVI2'];

/** How the catalogue's band codes are typed in Findspot. T is heat, whose scale is in HEAT below. HH or HV radar is not read. */
export const BANDS = { A: 'coastal', B: 'blue', G1: 'greenI', G: 'green', Y: 'yellow', R: 'red', RE1: 'redEdge', RE2: 'redEdge2', RE3: 'redEdge3', N: 'NIR', N2: 'NIR', S1: 'SWIR1', S2: 'SWIR2', VV: '(10^(VV / 10))', VH: '(10^(VH / 10))' };

/**
 * The indices with heat, by the scale on which their papers read it. The catalogue does not say which.
 * kelvin: surface temperature as it is. tenth: as the other kelvin, and the formula divides by 10,000 itself.
 * count: the numbers from 0 to 255 in which Landsat 7 was delivered. There 0 is 240 K and 255 is 322 K, and in its light bands 255 is
 * a reflectance of about 0.5 (Chander, Markham and Helder 2009, table 5, https://doi.org/10.1016/j.rse.2009.01.007).
 * image: every band stretched from 0 to 1 over the image.
 */
export const HEAT = {
  CSIT: 'tenth', NBRT1: 'tenth', NBRT2: 'tenth', NBRT3: 'tenth', NDVIT: 'tenth', SAVIT: 'tenth', VI6T: 'tenth', NSTv1: 'kelvin', NSTv2: 'kelvin',
  EBBI: 'count', NDBaI: 'count', NBLI: 'count', NBLIOLI: 'count', NBUI: 'count', DBI: 'count',
  NDISIb: 'image', NDISIg: 'image', NDISIr: 'image', NDISImndwi: 'image', NDISIndwi: 'image',
};
/** Heat from 0 to 1 between the coolest and the hottest ground of an image. The app puts the numbers of the open image in their place. */
export const STRETCH = '(heat - 280) / 40';
export const HEAT_AS = { kelvin: 'heat', tenth: 'heat', count: '((heat - 240) / 164)', image: `max(${STRETCH}, 0)` };

/** Formulas that need more than a change of names. kernel() is the RBF kernel with the width that its paper recommends, the mean of the two bands. */
export const FORMULAS = {
  kNDVI: 'tanh(((NIR - red) / (NIR + red))^2)',
  kIPVI: '1 / (1 + exp(-2 * ((NIR - red) / (NIR + red))^2))',
  kRVI: 'exp(2 * ((NIR - red) / (NIR + red))^2)',
  // The numbers of a satellite that counts from 0 to 255 are 510 times reflectance, and sqrt(510) / 10 is 2.258.
  EBBI: `2.258 * (SWIR1 - NIR) / sqrt(SWIR1 + ${HEAT_AS.count})`,
  NBUI: `2.258 * (SWIR1 - NIR) / sqrt(SWIR1 + ${HEAT_AS.count}) - 1.5 * (NIR - red) / (NIR + red + 0.5) - (green - SWIR1) / (green + SWIR1)`,
  // Light is doubled so that it fills the scale from 0 to 1 as heat does, and the water index, from −1 to 1, is brought to the same scale.
  ...Object.fromEntries(
    Object.entries({ NDISIb: '2 * blue', NDISIg: '2 * green', NDISIr: '2 * red', NDISImndwi: '(1 + (green - SWIR1) / (green + SWIR1)) / 2', NDISIndwi: '(1 + (green - NIR) / (green + NIR)) / 2' }).map(([id, first]) => {
      const rest = `(${first} + 2 * NIR + 2 * SWIR1) / 3`;
      return [id, `(${HEAT_AS.image} - ${rest}) / (${HEAT_AS.image} + ${rest})`];
    }),
  ),
  WCI3: '(blue - red) / (blue + red + 1e-10) * tanh(red - max(max(blue, green), max(redEdge, NIR)))',
};

/**
 * Formulas in which the catalogue differs from the paper it names. Findspot follows the paper and says so.
 * Checked in December 2026 against other papers that quote them: Feyisa in Hydrology and Earth System Sciences 22, 4349 (table 1),
 * Gitelson in the Index DataBase (index 359), Sims and Gamon there too (indices 262 and 263), and Gu in Hungarian Geographical Bulletin and in the paper's own summary.
 */
export const CORRECTED = {
  AWEInsh: ['4 * (green - SWIR1) - (0.25 * NIR + 2.75 * SWIR2)', 'The catalogue adds 2.75 × SWIR 2, where the paper takes it away. Findspot follows the paper.'],
  VARI700: ['(redEdge - 1.7 * red + 0.7 * blue) / (redEdge + 2.3 * red - 1.3 * blue)', 'The catalogue has 1.3 × red below the line, where the paper has 2.3. Findspot follows the paper.'],
  mND705: ['(redEdge2 - redEdge) / (redEdge2 + redEdge - 2 * coastal)', 'The catalogue takes coastal blue away once below the line, where the paper takes it away twice. Findspot follows the paper.'],
  mSR705: ['(redEdge2 - coastal) / (redEdge - coastal)', 'The catalogue has red edge 2 above and below the line, where the paper has red edge 1 below it. Findspot follows the paper.'],
  NDDI: ['((NIR - red) / (NIR + red) - (NIR - SWIR2) / (NIR + SWIR2)) / ((NIR - red) / (NIR + red) + (NIR - SWIR2) / (NIR + SWIR2))', 'The catalogue puts green and near-infrared in its second part, where the paper has near-infrared and shortwave infrared. Findspot follows the paper.'],
};

/** Middle of each band in nanometres, for the few formulas that ask for it. From the satellites' own handbooks. */
export const WAVES = {
  sentinel2: { G: 559.8, R: 664.6, RE2: 740.5, N: 832.8, N2: 864.7, S1: 1613.7, S2: 2202.4 },
  /** Sentinel-2 where its narrow near-infrared band is missing, as in a mosaic or a file, and any other satellite. */
  other: { G: 559.8, R: 664.6, N: 832.8, N2: 832.8, S1: 1613.7, S2: 2202.4 },
  landsat: { G: 560, R: 655, N: 865, N2: 865, S1: 1610, S2: 2200 },
  planet: { G: 565, R: 665, N: 865, N2: 865 },
};
export const WAVE_FORMULAS = {
  FAI: { of: ['N', 'R', 'S1'], write: (w) => `NIR - (red + ${near((w.N - w.R) / (w.S1 - w.R))} * (SWIR1 - red))` },
  FDI: { of: ['N', 'R', 'RE2', 'S1'], write: (w) => `NIR - (redEdge2 + ${near((10 * (w.N - w.R)) / (w.S1 - w.R))} * (SWIR1 - redEdge2))` },
  CRSWIR: { of: ['N2', 'S1', 'S2'], write: (w, nir) => `SWIR1 / (${nir} + ${near((w.S1 - w.N2) / (w.S2 - w.N2))} * (SWIR2 - ${nir}))` },
  DVIplus: { of: ['G', 'R', 'N'], write: (w) => mix(w, (green, nir) => `${green} * green + ${nir} * NIR - red`) },
  NDGI: { of: ['G', 'R', 'N'], write: (w) => mix(w, (green, nir) => `(${green} * green + ${nir} * NIR - red) / (${green} * green + ${nir} * NIR + red)`) },
};
const near = (x) => Number(x.toFixed(4));
const mix = (w, say) => {
  const green = near((w.N - w.R) / (w.N - w.G));
  return say(green, near(1 - green));
};

/** Why an index cannot be worked out here. */
export const WHY = {
  narrow: 'Needs a spectrometer, which measures hundreds of narrow bands. The images that Findspot reads have a few wide ones.',
  waves: 'Needs radar that is sent out in horizontal waves (HH or HV). Over land, Sentinel-1 mostly sends vertical ones.',
  whole: 'Compares every pixel with the highest or lowest value around it, which is more than a formula for one pixel.',
  sun: 'Needs the amount of sunlight that reached the ground, which an image does not hold.',
  fit: 'Needs a slope that is fitted to the narrow bands of a spectrometer.',
  kernel: 'Its kernel has to be given a width, and the catalogue names none that suits all three bands.',
};
export const WHY_NOT = { CWI: 'whole', NDRS: 'whole', NIRvP: 'sun', NIRvH2: 'fit', kEVI: 'kernel', kVARI: 'kernel' };

/** What to watch for, beyond "nobody has tested this here". */
export const CARE = {
  nir2: 'Its paper uses a narrow near-infrared band near 865 nanometres. Sentinel-2 has one, and so do Landsat 8 and 9 and PlanetScope. A mosaic or a file without that band uses the wider one, so values differ a little.',
  heat: 'Findspot reads the surface temperature that the USGS works out for Landsat. Many papers used the temperature as the satellite saw it, which is a few degrees cooler, so trust the ranking more than the numbers. The heat band sees about 100 metres of ground at a time, so small things blur.',
  count: 'Its paper used the plain numbers from 0 to 255 in which older Landsat images were delivered. Findspot brings temperature and reflectance close to those numbers first.',
  image: 'Heat counts from the coolest to the hottest ground of your image, as in its paper, so the same place can score differently in another image.',
  soil: 'It is meant for the soil line of your own ground: how near-infrared rises with red over bare soil. Until you put that in, its slope is 1 and its starting point 0.',
  tm: 'Its numbers were fitted to an older Landsat (Thematic Mapper). On any other image, read it as a ranking.',
  landsat: 'Its numbers were fitted to Landsat. On any other image, read it as a ranking.',
  waves: 'The numbers in it follow from the wavelengths of the bands. They change with the satellite, and Findspot fills in those of Sentinel-2, Landsat 8 and 9 or PlanetScope.',
  radar: 'It is made for plain radar strength, so Findspot first turns decibels back into that.',
  kernel: 'The width of its kernel is the one that the paper recommends for kNDVI.',
  rwi: 'The 5 in it is a usual value. Its paper works it out afresh for each image, from the middle value of green.',
  learnt: 'A computer search found this formula on a small number of fields. Expect less elsewhere.',
  wild: 'The bottom of its fraction can come close to zero, so some pixels jump far off. Findspot therefore clips 5% of them at each end to begin with, in place of 2%.',
  shown: 'Findspot colours only the values that leaves give to begin with. Everything beyond takes the colour of the end.',
  one: 'It is a single band, so everything dark scores the same way, water and burnt ground too.',
};
/** Scores whose usual values are known, and which mean nothing outside them. The colours run between these two to begin with. */
export const SHOW = { S2REP: [705, 735] };
export const TAKE_CARE = {
  AshburnVI: ['nir2'], CRSWIR: ['waves', 'nir2'], NBRplus: ['nir2'], SeLI: ['nir2'], KDI: ['learnt'],
  FAI: ['waves'], DVIplus: ['waves'], NDGI: ['waves'],
  ATSAVI: ['soil'], TSAVI: ['soil'], WDVI: ['soil'], SAVI2: ['soil'],
  TMTCbrightness: ['tm'], TMTCgreenness: ['tm'], TMTCwetness: ['tm'], TMTCfourth: ['tm'], TMTCfifth: ['tm'], TMTCsixth: ['tm'],
  AWEInsh: ['landsat'], AWEIsh: ['landsat'], WI2015: ['landsat'],
  VHVVD: ['radar'], VHVVP: ['radar'], VHVVR: ['radar'], VVVHD: ['radar'], VVVHR: ['radar'], VVVHS: ['radar'], DPDD: ['radar'], VDDPI: ['radar'], NDPolI: ['radar'],
  kNDVI: ['kernel'], kIPVI: ['kernel'], kRVI: ['kernel'],
  RWI: ['rwi'], WCI1: ['learnt'], WCI2: ['learnt'], WCI3: ['learnt'],
  CSIwoSWIR: ['one'],
};

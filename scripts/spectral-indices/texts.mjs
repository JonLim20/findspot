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
  bare: ['Bare soil', 'Plants or water', 'SOIL'],
};

/** Indices that are the same score, for the same use, as one that Findspot describes at length. */
export const BUILT_IN = {
  NDVI: 'ndvi', MSAVI2: 'msavi', NDREI: 'ndre', GLI: 'gli', NDWI: 'ndwi', NDMI: 'ndmi', BI: 'bsi', NDBI: 'ndbi', PISI: 'pisi', RI: 'redness', CSM: 'clay', DpRVIVV: 'rvi',
  CIG: 'cig', CIRE: 'cire', GNDVI: 'gndvi', EVI: 'evi', SAVI: 'savi', SR: 'sr', MTVI2: 'mtvi2', GEMI: 'gemi', VARI: 'vari', MNDWI: 'mndwi', NDSI: 'ndsi', IOR: 'iron', BAI: 'bai',
};

/** Kept as entries of their own although their usual numbers make them equal to another index, because they are there to be changed. */
export const TO_BE_SET = ['OCVI', 'TSAVI', 'ATSAVI', 'WDVI', 'SAVI2'];

/** How the catalogue's band codes are typed in Findspot. RE2 and RE3 (Sentinel-2 bands 6 and 7), heat and HH or HV radar are not read. */
export const BANDS = { A: 'coastal', B: 'blue', G1: 'greenI', G: 'green', Y: 'yellow', R: 'red', RE1: 'redEdge', N: 'NIR', N2: 'NIR', S1: 'SWIR1', S2: 'SWIR2', VV: '(10^(VV / 10))', VH: '(10^(VH / 10))' };

/** Formulas that need more than a change of names. kernel() is the RBF kernel with the width that its paper recommends, the mean of the two bands. */
export const FORMULAS = {
  kNDVI: 'tanh(((NIR - red) / (NIR + red))^2)',
  kIPVI: '1 / (1 + exp(-2 * ((NIR - red) / (NIR + red))^2))',
  kRVI: 'exp(2 * ((NIR - red) / (NIR + red))^2)',
  WCI3: '(blue - red) / (blue + red + 1e-10) * tanh(red - max(max(blue, green), max(redEdge, NIR)))',
};

/**
 * Formulas in which the catalogue differs from the paper it names. Findspot follows the paper and says so.
 * Checked in December 2026 against other papers that quote them: Feyisa in Hydrology and Earth System Sciences 22, 4349 (table 1),
 * Gitelson in the Index DataBase (index 359), and Gu in Hungarian Geographical Bulletin and in the paper's own summary.
 */
export const CORRECTED = {
  AWEInsh: ['4 * (green - SWIR1) - (0.25 * NIR + 2.75 * SWIR2)', 'The catalogue adds 2.75 × SWIR 2, where the paper takes it away. Findspot follows the paper.'],
  VARI700: ['(redEdge - 1.7 * red + 0.7 * blue) / (redEdge + 2.3 * red - 1.3 * blue)', 'The catalogue has 1.3 × red below the line, where the paper has 2.3. Findspot follows the paper.'],
  NDDI: ['((NIR - red) / (NIR + red) - (NIR - SWIR2) / (NIR + SWIR2)) / ((NIR - red) / (NIR + red) + (NIR - SWIR2) / (NIR + SWIR2))', 'The catalogue puts green and near-infrared in its second part, where the paper has near-infrared and shortwave infrared. Findspot follows the paper.'],
};

/** Middle of each band in nanometres, for the few formulas that ask for it. From the satellites' own handbooks. */
export const WAVES = {
  sentinel2: { G: 559.8, R: 664.6, N: 832.8, N2: 832.8, S1: 1613.7, S2: 2202.4 },
  landsat: { G: 560, R: 655, N: 865, N2: 865, S1: 1610, S2: 2200 },
  planet: { G: 565, R: 665, N: 865, N2: 865 },
};
export const WAVE_FORMULAS = {
  FAI: { of: ['N', 'R', 'S1'], write: (w) => `NIR - (red + ${near((w.N - w.R) / (w.S1 - w.R))} * (SWIR1 - red))` },
  CRSWIR: { of: ['N2', 'S1', 'S2'], write: (w) => `SWIR1 / (NIR + ${near((w.S1 - w.N2) / (w.S2 - w.N2))} * (SWIR2 - NIR))` },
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
  heat: 'Needs a thermal band, which measures the heat that the ground gives off. Findspot does not read that band.',
  edges: 'Needs bands 6 and 7 of Sentinel-2, two more red edge bands. Findspot does not read them yet.',
  waves: 'Needs radar that is sent out in horizontal waves (HH or HV). Over land, Sentinel-1 mostly sends vertical ones.',
  whole: 'Compares every pixel with the highest or lowest value around it, which is more than a formula for one pixel.',
  sun: 'Needs the amount of sunlight that reached the ground, which an image does not hold.',
  fit: 'Needs a slope that is fitted to the narrow bands of a spectrometer.',
  kernel: 'Its kernel has to be given a width, and the catalogue names none that suits all three bands.',
};
export const WHY_NOT = { CWI: 'whole', NDRS: 'whole', NIRvP: 'sun', NIRvH2: 'fit', kEVI: 'kernel', kVARI: 'kernel' };

/** What to watch for, beyond "nobody has tested this here". */
export const CARE = {
  nir2: 'Its paper uses a narrow near-infrared band near 865 nanometres, as on Landsat 8 and PlanetScope. On Sentinel-2, Findspot reads the wider band 8, so values differ a little.',
  soil: 'It is meant for the soil line of your own ground: how near-infrared rises with red over bare soil. Until you put that in, its slope is 1 and its starting point 0.',
  tm: 'Its numbers were fitted to an older Landsat (Thematic Mapper). On any other image, read it as a ranking.',
  landsat: 'Its numbers were fitted to Landsat. On any other image, read it as a ranking.',
  waves: 'The numbers in it follow from the wavelengths of the bands. They change with the satellite, and Findspot fills in those of Sentinel-2, Landsat 8 and 9 or PlanetScope.',
  radar: 'It is made for plain radar strength, so Findspot first turns decibels back into that.',
  kernel: 'The width of its kernel is the one that the paper recommends for kNDVI.',
  rwi: 'The 5 in it is a usual value. Its paper works it out afresh for each image, from the middle value of green.',
  learnt: 'A computer search found this formula on a small number of fields. Expect less elsewhere.',
  wild: 'The bottom of its fraction can come close to zero, so a few pixels can jump far off. Clip the values.',
  one: 'It is a single band, so everything dark scores the same way, water and burnt ground too.',
};
export const TAKE_CARE = {
  AshburnVI: ['nir2'], CRSWIR: ['waves'], NBRplus: ['nir2'], SeLI: ['nir2'],
  FAI: ['waves'], DVIplus: ['waves'], NDGI: ['waves'],
  ATSAVI: ['soil'], TSAVI: ['soil'], WDVI: ['soil'], SAVI2: ['soil'],
  TMTCbrightness: ['tm'], TMTCgreenness: ['tm'], TMTCwetness: ['tm'], TMTCfourth: ['tm'], TMTCfifth: ['tm'], TMTCsixth: ['tm'],
  AWEInsh: ['landsat'], AWEIsh: ['landsat'], WI2015: ['landsat'],
  VHVVD: ['radar'], VHVVP: ['radar'], VHVVR: ['radar'], VVVHD: ['radar'], VVVHR: ['radar'], VVVHS: ['radar'], DPDD: ['radar'], VDDPI: ['radar'], NDPolI: ['radar'],
  kNDVI: ['kernel'], kIPVI: ['kernel'], kRVI: ['kernel'],
  RWI: ['rwi'], WCI1: ['learnt'], WCI2: ['learnt'], WCI3: ['learnt'],
  CSIwoSWIR: ['one'],
};

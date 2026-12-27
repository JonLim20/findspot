// The catalogue takes its references from Crossref, which leaves some out and some incomplete. These were completed by hand, December 2026.
// Each was checked against the paper itself, a library record or another paper's reference list, except where "unsure" says what was not.

const pers = (where) => `Photogrammetric Engineering and Remote Sensing ${where}`;

export const PAPER_FIXES = {
  AshburnVI: { where: 'LACIE Symposium, NASA, technical sessions' },
  BAI: { authors: 'Martín Isabel, M. P. and Chuvieco Salinero, E.', year: 1997, title: 'Cartografía de grandes incendios forestales en la Península Ibérica a partir de imágenes NOAA-AVHRR', where: 'Serie Geográfica 7, 109–128', free: true },
  BRBA: { authors: 'Waqar, M. M., Mirza, J. F., Mumtaz, R. and Hussain, E.', title: 'Development of new indices for extraction of built-up area & bare soil from Landsat data', where: 'Open Access Scientific Reports 1, 136', free: true },
  BaI: { year: 2005 },
  CRSWIR: { authors: 'Dutrieux, R., Féret, J.-B. and Ose, K.', year: 2021, title: 'Mise au point d’une méthode reproductible pour le suivi généralisé de dégâts de scolytes par télédétection satellitaire', where: 'Rendez-vous techniques de l’ONF 69–70, 37–44', free: true },
  CSM: { authors: 'US Geological Survey and Servicio Geológico de Bolivia', where: 'US Geological Survey Bulletin 1975', free: true },
  CRI550: { year: 2002 },
  DSI: { authors: 'Pinder, J. E. III and McLeod, K. W.', year: 1999, title: 'Indications of relative drought stress in longleaf pine from Thematic Mapper data', where: pers('65(4), 495–501'), free: true },
  FII: { where: 'US Geological Survey Scientific Investigations Map 3190', free: true },
  IAVI: { authors: 'Zhang, R.-H., Rao, N. X. and Liao, K. N.', year: 1996, title: 'Approach for a vegetation index resistant to atmospheric effect', where: 'Acta Botanica Sinica 38(1)' },
  IBAIM: { authors: 'Gómez Nieto, I. and Martín, M. P.', where: '6th EARSeL Workshop on Forest Fires, Thessaloniki' },
  IKAW: { authors: 'Kawashima, S. and Nakatani, M.' },
  IOR: { where: 'Allen and Unwin, London' },
  MCARI: { authors: 'Daughtry, C. S. T., Walthall, C. L., Kim, M. S., Brown de Colstoun, E. and McMurtrey, J. E. III' },
  MI: { authors: 'Winarso, G. and Purwanto, A. D.', year: 2014, title: 'Pendekatan baru indeks kerusakan mangrove menggunakan data penginderaan jauh', where: 'Seminar Nasional Penginderaan Jauh 2014', url: 'https://karya.brin.go.id/10893/1/Prosiding_Gathot%20Winarso_Pusfatja_2014.pdf', free: true, unsure: 'The catalogue links another paper by the same author on the same index, whose full reference could not be confirmed.' },
  MSI: { authors: 'Hunt, E. R. Jr and Rock, B. N.' },
  MVI: { authors: 'Baloloy, A. B., Blanco, A. C., Sta Ana, R. R. C. and Nadaoka, K.' },
  NBR: { authors: 'Coffelt, J. L. and Livingston, R. K.', where: 'US Geological Survey Open-File Report 02-11', free: true },
  NBR2: { authors: 'US Geological Survey', year: 2026, title: 'Landsat Normalized Burn Ratio 2', where: 'usgs.gov', free: true },
  NDBaI: { year: 2005 },
  NDII: { authors: 'Hardisky, M. A., Klemas, V. and Smart, R. M.', year: 1983, title: 'The influence of soil salinity, growth form, and leaf moisture on the spectral radiance of Spartina alterniflora canopies', where: pers('49(1), 77–83'), free: true },
  NDPolI: { title: 'Extraction of information on geology hazard from multi-polarization SAR images', where: 'International Archives of the Photogrammetry, Remote Sensing and Spatial Information Sciences XXXVII', free: true },
  NDSI: { year: 1994 },
  NDTillI: { authors: 'van Deventer, A. P., Ward, A. D., Gowda, P. H. and Lyon, J. G.', year: 1997, title: 'Using Thematic Mapper data to identify contrasting soil plains and tillage practices', where: pers('63(1), 87–93'), free: true },
  NDVI: { authors: 'Rouse, J. W., Haas, R. H., Schell, J. A. and Deering, D. W.', where: 'Third ERTS Symposium, NASA SP-351, volume 1', free: true },
  NWI: { authors: 'Remote Sensing Technology and Application', year: 2009, title: 'The paper that presents the New Water Index (in Chinese)', where: 'Volume 24(2), from page 167', unsure: 'Author and title could not be confirmed.' },
  RI: { where: '5th International Colloquium on Physical Measurements and Signatures in Remote Sensing, Courchevel', free: true },
  RVSI: { authors: 'Merton, R.', year: 1998, title: 'Monitoring community hysteresis using spectral shift analysis and the red-edge vegetation stress index', where: 'JPL Airborne Earth Science Workshop', free: true },
  SIPI: { authors: 'Peñuelas, J., Baret, F. and Filella, I.', year: 1995, title: 'Semi-empirical indices to assess carotenoids/chlorophyll a ratio from leaf spectral reflectance', where: 'Photosynthetica 31(2), 221–230' },
  SLAVI: { authors: 'Lymburner, L., Beggs, P. J. and Jacobson, C. R.', year: 2000, title: 'Estimation of canopy-average surface-specific leaf area using Landsat TM data', where: pers('66(2), 183–191'), free: true },
  SWM: { where: '7th Advanced Training Course on Land Remote Sensing, Gödöllő, Hungary', free: true },
  TDVI: { year: 2002 },
  TSAVI: { year: 1989, where: '12th Canadian Symposium on Remote Sensing, IGARSS 1989, volume 3' },
  UI: { authors: 'Kawamura, M., Jayamanna, S. and Tsujiko, Y.', year: 1996, title: 'Relation between social and environmental conditions in Colombo, Sri Lanka and the Urban Index estimated by satellite remote sensing data', where: 'International Archives of Photogrammetry and Remote Sensing XXXI-B7, 321–326', free: true },
  // Names that the general rule for names gets wrong.
  ANDWI: { authors: 'Modaresi Rad, A., Kreitler, J. and Sadegh, M.' },
  DBI: { authors: 'Rasul, A., Balzter, H., Faqe Ibrahim, G. R., Hameed, H. M., Wheeler, J., Adamu, B., Ibrahim, S. and Najmaddin, P. M.' },
  ExGR: { authors: 'Meyer, G. E. and Camargo Neto, J.' },
};

/** Papers that anyone can read, by the beginning of their DOI or address. Others are left unmarked, though some may be free too. */
export const FREE = [/10\.3390\//, /10\.1371\//, /10\.1038\/s4159[78]/, /10\.1126\/sciadv/, /10\.5194\//, /10\.1080\/22797254/, /10\.1016\/j\.mex\./, /10\.1016\/j\.mlwa\./, /10\.1016\/j\.jag\.2024/, /isprs\.org/, /asprs\.org/, /ntrs\.nasa\.gov/, /eoscience\.esa\.int/, /digital\.csic\.es/, /documentation\.ird\.fr/, /10\.3133\//];

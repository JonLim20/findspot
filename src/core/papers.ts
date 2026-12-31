/** Published work behind the methods, scores and views. Every entry was checked against the DOI register or the page it links to. */
export interface Paper {
  /** Authors as a reference list gives them. */
  authors: string;
  year: number;
  title: string;
  /** Journal, volume and pages, or the publisher. */
  where: string;
  url: string;
  /** Anyone can read the whole text without paying. */
  free?: true;
}

const doi = (id: string): string => `https://doi.org/${id}`;

export const PAPERS = {
  // Scores
  tucker: { authors: 'Tucker, C. J.', year: 1979, title: 'Red and photographic infrared linear combinations for monitoring vegetation', where: 'Remote Sensing of Environment 8(2), 127–150', url: doi('10.1016/0034-4257(79)90013-0') },
  qi: { authors: 'Qi, J., Chehbouni, A., Huete, A. R., Kerr, Y. H. and Sorooshian, S.', year: 1994, title: 'A modified soil adjusted vegetation index', where: 'Remote Sensing of Environment 48(2), 119–126', url: doi('10.1016/0034-4257(94)90134-1') },
  gitelson: { authors: 'Gitelson, A. and Merzlyak, M. N.', year: 1994, title: 'Spectral reflectance changes associated with autumn senescence of Aesculus hippocastanum L. and Acer platanoides L. leaves. Spectral features and relation to chlorophyll estimation', where: 'Journal of Plant Physiology 143(3), 286–292', url: doi('10.1016/S0176-1617(11)81633-0') },
  louhaichi: { authors: 'Louhaichi, M., Borman, M. M. and Johnson, D. E.', year: 2001, title: 'Spatially located platform and aerial photography for documentation of grazing impacts on wheat', where: 'Geocarto International 16(1), 65–70', url: doi('10.1080/10106040108542184') },
  otsu: { authors: 'Otsu, N.', year: 1979, title: 'A threshold selection method from gray-level histograms', where: 'IEEE Transactions on Systems, Man, and Cybernetics 9(1), 62–66', url: doi('10.1109/TSMC.1979.4310076') },
  fisher: { authors: 'Fisher, W. D.', year: 1958, title: 'On grouping for maximum homogeneity', where: 'Journal of the American Statistical Association 53(284), 789–798', url: doi('10.2307/2281952') },
  sezgin: { authors: 'Sezgin, M. and Sankur, B.', year: 2004, title: 'Survey over image thresholding techniques and quantitative performance evaluation', where: 'Journal of Electronic Imaging 13(1), 146–165', url: doi('10.1117/1.1631315') },
  ji: { authors: 'Ji, L., Zhang, L. and Wylie, B.', year: 2009, title: 'Analysis of dynamic thresholds for the normalized difference water index', where: 'Photogrammetric Engineering and Remote Sensing 75(11), 1307–1317', url: doi('10.14358/PERS.75.11.1307') },
  reis: { authors: 'Reis, L. G. d. M. and others', year: 2021, title: 'Uncertainties involved in the use of thresholds for the detection of water bodies in multitemporal analysis from Landsat-8 and Sentinel-2 images', where: 'Sensors 21(22), 7494', url: doi('10.3390/s21227494'), free: true },
  rosenfeld: { authors: 'Rosenfeld, A. and Pfaltz, J. L.', year: 1966, title: 'Sequential operations in digital picture processing', where: 'Journal of the ACM 13(4), 471–494', url: 'https://www.cs.virginia.edu/~jlp/66.sequential.op.pdf', free: true },
  usgsNdvi: { authors: 'United States Geological Survey', year: 2018, title: 'NDVI, the foundation for remote sensing phenology', where: 'USGS, Remote Sensing Phenology', url: 'https://www.usgs.gov/special-topics/remote-sensing-phenology/science/ndvi-foundation-remote-sensing-phenology', free: true },
  faoSoil: { authors: 'FAO', year: 2006, title: 'Guidelines for soil description, 4th edition', where: 'Food and Agriculture Organization of the United Nations, Rome', url: 'https://www.fao.org/4/a0541e/a0541e.pdf', free: true },
  mcfeeters: { authors: 'McFeeters, S. K.', year: 1996, title: 'The use of the Normalized Difference Water Index (NDWI) in the delineation of open water features', where: 'International Journal of Remote Sensing 17(7), 1425–1432', url: doi('10.1080/01431169608948714') },
  gao: { authors: 'Gao, B.-C.', year: 1996, title: 'NDWI: A normalized difference water index for remote sensing of vegetation liquid water from space', where: 'Remote Sensing of Environment 58(3), 257–266', url: doi('10.1016/S0034-4257(96)00067-3') },
  rikimaru: { authors: 'Rikimaru, A., Roy, P. S. and Miyatake, S.', year: 2002, title: 'Tropical forest cover density mapping', where: 'Tropical Ecology 43(1), 39–47', url: 'https://agris.fao.org/search/en/records/6472425fe17b74d2224f1a1f' },
  stott: { authors: 'Stott, D.', year: 2017, title: 'Improving contrast for the detection of archaeological vegetation marks using optical remote sensing techniques', where: 'PhD thesis, University of Leeds', url: 'https://etheses.whiterose.ac.uk/18101/', free: true },
  matsushita: { authors: 'Matsushita, B., Yang, W., Chen, J., Onda, Y. and Qiu, G.', year: 2007, title: 'Sensitivity of the Enhanced Vegetation Index (EVI) and Normalized Difference Vegetation Index (NDVI) to topographic effects: A case study in high-density cypress forest', where: 'Sensors 7(11), 2636–2651', url: doi('10.3390/s7112636'), free: true },
  chenSlopes: { authors: 'Chen, R., Yin, G., Liu, G., Li, J. and Verger, A.', year: 2020, title: 'Evaluation and normalization of topographic effects on vegetation indices', where: 'Remote Sensing 12(14), 2290', url: doi('10.3390/rs12142290'), free: true },
  madeira: { authors: 'Madeira, J., Bedidi, A., Cervelle, B., Pouget, M. and Flay, N.', year: 1997, title: 'Visible spectrometric indices of hematite (Hm) and goethite (Gt) content in lateritic soils: the application of a Thematic Mapper (TM) image for soil-mapping in Brasilia, Brazil', where: 'International Journal of Remote Sensing 18(13), 2835–2852', url: doi('10.1080/014311697217369') },
  dogan: { authors: 'Dogan, H. M.', year: 2009, title: 'Mineral composite assessment of Kelkit River Basin in Turkey by means of remote sensing', where: 'Journal of Earth System Science 118(6), 701–710', url: doi('10.1007/s12040-009-0059-9') },
  key: { authors: 'Key, C. H. and Benson, N. C.', year: 2006, title: 'Landscape Assessment (LA)', where: 'FIREMON: Fire effects monitoring and inventory system, USDA Forest Service RMRS-GTR-164-CD', url: 'https://research.fs.usda.gov/treesearch/24066', free: true },
  nasirzadehdizaji: { authors: 'Nasirzadehdizaji, R., Balik Sanli, F., Abdikan, S., Cakir, Z., Sekertekin, A. and Ustuner, M.', year: 2019, title: 'Sensitivity analysis of multi-temporal Sentinel-1 SAR parameters to crop height and canopy coverage', where: 'Applied Sciences 9(4), 655', url: doi('10.3390/app9040655'), free: true },
  horn: { authors: 'Horn, B. K. P.', year: 1981, title: 'Hill shading and the reflectance map', where: 'Proceedings of the IEEE 69(1), 14–47', url: doi('10.1109/PROC.1981.11918') },
  hesse: { authors: 'Hesse, R.', year: 2010, title: 'LiDAR-derived Local Relief Models: a new tool for archaeological prospection', where: 'Archaeological Prospection 17(2), 67–72', url: doi('10.1002/arp.374') },
  chlorophyll: { authors: 'Gitelson, A. A., Gritz, Y. and Merzlyak, M. N.', year: 2003, title: 'Relationships between leaf chlorophyll content and spectral reflectance and algorithms for non-destructive chlorophyll assessment in higher plant leaves', where: 'Journal of Plant Physiology 160(3), 271–282', url: doi('10.1078/0176-1617-00887') },
  gitelsonGreen: { authors: 'Gitelson, A. A., Kaufman, Y. J. and Merzlyak, M. N.', year: 1996, title: 'Use of a green channel in remote sensing of global vegetation from EOS-MODIS', where: 'Remote Sensing of Environment 58(3), 289–298', url: doi('10.1016/S0034-4257(96)00072-7') },
  gitelsonVisible: { authors: 'Gitelson, A. A., Kaufman, Y. J., Stark, R. and Rundquist, D.', year: 2002, title: 'Novel algorithms for remote estimation of vegetation fraction', where: 'Remote Sensing of Environment 80(1), 76–87', url: doi('10.1016/S0034-4257(01)00289-9') },
  huete: { authors: 'Huete, A., Didan, K., Miura, T., Rodriguez, E. P., Gao, X. and Ferreira, L. G.', year: 2002, title: 'Overview of the radiometric and biophysical performance of the MODIS vegetation indices', where: 'Remote Sensing of Environment 83(1–2), 195–213', url: doi('10.1016/S0034-4257(02)00096-2') },
  hueteSoil: { authors: 'Huete, A. R.', year: 1988, title: 'A soil-adjusted vegetation index (SAVI)', where: 'Remote Sensing of Environment 25(3), 295–309', url: doi('10.1016/0034-4257(88)90106-X') },
  jordan: { authors: 'Jordan, C. F.', year: 1969, title: 'Derivation of leaf-area index from quality of light on the forest floor', where: 'Ecology 50(4), 663–666', url: doi('10.2307/1936256') },
  haboudane: { authors: 'Haboudane, D., Miller, J. R., Pattey, E., Zarco-Tejada, P. J. and Strachan, I. B.', year: 2004, title: 'Hyperspectral vegetation indices and novel algorithms for predicting green LAI of crop canopies: Modeling and validation in the context of precision agriculture', where: 'Remote Sensing of Environment 90(3), 337–352', url: doi('10.1016/j.rse.2003.12.013') },
  pinty: { authors: 'Pinty, B. and Verstraete, M. M.', year: 1992, title: 'GEMI: a non-linear index to monitor global vegetation from satellites', where: 'Vegetatio 101(1), 15–20', url: doi('10.1007/BF00031911') },
  xu: { authors: 'Xu, H.', year: 2006, title: 'Modification of normalised difference water index (NDWI) to enhance open water features in remotely sensed imagery', where: 'International Journal of Remote Sensing 27(14), 3025–3033', url: doi('10.1080/01431160600589179') },
  hall: { authors: 'Hall, D. K., Riggs, G. A. and Salomonson, V. V.', year: 1995, title: 'Development of methods for mapping global snow cover using moderate resolution imaging spectroradiometer data', where: 'Remote Sensing of Environment 54(2), 127–140', url: doi('10.1016/0034-4257(95)00137-P') },
  zha: { authors: 'Zha, Y., Gao, J. and Ni, S.', year: 2003, title: 'Use of normalized difference built-up index in automatically mapping urban areas from TM imagery', where: 'International Journal of Remote Sensing 24(3), 583–594', url: doi('10.1080/01431160304987') },
  tian: { authors: 'Tian, Y., Chen, H., Song, Q. and Zheng, K.', year: 2018, title: 'A novel index for impervious surface area mapping: development and validation', where: 'Remote Sensing 10(10), 1521', url: doi('10.3390/rs10101521'), free: true },
  chuvieco: { authors: 'Chuvieco, E., Martín, M. P. and Palacios, A.', year: 2002, title: 'Assessment of different spectral indices in the red-near-infrared spectral domain for burned land discrimination', where: 'International Journal of Remote Sensing 23(23), 5103–5110', url: doi('10.1080/01431160210153129') },
  cropMarks: { authors: 'Agapiou, A., Hadjimitsis, D. G. and Alexakis, D. D.', year: 2012, title: 'Evaluation of broadband and narrowband vegetation indices for the identification of archaeological crop marks', where: 'Remote Sensing 4(12), 3892–3919', url: doi('10.3390/rs4123892'), free: true },

  // Views
  horning: { authors: 'Horning, N.', year: 2004, title: 'Understanding pixels, bands and channels', where: 'American Museum of Natural History, Center for Biodiversity and Conservation', url: 'https://www.amnh.org/content/download/74350/1391420/file/understanding-pixels-bands-and-channels.pdf', free: true },
  kalloniatis: { authors: 'Kalloniatis, M. and Luu, C.', year: 2007, title: 'The perception of color', where: 'Webvision: The organization of the retina and visual system, NCBI Bookshelf', url: 'https://www.ncbi.nlm.nih.gov/books/NBK11538/', free: true },
  sheffield: { authors: 'Sheffield, C.', year: 1985, title: 'Selecting band combinations from multispectral data', where: 'Photogrammetric Engineering and Remote Sensing 51(6), 681–687', url: 'https://www.asprs.org/wp-content/uploads/pers/1985journal/jun/1985_jun_681-687.pdf', free: true },
  riebeek: { authors: 'Riebeek, H.', year: 2014, title: 'Why is that forest red and that cloud blue? How to interpret a false-color satellite image', where: 'NASA Earth Observatory', url: 'https://science.nasa.gov/earth/earth-observatory/how-to-interpret-a-false-color-satellite-image/', free: true },
  verhoeven: { authors: 'Verhoeven, G. J.', year: 2012, title: 'Near-infrared aerial crop mark archaeology: from its historical use to current digital implementations', where: 'Journal of Archaeological Method and Theory 19(1), 132–160', url: doi('10.1007/s10816-011-9104-5') },
  sabins: { authors: 'Sabins, F. F.', year: 1999, title: 'Remote sensing for mineral exploration', where: 'Ore Geology Reviews 14(3–4), 157–183', url: doi('10.1016/S0169-1368(99)00007-4') },
  esriBands: { authors: 'Butler, K.', year: 2013, title: 'Band combinations for Landsat 8', where: 'ArcGIS Blog, Esri', url: 'https://www.esri.com/arcgis-blog/products/product/imagery/band-combinations-for-landsat-8/', free: true },
  gisGeography: { authors: 'GISGeography', year: 2024, title: 'Sentinel 2 Bands and Combinations', where: 'GIS Geography', url: 'https://gisgeography.com/sentinel-2-bands-combinations/', free: true },
  horningMixes: { authors: 'Horning, N.', year: 2004, title: 'Selecting the appropriate band combination for an RGB image using Landsat imagery', where: 'American Museum of Natural History, Center for Biodiversity and Conservation', url: 'https://www.amnh.org/content/download/74355/1391463/file/selecting-the-appropriate-band-combination-for-an-rgb-image-using-landsat-imagery.pdf', free: true },
  poursanidis: { authors: 'Poursanidis, D., Traganos, D., Reinartz, P. and Chrysoulakis, N.', year: 2019, title: 'On the use of Sentinel-2 for coastal habitat mapping and satellite-derived bathymetry estimation using downscaled coastal aerosol band', where: 'International Journal of Applied Earth Observation and Geoinformation 80, 58–70', url: 'https://elib.dlr.de/127928/', free: true },
  london: { authors: 'Voiland, A.', year: 2012, title: 'The many hues of London', where: 'NASA Earth Observatory', url: 'https://science.nasa.gov/earth/earth-observatory/the-many-hues-of-london-78669/', free: true },
  delegido: { authors: 'Delegido, J., Verrelst, J., Alonso, L. and Moreno, J.', year: 2011, title: 'Evaluation of Sentinel-2 red-edge bands for empirical estimation of green LAI and chlorophyll content', where: 'Sensors 11(7), 7063–7081', url: doi('10.3390/s110707063'), free: true },
  sarHandbook: { authors: 'Flores-Anderson, A. I., Herndon, K. E., Thapa, R. B. and Cherrington, E. (editors)', year: 2019, title: 'The SAR Handbook: Comprehensive methodologies for forest monitoring and biomass estimation', where: 'NASA and SERVIR', url: 'https://earthdata.nasa.gov/learn/earth-observation-data-basics/sar-handbook', free: true },
  mark: { authors: 'Mark, R.', year: 1992, title: 'Multidirectional, oblique-weighted, shaded-relief image of the Island of Hawaii', where: 'US Geological Survey Open-File Report 92-422', url: 'https://pubs.usgs.gov/publication/ofr92422', free: true },
  kokalj: { authors: 'Kokalj, Ž. and Hesse, R.', year: 2017, title: 'Airborne laser scanning raster data visualization: A guide to good practice', where: 'Založba ZRC, Ljubljana', url: 'https://omp.zrc-sazu.si/zalozba/catalog/book/824', free: true },
  challis: { authors: 'Challis, K., Forlin, P. and Kincey, M.', year: 2011, title: 'A generic toolkit for the visualization of archaeological features on airborne LiDAR elevation data', where: 'Archaeological Prospection 18(4), 279–289', url: doi('10.1002/arp.421') },
  kokaljSomrak: { authors: 'Kokalj, Ž. and Somrak, M.', year: 2019, title: 'Why not a single image? Combining visualizations to facilitate fieldwork and on-screen mapping', where: 'Remote Sensing 11(7), 747', url: doi('10.3390/rs11070747'), free: true },
  crameri: { authors: 'Crameri, F., Shephard, G. E. and Heron, P. J.', year: 2020, title: 'The misuse of colour in science communication', where: 'Nature Communications 11, 5444', url: doi('10.1038/s41467-020-19160-7'), free: true },
  kokaly: { authors: 'Kokaly, R. F. and others', year: 2017, title: 'USGS Spectral Library Version 7', where: 'US Geological Survey Data Series 1035', url: 'https://pubs.usgs.gov/publication/ds1035', free: true },

  // Highlight
  agapiou: { authors: 'Agapiou, A., Alexakis, D., Sarris, A. and Hadjimitsis, D.', year: 2013, title: 'Orthogonal equations of multi-spectral satellite imagery for the identification of un-excavated archaeological sites', where: 'Remote Sensing 5(12), 6560–6586', url: doi('10.3390/rs5126560'), free: true },
  lasaponara: { authors: 'Lasaponara, R. and Masini, N.', year: 2007, title: 'Detection of archaeological crop marks by using satellite QuickBird multispectral imagery', where: 'Journal of Archaeological Science 34(2), 214–221', url: doi('10.1016/j.jas.2006.04.014') },
  green: { authors: 'Green, A. A., Berman, M., Switzer, P. and Craig, M. D.', year: 1988, title: 'A transformation for ordering multispectral data in terms of image quality with implications for noise removal', where: 'IEEE Transactions on Geoscience and Remote Sensing 26(1), 65–74', url: doi('10.1109/36.3001') },
  cerra: { authors: 'Cerra, D., Agapiou, A., Cavalli, R. M. and Sarris, A.', year: 2018, title: 'An objective assessment of hyperspectral indicators for the detection of buried archaeological relics', where: 'Remote Sensing 10(4), 500', url: doi('10.3390/rs10040500'), free: true },
  penaVillasenin: { authors: 'Peña-Villasenín, S., Gil-Docampo, M. and Ortiz-Sanz, J.', year: 2024, title: 'Hidden archaeological remains in heterogeneous vegetation: a crop marks study in fortified settlements of northwestern Iberian Peninsula', where: 'Remote Sensing 16(21), 3923', url: doi('10.3390/rs16213923'), free: true },
  jolliffe: { authors: 'Jolliffe, I. T. and Cadima, J.', year: 2016, title: 'Principal component analysis: a review and recent developments', where: 'Philosophical Transactions of the Royal Society A 374, 20150202', url: doi('10.1098/rsta.2015.0202'), free: true },
  lauricella: { authors: 'Lauricella, A., Cannon, J., Branting, S. and Hammer, E.', year: 2017, title: 'Semi-automated detection of looting in Afghanistan using multispectral imagery and principal component analysis', where: 'Antiquity 91(359), 1344–1355', url: doi('10.15184/aqy.2017.90') },
  eklundh: { authors: 'Eklundh, L. and Singh, A.', year: 1993, title: 'A comparative analysis of standardised and unstandardised Principal Components Analysis in remote sensing', where: 'International Journal of Remote Sensing 14(7), 1359–1370', url: doi('10.1080/01431169308953962') },
  montero: { authors: 'Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Söchting, M. and Wieneke, S.', year: 2023, title: 'A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research', where: 'Scientific Data 10, 197', url: doi('10.1038/s41597-023-02096-0'), free: true },

  // Group
  lloyd: { authors: 'Lloyd, S.', year: 1982, title: 'Least squares quantization in PCM', where: 'IEEE Transactions on Information Theory 28(2), 129–137', url: doi('10.1109/TIT.1982.1056489') },
  arthur: { authors: 'Arthur, D. and Vassilvitskii, S.', year: 2007, title: 'k-means++: The advantages of careful seeding', where: 'Proceedings of the 18th ACM-SIAM Symposium on Discrete Algorithms, 1027–1035', url: 'https://theory.stanford.edu/~sergei/papers/kMeansPP-soda.pdf', free: true },
  jain: { authors: 'Jain, A. K.', year: 2010, title: 'Data clustering: 50 years beyond K-means', where: 'Pattern Recognition Letters 31(8), 651–666', url: doi('10.1016/j.patrec.2009.09.011') },
  tibshirani: { authors: 'Tibshirani, R., Walther, G. and Hastie, T.', year: 2001, title: 'Estimating the number of clusters in a data set via the gap statistic', where: 'Journal of the Royal Statistical Society Series B 63(2), 411–423', url: doi('10.1111/1467-9868.00293') },

  // Teach
  breiman: { authors: 'Breiman, L.', year: 2001, title: 'Random forests', where: 'Machine Learning 45(1), 5–32', url: doi('10.1023/A:1010933404324') },
  belgiu: { authors: 'Belgiu, M. and Drăguţ, L.', year: 2016, title: 'Random forest in remote sensing: A review of applications and future directions', where: 'ISPRS Journal of Photogrammetry and Remote Sensing 114, 24–31', url: doi('10.1016/j.isprsjprs.2016.01.011') },
  orengoMounds: { authors: 'Orengo, H. A., Conesa, F. C., Garcia-Molsosa, A., Lobo, A., Green, A. S., Madella, M. and Petrie, C. A.', year: 2020, title: 'Automated detection of archaeological mounds using machine-learning classification of multisensor and multitemporal satellite data', where: 'Proceedings of the National Academy of Sciences 117(31), 18240–18250', url: doi('10.1073/pnas.2005583117'), free: true },
  probst: { authors: 'Probst, P. and Boulesteix, A.-L.', year: 2018, title: 'To tune or not to tune the number of trees in random forest', where: 'Journal of Machine Learning Research 18(181), 1–18', url: 'https://www.jmlr.org/papers/v18/17-269.html', free: true },
  strobl: { authors: 'Strobl, C., Boulesteix, A.-L., Zeileis, A. and Hothorn, T.', year: 2007, title: 'Bias in random forest variable importance measures: Illustrations, sources and a solution', where: 'BMC Bioinformatics 8, 25', url: doi('10.1186/1471-2105-8-25'), free: true },
  millard: { authors: 'Millard, K. and Richardson, M.', year: 2015, title: 'On the importance of training data sample selection in random forest image classification: A case study in peatland ecosystem mapping', where: 'Remote Sensing 7(7), 8489–8515', url: doi('10.3390/rs70708489'), free: true },
  palFoody: { authors: 'Pal, M. and Foody, G. M.', year: 2010, title: 'Feature selection for classification of hyperspectral data by SVM', where: 'IEEE Transactions on Geoscience and Remote Sensing 48(5), 2297–2307', url: doi('10.1109/TGRS.2009.2039484') },
  huang: { authors: 'Huang, X., Lu, Q., Zhang, L. and Plaza, A.', year: 2014, title: 'New postprocessing methods for remote sensing image classification: A systematic study', where: 'IEEE Transactions on Geoscience and Remote Sensing 52(11), 7140–7159', url: doi('10.1109/TGRS.2014.2308192') },
  cortes: { authors: 'Cortes, C. and Vapnik, V.', year: 1995, title: 'Support-vector networks', where: 'Machine Learning 20(3), 273–297', url: doi('10.1007/BF00994018') },
  mountrakis: { authors: 'Mountrakis, G., Im, J. and Ogole, C.', year: 2011, title: 'Support vector machines in remote sensing: A review', where: 'ISPRS Journal of Photogrammetry and Remote Sensing 66(3), 247–259', url: doi('10.1016/j.isprsjprs.2010.11.001') },
  sheykhmousa: { authors: 'Sheykhmousa, M., Mahdianpari, M., Ghanbari, H., Mohammadimanesh, F., Ghamisi, P. and Homayouni, S.', year: 2020, title: 'Support vector machine versus random forest for remote sensing image classification: A meta-analysis and systematic review', where: 'IEEE Journal of Selected Topics in Applied Earth Observations and Remote Sensing 13, 6308–6325', url: doi('10.1109/JSTARS.2020.3026724'), free: true },
  thabeng: { authors: 'Thabeng, O. L., Adam, E. and Merlo, S.', year: 2023, title: 'Evaluating the performance of geographic object-based image analysis in mapping archaeological landscapes previously occupied by farming communities: A case of Shashi–Limpopo Confluence Area', where: 'Remote Sensing 15(23), 5491', url: doi('10.3390/rs15235491'), free: true },
  fan: { authors: 'Fan, R.-E., Chen, P.-H. and Lin, C.-J.', year: 2005, title: 'Working set selection using second order information for training support vector machines', where: 'Journal of Machine Learning Research 6, 1889–1918', url: 'https://jmlr.org/papers/v6/fan05a.html', free: true },
  varma: { authors: 'Varma, S. and Simon, R.', year: 2006, title: 'Bias in error estimation when using cross-validation for model selection', where: 'BMC Bioinformatics 7, 91', url: doi('10.1186/1471-2105-7-91'), free: true },
  hsu: { authors: 'Hsu, C.-W., Chang, C.-C. and Lin, C.-J.', year: 2003, title: 'A practical guide to support vector classification', where: 'National Taiwan University, updated since', url: 'https://www.csie.ntu.edu.tw/~cjlin/papers/guide/guide.pdf', free: true },
  lin: { authors: 'Lin, H.-T., Lin, C.-J. and Weng, R. C.', year: 2007, title: 'A note on Platt’s probabilistic outputs for support vector machines', where: 'Machine Learning 68(3), 267–276', url: doi('10.1007/s10994-007-5018-6') },
  price: { authors: 'Price, D., Knerr, S., Personnaz, L. and Dreyfus, G.', year: 1994, title: 'Pairwise neural network classifiers with probabilistic outputs', where: 'Advances in Neural Information Processing Systems 7', url: 'https://proceedings.neurips.cc/paper_files/paper/1994/hash/210f760a89db30aa72ca258a3483cc7f-Abstract.html', free: true },
  guyon: { authors: 'Guyon, I., Weston, J., Barnhill, S. and Vapnik, V.', year: 2002, title: 'Gene selection for cancer classification using support vector machines', where: 'Machine Learning 46, 389–422', url: doi('10.1023/A:1012487302797') },
  khatami: { authors: 'Khatami, R., Mountrakis, G. and Stehman, S. V.', year: 2016, title: 'A meta-analysis of remote sensing research on supervised pixel-based land-cover image classification processes: General guidelines for practitioners and future research', where: 'Remote Sensing of Environment 177, 89–100', url: doi('10.1016/j.rse.2016.02.028') },
  rodriguez: { authors: 'Rodríguez, J. J., Kuncheva, L. I. and Alonso, C. J.', year: 2006, title: 'Rotation Forest: A new classifier ensemble method', where: 'IEEE Transactions on Pattern Analysis and Machine Intelligence 28(10), 1619–1630', url: 'https://lucykuncheva.co.uk/papers/jrlkcatpami06.pdf', free: true },
  haralick: { authors: 'Haralick, R. M., Shanmugam, K. and Dinstein, I.', year: 1973, title: 'Textural features for image classification', where: 'IEEE Transactions on Systems, Man, and Cybernetics SMC-3(6), 610–621', url: doi('10.1109/TSMC.1973.4309314') },
  rolf: { authors: 'Rolf, E., Proctor, J., Carleton, T., Bolliger, I., Shankar, V., Ishihara, M., Recht, B. and Hsiang, S.', year: 2021, title: 'A generalizable and accessible approach to machine learning with global satellite imagery', where: 'Nature Communications 12, 4392', url: doi('10.1038/s41467-021-24638-z'), free: true },
  meyer: { authors: 'Meyer, H. and Pebesma, E.', year: 2021, title: 'Predicting into unknown space? Estimating the area of applicability of spatial prediction models', where: 'Methods in Ecology and Evolution 12(9), 1620–1633', url: doi('10.1111/2041-210X.13650'), free: true },
  knorn: { authors: 'Knorn, J., Rabe, A., Radeloff, V. C., Kuemmerle, T., Kozak, J. and Hostert, P.', year: 2009, title: 'Land cover mapping of large areas using chain classification of neighboring Landsat satellite images', where: 'Remote Sensing of Environment 113(5), 957–964', url: doi('10.1016/j.rse.2009.01.010') },
  woodcockForest: { authors: 'Woodcock, C. E., Macomber, S. A., Pax-Lenney, M. and Cohen, W. B.', year: 2001, title: 'Monitoring large areas for forest change using Landsat: Generalization across space, time and Landsat sensors', where: 'Remote Sensing of Environment 78, 194–203', url: 'https://digitalcommons.unl.edu/usdafsfacpub/171', free: true },
  deepness: { authors: 'Aszkowski, P., Ptak, B., Kraft, M., Pieczyński, D. and Drapikowski, P.', year: 2023, title: 'Deepness: Deep neural remote sensing plugin for QGIS', where: 'SoftwareX 23, 101495', url: doi('10.1016/j.softx.2023.101495'), free: true },
  olofsson: { authors: 'Olofsson, P., Foody, G. M., Herold, M., Stehman, S. V., Woodcock, C. E. and Wulder, M. A.', year: 2014, title: 'Good practices for estimating area and assessing accuracy of land change', where: 'Remote Sensing of Environment 148, 42–57', url: doi('10.1016/j.rse.2014.02.015') },

  // Testing a map
  stehman: { authors: 'Stehman, S. V.', year: 2014, title: 'Estimating area and map accuracy for stratified random sampling when the strata are different from the map classes', where: 'International Journal of Remote Sensing 35, 4923–4939', url: doi('10.1080/01431161.2014.930207') },
  stehmanFoody: { authors: 'Stehman, S. V. and Foody, G. M.', year: 2019, title: 'Key issues in rigorous accuracy assessment of land cover products', where: 'Remote Sensing of Environment 231, 111199', url: doi('10.1016/j.rse.2019.05.018') },
  stehmanWickham: { authors: 'Stehman, S. V. and Wickham, J.', year: 2020, title: 'A guide for evaluating and reporting map data quality', where: 'Landscape Ecology 35, 1263–1267', url: doi('10.1007/s10980-020-01029-1'), free: true },
  congalton: { authors: 'Congalton, R. G.', year: 1991, title: 'A review of assessing the accuracy of classifications of remotely sensed data', where: 'Remote Sensing of Environment 37(1), 35–46', url: doi('10.1016/0034-4257(91)90048-B') },
  foodyKappa: { authors: 'Foody, G. M.', year: 2020, title: 'Explaining the unsuitability of the kappa coefficient in the assessment and comparison of the accuracy of thematic maps obtained by image classification', where: 'Remote Sensing of Environment 239, 111630', url: doi('10.1016/j.rse.2019.111630') },
  foodyHarsh: { authors: 'Foody, G. M.', year: 2008, title: 'Harshness in image classification accuracy assessment', where: 'International Journal of Remote Sensing 29(11)', url: doi('10.1080/01431160701442120') },
  pontius: { authors: 'Pontius, R. G. and Millones, M.', year: 2011, title: 'Death to Kappa: birth of quantity disagreement and allocation disagreement for accuracy assessment', where: 'International Journal of Remote Sensing 32(15), 4407–4429', url: doi('10.1080/01431161.2011.552923') },
  karasiak: { authors: 'Karasiak, N., Dejoux, J.-F., Monteil, C. and Sheeren, D.', year: 2022, title: 'Spatial dependence between training and test sets: another pitfall of classification accuracy assessment in remote sensing', where: 'Machine Learning 111, 2715–2740', url: doi('10.1007/s10994-021-05972-1') },

  // Compare
  singh: { authors: 'Singh, A.', year: 1989, title: 'Digital change detection techniques using remotely-sensed data', where: 'International Journal of Remote Sensing 10(6), 989–1003', url: doi('10.1080/01431168908903939') },
  casana: { authors: 'Casana, J. and Laugier, E. J.', year: 2017, title: 'Satellite imagery-based monitoring of archaeological site damage in the Syrian civil war', where: 'PLOS ONE 12(11), e0188589', url: doi('10.1371/journal.pone.0188589'), free: true },
  lu: { authors: 'Lu, D., Mausel, P., Brondízio, E. and Moran, E.', year: 2004, title: 'Change detection techniques', where: 'International Journal of Remote Sensing 25(12), 2365–2401', url: doi('10.1080/0143116031000139863') },
  schott: { authors: 'Schott, J. R., Salvaggio, C. and Volchok, W. J.', year: 1988, title: 'Radiometric scene normalization using pseudoinvariant features', where: 'Remote Sensing of Environment 26(1), 1–16', url: doi('10.1016/0034-4257(88)90116-2') },
  chavez: { authors: 'Chavez, P. S.', year: 1988, title: 'An improved dark-object subtraction technique for atmospheric scattering correction of multispectral data', where: 'Remote Sensing of Environment 24(3), 459–479', url: doi('10.1016/0034-4257(88)90019-3') },
  rousseeuw: { authors: 'Rousseeuw, P. J. and Croux, C.', year: 1993, title: 'Alternatives to the median absolute deviation', where: 'Journal of the American Statistical Association 88(424), 1273–1283', url: doi('10.1080/01621459.1993.10476408') },

  // Shapes
  kessy: { authors: 'Kessy, A., Lewin, A. and Strimmer, K.', year: 2018, title: 'Optimal whitening and decorrelation', where: 'The American Statistician 72(4), 309–314', url: doi('10.1080/00031305.2016.1277159') },
  verhagen: { authors: 'Verhagen, P. and Drăguţ, L.', year: 2012, title: 'Object-based landform delineation and classification from DEMs for archaeological predictive mapping', where: 'Journal of Archaeological Science 39(3), 698–703', url: 'https://research.vu.nl/en/publications/object-based-landform-delineation-and-classification-from-dems-fo/' },
  achanta: { authors: 'Achanta, R. and Süsstrunk, S.', year: 2017, title: 'Superpixels and polygons using simple non-iterative clustering', where: 'IEEE Conference on Computer Vision and Pattern Recognition, 4651–4660', url: 'https://openaccess.thecvf.com/content_cvpr_2017/html/Achanta_Superpixels_and_Polygons_CVPR_2017_paper.html', free: true },
  beaulieu: { authors: 'Beaulieu, J.-M. and Goldberg, M.', year: 1989, title: 'Hierarchy in picture segmentation: a stepwise optimization approach', where: 'IEEE Transactions on Pattern Analysis and Machine Intelligence 11(2), 150–163', url: doi('10.1109/34.16711') },
  koepfler: { authors: 'Koepfler, G., Lopez, C. and Morel, J. M.', year: 1994, title: 'A multiscale algorithm for image segmentation by variational method', where: 'SIAM Journal on Numerical Analysis 31(1), 282–299', url: doi('10.1137/0731015') },
  rosin: { authors: 'Rosin, P. L.', year: 1999, title: 'Measuring rectangularity', where: 'Machine Vision and Applications 11(4), 191–196', url: doi('10.1007/s001380050101') },
  trier: { authors: 'Trier, Ø. D., Larsen, S. Ø. and Solberg, R.', year: 2009, title: 'Automatic detection of circular structures in high-resolution satellite images of agricultural land', where: 'Archaeological Prospection 16(1), 1–15', url: doi('10.1002/arp.339') },
  zingman: { authors: 'Zingman, I., Saupe, D., Penatti, O. A. B. and Lambers, K.', year: 2016, title: 'Detection of fragmented rectangular enclosures in very high resolution remote sensing images', where: 'IEEE Transactions on Geoscience and Remote Sensing 54(8), 4580–4593', url: 'https://scholarlypublications.universiteitleiden.nl/handle/1887/3156937', free: true },
  zunic: { authors: 'Žunić, J., Hirota, K. and Rosin, P. L.', year: 2010, title: 'A Hu moment invariant as a shape circularity measure', where: 'Pattern Recognition 43(1), 47–57', url: doi('10.1016/j.patcog.2009.06.017') },
  stojmenovic: { authors: 'Stojmenović, M. and Žunić, J.', year: 2008, title: 'Measuring elongation from shape boundary', where: 'Journal of Mathematical Imaging and Vision 30(1), 73–85', url: doi('10.1007/s10851-007-0039-0') },
  woodcock: { authors: 'Woodcock, C. E. and Strahler, A. H.', year: 1987, title: 'The factor of scale in remote sensing', where: 'Remote Sensing of Environment 21(3), 311–332', url: doi('10.1016/0034-4257(87)90015-0') },

  // Outline
  kirillov: { authors: 'Kirillov, A. and others', year: 2023, title: 'Segment Anything', where: 'IEEE/CVF International Conference on Computer Vision, 4015–4026', url: 'https://openaccess.thecvf.com/content/ICCV2023/html/Kirillov_Segment_Anything_ICCV_2023_paper.html', free: true },
  mobileSam: { authors: 'Zhang, C., Han, D., Qiao, Y., Kim, J. U., Bae, S.-H., Lee, S. and Hong, C. S.', year: 2023, title: 'Faster Segment Anything: Towards lightweight SAM for mobile applications', where: 'arXiv 2306.14289', url: 'https://arxiv.org/abs/2306.14289', free: true },
  osco: { authors: 'Osco, L. P., Wu, Q., de Lemos, E. L., Gonçalves, W. N., Ramos, A. P. M., Li, J. and Marcato Junior, J.', year: 2023, title: 'The Segment Anything Model (SAM) for remote sensing applications: From zero to one shot', where: 'International Journal of Applied Earth Observation and Geoinformation 124, 103540', url: doi('10.1016/j.jag.2023.103540'), free: true },
  jiSam: { authors: 'Ji, W., Li, J., Bi, Q., Liu, T., Li, W. and Cheng, L.', year: 2024, title: 'Segment Anything is not always perfect: An investigation of SAM on different real-world applications', where: 'Machine Intelligence Research 21(4), 617–630', url: doi('10.1007/s11633-023-1385-0'), free: true },
  landauer: { authors: 'Landauer, J. and Klassen, S.', year: 2025, title: 'Visual foundation models for archaeological remote sensing: A zero-shot approach', where: 'Geomatics 5(4), 52', url: doi('10.3390/geomatics5040052'), free: true },
  somrak: { authors: 'Somrak, M., Džeroski, S. and Kokalj, Ž.', year: 2020, title: 'Learning to classify structures in ALS-derived visualizations of ancient Maya settlements with CNN', where: 'Remote Sensing 12(14), 2215', url: doi('10.3390/rs12142215'), free: true },
  quintus: { authors: 'Quintus, S., Day, S. S. and Smith, N. J.', year: 2017, title: 'The efficacy and analytical importance of manual feature extraction using lidar datasets', where: 'Advances in Archaeological Practice 5(4), 351–364', url: doi('10.1017/aap.2017.13') },

  // Find alike
  maninis: { authors: 'Maninis, K.-K. and others', year: 2025, title: 'TIPS: Text-Image Pretraining with Spatial awareness', where: 'International Conference on Learning Representations', url: 'https://arxiv.org/abs/2410.16512', free: true },
  guo: { authors: 'Guo, J. and others', year: 2025, title: 'DeepAndes: A self-supervised vision foundation model for multispectral remote sensing imagery of the Andes', where: 'IEEE Journal of Selected Topics in Applied Earth Observations and Remote Sensing 18, 26983–26999', url: doi('10.1109/JSTARS.2025.3619423'), free: true },
  manning: { authors: 'Manning, C. D., Raghavan, P. and Schütze, H.', year: 2008, title: 'Introduction to Information Retrieval', where: 'Cambridge University Press, chapter 9', url: 'https://nlp.stanford.edu/IR-book/html/htmledition/the-rocchio71-algorithm-1.html', free: true },
  corley: { authors: 'Corley, I., Robinson, C., Dodhia, R., Lavista Ferres, J. M. and Najafirad, P.', year: 2024, title: 'Revisiting pre-trained remote sensing model benchmarks: Resizing and normalization matters', where: 'IEEE/CVF Conference on Computer Vision and Pattern Recognition Workshops, 3162–3172', url: 'https://openaccess.thecvf.com/content/CVPR2024W/PBVS/html/Corley_Revisiting_Pre-trained_Remote_Sensing_Model_Benchmarks_Resizing_and_Normalization_Matters_CVPRW_2024_paper.html', free: true },
  rui: { authors: 'Rui, Y., Huang, T. S., Ortega, M. and Mehrotra, S.', year: 1998, title: 'Relevance feedback: a power tool for interactive content-based image retrieval', where: 'IEEE Transactions on Circuits and Systems for Video Technology 8(5), 644–655', url: doi('10.1109/76.718510') },
  demir: { authors: 'Demir, B. and Bruzzone, L.', year: 2015, title: 'A novel active learning method in relevance feedback for content-based remote sensing image retrieval', where: 'IEEE Transactions on Geoscience and Remote Sensing 53(5), 2323–2334', url: doi('10.1109/TGRS.2014.2358804') },
  blair: { authors: 'Blair, D. C. and Maron, M. E.', year: 1985, title: 'An evaluation of retrieval effectiveness for a full-text document-retrieval system', where: 'Communications of the ACM 28(3), 289–299', url: doi('10.1145/3166.3197') },

  // Find by name
  carion: { authors: 'Carion, N. and others', year: 2026, title: 'SAM 3: Segment Anything with Concepts', where: 'International Conference on Learning Representations', url: 'https://arxiv.org/abs/2511.16719', free: true },
  dabaja: { authors: 'Dabaja, M. and Celik, T.', year: 2026, title: 'Promptable Concept Segmentation from Above: Evaluating Zero-Shot Textual and Visual Prompting of SAM 3 in Remote Sensing', where: 'arXiv 2607.09583', url: 'https://arxiv.org/abs/2607.09583', free: true },
  zeng: { authors: 'Zeng, C., Jiang, Y., Gao, G., Wang, S., Danier, D., Zhu, B., Rudinac, S., Bull, D. and Zhang, F.', year: 2026, title: 'SAM3-LiteText: An Anatomical Study of the SAM3 Text Encoder for Efficient Vision-Language Segmentation', where: 'arXiv 2602.12173', url: 'https://arxiv.org/abs/2602.12173', free: true },

  // Find unusual
  taitano: { authors: 'Taitano, Y. P., Geier, B. A. and Bauer, K. W.', year: 2010, title: 'A locally adaptable iterative RX detector', where: 'EURASIP Journal on Advances in Signal Processing 2010, 341908', url: doi('10.1155/2010/341908'), free: true },
  reed: { authors: 'Reed, I. S. and Yu, X.', year: 1990, title: 'Adaptive multiple-band CFAR detection of an optical pattern with unknown spectral distribution', where: 'IEEE Transactions on Acoustics, Speech, and Signal Processing 38(10), 1760–1770', url: doi('10.1109/29.60107') },
  matteoli: { authors: 'Matteoli, S., Diani, M. and Corsini, G.', year: 2010, title: 'A tutorial overview of anomaly detection in hyperspectral images', where: 'IEEE Aerospace and Electronic Systems Magazine 25(7), 5–28', url: doi('10.1109/MAES.2010.5546306') },
  tilton: { authors: 'Tilton, J. C., Comer, D. C., Priebe, C. E., Sussman, D. and Chen, L.', year: 2012, title: 'Refinement of a method for identifying probable archaeological sites from remotely sensed data', where: 'NASA Goddard Space Flight Center', url: 'https://ntrs.nasa.gov/citations/20120011782', free: true },
  changChiang: { authors: 'Chang, C.-I. and Chiang, S.-S.', year: 2002, title: 'Anomaly detection and classification for hyperspectral imagery', where: 'IEEE Transactions on Geoscience and Remote Sensing 40(6), 1314–1325', url: doi('10.1109/TGRS.2002.800280') },
  liuChang: { authors: 'Liu, W.-M. and Chang, C.-I.', year: 2013, title: 'Multiple-window anomaly detection for hyperspectral imagery', where: 'IEEE Journal of Selected Topics in Applied Earth Observations and Remote Sensing 6(2), 644–658', url: doi('10.1109/JSTARS.2013.2239959') },

  // Find material
  manolakis: { authors: 'Manolakis, D., Marden, D. and Shaw, G. A.', year: 2003, title: 'Hyperspectral image processing for automatic target detection applications', where: 'Lincoln Laboratory Journal 14(1), 79–116', url: 'https://archive.ll.mit.edu/publications/journal/pdf/vol14_no1/14_1hyperspectralprocessing.pdf', free: true },
  kraut: { authors: 'Kraut, S., Scharf, L. L. and McWhorter, L. T.', year: 2001, title: 'Adaptive subspace detectors', where: 'IEEE Transactions on Signal Processing 49(1), 1–16', url: doi('10.1109/78.890324') },
  sivitskis: { authors: 'Sivitskis, A. J., Lehner, J. W., Harrower, M. J. and others', year: 2019, title: 'Detecting and mapping slag heaps at ancient copper production sites in Oman', where: 'Remote Sensing 11(24), 3014', url: doi('10.3390/rs11243014'), free: true },
  manolakisBest: { authors: 'Manolakis, D., Lockwood, R., Cooley, T. and Jacobson, J.', year: 2009, title: 'Is there a best hyperspectral detection algorithm?', where: 'Algorithms and Technologies for Multispectral, Hyperspectral, and Ultraspectral Imagery XV, Proceedings of SPIE 7334, 733402', url: doi('10.1117/12.816917') },

  // Unmix
  keshava: { authors: 'Keshava, N. and Mustard, J. F.', year: 2002, title: 'Spectral unmixing', where: 'IEEE Signal Processing Magazine 19(1), 44–57', url: doi('10.1109/79.974727') },
  small: { authors: 'Small, C. and Sousa, D.', year: 2022, title: 'The Sentinel 2 MSI spectral mixing space', where: 'Remote Sensing 14(22), 5748', url: doi('10.3390/rs14225748'), free: true },
  heinz: { authors: 'Heinz, D. C. and Chang, C.-I.', year: 2001, title: 'Fully constrained least squares linear spectral mixture analysis method for material quantification in hyperspectral imagery', where: 'IEEE Transactions on Geoscience and Remote Sensing 39(3), 529–545', url: doi('10.1109/36.911111') },
  winter: { authors: 'Winter, M. E.', year: 1999, title: 'N-FINDR: an algorithm for fast autonomous spectral end-member determination in hyperspectral data', where: 'Imaging Spectrometry V, Proceedings of SPIE 3753, 266–275', url: doi('10.1117/12.366289') },
  zortea: { authors: 'Zortea, M. and Plaza, A.', year: 2009, title: 'Spatial preprocessing for endmember extraction', where: 'IEEE Transactions on Geoscience and Remote Sensing 47(8), 2679–2693', url: doi('10.1109/TGRS.2009.2014945') },
  changDu: { authors: 'Chang, C.-I. and Du, Q.', year: 2004, title: 'Estimation of number of spectrally distinct signal sources in hyperspectral imagery', where: 'IEEE Transactions on Geoscience and Remote Sensing 42(3), 608–619', url: doi('10.1109/TGRS.2003.819189') },
  somers: { authors: 'Somers, B., Asner, G. P., Tits, L. and Coppin, P.', year: 2011, title: 'Endmember variability in Spectral Mixture Analysis: A review', where: 'Remote Sensing of Environment 115(7), 1603–1616', url: doi('10.1016/j.rse.2011.03.003') },

  // Mosaics
  qiu: { authors: 'Qiu, S., Zhu, Z., Olofsson, P., Woodcock, C. E. and Jin, S.', year: 2023, title: 'Evaluation of Landsat image compositing algorithms', where: 'Remote Sensing of Environment 285, 113375', url: doi('10.1016/j.rse.2022.113375') },
  white: { authors: 'White, J. C., Wulder, M. A., Hobart, G. W., Luther, J. E., Hermosilla, T., Griffiths, P., Coops, N. C., Hall, R. J., Hostert, P., Dyk, A. and Guindon, L.', year: 2014, title: 'Pixel-based image compositing for large-area dense time series applications and science', where: 'Canadian Journal of Remote Sensing 40(3), 192–212', url: doi('10.1080/07038992.2014.945827') },
  flood: { authors: 'Flood, N.', year: 2013, title: 'Seasonal composite Landsat TM/ETM+ images using the medoid (a multi-dimensional median)', where: 'Remote Sensing 5(12), 6481–6500', url: doi('10.3390/rs5126481'), free: true },
  orengoRivers: { authors: 'Orengo, H. A. and Petrie, C. A.', year: 2017, title: 'Large-scale, multi-temporal remote sensing of palaeo-river networks: a case study from northwest India and its implications for the Indus civilisation', where: 'Remote Sensing 9(7), 735', url: doi('10.3390/rs9070735'), free: true },
  quegan: { authors: 'Quegan, S. and Yu, J. J.', year: 2001, title: 'Filtering of multichannel SAR images', where: 'IEEE Transactions on Geoscience and Remote Sensing 39(11), 2373–2379', url: doi('10.1109/36.964973') },
  zhu: { authors: 'Zhu, Z. and Woodcock, C. E.', year: 2014, title: 'Automated cloud, cloud shadow, and snow detection in multitemporal Landsat data: An algorithm designed specifically for monitoring land cover change', where: 'Remote Sensing of Environment 152, 217–234', url: doi('10.1016/j.rse.2014.06.012') },
  zhang: { authors: 'Zhang, Y., Guindon, B. and Cihlar, J.', year: 2002, title: 'An image transform to characterize and compensate for spatial variations in thin cloud contamination of Landsat images', where: 'Remote Sensing of Environment 82(2–3), 173–187', url: doi('10.1016/S0034-4257(02)00034-2') },
  baetens: { authors: 'Baetens, L., Desjardins, C. and Hagolle, O.', year: 2019, title: 'Validation of Copernicus Sentinel-2 cloud masks obtained from MAJA, Sen2Cor, and FMask processors using reference cloud masks generated with a supervised active learning procedure', where: 'Remote Sensing 11(4), 433', url: doi('10.3390/rs11040433'), free: true },
  foga: { authors: 'Foga, S. and others', year: 2017, title: 'Cloud detection algorithm comparison and validation for operational Landsat data products', where: 'Remote Sensing of Environment 194, 379–390', url: doi('10.1016/j.rse.2017.03.026') },

  // Resampling
  parker: { authors: 'Parker, J. A., Kenyon, R. V. and Troxel, D. E.', year: 1983, title: 'Comparison of interpolating methods for image resampling', where: 'IEEE Transactions on Medical Imaging 2(1), 31–39', url: doi('10.1109/TMI.1983.4307610') },
  keys: { authors: 'Keys, R. G.', year: 1981, title: 'Cubic convolution interpolation for digital image processing', where: 'IEEE Transactions on Acoustics, Speech, and Signal Processing 29(6), 1153–1160', url: doi('10.1109/TASSP.1981.1163711') },
  hou: { authors: 'Hou, H. S. and Andrews, H. C.', year: 1978, title: 'Cubic splines for image interpolation and digital filtering', where: 'IEEE Transactions on Acoustics, Speech, and Signal Processing 26(6), 508–517', url: doi('10.1109/TASSP.1978.1163154') },
  duchon: { authors: 'Duchon, C. E.', year: 1979, title: 'Lanczos filtering in one and two dimensions', where: 'Journal of Applied Meteorology 18(8), 1016–1022', url: doi('10.1175/1520-0450(1979)018<1016:LFIOAT>2.0.CO;2') },
  bian: { authors: 'Bian, L. and Butler, R.', year: 1999, title: 'Comparing effects of aggregation methods on statistical and spatial properties of simulated spatial data', where: 'Photogrammetric Engineering and Remote Sensing 65(1), 73–84', url: 'https://asprs.org/wp-content/uploads/pers/1999journal/jan/1999_jan_73-84.pdf', free: true },
  dikshit: { authors: 'Dikshit, O. and Roy, D. P.', year: 1996, title: 'An empirical investigation of image resampling effects upon the spectral and textural supervised classification of a high spatial resolution multispectral image', where: 'Photogrammetric Engineering and Remote Sensing 62(9), 1085–1092', url: 'https://asprs.org/wp-content/uploads/pers/1996journal/sep/1996_sep_1085-1092.pdf', free: true },
  gann: { authors: 'Gann, D. and Richards, J.', year: 2023, title: 'Scaling of classification systems: effects of class precision on detection accuracy from medium resolution multispectral data', where: 'Landscape Ecology 38, 659–687', url: 'https://par.nsf.gov/biblio/10468726', free: true },
  gdal: { authors: 'GDAL contributors', year: 2026, title: 'gdalwarp', where: 'GDAL documentation', url: 'https://gdal.org/en/stable/programs/gdalwarp.html', free: true },
  // Many dates
  agapiouSeason: { authors: 'Agapiou, A., Hadjimitsis, D. G., Sarris, A., Georgopoulos, A. and Alexakis, D. D.', year: 2013, title: 'Optimum temporal and spectral window for monitoring crop marks over archaeological remains in the Mediterranean region', where: 'Journal of Archaeological Science 40(3), 1479–1492', url: doi('10.1016/j.jas.2012.10.036') },
  abate: { authors: 'Abate, N., Elfadaly, A., Masini, N. and Lasaponara, R.', year: 2020, title: 'Multitemporal 2016-2018 Sentinel-2 data enhancement for landscape archaeology: the case study of the Foggia province, southern Italy', where: 'Remote Sensing 12(8), 1309', url: doi('10.3390/rs12081309'), free: true },
  agapiouPhenology: { authors: 'Agapiou, A., Hegyi, A. and Stavilă, A.', year: 2023, title: 'Observations of archaeological proxies through phenological analysis over the megafort of Csanádpalota-Juhász T. tanya in Hungary using Sentinel-2 images', where: 'Remote Sensing 15(2), 464', url: doi('10.3390/rs15020464'), free: true },
  timesat: { authors: 'Jönsson, P. and Eklundh, L.', year: 2004, title: 'TIMESAT: a program for analyzing time-series of satellite sensor data', where: 'Computers & Geosciences 30(8), 833–845', url: doi('10.1016/j.cageo.2004.05.006') },
  eilers: { authors: 'Eilers, P. H. C.', year: 2003, title: 'A perfect smoother', where: 'Analytical Chemistry 75(14), 3631–3636', url: doi('10.1021/ac034173t') },
  zhuForest: { authors: 'Zhu, Z., Woodcock, C. E. and Olofsson, P.', year: 2012, title: 'Continuous monitoring of forest disturbance using all available Landsat imagery', where: 'Remote Sensing of Environment 122, 75–91', url: doi('10.1016/j.rse.2011.10.030') },
  czajlik: { authors: 'Czajlik, Z., Árvai, M., Mészáros, J., Nagy, B., Rupnik, L. and Pásztor, L.', year: 2021, title: 'Cropmarks in aerial archaeology: New lessons from an old story', where: 'Remote Sensing 13(6), 1126', url: doi('10.3390/rs13061126'), free: true },
  agapiouPixel: { authors: 'Agapiou, A.', year: 2020, title: 'Optimal spatial resolution for the detection and discrimination of archaeological proxies in areas with spectral heterogeneity', where: 'Remote Sensing 12(1), 136', url: doi('10.3390/rs12010136'), free: true },

  // Ready-made layers of the whole world
  alphaEarth: { authors: 'Brown, C. F., Kazmierski, M. R., Pasquarella, V. J., Rucklidge, W. J., Samsikova, M., Zhang, C., Shelhamer, E., Lahera, E., Wiles, O., Ilyushchenko, S., Gorelick, N., Zhang, L. L., Alj, S., Schechter, E., Askay, S., Guinan, O., Moore, R., Boukouvalas, A. and Kohli, P.', year: 2025, title: 'AlphaEarth Foundations: An embedding field model for accurate and efficient global mapping from sparse label data', where: 'arXiv:2507.22291', url: 'https://arxiv.org/abs/2507.22291', free: true },
  canopy: { authors: 'Brandt, J., Yi, S., Tolan, J., Li, X., Potapov, P., Ertel, J., Spore, J., Vo, H. V., Ramamonjisoa, M., Labatut, P., Bojanowski, P. and Couprie, C.', year: 2026, title: 'CHMv2: Improvements in Global Canopy Height Mapping using DINOv3', where: 'arXiv:2603.06382', url: 'https://arxiv.org/abs/2603.06382', free: true },
  kerner: { authors: 'Kerner, H., Chaudhari, S., Ghosh, A., Robinson, C., Ahmad, A., Choi, E., Jacobs, N., Holmes, C., Mohr, M., Dodhia, R., Lavista Ferres, J. M. and Marcus, J.', year: 2024, title: 'Fields of The World: A machine learning benchmark dataset for global agricultural field boundary segmentation', where: 'arXiv:2409.16252', url: 'https://arxiv.org/abs/2409.16252', free: true },
  firstFields: { authors: 'Robinson, C., Muhawenayo, G., Khanal, S., Fang, Z., Corley, I., Tárano, A. M., Estes, L., Marcus, J., Jacobs, N., Kerner, H., Becker-Reshef, I. and Lavista Ferres, J. M.', year: 2026, title: 'The first global agricultural field boundary map at 10 m resolution', where: 'arXiv:2605.11055', url: 'https://arxiv.org/abs/2605.11055', free: true },
  traviglia: { authors: 'Traviglia, A. and Torsello, A.', year: 2017, title: 'Landscape pattern detection in archaeological remote sensing', where: 'Geosciences 7(4), 128', url: doi('10.3390/geosciences7040128'), free: true },
  tolan: { authors: 'Tolan, J., Yang, H.-I., Nosarzewski, B., Couairon, G., Vo, H., Brandt, J., Spore, J., Majumdar, S., Haziza, D., Vamaraju, J., Moutakanni, T., Bojanowski, P., Johns, T., White, B., Tiecke, T. and Couprie, C.', year: 2024, title: 'Very high resolution canopy height maps from RGB imagery using self-supervised vision transformer and convolutional decoder trained on aerial lidar', where: 'Remote Sensing of Environment 300, 113888', url: doi('10.1016/j.rse.2023.113888'), free: true },

  // Choosing a method
  luo: { authors: 'Luo, L., Wang, X., Guo, H. and others', year: 2019, title: 'Airborne and spaceborne remote sensing for archaeological and cultural heritage applications: A review of the century (1907–2017)', where: 'Remote Sensing of Environment 232, 111280', url: doi('10.1016/j.rse.2019.111280'), free: true },
  casanaEye: { authors: 'Casana, J.', year: 2014, title: 'Regional-scale archaeological remote sensing in the age of big data: Automated site discovery vs. brute force methods', where: 'Advances in Archaeological Practice 2(3), 222–233', url: doi('10.7183/2326-3768.2.3.222') },
} satisfies Record<string, Paper>;

/** The papers behind the index catalogue have ids of their own and come from library.ts, so that whatever does not need them stays small. */
export type PaperId = keyof typeof PAPERS | `asi-${string}`;

const more = new Map<string, Paper>();
export function addPapers(list: Record<string, Paper>): void {
  for (const [id, p] of Object.entries(list)) more.set(id, p);
}

export function paper(id: PaperId): Paper {
  const p = (PAPERS as Record<string, Paper>)[id] ?? more.get(id);
  if (!p) throw new Error(`Unknown paper ${id}`);
  return p;
}

/** A paper and what it is worth reading for. */
export interface Reading {
  id: PaperId;
  /** Completes the sentence "Read this for ...". */
  on: string;
}

/** What to read about taking cloud out of many dates, with the test of the satellite's own cloud map where there is one. */
export function cloudReading(sensor?: string): Reading[] {
  const own: Record<string, Reading> = {
    sentinel2: { id: 'baetens', on: 'how good Sentinel-2’s cloud maps are' },
    landsat: { id: 'foga', on: 'how good Landsat’s cloud maps are' },
    landsat7: { id: 'foga', on: 'how good Landsat’s cloud maps are' },
  };
  return [{ id: 'zhu', on: 'finding missed cloud by comparing dates' }, { id: 'zhang', on: 'telling haze from bright ground' }, ...(sensor && own[sensor] ? [own[sensor]] : [])];
}

/** "Zhu and Woodcock 2014", the way a sentence cites it. */
export function cite(id: PaperId): string {
  const p = paper(id);
  const plain = p.authors.replace(/ \(editors\)$/, '');
  if (plain.endsWith(' and others')) return `${plain.split(',')[0]} and others ${p.year}`;
  // Family names stand before initials, and only initials hold a full stop.
  const families = plain.split(/, | and /).filter((x) => !x.includes('.'));
  const who = families.length > 2 ? `${families[0]} and others` : families.join(' and ');
  return `${who} ${p.year}`;
}

/** The whole reference, as a reference list gives it. */
export function reference(id: PaperId): string {
  const p = paper(id);
  return `${p.authors} (${p.year}). ${p.title}. ${p.where}.`;
}

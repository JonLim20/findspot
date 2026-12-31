<div align="center">

<img src="docs/images/logo.svg" width="150" alt="Findspot logo: nine tiles, one of them found" />

# Findspot

#### An open-source tool for exploring satellite imagery of any place on Earth 🛰️, and finding the patterns hidden in it

By [**<ins>Dr. Jonathan S. Lim</ins>**](https://www.arch.cam.ac.uk/staff/dr-jonathan-s-lim) (University of Cambridge) · [jl2695@cam.ac.uk](mailto:jl2695@cam.ac.uk)

<br />

[![Open in your browser](https://img.shields.io/badge/Open%20in%20your%20browser-2ea44f?style=for-the-badge&logo=googlechrome&logoColor=white)](https://jonlim20.github.io/findspot/)
&nbsp;
[![Read the guide](https://img.shields.io/badge/Read%20the%20guide-0d7f86?style=for-the-badge&logo=readthedocs&logoColor=white)](docs/USING_FINDSPOT.md)

[![Test and publish](https://github.com/JonLim20/findspot/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/JonLim20/findspot/actions/workflows/pages.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-555)](LICENSE)
![Free and open](https://img.shields.io/badge/free%20%26%20open-for%20everyone-555)
![No account needed](https://img.shields.io/badge/no%20account-no%20key-555)

<sub>Open Findspot here, on your PC browser: <a href="https://jonlim20.github.io/findspot/">jonlim20.github.io/findspot</a> · Nothing to install, no account, and no key</sub>

</div>

<br />

Findspot is a powerful tool to make remote sensing accessible for beginners and advanced users. It is a interactive textbook of sorts, with detailed information on how the processes work, and how to interpret your data.

---

### Look at any place on Earth

From within the app, you may search for a place or draw a box on the map, and open satellite and aerial images of it from as far back as 1972:

<p align="center">
  <img src="docs/images/get-imagery.webp" width="800" alt="Zooming in on Saqqara in Egypt, drawing a box on the map, and opening a satellite image of it" />
</p>

Alternatively, drag and drop your own image as a GeoTIFF, such as PlanetScope, Maxar, or drone imagery. It is read on your own computer and never uploaded.

### See what the eye cannot

Is what you are after hiding in plain sight? No problem! Flip through ready-made views, mix your own bands, or type your own index, until water, forest, fields, and ancient moats stand out from the ground around them:

<p align="center">
  <img src="docs/images/see-more.webp" width="800" alt="Angkor in Cambodia in natural colour, then in infrared, moisture, plant health, open water, and its strongest patterns" />
</p>

### Click a few examples, and map the rest

Show Findspot a few examples of each kind of ground. It will map everything else, and tell you where it is unsure:

<p align="center">
  <img src="docs/images/teach-a-map.webp" width="800" alt="Clicking examples of desert, fields, town, and water around Saqqara, and the land cover map made from them" />
</p>

This is one of thirteen methods. Others cut a map into ranges and measure every patch, sort the ground into groups for you, point out what does not fit in, compare two dates, trace the edge of a feature, or look for more places like one that you already know. Even a change of season can be enough:

<p align="center">
  <img src="docs/images/before-after.jpg" width="100%" alt="The same field in May and in July 2018, with the streets of a Roman town showing in July" />
  <br />
  <em>The buried Roman town of Venta Icenorum, England, in May and in the dry July of 2018, when its streets show as pale lines</em>
</p>

<p align="center">
  <img src="docs/images/findspot-app.jpg" width="800" alt="The Findspot window, with the steps on the left, a split screen of Angkor in the middle, and the layers on the right" />
  <br />
  <em>Compare any two views on a split screen, with plain explanations beside every result</em>
</p>

---

## What is Findspot?

Findspot is a lightweight remote sensing laboratory that lives in your web browser. Originally conceived to help archaeologists look for faint traces of the past from above, it is useful to anyone who wants to read a landscape, especially students, educators, and researchers of all remote sensing skill levels. All of the analysis runs on your own computer, so there is no computing quota to run out of. In five steps (Place, Image, Look, Analyse, and Download), it gives you:

- a catalogue of open imagery from Sentinel-2, Landsat, Sentinel-1 radar, and NAIP aerial photos, with filters for date, season, and cloud over your own area
- cloud-free mosaics, which combine the clear parts of many dates into one picture
- ready-made views, your own band mixes and indices, colour ramps, and resampling to larger or smaller pixels
- almost 300 [published indices](docs/INDICES.md) to search by topic or word, or sorted by what tells two spots of yours apart. Each has a small picture of your own ground, its paper, and a page that teaches why it uses its bands, how its formula works, and where it misleads
- thirteen ways to find patterns, from a simple threshold to principal components to deep learning models, each with a diagram of how it works and links to the published research behind it
- a list at the top of each method in which you choose the raster to analyse: your image, an index, a band, a slope map, or something you made here
- areas you can count and measure: *Threshold* cuts any raster into ranges and saves every patch as a polygon with its area, for ArcGIS Pro, QGIS, and Google Earth
- methods that build on each other: trace a feature on a PCA component or a slope map, let *Teach* and *Shapes* use components and slope too, or measure one component on many dates
- satellite fingerprints, which sum up a whole year of satellite measurements, so that *Teach* can learn more from few examples
- texture from small snippets of your own image, so that *Teach* sees more than colour
- layers that you can stack, blend, and fade, a split screen, a hillshade, slope map, and tree heights of anywhere in the world, and the boundaries of farm fields from 2017 to 2025
- your own points, lines, and areas from KML, KMZ, GeoJSON, GPX, GeoPackage, or shapefiles, also as your study area
- a guided accuracy assessment with a confusion matrix, and a paragraph for your methods section
- [trained models to keep](docs/USING_FINDSPOT.md#use-what-a-method-learned-elsewhere): save what *Teach* or *Group* learned, and use it on another image, in QGIS, or in Python
- downloads for reports and for other software: pictures with a key and scale bar, GeoTIFFs for QGIS and ArcGIS, map files, and a recipe that records how each result was made

New to remote sensing? Small questions sit beside every choice, such as *How much cloud is too much?* Click one to see how a specialist would decide. Already an expert? Hide them all with one click.

### What can it find?

| Method | The question it answers | Technical name | Published sources |
|---|---|---|---|
| **Highlight** | Can I make faint features stand out? | Band indices and principal component analysis | [Jolliffe and Cadima 2016](https://doi.org/10.1098/rsta.2015.0202); [Agapiou et al. 2013](https://doi.org/10.3390/rs5126560); [Lasaponara and Masini 2007](https://doi.org/10.1016/j.jas.2006.04.014) |
| **Threshold** | How much of the area has values like these? | Thresholding, or density slicing, into polygons | [Otsu 1979](https://doi.org/10.1109/TSMC.1979.4310076); [Fisher 1958](https://doi.org/10.2307/2281952); [Ji et al. 2009](https://doi.org/10.14358/PERS.75.11.1307) |
| **Group** | What kinds of ground are here? | K-means clustering | [Lloyd 1982](https://doi.org/10.1109/TIT.1982.1056489); [Jain 2010](https://doi.org/10.1016/j.patrec.2009.09.011) |
| **Find unusual** | What does not fit in with its surroundings? | RX anomaly detection | [Reed and Yu 1990](https://doi.org/10.1109/29.60107); [Matteoli et al. 2010](https://doi.org/10.1109/MAES.2010.5546306); [Tilton et al. 2012](https://ntrs.nasa.gov/citations/20120011782) |
| **Find material** | Where is there more of this, even a little? | Matched filter and adaptive cosine estimator (ACE) | [Manolakis et al. 2003](https://archive.ll.mit.edu/publications/journal/pdf/vol14_no1/14_1hyperspectralprocessing.pdf); [Kraut et al. 2001](https://doi.org/10.1109/78.890324); [Sivitskis et al. 2019](https://doi.org/10.3390/rs11243014) |
| **Unmix** | How much plant, soil, and water is in each pixel? | Linear spectral unmixing | [Keshava and Mustard 2002](https://doi.org/10.1109/79.974727); [Winter 1999](https://doi.org/10.1117/12.366289); [Heinz and Chang 2001](https://doi.org/10.1109/36.911111); [Small and Sousa 2022](https://doi.org/10.3390/rs14225748) |
| **Teach** | Can I map land cover? | Random forest or support vector machine | [Breiman 2001](https://doi.org/10.1023/A:1010933404324); [Cortes and Vapnik 1995](https://doi.org/10.1007/BF00994018); [Belgiu and Drăguţ 2016](https://doi.org/10.1016/j.isprsjprs.2016.01.011); [Orengo et al. 2020](https://doi.org/10.1073/pnas.2005583117); [Rolf et al. 2021](https://doi.org/10.1038/s41467-021-24638-z); [Brown et al. 2025](https://arxiv.org/abs/2507.22291) |
| **Compare** | What has changed? | Index difference | [Singh 1989](https://doi.org/10.1080/01431168908903939); [Casana and Laugier 2017](https://doi.org/10.1371/journal.pone.0188589) |
| **Seasonal change** | What shows for only part of the year? | Time series analysis | [Agapiou et al. 2013](https://doi.org/10.1016/j.jas.2012.10.036); [Abate et al. 2020](https://doi.org/10.3390/rs12081309); [Agapiou et al. 2023](https://doi.org/10.3390/rs15020464) |
| **Shapes** | Is anything here a regular shape? | Superpixels and region merging, with form measures | [Achanta and Süsstrunk 2017](https://openaccess.thecvf.com/content_cvpr_2017/html/Achanta_Superpixels_and_Polygons_CVPR_2017_paper.html); [Beaulieu and Goldberg 1989](https://doi.org/10.1109/34.16711); [Trier et al. 2009](https://doi.org/10.1002/arp.339); [Zingman et al. 2016](https://scholarlypublications.universiteitleiden.nl/handle/1887/3156937) |
| **Outline** | Where exactly is the edge of this feature? | Segment Anything, a deep learning model | [Kirillov et al. 2023](https://openaccess.thecvf.com/content/ICCV2023/html/Kirillov_Segment_Anything_ICCV_2023_paper.html); [Zhang et al. 2023](https://arxiv.org/abs/2306.14289); [Osco et al. 2023](https://doi.org/10.1016/j.jag.2023.103540) |
| **Find alike** | Where else is there something like this? | Similarity search with a deep learning model | [Maninis et al. 2025](https://arxiv.org/abs/2410.16512); [Guo et al. 2025](https://doi.org/10.1109/JSTARS.2025.3619423) |
| **Find by name** | Can it find every one if I say what to look for? | Segment Anything 3, a deep learning model | [Carion et al. 2026](https://arxiv.org/abs/2511.16719); [Dabaja and Celik 2026](https://arxiv.org/abs/2607.09583) |

Most of these were tested against known maps and sites. [docs/METHODS.md](docs/METHODS.md) gives the scores and the [full references](docs/METHODS.md#published-sources), and says where each method goes wrong.

## Use it

| | |
|---|---|
| **In your browser** | <https://jonlim20.github.io/findspot/> on a laptop or desktop computer (nothing to install; the first visit downloads about 1 MB, plus the map). |
| **New to this?** | Click *Practise on Angkor* on the first screen. It opens a ready-made image with temples, moats, forest, and fields (about 5 MB). |
| **With your own image** | Drop a GeoTIFF anywhere on the page. It stays on your computer. |

---

## Data and services: what you can use, and how to credit it

All the images that Findspot finds for you are free to use, also **commercially**, **as long as you credit them**. The exception is the satellite *basemap*, which is for non-commercial use only. You don't need to look the credits up yourself, Findspot writes them for you. **Crediting Findspot itself is not necessary, but would be very welcome:**

"Lim, J. (2026). _Findspot (Version 0.1.0)_ [Computer software]. https://github.com/JonLim20/findspot"

### How to credit, in three steps

1. **Open an image.** Its credit stands with the details of the image, in the *Look* step.
2. **Download your result.** The credit is written along the bottom of the picture, and inside the GeoTIFF and the recipe file.
3. **Copy that credit to wherever you share the result**: a figure caption, a slide, a poster, or a web page. The table below has the full wording.

### Can I use it commercially?

| Images and data | Used for | Non-commercial use | Commercial use | Credit to give |
|---|---|:---:|:---:|---|
| **Sentinel-2 L2A** (10 m, 2015 to now) | Colour and infrared | Yes | Yes | *Contains modified Copernicus Sentinel data [year]* |
| **Landsat 1 to 9** (30 or 60 m, 1972 to now) | Colour and infrared | Yes | Yes | *Landsat image courtesy of the U.S. Geological Survey* · US public domain; credit requested |
| **NAIP** (1 m or finer, USA only, 2010 to now) | Aerial photos | Yes | Yes | *USDA National Agriculture Imagery Program* · US public domain; credit requested |
| **Sentinel-1 RTC** (10 m, 2014 to now) | Radar, which sees through cloud | Yes | Yes | *Contains modified Copernicus Sentinel data [year], processed by Catalyst, from the Microsoft Planetary Computer* · CC BY 4.0 |
| **Copernicus DEM GLO-30** (30 m) | Elevation | Yes | Yes | *Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved* |
| **Mapterhorn** (30 m, and finer where a country publishes it) | Hillshade and slope map | Yes | Yes | *Heights: Mapterhorn (mapterhorn.com/attribution)*, which lists the national surveys and their licences |
| **AlphaEarth Foundations** (10 m, one set a year from 2017 to 2025) | Satellite fingerprints in *Teach* | Yes | Yes | *The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind.* · CC BY 4.0 |
| **Canopy Height Maps v2** (1.2 m, from pictures of mostly 2018 to 2020) | Tree heights | Yes | Yes | *Meta and World Resources Institute (WRI) - 2026. Version 2 High Resolution Canopy Height Maps (CHMv2). Source imagery for CHM © 2016 Vantor. Accessed [day month year]* · CC BY 4.0 |
| **Global Fields of The World, 2nd edition** (one set a year from 2017 to 2025) | Field boundaries | Yes | Yes | *Fields of The World and Taylor Geospatial, Global Data, 2nd edition. Traced from modified Copernicus Sentinel data [year]. Accessed [day month year]* · CC BY 4.0 |
| **OpenStreetMap** (the default basemap) | Street map behind the image | Yes | Yes | *© OpenStreetMap contributors* |
| **EOxCloudless 2020** (the satellite basemap) | Satellite picture behind the image | Yes | **No** | *EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2020)* · CC BY-NC-SA 4.0 |

> [!IMPORTANT]
> **The satellite basemap (*Satellite, 2020*) is for non-commercial use only.** The pictures and files that you download never contain a basemap, but a screenshot can. For commercial work, use the street map in screenshots instead.

> [!NOTE]
> Your own images, such as PlanetScope or Maxar, keep their own licences: credit them as their providers ask. This is a plain-language summary, not legal advice. The full terms are linked under *Full data citations* below.

### Other services and built-in data

- **Where the images are read from**: [Earth Search](https://github.com/Element84/earth-search) and the [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com). Heights, tree heights, field boundaries, and satellite fingerprints are read from [Source Cooperative](https://source.coop). These services can see which area you asked about. For a sensitive site, open your own file and skip the search.
- **Place search**: [Nominatim](https://nominatim.org), with [Photon](https://photon.komoot.io) in reserve (© OpenStreetMap contributors, ODbL).
- **Practice images of Angkor**: contain modified Copernicus Sentinel data 2020 and 2026.
- **Colour ramps**: Viridis, Magma, and Cividis from [Matplotlib](https://matplotlib.org) (CC0), Batlow and Vik from Fabio Crameri's [Scientific colour maps](https://www.fabiocrameri.ch/colourmaps/) (MIT), and Turbo from [Google](https://research.google/blog/turbo-an-improved-rainbow-colormap-for-visualization/) (Apache 2.0). Two sets of colours for change are from [ColorBrewer](https://colorbrewer2.org) by Cynthia Brewer, Mark Harrower, and Pennsylvania State University (Apache 2.0).
- **Published indices**: formulas, constants, and references from [Awesome Spectral Indices](https://github.com/awesome-spectral-indices/awesome-spectral-indices) (MIT). [How to cite them](#awesome-spectral-indices).
- **Deep learning models**: [MobileSAM](https://github.com/ChaoningZhang/MobileSAM) for Outline (Apache 2.0), and [TIPS](https://github.com/google-deepmind/tips) for Find alike (weights under CC BY 4.0). Each downloads about 25 MB the first time you use it, and then runs on your own computer. Find by name uses [SAM 3](https://github.com/facebookresearch/sam3) by Meta, with a smaller word reader from [SAM3-LiteText](https://huggingface.co/vil-uob/sam3-litetext-s0). It needs a graphics card and downloads about 390 MB once. SAM 3 is not open source: its [licence](public/models/sam3/LICENSE) allows commercial use, forbids military and some other uses, and asks you to name SAM in anything you publish with it.

## Best practices for use

**Results are leads to check, not proof.** Something else can always reflect light in the same way as what you are looking for.

- **Mind the pixel size.** Something must be about three pixels wide before you can recognise its form, so about 30 m across for Sentinel-2. Long, thin lines can show even when they are narrower than one pixel.
- **Choose the season before the date.** The Roman streets above can hardly be seen in May. When comparing two years, use the same month in each.
- **Start with the strongest patterns.** *Highlight* shows what stands out in an image before you decide what to look for.
- **Check your map** with places that had no part in making it. *Check accuracy*, at the bottom right, walks you through it.
- **Protect sensitive sites.** *Hide the exact location*, in the *Download* step, leaves the place name out and rounds the coordinates.
- **Keep the original file names** of your own images. Findspot reads from the name of a PlanetScope file, or from its tags, whether it is surface reflectance (`_SR`).

Your own files can be in any coordinate system that names itself. Findspot lines older and national systems up with satellite images, usually to within some tens of metres.

---

## Documentation

<sub>Details for people using, studying, building, or extending Findspot. You don't need any of this to use the app.</sub>

<details>
<summary><b>Quick start (building it yourself)</b></summary>

<br />

```text
1. Install Node.js:   https://nodejs.org  (version 22 or later)
2. Get the code:      git clone https://github.com/JonLim20/findspot, then cd into it
3. Install packages:  npm install
4. Run:               npm run dev
```

[docs/BUILDING.md](docs/BUILDING.md) covers the tests, the build, and how the site is published.

</details>

<details>
<summary><b>Guides</b></summary>

<br />

| Document | What it explains |
|---|---|
| [docs/USING_FINDSPOT.md](docs/USING_FINDSPOT.md) | Every step and tool: images it can read, mosaics, bands and indices, resampling, layers and blending, colours, your own files, the accuracy assessment, privacy, and speed |
| [docs/METHODS.md](docs/METHODS.md) | Each method: how it works, how it was tested, its scores, and where it goes wrong |
| [docs/INDICES.md](docs/INDICES.md) | Every index of the catalogue: what it is for, its formula, how it works, where it misleads, its paper, and why some cannot be worked out |
| [docs/BUILDING.md](docs/BUILDING.md) | Running, testing, and publishing the site, and how the code is laid out |

</details>

<details>
<summary><b>Repository layout</b></summary>

<br />

```text
package.json, package-lock.json   the packages Findspot needs and their exact versions
index.html                        the page that everything loads into
src/core/                         the methods and image reading, with no page code, so that
                                  other tools can use them too
src/sources/                      satellite archives, your own images and map files, place search
src/worker/                       runs the slow methods in the background, on all processor
                                  cores and the graphics card
src/ui/                           the five steps, the map, and the downloads
public/practice/                  the practice images of Angkor
public/fingerprints/              lists that say which file holds the satellite fingerprints of a place
public/models/                    the models behind Outline, Find alike and Find by name, each
                                  with its licence and where it came from
scripts/spectral-indices/         turns the Awesome Spectral Indices catalogue into Findspot's list
tests/                            checks of the calculations, and walks through the built site
docs/                             the documentation
docs/images/                      the pictures and animations shown in this README
```

</details>

<details>
<summary><b>External packages built into the site</b></summary>

<br />

These packages (from npm, at the versions pinned in `package-lock.json`) are the only outside code in the finished site, together with the few that they need themselves.

| Package | Licence | What Findspot uses it for |
|---|---|---|
| [MapLibre GL JS](https://maplibre.org) | BSD-3-Clause | The map |
| [geotiff.js](https://geotiffjs.github.io) and [geotiff-geokeys-to-proj4](https://github.com/matafokka/geotiff-geokeys-to-proj4) | MIT, BSD-3-Clause | Reading GeoTIFF images and their coordinate systems |
| [Proj4js](http://proj4js.org) | MIT | Converting between coordinate systems |
| [PMTiles](https://github.com/protomaps/PMTiles) | BSD-3-Clause | Reading the heights behind the hillshade and slope map, and the field boundaries |
| [vector-tile](https://github.com/mapbox/vector-tile-js), [pbf](https://github.com/mapbox/pbf), and [polygon-clipping](https://github.com/mfogel/polygon-clipping) | BSD-3-Clause, MIT | Reading field boundaries, and joining fields that lie across two map tiles |
| [toGeoJSON](https://github.com/placemark/togeojson), [shpjs](https://github.com/calvinmetcalf/shapefile-js), [sql.js](https://sql.js.org), and [fflate](https://github.com/101arrowz/fflate) | BSD-2-Clause, MIT | Opening KML, GPX, shapefiles, GeoPackages, and zipped files |
| [ONNX Runtime Web](https://onnxruntime.ai) | MIT | Running the models behind Outline, Find alike and Find by name |
| [Preact](https://preactjs.com) and its [signals](https://github.com/preactjs/signals) | MIT | The panels and controls |
| [Figtree](https://github.com/erikdkennedy/figtree) | OFL-1.1 | The typeface |

</details>

<details>
<summary><b>Full data citations</b></summary>

<br />

- Copernicus Sentinel-1 and Sentinel-2: [legal notice on the use of Sentinel data](https://sentinel.esa.int/documents/247904/690755/Sentinel_Data_Legal_Notice). Sentinel-2 is read from the [Sentinel-2 Cloud-Optimized GeoTIFFs](https://registry.opendata.aws/sentinel-2-l2a-cogs/) on AWS.
- Sentinel-1 RTC: processed by Catalyst, hosted by the [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc), under CC BY 4.0.
- Landsat: [no restrictions on use](https://www.usgs.gov/faqs/are-there-any-restrictions-use-or-redistribution-landsat-data), with a credit to the U.S. Geological Survey requested.
- NAIP: U.S. Department of Agriculture, from the [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com/dataset/naip).
- Copernicus DEM GLO-30: © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. [Licence](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf).
- [Mapterhorn](https://mapterhorn.com/attribution): the Copernicus DEM joined with open national surveys, read from [Source Cooperative](https://source.coop/mapterhorn/mapterhorn).
- AlphaEarth Foundations: Brown et al. (2025), [arXiv:2507.22291](https://arxiv.org/abs/2507.22291). The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It is read from the copy on [Source Cooperative](https://source.coop/tge-labs/aef), which Google does not officially support. Findspot turns its whole numbers back into values and resamples them to your image.
- Canopy Height Maps v2: Brandt et al. (2026), [arXiv:2603.06382](https://arxiv.org/abs/2603.06382), which builds on Tolan et al. (2024), [doi:10.1016/j.rse.2023.113888](https://doi.org/10.1016/j.rse.2023.113888). Meta and World Resources Institute (WRI) - 2026. Version 2 High Resolution Canopy Height Maps (CHMv2). Source imagery for CHM © 2016 Vantor. Under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from the [Registry of Open Data on AWS](https://registry.opendata.aws/dataforgood-fb-forestsv2/), and read from the copy on Source Cooperative. Findspot averages its heights over the pixels it shows.
- Global Fields of The World, 2nd edition: made by [Fields of The World](https://fieldsofthe.world) and [Taylor Geospatial](https://taylorgeospatial.org/) from modified Copernicus Sentinel data, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), read from [Source Cooperative](https://source.coop/ftw/global-data-2e). The first edition is described by Robinson et al. (2026), [arXiv:2605.11055](https://arxiv.org/abs/2605.11055), and the examples behind such models by Kerner et al. (2024), [arXiv:2409.16252](https://arxiv.org/abs/2409.16252). Findspot joins fields that lie across two map tiles, and leaves out corners that move an edge by less than 2 m.
- [EOxCloudless](https://cloudless.eox.at) by EOX IT Services GmbH, containing modified Copernicus Sentinel data 2020, under CC BY-NC-SA 4.0. [Terms](https://cloudless.eox.at/documentation/license).
- [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, under the Open Database License.
- MobileSAM: Zhang et al. (2023), [arXiv:2306.14289](https://arxiv.org/abs/2306.14289), which builds on [Segment Anything](https://github.com/facebookresearch/segment-anything) by Kirillov et al. (2023). The converted files come from [Acly/MobileSAM](https://huggingface.co/Acly/MobileSAM).
- TIPS: Maninis et al. (2025), [arXiv:2410.16512](https://arxiv.org/abs/2410.16512). The weights were converted for Findspot, as [its notes](public/models/tips-s14/README.md) explain.
- SAM 3: Carion et al. (2026), [arXiv:2511.16719](https://arxiv.org/abs/2511.16719), by Meta, under the [SAM License](public/models/sam3/LICENSE). The smaller word reader is from SAM3-LiteText, Zeng et al. (2026), [arXiv:2602.12173](https://arxiv.org/abs/2602.12173). The files were converted for Findspot, as [its notes](public/models/sam3/README.md) explain, and the largest is read from [Hugging Face](https://huggingface.co/ai-babai/sam3-text-onnx).
- The pictures in this README contain modified Copernicus Sentinel data 2018 and 2026. Their maps are © OpenStreetMap contributors.

</details>

---

## Acknowledgements

This software would not have been possible without open data from the European Union's Copernicus programme, NASA, the U.S. Geological Survey, and the U.S. Department of Agriculture, and without the people who keep it online for anyone to read: Element 84's Earth Search, the Microsoft Planetary Computer, Mapterhorn, and Source Cooperative. Google and Google DeepMind, and Meta and the World Resources Institute, made their maps of the whole world open to everyone, and so did Fields of The World and Taylor Geospatial with their field boundaries. It also stands on the published research and the open source packages and models listed above.

### GeoAI

**[GeoAI](https://github.com/opengeos/geoai)** is an open source Python package by [Qiusheng Wu](https://github.com/giswqs) and its [contributors](https://github.com/opengeos/geoai/graphs/contributors), under the [MIT licence](https://github.com/opengeos/geoai/blob/main/LICENSE). It brings artificial intelligence to geospatial data, from downloading images to training models and mapping with them. Three features of Findspot come from a review of what GeoAI offers: **satellite fingerprints** in *Teach*, **tree heights** as a layer, and ***Find by name***. GeoAI works with both kinds of open data and with SAM 3, the model behind *Find by name*, and that is where the ideas came from.

Findspot reads the data and runs the model with code of its own, and contains no code or models from GeoAI. If you want to go further than a browser can, with your own trained models, object detection, or large areas, GeoAI and its [QGIS plugin](https://opengeoai.org/qgis_plugin/) are the place to look.

If GeoAI helps your research, please cite it as its author asks:

> Wu, Q. (2026). GeoAI: A Python package for integrating artificial intelligence with geospatial data analysis and visualization. *Journal of Open Source Software*, 11(118), 9605. https://doi.org/10.21105/joss.09605

### TorchGeo

**[TorchGeo](https://github.com/torchgeo/torchgeo)** is an open source Python library by Adam J. Stewart and its [contributors](https://github.com/torchgeo/torchgeo/graphs/contributors), under the [MIT licence](https://github.com/torchgeo/torchgeo/blob/main/LICENSE). It gives those who train their own models the parts they need: open datasets, ways to sample large images, and models that already know satellite data. GeoAI is partly built on it. Two features of Findspot come from a review of what TorchGeo offers. **Texture from snippets** in *Teach* follows the method that TorchGeo calls random convolutional features, and **field boundaries** come from the project Fields of The World, whose examples TorchGeo can read.

Findspot works both out with code of its own, and contains no code or models from TorchGeo. The method behind the snippets is MOSAIKS, by Esther Rolf, Jonathan Proctor, Tamma Carleton, Ian Bolliger, Vaishaal Shankar, Miyabi Ishihara, Benjamin Recht, and Solomon Hsiang. If you use snippets in your research, please cite their paper:

> Rolf, E., Proctor, J., Carleton, T., Bolliger, I., Shankar, V., Ishihara, M., Recht, B., and Hsiang, S. (2021). A generalizable and accessible approach to machine learning with global satellite imagery. *Nature Communications*, 12, 4392. https://doi.org/10.1038/s41467-021-24638-z

If TorchGeo helps your research, please cite it as its authors ask:

> Stewart, A. J., Robinson, C., Corley, I. A., Ortiz, A., Lavista Ferres, J. M., and Banerjee, A. (2025). TorchGeo: Deep Learning With Geospatial Data. *ACM Transactions on Spatial Algorithms and Systems*, 11(4). https://doi.org/10.1145/3707459

### Awesome Spectral Indices

**[Awesome Spectral Indices](https://github.com/awesome-spectral-indices/awesome-spectral-indices)** is an open catalogue of spectral indices by [David Montero Loaiza](https://github.com/davemlz) and its [contributors](https://github.com/awesome-spectral-indices/awesome-spectral-indices/graphs/contributors), under the [MIT licence](https://github.com/awesome-spectral-indices/awesome-spectral-indices/blob/main/LICENSE) (Copyright © 2021 David Montero Loaiza). It gives the formula, the constants, and the source of each index in one standard form. The list behind *Find another index* is made from it.

Findspot holds all 340 indices that the catalogue had on 1 December 2026 (commit [`c90cdce`](https://github.com/awesome-spectral-indices/awesome-spectral-indices/tree/c90cdce0f3f93b8ab167188e05b0547d2efa49a6)). It can work out 292 of them, and says what is missing for the others. What each index is for and the explanation of how it works, in plain words, were written for Findspot, and references that the catalogue leaves incomplete were looked up by hand. In five indices (AWEInsh, mND705, mSR705, NDDI, and VARI700), the formula differs from the paper that the catalogue names. Findspot follows the paper there, and says so in the app.

[docs/INDICES.md](docs/INDICES.md) lists every index with its paper, who added it to the catalogue, and the full licence.

If an index helps your research, please cite the paper of that index and the catalogue. *Copy the references*, under every index in the app, gives you both:

> Montero, D., Aybar, C., Mahecha, M. D., Martinuzzi, F., Söchting, M., and Wieneke, S. (2023). A standardized catalogue of spectral indices to advance the use of remote sensing in Earth system research. *Scientific Data*, 10, 197. https://doi.org/10.1038/s41597-023-02096-0

## AI use statement

I worked extensively with Anthropic's Claude Code to produce this software

## Licence

MIT. See [LICENSE](LICENSE). The images, services, and models above keep their own terms.

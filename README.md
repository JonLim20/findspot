# Jtec Findspot

Browse satellite and aerial images, see what your eyes cannot, and find patterns in them. It is made for people who have never done remote sensing before, and for people who do it every day. It runs in a web browser on a laptop or desktop computer. There is nothing to install, no account and no key.

**Open it: https://jonlim20.github.io/jtec-findspot/**

## What it does

Every option is on the screen. Beside the choices sit small questions, such as “How much cloud is too much?”. Click one to see how a specialist would decide, or hide them all with **Prompts** at the top.

1. **Place.** Search for a place, type coordinates, draw a box, or open your own image. A practice image of Angkor is one click away.
2. **Image.** Choose from the full catalogue of sources, each with who made it and where it is read from. Then filter every scene by date, month and cloud, with small previews of your own area. Open one date, or combine a period into one cloud-free mosaic.
3. **Look.** Pick a suggested view from a menu that says what each one is good for, mix your own bands, or make your own index. Step to the next or previous date with one click. Click up to four spots to compare what they reflect, and Findspot names the score that tells them apart best.
4. **Analyse.** Pick a method. A diagram shows how it works, and you choose its bands and settings. Each result comes with the figures behind it, such as accuracy tables and band weights. Before a run, Findspot points out what a specialist would stop at in your own work, such as two dates from different seasons or examples that all lie in one corner. You decide what to do about it. A switch on the map shows the picture, the result, or the places where the map is unsure.
5. **Save.** Compare the result with the picture, then download it.

| Method | The question it answers | Technical name |
| --- | --- | --- |
| Highlight | Can I make faint features stand out? | Band indices and principal component analysis |
| Group | What kinds of ground are here? | K-means clustering |
| Teach | Can I map land cover? | Random forest, with unreliable places marked |
| Compare | What has changed? | Index difference |
| Shapes | Is anything here a regular shape? | Superpixels and region merging, with form measures |

You can save a picture for a report, the result or the image itself as a GeoTIFF for QGIS or ArcGIS, the outlines of shapes, a list of places to check, your training examples to open again later, and a recipe file that records how the result was made. A switch hides the exact location of sensitive sites.

Results are leads to check, not proof.

## Bands and indices

- **Suggested views.** Natural colour, infrared, towns and roads, and ready indices for plants, water, bare soil and built-up ground.
- **Mix your own bands.** Show one, two or three bands. With one band or one index you also choose the colour ramp, and clip its values by a share of pixels, by exact numbers or by dragging the ends of a histogram.
- **Make your own index.** Compare two bands, or type any formula, such as `CIg = NIR / green - 1`. A list of published ones can be used as they are or changed. Findspot reads the formula itself and never runs it as code. Your index then works in Highlight and Compare too, and you can keep it for later visits.

Two indices are for built-up ground: NDBI, and PISI for images without shortwave infrared, such as PlanetScope.

## Mosaics of a period

Clouds move and the ground stays. A mosaic reads the same area on many dates, takes out cloud and shadow pixel by pixel, and combines what is left into one picture. It works with every dated source except Landsat MSS, whose scenes do not line up well enough.

- **Choose the dates.** Set a period, months, a cloud limit and how many dates to use. A chart shows cloud over your own area on every date. Click a dot, or use the list, to switch a date on or off.
- **Choose the cloud filter.** Take out cloud, thin cloud, shadow, or snow, with a margin around them. Findspot also compares dates with each other to find cloud that the satellite missed.
- **Choose how to combine.** Average (mean), middle value (median), most typical date (medoid) or newest clear date.

A mosaic works like any other picture in Look, Analyse and Save. The view **Clear dates** shows how many dates stand behind each pixel, and **Compare** can make the same mosaic for another year.

## Your images stay with you

Files you open are read and analysed on your own computer. They are never uploaded. When you search for satellite pictures or places, the services that answer can see which area you asked about. For a sensitive site, open your own file and skip the search.

## It uses your whole computer

- **Teach** and **mosaics** share their work between all your processor cores but one, which keeps the map moving.
- **Teach** also uses your graphics card, if your browser offers one through WebGPU. The card and the processor take pieces from the same pile until it is empty. If the card fails, the processor finishes the work.
- The result does not depend on your computer. Votes are counted in whole numbers, so every processor and graphics card gives the same map from the same examples and settings.

The other methods usually take a second or two, so sharing them would gain little.

On a Windows laptop with two graphics cards, Chrome normally uses the one that saves power. To offer Findspot the faster one, open Windows **Settings > System > Display > Graphics**, add your browser, set it to **High performance**, and restart the browser.

## Images it can read

**From your computer:** GeoTIFF files, including PlanetScope with 4 or 8 bands, Maxar WorldView, drone images and elevation models. Findspot works out which band is which and asks you to confirm. Large scenes open coarsely at first, and **Focus on what I see** reads a part in full detail.

**From free archives:**

| Images | Pixel | Years | Made by | Read from |
| --- | --- | --- | --- | --- |
| Sentinel-2 L2A | 10 m | 2015 to now | ESA Copernicus | [Earth Search](https://github.com/Element84/earth-search), with [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com) in reserve |
| Landsat 4, 5, 8 and 9 | 30 m | 1982 to now | NASA and USGS | Planetary Computer |
| Landsat 7 | 30 m | 1999 to 2024 | NASA and USGS | Planetary Computer |
| Landsat 1 to 5 MSS | 60 m | 1972 to 2013 | NASA and USGS | Planetary Computer |
| NAIP aerial photos, United States only | 1 m or finer | 2010 to now | US Department of Agriculture | Planetary Computer |
| Sentinel-1 RTC radar | 10 m | 2014 to now | ESA Copernicus, processed by Catalyst | Planetary Computer |
| Copernicus DEM GLO-30 elevation | 30 m | One edition | ESA Copernicus, from DLR and Airbus | Planetary Computer |

## Run it on your own computer

You need [Node.js](https://nodejs.org) 22 or later.

```sh
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm test` | Checks the calculations |
| `npm run build` | Builds the site into `dist` |
| `npm run test:browser` | Walks through the built site in Chrome |
| `npm run test:browser -- live` | Does the same with the real satellite archives |

Every push to `main` is tested, built and published to GitHub Pages by `.github/workflows/pages.yml`.

## How the code is laid out

| Folder | Contents |
| --- | --- |
| `src/core` | The methods and image reading, with no page code. This part is meant to be reused in other tools |
| `src/sources` | Satellite archives, files from the computer, and place search |
| `src/worker` | Runs the slow methods in the background, on all processor cores and the graphics card |
| `src/ui` | The five steps, the map and the downloads |
| `public/practice` | The practice images |

## Credits

- Practice images: contains modified Copernicus Sentinel data 2020 and 2026, read from the [Sentinel-2 Cloud-Optimized GeoTIFFs](https://registry.opendata.aws/sentinel-2-l2a-cogs/) on AWS.
- Map: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- Satellite background: [EOxCloudless](https://cloudless.eox.at) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020). It is free for **non-commercial** use under CC BY-NC-SA 4.0. Replace it before any commercial use.
- Place search: [Nominatim](https://nominatim.org), with [Photon](https://photon.komoot.io) in reserve. Both use OpenStreetMap data.
- Built with [MapLibre GL JS](https://maplibre.org), [geotiff.js](https://geotiffjs.github.io), [Proj4js](http://proj4js.org), [Preact](https://preactjs.com) and the [Figtree](https://github.com/erikdkennedy/figtree) typeface.
- Colour ramps: Viridis, Magma and Cividis from [Matplotlib](https://matplotlib.org) (CC0), Batlow and Vik from the [Scientific colour maps](https://www.fabiocrameri.ch/colourmaps/) by Fabio Crameri (MIT), and Turbo from [Google](https://research.google/blog/turbo-an-improved-rainbow-colormap-for-visualization/) (Apache 2.0).

The published research stands under the description of every technique in the app, with links. **Help** lists all of it.

## Licence

The code is under the [MIT licence](LICENSE). The images and services above keep their own terms.

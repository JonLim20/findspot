# Jtec Findspot

Browse satellite and aerial images, see what your eyes cannot, and find patterns in them. Findspot is made for people who have never done remote sensing before. It runs in a web browser on a laptop or desktop computer. There is nothing to install, no account and no key.

**Open it: https://jonlim20.github.io/jtec-findspot/**

## What it does

Findspot takes you through five steps.

1. **Place.** Search for a place, type coordinates, draw a box, or open your own image. A practice image of Angkor is one click away.
2. **Image.** Pick a satellite picture from small previews. Cloud over your own area is checked first.
3. **Look.** See the picture in natural colour, infrared and other views. Click a spot to see what it reflects.
4. **Analyse.** Read how a method works, with a diagram, before you run it. Findspot points out a good place to start, and every method stays open to you.
5. **Save.** Compare the result with the picture, then download it.

| Method | The question it answers | Technical name |
| --- | --- | --- |
| Highlight | Can I make faint features stand out? | Band indices and principal component analysis |
| Group | What kinds of ground are here? | K-means clustering |
| Teach | Can I map land cover? | Random forest, with unreliable places marked |
| Compare | What has changed? | Index difference |
| Shapes | Is anything here a regular shape? | Superpixels and region merging, with form measures |

You can save a picture for a report, a GeoTIFF for QGIS or ArcGIS, the outlines of shapes, a list of places to check, and a recipe file that records how the result was made. A switch hides the exact location of sensitive sites.

Results are leads to check, not proof.

## Your images stay with you

Files you open are read and analysed on your own computer. They are never uploaded. When you search for satellite pictures or places, the services that answer can see which area you asked about. For a sensitive site, open your own file and skip the search.

## Images it can read

**From your computer:** GeoTIFF files, including PlanetScope with 4 or 8 bands, Maxar WorldView, drone images and elevation models. Findspot works out which band is which and asks you to confirm. Large scenes open coarsely at first, and **Focus on what I see** reads a part in full detail.

**From free archives:**

| Images | Archive |
| --- | --- |
| Sentinel-2 | [Earth Search](https://github.com/Element84/earth-search), with [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com) in reserve |
| Landsat, Sentinel-1 radar, Copernicus elevation, NAIP | Microsoft Planetary Computer |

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
| `src/worker` | Runs the slow methods in the background |
| `src/ui` | The five steps, the map and the downloads |
| `public/practice` | The practice images |

## Credits

- Practice images: contains modified Copernicus Sentinel data 2020 and 2026, read from the [Sentinel-2 Cloud-Optimized GeoTIFFs](https://registry.opendata.aws/sentinel-2-l2a-cogs/) on AWS.
- Map: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- Satellite background: [EOxCloudless](https://cloudless.eox.at) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020). It is free for **non-commercial** use under CC BY-NC-SA 4.0. Replace it before any commercial use.
- Place search: [Nominatim](https://nominatim.org), with [Photon](https://photon.komoot.io) in reserve. Both use OpenStreetMap data.
- Built with [MapLibre GL JS](https://maplibre.org), [geotiff.js](https://geotiffjs.github.io), [Proj4js](http://proj4js.org), [Preact](https://preactjs.com) and the [Figtree](https://github.com/erikdkennedy/figtree) typeface.

The published research behind each method is linked inside the app, under **Show me the detail**.

## Licence

The code is under the [MIT licence](LICENSE). The images and services above keep their own terms.

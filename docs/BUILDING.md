# Building Findspot

<sub>Running, testing and publishing the site yourself. Back to the [README](../README.md).</sub>

- [Run it on your own computer](#run-it-on-your-own-computer)
- [How the code is laid out](#how-the-code-is-laid-out)

---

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
| `npm run test:browser -- world` | Does the same with the real archives of tree heights and satellite fingerprints, about 130 MB |
| `npm run test:browser -- farms` | Does the same with the real archive of field boundaries, less than 1 MB |

Every push to `main` is tested, built and published to GitHub Pages by `.github/workflows/pages.yml`.

## How the code is laid out

| Folder | Contents |
| --- | --- |
| `src/core` | The methods and image reading, with no page code. This part is meant to be reused in other tools |
| `src/sources` | Satellite archives, images and map files from the computer, and place search |
| `src/worker` | Runs the slow methods in the background, on all processor cores and the graphics card |
| `src/ui` | The five steps, the map and the downloads |
| `public/practice` | The practice images |
| `public/fingerprints` | Lists that say which file holds the satellite fingerprints of a place, and how to make them again |
| `public/models` | The models behind Outline, Find alike and Find by name, each with its licence and where it came from |
| `scripts/spectral-indices` | Turns the catalogue Awesome Spectral Indices into `src/core/awesome.ts` and `docs/INDICES.md`. [How to bring in a newer version](../scripts/spectral-indices/README.md) |

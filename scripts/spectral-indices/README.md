# The index catalogue

These scripts turn [Awesome Spectral Indices](https://github.com/awesome-spectral-indices/awesome-spectral-indices) (Montero and others 2023, MIT licence) into the list behind **Find another index**.

```sh
node scripts/spectral-indices/build.mjs
```

This downloads the version of the catalogue that `COMMIT` in `build.mjs` names, and writes three files. Change none of them by hand.

| File | What is in it |
| --- | --- |
| `src/core/awesome.ts` | The table that the app reads |
| `src/core/lessons.ts` | The explanation of each index |
| `docs/INDICES.md` | The same for people, with every paper |

## What was written for Findspot

| File | What is in it |
| --- | --- |
| `uses.txt` | What each index is for, in one plain sentence, its topic, and what high and low scores mean |
| `texts.mjs` | Band names, formulas that need more than a change of names, the five that follow their paper where the catalogue differs, the scale on which each paper used heat, what to take care of, and why some cannot be worked out |
| `explain/` | How each index works. See below |
| `papers.mjs` | References that the catalogue leaves incomplete, looked up by hand |

`build.mjs` stops when an index has no line in `uses.txt` or `explain/`, a paper has no author, year, title or place, or a formula holds a name that it does not know. It also works every index out on the typical ground of `src/core/ground.ts`, such as forest, bare soil and water, and prints a line where a high score does not fall where `uses.txt` says.

## Explaining an index

Findspot is meant to be a living textbook, so no index goes in without an explanation of its own. Each has one line in `explain/`, sorted into files by topic, with three parts:

```
ID | why it uses these bands | how the formula works | where it misleads
```

- Say what the light in the band has to do with the ground, and not only that the index uses it.
- Take the formula apart in the order in which it is worked out. Say what each fixed number is for, or that the paper fitted it.
- Name what else scores high or low. The app adds notes that hold for many indices, such as those on heat, by itself.
- Use short sentences and plain words, and write only what the paper or the formula bears out.

An index that no image can make has the first two parts only. Another name for the same numbers has `ID = OTHER | what to say about it`. `own.txt` holds the scores of Findspot's own that the catalogue does not have.

The chart and the table of common ground in the app are worked out from `src/core/ground.ts`, so they need no text.

## The heat of the ground

Papers put temperature into their formulas on different scales. `HEAT` in `texts.mjs` says which one each index uses:

- **kelvin**, as it is
- **tenth**, kelvin divided by 10,000
- **count**, the numbers from 0 to 255 of older Landsat images, for temperature and light alike
- **image**, from the coolest to the hottest ground of the image, for the NDISI family. Its paper stretches every band this way. Findspot stretches heat alone and doubles the light, so that a score depends less on what else is in the picture. On Landsat images of Fuzhou, Luxor and Turin, both ways put places in the same order, with a rank correlation of 0.96 to 0.99.

## Bringing in a newer version

1. Set `COMMIT` and `TAKEN` in `build.mjs`.
2. Run it, and add what it asks for.
3. Work the expected numbers out again. This script shares nothing with Findspot, so that a mistake in one shows up beside the other. It needs Python and the catalogue's own file, `output/v1/spectral-indices-dict.json`.

   ```sh
   python3 -I scripts/spectral-indices/expected.py spectral-indices-dict.json > tests/unit/fixtures/awesome-values.json
   ```

4. Run `npm test`.

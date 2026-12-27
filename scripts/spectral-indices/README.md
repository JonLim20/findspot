# The index catalogue

These scripts turn [Awesome Spectral Indices](https://github.com/awesome-spectral-indices/awesome-spectral-indices) (Montero and others 2023, MIT licence) into the list behind **Find another index**.

```sh
node scripts/spectral-indices/build.mjs
```

This downloads the version of the catalogue that `COMMIT` in `build.mjs` names, and writes two files. Change neither by hand.

| File | What is in it |
| --- | --- |
| `src/core/awesome.ts` | The table that the app reads |
| `docs/INDICES.md` | The same for people, with every paper |

## What was written for Findspot

| File | What is in it |
| --- | --- |
| `uses.txt` | What each index is for, in one plain sentence, its topic, and what high and low scores mean |
| `texts.mjs` | Band names, formulas that need more than a change of names, the three that follow their paper where the catalogue differs, and why some cannot be worked out |
| `papers.mjs` | References that the catalogue leaves incomplete, looked up by hand |

`build.mjs` stops when an index has no line in `uses.txt`, a paper has no author, year, title or place, or a formula holds a name that it does not know. It also works every index out on typical ground, such as forest, bare soil and water, and prints a line where a high score does not fall where `uses.txt` says.

## Bringing in a newer version

1. Set `COMMIT` and `TAKEN` in `build.mjs`.
2. Run it, and add what it asks for.
3. Work the expected numbers out again. This script shares nothing with Findspot, so that a mistake in one shows up beside the other. It needs Python and the catalogue's own file, `output/v1/spectral-indices-dict.json`.

   ```sh
   python3 -I scripts/spectral-indices/expected.py spectral-indices-dict.json > tests/unit/fixtures/awesome-values.json
   ```

4. Run `npm test`.

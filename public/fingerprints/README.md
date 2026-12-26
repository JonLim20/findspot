# Lists of satellite fingerprints

These lists say which files of the AlphaEarth Foundations Satellite Embedding dataset cover which ground, so that Teach can find the ones under an image without downloading the 5 MB index of the archive. They hold names of files and no fingerprints. The fingerprints are read from the archive itself.

- **Dataset:** The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind. Christopher F. Brown and others (2025), <https://arxiv.org/abs/2507.22291>.
- **Licence of the dataset:** Creative Commons Attribution 4.0, <https://creativecommons.org/licenses/by/4.0/>.
- **Archive:** the copy on Source Cooperative, <https://source.coop/tge-labs/aef>, which Google does not officially support.
- **Made from:** `aef_index.parquet` of that archive, in December 2026, with 302,466 files.

## Format

One text file for each zone of UTM, such as `31N.txt`. The first line holds the years. Every other line is a square of 163,840 m a side: its column and row, and then a word for each year, or `-` where there is nothing.

- The west edge of a square is `8480 + column * 163840` metres in the map system of the zone. The south edge is `row * 163840`, and 5,760 m more in southern zones.
- Each square has up to four files of 8,192 by 8,192 pixels of 10 m. The first letter of the word says which of them exist, as a hexadecimal sum: 1 for the south-west, 2 for the south-east, 4 for the north-west and 8 for the north-east.
- The other 16 letters are the name that the four share. The address of a file is `<year>/<zone>/x<name>-<up>-<along>.tiff`, where up and along are `0000000000` or `0000008192`.

`src/core/prints.ts` reads them.

## Making them again

When the archive adds a year, download its index and run this, and then add the year to `PRINT_YEARS` in `src/sources/fingerprints.ts`. It needs Python with `duckdb`.

```python
# Usage: python lists.py aef_index.parquet public/fingerprints
import re, sys
from collections import defaultdict
import duckdb

CELL = 163840
zones = defaultdict(lambda: defaultdict(dict))
years = set()
for zone, year, west, south, path in duckdb.sql(f"select utm_zone, year, utm_west, utm_south, path from '{sys.argv[1]}'").fetchall():
    name, up, along = re.search(r'/x([a-z0-9]{16})-(\d{10})-(\d{10})\.tiff$', path).groups()
    up, along = int(up), int(along)
    col = (west - along * 10 - 8480) / CELL
    row = (south - up * 10 - (5760 if zone.endswith('S') else 0)) / CELL
    assert col == int(col) and row == int(row) and f'/annual/{year}/{zone}/x' in path
    years.add(year)
    old = zones[zone][int(col), int(row)].setdefault(year, [name, 0])
    assert old[0] == name
    old[1] |= 1 << ((up > 0) * 2 + (along > 0))
years = sorted(years)
for zone, cells in zones.items():
    with open(f'{sys.argv[2]}/{zone}.txt', 'w') as f:
        f.write(' '.join(map(str, years)) + '\n')
        for (col, row), names in sorted(cells.items()):
            f.write(' '.join([f'{col},{row}'] + [f'{names[y][1]:x}{names[y][0]}' if y in names else '-' for y in years]) + '\n')
```

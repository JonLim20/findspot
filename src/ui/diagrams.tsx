import type { Learner, MethodId } from '../core/types';

/** Small pictures that show how each method thinks. Colours match what the method paints on the map. */

const N = 7;
const CELL = 13;

function Pixels({ x, y, fill }: { x: number; y: number; fill: (c: number, r: number) => string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {Array.from({ length: N * N }, (_, i) => {
        const c = i % N;
        const r = Math.floor(i / N);
        return <rect key={i} x={c * CELL} y={r * CELL} width={CELL - 1.5} height={CELL - 1.5} rx="2" fill={fill(c, r)} />;
      })}
    </g>
  );
}

const Arrow = ({ x }: { x: number }) => (
  <path d={`M${x} 56h16m-6-6l6 6l-6 6`} fill="none" stroke="#7d9296" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
);

const Frame = ({ label, children }: { label: string; children: preact.ComponentChildren }) => (
  <svg viewBox="0 0 352 112" class="diagram" role="img" aria-label={label}>
    {children}
  </svg>
);

/** The hidden shape in the examples: a faint square enclosure. */
const wall = (c: number, r: number): boolean => c >= 1 && c <= 5 && r >= 1 && r <= 5 && (c === 1 || c === 5 || r === 1 || r === 5);
const wobble = (c: number, r: number): number => ((c * 7 + r * 13) % 5) / 5;

function HighlightPicture() {
  return (
    <Frame label="A faint shape in the image becomes clear once every pixel is given a score and the scores are coloured.">
      <Pixels x={4} y={10} fill={(c, r) => (wall(c, r) ? `hsl(92 26% ${50 + wobble(c, r) * 5}%)` : `hsl(88 27% ${55 + wobble(c, r) * 5}%)`)} />
      <Arrow x={106} />
      <g transform="translate(130 14)">
        <rect x="8" y="58" width="20" height="26" rx="3" fill="#c2543f" />
        <rect x="40" y="14" width="20" height="70" rx="3" fill="#6d4e9c" />
        <path d="M0 84.500h70" stroke="#7d9296" stroke-width="1.500" />
        <text x="18" y="97">red</text>
        <text x="50" y="97">infrared</text>
        <path d="M66 14h6v44h-6" fill="none" stroke="#12282d" stroke-width="1.500" />
        <text x="88" y="40" class="strong">0.6</text>
      </g>
      <Arrow x={236} />
      <Pixels x={258} y={10} fill={(c, r) => (wall(c, r) ? '#0c5a35' : wobble(c, r) > 0.5 ? '#dbe3ae' : '#c6d998')} />
    </Frame>
  );
}

/** Many bands that nearly repeat each other, sorted into a few pictures, of which the first shows the most. */
function PatternsPicture() {
  const bands = ['#6f93b8', '#7da57f', '#bd8478', '#a57fa3'];
  return (
    <Frame label="Many bands that look much alike are sorted into components by how much each one shows. The strongest is looked at by itself.">
      {bands.map((fill, i) => (
        <g key={fill} transform={`translate(${4 + i * 11} ${40 - i * 10})`}>
          <rect width="58" height="58" rx="5" fill={fill} stroke="#f3f8f7" stroke-width="2" />
          <path d="M15 15h28v28h-28z" fill="none" stroke="#fff" stroke-opacity="0.28" stroke-width="4" />
        </g>
      ))}
      <Arrow x={106} />
      <g transform="translate(136 14)">
        {[70, 26, 10, 4].map((h, i) => (
          <rect key={h} x={4 + i * 21} y={84 - h} width="15" height={h} rx="3" fill={i === 0 ? '#0b767d' : '#a9bcbc'} />
        ))}
        <path d="M0 84.500h86" stroke="#7d9296" stroke-width="1.500" />
        {[1, 2, 3, 4].map((n, i) => (
          <text key={n} x={11.5 + i * 21} y="97">
            {n}
          </text>
        ))}
      </g>
      <Arrow x={236} />
      <Pixels x={258} y={10} fill={(c, r) => (wall(c, r) ? '#22292b' : `hsl(190 5% ${72 + wobble(c, r) * 16}%)`)} />
    </Frame>
  );
}

const KIND = (c: number, r: number): number => (r + c * 0.6 < 4 ? 0 : c > 3 && r > 2 ? 2 : 1);

/** One value for each pixel, its histogram cut by two limits, and the patches as numbered outlines. */
function ThresholdPicture() {
  const pond = (c: number, r: number): boolean => c >= 1 && c <= 3 && r >= 1 && r <= 3;
  const spot = (c: number, r: number): boolean => c === 5 && r >= 4 && r <= 5;
  const damp = (c: number, r: number): boolean => r === 5 && c >= 0 && c <= 2;
  const range = (c: number, r: number): number => (pond(c, r) || spot(c, r) ? 2 : damp(c, r) ? 1 : 0);
  const colours = ['#ecdcb9', '#9dcfdf', '#2f87bd'];
  const greys = [76, 55, 30];
  const bars = [5, 14, 27, 36, 25, 11, 4, 9, 16, 10, 3, 6, 18, 24, 13, 4];
  const cuts = [6.5, 10.5];
  return (
    <Frame label="A raster of one value per pixel. A chart of its values is cut by two limits into three ranges. The pixels of each range that touch become polygons with a number and an area.">
      <Pixels x={4} y={10} fill={(c, r) => `hsl(200 6% ${greys[range(c, r)] + wobble(c, r) * 9}%)`} />
      <Arrow x={106} />
      <g transform="translate(132 14)">
        {bars.map((h, i) => (
          <rect key={i} x={i * 6} y={74 - h * 1.7} width="5" height={h * 1.7} rx="1" fill={colours[cuts.filter((v) => i > v).length]} stroke="#12282d" stroke-opacity="0.18" stroke-width="0.5" />
        ))}
        <path d="M0 74.500h96" stroke="#7d9296" stroke-width="1.500" />
        {cuts.map((v) => (
          <path key={v} d={`M${v * 6 + 2.5} 8V80`} stroke="#12282d" stroke-width="1.800" stroke-dasharray="4 3" />
        ))}
        <text x="10" y="92">low</text>
        <text x="86" y="92">high</text>
      </g>
      <Arrow x={236} />
      <g transform="translate(258 10)">
        <rect width="89.500" height="89.500" rx="3" fill={colours[0]} />
        <path d="M13 13h39v39h-39z" fill={colours[2]} stroke="#12282d" stroke-width="1.600" />
        <path d="M65 52h12.500v26h-12.500z" fill={colours[2]} stroke="#12282d" stroke-width="1.600" />
        <path d="M0 65h39v12.500h-39z" fill={colours[1]} stroke="#12282d" stroke-width="1.600" />
        <text x="32" y="30" style="fill:#fff">1</text>
        <text x="32" y="43" style="fill:#fff">9 ha</text>
        <text x="71" y="47">2</text>
        <text x="19" y="75">3</text>
      </g>
    </Frame>
  );
}

function GroupPicture() {
  const raw = [
    ['#3f7a52', '#4b8459', '#46805a'],
    ['#b98f63', '#c39b70', '#b58a5f'],
    ['#3a6c86', '#427590', '#35667f'],
  ];
  const flat = ['#17693c', '#c98a4b', '#2a7fb8'];
  const cloud = [
    { x: 22, y: 26, k: 0 },
    { x: 62, y: 38, k: 1 },
    { x: 34, y: 72, k: 2 },
  ];
  const jig = [[-9, -5], [4, -9], [9, 3], [-3, 6], [0, -1], [7, 10], [-10, 7]];
  return (
    <Frame label="Pixels with similar colours are gathered into groups, and each group gets one colour on the map.">
      <Pixels x={4} y={10} fill={(c, r) => raw[KIND(c, r)][(c * 5 + r * 3) % 3]} />
      <Arrow x={106} />
      <g transform="translate(138 8)">
        {cloud.map((g) => (
          <g key={g.k}>
            <circle cx={g.x} cy={g.y} r="18" fill={flat[g.k]} fill-opacity="0.14" stroke={flat[g.k]} stroke-width="1.500" stroke-dasharray="4 3" />
            {jig.map(([dx, dy], i) => (
              <circle key={i} cx={g.x + dx} cy={g.y + dy} r="2.800" fill={raw[g.k][i % 3]} />
            ))}
          </g>
        ))}
      </g>
      <Arrow x={236} />
      <Pixels x={258} y={10} fill={(c, r) => flat[KIND(c, r)]} />
    </Frame>
  );
}

function TeachPicture() {
  const flat = ['#1c7a3e', '#e3a72f'];
  const kind = (c: number, r: number): number => (c + r * 0.7 < 5.2 ? 0 : 1);
  const tree = (x: number, vote: number) => (
    <g transform={`translate(${x} 18)`} key={x}>
      <path d="M12 4L4 20M12 4L20 20M20 20l-5 14M20 20l5 14" stroke="#7d9296" stroke-width="1.800" fill="none" stroke-linecap="round" />
      {[[12, 4], [4, 20], [20, 20], [15, 34], [25, 34]].map(([a, b], i) => (
        <circle key={i} cx={a} cy={b} r="3.200" fill="#fff" stroke="#55686d" stroke-width="1.500" />
      ))}
      <rect x="4" y="50" width="18" height="18" rx="4" fill={flat[vote]} />
    </g>
  );
  return (
    <Frame label="You click examples, many decision trees vote on every pixel, and the map marks places that look unfamiliar.">
      <TaughtPixels kind={kind} flat={flat} />
      <Arrow x={106} />
      {[tree(132, 0), tree(164, 1), tree(196, 0)]}
      <Arrow x={236} />
      <DoubtfulMap kind={kind} flat={flat} />
    </Frame>
  );
}

interface Taught {
  kind: (c: number, r: number) => number;
  flat: string[];
}

/** The picture with a few clicked examples of two classes. */
function TaughtPixels({ kind, flat }: Taught) {
  return (
    <>
      <Pixels x={4} y={10} fill={(c, r) => (kind(c, r) === 0 ? ['#4d8560', '#437a57'][(c + r) % 2] : ['#c7ab7a', '#bfa06d'][(c * r) % 2])} />
      {[[1, 1, 0], [3, 2, 0], [0, 4, 0], [5, 4, 1], [4, 6, 1], [6, 2, 1]].map(([c, r, k], i) => (
        <circle key={i} cx={4 + c * CELL + 5.700} cy={10 + r * CELL + 5.700} r="5" fill={flat[k]} stroke="#fff" stroke-width="2" />
      ))}
    </>
  );
}

/** The finished map, with stripes over a corner that looks like none of the examples. */
function DoubtfulMap({ kind, flat }: Taught) {
  return (
    <>
      <Pixels x={258} y={10} fill={(c, r) => (c > 4 && r < 2 ? '#4a5458' : flat[kind(c, r)])} />
      <g stroke="#fff" stroke-width="2.500">
        <path d="M325 20l8-8M325 32l20-20M333 36l14-14" />
      </g>
    </>
  );
}

/** Two kinds of ground as clouds of dots, with a curved border in the middle of the widest gap between them. */
function GapPicture() {
  const flat = ['#1c7a3e', '#e3a72f'];
  const kind = (c: number, r: number): number => (c + r * 0.7 < 5.2 ? 0 : 1);
  const border = 'M154 92C158 62 178 48 224 44';
  // The nearest ones touch the edge of the gap.
  const dots = [[140, 20, 0], [160, 16, 0], [136, 44, 0], [186, 14, 0], [158, 42, 0], [141, 72, 0], [200, 31, 0], [184, 90, 1], [200, 78, 1], [220, 84, 1], [180, 72, 1], [208, 62, 1]] as const;
  return (
    <Frame label="You click examples, the border with the widest gap between two classes is found, and the map marks places that look unfamiliar.">
      <TaughtPixels kind={kind} flat={flat} />
      <Arrow x={106} />
      <path d={border} fill="none" stroke="#dfe7e6" stroke-width="22" />
      <path d={border} fill="none" stroke="#55686d" stroke-width="2" stroke-linecap="round" />
      {dots.map(([x, y, k], i) => (
        <circle key={i} cx={x} cy={y} r="4.500" fill={flat[k]} stroke="#fff" stroke-width="1.500" />
      ))}
      <Arrow x={236} />
      <DoubtfulMap kind={kind} flat={flat} />
    </Frame>
  );
}

function ComparePicture() {
  const base = (c: number, r: number): string => ['#5f9468', '#578b60', '#689c70'][(c * 3 + r * 5) % 3];
  const cleared = (c: number, r: number): boolean => c >= 3 && c <= 5 && r >= 2 && r <= 4;
  return (
    <Frame label="The earlier image is subtracted from the later one, which leaves only the places that changed.">
      <Pixels x={4} y={10} fill={base} />
      <path d="M105 56h16" stroke="#7d9296" stroke-width="2.500" stroke-linecap="round" />
      <Pixels x={131} y={10} fill={(c, r) => (cleared(c, r) ? '#cfae7c' : base(c, r))} />
      <path d="M233 52h16M233 60h16" stroke="#7d9296" stroke-width="2.500" stroke-linecap="round" />
      <Pixels x={258} y={10} fill={(c, r) => (cleared(c, r) ? '#8f3b1b' : '#e4e8e4')} />
    </Frame>
  );
}

/** 1 is a rectangular pond, 2 an uneven field, and 0 the ground around them. */
const piece = (c: number, r: number): number => (c >= 1 && c <= 4 && r >= 1 && r <= 2 ? 1 : (r === 4 && c >= 3 && c <= 5) || (r === 5 && c >= 1 && c <= 5) || (r === 6 && c >= 2 && c <= 3) ? 2 : 0);

/** Whole pieces: no gaps inside a piece, and a line wherever two meet. */
function Pieces({ x, y, fill, line }: { x: number; y: number; fill: string[]; line: (a: number, b: number) => string | null }) {
  const cells = Array.from({ length: N * N }, (_, i) => ({ c: i % N, r: Math.floor(i / N) }));
  const edges = cells.flatMap(({ c, r }) => [
    { d: `M${(c + 1) * CELL} ${r * CELL}v${CELL}`, colour: c < N - 1 && piece(c, r) !== piece(c + 1, r) ? line(piece(c, r), piece(c + 1, r)) : null },
    { d: `M${c * CELL} ${(r + 1) * CELL}h${CELL}`, colour: r < N - 1 && piece(c, r) !== piece(c, r + 1) ? line(piece(c, r), piece(c, r + 1)) : null },
  ]);
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={N * CELL} height={N * CELL} rx="4" fill={fill[0]} />
      {cells.map(({ c, r }) => piece(c, r) > 0 && <rect key={`${c} ${r}`} x={c * CELL} y={r * CELL} width={CELL} height={CELL} fill={fill[piece(c, r)]} shape-rendering="crispEdges" />)}
      {edges.map((e) => e.colour && <path key={e.d} d={e.d} stroke={e.colour} stroke-width="2.500" stroke-linecap="round" />)}
    </g>
  );
}

/** Three dates of one field. A square shows on the middle date only, and the curves of the square and the field part there. */
function SeasonPicture() {
  const field = (c: number, r: number, k: number): string => `hsl(${[96, 88, 50][k]} ${[34, 32, 36][k]}% ${[44, 52, 64][k] + wobble(c, r) * 5}%)`;
  const date = (k: number) => (
    <g transform={`translate(${4 + k * 17} ${46 - k * 21}) scale(0.62)`} key={k}>
      <rect x="-3" y="-3" width="97" height="97" rx="6" fill="#fff" />
      <Pixels x={0} y={0} fill={(c, r) => (k === 1 && wall(c, r) ? `hsl(56 44% ${68 + wobble(c, r) * 5}%)` : field(c, r, k))} />
    </g>
  );
  const usual = 'M4 60C16 54 20 22 38 20S64 26 74 48S84 66 88 68';
  const mark = 'M4 61C16 55 18 28 30 26S44 60 54 60S66 42 74 49S84 66 88 69';
  return (
    <Frame label="A square shows on only one of three dates. The curve of its pixels falls away from the rest of the field for a while and comes back, and those pixels light up on the map.">
      {[2, 1, 0].map(date)}
      <Arrow x={106} />
      <g transform="translate(134 14)">
        <rect x="31" y="4" width="37" height="80" rx="4" fill="#ffe14d" fill-opacity="0.35" />
        <path d={usual} fill="none" stroke="#3f8a55" stroke-width="3" stroke-linecap="round" />
        <path d={mark} fill="none" stroke="#c2570c" stroke-width="3" stroke-linecap="round" />
        <path d="M0 84.500h92" stroke="#7d9296" stroke-width="1.500" />
        <text x="14" y="97">May</text>
        <text x="49" y="97">July</text>
        <text x="82" y="97">Sep</text>
      </g>
      <Arrow x={236} />
      <Pixels x={258} y={10} fill={(c, r) => (wall(c, r) ? '#fcb97d' : ['#1d1147', '#2a115c', '#231151'][(c * 5 + r * 3) % 3])} />
    </Frame>
  );
}

function ShapesPicture() {
  const raw = [
    ['#5f8f66', '#588860', '#66966d'],
    ['#3d7089', '#457892', '#376980'],
    ['#c2a06f', '#b99765', '#caa979'],
  ];
  return (
    <Frame label="Neighbouring pixels that look alike join into whole pieces, and the rectangular piece lights up.">
      <Pixels x={4} y={10} fill={(c, r) => raw[piece(c, r)][(c * 5 + r * 3) % 3]} />
      <Arrow x={106} />
      <Pieces x={131} y={10} fill={['#5f8f66', '#3d7089', '#c2a06f']} line={() => '#ffe14d'} />
      <Arrow x={233} />
      <Pieces x={258} y={10} fill={['#38544a', '#ffe14d', '#645c4a']} line={(a, b) => (a === 1 || b === 1 ? '#fff6c2' : null)} />
    </Frame>
  );
}

/** Three cloudy dates, the same with the cloud cut out, and the clear picture they make together. */
export function MosaicPicture() {
  const clouds = [[[0, 1], [1, 0], [1, 1], [2, 1], [1, 2]], [[4, 3], [5, 3], [5, 4], [6, 4], [4, 4]], [[2, 5], [3, 5], [3, 6], [4, 6], [2, 6]]];
  const hidden = (k: number, c: number, r: number): boolean => clouds[k].some(([a, b]) => a === c && b === r);
  const ground = (c: number, r: number, light: number): string => (wall(c, r) ? `hsl(34 38% ${57 + light}%)` : `hsl(${108 - wobble(c, r) * 14} 26% ${42 + light + wobble(c, r) * 5}%)`);
  const small = (x: number, y: number, k: number, gap?: string) => (
    <g transform={`translate(${x} ${y}) scale(0.62)`} key={k}>
      <rect x="-3" y="-3" width="97" height="97" rx="6" fill="#fff" />
      <Pixels x={0} y={0} fill={(c, r) => (hidden(k, c, r) ? (gap ?? ['#c9d5da', '#dbe4e7', '#bccbd1'][(c + r) % 3]) : ground(c, r, (k - 1) * 6))} />
    </g>
  );
  return (
    <Frame label="Several dates each have cloud in a different place. The cloud is cut out of each, and the clear pixels are combined into one picture without cloud.">
      {[0, 1, 2].map((k) => small(4 + k * 18, 4 + k * 22, k))}
      <Arrow x={110} />
      {[0, 1, 2].map((k) => small(134 + k * 18, 4 + k * 22, k, '#ffffff'))}
      <Arrow x={238} />
      <Pixels x={260} y={10} fill={(c, r) => ground(c, r, 0)} />
    </Frame>
  );
}

/** A pond with one corner that the first answer misses. */
const pond = (c: number, r: number): boolean => c >= 1 && c <= 5 && r >= 2 && r <= 5 && !(c === 5 && r === 2) && !(c === 1 && r === 5);
const missed = (c: number, r: number): boolean => pond(c, r) && c >= 4 && r >= 4;

/** A bright line round the cells that "inside" picks. */
function Edge({ x, y, inside }: { x: number; y: number; inside: (c: number, r: number) => boolean }) {
  const cells = Array.from({ length: N * N }, (_, i) => ({ c: i % N, r: Math.floor(i / N) })).filter(({ c, r }) => inside(c, r));
  const lines = cells.flatMap(({ c, r }) => [!inside(c, r - 1) && `M${c * CELL} ${r * CELL}h${CELL}`, !inside(c, r + 1) && `M${c * CELL} ${(r + 1) * CELL}h${CELL}`, !inside(c - 1, r) && `M${c * CELL} ${r * CELL}v${CELL}`, !inside(c + 1, r) && `M${(c + 1) * CELL} ${r * CELL}v${CELL}`]);
  return <path transform={`translate(${x - 0.75} ${y - 0.75})`} d={lines.filter(Boolean).join('')} fill="none" stroke="#ffe14d" stroke-width="3" stroke-linecap="round" />;
}

function OutlinePicture() {
  const ground = (c: number, r: number): string => (pond(c, r) ? ['#3d7089', '#457892', '#376980'][(c * 5 + r * 3) % 3] : ['#5f8f66', '#588860', '#66966d'][(c * 5 + r * 3) % 3]);
  return (
    <Frame label="You draw a box around a pond. The model traces its edge but misses a corner. You click the corner, and the outline takes it in.">
      <Pixels x={4} y={10} fill={ground} />
      <rect x="11" y="29" width="76" height="66" rx="2" fill="none" stroke="#fff" stroke-width="3.500" />
      <Arrow x={106} />
      <Pixels x={131} y={10} fill={ground} />
      <Edge x={131} y={10} inside={(c, r) => pond(c, r) && !missed(c, r)} />
      <Arrow x={233} />
      <Pixels x={258} y={10} fill={ground} />
      <Edge x={258} y={10} inside={pond} />
      <circle cx="322" cy="75" r="7" fill="#fff" stroke="#12282d" stroke-width="1.500" />
      <path d="M322 71.500v7M318.500 75h7" stroke="#12282d" stroke-width="1.800" stroke-linecap="round" />
    </Frame>
  );
}

/** Three mounds in fields. The first is the example. */
const MOUNDS = [[1, 1], [4, 2], [2, 5]];
const mound = (c: number, r: number): number => MOUNDS.findIndex(([a, b]) => c >= a && c <= a + 1 && r >= b && r <= b + 1);

function AlikePicture() {
  const ground = (c: number, r: number): string => {
    if (mound(c, r) >= 0) return ['#d2b483', '#c5a573', '#dcc093', '#cdae7c'][(c + r * 2) % 4];
    if (r === 0 || (c === 6 && r > 3)) return ['#3d7089', '#457892'][(c + r) % 2];
    return ['#5f8f66', '#588860', '#66966d'][(c * 5 + r * 3) % 3];
  };
  const box = (x: number, [c, r]: number[], colour: string) => <rect x={x + c * CELL - 2.5} y={10 + r * CELL - 2.5} width={2 * CELL + 3.5} height={2 * CELL + 3.5} rx="2" fill="none" stroke={colour} stroke-width="3" />;
  // Each row stands for one place: how strongly the model sees each of six things in it.
  const rows = [[9, 3, 7, 2, 8, 4], [2, 8, 3, 7, 1, 6], [8, 4, 7, 2, 7, 5], [3, 7, 2, 9, 2, 5], [9, 2, 6, 3, 8, 4]];
  return (
    <Frame label="You draw a box around one mound. The model turns every place into a row of numbers. Two other places have nearly the same row, and they are the other two mounds.">
      <Pixels x={4} y={10} fill={ground} />
      {box(4, MOUNDS[0], '#ffe14d')}
      <Arrow x={106} />
      <g transform="translate(131 12)">
        {rows.map((bars, i) => (
          <g key={i} transform={`translate(0 ${i * 18})`}>
            {i % 2 === 0 && <rect x="-3" y="-2" width="97" height="17.500" rx="3" fill={i === 0 ? '#ffe98a' : '#fff6cf'} />}
            {bars.map((v, k) => (
              <rect key={k} x={3 + k * 15} y={13.5 - v * 1.35} width="10" height={v * 1.35} rx="1.500" fill={i % 2 === 0 ? '#5b378a' : '#a9b7bb'} />
            ))}
          </g>
        ))}
      </g>
      <Arrow x={233} />
      <Pixels x={258} y={10} fill={ground} />
      {box(258, MOUNDS[0], '#ffe14d')}
      {MOUNDS.slice(1).map((m, i) => (
        <g key={i}>
          <circle cx={258 + (m[0] + 1) * CELL - 0.75} cy={10 + (m[1] + 1) * CELL - 0.75} r="9.500" fill="#12282d" stroke="#fff" stroke-width="2" />
          <text x={258 + (m[0] + 1) * CELL - 0.75} y={14 + (m[1] + 1) * CELL - 0.5} style={{ fill: '#fff', fontWeight: 700 }}>
            {i + 1}
          </text>
        </g>
      ))}
    </Frame>
  );
}

function NamedPicture() {
  const ground = (c: number, r: number): string => {
    if (mound(c, r) >= 0) return ['#d2b483', '#c5a573', '#dcc093', '#cdae7c'][(c + r * 2) % 4];
    if (r === 0 || (c === 6 && r > 3)) return ['#3d7089', '#457892'][(c + r) % 2];
    return ['#5f8f66', '#588860', '#66966d'][(c * 5 + r * 3) % 3];
  };
  return (
    <Frame label="You type the word mound. The model compares it with the whole picture, and each of the three mounds gets an outline.">
      <Pixels x={4} y={10} fill={ground} />
      <Arrow x={106} />
      <g transform="translate(131 26)">
        <rect x="0" y="0" width="92" height="26" rx="8" fill="#fff" stroke="#a9b7bb" stroke-width="1.500" />
        <text x="46" y="18" style={{ fontWeight: 650 }}>
          “mound”
        </text>
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} d={`M46 30 L${6 + i * 20} 52`} stroke="#5b378a" stroke-width={i % 2 ? 1 : 2.5} stroke-opacity={i % 2 ? 0.35 : 0.9} />
        ))}
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={i * 20 - 1} y="53" width="14" height="14" rx="3" fill={i % 2 ? '#88a98d' : '#d2b483'} />
        ))}
      </g>
      <Arrow x={233} />
      <Pixels x={258} y={10} fill={ground} />
      {MOUNDS.map((m, i) => (
        <circle key={i} cx={258 + (m[0] + 1) * CELL - 0.75} cy={10 + (m[1] + 1) * CELL - 0.75} r={CELL + 1} fill="none" stroke="#ffe14d" stroke-width="3" />
      ))}
    </Frame>
  );
}

/** A field with a small odd patch in it, and another that differs less. */
const GRASS = ['#5f8f66', '#588860', '#66966d'];
const odd = (c: number, r: number): boolean => c >= 3 && c <= 4 && r === 3;

function UnusualPicture() {
  const ground = (c: number, r: number): string => (odd(c, r) ? '#c9ab7a' : c > 4 && r > 4 ? '#7a9a5c' : GRASS[(c * 5 + r * 3) % 3]);
  /** Dots that stand for the pixels of the ring, by how much red and infrared they reflect. */
  const ring = [[-20, 13], [-13, 6], [-7, 8], [-3, 0], [3, -4], [7, 3], [12, -9], [18, -12], [-11, 12], [1, 5], [-16, 9], [10, -4]];
  return (
    <Frame label="A small pale place in a field is compared with the ring of ground around it. On a chart of two bands it lies far outside the cloud of points that the ring makes. On the map it lights up.">
      <Pixels x={4} y={10} fill={ground} />
      <path transform="translate(4 10)" d="M12 12h67.500v67.500h-67.500zM37 37h28.500v15.500h-28.500z" fill="#fff" fill-opacity="0.3" fill-rule="evenodd" stroke="#fff" stroke-width="1.500" />
      <Arrow x={106} />
      <g transform="translate(131 12)">
        <path d="M4 0v82h88" fill="none" stroke="#7d9296" stroke-width="1.500" />
        <ellipse cx="37" cy="34" rx="30" ry="13" transform="rotate(-33 37 34)" fill="#5f8f66" fill-opacity="0.18" stroke="#5f8f66" stroke-width="1.500" stroke-dasharray="3 3" />
        {ring.map(([x, y]) => (
          <circle key={`${x} ${y}`} cx={37 + x} cy={34 + y} r="2.800" fill="#5f8f66" />
        ))}
        <path d="M46 41l19 17" stroke="#12282d" stroke-width="1.500" stroke-dasharray="2 2.500" />
        <circle cx="70" cy="62" r="5" fill="#c9ab7a" stroke="#12282d" stroke-width="1.500" />
        <text x="48" y="95">red</text>
      </g>
      <Arrow x={233} />
      <Pixels x={258} y={10} fill={(c, r) => (odd(c, r) ? '#fcfdbf' : c > 4 && r > 4 && c + r < 11 ? '#8c2981' : ['#1c1044', '#231151', '#2c115f'][(c * 5 + r * 3) % 3])} />
    </Frame>
  );
}

/** How much of each pixel is the pale material, from 0 to 3 thirds. */
const amount = (c: number, r: number): number => (c >= 1 && c <= 2 && r >= 1 && r <= 2 ? 3 : (c === 3 && r <= 2) || (r === 3 && c <= 2) ? 2 : c >= 5 && r === 5 ? 2 : c >= 4 && r >= 4 && c + r < 11 ? 1 : 0);

function MaterialPicture() {
  const pale = ['#668f69', '#8a9b70', '#ab9f72', '#cfae79'];
  const usual = [[0, 15], [15, 30], [30, 24], [45, 62], [60, 58]];
  const wanted = [[0, 30], [15, 40], [30, 50], [45, 56], [60, 66]];
  const line = (points: number[][]): string => points.map(([x, y]) => `${x + 12},${80 - y}`).join(' ');
  return (
    <Frame label="You click two places with a pale soil. What it reflects is set against the usual ground of the image, band by band. Every pixel then gets a score for how much of the soil is in it, also where it is thinly spread.">
      <Pixels x={4} y={10} fill={(c, r) => (amount(c, r) ? pale[amount(c, r)] : GRASS[(c * 5 + r * 3) % 3])} />
      {[[1, 1], [2, 2]].map(([c, r]) => (
        <circle key={c} cx={4 + (c + 0.45) * CELL} cy={10 + (r + 0.45) * CELL} r="5" fill="#a02a7a" stroke="#fff" stroke-width="2" />
      ))}
      <Arrow x={106} />
      <g transform="translate(131 12)">
        <path d="M4 0v82h88" fill="none" stroke="#7d9296" stroke-width="1.500" />
        {usual.map(([x, y], i) => (
          <path key={x} d={`M${x + 12} ${80 - y}V${80 - wanted[i][1]}`} stroke="#a02a7a" stroke-opacity="0.45" stroke-width="5" />
        ))}
        <polyline points={line(usual)} fill="none" stroke="#5f8f66" stroke-width="2.500" stroke-linejoin="round" />
        <polyline points={line(wanted)} fill="none" stroke="#a02a7a" stroke-width="2.500" stroke-linejoin="round" />
        <text x="48" y="95">bands</text>
      </g>
      <Arrow x={233} />
      <Pixels x={258} y={10} fill={(c, r) => ['#440154', '#355f8d', '#22a884', '#fde725'][amount(c, r)]} />
    </Frame>
  );
}

function UnmixPicture() {
  const PURE = [
    { name: 'plants', color: '#17693c', share: 0.5 },
    { name: 'soil', color: '#c98a4b', share: 0.35 },
    { name: 'water', color: '#2a7fb8', share: 0.15 },
  ];
  // What lies in one pixel, seen from close by.
  const close = (c: number, r: number): string => (c + r * 0.4 < 3.1 ? ['#17693c', '#1d7343', '#125c33'][(c * 5 + r * 3) % 3] : r > 4 && c > 3 ? '#2a7fb8' : ['#c98a4b', '#c28344', '#d09354'][(c * 5 + r * 3) % 3]);
  const corners = [[46, 8], [84, 72], [10, 70]];
  const inside = [[40, 40], [48, 52], [56, 44], [30, 56], [62, 60], [45, 28], [52, 66], [24, 64], [70, 66], [38, 60]];
  const height = 86;
  let top = 0;
  return (
    <Frame label="One pixel covers plants, soil and water at once. The pure materials are the corners of the cloud that all pixels make. Between them, each pixel is worked back to its shares: half plants, a third soil and the rest water.">
      <Pixels x={4} y={10} fill={close} />
      <rect x="1.500" y="7.500" width="94" height="94" rx="4" fill="none" stroke="#12282d" stroke-width="2" />
      <Arrow x={106} />
      <g transform="translate(131 10)">
        <path d={`M${corners.map((p) => p.join(' ')).join('L')}Z`} fill="#eef3f1" stroke="#7d9296" stroke-width="1.500" stroke-dasharray="3 3" />
        {inside.map(([x, y]) => (
          <circle key={`${x} ${y}`} cx={x} cy={y} r="2.600" fill="#9aabac" />
        ))}
        {corners.map(([x, y], i) => (
          <circle key={x} cx={x} cy={y} r="6" fill={PURE[i].color} stroke="#fff" stroke-width="2" />
        ))}
        <circle cx="45" cy="38" r="4.500" fill="#ffe14d" stroke="#12282d" stroke-width="1.500" />
      </g>
      <Arrow x={233} />
      <g transform="translate(262 12)">
        {PURE.map((m) => {
          const y = top;
          const h = m.share * height;
          top += h;
          return (
            <g key={m.name}>
              <rect y={y} width="30" height={h - 1.5} rx="2" fill={m.color} />
              <text x="38" y={y + h / 2 + 3.5} style={{ textAnchor: 'start' }}>
                {m.name}
              </text>
            </g>
          );
        })}
      </g>
    </Frame>
  );
}

/** Woods and a field of the same green, told apart by snippets cut from both. */
export function SnippetsPicture() {
  const wood = (c: number, r: number): boolean => c + r * 0.4 < 4.4;
  const land = (c: number, r: number): string => (wood(c, r) ? ['#1f5d38', '#5f9a5c', '#2f7345', '#7fb273'][(c * 3 + r * 5 + ((c * r) % 3)) % 4] : ['#4c8a50', '#508d54'][(c + r) % 2]);
  const cuts = [
    { c: 0, r: 1, y: 6, colour: '#c2543f' },
    { c: 4, r: 4, y: 62, colour: '#6d4e9c' },
  ];
  return (
    <Frame label="Two snippets are cut from the image, one from speckled woods and one from a smooth field. Held against every place, the snippet of the woods gives the woods a high score and the field a low one.">
      <Pixels x={4} y={10} fill={land} />
      {cuts.map(({ c, r, colour }) => (
        <rect key={colour} x={4 + c * CELL - 1} y={10 + r * CELL - 1} width={3 * CELL + 0.5} height={3 * CELL + 0.5} rx="3" fill="none" stroke={colour} stroke-width="2.6" />
      ))}
      <Arrow x={106} />
      {cuts.map(({ c, r, y, colour }) => (
        <g key={colour} transform={`translate(148 ${y})`}>
          {Array.from({ length: 9 }, (_, i) => (
            <rect key={i} x={3 + (i % 3) * 14} y={3 + Math.floor(i / 3) * 14} width="12.5" height="12.5" rx="2" fill={land(c + (i % 3), r + Math.floor(i / 3))} />
          ))}
          <rect width="46.500" height="46.500" rx="4" fill="none" stroke={colour} stroke-width="2.6" />
        </g>
      ))}
      <Arrow x={220} />
      <Pixels x={258} y={10} fill={(c, r) => (wood(c, r) ? ['#b5432f', '#c2543f', '#cb6451'][(c + 2 * r) % 3] : wood(c - 1, r) ? '#e6b3a6' : ['#f4e4df', '#f1ddd7'][(c + r) % 2])} />
    </Frame>
  );
}

export function MethodPicture({ id, patterns, learner }: { id: MethodId; patterns?: boolean; learner?: Learner }) {
  switch (id) {
    case 'highlight':
      return patterns ? <PatternsPicture /> : <HighlightPicture />;
    case 'threshold':
      return <ThresholdPicture />;
    case 'group':
      return <GroupPicture />;
    case 'teach':
      return learner === 'svm' ? <GapPicture /> : <TeachPicture />;
    case 'compare':
      return <ComparePicture />;
    case 'season':
      return <SeasonPicture />;
    case 'shapes':
      return <ShapesPicture />;
    case 'outline':
      return <OutlinePicture />;
    case 'alike':
      return <AlikePicture />;
    case 'named':
      return <NamedPicture />;
    case 'unusual':
      return <UnusualPicture />;
    case 'material':
      return <MaterialPicture />;
    case 'unmix':
      return <UnmixPicture />;
  }
}

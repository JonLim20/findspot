import type { BandKey } from './types';

/** A sum over bands that the user typed, checked and ready to work out for every pixel. */
export interface Formula {
  /** The same sum written one fixed way, so that it can be stored and read back. */
  text: string;
  /** With proper signs, for reading. */
  pretty: string;
  bands: BandKey[];
  /** True when doubling every band changes nothing, as in a ratio. Such a formula does not mind uncalibrated values. */
  scaleFree: boolean;
  /** Set for (a − b) ÷ (a + b), the usual form of an index. */
  pair: [BandKey, BandKey] | null;
  run: (get: (k: BandKey) => Float32Array) => Float32Array;
  /** Goes through the sum from the inside out, to write it down in another language. */
  fold: <T>(to: { number: (v: number) => T; band: (k: BandKey) => T; sum: (op: Op, of: T[]) => T }) => T;
}

/** Its message is written for the user. */
export class FormulaError extends Error {}

type Node = { is: 'number'; v: number } | { is: 'band'; k: BandKey } | { is: 'sum'; op: Op; of: Node[] };
export type Op = '+' | '-' | '*' | '/' | '^' | 'neg' | 'sqrt' | 'abs' | 'ln' | 'log' | 'exp' | 'tanh' | 'min' | 'max';

const SUMS: Record<Op, (a: number, b: number) => number> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '^': (a, b) => a ** b,
  neg: (a) => -a,
  sqrt: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  tanh: Math.tanh,
  min: Math.min,
  max: Math.max,
};
/** What can be called by name, and how many values each takes. */
const CALLS: Partial<Record<string, { op: Op; takes: 1 | 2 }>> = {
  sqrt: { op: 'sqrt', takes: 1 },
  abs: { op: 'abs', takes: 1 },
  ln: { op: 'ln', takes: 1 },
  log: { op: 'log', takes: 1 },
  log10: { op: 'log', takes: 1 },
  exp: { op: 'exp', takes: 1 },
  tanh: { op: 'tanh', takes: 1 },
  min: { op: 'min', takes: 2 },
  max: { op: 'max', takes: 2 },
};

/** How a band is written in a formula. */
const TYPED: Partial<Record<BandKey, string>> = { rededge: 'redEdge', rededge2: 'redEdge2', rededge3: 'redEdge3', nir: 'NIR', nirNarrow: 'NIRnarrow', nir2: 'NIR2', swir1: 'SWIR1', swir2: 'SWIR2', vv: 'VV', vh: 'VH' };
export const typedBand = (k: BandKey): string => TYPED[k] ?? k;

const BANDS: BandKey[] = ['coastal', 'blue', 'greenI', 'green', 'yellow', 'red', 'rededge', 'rededge2', 'rededge3', 'nir', 'nirNarrow', 'nir2', 'swir1', 'swir2', 'heat', 'vv', 'vh', 'height', 'slope', 'relief'];
const ALSO: Partial<Record<string, BandKey>> = { r: 'red', g: 'green', b: 'blue', n: 'nir', re: 'rededge', rededge1: 'rededge', re1: 'rededge', re2: 'rededge2', re3: 'rededge3', b8a: 'nirNarrow', nir8a: 'nirNarrow', narrownir: 'nirNarrow', temperature: 'heat', thermal: 'heat', nearinfrared: 'nir', nir1: 'nir', swir: 'swir1', green1: 'greenI', green2: 'green', aerosol: 'coastal', dem: 'height', elevation: 'height', steepness: 'slope' };

/** The band a word stands for. numbers says what B1, B2 and so on mean in the open image. */
function bandCalled(word: string, numbers: ReadonlyMap<number, BandKey> | null): BandKey | null {
  const w = word.toLowerCase().replace(/_/g, '');
  const known = BANDS.find((k) => k.toLowerCase() === w) ?? (Object.hasOwn(ALSO, w) ? ALSO[w] : null);
  if (known) return known;
  if (/^band[1-9]\d?$/.test(w)) return numbers?.get(Number(w.slice(4))) ?? (w as BandKey);
  const n = /^b0?([1-9]\d?)$/.exec(w);
  return n ? (numbers?.get(Number(n[1])) ?? null) : null;
}

const LONGEST = 300;
const MARKS: Partial<Record<string, string>> = { '×': '*', '·': '*', '•': '*', '÷': '/', '−': '-', '–': '-', '[': '(', '{': '(', ']': ')', '}': ')' };

type Token = { is: 'number' | 'word' | 'mark'; t: string };

function split(text: string): Token[] {
  const plain = text
    // "CIg = NIR / green - 1" and "NIR / green - 1" ask for the same thing.
    .replace(/^[^=]*=/, '')
    .replace(/[×·•÷−–[\]{}]/g, (c) => MARKS[c]!)
    .replace(/\*\*/g, '^')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/red[\s_-]*edge[\s_]+([123])\b/gi, 'redEdge$1')
    .replace(/red[\s_-]+edge/gi, 'redEdge')
    .replace(/near[\s_-]+infrared/gi, 'NIR')
    .replace(/\bswir[\s_-]+([12])\b/gi, 'SWIR$1');
  if (plain.length > LONGEST) throw new FormulaError(`This is longer than ${LONGEST} characters. Try a shorter formula.`);
  const out: Token[] = [];
  const next = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|([A-Za-z][A-Za-z\d_]*)|([-+*/^(),√]))/giy;
  let at = 0;
  while (plain.slice(at).trim()) {
    next.lastIndex = at;
    const m = next.exec(plain);
    if (!m) throw new FormulaError(`Findspot cannot read “${plain.slice(at).trim()[0]}”. Use band names, numbers, brackets and + − × ÷ ^.`);
    out.push(m[1] ? { is: 'number', t: m[1] } : m[2] ? { is: 'word', t: m[2] } : { is: 'mark', t: m[3] });
    at = next.lastIndex;
  }
  return out;
}

const SHOWN: Partial<Record<string, string>> = { '*': '×', '/': '÷', '-': '−' };
const say = (t: Token): string => `“${SHOWN[t.t] ?? t.t}”`;

function read(tokens: Token[], numbers: ReadonlyMap<number, BandKey> | null): Node {
  let i = 0;
  const is = (t: string): boolean => tokens[i]?.is === 'mark' && tokens[i].t === t;
  const take = (...marks: string[]): string | null => (marks.some(is) ? tokens[i++].t : null);

  const sum = (): Node => {
    let left = product();
    for (let op = take('+', '-'); op; op = take('+', '-')) left = { is: 'sum', op: op as Op, of: [left, product()] };
    return left;
  };
  const product = (): Node => {
    let left = signed();
    for (;;) {
      const op = take('*', '/');
      if (op) left = { is: 'sum', op: op as Op, of: [left, signed()] };
      // 2NIR and 2(NIR + red) are how formulas are printed.
      else if (tokens[i - 1]?.is === 'number' && (tokens[i]?.is === 'word' || is('(') || is('√'))) left = { is: 'sum', op: '*', of: [left, power()] };
      else return left;
    }
  };
  const signed = (): Node => {
    const sign = take('-', '+');
    if (!sign) return power();
    const of = signed();
    return sign === '+' ? of : of.is === 'number' ? { is: 'number', v: -of.v } : { is: 'sum', op: 'neg', of: [of] };
  };
  const power = (): Node => {
    const base = one();
    return take('^') ? { is: 'sum', op: '^', of: [base, signed()] } : base;
  };
  const inside = (): Node => {
    const v = sum();
    if (!take(')')) {
      if (i >= tokens.length) throw new FormulaError('A bracket is opened and never closed.');
      stuck();
    }
    return v;
  };
  const one = (): Node => {
    const t = tokens[i];
    if (!t) throw new FormulaError(i ? `Something is missing after ${say(tokens[i - 1])}.` : 'Type a formula, or start from a published one.');
    i++;
    if (t.is === 'number') return { is: 'number', v: Number(t.t) };
    if (t.is === 'mark') {
      if (t.t === '(') return inside();
      if (t.t === '√') return { is: 'sum', op: 'sqrt', of: [one()] };
      if (i === 1) throw new FormulaError(`Something is missing before ${say(t)}.`);
      throw new FormulaError(`Something is missing between ${say(tokens[i - 2])} and ${say(t)}.`);
    }
    const name = t.t.toLowerCase();
    // Words such as “constructor” are in every object, and are not something to call.
    const call = Object.hasOwn(CALLS, name) ? CALLS[name] : undefined;
    if (call) {
      if (!take('(')) throw new FormulaError(`Put what follows “${t.t}” in brackets, as in ${t.t}(${call.takes === 2 ? 'NIR, red' : 'NIR'}).`);
      if (call.takes === 1) return { is: 'sum', op: call.op, of: [inside()] };
      const a = sum();
      if (!take(',')) throw new FormulaError(`“${t.t}” needs two values with a comma between them, as in ${t.t}(NIR, red).`);
      return { is: 'sum', op: call.op, of: [a, inside()] };
    }
    const k = bandCalled(t.t, numbers);
    if (!k) throw new FormulaError(/^b\d/i.test(t.t) ? `Findspot does not know which band “${t.t}” is in this image. Use its name, such as NIR or red.` : `Findspot does not know “${t.t}”. Use a band name, such as NIR or red.`);
    return { is: 'band', k };
  };
  const stuck = (): never => {
    const t = tokens[i];
    if (is(')')) throw new FormulaError('There is a closing bracket with no opening one.');
    if (is(',')) throw new FormulaError('A comma only belongs inside min( , ) and max( , ). Write decimals with a point, as in 0.5.');
    throw new FormulaError(`A sign such as + or × is missing between ${say(tokens[i - 1])} and ${say(t)}.`);
  };

  const all = sum();
  if (i < tokens.length) stuck();
  return all;
}

// ---------- Writing it out again ----------

const RANK: Partial<Record<Op, number>> = { '+': 1, '-': 1, '*': 2, '/': 2, neg: 3, '^': 4 };
const rank = (n: Node): number => (n.is === 'sum' ? (RANK[n.op] ?? 5) : n.is === 'number' && n.v < 0 ? 3 : 5);

function write(n: Node, signs: Partial<Record<string, string>>): string {
  if (n.is === 'number') return String(n.v).replace('-', signs['-'] ?? '-');
  if (n.is === 'band') return typedBand(n.k);
  const part = (x: Node, atLeast: number): string => (rank(x) < atLeast ? `(${write(x, signs)})` : write(x, signs));
  const [a, b] = n.of;
  switch (n.op) {
    case '+':
      return `${part(a, 1)} + ${part(b, 1)}`;
    case '-':
      return `${part(a, 1)} ${signs['-'] ?? '-'} ${part(b, 2)}`;
    case '*':
      return `${part(a, 2)} ${signs['*'] ?? '*'} ${part(b, 2)}`;
    case '/':
      return `${part(a, 2)} ${signs['/'] ?? '/'} ${part(b, 3)}`;
    case '^':
      return signs['*'] && b.is === 'number' && b.v === 2 ? `${part(a, 5)}²` : `${part(a, 5)}^${part(b, 4)}`;
    case 'neg':
      return `${signs['-'] ?? '-'}${part(a, 3)}`;
    default:
      return n.op === 'sqrt' && signs['*'] ? `√(${write(a, signs)})` : `${n.op}(${n.of.map((x) => write(x, signs)).join(', ')})`;
  }
}

// ---------- Working it out ----------

const BLOCK = 4096;

/** Works through a few thousand pixels at a time, which is far quicker than one pixel at a time. */
function plan(n: Node, get: (k: BandKey) => Float32Array): (from: number, count: number) => ArrayLike<number> {
  if (n.is === 'band') {
    const data = get(n.k);
    return (from, count) => data.subarray(from, from + count);
  }
  const out = new Float64Array(BLOCK);
  if (n.is === 'number') {
    out.fill(n.v);
    return () => out;
  }
  const f = SUMS[n.op];
  const parts = n.of.map((x) => plan(x, get));
  const [a, b] = parts;
  return (from, count) => {
    const x = a(from, count);
    const y = b ? b(from, count) : x;
    for (let i = 0; i < count; i++) out[i] = f(x[i], y[i]);
    return out;
  };
}

function work(n: Node, get: (k: BandKey) => Float32Array, length: number): Float32Array {
  const out = new Float32Array(length);
  const next = plan(n, get);
  for (let from = 0; from < length; from += BLOCK) {
    const count = Math.min(BLOCK, length - from);
    const v = next(from, count);
    for (let i = 0; i < count; i++) out[from + i] = Number.isFinite(v[i]) ? v[i] : NaN;
  }
  return out;
}

function fold<T>(n: Node, to: { number: (v: number) => T; band: (k: BandKey) => T; sum: (op: Op, of: T[]) => T }): T {
  return n.is === 'number' ? to.number(n.v) : n.is === 'band' ? to.band(n.k) : to.sum(n.op, n.of.map((x) => fold(x, to)));
}

const bandsIn = (n: Node): BandKey[] => (n.is === 'band' ? [n.k] : n.is === 'sum' ? n.of.flatMap(bandsIn) : []);

/** Made-up reflectance, different for every band, to see how a formula behaves. */
export function trial(k: BandKey, scale = 1): Float32Array {
  // Twice the light does not make the ground any warmer.
  if (k === 'heat') return trial('swir1').map((v) => 270 + 80 * v);
  const seed = [...k].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
  return Float32Array.from({ length: 24 }, (_, i) => scale * (0.02 + 0.6 * ((((seed * (i + 3)) % 997) * 0.618) % 1)));
}

export const alike = (a: Float32Array, b: Float32Array): boolean => a.every((v, i) => (Number.isNaN(v) ? Number.isNaN(b[i]) : Math.abs(v - b[i]) <= 1e-4 * Math.max(1, Math.abs(v))));

/** Reads a formula, or throws a FormulaError that says what is wrong with it. */
export function readFormula(text: string, numbers: ReadonlyMap<number, BandKey> | null = null): Formula {
  const top = read(split(text), numbers);
  const bands = [...new Set(bandsIn(top))];
  if (!bands.length) throw new FormulaError('There is no band in this yet, so every pixel would get the same value.');
  const run = (get: (k: BandKey) => Float32Array): Float32Array => work(top, get, get(bands[0]).length);
  return {
    text: write(top, {}),
    pretty: write(top, SHOWN),
    bands,
    scaleFree: alike(run((k) => trial(k)), run((k) => trial(k, 2))),
    pair: pairIn(top),
    run,
    fold: (to) => fold(top, to),
  };
}

function pairIn(n: Node): [BandKey, BandKey] | null {
  if (n.is !== 'sum' || n.op !== '/') return null;
  const [top, bottom] = n.of;
  if (top.is !== 'sum' || top.op !== '-' || bottom.is !== 'sum' || bottom.op !== '+') return null;
  const [a, b] = top.of;
  const [c, d] = bottom.of;
  if (a.is !== 'band' || b.is !== 'band' || c.is !== 'band' || d.is !== 'band' || a.k === b.k) return null;
  return (c.k === a.k && d.k === b.k) || (c.k === b.k && d.k === a.k) ? [a.k, b.k] : null;
}

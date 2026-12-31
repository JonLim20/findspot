/**
 * Just enough of ONNX, the open format for trained models, to write a calculation down and to find a few notes in a file
 * again. An ONNX file is a list of small steps with names for what goes in and out of each, stored as Protocol Buffers.
 * The numbers below are those of onnx.proto (https://github.com/onnx/onnx/blob/main/onnx/onnx.proto).
 */

// ---------- Protocol Buffers ----------

type Part = Uint8Array | Part[];

const lengthOf = (p: Part): number => (p instanceof Uint8Array ? p.length : p.reduce((n, x) => n + lengthOf(x), 0));

function join(p: Part): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(lengthOf(p));
  let at = 0;
  const put = (x: Part): void => {
    if (!(x instanceof Uint8Array)) return x.forEach(put);
    out.set(x, at);
    at += x.length;
  };
  put(p);
  return out;
}

function varint(v: number | bigint): Uint8Array {
  // Negative whole numbers are stored as if they had 64 bits.
  let left = BigInt.asUintN(64, BigInt(v));
  const out: number[] = [];
  do {
    const seven = Number(left & 127n);
    left >>= 7n;
    out.push(left ? seven | 128 : seven);
  } while (left);
  return Uint8Array.from(out);
}

const tag = (field: number, wire: number): Uint8Array => varint(field * 8 + wire);
const whole = (field: number, v: number | bigint): Part => [tag(field, 0), varint(v)];
const inside = (field: number, p: Part): Part => [tag(field, 2), varint(lengthOf(p)), p];
const words = new TextEncoder();
const text = (field: number, t: string): Part => inside(field, words.encode(t));

// ---------- Values ----------

const TYPES = { float: 1, int64: 7, bool: 9, double: 11 } as const;
export type ValueType = keyof typeof TYPES;

const bytesOf = (a: ArrayBufferView): Uint8Array => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

function tensor(name: string, type: ValueType, dims: number[], values: ArrayLike<number>): Part {
  const raw = type === 'float' ? Float32Array.from(values) : type === 'double' ? Float64Array.from(values) : type === 'int64' ? BigInt64Array.from(Array.from(values, BigInt)) : Uint8Array.from(values);
  return [dims.map((d) => whole(1, d)), whole(2, TYPES[type]), text(8, name), inside(9, bytesOf(raw))];
}

/** A setting of a step: a whole number, whole numbers, decimals, words, or a decimal on its own. */
export type Setting = number | number[] | Float32Array | string | string[] | { decimal: number };

function setting(name: string, v: Setting): Part {
  const kind = (n: number): Part => whole(20, n);
  if (typeof v === 'number') return [text(1, name), whole(3, v), kind(2)];
  if (typeof v === 'string') return [text(1, name), text(4, v), kind(3)];
  if (v instanceof Float32Array) return [text(1, name), inside(7, bytesOf(v)), kind(6)];
  if (!Array.isArray(v)) return [text(1, name), tag(2, 5), bytesOf(Float32Array.of(v.decimal)), kind(1)];
  if (typeof v[0] === 'string') return [text(1, name), (v as string[]).map((x) => text(9, x)), kind(8)];
  return [text(1, name), inside(8, (v as number[]).map(varint)), kind(7)];
}

// ---------- A calculation ----------

/** Size of each direction of a value. A name stands for a size that is left open. */
export type Shape = (number | string)[];

/** A calculation while it is written down. Every step gives the name of what comes out of it. */
export class Calculation {
  private readonly nodes: Part[] = [];
  private readonly values: Part[] = [];
  private readonly known = new Map<string, string>();
  private readonly ends: { in: Part[]; out: Part[] } = { in: [], out: [] };
  private count = 0;

  input(name: string, type: ValueType, shape: Shape, about: string): string {
    this.ends.in.push(described(name, type, shape, about));
    return name;
  }

  output(name: string, type: ValueType, shape: Shape, about: string, from: string): void {
    this.nodes.push(node('Identity', [from], [name], {}, ''));
    this.ends.out.push(described(name, type, shape, about));
  }

  /** Numbers that never change. The same ones are stored once. */
  constant(type: ValueType, dims: number[], values: ArrayLike<number>): string {
    const short = values.length <= 16 ? `${type} ${dims} ${Array.from(values, (v) => (Object.is(v, -0) ? '-0' : v))}` : null;
    const twin = short && this.known.get(short);
    if (twin) return twin;
    const name = `fixed_${++this.count}`;
    if (short) this.known.set(short, name);
    this.values.push(tensor(name, type, dims, values));
    return name;
  }

  double = (v: number): string => this.constant('double', [], [v]);
  sizes = (...v: number[]): string => this.constant('int64', [v.length], v);

  step(op: string, from: string[], settings: Record<string, Setting> = {}, domain = ''): string {
    const name = `${op.toLowerCase()}_${++this.count}`;
    this.nodes.push(node(op, from, [name], settings, domain));
    return name;
  }

  cast = (from: string, to: ValueType): string => this.step('Cast', [from], { to: TYPES[to] });

  /** The finished file. "notes" are pairs of a name and a text that other programs can read without running anything. */
  file(about: { name: string; text: string; version: string }, notes: Record<string, string>): Uint8Array<ArrayBuffer> {
    const graph: Part = [this.nodes.map((n) => inside(1, n)), text(2, about.name), this.values.map((v) => inside(5, v)), this.ends.in.map((v) => inside(11, v)), this.ends.out.map((v) => inside(12, v))];
    const sets: [string, number][] = [
      ['', OPSET],
      [TREES, 1],
    ];
    return join([
      whole(1, FORMAT),
      text(2, 'Findspot'),
      text(3, about.version),
      whole(5, 1),
      text(6, about.text),
      inside(7, graph),
      sets.map(([domain, version]) => inside(8, [text(1, domain), whole(2, version)])),
      Object.entries(notes).map(([k, v]) => inside(14, [text(1, k), text(2, v)])),
    ]);
  }
}

/** Old enough for every program of the last few years: ONNX 1.12 and ONNX Runtime 1.12, both of 2022. */
const FORMAT = 8;
const OPSET = 17;
/** Where the steps for decision trees come from. */
export const TREES = 'ai.onnx.ml';

const node = (op: string, from: string[], to: string[], settings: Record<string, Setting>, domain: string): Part => [
  from.map((x) => text(1, x)),
  to.map((x) => text(2, x)),
  text(3, to[0]),
  text(4, op),
  Object.entries(settings).map(([k, v]) => inside(5, setting(k, v))),
  domain ? text(7, domain) : [],
];

const described = (name: string, type: ValueType, shape: Shape, about: string): Part => [
  text(1, name),
  inside(2, inside(1, [whole(1, TYPES[type]), inside(2, shape.map((d) => inside(1, typeof d === 'number' ? whole(1, d) : text(2, d))))])),
  text(3, about),
];

// ---------- Reading ----------

const NOTES = 14;

/** The fields of a stored message, one after another. Null when it is not one. */
function* fieldsOf(b: Uint8Array): Generator<{ field: number; data: Uint8Array | null }> {
  let at = 0;
  const number = (): number => {
    let v = 0;
    for (let shift = 1; ; shift *= 128) {
      if (at >= b.length || shift > 2 ** 63) throw new Error('This is not a stored message.');
      const x = b[at++];
      v += (x & 127) * shift;
      if (x < 128) return v;
    }
  };
  while (at < b.length) {
    const t = number();
    const field = Math.floor(t / 8);
    const wire = t % 8;
    if (wire === 0) {
      number();
      yield { field, data: null };
      continue;
    }
    const size = wire === 1 ? 8 : wire === 5 ? 4 : wire === 2 ? number() : -1;
    if (size < 0 || field < 1 || at + size > b.length) throw new Error('This is not a stored message.');
    yield { field, data: b.subarray(at, at + size) };
    at += size;
  }
}

/** The notes in an ONNX file, without reading its calculation. Null when the file is not one. */
export function readNotes(file: Uint8Array): Map<string, string> | null {
  const notes = new Map<string, string>();
  const plain = new TextDecoder();
  let graph = false;
  try {
    for (const { field, data } of fieldsOf(file)) {
      if (field === 7 && data) graph = true;
      if (field !== NOTES || !data) continue;
      const pair = ['', ''];
      for (const x of fieldsOf(data)) if (x.data && x.field <= 2) pair[x.field - 1] = plain.decode(x.data);
      notes.set(pair[0], pair[1]);
    }
  } catch {
    return null;
  }
  return graph ? notes : null;
}

import { countVotes, packPixels, placeVotes, type Labelled, type Trees } from '../core/forest';
import type { Helper, Piece } from './cores';

/** Walks every tree for every pixel, just as countVotes does. It uses whole numbers only, so the answers are the same. */
const SHADER = /* wgsl */ `
struct Job { pixels: u32, features: u32, classes: u32, firstTree: u32, lastTree: u32, last: u32 }
@group(0) @binding(0) var<uniform> job: Job;
@group(0) @binding(1) var<storage, read> nodes: array<vec4<i32>>;
@group(0) @binding(2) var<storage, read> votes: array<u32>;
@group(0) @binding(3) var<storage, read> roots: array<i32>;
@group(0) @binding(4) var<storage, read> x: array<i32>;
@group(0) @binding(5) var<storage, read_write> sums: array<u32>;
@group(0) @binding(6) var<storage, read_write> best: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let p = id.x + id.y * 4194240u;
  if (p >= job.pixels) { return; }
  let at = p * job.features;
  let own = p * job.classes;
  for (var t = job.firstTree; t < job.lastTree; t++) {
    var k = roots[t];
    var n = nodes[k];
    while (n.z != 0) {
      k += select(1 + n.w, 1, x[at + u32(n.x)] <= n.y);
      n = nodes[k];
    }
    let leaf = u32(k) * job.classes;
    for (var c = 0u; c < job.classes; c++) { sums[own + c] += votes[leaf + c]; }
  }
  if (job.last == 0) { return; }
  var win = 0u;
  for (var c = 1u; c < job.classes; c++) { if (sums[own + c] > sums[own + win]) { win = c; } }
  best[p] = (win << 24u) | sums[own + win];
}`;

/** Longest a single order to the card should take, in milliseconds. The screen is drawn between orders, so it stays smooth. */
const ORDER_MS = 40;
/** Longest to go without looking at the queue again. */
const BATCH_MS = 160;

/** The graphics card, or null if there is none. Software that only imitates a card is slower than the processor. */
export async function graphicsCard(allowImitation = false): Promise<GPUDevice | null> {
  try {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter || (!allowImitation && isImitation(adapter.info))) return null;
    return await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize } });
  } catch {
    return null;
  }
}

export function isImitation(info: GPUAdapterInfo): boolean {
  return info.isFallbackAdapter || /swiftshader|llvmpipe|basic render/i.test(`${info.vendor} ${info.architecture} ${info.device} ${info.description}`);
}

type Cut = (piece: Piece) => { bands: Float32Array[]; mask: Uint8Array };
type Place = (out: Labelled, piece: Piece) => void;

export interface GraphicsHelper {
  helps: () => boolean;
  /** Takes the same trees each time it is asked, and can be asked again for the next part of an image. */
  label: (trees: Trees, cut: Cut, place: Place) => Helper;
  close: () => void;
}

/** Starts waking the card, which takes a moment, and returns a way to give it work once the trees are grown. */
export function graphicsHelper(allowImitation = false): GraphicsHelper {
  const waking = graphicsCard(allowImitation);
  let helped = false;
  let failed = false;
  let counter: ReturnType<typeof counterOn> | null = null;
  // The first batch is small, to see how fast this card is.
  let perPiece = 0;
  const label = (trees: Trees, cut: Cut, place: Place): Helper => async (queue) => {
    const device = await waking;
    if (!device || failed) return;
    let taken: Piece[] = [];
    try {
      const count = await (counter ??= counterOn(device, trees));
      for (;;) {
        // Take as many as the card can finish by the time the cores are through the rest.
        const fair = perPiece ? queue.left.length / (1 + perPiece * queue.pace()) : 2;
        const n = Math.min(Math.floor(fair), Math.max(1, Math.floor(BATCH_MS / (perPiece || BATCH_MS))));
        if (n < 1 || !queue.left.length) break;
        taken = queue.left.splice(0, n);
        const began = performance.now();
        const packed = taken.map((piece) => {
          const { bands, mask } = cut(piece);
          return { piece, size: mask.length, ...packPixels(bands, mask) };
        });
        const counted = await count(packed.map((p) => p.x));
        packed.forEach(({ piece, size, at }, i) => {
          const out = { labels: new Uint8Array(size), unsure: new Uint8Array(size) };
          placeVotes(counted[i], at, trees.roots.length, out);
          place(out, piece);
          queue.done(piece);
        });
        helped = true;
        perPiece = (performance.now() - began) / taken.length;
        taken = [];
      }
    } catch (e) {
      // A driver can fail at any time. The processor then does what is left.
      console.warn('The graphics card stopped helping', e);
      failed = true;
      queue.left.push(...taken);
    }
  };
  return { helps: () => helped, label, close: () => void waking.then((device) => device?.destroy()) };
}

/** Prepares the card to count votes, and tries it on a few pixels, because a wrong map would be worse than a slow one. */
async function counterOn(device: GPUDevice, trees: Trees): Promise<(x: Int32Array<ArrayBuffer>[]) => Promise<Uint32Array[]>> {
  const { features, classes } = trees;
  let failure: string | null = null;
  device.addEventListener('uncapturederror', (e) => (failure = e.error.message));
  const lost = device.lost.then((l) => Promise.reject(new Error(l.message || 'The graphics card was lost.')));
  lost.catch(() => {});
  const holding = (data: Int32Array | Uint32Array): GPUBuffer => {
    const b = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(b, 0, data as Int32Array<ArrayBuffer>);
    return b;
  };
  const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: SHADER }), entryPoint: 'main' } });
  const fixed = [holding(trees.nodes), holding(trees.votes), holding(trees.roots)];
  const all = trees.roots.length;
  let treesPerOrder = Math.min(all, 10);

  const count = async (parts: Int32Array<ArrayBuffer>[]): Promise<Uint32Array[]> => {
    const pixels = parts.reduce((a, p) => a + p.length / features, 0);
    if (!pixels) return parts.map(() => new Uint32Array(0));
    const buffer = (size: number, usage: number): GPUBuffer => device.createBuffer({ size, usage });
    const x = buffer(pixels * features * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    let at = 0;
    for (const p of parts) {
      device.queue.writeBuffer(x, at, p);
      at += p.byteLength;
    }
    const sums = buffer(pixels * classes * 4, GPUBufferUsage.STORAGE);
    const best = buffer(pixels * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const back = buffer(pixels * 4, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
    const jobs: GPUBuffer[] = [];
    try {
      for (let first = 0; first < all; ) {
        const last = Math.min(all, first + treesPerOrder);
        const job = buffer(32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        jobs.push(job);
        device.queue.writeBuffer(job, 0, Uint32Array.of(pixels, features, classes, first, last, last === all ? 1 : 0));
        const orders = device.createCommandEncoder();
        const pass = orders.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [job, ...fixed, x, sums, best].map((b, binding) => ({ binding, resource: { buffer: b } })) }));
        const groups = Math.ceil(pixels / 64);
        pass.dispatchWorkgroups(Math.min(groups, 65_535), Math.ceil(groups / 65_535));
        pass.end();
        if (last === all) orders.copyBufferToBuffer(best, 0, back, 0, pixels * 4);
        const began = performance.now();
        device.queue.submit([orders.finish()]);
        await Promise.race([device.queue.onSubmittedWorkDone(), lost]);
        const share = ORDER_MS / Math.max(1, performance.now() - began);
        treesPerOrder = Math.max(1, Math.min(all, Math.round(treesPerOrder * Math.min(4, share))));
        first = last;
      }
      await Promise.race([back.mapAsync(GPUMapMode.READ), lost]);
      if (failure) throw new Error(failure);
      const answer = new Uint32Array(back.getMappedRange().slice(0));
      let from = 0;
      return parts.map((p) => answer.subarray(from, (from += p.length / features)));
    } finally {
      for (const b of [x, sums, best, back, ...jobs]) b.destroy();
    }
  };

  const trial = trialPixels(trees);
  const [mine] = await count([trial]);
  if (countVotes(trees, trial).some((v, i) => v !== mine[i])) throw new Error('The graphics card counted differently from the processor.');
  return count;
}

/** Pixels with values on, just above and just below the trees' own thresholds, where a mistake would show first. */
function trialPixels({ nodes, features }: Trees): Int32Array<ArrayBuffer> {
  const seen: number[][] = Array.from({ length: features }, () => [0]);
  for (let k = 0; k < nodes.length; k += 4) if (nodes[k + 2]) seen[nodes[k]].push(nodes[k + 1] - 1, nodes[k + 1], nodes[k + 1] + 1);
  const x = new Int32Array(256 * features);
  for (let i = 0; i < x.length; i++) {
    const of = seen[i % features];
    x[i] = of[(i * 7919) % of.length];
  }
  return x;
}

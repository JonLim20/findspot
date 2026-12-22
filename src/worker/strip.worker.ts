/// <reference lib="webworker" />
import { buffersIn } from './buffers';
import { strips, type StripName } from './strips';

declare const self: DedicatedWorkerGlobalScope;

let run: (input: never) => unknown = () => null;

self.onmessage = (e: MessageEvent<{ name: StripName; shared: never } | { input: never }>) => {
  const m = e.data;
  if ('name' in m) {
    run = (input) => strips[m.name](m.shared, input);
    return;
  }
  try {
    const output = run(m.input);
    self.postMessage({ output }, buffersIn(output));
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};

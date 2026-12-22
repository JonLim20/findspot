import { runners, type JobName } from './jobs';

self.onmessage = async (e: MessageEvent<{ name: JobName; input: unknown }>) => {
  const { name, input } = e.data;
  try {
    const run = runners[name] as (i: unknown, r: (p: number, label: string) => void) => unknown;
    const output = await run(input, (progress, label) => self.postMessage({ progress, label }));
    self.postMessage({ output });
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};

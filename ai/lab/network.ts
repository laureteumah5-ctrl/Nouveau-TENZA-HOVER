// A trained pilot worked out in plain TypeScript, for the lab's page and the tests.
// (The game itself will run the ONNX file: phase 4.)
import { OBS_FULL, layoutOf } from '../../src/ai/observation';
import type { LabEnv } from './LabEnv';

export type Drive = (e: LabEnv) => { drive: number; steer: number };
/** Written by ai/train/watch.py: the layers' sizes, then the numbers of each layer (float32, base64). */
export interface PilotFile { sizes: number[]; data: string }

export function network(d: PilotFile): Drive {
  const f = answers(d), obs = new Float32Array(OBS_FULL);
  return (e) => {
    e.observe(obs);
    return f(obs);
  };
}

/** The same, from an observation. */
export function answers(d: PilotFile): (obs: Float32Array) => { drive: number; steer: number } {
  // (an earlier pilot reads the first numbers only)
  if (!layoutOf(d.sizes[0])) throw new Error(`pilot made for ${d.sizes[0]} numbers, no observation has that many`);
  const raw = Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0)), w = new Float32Array(raw.buffer);
  const layers: { a: Float32Array; b: Float32Array; n: number; m: number }[] = [];
  let at = 0;
  for (let i = 0; i < d.sizes.length - 1; i++) {
    const n = d.sizes[i], m = d.sizes[i + 1];
    layers.push({ a: w.subarray(at, at + n * m), b: w.subarray(at + n * m, at + n * m + m), n, m });
    at += n * m + m;
  }
  if (at !== w.length) throw new Error('pilot file cut short');
  return (obs) => {
    let x = obs;
    layers.forEach(({ a, b, n, m }, i) => {
      const y = new Float32Array(m);
      for (let j = 0; j < m; j++) {
        let v = b[j];
        for (let k = 0; k < n; k++) v += a[j * n + k] * x[k];
        // (as in ai/train/model.py: a ramp after the first layer, tanh after the others)
        y[j] = i === 0 ? Math.max(0, v) : Math.tanh(v);
      }
      x = y;
    });
    return { drive: x[0], steer: x[1] };
  };
}

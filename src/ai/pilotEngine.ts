// The pilot's model in the browser: ONNX Runtime (WebAssembly), downloaded the
// first time someone needs it and never with the game itself (about 4 MB
// packed), one session for the whole game.
import card from './pilot/pilot.json';
import modelUrl from './pilot/pilot.onnx?url';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { OBS_FULL } from './observation';
import { DECIDE_EVERY, PilotMind, unfit, type PilotCard, type PilotEngine } from './PilotMind';

type Ort = typeof import('onnxruntime-web/wasm');

/** A session on the model's bytes, as an engine. */
export async function openEngine(ort: Ort, model: Uint8Array): Promise<PilotEngine> {
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return {
    async run(observations, n) {
      const { action } = await session.run({ observation: new ort.Tensor('float32', observations, [n, observations.length / n]) });
      return action.data as Float32Array;
    },
  };
}

let mind: Promise<PilotMind | null> | null = null;
/** Why there is no pilot (null: there is one, or nobody asked yet). */
export let pilotTrouble: string | null = null;
/** Sessions opened since the page is there (it stays at 1). */
export let sessionsOpened = 0;

/** The pilot, loaded once for everyone; null when it cannot run here (no network, too old a browser…). */
export function loadPilot(): Promise<PilotMind | null> {
  return (mind ??= open().catch((e) => {
    pilotTrouble = e instanceof Error ? e.message : String(e);
    console.info('TENZA PILOT: not available here —', pilotTrouble);
    return null;
  }));
}

async function open(): Promise<PilotMind> {
  const why = (card as PilotCard).stopped ? `stopped: ${(card as PilotCard).stopped}` : unfit(card as PilotCard);
  if (why) throw new Error(why);
  const [ort, answer] = await Promise.all([import('onnxruntime-web/wasm'), fetch(modelUrl)]);
  if (!answer.ok) throw new Error(`model: ${answer.status}`);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  // (the very file that was checked against the training)
  if (bytes.length !== card.bytes) throw new Error(`model: ${bytes.length} bytes instead of ${card.bytes}`);
  if (crypto.subtle) {
    const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (sum !== card.sha256) throw new Error('model: not the file that was checked');
  }
  // (one thread: several need a page cut off from the others, which the TV's videos forbid)
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm: wasmUrl };
  const engine = await openEngine(ort, bytes);
  sessionsOpened++;
  return new PilotMind(card as PilotCard, engine);
}

/** Measures it in this browser (tests): `seats` pilots deciding for `seconds`, driving nobody. */
export async function probePilot(seats: number, seconds: number) {
  const t0 = performance.now(), m = await loadPilot();
  if (!m) return { ok: false, why: pilotTrouble };
  const loadMs = performance.now() - t0, before = { ...m.stats };
  const all = Array.from({ length: seats }, (_, k) => m.join((out, at) => {
    for (let i = 0; i < OBS_FULL; i++) out[at + i] = Math.sin(i * 1.7 + k + m.stats.runs * 0.1);
    return true;
  }));
  let frames = 0, answered = 0;
  const start = performance.now();
  await new Promise<void>((done) => {
    const tick = () => {
      const now = performance.now();
      frames++;
      void m.update(now);
      if (now - start > DECIDE_EVERY * 3) answered += all.filter((s) => s.answer(now)).length / seats;
      if (now - start < seconds * 1000) requestAnimationFrame(tick);
      else done();
    };
    tick();
  });
  all.forEach((s) => s.leave());
  const runs = m.stats.runs - before.runs;
  return {
    ok: true, version: m.card.version, loadMs: Math.round(loadMs), sessions: sessionsOpened, seats, fps: frames / seconds, runsPerSecond: runs / seconds,
    msPerRun: (m.stats.totalMs - before.totalMs) / Math.max(1, runs), worstMs: m.stats.worstMs, failed: m.stats.failed - before.failed, answered: answered / Math.max(1, frames),
  };
}

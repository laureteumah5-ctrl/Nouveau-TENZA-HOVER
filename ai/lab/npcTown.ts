// The city's hoverboarders with and without TENZA PILOT, in the real city with
// its traffic, for `minutes`: who bumps, who falls, who gets stuck, who runs a
// red light. npx tsx ai/lab/npcTown.ts <pilot.json | rules> <seed> <minutes> [riders with the model at once]
import './headless';
import fs from 'node:fs';
import type { PilotCard } from '../../src/ai/PilotMind';
import type { PilotFile } from './network';

export interface TownMarks {
  who: string; seed: number; minutes: number;
  /** Rider-minutes watched near the player. */ ridden: number;
  things: number; cars: number; npcs: number; /** bumps of riders the model did not drive */ others: number; staggers: number; falls: number; turns: number; reds: number; stops: number;
  /** Longest wait (s), rider-seconds stopped with nothing to wait for. */ longest: number; stuck: number;
  /** Largest step in one frame beyond the speed (m); metres off the line, mean and worst. */ jump: number; lat: number; worstLat: number;
  meanSpeed: number; kmDone: number; pilot: Record<string, unknown>; msPerFrame: number;
}

export async function town(file: string | null, seed: number, minutes: number, max = 6): Promise<TownMarks> {
  let r = (seed * 7919 + 13) >>> 0;
  const was = Math.random;
  Math.random = () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296;
  const THREE = await import('three');
  const { TrafficSystem } = await import('../../src/game/engine/TrafficSystem');
  const { PedestrianSystem } = await import('../../src/game/engine/PedestrianSystem');
  const { PilotMind } = await import('../../src/ai/PilotMind');
  const { layoutOf } = await import('../../src/ai/observation');
  const { getSignal, hasSignal } = await import('../../src/game/world/signals');
  const { BLOCK_SIZE } = await import('../../src/data/world');
  const { lanePos } = await import('../../src/game/engine/RiderNav');
  const { answers } = await import('./network');
  const { cityWorld } = await import('./scenarios');
  const cw = cityWorld();
  const traffic = new TrafficSystem(new THREE.Scene(), false), peds = new PedestrianSystem(new THREE.Scene(), false);
  traffic.setDensity(30, 10);
  peds.setTarget(70);
  peds.setScenery(cw);
  const player = { x: 60, z: -20, heading: 0, speed: 0, mounted: false };
  traffic.setPedestrianSource(() => peds.getPositions());
  traffic.setRiderSource(() => peds.getRiders());
  peds.setVehicleSource(() => traffic.getNearby(player.x, player.z, 230));
  let clock = 0, frames = 0;
  const lag = Number(process.env.LAG ?? 0), waiting: (() => void)[] = [];
  peds.pilots.clock = () => clock;
  peds.pilots.anySpeed = true;
  if (file) {
    const net = JSON.parse(fs.readFileSync(file, 'utf8')) as PilotFile, f = answers(net), size = net.sizes[0];
    peds.pilots.max = max;
    peds.pilots.use(new PilotMind({ version: 0, obsVersion: layoutOf(size), obsSize: size, parameters: 0, bytes: 0, sha256: '' } as PilotCard, {
      // (LAG frames before the answer comes, as in a busy game)
      run: async (o, n) => {
        const out = Float32Array.from(Array.from({ length: n }, (_, i) => f(o.slice(i * size, (i + 1) * size))).flatMap((a) => [a.drive, a.steer]));
        for (const until = frames + lag; frames < until; ) await new Promise<void>((r) => waiting.push(r));
        return out;
      },
    }));
  }
  type P = { id: number; kind: string; axis: 'x' | 'z'; dir: 1 | -1; road: number; laneOff: number; s: number; x: number; z: number; v: number; cruise: number; stumble: number; turn: unknown; walk?: unknown; stay?: unknown; hw?: unknown; ramp?: unknown; holdD?: number; shift?: number; heading: number };
  const inner = peds as unknown as { peds: P[]; bumpStats: Record<string, number>; riderStats: { falls: number; turns: number }; knock: (p: P, dx: number, dz: number, closing: number, at?: number) => boolean };
  const m: TownMarks = { who: file ?? 'rules', seed, minutes, ridden: 0, things: 0, cars: 0, npcs: 0, others: 0, staggers: 0, falls: 0, turns: 0, reds: 0, stops: 0, longest: 0, stuck: 0, jump: 0, lat: 0, worstLat: 0, meanSpeed: 0, kmDone: 0, pilot: {}, msPerFrame: 0 };
  // Bumps of the hoverboarders within reach of the model (the same ones, with or without it)
  const HB = (p: P) => p.kind === 'hoverboarder' && !p.hw && !p.ramp && Math.hypot(p.x - player.x, p.z - player.z) < 75;
  const knock = inner.knock.bind(peds);
  let cause = '';
  for (const k of ['byThings', 'byCars'] as const) {
    let n = 0;
    Object.defineProperty(inner.bumpStats, k, { get: () => n, set: (v: number) => { n = v; cause = k; } });
  }
  const log = process.env.LOG === '1';
  // With a model: only the bumps of the riders it drives, or drove less than 5 s before. The others are not its doing
  const drove = new Map<number, number>(), its = (p: P) => !file || clock - (drove.get(p.id) ?? -Infinity) < 5000;
  inner.knock = (p, dx, dz, closing, at) => {
    const by = cause || 'byNpc';
    cause = '';
    if (HB(p) && p.stumble <= 0) {
      if (!its(p)) m.others++;
      else if (by === 'byThings') m.things++;
      else if (by === 'byCars') m.cars++;
      else if (closing >= (at ?? 1.2)) m.npcs++;
      if (log) console.log(`${(clock / 1000).toFixed(1)} s ${by} rider ${p.id} ai ${peds.pilots.rides.has(p as never)} at ${p.x.toFixed(1)},${p.z.toFixed(1)} v ${p.v.toFixed(1)} closing ${closing.toFixed(1)} turn ${Boolean(p.turn)} lane ${p.laneOff}`);
    }
    return knock(p, dx, dz, closing, at);
  };
  const last = new Map<number, { x: number; z: number; t: number; mx: number; mz: number; along: number; axis: string; ai: boolean }>();
  const dt = 1 / 30, idles = new Map<number, number>();
  let nLat = 0, sumV = 0, nV = 0, ms = 0;
  for (let i = 0; i < minutes * 1800; i++) {
    const time = i / 30 + seed * 11;
    clock = (i * 1000) / 30;
    // (the player goes round the blocks slowly on the pavement: other streets, other riders)
    traffic.update(dt, time, player);
    // (fewer people on foot, so that more of the riders come)
    for (const p of inner.peds) if ((p.kind === 'walker' || p.kind === 'jogger') && p.id % 4 && !(p as { gone?: boolean }).gone) (p as { gone?: boolean }).gone = true;
    const t0 = performance.now();
    peds.update(dt, time, player);
    ms += performance.now() - t0;
    frames++;
    for (const go of waiting.splice(0)) go();
    await null; await null; await null; await null;
    if (process.env.AT && i % 150 === 0) {
      const [ax, az, ar] = process.env.AT.split(',').map(Number);
      const l = inner.peds.filter((p) => Math.hypot(p.x - ax, p.z - az) < ar).map((p) => { const ride = peds.pilots.rides.get(p as never), q = p as unknown as Record<string, unknown>; return `${p.id}${p.kind[0]}${ride ? ride.co.driver[0] : '-'} ${p.x.toFixed(1)},${p.z.toFixed(1)} h${p.heading.toFixed(1)} v${p.v.toFixed(1)} t${p.turn ? Number(q.tu).toFixed(2) : '-'} hold${p.holdD?.toFixed(1)} jam${Number(q.jamT ?? 0).toFixed(0)} st${p.stumble.toFixed(1)}${p.walk ? ' walk' : ''}${p.stay ? ' stay' : ''}`; });
      if (l.length) console.log(`${(i / 30).toFixed(0)} s: ${l.join(' | ')}`);
    }
    for (const p of inner.peds) {
      if (process.env.ID === String(p.id) && time - seed * 11 > Number(process.env.FROM) && time - seed * 11 < Number(process.env.TO) && i % 3 === 0) {
        const q = lanePos(p as never, p.s), ride = peds.pilots.rides.get(p as never);
        console.log(`${(time - seed * 11).toFixed(1)} x${p.x.toFixed(2)} z${p.z.toFixed(2)} h${p.heading.toFixed(2)} v${p.v.toFixed(2)} off${Math.hypot(p.x - q.x, p.z - q.z).toFixed(2)} turn${p.turn ? 1 : 0} tu${(p as { tu?: number }).tu?.toFixed(2)} hold${p.holdD?.toFixed(1)} ai${ride ? ride.co.driver : '-'} lat${ride?.co.place.lat.toFixed(2)} s${ride?.co.place.s.toFixed(1)}`);
      }
      if (!HB(p)) {
        last.delete(p.id);
        continue;
      }
      const ai = peds.pilots.rides.has(p as never);
      if (ai) drove.set(p.id, clock);
      if (p.walk || p.stay) {
        last.delete(p.id);
        continue;
      }
      m.ridden += dt / 60;
      sumV += p.v;
      nV++;
      m.kmDone += (p.v * dt) / 1000;
      const l = last.get(p.id);
      if (!p.turn && !p.shift && p.stumble <= 0) {
        const q = lanePos(p as never, p.s), d = Math.hypot(p.x - q.x, p.z - q.z);
        m.lat += d;
        nLat++;
        if (ai) m.worstLat = Math.max(m.worstLat, d);
        // Over the stop line on a red (red for a second already)
        const next = p.dir > 0 ? Math.floor((p.s + 16.6) / BLOCK_SIZE) * BLOCK_SIZE : Math.ceil((p.s - 16.6) / BLOCK_SIZE) * BLOCK_SIZE, line = next - p.dir * 16.6;
        if (l && l.axis === p.axis && (l.along - line) * p.dir < 0.6 && (p.s - line) * p.dir >= 0.6) {
          const [ix, iz] = p.axis === 'x' ? [next, p.road] : [p.road, next];
          if (hasSignal(ix, iz)) {
            m.stops++;
            const a = p.axis === 'x' ? 'ew' : 'ns';
            if (getSignal(ix, iz, a, time) === 'red' && getSignal(ix, iz, a, time - 1) === 'red') {
              m.reds++;
              if (log) console.log(`${(clock / 1000).toFixed(1)} s red rider ${p.id} ai ${ai} v ${p.v.toFixed(1)}`);
            }
          }
        }
      }
      if (l) {
        const j = Math.hypot(p.x - l.x, p.z - l.z) - p.v * dt * 1.2;
        if (j > m.jump) {
          m.jump = j;
          if (log && j > 0.3) console.log(`${(clock / 1000).toFixed(1)} s jump ${j.toFixed(2)} rider ${p.id} ai ${ai} was ${l.ai} turn ${Boolean(p.turn)} v ${p.v.toFixed(1)}`);
        }
      }
      const still = l && Math.hypot(p.x - l.mx, p.z - l.mz) < 0.5;
      if (!still || p.stumble > 0) idles.delete(p.id);
      if (still && p.stumble <= 0) {
        const wait = time - l!.t;
        if (wait > m.longest) m.longest = wait;
        // (only the time with no line to wait at counts)
        const idle = (p.holdD ?? Infinity) > 12 ? (idles.get(p.id) ?? 0) + dt : 0;
        idles.set(p.id, idle);
        if (idle > 5) {
          m.stuck += dt;
          if (log && idle - 5 <= dt) {
            const fx = Math.sin(p.heading), fz = Math.cos(p.heading), front = (k: string, l: { x: number; z: number; speed?: number; v?: number }[]) => l.map((o) => [k, ((o.x - p.x) * fx + (o.z - p.z) * fz).toFixed(1), (-(o.x - p.x) * fz + (o.z - p.z) * fx).toFixed(1), (o.speed ?? o.v ?? 0).toFixed(1)]).filter((o) => +o[1] > 0 && +o[1] < 14 && Math.abs(+o[2]) < 3);
            console.log(`${(clock / 1000).toFixed(1)} s waiting rider ${p.id} ai ${ai} lane ${p.laneOff} at ${p.x.toFixed(1)},${p.z.toFixed(1)} turn ${Boolean(p.turn)}`, JSON.stringify([...front('car', traffic.getNearby(p.x, p.z, 40)), ...front('npc', inner.peds.filter((o) => o !== p).map((o) => ({ x: o.x, z: o.z, v: o.v }))), ...front('player', [player])]));
          }
        }
      }
      last.set(p.id, { x: p.x, z: p.z, axis: p.axis, along: p.s, ai, ...(still && p.stumble <= 0 ? { t: l!.t, mx: l!.mx, mz: l!.mz } : { t: time, mx: p.x, mz: p.z }) });
    }
  }
  Math.random = was;
  m.falls = inner.riderStats.falls;
  m.turns = inner.riderStats.turns;
  m.staggers = inner.bumpStats.staggers;
  m.lat /= Math.max(1, nLat);
  m.meanSpeed = sumV / Math.max(1, nV);
  m.msPerFrame = ms / frames;
  m.pilot = peds.pilots.status();
  return m;
}

if (process.argv[1]?.endsWith('npcTown.ts')) {
  const [file = 'rules', seed = '1', minutes = '5', max = '6'] = process.argv.slice(2);
  const m = await town(file === 'rules' ? null : file, Number(seed), Number(minutes), Number(max));
  console.log(JSON.stringify(m, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));
}

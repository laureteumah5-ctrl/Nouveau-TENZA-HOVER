// The rider in the metro (src/data/metro.ts): carried by the train they stand
// in, held in it by its walls, let through the doors; the people around, the
// next trains for the HUD. The trains follow the clock of the day, so all the
// players online see the same ones.
import {
  METRO, METRO_BOX, METRO_LEG, METRO_TRAIN, inMetro, metroCellAt, metroCellX, metroGateSide, metroHold, metroPeople, metroPhase, metroStation, metroTrainX, metroWait,
  type MetroAboard, type MetroTrack, type MetroZone,
} from '../../data/metro';
import type { LocalPerson } from './ErablesLife';

/** Steps (rad) per metre walked, as the walkers' (PeopleModels' WALK_PHASE_PER_M). */
const PHASE_PER_M = Math.PI / 0.6;

export interface MetroAhead { zone: MetroZone; seconds: number }
/** What the HUD shows underground. */
export interface MetroHud {
  station: string;
  /** The trip is paid (else the gates ask for it). */
  ticket: boolean;
  /** In a train: the station it goes to (or stands at, doors open). */
  aboard: { next: string; open: boolean; seconds: number } | null;
  /** The two platforms (1: right of the stairs one came down, 2: left): the next station, the wait, the other areas on the way. */
  ways: { track: MetroTrack; next: string; wait: number; ahead: MetroAhead[] }[];
}

export class MetroSystem {
  aboard: MetroAboard | null = null;
  /** The rider is down there. */
  inside = false;
  /** This frame's time on the trains' clock (s). */
  clock = Date.now() / 1000;
  /** Tests: another time (s added to the clock). */
  offset = 0;
  /** A trip is paid: good till one goes out by the gates after riding. */
  ticket = false;
  /** The gates let the rider through (going out is free). */
  gateOpen = false;
  private rode = false;
  private paidSide = false;
  private asked = false;
  private lastX = 0;
  private wasOpen: Record<string, boolean> = {};

  /** Before the rider moves: the train they are in takes them along. Returns how far (m along x). */
  carry(pos: { x: number; z: number }): number {
    this.clock = Date.now() / 1000 + this.offset;
    this.inside = inMetro(pos.x, pos.z);
    if (!this.inside) this.aboard = null;
    if (!this.aboard) return 0;
    const tx = metroTrainX(this.aboard.track, this.aboard.train, this.clock), dx = tx - this.lastX;
    this.lastX = tx;
    pos.x += dx;
    return dx;
  }

  /** After they moved: kept in the train, or off it by its open doors. */
  hold(pos: { x: number; z: number }) {
    if (!this.inside) return;
    this.aboard = metroHold(pos, this.clock);
    if (!this.aboard) return;
    this.lastX = metroTrainX(this.aboard.track, this.aboard.train, this.clock);
    if (metroPhase(this.aboard.track, this.clock).p > 0) this.rode = true;
  }

  /** The gates, after the rider moved. True once when they stand before them without a ticket: the fare is asked. */
  gates(pos: { x: number }): boolean {
    if (!this.inside) {
      this.gateOpen = this.asked = false;
      return false;
    }
    if (this.aboard) {
      this.gateOpen = false;
      this.paidSide = true;
      return false;
    }
    const a = metroGateSide(pos.x);
    if (Math.abs(a) > 0.3) {
      // (just out: the next trip is asked only once they come back)
      if (this.paidSide && a > 0) this.asked = true;
      this.paidSide = a < 0;
    }
    // (out after a ride: the ticket is over)
    if (!this.paidSide && this.rode && a > 0.9) this.ticket = this.rode = false;
    if (a > 1.6) this.asked = false;
    this.gateOpen = this.paidSide ? a > -2.2 : this.ticket && a < 2.2;
    if (this.paidSide || this.ticket || this.asked || a > 1.1) return false;
    return (this.asked = true);
  }

  /** The room the camera stays in: the car, or the platform. */
  cameraBox(x: number): { x0: number; x1: number; z0: number; z1: number; top: number } {
    if (this.aboard) {
      const { track } = this.aboard, a = METRO.z + track * (METRO_BOX.train0 + 0.25), b = METRO.z + track * (METRO_BOX.train1 - 0.25);
      return { x0: this.lastX - METRO_TRAIN.inX - 0.4, x1: this.lastX + METRO_TRAIN.inX + 0.4, z0: Math.min(a, b), z1: Math.max(a, b), top: METRO.y + METRO_TRAIN.ceiling };
    }
    const cx = metroCellX(metroCellAt(x));
    return { x0: cx - METRO_BOX.half + 0.5, x1: cx + METRO_BOX.half - 0.5, z0: METRO.z - METRO_BOX.edge + 0.35, z1: METRO.z + METRO_BOX.edge - 0.35, top: METRO.y + METRO_BOX.ceiling - 0.45 };
  }

  /** The people of the station the rider is in, and of the trains there. */
  people(x: number): LocalPerson[] {
    if (!this.inside) return [];
    const cell = this.aboard ? Math.round((this.lastX - this.aboard.track * metroPhase(this.aboard.track, this.clock).p * METRO.step - METRO.x) / METRO.step) : metroCellAt(x);
    return ([1, -1] as const).flatMap((track) => metroPeople(track, cell, this.clock)).map((p) => ({
      id: p.id, x: p.x, y: METRO.y, z: p.z, heading: p.heading, phase: p.walked * PHASE_PER_M, jog: false, moving: p.moving, role: p.task === 'wait' ? 'metro' : p.task === 'ride' ? 'metroRide' : 'metroOut',
    }));
  }

  /** The doors heard this frame (opening, shutting), and how fast the nearest train runs. */
  sounds(): { chime: 'open' | 'shut' | null; speed: number } {
    let chime: 'open' | 'shut' | null = null, speed = 0;
    for (const track of [1, -1] as const) {
      if (this.aboard && this.aboard.track !== track) continue;
      const f = metroPhase(track, this.clock), open = f.t > METRO_LEG.open - 0.3 && f.t < METRO_LEG.close - 0.9, k = String(track);
      if (this.wasOpen[k] !== undefined && this.wasOpen[k] !== open) chime = open ? 'open' : 'shut';
      this.wasOpen[k] = open;
      // (from the platform: heard as it comes in and pulls away)
      const near = this.aboard ? 1 : Math.max(0, 1 - Math.min(f.p, 1 - f.p) * 2.6);
      speed = Math.max(speed, f.speed * near);
    }
    return { chime, speed };
  }

  hud(x: number): MetroHud | null {
    if (!this.inside) return null;
    const cell = metroCellAt(x), at = metroStation(cell);
    const ways = ([1, -1] as const).map((track) => {
      const ahead: MetroAhead[] = [], wait = metroWait(track, this.clock);
      for (let k = 1; k < 20; k++) {
        const st = metroStation(cell + track * k);
        if (st.zone !== at.zone && !ahead.some((a) => a.zone === st.zone)) ahead.push({ zone: st.zone, seconds: wait + k * METRO_LEG.total });
      }
      return { track, next: metroStation(cell + track).name, wait: Math.ceil(wait), ahead: ahead.slice(0, 2) };
    });
    if (!this.aboard) return { station: at.name, ticket: this.ticket, aboard: null, ways };
    const { track } = this.aboard, f = metroPhase(track, this.clock);
    const from = Math.round((this.lastX - track * f.p * METRO.step - METRO.x) / METRO.step), stopped = f.t < METRO_LEG.close;
    return {
      station: at.name, ticket: this.ticket, ways: ways.filter((w) => w.track === track),
      aboard: { next: metroStation(stopped ? from : from + track).name, open: stopped, seconds: Math.max(0, Math.ceil(stopped ? METRO_LEG.close - f.t : METRO_LEG.total - f.t + METRO_LEG.open)) },
    };
  }
}

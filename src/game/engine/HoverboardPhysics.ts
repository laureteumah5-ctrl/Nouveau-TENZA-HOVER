// Hoverboard & rider physics.
//
// Mounted:
//  - 5 downward ground probes ("raycasts" against the world height field):
//    centre, nose, tail, left, right → hover target height, pitch and roll;
//  - spring/damper suspension on the levitation field, gravity when out of it;
//  - thrust with a power curve (no instant top speed), coasting drag, braking,
//    reverse; lateral grip that lets the board carve or slide (rain = less grip);
//  - yaw inertia, speed-sensitive steering, banking;
//  - balance: damped oscillator disturbed by centrifugal force, impacts, hard
//    landings, worn parts; gyro assistance stabilises it; |balance| > tolerance
//    = fall;
//  - collisions: circle vs static world, impulse response with restitution;
//    damage uses the NORMAL impact speed (grazing a wall is not a crash).
// Dismounted: simple walking controller (camera relative).
import { WORLD_BOUNDS, getGroundHeight } from '../../data/world';
import { CollisionWorld, Contact } from './CollisionSystem';

export interface BoardParams {
  maxSpeed: number; // m/s (already includes drive mode, parts, battery limp)
  reverseMax: number; // m/s
  accel: number; // m/s² at low speed
  brakeDecel: number; // m/s²
  steerRate: number; // rad/s at low speed
  grip: number; // lateral grip (1/s)
  hoverHeight: number; // m
  jumpVelocity: number; // m/s
  mass: number; // kg (board + rider)
  stabilization: number; // balance spring
  balanceTolerance: number; // fall threshold
  fallImmune: boolean;
  instability: number; // 0..1 worn parts noise
  airControl: number;
  /**
   * On wheels (self-balancing): it stands on them at hoverHeight even when
   * off, firmly (no hover spring), tilts forward to speed up and back to
   * brake, and does not bank in turns.
   */
  wheeled?: boolean;
  /**
   * On ice: how much of a turn the way it goes follows (1, or none: all of it,
   * it carves); the rest of the turn is a slide the grip takes up slowly.
   */
  hold?: number;
  /**
   * Roads with sheets of ice: the braking (m/s²) left on the iciest of them.
   * Whoever plans a braking (TENZA PILOT, its guard) counts on that one: the
   * next sheet may be just ahead. None said: `brakeDecel` all along.
   */
  brakeAhead?: number;
}
/** The braking to count on for what is ahead (m/s²). */
export const sureBrakes = (p: Pick<BoardParams, 'brakeDecel' | 'brakeAhead'>): number => Math.min(p.brakeDecel, p.brakeAhead ?? p.brakeDecel);

export interface ControlInput {
  throttle: number; // -1..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. 1 (right)
  jump: boolean;
  feetActive: boolean; // any foot pressure / steering held (manual balance)
}

export interface StepEvents {
  impactSpeed: number; // normal speed of the worst impact this step (m/s)
  impactTag: string | null;
  landingSpeed: number; // vertical speed at landing (m/s, positive)
  fell: boolean;
  fellReason: 'balance' | 'impact' | 'landing' | null;
  jumped: boolean;
  stepHit: boolean; // hit a curb higher than the hover height
}

const GRAVITY = 18;
/** Gravity along a slope (m/s² for a slope of 1). */
export const SLOPE_G = 9.81;
const PLAYER_RADIUS = 0.55;
const WALK_RADIUS = 0.35;
/** The boards float over the water, people wade in it: only what steers by itself goes round it. */
const solid = (tag: Contact['tag']) => tag !== 'water';
/** Water people can go into and boards ride on. */
export interface WaterUnder {
  /** Height (world) of its surface at a point, waves included; null where there is none. */
  level: (x: number, z: number) => number | null;
  /** Depth of its bed under the ground around (m); 0 where there is none. */
  depth: (x: number, z: number) => number;
}

export class HoverboardPhysics {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  vx = 0;
  vz = 0;
  vy = 0;
  yawRate = 0;
  pitch = 0;
  roll = 0;
  balance = 0;
  balanceVel = 0;
  airborne = false;
  airTime = 0;
  groundHeight = 0;
  heightAboveGround = 0;
  lastContacts: Contact[] = [];
  lateralG = 0;
  /** The pond (the game sets it; null in the training lab: dry ground everywhere). */
  water: WaterUnder | null = null;
  /** How much the snow or the water holds back someone on foot (0 … 1). */
  wade = 0;
  /** Ice under the feet (0 … 1): slow to start, slow to stop. */
  slick = 0;
  private contacts: Contact[] = [];
  private noiseT = Math.random() * 100;

  constructor(private world: CollisionWorld) {}

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  get forwardSpeed(): number {
    return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);
  }

  /** `y`: the height to land at where the ground has two levels (the bridge of the interchange: on it, or under it). */
  teleport(x: number, z: number, heading: number, y?: number) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = this.vz = this.vy = 0;
    this.yawRate = 0;
    this.balance = this.balanceVel = 0;
    this.groundHeight = getGroundHeight(x, z, y);
    this.y = this.groundHeight + 0.1;
    this.unstick();
  }

  /** Moves the rider out of any solid collider (after teleport / respawn / recovery). */
  unstick() {
    const p = { x: this.x, z: this.z };
    for (let i = 0; i < 6; i++) {
      this.world.resolveCircle(p, PLAYER_RADIUS + 0.2, this.y, this.contacts);
      if (this.contacts.length === 0) break;
    }
    this.x = p.x;
    this.z = p.z;
  }

  /** What a board rides on at a point: the ground, or the waves over it. */
  private under(x: number, z: number): number {
    const g = getGroundHeight(x, z, this.y), w = this.water?.level(x, z);
    return w == null ? g : Math.max(g, w);
  }
  /** What someone on foot stands on: the ground, or the bed of the water. */
  private footing(): number {
    return getGroundHeight(this.x, this.z, this.y + (this.water?.depth(this.x, this.z) ?? 0)) - (this.water?.depth(this.x, this.z) ?? 0);
  }

  private probe(fx: number, fz: number, rx: number, rz: number) {
    // (this.y: on the bridge of the interchange, or on the highway under it)
    const c = this.under(this.x, this.z);
    const nose = this.under(this.x + fx * 0.95, this.z + fz * 0.95);
    const tail = this.under(this.x - fx * 0.95, this.z - fz * 0.95);
    const left = this.under(this.x - rx * 0.45, this.z - rz * 0.45);
    const right = this.under(this.x + rx * 0.45, this.z + rz * 0.45);
    return { c, nose, tail, left, right, max: Math.max(c, nose, tail, left, right) };
  }

  /**
   * Mounted step. `after` runs after every sub-step (under 0.9 m of travel): what moves
   * (cars, passers-by, riders) is hit there, not jumped over by a slow frame.
   */
  stepMounted(dt: number, input: ControlInput, p: BoardParams, powered: boolean, after?: () => void): StepEvents {
    const ev: StepEvents = { impactSpeed: 0, impactTag: null, landingSpeed: 0, fell: false, fellReason: null, jumped: false, stepHit: false };
    // Sub-steps keep collisions stable at 500 km/h.
    const travel = this.speed * dt;
    const steps = Math.min(10, Math.max(1, Math.ceil(travel / 0.6), Math.ceil(dt / 0.02)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.substepMounted(h, input, p, powered, ev, i === 0);
      after?.();
    }
    return ev;
  }

  private substepMounted(dt: number, input: ControlInput, p: BoardParams, powered: boolean, ev: StepEvents, first: boolean) {
    const sinH = Math.sin(this.heading), cosH = Math.cos(this.heading);
    const fx = sinH, fz = cosH; // forward
    const rx = -cosH, rz = sinH; // right
    let vF = this.vx * fx + this.vz * fz;
    let vR = this.vx * rx + this.vz * rz;

    // --- Ground probes & levitation --------------------------------------
    const g = this.probe(fx, fz, rx, rz);
    const hover = powered || p.wheeled ? p.hoverHeight : 0.02;
    const target = g.max + hover;
    const prevAirborne = this.airborne;
    if (this.y < g.max + 0.01) {
      // Hit a step higher than the board: pop up and lose a little speed.
      if (g.max - this.y > 0.12 && Math.abs(vF) > 3) {
        ev.stepHit = true;
        vF *= 0.94;
      }
      this.y = g.max + 0.01;
      if (this.vy < 0) this.vy = 0;
    }
    const inField = this.y <= target + 0.35 + hover * 0.5;
    // Landing a jump on a slope: the fall along the slope carries on as speed
    // along it (down a slope the board comes out faster; against a rise it loses some)
    if (inField && prevAirborne && this.airTime > 0.25 && this.vy < -1) {
      const s = slopeOf(g);
      if (s !== null) {
        const along = (vF + this.vy * s) / Math.sqrt(1 + s * s);
        vF += Math.max(-6, Math.min(8, along - vF));
      }
    }
    if (inField) {
      // (on wheels: the tyres on the ground, critically damped, no bounce)
      const k = p.wheeled ? 900 : powered ? 140 : 60;
      const c = p.wheeled ? 60 : powered ? 16 : 20;
      this.vy += (k * (target - this.y) - c * this.vy) * dt;
      this.vy -= GRAVITY * 0.15 * dt;
      if (prevAirborne && this.airTime > 0.25) ev.landingSpeed = Math.max(ev.landingSpeed, -this.vy);
      this.airborne = false;
      this.airTime = 0;
    } else {
      this.vy -= GRAVITY * dt;
      this.airborne = true;
      this.airTime += dt;
    }
    if (first && input.jump && !this.airborne && powered) {
      this.vy = p.jumpVelocity;
      this.airborne = true;
      ev.jumped = true;
    }
    const prevVy = this.vy;
    this.y += this.vy * dt;
    if (this.y < g.max) {
      if (prevVy < -4) ev.landingSpeed = Math.max(ev.landingSpeed, -prevVy);
      this.y = g.max;
      this.vy = 0;
    }
    this.groundHeight = g.c;
    this.heightAboveGround = this.y - g.max;

    // --- Longitudinal ---------------------------------------------------------
    const control = this.airborne ? p.airControl : 1;
    const maxS = Math.max(0.1, p.maxSpeed);
    if (powered && input.throttle > 0.01) {
      const ratio = Math.max(0, vF) / maxS;
      const curve = Math.max(0, 1 - Math.pow(Math.min(ratio, 1.2), 2.4));
      // Thrust also makes up for the drag in proportion to the throttle, so at
      // full throttle the board really reaches its top speed (shown in the HUD)
      const drag = 0.05 + 0.0009 * vF * vF;
      if (vF < maxS) vF += (p.accel * curve + drag) * input.throttle * control * dt;
      else vF -= (vF - maxS) * 1.5 * dt; // above cap (after boost) ease back
    } else if (powered && input.throttle < -0.01) {
      if (vF > 0.5) vF -= p.brakeDecel * 0.8 * -input.throttle * dt;
      // Reverse: the lever sets the reverse speed (-100 % = full reverse)
      // (as forwards: the same push and the same ease towards the top speed)
      else if (vF > -p.reverseMax * -input.throttle) {
        // (never negative: a negative number to a fractional power is NaN, and a NaN speed ends the game)
        const ratio = Math.max(0, Math.min(1.2, -vF / Math.max(0.1, p.reverseMax)));
        const curve = Math.max(0, 1 - Math.pow(ratio, 2.4));
        vF += (p.accel * curve + 0.05 + 0.0009 * vF * vF) * input.throttle * control * dt;
      }
    }
    if (input.brake > 0) {
      const b = p.brakeDecel * input.brake * dt;
      vF = Math.abs(vF) <= b ? 0 : vF - Math.sign(vF) * b;
    }
    // Slopes: gravity along the ground slows the board going up and speeds it
    // up going down (a hovering board a little less: its field leans with it)
    // (steep faces too, off the road; only a kerb under the board is not a slope)
    if (!this.airborne) {
      const slope = slopeOf(g);
      if (slope !== null && Math.abs(slope) > 0.004) vF -= SLOPE_G * slope * (p.wheeled ? 1 : 0.85) * dt;
      // across a slope the board is pulled down it sideways (the grip holds most of it)
      const side = sideSlopeOf(g);
      if (side !== null && Math.abs(side) > 0.03) vR -= SLOPE_G * side * (p.wheeled ? 0.6 : 0.5) * dt;
    }
    // Coasting drag (hover glide) + aero drag (see holdThrottle below)
    const coast = input.throttle === 0 && input.brake === 0 ? 0.35 + 0.012 * Math.abs(vF) : 0.05;
    vF -= Math.sign(vF) * Math.min(Math.abs(vF), (coast + 0.0009 * vF * vF) * dt);
    if (!powered) vF *= Math.exp(-1.6 * dt);

    // --- Lateral grip ---------------------------------------------------------
    const grip = p.grip * control * (this.airborne ? 0.15 : 1);
    vR *= Math.exp(-grip * dt);

    // --- Steering with yaw inertia ---------------------------------------------
    const spd = Math.abs(vF);
    const speedFactor = steerSpeedFactor(spd);
    // (the same keys turn the same way backwards as forwards: the rider turns round to face the way the board goes)
    const targetYaw = -input.steer * p.steerRate * speedFactor * control;
    this.yawRate += (targetYaw - this.yawRate) * Math.min(1, 9 * dt);
    this.heading += this.yawRate * dt;

    // Recompose world velocity with the new heading (the board carves; the
    // lateral part is what grip could not absorb).
    const nS = Math.sin(this.heading), nC = Math.cos(this.heading);
    this.vx = nS * vF + -nC * vR;
    this.vz = nC * vF + nS * vR;
    if (this.airborne && this.airTime > 0.2) {
      // In the air (a real jump, not a crest at speed) nothing to carve against: turning the board turns its
      // trajectory only a little (air control); the rest of the turn is a
      // slide that the grip takes up on landing
      const a = Math.max(0, Math.min(1, p.airControl));
      const kx = sinH * vF + -cosH * vR, kz = cosH * vF + sinH * vR;
      this.vx = kx + (this.vx - kx) * a;
      this.vz = kz + (this.vz - kz) * a;
    } else if (p.hold !== undefined && !this.airborne) {
      // On ice: the board turns, its way hardly
      const kx = sinH * vF + -cosH * vR, kz = cosH * vF + sinH * vR;
      this.vx = kx + (this.vx - kx) * p.hold;
      this.vz = kz + (this.vz - kz) * p.hold;
    }

    // --- Integrate & collide --------------------------------------------------
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const pos = { x: this.x, z: this.z };
    this.world.resolveCircle(pos, PLAYER_RADIUS, this.y + 0.1, this.contacts, solid);
    if (this.contacts.length > 0) {
      for (const c of this.contacts) {
        const vn = -(this.vx * c.nx + this.vz * c.nz);
        if (vn > 0) {
          const restitution = 0.28;
          this.vx += (1 + restitution) * vn * c.nx;
          this.vz += (1 + restitution) * vn * c.nz;
          // Tangential scrape friction
          const tf = Math.max(0.6, 1 - vn * 0.04);
          this.vx *= tf;
          this.vz *= tf;
          if (vn > ev.impactSpeed) {
            ev.impactSpeed = vn;
            ev.impactTag = c.tag;
          }
        }
      }
      this.lastContacts = this.contacts.slice();
    }
    // (the fences keep riders in; this is only the edge of the map)
    this.x = Math.max(WORLD_BOUNDS.minX, Math.min(WORLD_BOUNDS.maxX, pos.x));
    this.z = Math.max(WORLD_BOUNDS.minZ, Math.min(WORLD_BOUNDS.maxZ, pos.z));

    // --- Attitude (pitch / roll) from probes + dynamics -------------------------
    const slopePitch = Math.atan2(g.tail - g.nose, 1.9);
    const slopeRoll = Math.atan2(g.left - g.right, 0.9);
    this.lateralG = (vF * this.yawRate) / 9.81;
    // The deck stays level when speeding up, braking or going backwards: it only
    // follows the ground's slope (and the jumps); a board on wheels stays flat in turns
    const targetPitch = slopePitch + (this.airborne ? -this.vy * 0.015 : 0);
    const bank = p.wheeled ? 0 : Math.max(-0.5, Math.min(0.5, -this.lateralG * 0.35));
    const targetRoll = slopeRoll + bank + this.balance * (p.wheeled ? 0.05 : 0.35);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, 10 * dt);
    this.roll += (targetRoll - this.roll) * Math.min(1, 10 * dt);

    // --- Balance --------------------------------------------------------------
    this.noiseT += dt;
    const noise = (Math.sin(this.noiseT * 7.3) + Math.sin(this.noiseT * 12.9) * 0.6 + Math.sin(this.noiseT * 3.1) * 0.8) / 2.4;
    const speedRatio = Math.min(1.5, spd / maxS);
    let stab = p.stabilization;
    if (input.feetActive) stab += 10;
    const disturb =
      this.lateralG * 0.55 * (1 - Math.min(0.6, p.stabilization / 40)) +
      noise * (p.instability * 1.2 * speedRatio + (p.stabilization < 5 && spd > 2.2 ? 0.9 : 0));
    this.balanceVel += (-stab * this.balance - 4.5 * this.balanceVel + disturb * 6) * dt;
    this.balance += this.balanceVel * dt;
    if (p.fallImmune) this.balance = Math.max(-0.6, Math.min(0.6, this.balance));

    if (!ev.fell && !p.fallImmune && Math.abs(this.balance) > p.balanceTolerance) {
      ev.fell = true;
      ev.fellReason = 'balance';
    }
  }

  /** Called by the engine when something hits the rider (impact, landing). */
  kickBalance(amount: number) {
    this.balanceVel += amount;
  }

  /** Ragdoll / unpowered slide: no control, strong friction. */
  stepSliding(dt: number) {
    // (small steps, like the ride: thrown off at speed, a rail or a wall still stops the body)
    const steps = Math.min(10, Math.max(1, Math.ceil((this.speed * dt) / 0.6)));
    for (let i = 0; i < steps; i++) this.substepSliding(dt / steps);
  }

  private substepSliding(dt: number) {
    const f = Math.exp(-2.2 * (1 - 0.7 * this.slick) * dt); // (on ice the body slides on)
    this.vx *= f;
    this.vz *= f;
    this.yawRate *= Math.exp(-3 * dt);
    this.heading += this.yawRate * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const pos = { x: this.x, z: this.z };
    this.world.resolveCircle(pos, PLAYER_RADIUS, this.y + 0.2, this.contacts, solid);
    for (const c of this.contacts) {
      const vn = -(this.vx * c.nx + this.vz * c.nz);
      if (vn > 0) {
        this.vx += 1.2 * vn * c.nx;
        this.vz += 1.2 * vn * c.nz;
      }
    }
    this.x = pos.x;
    this.z = pos.z;
    const g = this.footing();
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y <= g) {
      this.y = g;
      this.vy = 0;
    }
    this.groundHeight = g;
    this.pitch *= Math.exp(-4 * dt);
    this.roll *= Math.exp(-4 * dt);
    this.balance *= Math.exp(-3 * dt);
    this.balanceVel = 0;
    this.airborne = this.y > g + 0.05;
  }

  /**
   * Walking (dismounted). moveX/moveZ = desired direction in world space
   * (already camera-relative), magnitude 0..1.
   */
  /** How much the ground holds the feet back (deep snow, mud): 0 … 1. */
  mire = 0;
  stepWalking(dt: number, moveX: number, moveZ: number, sprint: boolean, jump: boolean): { walking: boolean; speed: number } {
    const maxV = (sprint ? 5.0 : 1.9) * (1 - 0.55 * Math.max(0, Math.min(1, this.wade))) * (1 - this.mire); // brisk walk 6.8 km/h, run 18 km/h; slower wading
    const len = Math.hypot(moveX, moveZ);
    const tx = len > 0.01 ? (moveX / len) * maxV * Math.min(1, len) : 0;
    const tz = len > 0.01 ? (moveZ / len) * maxV * Math.min(1, len) : 0;
    const k = Math.min(1, dt * 10 * (1 - 0.88 * Math.max(0, Math.min(1, this.slick))));
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;
    if (len > 0.01) {
      const want = Math.atan2(moveX, moveZ);
      let d = want - this.heading;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.heading += d * Math.min(1, dt * 10);
    }
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const pos = { x: this.x, z: this.z };
    this.world.resolveCircle(pos, WALK_RADIUS, this.y + 0.05, this.contacts, solid);
    // (the fences keep riders in; this is only the edge of the map)
    this.x = Math.max(WORLD_BOUNDS.minX, Math.min(WORLD_BOUNDS.maxX, pos.x));
    this.z = Math.max(WORLD_BOUNDS.minZ, Math.min(WORLD_BOUNDS.maxZ, pos.z));
    const g = this.footing();
    if (jump && this.y <= g + 0.02) this.vy = 5;
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y <= g) {
      // Step up onto sidewalks smoothly
      this.y = g;
      this.vy = 0;
    }
    this.groundHeight = g;
    this.pitch = 0;
    this.roll = 0;
    this.balance = 0;
    this.balanceVel = 0;
    this.yawRate = 0;
    const speed = Math.hypot(this.vx, this.vz);
    return { walking: speed > 0.3, speed };
  }
}

/**
 * Slope along the board (rise per metre, + uphill towards the nose) from the
 * probes, or null where a step is under it (the ground far from a straight
 * line from tail to nose: rough ground still counts).
 */
function slopeOf(g: { c: number; nose: number; tail: number }): number | null {
  const d = g.nose - g.tail;
  if (Math.abs(g.c - (g.nose + g.tail) / 2) > 0.12 + Math.abs(d) * 0.15) return null;
  return Math.max(-0.9, Math.min(0.9, d / 1.9));
}
/** Slope across the board (rise per metre towards its right), or null over a kerb. */
function sideSlopeOf(g: { c: number; left: number; right: number }): number | null {
  const d = g.right - g.left;
  if (Math.abs(g.c - (g.left + g.right) / 2) > 0.1 + Math.abs(d) * 0.15 || Math.abs(d) > 0.6) return null;
  return Math.max(-0.9, Math.min(0.9, d / 0.9));
}

/** Share of the steering rate available at `speed` m/s (boards turn less sharply when fast). */
export function steerSpeedFactor(speed: number): number {
  return speed < 1 ? 0.75 : 1 / (1 + speed / 18);
}

/**
 * Throttle that holds speed v (m/s) on flat ground: inverse of the
 * longitudinal model of stepMounted (thrust curve against the drag under
 * throttle). Used by the cruise control and the autopilot as feed-forward.
 */
export function holdThrottle(v: number, accel: number, maxSpeed: number): number {
  if (v <= 0.05) return 0;
  const ratio = v / Math.max(0.1, maxSpeed);
  const curve = Math.max(0.03, 1 - Math.pow(Math.min(ratio, 1.2), 2.4));
  const drag = 0.05 + 0.0009 * v * v;
  // throttle × (thrust + drag make-up) = drag
  return Math.min(1, drag / (Math.max(0.1, accel) * curve + drag));
}

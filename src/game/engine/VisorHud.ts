// The live display on the Pulse and Aurora visors: the designer's HUD
// (TX_Visiere_HUD_*: "42 KM/H", the battery and its %, a 16-step speed
// gauge) drawn again on a canvas, same layout and dot-matrix digits, with
// the board's real speed and battery.
import * as THREE from 'three';

/** 5 × 7 dot glyphs (rows top to bottom). */
const GLYPHS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
};

/** The Aurora's gauge: a rainbow along its 16 steps (the designer's colours). */
const RAINBOW = ['#26b5ff', '#2a73ff', '#2537fe', '#5428ff', '#9426ff', '#d325ff', '#ff26ef', '#ff25ad', '#ff276e', '#fe2631', '#ff5b23', '#ffa020', '#f4d21c', '#b6e81e', '#6fe826', '#2fe36c'];
const STEPS = 16;

export interface HudValues {
  /** km/h shown, battery 0 … 1, the share of the top speed 0 … 1. */
  kmh: number;
  battery: number;
  ratio: number;
}

export class VisorHud {
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private key = '';

  /** `color`: the digits' (cyan or gold); `rainbow`: the gauge in rainbow colours. */
  constructor(private color: string, private rainbow: boolean) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    this.ctx = c.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(c);
    // (glTF's UVs: not flipped)
    this.texture.flipY = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.draw({ kmh: 0, battery: 1, ratio: 0 });
  }

  /** Redrawn only when what it shows changes. */
  draw(v: HudValues) {
    const kmh = Math.min(999, Math.max(0, Math.round(v.kmh)));
    const pct = Math.min(100, Math.max(0, Math.round(v.battery * 100)));
    const lit = Math.min(STEPS, Math.max(0, Math.round(v.ratio * STEPS)));
    const key = `${kmh}|${pct}|${lit}`;
    if (key === this.key) return;
    this.key = key;
    const g = this.ctx;
    g.clearRect(0, 0, 512, 256);
    g.shadowColor = this.color;
    g.shadowBlur = 6;
    g.fillStyle = this.color;
    // speed: big dot digits (narrower past 99)
    const digits = String(kmh);
    const step = Math.min(13.8, 152 / (digits.length * 6 - 1));
    this.text(digits, 24, 30, step, step * 0.84);
    this.text('KM/H', 200, 96, 5, 4);
    // battery: the outline, its tip, four cells
    g.strokeStyle = this.color;
    g.lineWidth = 5;
    g.strokeRect(342.5, 38.5, 124, 59);
    g.fillRect(469, 55, 10, 26);
    const cells = Math.ceil(pct / 25);
    for (let i = 0; i < 4; i++) {
      g.globalAlpha = i < cells ? 1 : 0.35;
      g.fillStyle = i < cells ? this.color : '#7f9aa0';
      g.fillRect(351 + i * 28.5, 47, 22, 42);
    }
    g.globalAlpha = 1;
    g.fillStyle = this.color;
    const p = `${pct}%`;
    this.text(p, 402 - (p.length * 6 - 1) * 2.5, 112, 5, 4);
    // the line, the gauge (the speed's share of the top speed), the pointer
    g.globalAlpha = 0.6;
    g.fillRect(24, 160, 464, 3);
    for (let i = 0; i < STEPS; i++) {
      const on = i < lit;
      g.globalAlpha = on ? 1 : 0.3;
      g.fillStyle = this.rainbow ? RAINBOW[i] : on ? this.color : '#2c6b72';
      g.shadowColor = g.fillStyle;
      g.fillRect(24 + i * 29, 176, 25, 28);
    }
    g.globalAlpha = 0.9;
    g.fillStyle = this.color;
    g.shadowColor = this.color;
    g.beginPath();
    g.moveTo(233, 243);
    g.lineTo(256, 226);
    g.lineTo(279, 243);
    g.fill();
    g.globalAlpha = 1;
    this.texture.needsUpdate = true;
  }

  private text(s: string, x: number, y: number, step: number, dot: number) {
    for (const ch of s) {
      const rows = GLYPHS[ch];
      if (rows) {
        rows.forEach((row, r) => {
          for (let c = 0; c < 5; c++) if (row[c] === '1') this.ctx.fillRect(x + c * step, y + r * step, dot, dot);
        });
      }
      x += step * 6;
    }
  }

  dispose() {
    this.texture.dispose();
  }
}

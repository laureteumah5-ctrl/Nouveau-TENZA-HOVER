// The TENZA logo, drawn on a canvas (no image file): a brushed-silver shield
// (a triangle pointing down, with a smile) joined to a dark panel bearing the
// TENZA name in silver letters, both framed with polished metal and lit by a
// blue glow. Used by the TENZA Stores (facade, walls, tables, screens, the
// floor, the racks, the test track) and their map icon.

/** Outline of the logo in a unit box (x right, y down): shield then panel (they share an edge). */
const SHIELD: [number, number][] = [[0, 0.23], [0.48, 0], [0.22, 1]];
const PANEL: [number, number][] = [[0.48, 0], [1, 0.25], [0.95, 0.69], [0.232, 0.99]];
/** Width / height of the logo itself. */
export const LOGO_ASPECT = 1.69;

export interface LogoStyle {
  /** Colour of the glow around the frame (default: TENZA blue). */
  glow?: string;
  /** Glow radius in pixels (0: none). */
  blur?: number;
  /** Lighter look (light walls in daylight): the panel stays dark, the frame thinner. */
  thin?: boolean;
}

function path(g: CanvasRenderingContext2D, pts: [number, number][], x: number, y: number, w: number, h: number) {
  g.beginPath();
  pts.forEach(([u, v], i) => (i ? g.lineTo(x + u * w, y + v * h) : g.moveTo(x + u * w, y + v * h)));
  g.closePath();
}

/** Draws the logo in the box (x, y, w, h); keep w / h ≈ LOGO_ASPECT. */
export function drawTenzaLogo(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, style: LogoStyle = {}) {
  const glow = style.glow ?? '#3b82f6';
  const blur = style.blur ?? Math.round(w * 0.045);
  const frame = w * (style.thin ? 0.012 : 0.018);
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';

  // Blue light behind the whole frame
  if (blur > 0) {
    g.shadowColor = glow;
    g.strokeStyle = glow;
    g.lineWidth = frame * 2.2;
    for (const k of [1.6, 0.7]) {
      g.shadowBlur = blur * k;
      path(g, SHIELD, x, y, w, h);
      g.stroke();
      path(g, PANEL, x, y, w, h);
      g.stroke();
    }
    g.shadowBlur = 0;
  }

  // Panel: dark glass, the name in silver
  const panel = g.createLinearGradient(x + 0.5 * w, y, x + 0.6 * w, y + h);
  panel.addColorStop(0, '#0d1424');
  panel.addColorStop(1, '#03050a');
  path(g, PANEL, x, y, w, h);
  g.fillStyle = panel;
  g.fill();

  // Shield: brushed silver, a few lines of the brush
  const metal = g.createLinearGradient(x, y, x + 0.45 * w, y + h);
  metal.addColorStop(0, '#f8fafc');
  metal.addColorStop(0.45, '#cbd5e1');
  metal.addColorStop(1, '#8a96a8');
  path(g, SHIELD, x, y, w, h);
  g.fillStyle = metal;
  g.fill();
  g.save();
  path(g, SHIELD, x, y, w, h);
  g.clip();
  g.globalAlpha = 0.18;
  g.strokeStyle = '#ffffff';
  g.lineWidth = Math.max(1, h * 0.004);
  for (let i = 0; i < 28; i++) {
    const yy = y + (i / 28) * h;
    g.beginPath();
    g.moveTo(x, yy);
    g.lineTo(x + 0.5 * w, yy - 0.05 * h);
    g.stroke();
  }
  g.restore();

  // The smile: two eyes and a grin
  g.fillStyle = '#0b1220';
  for (const [u, v] of [[0.156, 0.385], [0.292, 0.341]]) {
    g.beginPath();
    g.arc(x + u * w, y + v * h, w * 0.029, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = '#0b1220';
  g.lineWidth = w * 0.024;
  g.beginPath();
  g.moveTo(x + 0.165 * w, y + 0.5 * h);
  g.quadraticCurveTo(x + 0.245 * w, y + 0.69 * h, x + 0.318 * w, y + 0.455 * h);
  g.stroke();

  // Polished frame round both parts (dark inner line, light outer one)
  const edge = g.createLinearGradient(x, y, x + w, y + h);
  edge.addColorStop(0, '#f1f5f9');
  edge.addColorStop(0.5, '#94a3b8');
  edge.addColorStop(1, '#e2e8f0');
  for (const pts of [SHIELD, PANEL]) {
    path(g, pts, x, y, w, h);
    g.strokeStyle = '#020617';
    g.lineWidth = frame * 1.9;
    g.stroke();
    g.strokeStyle = edge;
    g.lineWidth = frame;
    g.stroke();
  }

  // The name, slanted like the panel
  g.save();
  path(g, PANEL, x, y, w, h);
  g.clip();
  g.translate(x + 0.62 * w, y + 0.5 * h);
  g.rotate(-0.06);
  const size = h * 0.3;
  g.font = `italic 900 ${size}px "Times New Roman", Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const letters = g.createLinearGradient(0, -size / 2, 0, size / 2);
  letters.addColorStop(0, '#ffffff');
  letters.addColorStop(0.5, '#cbd5e1');
  letters.addColorStop(1, '#94a3b8');
  g.lineWidth = Math.max(1, size * 0.05);
  g.strokeStyle = '#020617';
  g.strokeText('TENZA', 0, 0);
  g.fillStyle = letters;
  g.fillText('TENZA', 0, 0);
  // the long sweep of the T
  g.strokeStyle = letters;
  g.lineWidth = Math.max(1, size * 0.06);
  g.beginPath();
  g.moveTo(-size * 1.55, -size * 0.36);
  g.quadraticCurveTo(-size * 1.0, -size * 0.5, -size * 0.7, -size * 0.38);
  g.stroke();
  g.restore();
  g.restore();
}

/** A canvas with the logo (transparent around it, room for the glow). */
export function tenzaLogoCanvas(width = 1024, style: LogoStyle = {}, background?: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const height = Math.round(width / LOGO_ASPECT * 1.12);
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  if (!g) return c;
  if (background) {
    g.fillStyle = background;
    g.fillRect(0, 0, width, height);
  }
  const m = width * 0.06;
  const w = width - m * 2;
  drawTenzaLogo(g, m, (height - w / LOGO_ASPECT) / 2, w, w / LOGO_ASPECT, style);
  return c;
}

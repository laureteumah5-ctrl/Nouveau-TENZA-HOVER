// Pack Supporter : la traînée lumineuse sous la planche (supporter_light_trail).
// Un seul ruban derrière la planche, qui suit ses dernières positions :
// 3,4 m de long, 0,80 m de large près de la planche et 0,10 m au bout, à
// 15 cm du sol, cyan (#00E5FF) près de la planche puis vert (#00E676) au bout.
// Additif, sans texture ni particules : au plus 64 triangles et un seul appel
// de dessin. Coupée en qualité « mobile » (0 segment). Purement cosmétique.
import * as THREE from 'three';

/** Longueur du ruban (m), largeur près de la planche et au bout, hauteur au-dessus du sol. */
export const TRAIL_LENGTH = 3.4;
const WIDTH_NEAR = 0.8;
const WIDTH_FAR = 0.1;
const HEIGHT = 0.15;
/** Opacité à pleine vitesse ; sous ce rapport de vitesse, la traînée disparaît. */
export const TRAIL_MAX_OPACITY = 0.55;
export const TRAIL_MIN_RATIO = 0.08;
const NEAR = new THREE.Color(0x00e5ff);
const FAR = new THREE.Color(0x00e676);

/** L'opacité de la traînée selon la vitesse (0 à l'arrêt). */
export function trailOpacity(speedRatio: number): number {
  return speedRatio < TRAIL_MIN_RATIO ? 0 : TRAIL_MAX_OPACITY * Math.min(1, speedRatio);
}

export class SupporterTrail {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private col: Float32Array;
  private material: THREE.MeshBasicMaterial;
  /** Les dernières positions [x, y, z, côtéX, côtéZ], la plus récente d'abord. */
  private history: number[][] = [];
  private step: number;
  private way = 1;
  private tmp = new THREE.Color();

  constructor(scene: THREE.Scene, readonly segments: number) {
    const n = segments + 1;
    this.step = TRAIL_LENGTH / segments;
    this.pos = new Float32Array(n * 2 * 3);
    this.col = new Float32Array(n * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const idx: number[] = [];
    for (let i = 0; i < segments; i++) {
      const a = i * 2, b = (i + 1) * 2;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    g.setIndex(idx);
    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'supporter-trail';
    scene.add(this.mesh);
  }

  /**
   * Une image : la planche en (x, y, z), son cap, sa vitesse (m/s, négative
   * en marche arrière) et son rapport de vitesse (0 … 1). `on` : la traînée
   * est portée et la planche roule (sinon elle s'efface).
   */
  update(on: boolean, x: number, y: number, z: number, heading: number, speed: number, speedRatio: number) {
    const opacity = on ? trailOpacity(speedRatio) : 0;
    if (opacity <= 0) {
      this.history.length = 0;
      this.mesh.visible = false;
      return;
    }
    const sinH = Math.sin(heading), cosH = Math.cos(heading);
    // (en marche arrière, elle part de l'autre bout de la planche)
    const back = speed < 0 ? -1 : 1;
    if (back !== this.way) this.history.length = 0;
    this.way = back;
    const p = [x - sinH * 0.9 * back, y + HEIGHT, z - cosH * 0.9 * back, cosH, -sinH];
    const h = this.history;
    // Un point au moins tous les `step` mètres ; entre deux, le premier suit la planche
    if (h.length < 2 || Math.hypot(p[0] - h[1][0], p[2] - h[1][2]) >= this.step) h.unshift(p);
    else h[0] = p;
    // Le chemin parcouru, gardé sur 3,4 m (quelle que soit la vitesse ou la cadence)
    let total = 0;
    for (let i = 0; i < h.length - 1; i++) {
      const l = Math.hypot(h[i + 1][0] - h[i][0], h[i + 1][2] - h[i][2]);
      if (total >= TRAIL_LENGTH) {
        h.length = i + 1;
        break;
      }
      total += l;
    }
    if (h.length > this.segments * 4 + 8) h.length = this.segments * 4 + 8;
    const n = h.length;
    this.mesh.visible = n >= 2;
    this.material.opacity = opacity;
    // Les sommets tous les `step` mètres le long du chemin (le ruban fait 3,4 m)
    let seg = 0, at = 0;
    let len = n >= 2 ? Math.hypot(h[1][0] - h[0][0], h[1][2] - h[0][2]) : 0;
    for (let i = 0; i <= this.segments; i++) {
      const d = i * this.step;
      while (seg < n - 2 && at + len < d) {
        at += len;
        seg++;
        len = Math.hypot(h[seg + 1][0] - h[seg][0], h[seg + 1][2] - h[seg][2]);
      }
      const a = h[seg], b = h[Math.min(seg + 1, n - 1)];
      const k = len > 1e-6 ? Math.min(1, Math.max(0, (d - at) / len)) : 0;
      const px = a[0] + (b[0] - a[0]) * k, py = a[1] + (b[1] - a[1]) * k, pz = a[2] + (b[2] - a[2]) * k;
      const sx = a[3] + (b[3] - a[3]) * k, sz = a[4] + (b[4] - a[4]) * k;
      const t = i / this.segments;
      const w = (WIDTH_NEAR + (WIDTH_FAR - WIDTH_NEAR) * t) / 2;
      const o = i * 6;
      this.pos[o] = px + sx * w;
      this.pos[o + 1] = py;
      this.pos[o + 2] = pz + sz * w;
      this.pos[o + 3] = px - sx * w;
      this.pos[o + 4] = py;
      this.pos[o + 5] = pz - sz * w;
      // Cyan près de la planche, vert au bout, de plus en plus pâle (additif : le noir est
      // invisible) ; rien au-delà du chemin déjà parcouru
      const f = d <= total + 1e-6 ? 1 - t : 0;
      this.tmp.copy(NEAR).lerp(FAR, t).multiplyScalar(f);
      for (let v = 0; v < 2; v++) {
        this.col[o + v * 3] = this.tmp.r;
        this.col[o + v * 3 + 1] = this.tmp.g;
        this.col[o + v * 3 + 2] = this.tmp.b;
      }
    }
    const g = this.mesh.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

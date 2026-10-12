// The TENZA logo printed on top of every hoverboard (the player's, the other
// players', the NPCs'): one texture and one material shared by all, a flat
// decal just above the deck, reading the right way from behind the rider.
import * as THREE from 'three';

const LOGO_URL = new URL('../../assets/brand/tenza-deck-logo.webp', import.meta.url).href;
/** The picture's proportions (width / depth on the deck). */
export const LOGO_ASPECT = 1.6;

let material: THREE.MeshStandardMaterial | null = null;

/** The shared material: the logo lit like the deck, its neon glowing a little at night. */
export function boardLogoMaterial(): THREE.MeshStandardMaterial {
  if (material) return material;
  // (no picture outside a browser: the tests build the boards in Node)
  const tex = typeof document === 'undefined' ? null : new THREE.TextureLoader().load(LOGO_URL);
  if (tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
  }
  material = new THREE.MeshStandardMaterial({
    map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.45, visible: Boolean(tex),
    transparent: true, depthWrite: false, roughness: 0.35, metalness: 0.2,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  return material;
}

/**
 * The decal: `width` across the board (x), its depth along it from the
 * picture's proportions, lying `y` above the board's origin; its top towards
 * the nose (+z) so it reads from behind.
 */
export function boardLogoGeometry(width: number, y: number, z = 0): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(width, width / LOGO_ASPECT).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, y, z);
}

/** A logo mesh ready to add to a board. */
export function boardLogoMesh(width: number, y: number, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(boardLogoGeometry(width, y, z), boardLogoMaterial());
  m.renderOrder = 2;
  return m;
}

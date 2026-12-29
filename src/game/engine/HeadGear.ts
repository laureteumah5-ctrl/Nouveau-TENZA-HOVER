// What is worn on the head (accessories 0, 1, 5 and 6): the rider's (PlayerModel)
// and the ones on the photo of the identity card (components/IdPhoto).
import * as THREE from 'three';

export const HEAD_GEAR = [0, 1, 5, 6] as const;

/** One of them, for a head at the origin looking along z. */
export function headGear(id: (typeof HEAD_GEAR)[number], neon: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  if (id === 0) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.65), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3, metalness: 0.4 }));
    dome.position.y = 0.04;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.12), neon);
    visor.position.set(0, 0.02, 0.15);
    g.add(dome, visor);
  } else if (id === 5) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.7), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.15, metalness: 0.9 }));
    dome.position.y = 0.04;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.13), new THREE.MeshBasicMaterial({ color: 0xa855f7, toneMapped: false }));
    visor.position.set(0, 0.02, 0.16);
    g.add(dome, visor);
  } else if (id === 1) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
    frame.position.set(0, 0.03, 0.18);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false }));
    lens.position.set(0, 0.03, 0.22);
    g.add(frame, lens);
  } else {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.02, 6, 20), neon);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.28;
    g.add(ring);
  }
  return g;
}

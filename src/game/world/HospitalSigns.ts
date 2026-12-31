// The hospitals of the towns (data/yaoundePlaces townHospitals): a sign on a
// post at each desk, a red cross over « HÔPITAL », seen from both ways.
import * as THREE from 'three';
import type { TownHospital } from '../../data/yaoundePlaces';

let tex: THREE.CanvasTexture | null = null;
function crossTexture(): THREE.CanvasTexture {
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 256, 320);
  g.strokeStyle = '#dc2626';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 246, 310);
  g.fillStyle = '#dc2626';
  g.fillRect(98, 30, 60, 180);
  g.fillRect(38, 90, 180, 60);
  g.font = 'bold 42px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('HÔPITAL', 128, 268);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The signs of `list`, at the edge of the street in front of each (`ground`: the land's height). */
export function hospitalSigns(list: TownHospital[], ground: (x: number, z: number) => number, town: string): THREE.Group {
  const g = new THREE.Group();
  g.name = `${town}:hospitals`;
  if (!list.length) return g;
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 3.4, 8).translate(0, 1.7, 0), new THREE.MeshStandardMaterial({ color: 0xd4d7dc, roughness: 0.5, metalness: 0.6 }), list.length);
  const panel = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1.2, 1.5).translate(0, 3.9, 0),
    new THREE.MeshBasicMaterial({ map: crossTexture(), side: THREE.DoubleSide, toneMapped: false }),
    list.length,
  );
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  list.forEach((h, i) => {
    // (off the street, towards the building; the face to the street)
    const dx = h.at.x - h.x, dz = h.at.z - h.z, d = Math.hypot(dx, dz) || 1, k = Math.min(2.2, d);
    const x = h.x + (dx / d) * k, z = h.z + (dz / d) * k;
    m.compose(p.set(x, ground(x, z), z), q.setFromAxisAngle(up, Math.atan2(-dx, -dz)), one);
    pole.setMatrixAt(i, m);
    panel.setMatrixAt(i, m);
  });
  pole.computeBoundingSphere();
  panel.computeBoundingSphere();
  g.add(pole, panel);
  return g;
}

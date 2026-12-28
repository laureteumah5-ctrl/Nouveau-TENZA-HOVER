// Two cars as the boxes they are: how far one is in the other, and the shortest way out.
export interface CarBox { x: number; z: number; heading: number; /** length and width (m; a police car's when left out) */ l?: number; w?: number }

/** The shortest way for `a` out of `b`: how deep it is (m) and the direction (from b towards a); null: they don't touch. */
export function boxPush(a: CarBox, b: CarBox): { deep: number; nx: number; nz: number } | null {
  const dx = a.x - b.x, dz = a.z - b.z;
  const al = (a.l ?? 4.8) / 2, aw = (a.w ?? 2) / 2, bl = (b.l ?? 4.8) / 2, bw = (b.w ?? 2) / 2;
  const far = al + aw + bl + bw;
  if (Math.abs(dx) > far || Math.abs(dz) > far) return null;
  const as = Math.sin(a.heading), ac = Math.cos(a.heading), bs = Math.sin(b.heading), bc = Math.cos(b.heading);
  // (the sides of the one across the length and the width of the other)
  const same = Math.abs(as * bs + ac * bc), cross = Math.abs(as * bc - ac * bs);
  let deep = Infinity, nx = 0, nz = 0;
  const axis = (x: number, z: number, room: number) => {
    const d = dx * x + dz * z, left = room - Math.abs(d);
    if (left < deep) [deep, nx, nz] = d < 0 ? [left, -x, -z] : [left, x, z];
  };
  axis(as, ac, al + bl * same + bw * cross);
  axis(ac, -as, aw + bl * cross + bw * same);
  axis(bs, bc, bl + al * same + aw * cross);
  axis(bc, -bs, bw + al * cross + aw * same);
  return deep > 0 ? { deep, nx, nz } : null;
}
/** How deep a car is in another (m, 0: clear). */
export const carsOverlap = (a: CarBox, b: CarBox): number => boxPush(a, b)?.deep ?? 0;
/** Room a car takes along and across a direction it makes the angle `turn` with (half of it, m). */
export const halfSpan = (turn: number, l: number, w: number) => {
  const s = Math.abs(Math.sin(turn)), c = Math.abs(Math.cos(turn));
  return { along: (c * l + s * w) / 2, across: (s * l + c * w) / 2 };
};

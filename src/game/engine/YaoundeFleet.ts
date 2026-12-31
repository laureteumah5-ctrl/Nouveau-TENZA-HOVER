// The vehicles of Yaoundé and Dakar, their sizes, paints and wheels (pure: the shapes are in YaoundeCars).
export type YdeCarType = 'corolla' | 'minibus' | 'pickup' | 'lorry' | 'moto' | 'moto2' | 'moto3' | 'dktaxi' | 'carrapide' | 'ndiaga' | 'charrette';
export const YDE_CAR_TYPES: YdeCarType[] = ['corolla', 'minibus', 'pickup', 'lorry', 'moto', 'moto2', 'moto3', 'dktaxi', 'carrapide', 'ndiaga', 'charrette'];
export const YDE_CAR_DIMS: Record<YdeCarType, { w: number; l: number; h: number }> = {
  corolla: { w: 1.7, l: 4.3, h: 1.4 },
  minibus: { w: 1.75, l: 4.9, h: 2.05 },
  pickup: { w: 1.8, l: 5.0, h: 1.75 },
  lorry: { w: 2.35, l: 7.2, h: 3.1 },
  moto: { w: 0.75, l: 1.95, h: 1.6 },
  moto2: { w: 0.75, l: 1.95, h: 1.6 },
  moto3: { w: 0.75, l: 2.05, h: 1.6 },
  dktaxi: { w: 1.7, l: 4.3, h: 1.5 },
  carrapide: { w: 2.0, l: 5.2, h: 2.6 },
  ndiaga: { w: 2.1, l: 6.4, h: 2.7 },
  charrette: { w: 1.5, l: 4.6, h: 1.9 },
};
export const isMoto = (t: string): boolean => t.startsWith('moto');
/** Paints (a car's `color`; for a motorcycle, its rider's jacket or shirt). */
export const YDE_PAINTS: Record<YdeCarType, number[]> = {
  // (the first one: the yellow of the shared taxis)
  corolla: [0xf2b705, 0x7d1f24, 0xd9d9d4, 0x2f4a3b, 0x24324d, 0x8f959b, 0xb9a88a, 0x1b1c1f],
  minibus: [0xe9e7e0, 0xf2b705, 0x3f6f8f, 0xcfc6b2, 0xe9e7e0, 0x6d7f86],
  pickup: [0xe6e4dc, 0x8c1f1f, 0xb8b2a4, 0x1f3550, 0xe6e4dc, 0x3c4a35],
  lorry: [0x2468a8, 0xd98a1f, 0xb3261e, 0xdedbd0, 0x2f7a4a],
  moto: [0xd9541e, 0x1c1f26, 0x2f6b3c, 0x7a1f2b, 0x3568a8, 0xe0c020],
  moto2: [0x24324d, 0xc9c2b2, 0xb3261e, 0x1c1f26, 0xe07a1f, 0x3c7a5a],
  moto3: [0x5b3a24, 0x2468a8, 0x1c1f26, 0xe0c020, 0x7a1f2b],
  // Dakar: the yellow (and black) taxis, the blue-and-yellow cars rapides, the white Ndiaga Ndiaye, the horse carts
  dktaxi: [0xf2b705],
  carrapide: [0xf4c20d, 0x1f6fbf],
  ndiaga: [0xecebe4, 0xdfe3e0],
  charrette: [0x7a4f2b, 0x6b4a33],
};

/** The wheels: x (±; 0: two wheels in line), axle height = radius, front and rear axles (z), tyre width (m). */
export interface Wheels { x: number; r: number; front: number; rear: number; tyre: number }
export const YDE_WHEELS: Record<YdeCarType, Wheels> = {
  corolla: { x: 0.745, r: 0.3, front: 1.31, rear: -1.2, tyre: 0.18 },
  minibus: { x: 0.77, r: 0.32, front: 1.75, rear: -1.35, tyre: 0.2 },
  pickup: { x: 0.79, r: 0.37, front: 1.6, rear: -1.4, tyre: 0.23 },
  lorry: { x: 1.0, r: 0.48, front: 2.45, rear: -1.95, tyre: 0.32 },
  moto: { x: 0, r: 0.3, front: 0.66, rear: -0.62, tyre: 0.09 },
  moto2: { x: 0, r: 0.3, front: 0.66, rear: -0.62, tyre: 0.09 },
  moto3: { x: 0, r: 0.3, front: 0.66, rear: -0.62, tyre: 0.09 },
  dktaxi: { x: 0.745, r: 0.3, front: 1.31, rear: -1.2, tyre: 0.18 },
  carrapide: { x: 0.86, r: 0.38, front: 1.75, rear: -1.45, tyre: 0.23 },
  ndiaga: { x: 0.9, r: 0.4, front: 2.2, rear: -1.8, tyre: 0.25 },
  // (the cart's own wheels and the horse's legs are part of its shape)
  charrette: { x: 0, r: 0.001, front: 0, rear: 0, tyre: 0.001 },
};

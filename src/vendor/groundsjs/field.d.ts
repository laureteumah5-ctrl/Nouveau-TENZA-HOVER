// Types of the parts of GroundsJS used here (see NOTICE).
export interface TrackStamp {
  kind?: 'foot' | 'tyre' | 'body' | 'sledge';
  x: number; z: number; fromX?: number; fromZ?: number; dx?: number; dz?: number;
  width?: number; length?: number; side?: -1 | 1; pressure?: number; travel?: number;
}
export function createField(options: { material?: 'snow' | 'mud'; height?: (x: number, z: number) => number; depth?: number; relief?: number; quality?: 'high' | 'medium' | 'low'; size?: number; centre?: [number, number] }): {
  api: {
    readonly cell: number; readonly resolution: number; readonly size: number; readonly x: number; readonly z: number;
    readonly stats: { revision: number; stamps: number };
    move(x: number, z: number): boolean; stamp(mark: TrackStamp): boolean; step(seconds?: number): number; dispose(): void;
  };
  /** Per sample: base height, displacement, compaction, water (four in a row). */
  near: { data: Float32Array };
};

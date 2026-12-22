// How each kind of ground behaves under a tyre.
export type SurfaceId = 'tarmac' | 'gravel' | 'snow' | 'mud' | 'sand' | 'grass' | 'deepsnow' | 'ice';
export interface Surface {
  id: SurfaceId;
  /** Peak grip: the most sideways or braking force per newton of load. */
  grip: number;
  /** Slip ratio and slip angle (as a tangent) where grip peaks. Loose ground needs more slip. */
  slipX: number;
  slipY: number;
  /** How much of the peak is left when fully sliding. */
  slide: number;
  /** Share of grip lost when wet. */
  wet: number;
  /** Rolling drag per newton of load. */
  drag: number;
  /** Height of small bumps in metres. */
  rough: number;
}
export const SURFACES: Record<SurfaceId, Surface> = {
  tarmac: { id: 'tarmac', grip: 1.12, slipX: 0.1, slipY: 0.15, slide: 0.76, wet: 0.24, drag: 0.012, rough: 0.004 },
  gravel: { id: 'gravel', grip: 0.76, slipX: 0.2, slipY: 0.3, slide: 0.9, wet: 0.1, drag: 0.024, rough: 0.022 },
  sand: { id: 'sand', grip: 0.7, slipX: 0.24, slipY: 0.34, slide: 0.92, wet: 0.0, drag: 0.034, rough: 0.028 },
  mud: { id: 'mud', grip: 0.6, slipX: 0.26, slipY: 0.36, slide: 0.9, wet: 0.12, drag: 0.05, rough: 0.03 },
  snow: { id: 'snow', grip: 0.5, slipX: 0.19, slipY: 0.28, slide: 0.88, wet: 0.0, drag: 0.026, rough: 0.012 },
  ice: { id: 'ice', grip: 0.27, slipX: 0.12, slipY: 0.18, slide: 0.82, wet: 0.1, drag: 0.012, rough: 0.006 },
  grass: { id: 'grass', grip: 0.52, slipX: 0.24, slipY: 0.32, slide: 0.86, wet: 0.25, drag: 0.085, rough: 0.07 },
  deepsnow: { id: 'deepsnow', grip: 0.42, slipX: 0.28, slipY: 0.36, slide: 0.92, wet: 0.0, drag: 0.2, rough: 0.05 },
};
export const SURFACE_IDS = Object.keys(SURFACES) as SurfaceId[];
/** Grip left at a combined slip of `r`, where 1 is the peak. */
export function curve(r: number, slide: number): number {
  if (r < 1) return r * (1.65 - 0.65 * r * r);
  return slide + (1 - slide) * Math.exp(-(r - 1) * 1.1);
}

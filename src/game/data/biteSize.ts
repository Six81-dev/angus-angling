import { SpeciesId } from '../types';

/** Largest lure a fish will take, as a fraction of its own length. Esox are built to swallow big prey. */
const GAPE: Record<SpeciesId, number> = {
  perch: 0.3,
  smallmouth: 0.36,
  'striped-bass': 0.4,
  pickerel: 0.42,
  muskie: 0.5,
  sturgeon: 0.3,
};

/**
 * 0..1 appetite for a lure of this size: 0 when it won't fit in the mouth, 1 for a
 * proper mouthful, tailing off for morsels a big fish would barely notice.
 */
export function biteFit(species: SpeciesId, fishLengthIn: number, lureBiteIn: number): number {
  const ratio = lureBiteIn / fishLengthIn;
  const step = (x: number, a: number, b: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const max = GAPE[species];
  return (1 - step(ratio, max * 0.82, max)) * (0.35 + 0.65 * step(ratio, 0.03, 0.08));
}

/** Smallest fish of this species that will take the lure at all, in inches. */
export function smallestTaker(species: SpeciesId, lureBiteIn: number): number {
  return lureBiteIn / GAPE[species];
}

// Shared physical constants (no DOM / three imports: used by the browser game AND the node solver).
export const DT = 1 / 120;          // fixed physics step
export const BALL_R = 0.1;
export const GRAVITY = -20;
export const VMAX = 16;             // launch speed at 100% power (m/s)
export const CUP_CAPTURE_R = 0.27;  // ball centre within this of the cup centre ...
export const CUP_CAPTURE_V = 4.0;   // ... and slower than this = it drops
export const CUP_WELL_R = 0.6;      // soft pull toward cup (lip-in) radius
export const REST_V = 0.12;
export const REST_TICKS = 72;       // ~0.6 s
export const MAX_TICKS = 120 * 45;  // hard stop for a shot
export const SURF = {
  turf: { a0: 1.2, a1: 0.09 },
  sand: { a0: 7.0, a1: 0.7 },
  ice: { a0: 0.06, a1: 0.0 },
  boost: { a0: 1.2, a1: 0.09 },
  current: { a0: 1.2, a1: 0.09 },
  belt: { a0: 1.2, a1: 0.09 },
  bounce: { a0: 1.2, a1: 0.09 },
};

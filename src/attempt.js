// Per-attempt perturbation. Recorded solutions assume the authored tee, wind, and phase.
// A server seed shifts all three, so those answers do not replay. The shift is a pure
// function of the seed: the same seed builds the same hole.
import { mulberry32 } from './model.js';

// Added to the authored breeze, in m/s², and applied only while the ball is airborne
// (see sim.js). 0.28–0.72 is a readable nudge on a jump — a 0.8s flight drifts well
// under a metre — and stays under turf friction (1.2) so a grounded roll cannot be
// reversed even if wind were applied by mistake. It does not overpower the holes
// whose authored wind is about 0.4–1.05.
export const WIND_MAG_MIN = 0.28;
export const WIND_MAG_MAX = 0.72;

export function seedSpec(seed) {
  const rng = mulberry32(seed >>> 0);
  const teeShift = (rng() * 2 - 1) * 0.62;
  const windAng = rng() * Math.PI * 2;
  const windMag = WIND_MAG_MIN + rng() * (WIND_MAG_MAX - WIND_MAG_MIN);
  const phase = rng() * Math.PI * 2;
  return {
    teeShift,
    windX: Math.cos(windAng) * windMag,
    windZ: Math.sin(windAng) * windMag,
    phase,
  };
}

/**
 * Mutates a freshly built hole def. Call once per attempt, on a new def from
 * buildCourseHole, with `tee: true` for a fresh world (trick shot, or stroke 1
 * of a par 3). That call sets tee, wind, and obstacle phase.
 * Later strokes pass `tee: false` on the same def. Wind stays at the hole's
 * opening breeze. Phase still advances from this stroke's seed, which is the
 * per-stroke anti-cheat, and it does not touch wind.
 */
export function paintSeed(def, seed, { tee = true } = {}) {
  if (seed == null || !def) return def;
  if (!def._authored) {
    def._authored = {
      tee: { x: def.tee.x, y: def.tee.y, z: def.tee.z },
      wind: def.wind ? { x: def.wind.x || 0, z: def.wind.z || 0 } : { x: 0, z: 0 },
      phases: (def.kins || []).map((k) => (k.motion && k.motion.phase) || 0),
    };
  }
  const spec = seedSpec(seed);
  const a = def._authored;
  if (tee) {
    def.tee = { ...def.tee, x: a.tee.x + spec.teeShift, y: a.tee.y, z: a.tee.z };
    def.wind = { x: a.wind.x + spec.windX, z: a.wind.z + spec.windZ };
  }
  (def.kins || []).forEach((k, i) => {
    if (k.motion) k.motion.phase = a.phases[i] + spec.phase;
  });
  def.attemptSeed = seed >>> 0;
  return def;
}

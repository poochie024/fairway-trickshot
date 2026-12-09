// Shared ids and mixing. No DOM, no physics. Safe in the browser and on the worker.

export const RULES = 'fairway-sim-1';
export const FREE_COURSE = 'training';
export const HOLE_COUNT = 9;
export const COURSE_IDS = ['training', 'course2', 'course3'];
export const MODE_IDS = ['hard', 'hardcore', 'normal'];

/**
 * Par 3 stays open to everyone until shortly before the Jan 13 mint.
 * Set this to true to close it to non-members. The member-card preview
 * is only a way through after that switch is on. It does not gate play while this is false.
 */
export const PAR3_MEMBERS_ONLY = false;

export function par3Playable(memberPreview = false) {
  return !PAR3_MEMBERS_ONLY || !!memberPreview;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rnd() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function uid() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function randomSeed() {
  if (globalThis.crypto && crypto.getRandomValues) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0];
  }
  return Math.floor(Math.random() * 0x100000000);
}

/** One uint32 per attempt, derived from the server round seed. */
export function attemptSeed(roundSeed, hole, index) {
  let x = (Number(roundSeed) ^ Math.imul((hole | 0) + 1, 0x9E3779B1) ^ Math.imul((index | 0) + 1, 0x85EBCA6B)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7FEB352D) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846CA68B) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

export function localDay(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isUuid(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

const NAMES_A = ['Roadside', 'Gravel', 'Diner', 'Billboard', 'Reststop', 'Neon', 'Milemarker', 'Cinder'];
const NAMES_B = ['Rita', 'Hank', 'Dot', 'June', 'Earl', 'Nell', 'Bud', 'Ivy'];

export function roadsideName(seed) {
  const rng = mulberry32(seed >>> 0);
  return `${NAMES_A[Math.floor(rng() * NAMES_A.length)]} ${NAMES_B[Math.floor(rng() * NAMES_B.length)]}`;
}

// Headless search for Course 2 hero lines and a Normal route that makes par.
// Usage: node tools/solve2.mjs [holeNumber] [--par] [--verify]
import RAPIER from '../vendor/rapier.mjs';
import { Sim } from '../src/sim.js';
import { buildHole } from '../src/course.js';
import { buildCourse2Hole } from '../src/course2.js';
import { SOL } from '../src/solutions.js';
import { headingDir } from '../src/geom.js';

await RAPIER.init();

function play(def, yaw, power, t = 0, origin = null) {
  const s = new Sim(RAPIER);
  s.clock = t;
  s.build(def);
  if (origin) s.place(origin.x, origin.y, origin.z);
  s.shoot(yaw, power, origin);
  const r = s.run({ path: false });
  return { ...r, stick: !!s.stick, origin: s.shotOrigin, sim: s, cup: def.cup };
}

function dist(r) {
  return Math.hypot(r.x - r.cup.x, r.z - r.cup.z);
}

function verifyTraining() {
  let ok = 0;
  for (let n = 1; n <= 9; n++) {
    const sol = SOL[n];
    const def = buildHole(n);
    const r = play(def, sol.yaw, sol.power, sol.t || 0);
    const good = r.outcome === 'make';
    if (good) ok++;
    else console.log('TRAINING FAIL', n, r.outcome, r.reason, 'd', dist(r).toFixed(2));
  }
  console.log(`training ${ok}/9`);
  return ok === 9;
}

function searchHero(n, samples = 4000) {
  const def = buildCourse2Hole(n);
  const timed = def.kins.length > 0;
  let best = null;
  const makes = [];
  for (let i = 0; i < samples; i++) {
    const yaw = (Math.random() * 2 - 1) * (n === 3 ? 1.6 : 0.9);
    const power = 0.25 + Math.random() * 0.75;
    let t = 0;
    if (timed) {
      const period = def.kins[0].motion.period || (Math.PI * 2 / (def.kins[0].motion.w || 1));
      const span = def.kins[0].motion.type === 'spin' ? Math.round((Math.PI * 2 / Math.abs(def.kins[0].motion.w)) / (1 / 120)) : Math.round(period / (1 / 120));
      t = Math.floor(Math.random() * span);
    }
    const r = play(def, yaw, power, t);
    const d = dist(r);
    const row = { yaw, power, t, outcome: r.outcome, reason: r.reason, d, x: r.x, z: r.z };
    if (!best || (r.outcome === 'make' && best.outcome !== 'make') || (r.outcome === best.outcome && d < best.d)) best = row;
    if (r.outcome === 'make') {
      makes.push(row);
      if (makes.length >= 8) break;
    }
  }
  console.log('H' + n, def.title, 'best', best && { ...best, yaw: +best.yaw.toFixed(4), power: +best.power.toFixed(4), d: +best.d.toFixed(2) }, 'makes', makes.length);
  return { def, best, makes };
}

const arg = process.argv[2];
if (process.argv.includes('--verify') || !arg) {
  const ok = verifyTraining();
  if (!ok) process.exitCode = 1;
}
const holes = arg && arg !== '--verify' ? [+arg] : [1, 2, 3, 4, 5, 6, 7, 8, 9];
if (!process.argv.includes('--verify-only')) {
  for (const n of holes) searchHero(n, n >= 5 ? 2500 : 1800);
}

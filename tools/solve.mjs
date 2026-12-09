// Course-aware check of the recorded heroes, and an optional search.
//   node tools/solve.mjs --verify
//   node tools/solve.mjs --verify training
//   node tools/solve.mjs --search course3 4
import RAPIER from '../vendor/rapier.mjs';
import { Sim } from '../src/sim.js';
import { buildCourseHole } from '../src/courses.js';
import { SOL } from '../src/solutions.js';
import { SOL2 } from '../src/solutions2.js';
import { SOL3 } from '../src/solutions3.js';

const BOOKS = { training: SOL, course2: SOL2, course3: SOL3 };

await RAPIER.init();

function hero(course, n) {
  const row = BOOKS[course][n];
  if (!row) return null;
  return row.hero || row;
}

function play(course, n, yaw, power, t = 0) {
  const s = new Sim(RAPIER);
  const def = buildCourseHole(course, n);
  s.clock = t | 0;
  s.build(def);
  s.setClock(t | 0);
  s.shoot(yaw, power);
  const r = s.run();
  try { s.world.free(); } catch (e) { /* ignore */ }
  return r.outcome;
}

function verify(course) {
  let ok = 0;
  for (let n = 1; n <= 9; n++) {
    const sol = hero(course, n);
    const outcome = play(course, n, sol.yaw, sol.power, sol.t || 0);
    if (outcome === 'make') ok++;
    else console.log('FAIL', course, n, outcome);
  }
  console.log(`${course} ${ok}/9`);
  return ok === 9;
}

function search(course, n, samples = 400) {
  const def = buildCourseHole(course, n);
  const timed = def.kins && def.kins.length > 0;
  let makes = 0;
  let best = null;
  for (let i = 0; i < samples; i++) {
    const yaw = (Math.random() * 2 - 1) * 0.9;
    const power = 0.25 + Math.random() * 0.75;
    let t = 0;
    if (timed) {
      const m = def.kins[0].motion;
      const span = m.type === 'spin'
        ? Math.max(1, Math.round((Math.PI * 2 / Math.abs(m.w || 1)) * 120))
        : Math.max(1, Math.round((m.period || 4) * 120));
      t = Math.floor(Math.random() * span);
    }
    const outcome = play(course, n, yaw, power, t);
    if (!best || outcome === 'make') best = { yaw, power, t, outcome };
    if (outcome === 'make') { makes++; break; }
  }
  console.log('search', course, n, def.title, makes ? 'MAKE' : 'none', best && { yaw: +best.yaw.toFixed(4), power: +best.power.toFixed(4), t: best.t, outcome: best.outcome });
}

const args = process.argv.slice(2);
const courses = ['training', 'course2', 'course3'].filter((c) => args.includes(c));
const list = courses.length ? courses : ['training', 'course2', 'course3'];
const hole = args.find((a) => /^\d$/.test(a));
let failed = false;
if (args.includes('--search')) {
  for (const c of list) {
    const holes = hole ? [+hole] : [1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (const n of holes) search(c, n);
  }
} else {
  for (const c of list) if (!verify(c)) failed = true;
}
if (failed) process.exitCode = 1;

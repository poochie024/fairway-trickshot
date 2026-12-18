// Measure the make window around a recorded hero. Other axes stay on the hero.
//   node tools/box.mjs [training|course2|course3] [hole]
import RAPIER from '../vendor/rapier.mjs';
import { Sim } from '../src/sim.js';
import { buildCourseHole } from '../src/courses.js';
import { SOL } from '../src/solutions.js';
import { SOL2 } from '../src/solutions2.js';
import { SOL3 } from '../src/solutions3.js';

const BOOKS = { training: SOL, course2: SOL2, course3: SOL3 };
await RAPIER.init();

const course = ['training', 'course2', 'course3'].includes(process.argv[2]) ? process.argv[2] : 'training';
const hole = /^\d$/.test(process.argv[3] || '') ? +process.argv[3] : 1;
const row = BOOKS[course][hole];
const hero = row.hero || row;

function makes(yaw, power, t) {
  const s = new Sim(RAPIER);
  const def = buildCourseHole(course, hole);
  s.clock = t | 0;
  s.build(def);
  s.setClock(t | 0);
  s.shoot(yaw, power);
  const r = s.run();
  try { s.world.free(); } catch (e) { /* ignore */ }
  return r.outcome === 'make';
}

function half(axis, step, limit) {
  let lo = 0;
  for (let i = 1; i <= limit; i++) {
    const d = step * i;
    const yaw = hero.yaw + (axis === 'yaw' ? d : 0);
    const power = Math.max(0, Math.min(1, hero.power + (axis === 'power' ? d : 0)));
    const t = (hero.t || 0) + (axis === 't' ? d : 0);
    const yaw2 = hero.yaw + (axis === 'yaw' ? -d : 0);
    const power2 = Math.max(0, Math.min(1, hero.power + (axis === 'power' ? -d : 0)));
    const t2 = Math.max(0, (hero.t || 0) + (axis === 't' ? -d : 0));
    if (!makes(yaw, power, t) || !makes(yaw2, power2, t2)) return step * (i - 1);
    lo = d;
  }
  return lo;
}

const center = makes(hero.yaw, hero.power, hero.t || 0);
const yaw = half('yaw', 0.005, 20);
const power = half('power', 0.005, 20);
console.log(`${course} hole ${hole} center ${center ? 'MAKE' : 'MISS'}`);
console.log(`  yaw ±${yaw.toFixed(3)} rad (±${(yaw * 180 / Math.PI).toFixed(2)}°)`);
console.log(`  power ±${(power * 100).toFixed(1)}% of a full pull`);
if (hero.t) {
  const ticks = half('t', 5, 16);
  console.log(`  release ±${ticks} ticks (±${(ticks / 120).toFixed(2)} s)`);
}

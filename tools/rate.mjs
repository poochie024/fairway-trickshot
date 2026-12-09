// Random-shot make rate. Course-aware.
//   node tools/rate.mjs [training|course2|course3] [hole] [samples]
import RAPIER from '../vendor/rapier.mjs';
import { Sim } from '../src/sim.js';
import { buildCourseHole } from '../src/courses.js';

await RAPIER.init();

const course = ['training', 'course2', 'course3'].includes(process.argv[2]) ? process.argv[2] : 'training';
const hole = /^\d$/.test(process.argv[3] || '') ? +process.argv[3] : 1;
const samples = Number(process.argv[4] || 200);
const def = buildCourseHole(course, hole);
const timed = def.kins && def.kins.length > 0;
let span = 1;
if (timed) {
  const m = def.kins[0].motion;
  span = m.type === 'spin'
    ? Math.max(1, Math.round((Math.PI * 2 / Math.abs(m.w || 1)) * 120))
    : Math.max(1, Math.round((m.period || 4) * 120));
}
let makes = 0;
for (let i = 0; i < samples; i++) {
  const yaw = (Math.random() * 2 - 1) * 0.9;
  const power = 0.2 + Math.random() * 0.8;
  const t = timed ? Math.floor(Math.random() * span) : 0;
  const s = new Sim(RAPIER);
  s.clock = t;
  s.build(def);
  s.setClock(t);
  s.shoot(yaw, power);
  const r = s.run();
  if (r.outcome === 'make') makes++;
  try { s.world.free(); } catch (e) { /* ignore */ }
}
console.log(`${course} hole ${hole} ${def.title}: ${makes}/${samples} (${(100 * makes / samples).toFixed(1)}%)`);

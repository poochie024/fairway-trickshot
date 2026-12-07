// Headless search for Course 3 hero lines and a Normal par route.
// Usage: node tools/solve3.mjs [hole] [--verify]
import RAPIER from '../vendor/rapier.mjs';
import { Sim } from '../src/sim.js';
import { buildCourseHole } from '../src/courses.js';
import { buildHole } from '../src/course.js';
import { buildCourse2Hole } from '../src/course2.js';
import { SOL } from '../src/solutions.js';
import { SOL2 } from '../src/solutions2.js';

await RAPIER.init();

function play(def, yaw, power, t = 0, origin = null) {
  const s = new Sim(RAPIER);
  s.clock = t;
  s.build(def);
  if (origin) s.place(origin.x, origin.y, origin.z);
  s.shoot(yaw, power, origin);
  const r = s.run();
  return { ...r, origin: s.shotOrigin, cup: def.cup, sim: s };
}

function dist(r) {
  return Math.hypot(r.x - r.cup.x, r.z - r.cup.z);
}

function spanOf(def) {
  const k = def.kins[0];
  if (!k) return 1;
  if (k.motion.type === 'spin') return Math.max(1, Math.round((Math.PI * 2 / Math.abs(k.motion.w || 1)) * 120));
  return Math.max(1, Math.round((k.motion.period || 4) * 120));
}

// yaw is 0 toward -Z, positive toward +X. Ranges are [min, max].
const BIAS = {
  1: { yaw: [0.15, 1.05], power: [0.55, 1] },
  2: { yaw: [-0.2, 0.55], power: [0.28, 0.7] },
  3: { yaw: [-0.05, 0.85], power: [0.45, 1] },
  4: { yaw: [-0.45, 0.55], power: [0.55, 1] },
  5: { yaw: [-0.35, 0.55], power: [0.55, 1] },
  6: { yaw: [-0.2, 0.6], power: [0.6, 1] },
  7: { yaw: [-0.35, 0.45], power: [0.55, 1] },
  8: { yaw: [-0.9, 0.4], power: [0.55, 1] },
  9: { yaw: [-0.25, 0.45], power: [0.45, 1] },
};

function sample(n, around) {
  const b = BIAS[n];
  if (around) {
    return {
      yaw: around.yaw + (Math.random() * 2 - 1) * 0.08,
      power: Math.min(1, Math.max(0.15, around.power + (Math.random() * 2 - 1) * 0.06)),
      t: around.t + Math.floor((Math.random() * 2 - 1) * 40),
    };
  }
  return {
    yaw: b.yaw[0] + Math.random() * (b.yaw[1] - b.yaw[0]),
    power: b.power[0] + Math.random() * (b.power[1] - b.power[0]),
    t: Math.floor(Math.random() * 800),
  };
}

function searchHero(n, samples = 1600) {
  const def = buildCourseHole('course3', n);
  const span = spanOf(def);
  let best = null;
  const makes = [];
  const consider = (row) => {
    if (!best || (row.outcome === 'make' && best.outcome !== 'make') || (row.outcome === best.outcome && row.d < best.d)) best = row;
    if (row.outcome === 'make') makes.push(row);
  };
  for (let i = 0; i < samples; i++) {
    const around = makes.length ? makes[makes.length - 1] : null;
    const s = sample(n, i > samples * 0.55 && around ? around : null);
    const t = span > 1 ? ((s.t % span) + span) % span : 0;
    const r = play(def, s.yaw, s.power, t);
    consider({ yaw: s.yaw, power: s.power, t, outcome: r.outcome, reason: r.reason, d: dist(r) });
    if (makes.length >= 4) break;
  }
  const hit = makes[0];
  console.log('H' + n, def.title, hit ? `MAKE yaw ${hit.yaw.toFixed(4)} p ${hit.power.toFixed(4)} t ${hit.t}` : `miss d=${best.d.toFixed(2)} ${best.reason} yaw ${best.yaw.toFixed(3)} p ${best.power.toFixed(3)} t ${best.t}`);
  return { def, hit, best, span };
}

function route(def, shots) {
  const s = new Sim(RAPIER);
  s.build(def);
  let r = null;
  for (const sh of shots) {
    if (sh.wait) s.clock += sh.wait;
    s.shoot(sh.yaw, sh.power);
    r = s.run();
    if (r.outcome !== 'miss-rest') break;
  }
  return r;
}

function searchPar(n, def, span) {
  const want = 3;
  let found = null;
  for (let i = 0; i < 500 && !found; i++) {
    const shots = [];
    const s = new Sim(RAPIER);
    s.build(def);
    let ok = true;
    for (let k = 0; k < want && ok; k++) {
      const last = k === want - 1;
      const yaw = (Math.random() * 2 - 1) * (last ? 1.2 : 0.9);
      const power = last ? 0.15 + Math.random() * 0.55 : 0.18 + Math.random() * 0.45;
      const wait = span > 1 && k > 0 ? Math.floor(Math.random() * span) : 0;
      if (wait) s.clock += wait;
      if (span > 1 && k === 0) s.clock = Math.floor(Math.random() * span);
      const t0 = s.clock;
      s.shoot(yaw, power);
      const r = s.run();
      shots.push({ yaw: +yaw.toFixed(4), power: +power.toFixed(4), t: k === 0 ? t0 : 0, wait: k === 0 ? 0 : wait });
      if (r.outcome === 'make') { if (shots.length >= 2) found = shots; ok = false; }
      else if (r.outcome !== 'miss-rest') ok = false;
      else if (Math.hypot(r.x - def.cup.x, r.z - def.cup.z) > (k === 0 ? 14 : 8)) ok = false;
    }
  }
  console.log('PAR' + n, found ? JSON.stringify(found) : 'none');
  return found;
}

const only = process.argv.find((a) => /^\d$/.test(a));
const holes = only ? [+only] : [1, 2, 3, 4, 5, 6, 7, 8, 9];
const heroes = {};
const pars = {};
for (const n of holes) {
  const { def, hit, span } = searchHero(n, n === 4 || n === 7 || n === 9 ? 2200 : 1400);
  if (hit) {
    heroes[n] = { yaw: +hit.yaw.toFixed(4), power: +hit.power.toFixed(4), t: hit.t };
    const again = play(def, heroes[n].yaw, heroes[n].power, heroes[n].t);
    if (again.outcome !== 'make') console.log('  replay FAIL', n, again.outcome, again.reason);
    pars[n] = searchPar(n, def, span);
  }
}

if (process.argv.includes('--verify')) {
  let a = 0;
  for (let n = 1; n <= 9; n++) {
    const sol = SOL[n];
    const r = play(buildHole(n), sol.yaw, sol.power, sol.t || 0);
    if (r.outcome === 'make') a++; else console.log('train fail', n);
  }
  let b = 0;
  for (let n = 1; n <= 9; n++) {
    const sol = SOL2[n];
    const r = play(buildCourse2Hole(n), sol.hero.yaw, sol.hero.power, sol.hero.t || 0);
    if (r.outcome === 'make') b++; else console.log('c2 hero fail', n, r.outcome);
    const pr = route(buildCourse2Hole(n), sol.par);
    if (pr.outcome === 'make') b += 0; else console.log('c2 par fail', n, pr.outcome, pr.reason);
  }
  console.log('training', a, 'course2 heroes checked');
}

console.log('HEROES', JSON.stringify(heroes, null, 2));
console.log('PARS', JSON.stringify(pars, null, 2));

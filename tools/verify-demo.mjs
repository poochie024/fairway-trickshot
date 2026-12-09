// Shows the score check running: a matching card is confirmed, a tampered one is rejected,
// and the published solutions do not survive a server seed.
//   node tools/verify-demo.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import RAPIER from '../vendor/rapier.mjs';
import { Sim } from '../src/sim.js';
import { buildCourseHole } from '../src/courses.js';
import { paintSeed } from '../src/attempt.js';
import { attemptSeed, RULES, uid } from '../src/model.js';
import { scoreRound } from '../src/score.js';
import { verifyRound } from '../src/verify.js';
import { SOL } from '../src/solutions.js';
import { handle } from '../src/scorebook.js';
import { adapt, openDatabase } from './scorebook.mjs';

await RAPIER.init();
const SEED = 0xA11CE;

function play(def, yaw, power, t = 0) {
  const s = new Sim(RAPIER);
  s.clock = t | 0;
  s.build(def);
  s.setClock(t | 0);
  s.shoot(yaw, power);
  const r = s.run();
  try { s.world.free(); } catch (e) { /* ignore */ }
  return r.outcome || 'miss-rest';
}

function line(title) { console.log('\n== ' + title); }

line('Determinism: authored training heroes, no seed');
let canonical = 0;
for (let n = 1; n <= 9; n++) {
  const sol = SOL[n];
  const outcome = play(buildCourseHole('training', n), sol.yaw, sol.power, sol.t || 0);
  if (outcome === 'make') canonical++;
  else console.log('  hole', n, outcome);
}
console.log(canonical === 9 ? 'CONFIRM 9/9 authored heroes make' : `FAIL ${canonical}/9`);

line('Published answers under a server seed');
const published = [];
let seededMakes = 0;
for (let n = 1; n <= 9; n++) {
  const sol = SOL[n];
  const seed = attemptSeed(SEED, n, 0);
  const def = paintSeed(buildCourseHole('training', n), seed, { tee: true });
  const outcome = play(def, sol.yaw, sol.power, sol.t || 0);
  published.push({ hole: n, i: 0, yaw: sol.yaw, power: sol.power, t: sol.t || 0, outcome });
  if (outcome === 'make') seededMakes++;
  console.log(`  hole ${n} ${outcome}`);
}
const publishedClaim = {
  complete: true, attempts: 9, strokes: 9, stars: 27, cleared: 9, total: 9,
  holes: published.map((s) => ({ hole: s.hole, attempts: 1, strokes: 1, made: true, finished: true, stars: 3 })),
};
const publishedRound = { rules: RULES, courseId: 'training', mode: 'hard', seed: SEED, shots: published, claim: publishedClaim };
const publishedVerdict = await verifyRound(RAPIER, publishedRound);
console.log(`seeded makes ${seededMakes}/9`);
console.log(publishedVerdict.status === 'rejected' ? `REJECT published card: ${publishedVerdict.reason}` : 'FAIL published card was accepted');

line('Honest shot under the same seed, then a tampered power');
const holeSeed = attemptSeed(SEED, 1, 0);
let found = null;
for (let i = 0; i < 120 && !found; i++) {
  const yaw = (Math.random() * 2 - 1) * 0.45;
  const power = 0.45 + Math.random() * 0.25;
  const def = paintSeed(buildCourseHole('training', 1), holeSeed, { tee: true });
  if (play(def, yaw, power, 0) === 'make') found = { hole: 1, i: 0, yaw, power, t: 0 };
}
if (!found) { console.log('FAIL could not find a hole 1 make'); process.exit(1); }
const honestShots = [found];
const honestClaim = scoreRound('hard', [{ ...found, outcome: 'make' }]);
const honest = { rules: RULES, courseId: 'training', mode: 'hard', seed: SEED, shots: honestShots, claim: honestClaim };
const honestVerdict = await verifyRound(RAPIER, honest);
console.log(`shot yaw ${found.yaw.toFixed(3)} power ${found.power.toFixed(3)}`);
console.log(honestVerdict.status === 'verified' ? 'CONFIRM replay matched the card' : `FAIL ${honestVerdict.status} ${honestVerdict.reason}`);
console.log(`  score total ${honestVerdict.score.total} complete ${honestVerdict.score.complete} qualifies ${honestVerdict.qualifies}`);

const tampered = { ...honest, shots: [{ ...found, power: 0.15 }] };
const tamperedVerdict = await verifyRound(RAPIER, tampered);
console.log(tamperedVerdict.status === 'rejected' ? `REJECT tampered power: ${tamperedVerdict.reason}` : 'FAIL tampered power was accepted');
if (tamperedVerdict.score) console.log(`  replay says made ${tamperedVerdict.score.holes[0].made} total ${tamperedVerdict.score.total}`);

line('Same check through the scorebook handler (sqlite, the worker route)');
const file = path.join(os.tmpdir(), `fairway-scorebook-${process.pid}.sqlite`);
const db = adapt(openDatabase(file));
const account = { id: uid(), name: 'Roadside Rita', createdAt: new Date().toISOString() };
const roundId = uid();
const begin = await handle(new Request('http://local/v1/sync', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ account, begin: { id: roundId, courseId: 'training', mode: 'hard' } }),
}), db, { verify: (round) => verifyRound(RAPIER, round) });
const begun = await begin.json();
console.log(begun.round && begun.round.issued ? `issued seed ${begun.round.seed}` : `FAIL begin ${JSON.stringify(begun)}`);

const issued = begun.round.seed;
const aSeed = attemptSeed(issued, 1, 0);
let live = null;
for (let i = 0; i < 160 && !live; i++) {
  const yaw = (Math.random() * 2 - 1) * 0.45;
  const power = 0.45 + Math.random() * 0.25;
  const def = paintSeed(buildCourseHole('training', 1), aSeed, { tee: true });
  if (play(def, yaw, power, 0) === 'make') live = { hole: 1, i: 0, yaw, power, t: 0 };
}
const liveClaim = scoreRound('hard', [{ ...live, outcome: 'make' }]);
const finish = await handle(new Request('http://local/v1/sync', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ account, finish: { id: roundId, shots: [live], claim: liveClaim }, events: [{ id: uid(), kind: 'batch', payload: { sessionId: uid(), day: '2026-12-09', holes: [{ hole: 1, makes: 1, misses: 0 }], economy: [], shotCount: 1 } }] }),
}), db, { verify: (round) => verifyRound(RAPIER, round) });
const done = await finish.json();
console.log(done.verification && done.verification.status === 'verified' ? 'CONFIRM handler verified the card' : `FAIL handler ${JSON.stringify(done.verification)}`);

const badId = uid();
await handle(new Request('http://local/v1/sync', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ account, begin: { id: badId, courseId: 'training', mode: 'hard' } }),
}), db, { verify: (round) => verifyRound(RAPIER, round) });
const badFinish = await handle(new Request('http://local/v1/sync', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ account, finish: { id: badId, shots: [live], claim: { ...liveClaim, attempts: 0, total: 0, complete: true } } }),
}), db, { verify: (round) => verifyRound(RAPIER, round) });
const bad = await badFinish.json();
console.log(bad.verification && bad.verification.status === 'rejected' ? `REJECT handler tampered claim: ${bad.verification.reason}` : 'FAIL handler accepted a tampered claim');

fs.rmSync(file, { force: true });
const failed = canonical !== 9
  || publishedVerdict.status !== 'rejected'
  || honestVerdict.status !== 'verified'
  || tamperedVerdict.status !== 'rejected'
  || !done.verification || done.verification.status !== 'verified'
  || !bad.verification || bad.verification.status !== 'rejected';
if (failed) process.exitCode = 1;
else console.log('\nAll checks passed.');

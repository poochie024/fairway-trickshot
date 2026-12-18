// Wind physics, per-hole breeze, HUD arrow, and server replay.
//   node --test tools/wind.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as THREE from '../vendor/three/three.module.js';
import RAPIER from '../vendor/rapier.mjs';
import { Builder } from '../src/builder.js';
import { Sim } from '../src/sim.js';
import { DT } from '../src/consts.js';
import { paintSeed, seedSpec, WIND_MAG_MAX, WIND_MAG_MIN } from '../src/attempt.js';
import { attemptSeed, RULES, uid } from '../src/model.js';
import { buildCourseHole } from '../src/courses.js';
import { windArrowDegrees } from '../src/geom.js';
import { scoreRound } from '../src/score.js';
import { verifyRound } from '../src/verify.js';
import { replayRound } from '../src/replay.js';
import { adapt, openDatabase } from './scorebook.mjs';

await RAPIER.init();

function flatDef(wind) {
  const b = new Builder('Flat');
  b.slab(0, -25, 40, 80, 0, { rest: 0 });
  b.tee(0, 0, 0);
  b.cup(0, 0, -50);
  return b.done({ wind, killY: -5, capR: 0.05, capV: 0.01, wellR: 0.05 });
}

function free(sim) {
  try { if (sim && sim.world) sim.world.free(); } catch (e) { /* already freed */ }
}

function roll(wind, power = 0.4) {
  const sim = new Sim(RAPIER);
  sim.build(flatDef(wind));
  // No bounce, so the putt stays on the turf and cannot pick up airborne wind.
  sim.ballCol.setRestitution(0);
  sim.shoot(0, power);
  const samples = [];
  let airborne = 0;
  while (sim.state === 'rolling') {
    sim.step();
    const p = sim.ballPos();
    const v = sim.ballVel();
    if (sim.grounded) samples.push({ x: p.x, z: p.z, vx: v.x, vz: v.z });
    else airborne++;
  }
  const end = sim.ballPos();
  free(sim);
  return { samples, airborne, end };
}

test('grounded rolling ignores wind and does not reverse', () => {
  const calm = roll(null, 0.35);
  const cross = roll({ x: 3, z: 0 }, 0.35);
  const head = roll({ x: 0, z: 4 }, 0.35);
  assert.ok(calm.samples.length > 20, 'the putt stays on the ground');
  assert.ok(cross.airborne < 8, `crosswind hop lasted ${cross.airborne} ticks`);
  assert.ok(head.airborne < 8, `headwind hop lasted ${head.airborne} ticks`);
  // A grounded wind of 3 m/s² used to accelerate past friction and walk sideways.
  // A tick or two of launch can be airborne. Grounded wind of 3–4 m/s² would
  // walk the ball metres and reverse it; a few centimetres is the hop.
  assert.ok(Math.abs(cross.end.x - calm.end.x) < 0.2, `crosswind drifted x by ${cross.end.x - calm.end.x}`);
  assert.ok(Math.abs(head.end.z - calm.end.z) < 0.2, `headwind moved the stop by ${head.end.z - calm.end.z}`);
  let backward = 0;
  for (let i = 1; i < head.samples.length; i++) {
    const dz = head.samples[i].z - head.samples[i - 1].z;
    if (dz > 0) backward += dz;
  }
  assert.ok(backward < 0.04, `headwind reversed the roll by ${backward} m`);
  const maxVx = cross.samples.reduce((m, s) => Math.max(m, Math.abs(s.vx)), 0);
  assert.ok(maxVx < 0.35, `grounded crosswind built vx ${maxVx}`);
});

test('an airborne ball is pushed by wind', () => {
  const wind = { x: 1.25, z: -0.4 };
  const sim = new Sim(RAPIER);
  sim.build(flatDef(wind));
  sim.shoot(0, 0.2);
  const body = sim.ballBody;
  const p = body.translation();
  body.setTranslation({ x: p.x, y: 6, z: p.z }, true);
  body.setLinvel({ x: 0, y: 0, z: -1 }, true);
  const ticks = 48;
  let grounded = 0;
  for (let i = 0; i < ticks; i++) {
    sim.step();
    if (sim.grounded) grounded++;
  }
  const v = sim.ballVel();
  const pos = sim.ballPos();
  free(sim);
  assert.equal(grounded, 0);
  const expectedVx = wind.x * ticks * DT;
  const expectedVz = -1 + wind.z * ticks * DT;
  assert.ok(Math.abs(v.x - expectedVx) < 0.02, `vx ${v.x} expected ${expectedVx}`);
  assert.ok(Math.abs(v.z - expectedVz) < 0.02, `vz ${v.z} expected ${expectedVz}`);
  assert.ok(pos.x > 0.08, `ball did not drift downwind (${pos.x})`);
});

test('seeded wind stays in a playable airborne band', () => {
  for (let n = 0; n < 64; n++) {
    const spec = seedSpec((n * 0x9E3779B1) >>> 0);
    const mag = Math.hypot(spec.windX, spec.windZ);
    assert.ok(mag >= WIND_MAG_MIN - 1e-9 && mag <= WIND_MAG_MAX + 1e-9, `mag ${mag}`);
  }
  // Top of the band, 0.8s in the air: sideways travel stays under a foot and a half.
  const drift = 0.5 * WIND_MAG_MAX * 0.8 * 0.8;
  assert.ok(drift < 0.25, `drift ${drift}`);
  assert.ok(WIND_MAG_MAX < 1.2, 'band stays under turf friction');
});

test('a par 3 hole keeps the same wind on stroke 2', () => {
  const roundSeed = 0xA11CE;
  const hole = 7;
  const def = buildCourseHole('course2', hole);
  const first = attemptSeed(roundSeed, hole, 0);
  const second = attemptSeed(roundSeed, hole, 1);
  paintSeed(def, first, { tee: true });
  const wind = { x: def.wind.x, z: def.wind.z };
  const phase = def.kins[0].motion.phase;
  paintSeed(def, second, { tee: false });
  assert.equal(def.wind.x, wind.x);
  assert.equal(def.wind.z, wind.z);
  assert.notEqual(def.kins[0].motion.phase, phase);

  const asStroke1 = buildCourseHole('course2', hole);
  paintSeed(asStroke1, second, { tee: true });
  const same = asStroke1.wind.x === wind.x && asStroke1.wind.z === wind.z;
  assert.equal(same, false, 'stroke 2 would have rolled a new wind if it were allowed to');

  const again = buildCourseHole('course2', hole);
  paintSeed(again, first, { tee: true });
  assert.equal(again.wind.x, wind.x);
  assert.equal(again.wind.z, wind.z);
});

test('client strokes and server replay share the hole wind', async () => {
  const roundSeed = 0x51A7;
  const hole = 1;
  const shots = [
    { hole, i: 0, yaw: 0.05, power: 0.35, t: 0 },
    { hole, i: 1, yaw: -0.1, power: 0.28, t: 0 },
  ];
  const def = buildCourseHole('course3', hole);
  const sim = new Sim(RAPIER);
  paintSeed(def, attemptSeed(roundSeed, hole, 0), { tee: true });
  const wind = { x: def.wind.x, z: def.wind.z };
  sim.build(def);
  let origin = { x: def.tee.x, y: def.tee.y, z: def.tee.z };
  const played = [];
  for (let n = 0; n < shots.length; n++) {
    const shot = shots[n];
    if (n > 0) {
      paintSeed(def, attemptSeed(roundSeed, hole, shot.i), { tee: false });
      assert.equal(def.wind.x, wind.x);
      assert.equal(def.wind.z, wind.z);
      sim.place(origin.x, origin.y, origin.z);
    }
    sim.setClock(shot.t);
    sim.shoot(shot.yaw, shot.power, origin);
    const r = sim.run();
    const outcome = r.outcome || 'miss-rest';
    played.push({ ...shot, outcome });
    assert.notEqual(outcome, 'make');
    origin = { x: sim.shotOrigin.x, y: sim.shotOrigin.y, z: sim.shotOrigin.z };
  }
  free(sim);

  const replayed = replayRound(RAPIER, {
    rules: RULES, courseId: 'course3', mode: 'normal', seed: roundSeed, shots,
  });
  assert.equal(replayed.ok, true, replayed.reason);
  assert.deepEqual(replayed.played.map((s) => s.outcome), played.map((s) => s.outcome));

  const claim = scoreRound('normal', played);
  const verdict = await verifyRound(RAPIER, {
    rules: RULES, courseId: 'course3', mode: 'normal', seed: roundSeed, shots, claim,
  });
  assert.equal(verdict.status, 'verified', verdict.reason);
});

test('the HUD arrow points with the wind on screen', () => {
  const cam = new THREE.PerspectiveCamera(50, 9 / 16, 0.1, 200);
  const yaw = 0.4;
  const pitch = 0.42;
  const dist = 4.6;
  const h = [Math.sin(yaw), -Math.cos(yaw)];
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const focus = new THREE.Vector3(1, 0.2, -3);
  cam.position.set(focus.x - h[0] * dist * cp, focus.y + 0.25 + dist * sp, focus.z - h[1] * dist * cp);
  const la = 2.6 + dist * 0.2;
  cam.lookAt(focus.x + h[0] * la, focus.y + 0.1, focus.z + h[1] * la);
  cam.updateMatrixWorld(true);
  const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
  const alongRight = windArrowDegrees(right, up, { x: right.x, y: 0, z: right.z });
  const alongUp = windArrowDegrees(right, up, { x: up.x, y: 0, z: up.z });
  const wrap = (deg) => { let d = deg % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; };
  assert.ok(Math.abs(wrap(alongRight)) < 8, `rightward wind drew ${alongRight}`);
  assert.ok(Math.abs(wrap(alongUp) - (-90)) < 8, `up-screen wind drew ${alongUp}, wanted -90`);
});

test('/v1/health reports replay and /v1/sync verifies a card', async () => {
  const { onRequest: health } = await import('../functions/v1/health.js');
  const { onRequest: sync } = await import('../functions/v1/sync.js');
  const healthRes = await health({
    request: new Request('http://local/v1/health'),
    env: {},
  });
  const healthBody = await healthRes.json();
  assert.equal(healthRes.status, 200);
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.replay, true);

  const file = path.join(os.tmpdir(), `fairway-wind-${process.pid}.sqlite`);
  const db = adapt(openDatabase(file));
  const account = { id: uid(), name: 'Wind Rita', createdAt: new Date().toISOString() };
  const roundId = uid();
  const beginRes = await sync({
    request: new Request('http://local/v1/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ account, begin: { id: roundId, courseId: 'training', mode: 'hard' } }),
    }),
    env: { DB: db },
  });
  const begun = await beginRes.json();
  assert.equal(begun.ok, true);
  assert.equal(begun.round.issued, true);

  const seed = begun.round.seed;
  const holeSeed = attemptSeed(seed, 1, 0);
  let live = null;
  for (let i = 0; i < 200 && !live; i++) {
    const yaw = (Math.random() * 2 - 1) * 0.45;
    const power = 0.45 + Math.random() * 0.25;
    const def = paintSeed(buildCourseHole('training', 1), holeSeed, { tee: true });
    const sim = new Sim(RAPIER);
    sim.build(def);
    sim.shoot(yaw, power);
    const outcome = sim.run().outcome;
    free(sim);
    if (outcome === 'make') live = { hole: 1, i: 0, yaw, power, t: 0 };
  }
  assert.ok(live, 'expected a make on training hole 1');
  const claim = scoreRound('hard', [{ ...live, outcome: 'make' }]);
  const finishRes = await sync({
    request: new Request('http://local/v1/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ account, finish: { id: roundId, shots: [live], claim } }),
    }),
    env: { DB: db },
  });
  const done = await finishRes.json();
  assert.equal(done.verification && done.verification.status, 'verified', JSON.stringify(done.verification));
  fs.rmSync(file, { force: true });
});

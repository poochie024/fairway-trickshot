// Replay a round with the same sim the game uses.
// Trick shots and hardcore rebuild a fresh world per attempt (resetBall does that live).
// Par 3 keeps one world per hole and plays the lie forward, matching place().
// Obstacles are a pure function of (phase + clock). Wind is painted with the
// first stroke of a hole and then left alone, matching paintSeed(..., { tee: false }).
import { Sim } from './sim.js';
import { buildCourseHole } from './courses.js';
import { BALL_R, DT } from './consts.js';
import { kinPose } from './geom.js';
import { paintSeed } from './attempt.js';
import { attemptSeed, COURSE_IDS, MODE_IDS, RULES, HOLE_COUNT } from './model.js';

function free(sim) {
  try { if (sim && sim.world) sim.world.free(); } catch (e) { /* already freed */ }
}

function carriedOrigin(stick, clock) {
  const pose = kinPose(stick.k, clock * DT);
  const p = {
    x: pose.pos.x + stick.dx,
    y: pose.pos.y + stick.dy,
    z: pose.pos.z + stick.dz,
  };
  return { x: p.x, y: p.y - BALL_R, z: p.z };
}

function playFresh(R, def, shot) {
  const sim = new Sim(R);
  sim.clock = shot.t | 0;
  sim.build(def);
  sim.setClock(shot.t | 0);
  sim.shoot(shot.yaw, shot.power);
  const r = sim.run();
  free(sim);
  return { outcome: r.outcome || 'miss-rest', reason: r.reason || null };
}

function playStrokeHole(R, courseId, hole, shots, roundSeed) {
  const def = buildCourseHole(courseId, hole);
  const sim = new Sim(R);
  const firstSeed = attemptSeed(roundSeed, hole, shots[0].i | 0);
  paintSeed(def, firstSeed, { tee: true });
  sim.build(def);
  let origin = { x: def.tee.x, y: def.tee.y, z: def.tee.z };
  let stick = null;
  let strokes = 0;
  const played = [];
  for (let n = 0; n < shots.length; n++) {
    const shot = shots[n];
    if (strokes >= 6) { free(sim); return { error: 'extra shots after pickup' }; }
    if (n > 0) paintSeed(def, attemptSeed(roundSeed, hole, shot.i | 0), { tee: false });
    sim.setClock(shot.t | 0);
    if (stick) origin = carriedOrigin(stick, sim.clock);
    if (n > 0) sim.place(origin.x, origin.y, origin.z);
    sim.shoot(shot.yaw, shot.power, origin);
    const r = sim.run();
    const outcome = r.outcome || 'miss-rest';
    played.push({ ...shot, outcome, reason: r.reason || null });
    strokes += 1;
    if (outcome === 'make') {
      if (n !== shots.length - 1) { free(sim); return { error: 'extra shots after the make' }; }
      break;
    }
    if (outcome === 'miss-oob') {
      strokes += 1;
      stick = null;
    } else {
      stick = sim.stick ? { k: sim.stick.k, dx: sim.stick.dx, dy: sim.stick.dy, dz: sim.stick.dz } : null;
      if (!stick && sim.shotOrigin) origin = { x: sim.shotOrigin.x, y: sim.shotOrigin.y, z: sim.shotOrigin.z };
    }
    if (strokes >= 6 && n !== shots.length - 1) { free(sim); return { error: 'extra shots after pickup' }; }
  }
  free(sim);
  return { shots: played };
}

function checkShape(round) {
  if (!round || typeof round !== 'object') return 'missing round';
  if (round.rules && round.rules !== RULES) return 'unknown rules version';
  if (!COURSE_IDS.includes(round.courseId)) return 'unknown course';
  if (!MODE_IDS.includes(round.mode)) return 'unknown mode';
  if (!Number.isInteger(round.seed) || round.seed < 0 || round.seed > 0xFFFFFFFF) return 'seed must be a uint32 issued for this round';
  if (!Array.isArray(round.shots) || round.shots.length < 1 || round.shots.length > 180) return 'shot list is empty or too long';
  let prevHole = 0;
  const seen = new Map();
  for (const shot of round.shots) {
    if (!shot || !Number.isInteger(shot.hole) || shot.hole < 1 || shot.hole > HOLE_COUNT) return 'bad hole number';
    if (!Number.isInteger(shot.i) || shot.i < 0 || shot.i > 40) return 'bad attempt index';
    if (!Number.isFinite(shot.yaw)) return 'yaw is not a number';
    if (!Number.isFinite(shot.power) || shot.power < 0 || shot.power > 1) return 'power is outside 0..1';
    if (!Number.isInteger(shot.t) || shot.t < 0 || shot.t > 5000000) return 'release tick is not a valid clock';
    if (shot.hole < prevHole) return 'holes went backwards';
    if (shot.hole > prevHole + 1) return 'a hole was skipped';
    const count = seen.get(shot.hole) || 0;
    if (shot.i !== count) return 'attempt index does not match the shots on that hole';
    seen.set(shot.hole, count + 1);
    prevHole = shot.hole;
  }
  return null;
}

function checkSequence(mode, played) {
  let hole = null;
  let open = false;
  for (let n = 0; n < played.length; n++) {
    const shot = played[n];
    if (hole == null) {
      hole = shot.hole;
      open = true;
    } else if (shot.hole === hole) {
      if (!open) return 'a shot was taken after the hole was already made';
      if (mode === 'hardcore') return 'hardcore is one shot a hole';
    } else if (shot.hole === hole + 1) {
      if (mode === 'hard' && open) return 'the previous hole was left unfinished';
      if (mode === 'hardcore' && open) return 'hardcore continued after a miss';
      hole = shot.hole;
      open = true;
    } else return 'holes are out of order';
    if (shot.outcome === 'make') open = false;
    else open = true;
  }
  if (mode === 'hardcore') {
    const last = played[played.length - 1];
    if (last && last.outcome !== 'make' && open === false) return 'hardcore sequence is inconsistent';
  }
  return null;
}

/**
 * @param {object} RAPIER inited module
 * @param {object} round { courseId, mode, seed, shots: [{ hole, i, yaw, power, t }] }
 * @returns {{ ok: true, played: object[] } | { ok: false, reason: string }}
 */
export function replayRound(RAPIER, round) {
  const shape = checkShape(round);
  if (shape) return { ok: false, reason: shape };
  const played = [];
  if (round.mode === 'normal') {
    let hole = null;
    let bucket = [];
    const flush = () => {
      if (!bucket.length) return null;
      const result = playStrokeHole(RAPIER, round.courseId, hole, bucket, round.seed);
      bucket = [];
      if (result.error) return result.error;
      played.push(...result.shots);
      return null;
    };
    for (const shot of round.shots) {
      if (hole == null) hole = shot.hole;
      if (shot.hole !== hole) {
        const err = flush();
        if (err) return { ok: false, reason: err };
        hole = shot.hole;
      }
      bucket.push(shot);
    }
    const err = flush();
    if (err) return { ok: false, reason: err };
  } else {
    for (const shot of round.shots) {
      const seed = attemptSeed(round.seed, shot.hole, shot.i | 0);
      const def = paintSeed(buildCourseHole(round.courseId, shot.hole), seed, { tee: true });
      const r = playFresh(RAPIER, def, shot);
      played.push({ ...shot, outcome: r.outcome, reason: r.reason });
    }
  }
  const seq = checkSequence(round.mode, played);
  if (seq) return { ok: false, reason: seq };
  return { ok: true, played };
}

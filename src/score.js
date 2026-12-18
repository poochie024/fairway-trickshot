// Score a round from shot outcomes. The client and the verifier both use this,
// so the only thing that can disagree is the outcome of a shot.
import { HOLE_COUNT } from './model.js';

export function starsFor(attempts) {
  return attempts <= 1 ? 3 : attempts <= 4 ? 2 : 1;
}

function groupHoles(shots) {
  const groups = [];
  for (const shot of shots) {
    const last = groups[groups.length - 1];
    if (!last || last.hole !== shot.hole) groups.push({ hole: shot.hole, shots: [shot] });
    else last.shots.push(shot);
  }
  return groups;
}

function summarizeHole(mode, group) {
  const shots = group.shots;
  const attempts = shots.length;
  let strokes = 0;
  let made = false;
  let finished = false;
  if (mode === 'normal') {
    for (const s of shots) {
      strokes += 1;
      if (s.outcome === 'make') { made = true; finished = true; break; }
      if (s.outcome === 'miss-oob') strokes += 1;
      if (strokes >= 6) { strokes = 6; finished = true; break; }
    }
  } else if (mode === 'hardcore') {
    strokes = attempts;
    made = shots[0] && shots[0].outcome === 'make';
    finished = true;
  } else {
    strokes = attempts;
    made = shots[shots.length - 1] && shots[shots.length - 1].outcome === 'make';
    finished = made;
  }
  return {
    hole: group.hole,
    attempts,
    strokes,
    made: !!made,
    finished: !!finished,
    stars: mode === 'hard' && made ? starsFor(attempts) : 0,
  };
}

export function scoreRound(mode, shots) {
  const holes = groupHoles(shots).map((g) => summarizeHole(mode, g));
  let attempts = 0;
  let strokes = 0;
  let stars = 0;
  let cleared = 0;
  let complete = holes.length > 0;
  const by = new Map(holes.map((h) => [h.hole, h]));
  if (mode === 'hardcore') {
    for (let n = 1; n <= HOLE_COUNT; n++) {
      const h = by.get(n);
      if (!h) { complete = false; break; }
      attempts += h.attempts;
      strokes += h.strokes;
      stars += h.stars;
      if (!h.made) { complete = false; break; }
      cleared += 1;
    }
  } else {
    for (let n = 1; n <= HOLE_COUNT; n++) {
      const h = by.get(n);
      if (!h || !h.finished || (mode === 'hard' && !h.made)) { complete = false; break; }
      attempts += h.attempts;
      strokes += h.strokes;
      stars += h.stars;
      if (h.made) cleared += 1;
    }
  }
  const total = mode === 'hardcore' ? cleared : (mode === 'normal' ? strokes : attempts);
  return { complete, attempts, strokes, stars, cleared, total, holes };
}

export function sameScore(claim, score) {
  if (!claim || !score) return false;
  if (!!claim.complete !== !!score.complete) return false;
  if (claim.attempts !== score.attempts) return false;
  if (claim.strokes !== score.strokes) return false;
  if (claim.stars !== score.stars) return false;
  if (claim.cleared !== score.cleared) return false;
  if (claim.total !== score.total) return false;
  const a = claim.holes || [];
  const b = score.holes || [];
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].hole !== b[i].hole) return false;
    if (a[i].attempts !== b[i].attempts) return false;
    if (a[i].strokes !== b[i].strokes) return false;
    if (!!a[i].made !== !!b[i].made) return false;
    if (!!a[i].finished !== !!b[i].finished) return false;
  }
  return true;
}

export function qualifies(round, score) {
  if (!score || !score.complete) return false;
  if (!round || round.courseId !== 'training') return false;
  if (round.mode !== 'hard' && round.mode !== 'hardcore') return false;
  return true;
}

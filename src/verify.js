// Decide a round. The caller supplies an inited Rapier module so this file can
// run in Node (the harness) without the worker bundling the wasm.
import { replayRound } from './replay.js';
import { qualifies, sameScore, scoreRound } from './score.js';
import { RULES } from './model.js';

export async function verifyRound(RAPIER, round) {
  if (!round || round.rules && round.rules !== RULES) {
    return { status: 'rejected', reason: 'unknown rules version', score: null, qualifies: false };
  }
  let replayed;
  try {
    replayed = replayRound(RAPIER, round);
  } catch (e) {
    return { status: 'rejected', reason: 'replay failed', score: null, qualifies: false };
  }
  if (!replayed.ok) {
    return { status: 'rejected', reason: replayed.reason, score: null, qualifies: false };
  }
  const score = scoreRound(round.mode, replayed.played);
  if (!round.claim || !sameScore(round.claim, score)) {
    return {
      status: 'rejected',
      reason: 'claim does not match the replay',
      score,
      qualifies: false,
    };
  }
  const ok = qualifies(round, score);
  return {
    status: 'verified',
    reason: 'replay matched the card',
    score,
    qualifies: ok,
  };
}

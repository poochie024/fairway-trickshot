// Shared by the Pages Functions. Workers Paid is on, so a hole replay
// (about 16–32ms, longer for a full card) fits in the CPU budget.
// Rapier is initialized once per isolate and reused.
import RAPIER from '../../vendor/rapier.mjs';
import { verifyRound } from '../../src/verify.js';

let pending = null;

function rapier() {
  if (!pending) pending = RAPIER.init().then(() => RAPIER);
  return pending;
}

export function verify(round) {
  return rapier().then((R) => verifyRound(R, round));
}

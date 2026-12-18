// Pages Function. Stores the card and replays it with the same sim as the game.
// Requires Workers Paid: a hole replay is about 16–32ms of CPU.
import { handle } from '../../src/scorebook.js';
import { verify } from '../_lib/replay.js';

export function onRequest(context) {
  return handle(context.request, context.env && context.env.DB, { verify });
}

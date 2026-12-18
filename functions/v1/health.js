// Pages Function. Reports replay: true. The checker itself runs on /v1/sync.
import { handle } from '../../src/scorebook.js';
import { verify } from '../_lib/replay.js';

export function onRequest(context) {
  return handle(context.request, context.env && context.env.DB, { verify });
}

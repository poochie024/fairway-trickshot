// Pages Function. Storage only. Replay is off: Workers Free allows 10ms of CPU
// and one hole replay measures about 16–32ms. See README.
import { handle } from '../../src/scorebook.js';

export function onRequest(context) {
  return handle(context.request, context.env && context.env.DB);
}

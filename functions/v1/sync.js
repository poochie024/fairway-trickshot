// Pages Function. Storage only. Do not import src/verify.js here: that pulls
// Rapier into the worker, and the free plan will kill the request (error 1102).
import { handle } from '../../src/scorebook.js';

export function onRequest(context) {
  return handle(context.request, context.env && context.env.DB);
}

// Shared Pages entry for the scorebook handler, including /v1/auth/*.
import { handle } from '../../src/scorebook.js';
import { verify } from './replay.js';

export function onRequest(context) {
  return handle(context.request, context.env && context.env.DB, { verify });
}

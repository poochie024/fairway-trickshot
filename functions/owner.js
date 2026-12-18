// Serves the empty owner shell. Numbers come from /v1/owner and require OWNER_TOKEN.
import { handle } from '../src/scorebook.js';

export function onRequest(context) {
  return handle(context.request, context.env && context.env.DB, {
    ownerToken: context.env && context.env.OWNER_TOKEN,
  });
}

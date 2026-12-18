// Owner totals. Refuses the request unless Authorization matches the OWNER_TOKEN secret.
import { handle } from '../../src/scorebook.js';

export function onRequest(context) {
  return handle(context.request, context.env && context.env.DB, {
    ownerToken: context.env && context.env.OWNER_TOKEN,
  });
}

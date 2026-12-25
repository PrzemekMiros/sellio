import admin from './handlers/admin.mts';
import connector from './handlers/connector.mts';
import account from './handlers/account.mts';
import team from './handlers/team.mts';
import allegroCallback from './handlers/allegro-callback.mts';
import { slackCallback } from './lib/slack-oauth.ts';
import ebayCallback from './handlers/ebay-callback.mts';
import ebayAccountDeletion from './handlers/ebay-account-deletion.mts';
import health from './handlers/health.mts';
import { appOrigin } from './lib/app-origin.ts';
import { httpServer, listen } from './http-adapter.mjs';

export async function api(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  if (path === '/healthz') return Response.json({ ok: true });
  if (path === '/api/health') return health();
  if (path.startsWith('/v1/admin/')) return admin(request);
  if (path.startsWith('/v1/connector/')) return connector(request);
  if (path === '/api/account') return account(request);
  if (path === '/api/team') return team(request);
  if (path === '/api/allegro/callback') return allegroCallback(request);
  if (path === '/api/slack/callback') return slackCallback(request);
  if (path === '/api/ebay/callback') return ebayCallback(request);
  if (path === '/api/ebay/account-deletion') return ebayAccountDeletion(request);
  return Response.json({ error: 'Not found' }, { status: 404 });
}

listen(httpServer(api, { origin: appOrigin() }), Number(process.env.PORT || 8080));

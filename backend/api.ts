import admin from '../netlify/functions/admin.mts';
import connector from '../netlify/functions/connector.mts';
import account from '../netlify/functions/account.mts';
import team from '../netlify/functions/team.mts';
import allegroCallback from '../netlify/functions/allegro-callback.mts';
import ebayCallback from '../netlify/functions/ebay-callback.mts';
import health from '../netlify/functions/health.mts';
import { appOrigin } from '../netlify/lib/app-origin.ts';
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
  if (path === '/api/ebay/callback') return ebayCallback(request);
  return Response.json({ error: 'Not found' }, { status: 404 });
}

listen(httpServer(api, { origin: appOrigin() }), Number(process.env.PORT || 8080));

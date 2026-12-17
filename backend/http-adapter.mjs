import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';

/** @param {(request: Request) => Response | Promise<Response>} handler
 * @param {{origin: string, maxBodyBytes?: number}} options */
export function httpServer(handler, { origin, maxBodyBytes = 16 * 1024 * 1024 }) {
  return createServer(async (req, res) => {
    const operationId = randomUUID();
    const security = {
      'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      'content-security-policy': "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
      'strict-transport-security': 'max-age=31536000', 'x-request-id': operationId,
    };
    try {
      // Never derive trusted OAuth origins from Host or X-Forwarded-* headers.
      const url = new URL(origin);
      const target = req.url || '/';
      if (!target.startsWith('/') || target.startsWith('//')) {
        res.writeHead(400, security); res.end(); return;
      }
      const separator = target.indexOf('?');
      url.pathname = separator < 0 ? target : target.slice(0, separator);
      url.search = separator < 0 ? '' : target.slice(separator);
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (value !== undefined && !['host', 'connection', 'transfer-encoding'].includes(name)) {
          for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
        }
      }
      const chunks = []; let size = 0;
      if (Number(req.headers['content-length'] || 0) > maxBodyBytes) {
        res.writeHead(413, { ...security, connection: 'close' }); res.end(); return;
      }
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBodyBytes) { res.writeHead(413, security); res.end(); return; }
        chunks.push(chunk);
      }
      const method = req.method || 'GET';
      const request = new Request(url, { method, headers,
        ...(!['GET', 'HEAD'].includes(method) && size ? { body: Buffer.concat(chunks) } : {}),
      });
      const response = await handler(request);
      const outgoing = { ...security };
      for (const [key, value] of response.headers) if (key !== 'set-cookie') outgoing[key] = value;
      const cookies = response.headers.getSetCookie();
      if (cookies.length) outgoing['set-cookie'] = cookies;
      res.writeHead(response.status, outgoing);
      if (!response.body || method === 'HEAD') res.end();
      else await pipeline(Readable.fromWeb(response.body), res);
    } catch {
      console.error(JSON.stringify({ event: 'http_request_failed', operationId }));
      if (!res.headersSent) res.writeHead(500, { ...security, 'content-type': 'application/json', 'cache-control': 'no-store' });
      if (!res.destroyed) res.end(JSON.stringify({ error: 'Internal server error', operationId }));
    }
  });
}

export function listen(server, port) {
  server.requestTimeout = 120_000;
  server.headersTimeout = 30_000;
  server.listen(port, '0.0.0.0');
  const stop = () => {
    server.close();
    setTimeout(() => { server.closeAllConnections(); process.exit(0); }, 110_000).unref();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

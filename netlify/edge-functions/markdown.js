import pages from '../generated/markdown.js';
import { wantsMarkdown, variantHeaders } from '../lib/markdown-negotiation.js';

export default async function markdown(request, context) {
  const { pathname } = new URL(request.url);
  if (!['GET', 'HEAD'].includes(request.method) || !Object.hasOwn(pages, pathname)) {
    return context.next();
  }
  if (!wantsMarkdown(request.headers.get('accept') ?? '')) {
    const response = await context.next();
    return new Response(response.body, {
      status: response.status, statusText: response.statusText, headers: variantHeaders(response.headers),
    });
  }
  const headers = variantHeaders({
    'Content-Type': 'text/markdown; charset=utf-8',
    'Content-Language': 'pl',
    'X-Content-Type-Options': 'nosniff',
    'Link': '</docs/>; rel="service-doc"; type="text/html"',
  });
  return new Response(request.method === 'HEAD' ? null : pages[pathname], { headers });
}

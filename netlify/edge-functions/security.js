/** Netlify static headers do not cover function responses; this wraps both. */
export default async function security(request, context) {
  const response = await context.next();
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (new URL(request.url).protocol === 'https:') headers.set('Strict-Transport-Security', 'max-age=31536000');
  // Keep any stricter downstream CSP as a separate policy (intersection).
  const baseline = "frame-ancestors 'none'; base-uri 'none'; object-src 'none'";
  if (!headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', baseline);
  else if (!headers.get('Content-Security-Policy').includes(baseline)) headers.append('Content-Security-Policy', baseline);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

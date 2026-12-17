export function appOrigin() {
  const value = process.env.APP_ORIGIN || 'https://sellnexo.pl';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('APP_ORIGIN must be an HTTPS origin without a path or credentials');
  }
  return url.origin;
}

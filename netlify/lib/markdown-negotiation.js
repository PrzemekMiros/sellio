// Require an explicit text/markdown request; */* alone keeps browser HTML.
export function wantsMarkdown(accept = '') {
  const ranges = accept.toLowerCase().split(',').map(part => {
    const [type, ...parameters] = part.trim().split(';');
    const qParam = parameters.find(parameter => parameter.trim().startsWith('q='));
    const q = qParam ? Number(qParam.trim().slice(2)) : 1;
    return { type: type.trim(), q: Number.isFinite(q) && q >= 0 && q <= 1 ? q : 0 };
  });
  const quality = type => Math.max(...ranges.filter(range => range.type === type).map(range => range.q), -1);
  const markdown = quality('text/markdown');
  if (markdown <= 0) return false;
  const explicitHtml = quality('text/html');
  const html = explicitHtml >= 0 ? explicitHtml : quality('text/*') >= 0 ? quality('text/*') : Math.max(0, quality('*/*'));
  return markdown > html || (markdown === html && explicitHtml < 0);
}

export function variantHeaders(headers) {
  const result = new Headers(headers);
  const vary = result.get('vary');
  if (vary !== '*' && !vary?.split(',').some(value => value.trim().toLowerCase() === 'accept')) {
    result.set('Vary', vary ? `${vary}, Accept` : 'Accept');
  }
  // No shared representation cache until deployed CDN variation is verified.
  result.set('Cache-Control', 'no-store');
  result.set('Netlify-CDN-Cache-Control', 'no-store');
  return result;
}

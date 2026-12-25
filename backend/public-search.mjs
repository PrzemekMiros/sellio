const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ł', 'l');
const words = text => normalize(text).match(/[\p{L}\d]+/gu) ?? [];

// Only the public Markdown export from the sitemap is available to this index.
export function createPublicSearch(markdown, origin) {
  const pages = Object.entries(markdown).map(([path, source]) => {
    const title = source.match(/^# (.+)$/m)?.[1] ?? path;
    const body = source.replace(/^Source:.*$/m, '').replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
      .replace(/[#*_|\x60]+/g, ' ').replace(/\s+/g, ' ').trim();
    return { title, body, url: new URL(path, origin).href, heading: new Set(words(title)), text: normalize(body) };
  });

  return (query, method) => {
    const terms = query && query.length <= 160 ? [...new Set(words(query))] : [];
    const headers = { 'content-type': 'text/markdown; charset=utf-8', 'content-language': 'pl', 'cache-control': 'no-store' };
    if (!terms.length) return new Response(method === 'HEAD' ? null : 'Podaj parametr q (1–160 znaków).', { status: 400, headers });
    const results = [];
    for (const page of pages) {
      let score = 0, start = Infinity;
      for (const term of terms) {
        const index = page.text.indexOf(term);
        if (index < 0) continue;
        score += page.heading.has(term) ? 2 : 1;
        start = Math.min(start, Math.max(0, index - 100));
      }
      if (score) results.push({ page, score, start });
    }
    const matches = results.sort((a, b) => b.score - a.score).slice(0, 5)
      .map(({ page, score, start }) => '## [' + page.title + '](' + page.url + ')\n\nTrafność: ' +
        score + '/' + (2 * terms.length) + '\n\n' + (start ? '…' : '') + page.body.slice(start, start + 440) +
        (page.body.length > start + 440 ? '…' : ''));
    return new Response(method === 'HEAD' ? null : matches.join('\n\n') || 'Brak wyników.', { headers });
  };
}

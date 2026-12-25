import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Each SSR island emits its own extractStyle(cache) block. Preserve first
// occurrence order, as cssinjs does when it moves SSR styles into the head.
export async function extractPanelStyles(html, assets) {
  if (!html.includes('class="auth-pending admin-panel"')) return html;
  const seen = new Set(), paths = new Set(), files = new Map();
  const body = html.replace(/((?:<style data-rc-order="[^"]+"[^>]*>[^<]*<\/style>\s*)+)<style data-ant-cssinjs-cache-path="[^"]*">\.data-ant-cssinjs-cache-path\{content:"([^"]*)";?\}<\/style>/g,
    (_, block, map) => {
      for (const entry of map.split(';')) if (entry) paths.add(entry);
      let css = '';
      for (const [, rules] of block.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
        if (seen.has(rules)) continue;
        seen.add(rules);
        css += rules + '\n';
      }
      if (css) {
        const hash = createHash('sha256').update(css).digest('hex').slice(0, 16);
        files.set('panel-ant.' + hash + '.css', css);
      }
      return '';
    });
  if (!files.size) return html;
  const links = [];
  for (const [file, css] of files) {
    await writeFile(join(assets, file), css);
    links.push('<link rel="stylesheet" data-panel-ant href="/_astro/' + file + '">');
  }
  // cssinjs reads this marker via getComputedStyle in external CSS mode.
  links.push('<style>.data-ant-cssinjs-cache-path{content:"' + [...paths].join(';') + '"}</style>');
  return body.replace(/<meta charset="UTF-8"\s*\/?>/i, charset => charset + links.join(''));
}

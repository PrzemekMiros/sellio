import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

// Lambda can disable require(ESM), even when the local Node version supports it.
// Inline the complete sanitizer graph; never downgrade its security patches.
await build({
  entryPoints: ['src/lib/sanitize-product-html.ts'],
  outfile: 'netlify/generated/product-sanitizer.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
await writeFile('netlify/generated/product-sanitizer.d.ts',
  'export declare const MAX_PRODUCT_HTML_LENGTH: number;\nexport declare function sanitizeProductHtml(value: string): string;\n');

// Exercise the exact server import with synchronous ESM loading disabled.
execFileSync(process.execPath, ['--no-experimental-require-module', '--input-type=module', '-e', `
  import assert from 'node:assert/strict';
  import { sanitizeProductHtml } from './netlify/generated/product-sanitizer.js';
  assert.equal(sanitizeProductHtml('<p onclick="bad()">OK<script>bad()</script></p>'), '<p>OK</p>');
`], { stdio: 'inherit' });
console.log('Function sanitizer bundled and verified with require(ESM) disabled.');

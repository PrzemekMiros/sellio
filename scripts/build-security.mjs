import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { extractPanelStyles } from './lib/panel-styles.mjs';

export function secureHtml(html) {
  if (!/<head(?:\s[^>]*)?>/i.test(html)) {
    // Astro redirect documents use an implicit head; make it explicit before hashing.
    if (!/^<!doctype html>/i.test(html) || !/<body>/i.test(html)) throw new Error('Cannot add CSP without a document head');
    html = html.replace(/^<!doctype html>/i, '$&<html><head>').replace(/<body>/i, '</head><body>') + '</html>';
  }
  const hashes = new Set();
  // Build-owned static HTML only. Hash exact script bytes; never reserialize the document.
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/\bsrc\s*=/i.test(match[1])) continue;
    hashes.add(`'sha256-${createHash('sha256').update(match[2]).digest('base64')}'`);
  }
  const policy = [
    "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-src 'none'",
    `script-src 'self' ${[...hashes].join(' ')}`, "script-src-attr 'none'",
    // Ant CSS-in-JS and React inline layout styles need this exception, not scripts.
    "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
    "img-src 'self' https: data: blob:", "media-src 'self' https: blob:",
    // User-configurable HTTPS connector backends + Supabase; no arbitrary script hosts.
    "connect-src 'self' https: wss:", "worker-src 'self' blob:", "form-action 'self'",
  ].join('; ');
  return html.replace(/<head(?:\s[^>]*)?>/i, head => `${head}<meta http-equiv="Content-Security-Policy" content="${policy}">`);
}

async function buildSecurity(directory) {
  let count = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) count += await buildSecurity(file);
    else if (entry.name.endsWith('.html')) {
      const source = await readFile(file, 'utf8');
      if (/http-equiv=["']content-security-policy["']/i.test(source)) throw new Error(`CSP already present: ${file}`);
      await writeFile(file, secureHtml(await extractPanelStyles(source, resolve('dist/_astro')))); count++;
    }
  }
  return count;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(`CSP applied to ${await buildSecurity(resolve('dist'))} generated HTML documents.`);
}

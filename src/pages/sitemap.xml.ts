import type { APIRoute } from 'astro';
import { guides } from '../lib/guides';

export const prerender = true;

// Static public pages are discovered at build time; dynamic guide URLs use
// the same source as getStaticPaths, so publishing/removing a guide updates both.
const pages = import.meta.glob<string>('./**/*.astro', { query: '?raw', import: 'default', eager: true });
const publicPaths = Object.entries(pages)
  .filter(([file, source]) => !file.includes('[') && !/<meta\b(?=[^>]*\bname=["']robots["'])(?=[^>]*\bcontent=["'][^"']*noindex)[^>]*>/i.test(source))
  .map(([file]) => file.slice(1).replace(/\.astro$/, '').replace(/\/index$/, '') || '/')
  .filter(route => !/^\/(admin|logowanie)(\/|$)/.test(route));

const escapeXml = (value: string) => value.replace(/[<>&"']/g, char => ({
  '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
}[char]!));

export const GET: APIRoute = ({ site }) => {
  if (!site) throw new Error('Sitemap requires the canonical site URL in astro.config.mjs.');
  const paths = [...new Set([...publicPaths, ...guides.map(guide => guide.href)]
    .map(route => route === '/' ? route : `${route.replace(/\/$/, '')}/`))].sort();
  const entries = paths.map(route => `  <url><loc>${escapeXml(new URL(route, site).href)}</loc></url>`);
  // lastmod is deliberately omitted until reliable modification dates are available.
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};

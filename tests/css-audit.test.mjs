import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import postcss from 'postcss';
import { astroStyleBlocks, cssStats, importErrors, localImports } from '../scripts/check-css.mjs';

test('Astro extraction ignores generated HTML strings and self-closing style elements', () => {
  const source = '<style is:inline set:html={styles} /><Fragment set:html={`<style>${styles}</style>`} /><div><style>.a {color:red}</style></div>';
  assert.deepEqual(astroStyleBlocks(source), ['.a {color:red}']);
});

test('local imports retain order and ignore package/remote styles', () => {
  const file = path.resolve('src/styles/entry.css');
  const root = postcss.parse('@import "tailwindcss"; @import "./first.css"; @import url("./second.css") screen; @import url(./third.css); @import "https://example.com/font.css";');
  assert.deepEqual(localImports(root, file), ['first.css', 'second.css', 'third.css'].map(name => path.resolve('src/styles', name)));
});

test('shared dependencies do not count as cycles', () => {
  assert.deepEqual(importErrors(new Map([['a', ['b', 'c']], ['b', ['c']], ['c', []]])), []);
});

test('reports cycles and missing imports', () => {
  const errors = importErrors(new Map([['a', ['b']], ['b', ['a', 'missing']]]));
  assert.equal(errors.length, 2);
  assert.ok(errors.some(error => error.includes('a -> b -> a')));
  assert.ok(errors.some(error => error.includes('b -> missing')));
});

test('duplicate detection respects importance, values and media boundaries', () => {
  const root = postcss.parse('.a {color:red} .a {color:red} .a {color:red!important} @media (max-width:600px) {.a {color:red} .a {color:blue}}');
  assert.deepEqual(cssStats(root), { rules: 5, declarations: 5, important: 1, adjacentDuplicates: 1 });
});

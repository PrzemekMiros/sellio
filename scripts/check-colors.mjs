import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Ant tokens are also assigned through React style objects and generated style tags.
export function runtimeVariableDefinitions(source, filename = 'tokens.tsx') {
  const names = new Set();
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const readDeclarations = text => {
    for (const match of text.matchAll(/(--[\w-]+)\s*:/g)) names.add(match[1]);
  };
  const visit = node => {
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name) && /^--[\w-]+$/.test(node.name.text)) names.add(node.name.text);
    if (ts.isTemplateExpression(node)) {
      readDeclarations(node.head.text);
      node.templateSpans.forEach(span => readDeclarations(span.literal.text));
    } else if (ts.isNoSubstitutionTemplateLiteral(node)) readDeclarations(node.text);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return names;
}

const failures = [];
const definitions = new Set();
const references = [];
async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) { await visit(file); continue; }
    if (/\.tsx?$/.test(file)) {
      for (const name of runtimeVariableDefinitions(await readFile(file, 'utf8'), file)) definitions.add(name);
      continue;
    }
    if (!/\.(css|astro)$/.test(file)) continue;
    const source = await readFile(file, 'utf8');
    const styles = file.endsWith('.css') ? [source] : [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(match => match[1]);
    for (const style of styles) {
      const css = style.replace(/\/\*[\s\S]*?\*\//g, '');
      for (const match of css.matchAll(/(--[\w-]+)\s*:/g)) definitions.add(match[1]);
      for (const match of css.matchAll(/var\((--[\w-]+)\s*\)/g)) references.push({ file, name: match[1] });
      if (file.endsWith('palette.css')) continue;
      if (/#[\da-f]{3,8}\b|\brgba?\(|\bhsla?\(/i.test(css)) failures.push(`${file}: literal color outside palette.css`);
      if (/var\(--var\(/.test(css)) failures.push(`${file}: malformed variable reference`);
      for (const match of css.matchAll(/(--[\w-]+)\s*:\s*var\(\1\)\s*[;}]/g)) failures.push(`${file}: self-referencing ${match[1]}`);
    }
    if (file.endsWith('.astro') && /(?:fill|stroke|color)=["']#|color:\s*['"]#|style=["'][^"']*#[\da-f]{3,8}/i.test(source)) failures.push(`${file}: literal inline color`);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await visit('src');
  for (const {file, name} of references) if (!definitions.has(name)) failures.push(`${file}: undefined ${name}`);
  if (failures.length) { console.error([...new Set(failures)].join('\n')); process.exitCode = 1; }
  else console.log('Colors OK: one palette, no literal CSS colors, missing variables or self references.');
}

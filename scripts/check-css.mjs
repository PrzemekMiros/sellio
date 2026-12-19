import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { parse as parseAstro } from '@astrojs/compiler-rs';

export function astroStyleBlocks(source) {
  const blocks = [];
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'JSXElement' && node.openingElement.name.name === 'style') {
      if (!node.openingElement.selfClosing) blocks.push(node.children.map(child => child.value ?? '').join(''));
      return;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  parseAstro(source).ast.body.forEach(visit);
  return blocks;
}

/** Local CSS imports only. Package imports (e.g. Tailwind) belong to Vite. */
export function localImports(root, filename) {
  const imports = [];
  root.walkAtRules('import', rule => {
    const quoted = rule.params.match(/^(?:url\(\s*)?(["'])(.*?)\1/);
    const unquoted = rule.params.match(/^url\(\s*([^\s)]+)\s*\)/);
    const target = quoted?.[2] ?? unquoted?.[1];
    if (target?.startsWith('.')) {
      imports.push(path.resolve(path.dirname(filename), target.split(/[?#]/)[0]));
    }
  });
  return imports;
}

export function importErrors(graph) {
  const errors = new Set();
  const visited = new Set();
  const active = [];
  function visit(file) {
    const index = active.indexOf(file);
    if (index !== -1) {
      errors.add(`CSS import cycle: ${[...active.slice(index), file].join(' -> ')}`);
      return;
    }
    if (visited.has(file)) return;
    active.push(file);
    for (const dependency of graph.get(file) ?? []) {
      if (!graph.has(dependency)) errors.add(`Missing CSS import: ${file} -> ${dependency}`);
      else visit(dependency);
    }
    active.pop();
    visited.add(file);
  }
  for (const file of graph.keys()) visit(file);
  return [...errors];
}

export function cssStats(root) {
  let rules = 0;
  let declarations = 0;
  let important = 0;
  let adjacentDuplicates = 0;
  root.walkDecls(decl => { declarations++; if (decl.important) important++; });
  root.walkRules(rule => {
    rules++;
    const previous = rule.prev();
    if (previous?.type !== 'rule' || previous.selector !== rule.selector) return;
    const values = node => node.nodes.every(child => child.type === 'decl')
      ? JSON.stringify(node.nodes.map(child => [child.prop, child.value, !!child.important]))
      : null;
    const current = values(rule);
    if (current && current === values(previous)) adjacentDuplicates++;
  });
  return { rules, declarations, important, adjacentDuplicates };
}

function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const filename = path.join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(filename) : /\.(css|astro)$/.test(entry.name) ? [filename] : [];
  });
}

export function auditCss(directory) {
  const graph = new Map();
  const entries = [];
  const errors = [];
  for (const filename of sourceFiles(directory)) {
    const source = fs.readFileSync(filename, 'utf8');
    const standalone = filename.endsWith('.css');
    // Parse actual elements; strings containing generated <style> HTML are not CSS blocks.
    let blocks;
    try { blocks = standalone ? [source] : astroStyleBlocks(source); }
    catch (error) { errors.push(`${filename}: ${error.message}`); continue; }
    for (const [index, css] of blocks.entries()) {
      const label = standalone ? filename : `${filename} (style ${index + 1})`;
      try {
        const root = postcss.parse(css, { from: filename });
        entries.push({ file: label, bytes: Buffer.byteLength(css), ...cssStats(root) });
        const dependencies = localImports(root, filename);
        if (standalone) graph.set(path.resolve(filename), dependencies);
        else for (const dependency of dependencies) {
          if (!fs.existsSync(dependency)) errors.push(`Missing CSS import: ${label} -> ${dependency}`);
        }
      } catch (error) {
        errors.push(`${label}: ${error.reason ?? error.message}`);
      }
    }
  }
  errors.push(...importErrors(graph));
  return { entries, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { entries, errors } = auditCss(path.resolve('src'));
  const total = entries.reduce((sum, entry) => {
    for (const key of ['bytes', 'rules', 'declarations', 'important', 'adjacentDuplicates']) sum[key] += entry[key];
    return sum;
  }, { bytes: 0, rules: 0, declarations: 0, important: 0, adjacentDuplicates: 0 });
  console.log(`CSS: ${entries.length} files/style blocks; ${total.rules} rules; ${total.declarations} declarations; ${total.bytes} bytes.`);
  console.log(`Review hints: ${total.important} !important declarations; ${total.adjacentDuplicates} adjacent duplicate rules. These are not automatically removed.`);
  console.table([...entries].sort((a, b) => b.bytes - a.bytes).slice(0, 10).map(entry => ({ ...entry, file: path.relative(process.cwd(), entry.file) })));
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
}

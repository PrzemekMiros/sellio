/** Shared browser/server conversion to Allegro's restricted HTML grammar. */
const escapeText = (value: string) => value.replace(/&(?!(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function plain(value: string) {
  let list = false;
  const result: string[] = [];
  for (const raw of value.replace(/^\s*```[^\n]*$/gm, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { if (list) { result.push('</ul>'); list = false; } continue; }
    const bullet = /^[-*•]\s+/.test(line);
    if (list && !bullet) { result.push('</ul>'); list = false; }
    if (bullet && !list) { result.push('<ul>'); list = true; }
    const heading = /^(?:#{1,6}\s+|✅)/.test(line) || line.endsWith(':');
    const text = escapeText(line.replace(/^#{1,6}\s+/, '').replace(/^[-*•]\s+/, ''));
    const formatted = heading ? text.replace(/\*\*/g, '') : text.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    result.push(bullet ? `<li>${formatted}</li>` : heading ? `<h2>${formatted}</h2>` : `<p>${formatted}</p>`);
  }
  if (list) result.push('</ul>');
  return result.join('');
}
type Node = { tag: string; children: Array<Node | string> };
export function normalizeAllegroText(input: string): string {
  const source = input.replace(/\r\n?/g, '\n').replace(/^\s*```[^\n]*$/gm, '').trim();
  // Editors and importers sometimes preserve rejected markup as escaped text.
  // Decode just angle brackets for detection so the error points to the stale tag.
  const detectable = source.replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
  const rejectedTable = detectable.match(/<\/?\s*table\b/i);
  if (rejectedTable) throw new Error('Opis nadal zawiera znacznik <table> (także zapisany jako &lt;table&gt;). Usuń całą tabelę z opisu produktu i odśwież produkt przed ponownym wystawieniem.');
  if (!/<\/?[a-z][^>]*>/i.test(source)) return plain(source);
  const root: Node = { tag: 'root', children: [] }, stack = [root];
  const tokens = source.split(/(<!--[\s\S]*?-->|<\/?[a-z][^>]*>)/gi);
  for (const token of tokens) {
    if (!token || token.startsWith('<!--')) continue;
    const match = token.match(/^<(\/)?([a-z][\w-]*)([^>]*)>$/i);
    if (!match) { stack.at(-1)!.children.push(token); continue; }
    const tag = match[2].toLowerCase(), closing = Boolean(match[1]);
    if (!['h1', 'h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'b', 'strong', 'pre', 'code', 'br', 'div', 'span'].includes(tag)) throw new Error(`Usuń nieobsługiwany znacznik <${tag}>. Użyj akapitów, nagłówków lub list.`);
    if (/\bon\w+\s*=|javascript\s*:/i.test(match[3])) throw new Error('Opis zawiera niedozwolone atrybuty HTML.');
    if (tag === 'br') { stack.at(-1)!.children.push('\n'); continue; }
    if (closing) {
      if (stack.length === 1 || stack.at(-1)!.tag !== tag) throw new Error(`Nieprawidłowe zamknięcie </${tag}>. Popraw HTML lub wklej zwykły tekst.`);
      stack.pop();
    } else {
      const node: Node = { tag, children: [] }; stack.at(-1)!.children.push(node); stack.push(node);
      if (stack.length > 50) throw new Error('Opis ma zbyt wiele zagnieżdżonych znaczników.');
    }
  }
  if (stack.length !== 1) throw new Error(`Zamknij znacznik <${stack.at(-1)!.tag}> lub wklej zwykły tekst.`);
  const text = (node: Node | string): string => typeof node === 'string' ? node : node.children.map(text).join('');
  const inline = (node: Node | string): string => {
    if (typeof node === 'string') return escapeText(node);
    const content = node.children.map(inline).join('').replace(/\n+/g, ' ');
    return ['b', 'strong'].includes(node.tag) ? `<b>${content}</b>` : content;
  };
  const blocks = (children: Array<Node | string>): string => {
    let output = '', buffer = '';
    const flush = () => { if (buffer.trim()) output += buffer.split(/\n+/).filter(line => line.trim()).map(line => `<p>${line.trim()}</p>`).join(''); buffer = ''; };
    for (const node of children) {
      if (typeof node === 'string' || ['b', 'strong', 'span', 'code'].includes(node.tag)) { buffer += inline(node); continue; }
      flush();
      if (/^h[1-4]$/.test(node.tag)) output += `<${node.tag === 'h1' ? 'h1' : 'h2'}>${escapeText(text(node))}</${node.tag === 'h1' ? 'h1' : 'h2'}>`;
      else if (node.tag === 'pre') output += plain(text(node));
      else if (['ul', 'ol'].includes(node.tag)) {
        if (node.children.some(child => typeof child === 'string' ? child.trim() : child.tag !== 'li')) throw new Error('Lista może zawierać tylko elementy <li>.');
        output += `<${node.tag}>${node.children.filter((child): child is Node => typeof child !== 'string').map(child => {
          const content = blocks(child.children);
          if (/<(?:h1|h2|ul|ol)>/.test(content)) throw new Error('Element listy może zawierać tekst, akapity i pogrubienie, bez nagłówków i zagnieżdżonych list.');
          return `<li>${content}</li>`;
        }).join('')}</${node.tag}>`;
      } else if (node.tag === 'li') throw new Error('Element <li> musi należeć do listy <ul> lub <ol>.');
      else output += blocks(node.children);
    }
    flush(); return output;
  };
  return blocks(root.children);
}
export function normalizeAllegroDescription(description: any) {
  if (!Array.isArray(description?.sections) || !description.sections.length || description.sections.length > 100) throw new Error('Opis musi zawierać od 1 do 100 sekcji.');
  const result = { sections: description.sections.map((section: any, index: number) => {
    if (!Array.isArray(section?.items) || !section.items.length || section.items.length > 2) throw new Error(`Sekcja ${index + 1} musi zawierać 1–2 elementy.`);
    return { items: section.items.map((item: any) => {
      if (item?.type === 'IMAGE') return { type: 'IMAGE', url: item.url };
      if (item?.type !== 'TEXT' || typeof item.content !== 'string') throw new Error(`Nieprawidłowa treść w sekcji ${index + 1}.`);
      try {
        const content = normalizeAllegroText(item.content);
        if (!content || !content.replace(/<[^>]*>/g, '').trim()) throw new Error('Wpisz treść opisu.');
        return { type: 'TEXT', content };
      } catch (error) { throw new Error(`Sekcja ${index + 1}: ${(error as Error).message}`); }
    }) };
  }) };
  if (new TextEncoder().encode(JSON.stringify(result)).length > 40000) throw new Error('Opis po przygotowaniu przekracza limit 40 000 bajtów. Skróć treść.');
  return result;
}

/** Combines both WooCommerce product text fields before sending content to Allegro. */
export function combineProductDescription(shortDescription: unknown, description: unknown): string {
  return [shortDescription, description]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .join('\n');
}

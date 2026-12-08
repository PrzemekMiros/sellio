/** Read-only Markdown subset; never interpret prompt HTML or load remote media. */
export function renderPromptMarkdown(target: HTMLElement, value: string) {
  target.replaceChildren();
  const inline = (parent: HTMLElement, text: string) => {
    const pattern = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g;
    let start = 0;
    for (const match of text.matchAll(pattern)) {
      parent.append(document.createTextNode(text.slice(start, match.index)));
      const token = match[0], strong = token.startsWith('**') || token.startsWith('__');
      const node = document.createElement(token.startsWith('`') ? 'code' : strong ? 'strong' : 'em');
      node.textContent = token.slice(strong ? 2 : 1, strong ? -2 : -1); parent.append(node);
      start = match.index! + token.length;
    }
    parent.append(document.createTextNode(text.slice(start)));
  };
  let list: HTMLElement | null = null, code: HTMLElement | null = null;
  for (const line of value.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*```/.test(line)) {
      list = null;
      if (code) { code = null; continue; }
      const pre = document.createElement('pre'); code = document.createElement('code'); pre.append(code); target.append(pre); continue;
    }
    if (code) { code.append(document.createTextNode(`${line}\n`)); continue; }
    if (!line.trim()) { list = null; continue; }
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+)$/);
    const item = line.match(/^\s*(?:([-+*])|\d+[.)])\s+(.+)$/);
    if (item) {
      const tag = item[1] ? 'UL' : 'OL';
      if (!list || list.tagName !== tag) { list = document.createElement(tag.toLowerCase()); target.append(list); }
      const li = document.createElement('li'); inline(li, item[2]); list.append(li); continue;
    }
    list = null;
    const node = document.createElement(heading ? `h${Math.min(6, heading[1].length + 2)}` : /^>\s?/.test(line) ? 'blockquote' : 'p');
    inline(node, heading ? heading[2] : line.replace(/^>\s?/, '')); target.append(node);
  }
  if (!value.trim()) target.textContent = 'Brak promptu do podglądu. Wybierz zapisany prompt lub wpisz własny w trybie edycji.';
}

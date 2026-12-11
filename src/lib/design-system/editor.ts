/** Restricted HTML preview; only formatting and HTTP(S) links survive. */
export function sanitizeCatalogHtml(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const allowed = new Set(['P','H2','H3','B','STRONG','I','EM','UL','OL','LI','BR','A']);
  for (const node of Array.from(template.content.querySelectorAll('*')).reverse()) {
    if (['SCRIPT','STYLE','IFRAME','OBJECT','SVG','MATH'].includes(node.tagName)) node.remove();
    else if (!allowed.has(node.tagName)) node.replaceWith(...node.childNodes);
    else {
      const href=node.getAttribute('href') || '';
      for (const attribute of Array.from(node.attributes)) node.removeAttribute(attribute.name);
      if (node.tagName==='A' && /^https?:\/\//i.test(href)) node.setAttribute('href',href);
    }
  }
  return template.innerHTML;
}

export function initCatalogEditor(root: HTMLElement) {
  const editor = root.querySelector<HTMLElement>('[data-ds-editor]')!;
  const visual = editor.querySelector<HTMLElement>('[data-ds-visual]')!;
  const html = editor.querySelector<HTMLTextAreaElement>('[data-ds-html]')!;
  const toolbar = editor.querySelector<HTMLElement>('.ds-editor-toolbar')!;
  const linkPanel=editor.querySelector<HTMLElement>('#ds-editor-link')!;
  const linkToggle=editor.querySelector<HTMLButtonElement>('[data-ds-link-toggle]')!;
  editor.querySelectorAll<HTMLButtonElement>('[data-ds-mode]').forEach(button => button.addEventListener('click', () => {
    const isHtml = button.dataset.dsMode === 'html';
    if (isHtml && !visual.hidden) html.value=sanitizeCatalogHtml(visual.innerHTML);
    if (!isHtml && visual.hidden) visual.innerHTML=sanitizeCatalogHtml(html.value);
    visual.hidden=isHtml; html.hidden=!isHtml; toolbar.hidden=isHtml;
    linkPanel.hidden=true; linkToggle.setAttribute('aria-expanded','false');
    editor.querySelectorAll<HTMLElement>('[data-ds-mode]').forEach(mode => mode.setAttribute('aria-pressed',String(mode===button)));
  }));
  // Match the native rich-editor formatting approach used in the product editor.
  let selection: Range | null = null;
  const rememberSelection = () => {
    const current=window.getSelection();
    if (current?.rangeCount && visual.contains(current.anchorNode)) selection=current.getRangeAt(0).cloneRange();
  };
  visual.addEventListener('keyup',rememberSelection);
  visual.addEventListener('mouseup',rememberSelection);
  toolbar.querySelectorAll<HTMLButtonElement>('[data-ds-block],[data-ds-command]').forEach(button => button.addEventListener('click', () => {
    visual.focus();
    if (selection && visual.contains(selection.commonAncestorContainer)) {
      const current=window.getSelection(); current?.removeAllRanges(); current?.addRange(selection);
    }
    document.execCommand(button.dataset.dsBlock ? 'formatBlock' : button.dataset.dsCommand!,false,button.dataset.dsBlock);
    rememberSelection();
  }));
  visual.addEventListener('paste', event => {
    event.preventDefault();
    document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') || '');
  });
  visual.addEventListener('drop', event => event.preventDefault());
  const linkUrl=editor.querySelector<HTMLInputElement>('[data-ds-link-url]')!;
  const linkError=editor.querySelector<HTMLElement>('[data-ds-link-error]')!;
  linkToggle.addEventListener('click',() => {
    linkPanel.hidden=!linkPanel.hidden; linkToggle.setAttribute('aria-expanded',String(!linkPanel.hidden));
    if (!linkPanel.hidden) linkUrl.focus();
  });
  editor.querySelector('[data-ds-insert-link]')!.addEventListener('click',() => {
    if (!/^https?:\/\//i.test(linkUrl.value) || !linkUrl.checkValidity()) { linkError.textContent='Wpisz poprawny adres zaczynający się od https:// lub http://.'; return; }
    const link=document.createElement('a'); link.href=linkUrl.value;
    if (selection && visual.contains(selection.commonAncestorContainer)) {
      link.textContent=selection.toString() || linkUrl.value; selection.deleteContents(); selection.insertNode(link);
    } else { link.textContent=linkUrl.value; visual.append(link); }
    linkError.textContent=''; linkPanel.hidden=true; linkToggle.setAttribute('aria-expanded','false'); selection=null; visual.focus();
  });
  const prompt = root.querySelector<HTMLTextAreaElement>('[data-ds-prompt]')!;
  const updateCount = () => { root.querySelector('[data-ds-prompt-count]')!.textContent=`${prompt.value.length} / 20 000 znaków`; };
  prompt.addEventListener('input',updateCount); updateCount();
  const list=root.querySelector<HTMLElement>('[data-ds-template-sections]')!;
  root.querySelectorAll<HTMLElement>('[data-ds-add-section]').forEach(button => button.addEventListener('click', () => {
    const row=document.createElement('div'); row.className='flex items-center justify-between rounded border border-[var(--border)] px-3 py-2 text-[.8rem]';
    const label=document.createElement('span'); label.textContent=button.dataset.dsAddSection!;
    const remove=document.createElement('button'); remove.type='button'; remove.textContent='×'; remove.dataset.dsRemoveSection=''; remove.setAttribute('aria-label',`Usuń sekcję ${label.textContent}`);
    row.append(label,remove); list.append(row);
  }));
  list.addEventListener('click', event => {
    const button=(event.target as Element).closest('[data-ds-remove-section]');
    if (button) { button.parentElement?.remove(); root.querySelector<HTMLButtonElement>('[data-ds-add-section]')?.focus(); }
  });
}

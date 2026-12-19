import { useEffect, useRef, useState } from 'react';
import AdminAntProvider from '../ui/AdminAntProvider';
import { Button, Checkbox, Collapse, ConfigProvider, Form, Input, Select, Space, Tabs, Tag, Typography, theme } from 'antd';
import { ArrowLeftOutlined, ArrowRightOutlined, CloseOutlined, BoldOutlined, ItalicOutlined, UnderlineOutlined, ClearOutlined, UnorderedListOutlined, OrderedListOutlined, AlignLeftOutlined, LinkOutlined, TableOutlined, PictureOutlined, CodeOutlined } from '@ant-design/icons';
import { authenticatedFetch } from '../../lib/auth';
import { sanitizeProductHtml } from '../../lib/sanitize-product-html';
import { templateForProduct, type AllegroTemplate } from '../../lib/allegro-templates';

const tabs = [
  ['product', 'Produkt'],
  ['sales', 'Sprzedaż i magazyn'],
  ['information', 'Informacje'],
  ['media', 'Media'],
  ['variants', 'Warianty'],
  ['relations', 'Relacje'],
] as const;

const textField = (name: string, props: Record<string, unknown> = {}) => <Input name={name} {...props} />;
const readOnlyField = (name: string, placeholder?: string) => <Input name={name} readOnly placeholder={placeholder} />;

function additionalDescriptionIndexes(template: AllegroTemplate | undefined) {
  if (!template) return [];
  const indexes = new Set<number>();
  for (const section of template.sections) {
    const source = `${section.heading}\n${section.content}`;
    for (const match of source.matchAll(/\[opis_dodatkowy_([1-4])\]/gi)) indexes.add(Number(match[1]));
  }
  return [...indexes].sort((a, b) => a - b);
}

const richEditorSelections = new WeakMap<HTMLElement, Range>();

function rememberRichEditorSelection(container: HTMLElement) {
  const visual = container.querySelector<HTMLElement>('[data-editor-visual]');
  const selection = window.getSelection();
  if (!visual || !selection?.rangeCount || !selection.anchorNode || !visual.contains(selection.anchorNode)) return;
  richEditorSelections.set(container, selection.getRangeAt(0).cloneRange());
}

function restoreRichEditorSelection(container: HTMLElement) {
  const range = richEditorSelections.get(container);
  if (!range) return;
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function ensureRichEditorParagraph(visual: HTMLElement) {
  const children = Array.from(visual.children);
  const hasSemanticBlock = children.some(element => /^(P|H[1-6]|BLOCKQUOTE|UL|OL|TABLE|PRE)$/.test(element.tagName));
  if (hasSemanticBlock || !visual.textContent?.trim()) return;
  const browserBlocks = children.filter(element => element.tagName === 'DIV');
  if (browserBlocks.length) {
    browserBlocks.forEach(block => { const paragraph = document.createElement('p'); while (block.firstChild) paragraph.append(block.firstChild); block.replaceWith(paragraph); });
    return;
  }
  const paragraph = document.createElement('p');
  while (visual.firstChild) paragraph.append(visual.firstChild);
  visual.append(paragraph);
  const range = document.createRange();
  range.selectNodeContents(paragraph);
  range.collapse(false);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function Field({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return <Form.Item label={label} className={className}>{children}</Form.Item>;
}

function SuffixField({ name, suffix, type = 'text', readOnly = false, ...props }: { name: string; suffix: string; type?: string; readOnly?: boolean; [key: string]: unknown }) {
  return <Input name={name} type={type} readOnly={readOnly} addonAfter={<span data-editor-currency={suffix === 'PLN' ? true : undefined}>{suffix}</span>} {...props} />;
}

function syncRichEditorValue(container: HTMLElement) {
  const visual = container.querySelector<HTMLElement>('[data-editor-visual]');
  const html = container.querySelector<HTMLTextAreaElement>('[data-editor-html]');
  if (!visual || !html) return;
  html.value = visual.innerHTML;
  html.dispatchEvent(new Event('input', { bubbles: true }));
}

function unwrapElement(element: Element) {
  const parent = element.parentNode;
  if (!parent) return;
  while (element.firstChild) parent.insertBefore(element.firstChild, element);
  parent.removeChild(element);
}

function removeSelectedStrong(container: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return false;
  const range = selection.getRangeAt(0);
  const visual = container.querySelector<HTMLElement>('[data-editor-visual]');
  const common = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
    ? range.commonAncestorContainer as Element
    : range.commonAncestorContainer.parentElement;
  const strong = common?.closest('strong, b');
  if (!visual || !strong || !visual.contains(strong) || range.toString() !== strong.textContent) return false;
  unwrapElement(strong);
  return true;
}

function normalizeBoldMarkup(visual: HTMLElement) {
  visual.querySelectorAll<HTMLElement>('b, span[style*="font-weight"]').forEach(element => {
    const isBold = element.tagName === 'B' || /^(bold|[5-9]00)$/i.test(element.style.fontWeight);
    if (isBold) {
      const strong = document.createElement('strong');
      while (element.firstChild) strong.append(element.firstChild);
      element.replaceWith(strong);
      return;
    }
    if (element.tagName === 'SPAN') {
      element.style.removeProperty('font-weight');
      if (!element.getAttribute('style')) unwrapElement(element);
    }
  });
}

type RichFormatState = { block: string; bold: boolean; italic: boolean; underline: boolean };

function readRichFormatState(container: HTMLElement): RichFormatState {
  const visual = container.querySelector<HTMLElement>('[data-editor-visual]');
  const selection = window.getSelection();
  const node = selection?.anchorNode;
  const element = node?.nodeType === Node.ELEMENT_NODE ? node as Element : node?.parentElement;
  const block = element?.closest('p,h1,h2,h3,blockquote')?.tagName.toLowerCase() || '';
  if (!visual || !node || !visual.contains(node)) return { block, bold: false, italic: false, underline: false };
  return {
    block,
    bold: Boolean(element?.closest('strong,b')),
    italic: document.queryCommandState('italic'),
    underline: document.queryCommandState('underline'),
  };
}

function runRichEditorCommand(event: React.MouseEvent<HTMLElement>, command: string, value?: string, onFormatChange?: () => void) {
  const container = event.currentTarget.closest<HTMLElement>('.rich-description-editor');
  const visual = container?.querySelector<HTMLElement>('[data-editor-visual]');
  if (!container || !visual) return;
  const resolvedValue = command === 'createLink' ? window.prompt('Wpisz adres linku (https://…)') || undefined : value;
  if (command === 'createLink' && !resolvedValue) return;
  if (command === 'createLink' || command === 'insertImage') {
    try {
      const url = new URL(resolvedValue || '');
      if (!['https:', 'http:', ...(command === 'createLink' ? ['mailto:'] : [])].includes(url.protocol)) return;
    } catch { return; }
  }
  visual.focus();
  restoreRichEditorSelection(container);
  if (command === 'bold' && removeSelectedStrong(container)) {
    syncRichEditorValue(container);
    onFormatChange?.();
    return;
  }
  if (command === 'bold') document.execCommand('styleWithCSS', false, 'false');
  document.execCommand(command, false, resolvedValue);
  if (command === 'bold') normalizeBoldMarkup(visual);
  syncRichEditorValue(container);
  onFormatChange?.();
}

function insertRichEditorHtml(event: React.MouseEvent<HTMLElement>, html: string) {
  const container = event.currentTarget.closest<HTMLElement>('.rich-description-editor');
  const visual = container?.querySelector<HTMLElement>('[data-editor-visual]');
  if (!container || !visual) return;
  visual.focus();
  restoreRichEditorSelection(container);
  document.execCommand('insertHTML', false, sanitizeProductHtml(html));
  syncRichEditorValue(container);
}

function escapeCodeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function highlightHtml(value: string) {
  const escaped = escapeCodeHtml(value);
  return escaped.replace(/(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?[A-Za-z][\s\S]*?&gt;)/g, token => {
    if (token.startsWith('&lt;!--')) return `<span class="code-token-comment">${token}</span>`;
    return token.replace(/(&lt;\/?)([A-Za-z][\w:-]*)([\s\S]*?)(\/?&gt;)$/, (_match, bracket, tag, attributes, close) => {
      const highlightedAttributes = attributes.replace(/([A-Za-z_:][\w:.-]*)(=)(&quot;[\s\S]*?&quot;|'[\s\S]*?')/g, '<span class="code-token-attribute">$1</span><span class="code-token-operator">$2</span><span class="code-token-string">$3</span>');
      return `<span class="code-token-bracket">${bracket}</span><span class="code-token-tag">${tag}</span>${highlightedAttributes}<span class="code-token-bracket">${close}</span>`;
    });
  }).replace(/(&amp;[A-Za-z0-9#]+;)/g, '<span class="code-token-entity">$1</span>');
}

const beautifyBlockTags = new Set(['address', 'article', 'aside', 'blockquote', 'div', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul']);

function beautifyHtml(value: string) {
  const tokens = value.replace(/\r\n?/g, '\n').match(/<!--[\s\S]*?-->|<\/?[A-Za-z][^>]*>|[^<]+/g) || [];
  const lines: string[] = [];
  let current = '';
  let currentIndent = 0;
  let depth = 0;
  const flush = () => {
    if (current.trim()) lines.push(`${'  '.repeat(currentIndent)}${current.trim()}`);
    current = '';
  };
  const start = (token: string) => { current = token.trim(); currentIndent = depth; };

  tokens.forEach(token => {
    if (token.startsWith('<!--')) {
      flush();
      lines.push(`${'  '.repeat(depth)}${token.trim()}`);
      return;
    }
    if (!token.startsWith('<')) {
      const text = token.replace(/\s+/g, ' ');
      if (text.trim()) current += `${current && /\s$/.test(text) ? '' : current && !/\s$/.test(current) ? ' ' : ''}${text.trim()}`;
      return;
    }
    const tagName = token.match(/^<\/?\s*([A-Za-z][\w:-]*)/)?.[1]?.toLowerCase();
    const isClosing = /^<\//.test(token);
    const isBlock = Boolean(tagName && beautifyBlockTags.has(tagName));
    const isSelfClosing = /\/\s*>$/.test(token) || Boolean(tagName && ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'].includes(tagName));
    if (!isBlock) {
      if (!current) currentIndent = depth;
      current += token.trim();
      return;
    }
    if (isClosing) {
      depth = Math.max(0, depth - 1);
      if (current.trim()) { current += token.trim(); flush(); }
      else lines.push(`${'  '.repeat(depth)}${token.trim()}`);
      return;
    }
    flush();
    start(token);
    if (isSelfClosing) flush();
    else depth += 1;
  });
  flush();
  return lines.join('\n');
}

function cleanHtml(value: string) {
  const cleaned = value
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(?:script|style|head|meta|link|xml)\b[\s\S]*?<\/(?:script|style|head|meta|link|xml)\s*>/gi, '')
    .replace(/<(?:script|style|head|meta|link|xml)\b[^>]*\/?>/gi, '')
    .replace(/<\/?(?:o|w|m):[A-Za-z][^>]*>/gi, '')
    .replace(/\s+(?:class|style|id|lang|dir|align|width|height|border|cellpadding|cellspacing|valign|xmlns(?::[\w-]+)?|(?:data|aria)-[\w:-]+|on[\w-]+)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/<span\b[^>]*>/gi, '')
    .replace(/<\/span>/gi, '')
    .replace(/<\/?b\b/gi, match => match.startsWith('</') ? '</strong' : '<strong')
    .replace(/&nbsp;|\u00a0/gi, ' ')
    .replace(/<p>\s*<\/p>/gi, '')
    .replace(/<(?:font|center|small|big)\b[^>]*>/gi, '')
    .replace(/<\/(?:font|center|small|big)>/gi, '')
    .replace(/>\s+</g, '><')
    .trim();
  return beautifyHtml(cleaned);
}

function RichEditor({ name, label, large = false, initialProduct }: { name: string; label: string; large?: boolean; initialProduct?: Record<string, any> }) {
  const { token } = theme.useToken();
  const containerRef = useRef<HTMLDivElement>(null);
  const codeGutterRef = useRef<HTMLDivElement>(null);
  const codeHighlightRef = useRef<HTMLPreElement>(null);
  const [editorMode, setEditorMode] = useState<'visual' | 'html'>('visual');
  const [htmlLineCount, setHtmlLineCount] = useState(1);
  const [htmlSource, setHtmlSource] = useState('');
  const [formatState, setFormatState] = useState<RichFormatState>({ block: '', bold: false, italic: false, underline: false });
  const refreshFormatState = () => { if (containerRef.current && editorMode === 'visual') setFormatState(readRichFormatState(containerRef.current)); };
  useEffect(() => {
    const container = containerRef.current;
    const visual = container?.querySelector<HTMLElement>('[data-editor-visual]');
    if (!container || !visual) return;
    const paste = (event: ClipboardEvent) => {
      event.preventDefault();
      const html = event.clipboardData?.getData('text/html');
      if (html) document.execCommand('insertHTML', false, sanitizeProductHtml(html));
      else document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') || '');
      syncRichEditorValue(container);
    };
    // Drop HTML must not bypass the paste/HTML-mode boundary. Images use Media upload.
    const drop = (event: DragEvent) => event.preventDefault();
    visual.addEventListener('paste', paste); visual.addEventListener('drop', drop);
    return () => { visual.removeEventListener('paste', paste); visual.removeEventListener('drop', drop); };
  }, []);
  useEffect(() => {
    if (!initialProduct) return;
    const value = String(initialProduct[name] || '');
    const visual = containerRef.current?.querySelector<HTMLElement>('[data-editor-visual]');
    if (visual) visual.innerHTML = sanitizeProductHtml(value);
    setHtmlSource(value);
    setHtmlLineCount(Math.max(1, value.split('\n').length));
    requestAnimationFrame(refreshFormatState);
  }, [initialProduct, name]);
  useEffect(() => {
    const container = containerRef.current;
    const input = container?.querySelector<HTMLTextAreaElement>('[data-editor-html]');
    if (!container || !input || editorMode !== 'html') return;
    const resize = () => {
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    };
    resize();
    let width = container.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== container.clientWidth) { width = container.clientWidth; resize(); }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [htmlSource, editorMode]);
  const updateHtmlLineCount = (value: string) => setHtmlLineCount(Math.max(1, value.split('\n').length));
  useEffect(() => {
    const hydrate = () => {
      const html = containerRef.current?.querySelector<HTMLTextAreaElement>('[data-editor-html]');
      if (!html) return;
      const value = html.value;
      setHtmlSource(value);
      updateHtmlLineCount(value);
    };
    window.addEventListener('product-editor:hydrate-rich-editors', hydrate);
    return () => window.removeEventListener('product-editor:hydrate-rich-editors', hydrate);
  }, []);
  const setMode = (event: React.MouseEvent<HTMLElement>, mode: 'visual' | 'html') => {
    const container = event.currentTarget.closest<HTMLElement>('.rich-description-editor');
    const visual = container?.querySelector<HTMLElement>('[data-editor-visual]');
    const html = container?.querySelector<HTMLTextAreaElement>('[data-editor-html]');
    if (!container || !visual || !html) return;
    if (mode === 'html') {
      html.value = visual.innerHTML;
      html.dataset.editorRestoreValue = html.value;
      updateHtmlLineCount(html.value);
      setHtmlSource(html.value);
    }
    else { visual.innerHTML = sanitizeProductHtml(html.value); ensureRichEditorParagraph(visual); html.value = visual.innerHTML; requestAnimationFrame(refreshFormatState); }
    setEditorMode(mode);
  };
  const applyBeautify = () => {
    const formatted = cleanHtml(htmlSource);
    setHtmlSource(formatted);
    updateHtmlLineCount(formatted);
    const html = containerRef.current?.querySelector<HTMLTextAreaElement>('[data-editor-html]');
    if (html) { html.value = formatted; html.dispatchEvent(new Event('input', { bubbles: true })); }
  };
  return <div ref={containerRef} className="rich-description-editor" data-rich-editor={name} data-react-rich-editor>
    <div className="rich-editor-heading flex [align-items:flex-end] justify-between gap-[18px] mb-2 [@media(max-width:640px)]:items-start [@media(max-width:640px)]:flex-col">
      <Typography.Text strong>{label}</Typography.Text>
    </div>
    <Space wrap className="product-copy-toolbar [position:sticky] top-[calc(-1_*_var(--editor-content-padding,_0px))] [z-index:2]" style={{ display: 'flex', padding: token.paddingXS, gap: token.marginXXS, border: `${token.lineWidth}px ${token.lineType} ${token.colorBorder}`, borderBottom: 0, borderRadius: `${token.borderRadius}px ${token.borderRadius}px 0 0`, background: token.colorBgElevated }} role="toolbar" aria-label={`Formatowanie ${label.toLowerCase()}`} onMouseDown={() => { if (containerRef.current) rememberRichEditorSelection(containerRef.current); }}>
      <Space className="product-editor-mode-controls" role="group" aria-label={`Tryb edycji ${label.toLowerCase()}`}>
        <Button type="text" className={editorMode === 'visual' ? 'is-active' : undefined} data-editor-mode="visual" onClick={event => setMode(event, 'visual')}>Wizualny</Button>
        <Button type="text" className={editorMode === 'html' ? 'is-active' : undefined} data-editor-mode="html" onClick={event => setMode(event, 'html')}>HTML</Button>
        {editorMode === 'html' && <Button type="text" aria-label="Oczyść HTML" title="Usuń formatowanie Worda i uporządkuj HTML" onClick={applyBeautify}>Oczyść HTML</Button>}
      </Space>
      <span className="product-editor-toolbar-divider" aria-hidden="true" />
      <Button hidden={editorMode === 'html'} type="text" onClick={event => setMode(event, 'html')} aria-label="Edytuj kod HTML" title="Kod HTML" icon={<CodeOutlined />} />
      <Space hidden={editorMode === 'html'} wrap size={token.marginXXS} role="group" aria-label="Format tekstu">
        <Button type="text" className={formatState.block === 'p' ? 'is-active' : undefined} aria-pressed={formatState.block === 'p'} aria-label="Akapit P" title="Akapit" onClick={event => runRichEditorCommand(event, 'formatBlock', 'p', refreshFormatState)}>P</Button>
        <Button type="text" className={formatState.block === 'h2' ? 'is-active' : undefined} aria-pressed={formatState.block === 'h2'} aria-label="Nagłówek H2" title="Nagłówek H2" onClick={event => runRichEditorCommand(event, 'formatBlock', 'h2', refreshFormatState)}>H2</Button>
        <Button type="text" className={formatState.block === 'h3' ? 'is-active' : undefined} aria-pressed={formatState.block === 'h3'} aria-label="Nagłówek H3" title="Nagłówek H3" onClick={event => runRichEditorCommand(event, 'formatBlock', 'h3', refreshFormatState)}>H3</Button>
        <Button type="text" className={formatState.block === 'blockquote' ? 'is-active' : undefined} aria-pressed={formatState.block === 'blockquote'} aria-label="Cytat" title="Cytat" onClick={event => runRichEditorCommand(event, 'formatBlock', 'blockquote', refreshFormatState)}>Cytat</Button>
      </Space>
      <Button hidden={editorMode === 'html'} type="text" className={formatState.bold ? 'is-active' : undefined} aria-pressed={formatState.bold} onClick={event => runRichEditorCommand(event, 'bold', undefined, refreshFormatState)} aria-label="Pogrubienie" title="Pogrubienie" icon={<BoldOutlined />} />
      <Button hidden={editorMode === 'html'} type="text" className={formatState.italic ? 'is-active' : undefined} aria-pressed={formatState.italic} onClick={event => runRichEditorCommand(event, 'italic', undefined, refreshFormatState)} aria-label="Kursywa" title="Kursywa" icon={<ItalicOutlined />} />
      <Button hidden={editorMode === 'html'} type="text" className={formatState.underline ? 'is-active' : undefined} aria-pressed={formatState.underline} onClick={event => runRichEditorCommand(event, 'underline', undefined, refreshFormatState)} aria-label="Podkreślenie" title="Podkreślenie" icon={<UnderlineOutlined />} />
      <Button hidden={editorMode === 'html'} type="text" onClick={event => runRichEditorCommand(event, 'removeFormat')} aria-label="Wyczyść formatowanie" title="Wyczyść formatowanie" icon={<ClearOutlined />} />
      <Space hidden={editorMode === 'html'} wrap size={token.marginXXS}>
        <Button type="text" onClick={event => runRichEditorCommand(event, 'insertUnorderedList')} aria-label="Lista punktowana" title="Lista punktowana" icon={<UnorderedListOutlined />} />
        <Button type="text" onClick={event => runRichEditorCommand(event, 'insertOrderedList')} aria-label="Lista numerowana" title="Lista numerowana" icon={<OrderedListOutlined />} />
        <Button type="text" onClick={event => runRichEditorCommand(event, 'justifyLeft')} aria-label="Wyrównaj do lewej" title="Wyrównaj tekst" icon={<AlignLeftOutlined />} />
      </Space>
      <Button hidden={editorMode === 'html'} type="text" onClick={event => runRichEditorCommand(event, 'createLink')} aria-label="Dodaj link" title="Dodaj link" icon={<LinkOutlined />} />
      <Button hidden={editorMode === 'html'} type="text" onClick={event => insertRichEditorHtml(event, '<table><tbody><tr><td>Komórka</td><td>Komórka</td></tr></tbody></table>')} aria-label="Wstaw tabelę" title="Wstaw tabelę" icon={<TableOutlined />} />
      <Button hidden={editorMode === 'html'} type="text" onClick={event => runRichEditorCommand(event, 'insertImage', window.prompt('Wpisz adres obrazu (https://…)') || undefined)} aria-label="Wstaw obraz" title="Wstaw obraz" icon={<PictureOutlined />} />
    </Space>
    <div hidden={editorMode === 'html'} className={`rich-editor-visual${large ? ' rich-editor-visual-large' : ''}`} contentEditable role="textbox" aria-multiline="true" aria-label={`${label} - edytor wizualny`} data-editor-visual onInput={() => { const container = containerRef.current; const visual = container?.querySelector<HTMLElement>('[data-editor-visual]'); if (container && visual) syncRichEditorValue(container); refreshFormatState(); }} onMouseUp={() => { if (containerRef.current) { rememberRichEditorSelection(containerRef.current); refreshFormatState(); } }} onKeyUp={() => { if (containerRef.current) { rememberRichEditorSelection(containerRef.current); refreshFormatState(); } }} onSelect={refreshFormatState} />
    <div hidden={editorMode === 'visual'} className="rich-editor-code-shell grid grid-cols-[48px_minmax(0,_1fr)] min-h-[260px] overflow-hidden" aria-label={`${label} - uproszczony edytor HTML`}>
      <div ref={codeGutterRef} className="rich-editor-code-gutter overflow-hidden p-[16px_10px_16px_0]" aria-hidden="true">{Array.from({ length: htmlLineCount }, (_, index) => <span key={index}>{index + 1}</span>)}</div>
      <div className="rich-editor-code-content relative w-full min-w-0 min-h-[260px] h-full overflow-hidden">
        <pre ref={codeHighlightRef} className="rich-editor-code-highlight absolute [inset:0] [z-index:0] min-w-[100%] min-h-[260px] m-0 p-4 overflow-hidden" aria-hidden="true" dangerouslySetInnerHTML={{ __html: highlightHtml(htmlSource) }} />
        <textarea name={name} rows={1} aria-label={`${label} - kod HTML`} data-editor-html className="ant-input rich-editor-code" spellCheck={false} autoComplete="off" wrap="soft" value={htmlSource}
        onInput={event => { updateHtmlLineCount(event.currentTarget.value); setHtmlSource(event.currentTarget.value); }}
        onChange={event => { updateHtmlLineCount(event.currentTarget.value); setHtmlSource(event.currentTarget.value); }}
        onScroll={event => { if (codeGutterRef.current) codeGutterRef.current.scrollTop = event.currentTarget.scrollTop; if (codeHighlightRef.current) { codeHighlightRef.current.scrollTop = event.currentTarget.scrollTop; codeHighlightRef.current.scrollLeft = event.currentTarget.scrollLeft; } }}
        onKeyDown={event => {
          if (event.key !== 'Tab') return;
          event.preventDefault();
          const target = event.currentTarget;
          const start = target.selectionStart;
          const end = target.selectionEnd;
          target.value = `${target.value.slice(0, start)}  ${target.value.slice(end)}`;
          target.selectionStart = target.selectionEnd = start + 2;
          target.dispatchEvent(new Event('input', { bubbles: true }));
        }} />
      </div>
    </div>
  </div>;
}

export default function ProductEditorBody() {
  return <AdminAntProvider><ProductEditorTheme /></AdminAntProvider>;
}

function ProductEditorTheme() {
  const { token } = theme.useToken();
  const fieldBackground = 'var(--control-background)';
  return <ConfigProvider componentSize="middle" theme={{
    token: { controlHeight: 40, fontSize: 14 },
  }}>
    <style>{`
      .product-editor-ant-modal .ant-modal-content,
      .product-editor-ant-host .product-editor,
      .product-editor-ant-host .product-editor-form,
      .product-editor-ant-host .product-editor-content,
      .product-editor-ant-host .ant-tabs { background: ${token.colorBgContainer}; }
      .product-editor-ant-host .rich-editor-visual,
      .product-editor-ant-host .rich-editor-code-highlight { background: ${fieldBackground}; }
    `}</style>
    <ProductEditorContent />
  </ConfigProvider>;
}

function ProductEditorContent() {
  const { token } = theme.useToken();
  const [activeTab, setActiveTab] = useState('product');
  const [shipping, setShipping] = useState(true);
  const [templates, setTemplates] = useState<AllegroTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateProduct, setTemplateProduct] = useState<Record<string, any>>();
  const selectedTemplate = templates.find(template => template.id === selectedTemplateId);
  const additionalDescriptions = additionalDescriptionIndexes(selectedTemplate);

  useEffect(() => {
    let cancelled = false;
    setTemplatesLoading(true);
    authenticatedFetch('/v1/admin/allegro/templates')
      .then(async response => {
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data?.templates)) throw new Error('Nie udało się pobrać szablonów oferty.');
        if (!cancelled) setTemplates(data.templates.filter((template: AllegroTemplate) => template.status === 'active'));
      })
      .catch(() => { if (!cancelled) setTemplates([]); })
      .finally(() => { if (!cancelled) setTemplatesLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!templates.length) {
      setSelectedTemplateId('');
      return;
    }
    // Keep an explicit saved choice, even if it is unavailable; never silently replace it.
    const savedId = String(templateProduct?.allegro_template_id || '').trim();
    setSelectedTemplateId(savedId || templateForProduct(templates, templateProduct, templateProduct?.__sellioConnection?.store_id)?.id || '');
  }, [templates, templateProduct]);

  useEffect(() => {
    const open = (event: Event) => {
      setTemplateProduct((event as CustomEvent<Record<string, any>>).detail);
    };
    window.addEventListener('product-editor:open', open);
    return () => window.removeEventListener('product-editor:open', open);
  }, []);


  useEffect(() => {
    const syncTab = (event: Event) => setActiveTab((event as CustomEvent<string>).detail);
    window.addEventListener('product-editor:tab', syncTab);
    return () => window.removeEventListener('product-editor:tab', syncTab);
  }, []);
  const [statusValue, setStatusValue] = useState('publish');
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-product-editor]');
    const legacyForm = root?.querySelector<HTMLFormElement>('form[data-legacy-editor]');
    const antForm = root?.querySelector<HTMLFormElement>('form.product-editor-form');
    if (!root || !antForm) return;
    window.dispatchEvent(new Event('product-editor:ready'));
    if (!legacyForm) {
      const hydrate = () => {
        setShipping(antForm.querySelector<HTMLInputElement>('[data-shipping-field]')?.checked ?? true);
        const status = antForm.elements.namedItem('status') as HTMLInputElement | null;
        setStatusValue(status?.value || 'publish');
        antForm.querySelectorAll<HTMLElement>('.rich-description-editor').forEach(container => {
          const visual = container.querySelector<HTMLElement>('[data-editor-visual]');
          const html = container.querySelector<HTMLTextAreaElement>('[data-editor-html]');
          if (visual && html) { visual.innerHTML = sanitizeProductHtml(html.value); ensureRichEditorParagraph(visual); html.value = visual.innerHTML; }
        });
        window.dispatchEvent(new Event('product-editor:hydrate-rich-editors'));
      };
      const onOpen = () => requestAnimationFrame(() => { hydrate(); requestAnimationFrame(hydrate); });
      window.addEventListener('product-editor:open', onOpen);
      window.addEventListener('product-editor:sync-from-legacy', hydrate);
      requestAnimationFrame(hydrate);
      return () => { window.removeEventListener('product-editor:open', onOpen); window.removeEventListener('product-editor:sync-from-legacy', hydrate); };
    }
    const copy = (from: HTMLFormElement, to: HTMLFormElement, notify = false) => {
      const changed: Array<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> = [];
      Array.from(from.elements).forEach(element => {
        const field = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        if (!field.name) return;
        const target = to.elements.namedItem(field.name) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
        if (!target) return;
        if (field instanceof HTMLInputElement && field.type === 'checkbox' && target instanceof HTMLInputElement) {
          if (target.checked !== field.checked) { target.checked = field.checked; changed.push(target); }
          return;
        }
        if (target.value === field.value) return;
        const prototype = target instanceof HTMLSelectElement ? HTMLSelectElement.prototype : target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const valueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
        if (valueSetter) valueSetter.call(target, field.value);
        else target.value = field.value;
        changed.push(target);
      });
      if (notify) changed.forEach(target => target.dispatchEvent(new Event('input', { bubbles: true })));
    };
    const rememberAntValues = () => {
      Array.from(antForm.elements).forEach(element => {
        const field = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        if (field.name && 'value' in field) field.dataset.editorRestoreValue = field.value;
      });
    };
    const syncPanels = () => {
      const oldPanels = Array.from(root.querySelectorAll<HTMLElement>('form[data-legacy-editor] [data-editor-panel]'));
      const newPanels = Array.from(antForm.querySelectorAll<HTMLElement>('[data-editor-panel]'));
      oldPanels.forEach(oldPanel => {
        const id = oldPanel.dataset.editorPanel;
        const panel = newPanels.find(item => item.dataset.editorPanel === id);
        if (panel) panel.hidden = oldPanel.hidden;
      });
      const oldTabs = Array.from(root.querySelectorAll<HTMLButtonElement>('div[data-legacy-editor] [data-editor-tab]'));
      const newTabs = Array.from(root.querySelectorAll<HTMLButtonElement>('.product-editor-tabs-ant [data-editor-tab]'));
      newTabs.forEach(tab => { const oldTab = oldTabs.find(item => item.dataset.editorTab === tab.dataset.editorTab); if (oldTab) { tab.setAttribute('aria-selected', oldTab.getAttribute('aria-selected') || 'false'); tab.tabIndex = oldTab.tabIndex; } });
    };
    const hydrateRichEditors = () => {
      antForm.querySelectorAll<HTMLElement>('.rich-description-editor').forEach(container => {
        const visual = container.querySelector<HTMLElement>('[data-editor-visual]');
        const html = container.querySelector<HTMLTextAreaElement>('[data-editor-html]');
        if (visual && html) { visual.innerHTML = sanitizeProductHtml(html.value); ensureRichEditorParagraph(visual); html.value = visual.innerHTML; }
      });
    };
    const activateAntTab = (id: string) => {
      root.querySelectorAll<HTMLButtonElement>('.product-editor-tabs-ant [data-editor-tab]').forEach(item => {
        const selected = item.dataset.editorTab === id;
        item.setAttribute('aria-selected', String(selected));
        item.tabIndex = selected ? 0 : -1;
      });
      antForm.querySelectorAll<HTMLElement>('[data-editor-panel]').forEach(panel => { panel.hidden = panel.dataset.editorPanel !== id; });
    };
    const syncFromLegacy = () => {
      copy(legacyForm, antForm, true);
      window.dispatchEvent(new Event('product-editor:hydrate-rich-editors'));
      const legacyStatus = legacyForm.elements.namedItem('status') as HTMLInputElement | HTMLSelectElement | null;
      setStatusValue(legacyStatus?.value || 'publish');
      hydrateRichEditors();
      rememberAntValues();
      const oldTitle = root.querySelector<HTMLElement>('header[data-legacy-editor] [data-editor-title]');
      const newTitle = root.querySelector<HTMLElement>('header:not([data-legacy-editor]) [data-editor-title]');
      const oldId = root.querySelector<HTMLElement>('header[data-legacy-editor] [data-editor-id]');
      const newId = root.querySelector<HTMLElement>('header:not([data-legacy-editor]) [data-editor-id]');
      if (oldTitle && newTitle) newTitle.textContent = oldTitle.textContent;
      if (oldId && newId) newId.textContent = oldId.textContent;
      const antName = antForm.elements.namedItem('name') as HTMLInputElement | null;
      const nameCount = antForm.querySelector<HTMLElement>('[data-name-count]');
      if (antName && nameCount) nameCount.textContent = `Liczba znaków: ${antName.value.length}`;
      syncPanels();
    };
    const syncToLegacy = () => copy(antForm, legacyForm);
    const onOpen = () => {
      requestAnimationFrame(() => {
        syncFromLegacy();
        // Ant Design inputs can finish their first render after the legacy
        // form has been copied. Repeat the copy after that render so the
        // editor never depends on focus or a full page refresh to show data.
        requestAnimationFrame(syncFromLegacy);
      });
    };
    const onSubmit = (event: Event) => { event.preventDefault(); syncToLegacy(); legacyForm.requestSubmit(); };
    const onInput = (event: Event) => { const target = event.target as HTMLElement; const visual = target.closest<HTMLElement>('[data-editor-visual]'); if (visual) syncRichEditorValue(visual.closest('.rich-description-editor')!); if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) target.dataset.editorRestoreValue = target.value; syncToLegacy(); const name = antForm.elements.namedItem('name') as HTMLInputElement | null; const count = antForm.querySelector<HTMLElement>('[data-name-count]'); if (name && count) count.textContent = `Liczba znaków: ${name.value.length}`; };
    const onRichHtmlFocus = (event: FocusEvent) => {
      const target = event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const restoreValue = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement ? target.dataset.editorRestoreValue : undefined;
      if (restoreValue === undefined) return;
      const restore = () => { if (document.activeElement === target && target.value === '') target.value = restoreValue; };
      restore();
      requestAnimationFrame(() => { restore(); requestAnimationFrame(restore); });
    };
    const onClick = (event: Event) => {
      const target = event.target as HTMLElement;
      const isAntUi = !target.closest('[data-legacy-editor]');
      const tab = target.closest<HTMLButtonElement>('[data-editor-tab]');
      if (tab && isAntUi && tab.closest('.product-editor-tabs-ant')) {
        event.preventDefault();
        const id = tab.dataset.editorTab;
        if (!id) return;
        syncToLegacy();
        activateAntTab(id);
        root.querySelector<HTMLButtonElement>(`[data-legacy-editor] [data-editor-tab="${id}"]`)?.click();
        requestAnimationFrame(() => { syncFromLegacy(); activateAntTab(id); syncPanels(); });
        return;
      }
      if (target.closest('[data-editor-cancel]') && isAntUi) window.dispatchEvent(new Event('product-editor:close'));
      if (target.closest('[data-ai-description-open]') && isAntUi) root.querySelector<HTMLButtonElement>('form[data-legacy-editor] [data-ai-description-open]')?.click();
      if (target.closest('[data-editor-previous]') && isAntUi) root.querySelector<HTMLButtonElement>('header[data-legacy-editor] [data-editor-previous]')?.click();
      if (target.closest('[data-editor-next]') && isAntUi) root.querySelector<HTMLButtonElement>('header[data-legacy-editor] [data-editor-next]')?.click();
      if (target.closest('[data-editor-delete]') && isAntUi) root.querySelector<HTMLButtonElement>('form[data-legacy-editor] [data-editor-delete]')?.click();
    };
    window.addEventListener('product-editor:open', onOpen);
    window.addEventListener('product-editor:sync-from-legacy', syncFromLegacy);
    antForm.addEventListener('submit', onSubmit);
    antForm.addEventListener('input', onInput);
    antForm.addEventListener('change', onInput);
    antForm.addEventListener('focusin', onRichHtmlFocus);
    root.addEventListener('click', onClick);
    requestAnimationFrame(syncFromLegacy);
    return () => { window.removeEventListener('product-editor:open', onOpen); window.removeEventListener('product-editor:sync-from-legacy', syncFromLegacy); antForm.removeEventListener('submit', onSubmit); antForm.removeEventListener('input', onInput); antForm.removeEventListener('change', onInput); antForm.removeEventListener('focusin', onRichHtmlFocus); root.removeEventListener('click', onClick); };
  }, []);
  return <>
    <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: token.margin, padding: token.paddingLG, background: token.colorBgElevated, borderBottom: `${token.lineWidth}px ${token.lineType} ${token.colorBorderSecondary}` }}>
      <Space wrap><Typography.Title level={5} style={{ margin: 0 }} data-editor-title>Produkt</Typography.Title><Typography.Text type="secondary" data-editor-id /></Space>
      <Space>
        <Button type="text" icon={<ArrowLeftOutlined />} data-editor-previous aria-label="Poprzedni produkt" />
        <Button type="text" icon={<ArrowRightOutlined />} data-editor-next aria-label="Następny produkt" />
        <Button type="text" icon={<CloseOutlined />} data-editor-cancel aria-label="Zamknij edycję" />
      </Space>
    </header>
    <Tabs activeKey={activeTab} style={{ paddingInline: token.paddingLG }} onChange={id => window.dispatchEvent(new CustomEvent('product-editor:select-tab', { detail: id }))} items={tabs.map(([id, label]) => ({ key: id, label: <span id={`product-tab-${id}`}>{label}{id === 'variants' && <Tag style={{ marginInlineStart: token.marginXS }}><span data-editor-variant-count>0</span></Tag>}</span> }))} />
    <Form component="form" layout="vertical" className="product-editor-form" data-product-editor-form autoComplete="off" noValidate>
      <input type="hidden" name="id" />
      <div className="product-editor-content" style={{ padding: token.paddingLG, '--editor-content-padding': `${token.paddingLG}px` } as React.CSSProperties}>
        <section className="product-editor-panel" role="tabpanel" id="product-panel-product" aria-labelledby="product-tab-product" data-editor-panel="product">
          <div className="product-primary-grid grid grid-cols-[repeat(3,_minmax(0,_1fr))] gap-[18px_24px] [@media(max-width:640px)]:grid-cols-[1fr] [@media(max-width:640px)]:gap-[var(--space-4)]">
            <Field label="Nazwa produktu (PL)" className="product-field-name [grid-column:1_/_-1] [@media(max-width:640px)]:[grid-column:auto]"><Input name="name" required maxLength={255} addonAfter={<span data-name-count>Liczba znaków: 0</span>} /></Field>
            <Field label="Kategoria">{readOnlyField('category_display')}</Field>
            <Field label="Producent">{readOnlyField('manufacturer', 'Brak danych')}</Field>
            <Field label="Tagi">{readOnlyField('tags', 'Brak tagów produktu')}</Field>
            <Field label="SKU">{textField('sku', { maxLength: 100 })}</Field>
            <Field label="EAN">{readOnlyField('ean', 'Brak danych')}</Field>
            <Field label="ASIN">{readOnlyField('asin', 'Brak danych')}</Field>
          </div>
          <div className="product-dimensions-grid grid grid-cols-[repeat(4,_minmax(0,_1fr))] gap-[var(--space-6)] mt-5 [@media(max-width:640px)]:grid-cols-[1fr] [@media(max-width:640px)]:gap-[var(--space-4)]">
            <Field label="Waga"><SuffixField name="weight" suffix="kg" type="number" min="0" step="any" /></Field>
            <Field label="Wysokość"><SuffixField name="height" suffix="cm" type="number" min="0" step="any" /></Field>
            <Field label="Szerokość"><SuffixField name="width" suffix="cm" type="number" min="0" step="any" /></Field>
            <Field label="Długość"><SuffixField name="length" suffix="cm" type="number" min="0" step="any" /></Field>
          </div>
          <section className="product-custom-fields mt-11 pt-7 [@media(max-width:640px)]:mt-[30px]" aria-labelledby="custom-fields-title">
            <Typography.Title level={3} id="custom-fields-title">Twoje pola dodatkowe</Typography.Title>
            <Field label="Wysyłka"><Checkbox data-shipping-field checked={shipping} disabled>Tak</Checkbox></Field>
            <Typography.Paragraph>Pola oznaczone jako informacyjne są synchronizowane, gdy udostępni je połączony sklep.</Typography.Paragraph>
          </section>
        </section>

        <section className="product-editor-panel" role="tabpanel" id="product-panel-sales" aria-labelledby="product-tab-sales" data-editor-panel="sales" hidden>
          <div className="sales-prices-grid grid grid-cols-[repeat(4,_minmax(0,_1fr))] gap-[22px_16px] [@media(max-width:900px)]:grid-cols-[repeat(2,_minmax(0,_1fr))] [@media(max-width:640px)]:grid-cols-[1fr] [@media(max-width:640px)]:gap-[var(--space-4)]">
            <Field label="Cena domyślna"><SuffixField name="regular_price" suffix="PLN" /></Field>
            <Field label="Cena promocyjna"><SuffixField name="sale_price" suffix="PLN" /></Field>
            <Field label="Cena aktualna"><SuffixField name="price_display" suffix="PLN" readOnly /></Field>
          <Field label="Status produktu"><input type="hidden" name="status" value={statusValue} readOnly /><Select value={statusValue} options={[{ value: 'publish', label: 'Opublikowany' }, { value: 'draft', label: 'Szkic' }, { value: 'private', label: 'Prywatny' }, { value: 'pending', label: 'Oczekujący' }]} onChange={value => { setStatusValue(value); const input = document.querySelector<HTMLInputElement>('[data-product-editor] [name="status"]'); if (input) { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); } }} /></Field>
          </div>
          <div className="sales-tax-field max-w-[520px] mt-[30px]"><Field label="Stawka VAT"><div style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginXS }}><Input name="tax_rate" readOnly defaultValue="Brak danych" style={{ flex: '1 1 160px', width: 'auto' }} /><Space.Compact><Button type="primary">23%</Button><Button>8%</Button><Button>5%</Button><Button>0%</Button></Space.Compact></div></Field></div>
          <section className="inventory-section mt-[42px] pt-[30px] [@media(max-width:640px)]:mt-[30px] [@media(max-width:640px)]:pt-6" aria-labelledby="inventory-section-title"><Typography.Title level={3} id="inventory-section-title">Lokalizacja w magazynie / Stan magazynowy</Typography.Title><div className="inventory-grid grid grid-cols-[repeat(5,_minmax(0,_1fr))] gap-[18px] [@media(max-width:900px)]:grid-cols-[repeat(2,_minmax(0,_1fr))] [@media(max-width:640px)]:grid-cols-[1fr] [@media(max-width:640px)]:gap-[var(--space-4)]">
            <Field label="Stan"><SuffixField name="stock_quantity" suffix="szt." type="number" /></Field>
            <button type="button" className="button" data-presta-refresh-stock hidden>Odśwież</button>
            <Field label="Rezerwacja"><SuffixField name="reserved_stock" suffix="szt." readOnly /></Field>
            <Field label="Stan zamówiony"><SuffixField name="ordered_stock" suffix="szt." readOnly /></Field>
            <Field label="Stan – próg"><SuffixField name="stock_threshold" suffix="szt." readOnly /></Field>
            <Field label="Lokalizacja">{readOnlyField('stock_location', 'Brak lokalizacji')}</Field>
          </div></section>
          <section className="purchase-price-section mt-[42px] pt-[30px] [@media(max-width:640px)]:mt-[30px] [@media(max-width:640px)]:pt-6" aria-labelledby="purchase-price-title"><Typography.Title level={3} id="purchase-price-title">Cena zakupu</Typography.Title><div className="purchase-price-grid grid max-w-[850px] grid-cols-[repeat(2,_minmax(0,_1fr))] gap-[var(--space-6)] [@media(max-width:640px)]:grid-cols-[1fr] [@media(max-width:640px)]:gap-[var(--space-4)]">
            <Field label="Cena zakupu (średnia)"><SuffixField name="purchase_price" suffix="PLN" readOnly /></Field>
            <Field label="Koszt dodatkowy (średni)"><SuffixField name="additional_cost" suffix="PLN" readOnly /></Field>
          </div><Typography.Paragraph>Ceny zakupu, rezerwacje i lokalizacje pojawią się po udostępnieniu ich przez połączony system magazynowy.</Typography.Paragraph></section>
          <dl className="product-editor-details sales-system-details mt-[38px] pt-[26px] grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-[22px] m-[28px_0]" data-editor-sales />
        </section>

        <section className="product-editor-panel" role="tabpanel" id="product-panel-information" aria-labelledby="product-tab-information" data-editor-panel="information" hidden>
          <div className="information-context grid grid-cols-[minmax(0,_1fr)_auto] [align-items:end] gap-[22px] mb-[18px] [@media(max-width:900px)]:grid-cols-[1fr] [@media(max-width:900px)]:items-stretch"><Field label="Szablon do wyboru"><input type="hidden" name="allegro_template_id" value={selectedTemplateId} readOnly /><Select aria-label="Szablon do wyboru" data-information-template data-information-channel value={selectedTemplateId || undefined} loading={templatesLoading} placeholder="Wybierz szablon" notFoundContent={templatesLoading ? 'Ładowanie szablonów…' : 'Brak aktywnych szablonów'} options={templates.map(template => ({ value: template.id, label: template.name }))} onChange={setSelectedTemplateId} /></Field><Button type="primary" data-ai-description-open>Generuj opis z AI</Button></div>
<Collapse defaultActiveKey={['copy']} className="information-accordions grid gap-[10px]" items={[{ key: 'copy', label: 'Nazwa i opisy', children: <><RichEditor name="short_description" label="Krótki opis" /><RichEditor name="description" label="Opis" large />{additionalDescriptions.map(index => <RichEditor key={index} initialProduct={templateProduct} name={`description_additional_${index}`} label={`Opis dodatkowy ${index}`} large />)}</> }, { key: 'params', label: 'Parametry', forceRender: true, children: <dl className="product-editor-details grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-[22px] m-[28px_0]" data-editor-information /> }]} />
        </section>

        <section className="product-editor-panel" role="tabpanel" id="product-panel-media" aria-labelledby="product-tab-media" data-editor-panel="media" hidden>
          <div className="product-media-toolbar flex items-center gap-[14px] mb-4"><div data-media-upload-label><Button icon={<PictureOutlined />} onClick={event => event.currentTarget.parentElement?.querySelector<HTMLInputElement>('input[type="file"]')?.click()}>Dodaj zdjęcia</Button><input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple data-media-upload hidden /></div></div>
          <div className="product-editor-gallery grid grid-cols-[repeat(auto-fill,_minmax(160px,_1fr))] gap-[14px] [@media(max-width:640px)]:grid-cols-[repeat(2,_minmax(0,_1fr))] [@media(max-width:640px)]:gap-[10px]" data-editor-media />
          <Typography.Paragraph className="product-media-feedback m-[16px_0_0]" data-media-feedback role="status" aria-live="polite">Możesz dodać maksymalnie 16 zdjęć. Zmiany galerii zapisz przyciskiem „Zapisz”.</Typography.Paragraph>
        </section>

        <section className="product-editor-panel" role="tabpanel" id="product-panel-variants" aria-labelledby="product-tab-variants" data-editor-panel="variants" hidden><div className="product-panel-heading mb-6"><Typography.Title level={3}>Warianty produktu</Typography.Title><Typography.Paragraph>Atrybuty wariantów i powiązane pozycje z aktualnie załadowanego katalogu.</Typography.Paragraph></div><dl className="product-editor-details grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-[22px] m-[28px_0]" data-editor-attributes /><div data-editor-variants /></section>
        <section className="product-editor-panel" role="tabpanel" id="product-panel-relations" aria-labelledby="product-tab-relations" data-editor-panel="relations" hidden><div className="product-panel-heading mb-6"><Typography.Title level={3}>Relacje produktu</Typography.Title><Typography.Paragraph>Powiązania i kategorie odczytane ze sklepu źródłowego.</Typography.Paragraph></div><dl className="product-editor-details grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-[22px] m-[28px_0]" data-editor-relations /><Typography.Paragraph className="product-editor-empty p-[var(--space-6)]">Powiązania z ofertami marketplace nie są jeszcze dostępne.</Typography.Paragraph></section>
      </div>
      <div style={{ padding: token.paddingLG, flexShrink: 0, background: token.colorBgElevated, borderTop: `${token.lineWidth}px ${token.lineType} ${token.colorBorderSecondary}` }}><Typography.Text role="status" data-editor-feedback /><div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: token.margin }}><Button htmlType="button" data-editor-delete danger>Usuń produkt</Button><Space style={{ marginInlineStart: 'auto' }}><Button htmlType="button" data-editor-cancel>Anuluj</Button><Button type="primary" htmlType="submit">Zapisz</Button></Space></div></div>
    </Form>
  </>;
}

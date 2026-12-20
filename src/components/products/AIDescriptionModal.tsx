import { panelModalWrapper, panelModalDialog, panelModalSlots } from '../ui/panel-modal-layout';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Alert, Button, Card, Col, Form, Input, Modal, Row, Segmented, Select, Skeleton, Space, Typography, theme } from 'antd';
import './ai-description-modal.css';
import AdminAntProvider from '../ui/AdminAntProvider';
import { authenticatedFetch } from '../../lib/auth';
import { renderPromptMarkdown } from '../../lib/prompt-markdown';

type Descriptions = { shortDescription?: string; description: string; additionalDescriptions?: Record<string, string> };
type Context = {
  additionalFields?: string[];
  product: { name: string; sku: string; categories: string[]; attributes: string[]; currentShortDescription: string; currentDescription: string };
  apply: (result: Descriptions) => void;
};
type Settings = { configured: boolean; serverReady: boolean; model: string; keyHint: string; prompt: string; prompts?: { id: string; name: string; prompt: string }[] };

function safeHtml(value: string) {
  const template = document.createElement('template');
  template.innerHTML = value;
  template.content.querySelectorAll('script,style,iframe,object,embed,form').forEach(node => node.remove());
  template.content.querySelectorAll('*').forEach(node => {
    for (const attr of Array.from(node.attributes)) {
      if (/^on/i.test(attr.name) || (['href', 'src', 'xlink:href'].includes(attr.name) && !/^(https?:|mailto:|tel:|\/|#)/i.test(attr.value.trim()))) node.removeAttribute(attr.name);
    }
  });
  return template.innerHTML;
}

async function request(path: string, init?: RequestInit) {
  const response = await authenticatedFetch(path, init);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Nie udało się wykonać operacji AI.');
  return data;
}

function MarkdownPreview({ value }: { value: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) renderPromptMarkdown(ref.current, value); }, [value]);
  return <div ref={ref} data-prompt-markdown className="product-ai-markdown product-ai-content" role="region" aria-label="Podgląd promptu" tabIndex={0} />;
}

export default function AIDescriptionModal() {
  return <AdminAntProvider><AIDescriptionModalContent /></AdminAntProvider>;
}

function AIDescriptionModalContent() {
  const { token } = theme.useToken();
  const tokenStyles = {
    '--ai-bg': token.colorBgContainer, '--ai-text': token.colorText,
    '--ai-heading': token.colorTextHeading, '--ai-secondary': token.colorTextSecondary,
    '--ai-border': token.colorBorder, '--ai-primary': token.colorPrimary,
    '--ai-link': token.colorLink, '--ai-code-bg': token.colorFillAlter,
    '--ai-radius': `${token.borderRadius}px`, '--ai-space': `${token.padding}px`,
    '--ai-space-sm': `${token.paddingSM}px`, '--ai-space-lg': `${token.paddingLG}px`,
    '--ai-font': token.fontFamily, '--ai-font-code': token.fontFamilyCode,
    '--ai-font-size': `${token.fontSize}px`, '--ai-line-height': token.lineHeight,
    '--ai-heading-size': `${token.fontSizeHeading4}px`, '--ai-heading-line': token.lineHeightHeading4,
    '--ai-line-width': `${token.lineWidth}px`, '--ai-line-type': token.lineType,
    '--ai-focus-width': `${token.lineWidthFocus}px`,
  } as CSSProperties;
  const [context, setContext] = useState<Context | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [prompt, setPrompt] = useState('');
  const [selected, setSelected] = useState('');
  const [mode, setMode] = useState<string>('edit');
  const [result, setResult] = useState<Descriptions | null>(null);
  const [notice, setNotice] = useState('');
  const previewColumns = context?.additionalFields?.length ? { xs: 24, md: 12, lg: 6 } : { span: 24 };
  const revision = useRef(0);
  const close = () => { revision.current++; setContext(null); };
  useEffect(() => {
    const open = async (event: Event) => {
      const current = ++revision.current;
      setContext((event as CustomEvent<Context>).detail);
      setSettings(null); setLoading(true); setGenerating(false); setError(''); setPrompt(''); setSelected(''); setMode('edit'); setResult(null); setNotice('');
      try {
        const data = await request('/v1/admin/ai/settings') as Settings;
        if (current !== revision.current) return;
        setSettings(data); setPrompt(data.prompt || '');
      } catch (reason) { if (current === revision.current) setError(reason instanceof Error ? reason.message : 'Nie udało się pobrać konfiguracji.'); }
      finally { if (current === revision.current) setLoading(false); }
    };
    window.addEventListener('product-ai:open', open); window.dispatchEvent(new Event('product-ai:open:ready'));
    return () => { revision.current++; window.removeEventListener('product-ai:open', open); };
  }, []);
  const generate = async () => {
    if (!context || generating || !settings?.configured || !settings.serverReady) return;
    const current = revision.current;
    setGenerating(true); setError(''); setResult(null); setNotice('');
    try {
      const data = await request('/v1/admin/ai/product-descriptions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, product: context.product, additionalFields: context.additionalFields || [] }) });
      if (current !== revision.current) return;
      const fields = context.additionalFields || [];
      if (typeof data?.description !== 'string' || !data.description.trim() || (!fields.length && typeof data?.shortDescription !== 'string') || fields.some(field => typeof data.additionalDescriptions?.[field] !== 'string' || !data.additionalDescriptions[field].trim())) throw new Error('Generator nie zwrócił wszystkich opisów szablonu. Spróbuj ponownie.');
      setResult({ shortDescription: typeof data.shortDescription === 'string' ? safeHtml(data.shortDescription) : undefined, description: safeHtml(data.description), additionalDescriptions: Object.fromEntries(fields.map(field => [field, safeHtml(data.additionalDescriptions[field])])) });
      setNotice(`Gotowe${data.usage ? ` · ${data.usage.inputTokens + data.usage.outputTokens} tokenów` : ''}. Sprawdź treść przed zastosowaniem.`);
    } catch (reason) { if (current === revision.current) setError(reason instanceof Error ? reason.message : 'Nie udało się wygenerować opisu.'); }
    finally { if (current === revision.current) setGenerating(false); }
  };
  return <Modal open={!!context} title="Generator opisów AI" onCancel={close} width={1100} zIndex={token.zIndexPopupBase + 100} getContainer={() => document.querySelector<HTMLElement>('.page-shell') || document.body} wrapClassName={`product-ai-modal-wrap ${panelModalWrapper}`} classNames={panelModalSlots} className={`product-ai-modal ${panelModalDialog} !max-w-[calc(100%-2*var(--ai-space))]`} style={tokenStyles} styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }} footer={[
    <Button key="cancel" onClick={close}>Anuluj</Button>,
    <Button key="apply" type="primary" disabled={!result || generating} onClick={() => { if (context && result) { context.apply(result); close(); } }}>Zastosuj w edytorze</Button>,
  ]}>
    <div data-ai-description-dialog aria-busy={loading || generating}>
      {error && <Alert type="error" showIcon message={error} role="alert" style={{ marginBottom: token.margin }} />}
      {loading && <span role="status" className="sr-only">Ładowanie konfiguracji generatora opisów AI</span>}
      <>
        {loading ? <div aria-hidden="true" style={{ height: token.fontSize * token.lineHeight, marginBottom: token.margin }}><Skeleton.Input active size="small" style={{ width: 260, maxWidth: '100%', height: token.fontSize * token.lineHeight }} /></div> : settings && <Typography.Paragraph type="secondary">{!settings.serverReady ? 'Serwer wymaga konfiguracji szyfrowania.' : settings.configured ? `Model ${settings.model} · klucz ${settings.keyHint}` : 'Skonfiguruj model opisów AI, aby rozpocząć.'}</Typography.Paragraph>}
        <Card title={`Opis dla: ${context?.product.name || 'Produkt'}`} extra={<Button type="primary" loading={generating} disabled={!settings?.configured || !settings.serverReady} onClick={() => void generate()}>Generuj</Button>}>
          <Typography.Paragraph>Możesz zmienić prompt tylko dla tego generowania. <Typography.Link href="/admin/model-opisow-ai">Konfiguracja modelu</Typography.Link></Typography.Paragraph>
          <Form layout="vertical" disabled={loading || generating}>
            <Form.Item label="Wybierz zapisany prompt" htmlFor="ai-prompt-select"><div className="relative"><div className={loading ? 'invisible' : undefined}><Select size="middle" id="ai-prompt-select" value={selected} disabled={!settings || generating} options={[{ value: '', label: 'Domyślny prompt' }, ...(settings?.prompts || []).map(item => ({ value: item.id, label: item.name }))]} onChange={value => { setSelected(value); setPrompt(value ? settings?.prompts?.find(item => item.id === value)?.prompt || '' : settings?.prompt || ''); }} /></div>{loading && <div aria-hidden="true" className="absolute inset-0"><Skeleton.Input active block className="!h-full [&_.ant-skeleton-input]:!h-full" /></div>}</div></Form.Item>
            <Space wrap size={token.marginXS} style={{ width: '100%', justifyContent: 'space-between', marginBottom: token.marginSM }}><Typography.Text strong>Prompt dla tego produktu</Typography.Text><Segmented disabled={loading || generating} aria-label="Widok promptu" value={mode} options={[{ value: 'edit', label: 'Edycja' }, { value: 'preview', label: 'Podgląd Markdown' }]} onChange={setMode} /></Space>
            <Typography.Paragraph type="secondary">Nagłówki, listy, pogrubienia i bloki kodu w Markdown. Podgląd nie zmienia treści wysyłanej do AI.</Typography.Paragraph>
            {mode === 'edit' ? <div className="relative"><div className={loading ? 'invisible' : undefined}><Input.TextArea aria-label="Prompt dla tego produktu" placeholder="Wpisz własny prompt lub wybierz zapisany powyżej i dostosuj jego treść…" value={prompt} maxLength={20000} rows={10} onChange={event => setPrompt(event.target.value)} /></div>{loading && <div aria-hidden="true" data-ai-prompt-skeleton className="absolute inset-0"><Skeleton.Input active block className="!h-full [&_.ant-skeleton-input]:!h-full" /></div>}</div> : <MarkdownPreview value={prompt} />}
          </Form>
          {notice && <Alert style={{ marginTop: token.margin }} type="success" message={notice} role="status" />}
          {result && <Row gutter={[token.margin, token.margin]} style={{ marginTop: token.margin }} data-ai-preview>
            {result.shortDescription !== undefined && <Col {...previewColumns}><Card size="small" title="Krótki opis"><div className="product-ai-content" data-ai-short-preview dangerouslySetInnerHTML={{ __html: result.shortDescription }} /></Card></Col>}
            <Col {...previewColumns}><Card size="small" title="Pełny opis"><div className="product-ai-content" data-ai-long-preview dangerouslySetInnerHTML={{ __html: result.description }} /></Card></Col>
            {Object.entries(result.additionalDescriptions || {}).map(([field, html]) => <Col {...previewColumns} key={field}><Card size="small" title={`Opis dodatkowy ${field.split('_').pop()}`}><div className="product-ai-content" data-ai-additional-preview={field} dangerouslySetInnerHTML={{ __html: html }} /></Card></Col>)}
          </Row>}
        </Card>
      </>
    </div>
  </Modal>;
}

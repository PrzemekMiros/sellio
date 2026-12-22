import { SettingsCard, SettingsProvider, settingsTextarea, settingsFooter, promptItemClasses } from './ui/SettingsUI';
import { useEffect, useState } from 'react';
import { Alert, Button, Col, Collapse, ConfigProvider, Form, Input, Popconfirm, Row, Space, Tag, Typography } from 'antd';
import { FileTextOutlined, DeleteOutlined, PlusOutlined, SaveOutlined, SafetyCertificateOutlined, ThunderboltOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';

type SavedPrompt = { id: string; name: string; prompt: string };
type Settings = { canManage?: boolean; preview?: boolean; configured: boolean; serverReady: boolean; model: string; keyHint?: string; prompt: string; prompts?: SavedPrompt[] };
type FormValues = { apiKey: string; model: string; prompt: string };

async function request(init?: RequestInit) {
  const response = await authenticatedFetch('/v1/admin/ai/settings', init);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Nie udało się obsłużyć konfiguracji modelu.');
  return data as Settings;
}

function AIDescriptionSettingsContent() {
  const [form] = Form.useForm<FormValues>();
  const prompt = Form.useWatch('prompt', form) || '';
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  const [keyHint, setKeyHint] = useState('');
  const [status, setStatus] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activePrompt, setActivePrompt] = useState<string>();
  const [focusPrompt, setFocusPrompt] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const markDirty = () => { setDirty(true); setFeedback(''); };
  const [feedback, setFeedback] = useState('');
  const [feedbackType, setFeedbackType] = useState<'success' | 'error'>('success');

  const display = (settings: Settings) => {
    form.setFieldsValue({ apiKey: '', model: settings.model || '', prompt: settings.prompt || '' });
    setPrompts(Array.isArray(settings.prompts) ? settings.prompts : []);
    setKeyHint(settings.keyHint || '');
    setStatus(settings);
    setDirty(false);
  };

  const load = async () => {
    setLoading(true); setFeedback('');
    try { display(await request()); }
    catch (error) { setFeedbackType('error'); setFeedback(error instanceof Error ? error.message : 'Nie udało się pobrać konfiguracji.'); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  const save = async (values: FormValues) => {
    setSaving(true); setFeedback('');
    try {
      const settings = await request({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...values, prompts }) });
      display(settings); setFeedbackType('success'); setFeedback(settings.preview ? 'Konfiguracja demo została zapisana w tej przeglądarce.' : 'Konfiguracja została zapisana.');
    } catch (error) { setFeedbackType('error'); setFeedback(error instanceof Error ? error.message : 'Nie udało się zapisać konfiguracji.'); }
    finally { setSaving(false); }
  };

  const addPrompt = () => {
    const prompt = { id: `prompt-${Date.now()}`, name: '', prompt: '' };
    setPrompts(current => [...current, prompt]);
    setActivePrompt(prompt.id);
    setFocusPrompt(prompt.id);
    markDirty();
  };

  const updatePrompt = (id: string, field: 'name' | 'prompt', value: string) => {
    setPrompts(current => current.map(item => item.id === id ? { ...item, [field]: value } : item));
    markDirty();
  };

  const canManage = status?.canManage !== false;
  const ready = Boolean(status?.serverReady && status.configured);
  const statusLabel = !status ? 'Sprawdzanie…' : status.preview ? 'Podgląd demo' : !status.serverReady ? 'Błąd konfiguracji serwera' : ready ? `Aktywny · ${status.model}` : 'Wymaga konfiguracji';

  return <div className="ai-settings-app w-full max-w-[1360px] min-w-0 text-[var(--text)] [&>form]:w-full [&>form]:min-w-0 [&_.ant-row]:min-w-0 [&_.ant-col]:min-w-0 [&_.ant-form-item-extra]:mt-[7px] [&_.ant-form-item-extra]:text-[13px] [&_.ant-form-item-extra]:leading-normal" aria-busy={loading || saving}>
    {!status?.serverReady && status && <Alert className="mb-4" type="error" showIcon message="Brak szyfrowania po stronie serwera" description="Administrator musi skonfigurować klucz szyfrowania, aby można było bezpiecznie zapisać klucz API." />}

    {!canManage && <Alert className="!mb-4" type="info" showIcon message="Wspólna konfiguracja firmy" description="Cały zespół korzysta z klucza generatora opisów. Ustawienia zmienia właściciel firmy. Email responder ma oddzielny klucz." />}
    <Form form={form} layout="vertical" onFinish={save} onValuesChange={markDirty} disabled={loading || saving || !canManage} requiredMark={false} data-ai-settings-form>
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={16}>
          <SettingsCard className="ai-settings-card h-auto" title={<Space><ThunderboltOutlined /><span>Konfiguracja generatora</span></Space>} extra={<Space size="small"><Tag className="ai-settings-status inline-flex items-center gap-[7px] p-[6px_10px] whitespace-nowrap [&>span]:size-[7px] [&>span]:rounded-full [&>span]:bg-current" color={ready ? 'success' : status?.serverReady === false ? 'error' : 'warning'}><span aria-hidden="true" />{statusLabel}</Tag><Tag bordered={false}>Ustawienia wspólne</Tag></Space>}>
            <Typography.Paragraph type="secondary">Te ustawienia są używane przy generowaniu opisów dla wszystkich produktów.</Typography.Paragraph>
            <Row gutter={[16, 0]}>
              <Col xs={24} md={12}><Form.Item label="Klucz API OpenAI" name="apiKey" extra={status?.preview ? 'Klucz API nie jest używany ani zapisywany w demo.' : keyHint ? `Zapisano ${keyHint}. Wpisz nowy klucz, aby go zmienić.` : 'Klucz nie będzie ponownie wyświetlany.'}><Input.Password disabled={loading || saving || !canManage || Boolean(status?.preview)} autoComplete="off" placeholder={keyHint ? `Zapisano ${keyHint}` : 'Wklej klucz API'} /></Form.Item></Col>
              <Col xs={24} md={12}><Form.Item label="Model" name="model" rules={[{ required: true, message: 'Podaj nazwę modelu.' }]}><Input placeholder="np. gpt-5-mini" maxLength={100} /></Form.Item></Col>
            </Row>
              <Form.Item label="Domyślny prompt" name="prompt" rules={[{ required: true, message: 'Uzupełnij domyślny prompt.' }]} extra={<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 pt-2">
                <span className="min-w-0 grow basis-64">Prompt jest automatycznie wstawiany w generatorze. Możesz zmienić go dla pojedynczego produktu.</span>
                <span className="ml-auto whitespace-nowrap" id="default-prompt-count">{prompt.length.toLocaleString('pl-PL')} / 20 000 znaków</span>
              </div>}>
              <Input.TextArea classNames={{ textarea: settingsTextarea }} rows={10} maxLength={20000} aria-describedby="default-prompt-count" placeholder="Opisz zasady tworzenia opisów produktów…" />
            </Form.Item>
          </SettingsCard>
        </Col>
        <Col xs={24} xl={8}>
          <SettingsCard className="ai-settings-card ai-security-card h-auto [align-self:start] min-[1200px]:!sticky min-[1200px]:top-6" title={<Space><SafetyCertificateOutlined /><span>Bezpieczeństwo</span></Space>}>
            <Alert className="!block !border-0 [&>.ant-alert-icon]:!me-0 [&>.ant-alert-icon]:mb-3" type="info" showIcon message={status?.preview ? 'Konfiguracja demo' : 'Klucz jest chroniony'} description={status?.preview ? 'Model i prompty zapisują się tylko w tej przeglądarce. Generowanie opisów przez OpenAI jest wyłączone w demo.' : 'Klucz API jest wysyłany wyłącznie do Sellio i szyfrowany po stronie serwera. Nie zapisujemy go w przeglądarce ani nie pokazujemy ponownie.'} />
            <div className="ai-security-points grid gap-3 mt-5 pt-[18px] border-t border-[var(--border)] text-[13px]">
              <ol className="!m-0 list-decimal !pl-5 space-y-3 text-[var(--muted)] leading-relaxed">
                <li><Typography.Text strong>Ustaw klucz API i model.</Typography.Text> Wpisz własny klucz OpenAI oraz nazwę modelu. Te ustawienia są wspólne dla generatora opisów produktów.</li>
                <li><Typography.Text strong>Przygotuj domyślny prompt.</Typography.Text> Określ język, ton, strukturę opisu i zasady prezentowania cech produktu.</li>
                <li><Typography.Text strong>Dodaj warianty promptów.</Typography.Text> W sekcji „Zapisane prompty” przygotuj instrukcje dla różnych kategorii lub stylów opisów. </li>
                <li><Typography.Text strong>Zapisz konfigurację.</Typography.Text> Przycisk zapisuje ustawienia generatora i wszystkie prompty razem.</li>
                <li><Typography.Text strong>Wygeneruj i sprawdź opis.</Typography.Text> Otwórz generator przy edycji produktu, wybierz prompt i sprawdź gotowy tekst.</li>
              </ol>
            </div>
          </SettingsCard>
        </Col>
        <Col span={24}>
          <SettingsCard prompts className="ai-settings-card ai-prompts-card h-auto" title={<div><Typography.Title className="!mb-1 !mt-0" level={3}><Space><FileTextOutlined aria-hidden="true" /><span>Zapisane prompty</span></Space></Typography.Title><Typography.Paragraph className="!m-0 !text-[13px] !font-normal !leading-normal" type="secondary">Dodaj warianty promptów i wybieraj je później przy generowaniu opisu produktu.</Typography.Paragraph></div>} extra={<Button icon={<PlusOutlined />} onClick={addPrompt}>Dodaj prompt</Button>}>
            {prompts.length ? <Collapse className="overflow-hidden" accordion activeKey={activePrompt} onChange={keys => { setActivePrompt(Array.isArray(keys) ? keys[0] : keys); setFocusPrompt(undefined); }} items={prompts.map(item => ({
              key: item.id, classNames: promptItemClasses,
              label: <div className="saved-prompt-heading flex items-center justify-between gap-4 min-w-0 [@media(max-width:700px)]:items-start [@media(max-width:700px)]:flex-col [@media(max-width:700px)]:gap-1 [&>span:first-child]:[overflow-wrap:anywhere] [&_.ant-typography]:shrink-0 [&_.ant-typography]:text-xs [&_.ant-typography]:font-normal"><span>{item.name.trim() || 'Nowy prompt'}</span><Typography.Text type="secondary">{item.prompt.trim() ? `${item.prompt.length.toLocaleString('pl-PL')} znaków` : 'Uzupełnij treść'}</Typography.Text></div>,
              children: <div className="saved-prompt-fields grid gap-5 [&>.ant-form-item]:!mb-0 [&>.ant-form-item:first-child]:w-full [&>.ant-form-item:first-child]:max-w-[560px]">
                <Form.Item label="Nazwa promptu" htmlFor={`prompt-name-${item.id}`} extra="Krótka nazwa ułatwi znalezienie promptu w generatorze.">
                  <Input id={`prompt-name-${item.id}`} ref={input => { if (input && focusPrompt === item.id) { input.focus({ cursor: 'end', preventScroll: true }); setFocusPrompt(undefined); } }} value={item.name} maxLength={100} placeholder="Np. Opisy akcesoriów 4×4" onChange={event => updatePrompt(item.id, 'name', event.target.value)} />
                </Form.Item>
                <Form.Item label="Treść promptu" htmlFor={`prompt-content-${item.id}`}>
                  <Input.TextArea classNames={{ textarea: settingsTextarea }} id={`prompt-content-${item.id}`} value={item.prompt} rows={9} maxLength={20000} placeholder="Opisz styl, strukturę i zasady tworzenia opisów produktów…" onChange={event => updatePrompt(item.id, 'prompt', event.target.value)} />
                </Form.Item>
                <div className="saved-prompt-actions flex items-center justify-between flex-wrap gap-3 [&_.ant-typography]:text-xs">
                  <Popconfirm title="Usunąć ten prompt?" description="Zmiana zostanie utrwalona po zapisaniu konfiguracji." okText="Usuń prompt" cancelText="Anuluj" okButtonProps={{ danger: true }} onConfirm={() => { setPrompts(current => current.filter(prompt => prompt.id !== item.id)); setActivePrompt(undefined); markDirty(); }}>
                    <Button danger type="text" icon={<DeleteOutlined />}>Usuń prompt</Button>
                  </Popconfirm>
                  <Typography.Text type="secondary">{item.prompt.length.toLocaleString('pl-PL')} / 20 000 znaków</Typography.Text>
                </div>
              </div>
            }))} /> : <div className="ai-empty-prompts flex items-center justify-between gap-4 min-h-16 [@media(max-width:700px)]:items-stretch [@media(max-width:700px)]:flex-col [@media(max-width:700px)]:gap-1"><Typography.Text type="secondary">Nie masz jeszcze zapisanych promptów.</Typography.Text><Button type="link" onClick={addPrompt}>Dodaj pierwszy prompt</Button></div>}
          </SettingsCard>
        </Col>
      </Row>
      <div className={`ai-settings-footer flex items-center justify-between gap-4 mt-4 p-[16px_20px] [position:sticky] bottom-3 [z-index:5] [@media(max-width:700px)]:bottom-2 [@media(max-width:700px)]:p-3 [@media(max-width:700px)]:gap-[10px] [@media(max-width:700px)]:items-stretch [@media(max-width:700px)]:flex-col ${settingsFooter}`}><Typography.Text type={feedback && feedbackType === 'error' ? 'danger' : 'secondary'} role="status" data-ai-feedback>{feedback || (dirty ? 'Masz niezapisane zmiany. Zapisz konfigurację, aby ich używać.' : 'Konfiguracja i wszystkie prompty są zapisywane razem.')}</Typography.Text><Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saving} disabled={loading || !status?.serverReady || !canManage}>Zapisz konfigurację</Button></div>
    </Form>
  </div>;
}

export default function AIDescriptionSettingsApp() {
  return <AdminAntProvider><ConfigProvider theme={{ components: { Input: { activeShadow: 'none', errorActiveShadow: 'none', warningActiveShadow: 'none' } } }}><SettingsProvider><AIDescriptionSettingsContent /></SettingsProvider></ConfigProvider></AdminAntProvider>;
}

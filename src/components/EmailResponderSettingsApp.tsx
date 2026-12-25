import MailSettings from './MailSettings';
import { SettingsCard, SettingsProvider, settingsTextarea, settingsFooter } from './ui/SettingsUI';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Col, Flex, Form, Input, Row, Space, Tag, Typography } from 'antd';
import { CommentOutlined, HistoryOutlined, PlusOutlined, DeleteOutlined, FileTextOutlined, SaveOutlined, UploadOutlined, SafetyCertificateOutlined, ThunderboltOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';


type Settings = { canManage?: boolean; examples: { topic: string; reply: string }[]; local?: boolean; apiKey?: string; model: string; configured: boolean; keyHint: string; prompt: string; history: string; fileName: string; updatedAt: string | null };

async function request(path: string, init?: RequestInit) {
  const response = await authenticatedFetch(path, init);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Nie udało się wykonać operacji.');
  return data;
}

function EmailResponderSettingsContent() {
  const [form] = Form.useForm<Settings>();
  const prompt = Form.useWatch('prompt', form) || '';
  const history = Form.useWatch('history', form) || '';
  const fileInput = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [fileName, setFileName] = useState('');
  const [configured, setConfigured] = useState(false);
  const [keyHint, setKeyHint] = useState('');
  const [local, setLocal] = useState(false);
  const [canManage, setCanManage] = useState(true);
  const [readingFile, setReadingFile] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => { void (async () => { try { const data = await request('/v1/admin/ai/message-settings') as Settings; setCanManage(data.canManage !== false); form.setFieldsValue({ ...data, apiKey: '' }); setLocal(Boolean(data.local)); setConfigured(Boolean(data.configured)); setKeyHint(data.keyHint || ''); setFileName(data.fileName || ''); } catch (error) { setFeedback({ type: 'error', text: (error as Error).message }); } finally { setLoading(false); } })(); }, [form]);
  const readFile = async (file: File) => {
    if (file.size > 200_000) { setFeedback({ type: 'error', text: 'Plik może mieć maksymalnie 200 KB.' }); return; }
    if (!/\.(txt|csv|json|md)$/i.test(file.name)) { setFeedback({ type: 'error', text: 'Wybierz plik TXT, CSV, JSON lub MD.' }); return; }
    setReadingFile(true);
    try {
      const text = await file.text();
      form.setFieldValue('history', text); setFileName(file.name); setFeedback(null);
    } catch { setFeedback({ type: 'error', text: 'Nie udało się odczytać pliku. Spróbuj ponownie.' }); }
    finally { setReadingFile(false); }
  };
  const save = async (values: Settings) => { setSaving(true); setFeedback(null); try { const data = await request('/v1/admin/ai/message-settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: values.apiKey || '', model: values.model, prompt: values.prompt || '', examples: values.examples || [], history: values.history || '', fileName }) }); setCanManage(data.canManage !== false); form.setFieldsValue({ ...data, apiKey: '' }); setLocal(Boolean(data.local)); setConfigured(Boolean(data.configured)); setKeyHint(data.keyHint || ''); setFileName(data.fileName || ''); setFeedback({ type: 'success', text: data.local ? 'Konfiguracja działa lokalnie. Możesz testować tłumaczenia i szkice AI w wiadomościach demo.' : 'Ustawienia Email responder zostały zapisane.' }); } catch (error) { setFeedback({ type: 'error', text: (error as Error).message }); } finally { setSaving(false); } };
  return <div className="ai-settings-app email-responder-settings [&_.ant-input-textarea-show-count]:mb-[18px] [&_.ant-form-item-extra]:pt-2 max-[700px]:[&_.ant-card-head-wrapper]:flex-wrap max-[700px]:[&_.ant-card-head-wrapper]:gap-2 max-[700px]:[&_.ant-card-head-wrapper]:py-3 w-full max-w-[1360px] min-w-0 text-[var(--text)] [&>form]:w-full [&>form]:min-w-0 [&_.ant-row]:min-w-0 [&_.ant-col]:min-w-0 [&_.ant-form-item-extra]:mt-[7px] [&_.ant-form-item-extra]:text-[13px] [&_.ant-form-item-extra]:leading-normal" aria-busy={loading || saving}>
    <MailSettings />
    {feedback && <Alert type={feedback.type} showIcon message={feedback.text} closable onClose={() => setFeedback(null)} style={{ marginBottom: 16 }} />}
    {!canManage && <Alert className="!mb-4" type="info" showIcon message="Wspólna konfiguracja firmy" description="Cały zespół korzysta z klucza Email respondera. Ustawienia zmienia właściciel firmy. Klucz generatora opisów jest oddzielny." />}
    <Form form={form} layout="vertical" requiredMark={false} onFinish={save} disabled={loading || saving || readingFile || !canManage} initialValues={{ examples: [], prompt: '', history: '', model: '', apiKey: '' }}>
      <Row gutter={[16, 16]}><Col xs={24} xl={16} className="[&>.ant-card+.ant-card]:!mt-4">
      <SettingsCard className="ai-settings-card h-auto" title={<Space><ThunderboltOutlined /><span>Konfiguracja odpowiedzi AI</span></Space>} extra={<Tag className="ai-settings-status inline-flex items-center gap-[7px] p-[6px_10px] whitespace-nowrap [&>span]:size-[7px] [&>span]:rounded-full [&>span]:bg-current" color={configured ? 'success' : 'warning'}><span aria-hidden="true" />{configured ? 'Klucz zapisany' : 'Wymaga konfiguracji'}</Tag>}>
        <Typography.Paragraph type="secondary">Własny klucz OpenAI i model dla szkiców wiadomości. Ustawienia są niezależne od generatora opisów produktów.</Typography.Paragraph>
        <Row gutter={[16, 0]}><Col xs={24} md={12}><Form.Item name="apiKey" label="Klucz API Email responder" extra={configured ? `Zapisany klucz: ${keyHint}. Pozostaw puste, aby go zachować.` : local ? 'Klucz pozostanie w pamięci lokalnego serwera do jego wyłączenia.' : 'Klucz zostanie zapisany w postaci zaszyfrowanej.'} rules={[{ required: !configured, message: 'Podaj klucz API dla odpowiedzi.' }, { validator: (_, value) => !value || (value.trim().length >= 20 && value.trim().length <= 300 && !/\s/.test(value.trim())) ? Promise.resolve() : Promise.reject(new Error('Podaj prawidłowy klucz API.')) }]}>
          <Input.Password autoComplete="new-password" placeholder={configured ? 'Wpisz nowy klucz, aby zmienić' : 'Wpisz klucz API'} />
        </Form.Item>
        </Col><Col xs={24} md={12}><Form.Item name="model" label="Model odpowiedzi" extra="Wpisz identyfikator modelu dostępnego dla tego klucza API." rules={[{ required: true, message: 'Podaj model odpowiedzi.' }, { pattern: /^[a-zA-Z0-9._:-]{2,100}$/, message: 'Podaj prawidłowy identyfikator modelu.' }]}>
          <Input placeholder="Identyfikator modelu" autoComplete="off" />
        </Form.Item>
      </Col></Row>
        <Form.Item name="prompt" label="Instrukcje dla AI" extra={
          <div className="flex items-start justify-between gap-4">
            <span className="min-w-0">Opisz ton, zwroty, zasady obsługi i informacje, których AI ma nie obiecywać.</span>
            <span className="shrink-0 whitespace-nowrap tabular-nums" aria-label="Liczba znaków instrukcji">{prompt.length.toLocaleString('pl-PL')} / 10 000</span>
          </div>
        } rules={[{ max: 10000, message: 'Maksymalnie 10 000 znaków.' }]}><Input.TextArea classNames={{ textarea: settingsTextarea }} rows={7} maxLength={10000} placeholder="Np. Pisz rzeczowo i ciepło. Zawsze zwracaj się per Pan/Pani…" /></Form.Item>
      </SettingsCard>
      <SettingsCard className="ai-settings-card h-auto" title={<Space><CommentOutlined aria-hidden="true" /><span>Typowe odpowiedzi</span></Space>}>
        <Typography.Paragraph type="secondary">Dodaj powtarzające się pytania lub sytuacje oraz preferowane odpowiedzi. AI dopasuje wzorzec do bieżącej rozmowy podczas tworzenia szkicu. Maksymalnie 10 odpowiedzi.</Typography.Paragraph>
        <Form.List name="examples">
          {(fields, { add, remove }) => <>
            {fields.map((field, index) => <div key={field.key} className="mb-4 rounded-lg border border-[var(--border)] p-4">
              <Flex justify="space-between" align="center" gap={12} className="mb-3"><Typography.Text strong>Odpowiedź {index + 1}</Typography.Text><Button type="text" danger icon={<DeleteOutlined />} aria-label={`Usuń odpowiedź ${index + 1}`} onClick={() => remove(field.name)}>Usuń</Button></Flex>
              <Form.Item name={[field.name, 'topic']} label={`Temat lub sytuacja ${index + 1}`} rules={[{ required: true, whitespace: true, message: 'Podaj temat lub sytuację.' }, { max: 120 }]}><Input maxLength={120} placeholder="Np. Prośba o fakturę" /></Form.Item>
              <Form.Item name={[field.name, 'reply']} label={`Treść odpowiedzi ${index + 1}`} rules={[{ required: true, whitespace: true, message: 'Wpisz przykładową odpowiedź.' }, { max: 2000 }]}><Input.TextArea classNames={{ textarea: settingsTextarea }} rows={4} maxLength={2000} showCount placeholder="Wpisz odpowiedź, którą zwykle wysyłasz w tej sytuacji…" /></Form.Item>
            </div>)}
            <Button type="dashed" icon={<PlusOutlined />} disabled={loading || saving || !canManage || fields.length >= 10} onClick={() => add({ topic: '', reply: '' })}>Dodaj typową odpowiedź</Button>
          </>}
        </Form.List>
      </SettingsCard>
      <SettingsCard prompts className="ai-settings-card ai-prompts-card h-auto" title={<div><Typography.Title className="!mb-1 !mt-0" level={3}><Space><HistoryOutlined aria-hidden="true" /><span>Zapisana historia wiadomości</span></Space></Typography.Title><Typography.Paragraph className="!m-0 !text-[13px] !font-normal !leading-normal" type="secondary">Historia jest wyłączona z kontekstu AI.</Typography.Paragraph></div>} extra={<Button loading={readingFile} icon={<UploadOutlined aria-hidden="true" />} onClick={() => fileInput.current?.click()}>Wczytaj plik</Button>}>
        <Typography.Paragraph type="secondary">Wcześniejsze rozmowy nie są wysyłane do modelu. Styl odpowiedzi ustaw w instrukcji marki powyżej, bez danych osobowych klientów.</Typography.Paragraph>
        <Flex align="center" gap={12} wrap className="email-responder-upload mt-4 mb-6">{fileName ? <Typography.Text className="email-responder-filename min-w-0 [overflow-wrap:anywhere]"><FileTextOutlined /> {fileName}</Typography.Text> : <Typography.Text type="secondary">TXT, CSV, JSON, MD · do 200 KB</Typography.Text>}</Flex>
        <Form.Item name="history" label="Przykłady rozmów" extra={<div className="text-right whitespace-nowrap tabular-nums" aria-label="Liczba znaków historii">{history.length.toLocaleString('pl-PL')} / 200 000</div>} rules={[{ max: 200000, message: 'Maksymalnie 200 000 znaków.' }]}><Input.TextArea classNames={{ textarea: settingsTextarea }} rows={8} maxLength={200000} placeholder="Wczytaj plik lub wklej przykłady wiadomości…" /></Form.Item>
        <input ref={fileInput} hidden type="file" accept=".txt,.csv,.json,.md,text/plain,text/csv,application/json" onChange={event => { const file = event.target.files?.[0]; if (file) void readFile(file); event.currentTarget.value = ''; }} />
      </SettingsCard>
      </Col><Col xs={24} xl={8}>
        <SettingsCard className="ai-settings-card ai-security-card h-auto [align-self:start] min-[1200px]:!sticky min-[1200px]:top-6" title={<Space><SafetyCertificateOutlined /><span>Bezpieczeństwo</span></Space>}>
          <Alert className="!block !border-0 [&>.ant-alert-icon]:!me-0 [&>.ant-alert-icon]:mb-3" type="info" showIcon message={local ? 'Lokalny test AI' : 'Oddzielny, chroniony klucz'} description={local ? 'Klucz działa od razu po zapisaniu i pozostaje tylko w pamięci lokalnego serwera do jego wyłączenia.' : 'Responder korzysta z własnego klucza i modelu. Klucz jest szyfrowany na serwerze i nie jest ponownie wyświetlany. W publicznym demo nie zapisujemy klucza ani nie wywołujemy AI.'} />
          <div className="ai-security-points grid gap-3 mt-5 pt-[18px] border-t border-[var(--border)] text-[13px]">
            <ol className="!m-0 list-decimal !pl-5 space-y-3 text-[var(--muted)] leading-relaxed">
              <li><Typography.Text strong>Ustaw klucz API i model.</Typography.Text> Wpisz własny klucz OpenAI oraz identyfikator modelu dostępnego dla tego klucza.</li>
              <li><Typography.Text strong>Opisz styl i zasady odpowiedzi.</Typography.Text> Określ ton, formę zwracania się do klienta i zasady obsługi. Wskaż, czego AI nie powinno obiecywać. Nie wpisuj danych osobowych klientów.</li>
              <li><Typography.Text strong>Dodaj typowe odpowiedzi.</Typography.Text> Podaj temat lub sytuację, np. prośbę o fakturę, oraz preferowaną odpowiedź. Możesz dodać do 10 wzorców, które AI dopasuje do rozmowy.</li>
              <li><Typography.Text strong>Zapisz konfigurację i przygotuj szkic.</Typography.Text> Otwórz rozmowę w wiadomościach Allegro lub eBay i wybierz „Napisz z AI”.</li>
              <li><Typography.Text strong>Sprawdź treść przed wysłaniem.</Typography.Text> Zweryfikuj dane, terminy i obietnice oraz popraw szkic w razie potrzeby. AI nie wysyła wiadomości automatycznie.</li>
            </ol>
            <Typography.Text type="secondary" className="!text-xs !leading-relaxed">Zapisana historia wiadomości służy wyłącznie jako archiwum do edycji. Nie jest wysyłana do AI ani używana do tworzenia szkiców.</Typography.Text>
          </div>
        </SettingsCard>
      </Col></Row><div className={`ai-settings-footer flex items-center justify-between gap-4 mt-4 p-[16px_20px] [position:sticky] bottom-3 [z-index:5] [@media(max-width:700px)]:bottom-2 [@media(max-width:700px)]:p-3 [@media(max-width:700px)]:gap-[10px] [@media(max-width:700px)]:items-stretch [@media(max-width:700px)]:flex-col ${settingsFooter}`}><Typography.Text type="secondary">Sprawdź szkic przed wysłaniem. AI nie wysyła wiadomości automatycznie.</Typography.Text><Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saving}>Zapisz konfigurację</Button></div>
    </Form>
  </div>;
}

export default function EmailResponderSettingsApp() { return <AdminAntProvider><SettingsProvider><EmailResponderSettingsContent /></SettingsProvider></AdminAntProvider>; }

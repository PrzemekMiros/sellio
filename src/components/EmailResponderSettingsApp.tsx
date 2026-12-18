import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Flex, Form, Input, Row, Space, Tag, Typography } from 'antd';
import { FileTextOutlined, SaveOutlined, UploadOutlined, SafetyCertificateOutlined, ThunderboltOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';
import '../styles/ai-description-settings.css';
import '../styles/email-responder.css';

type Settings = { apiKey?: string; model: string; configured: boolean; keyHint: string; prompt: string; history: string; fileName: string; updatedAt: string | null };

async function request(path: string, init?: RequestInit) {
  const response = await authenticatedFetch(path, init);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Nie udało się wykonać operacji.');
  return data;
}

function EmailResponderSettingsContent() {
  const [form] = Form.useForm<Settings>();
  const fileInput = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [fileName, setFileName] = useState('');
  const [configured, setConfigured] = useState(false);
  const [keyHint, setKeyHint] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => { void (async () => { try { const data = await request('/v1/admin/ai/message-settings') as Settings; form.setFieldsValue({ ...data, apiKey: '' }); setConfigured(Boolean(data.configured)); setKeyHint(data.keyHint || ''); setFileName(data.fileName || ''); } catch (error) { setFeedback({ type: 'error', text: (error as Error).message }); } finally { setLoading(false); } })(); }, [form]);
  const readFile = async (file: File) => {
    if (file.size > 200_000) { setFeedback({ type: 'error', text: 'Plik może mieć maksymalnie 200 KB.' }); return; }
    const text = await file.text();
    form.setFieldValue('history', text.slice(0, 200_000)); setFileName(file.name); setFeedback(null);
  };
  const save = async (values: Settings) => { setSaving(true); setFeedback(null); try { const data = await request('/v1/admin/ai/message-settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: values.apiKey || '', model: values.model, prompt: values.prompt || '', history: values.history || '', fileName }) }); form.setFieldsValue({ ...data, apiKey: '' }); setConfigured(Boolean(data.configured)); setKeyHint(data.keyHint || ''); setFileName(data.fileName || ''); setFeedback({ type: 'success', text: 'Ustawienia Email responder zostały zapisane.' }); } catch (error) { setFeedback({ type: 'error', text: (error as Error).message }); } finally { setSaving(false); } };
  return <div className="ai-settings-app email-responder-settings" aria-busy={loading || saving}>
    {feedback && <Alert type={feedback.type} showIcon message={feedback.text} closable onClose={() => setFeedback(null)} style={{ marginBottom: 16 }} />}
    <Form form={form} layout="vertical" requiredMark={false} onFinish={save} disabled={loading || saving} initialValues={{ prompt: '', history: '', model: '', apiKey: '' }}>
      <Row gutter={[16, 16]}><Col xs={24} xl={17}>
      <Card className="ai-settings-card" title={<Space><ThunderboltOutlined /><span>Konfiguracja odpowiedzi AI</span></Space>} extra={<Tag className="ai-settings-status" color={configured ? 'success' : 'warning'}><span aria-hidden="true" />{configured ? 'Klucz zapisany' : 'Wymaga konfiguracji'}</Tag>}>
        <Typography.Paragraph type="secondary">Własny klucz OpenAI i model dla szkiców wiadomości. Ustawienia są niezależne od generatora opisów produktów.</Typography.Paragraph>
        <Row gutter={[16, 0]}><Col xs={24} md={12}><Form.Item name="apiKey" label="Klucz API Email responder" extra={configured ? `Zapisany klucz: ${keyHint}. Pozostaw puste, aby go zachować.` : 'Klucz zostanie zapisany w postaci zaszyfrowanej.'} rules={[{ required: !configured, message: 'Podaj klucz API dla odpowiedzi.' }, { validator: (_, value) => !value || (value.trim().length >= 20 && value.trim().length <= 300 && !/\s/.test(value.trim())) ? Promise.resolve() : Promise.reject(new Error('Podaj prawidłowy klucz API.')) }]}>
          <Input.Password autoComplete="new-password" placeholder={configured ? 'Wpisz nowy klucz, aby zmienić' : 'Wpisz klucz API'} />
        </Form.Item>
        </Col><Col xs={24} md={12}><Form.Item name="model" label="Model odpowiedzi" extra="Wpisz identyfikator modelu dostępnego dla tego klucza API." rules={[{ required: true, message: 'Podaj model odpowiedzi.' }, { pattern: /^[a-zA-Z0-9._:-]{2,100}$/, message: 'Podaj prawidłowy identyfikator modelu.' }]}>
          <Input placeholder="Identyfikator modelu" autoComplete="off" />
        </Form.Item>
      </Col></Row>
        <Form.Item name="prompt" label="Instrukcje dla AI" extra="Opisz ton, zwroty, zasady obsługi i informacje, których AI ma nie obiecywać." rules={[{ max: 10000, message: 'Maksymalnie 10 000 znaków.' }]}><Input.TextArea rows={7} maxLength={10000} showCount placeholder="Np. Pisz rzeczowo i ciepło. Zawsze zwracaj się per Pan/Pani…" /></Form.Item>
      </Card>
      </Col><Col xs={24} xl={7}>
        <Card className="ai-settings-card ai-security-card" title={<Space><SafetyCertificateOutlined /><span>Bezpieczeństwo</span></Space>}>
          <Alert type="info" showIcon message="Oddzielny, chroniony klucz" description="Responder korzysta z własnego klucza i modelu. Klucz jest szyfrowany na serwerze i nie jest ponownie wyświetlany. W demo nie zapisujemy klucza ani nie wywołujemy AI." />
          <div className="ai-security-points"><Typography.Text strong>Jak przygotować odpowiedzi?</Typography.Text><Typography.Text type="secondary">1. Ustaw klucz API i model.</Typography.Text><Typography.Text type="secondary">2. Opisz styl marki i dodaj historię rozmów.</Typography.Text><Typography.Text type="secondary">3. Przygotuj szkic w wiadomościach i sprawdź go przed wysłaniem.</Typography.Text></div>
        </Card>
      </Col><Col span={24}>
      <Card className="ai-settings-card ai-prompts-card" title={<div><Typography.Title level={3}>Historia wiadomości marki</Typography.Title><Typography.Paragraph type="secondary">Przykłady rozmów pomagają dopasować odpowiedzi do stylu marki.</Typography.Paragraph></div>} extra={<Button icon={<UploadOutlined />} onClick={() => fileInput.current?.click()}>Wczytaj plik</Button>}>
        <Typography.Paragraph type="secondary">Wgraj plik TXT, CSV, JSON lub Markdown z przykładami rozmów. Usuń dane osobowe i numery zamówień przed zapisaniem.</Typography.Paragraph>
        <Flex align="center" gap={12} wrap className="email-responder-upload">{fileName ? <Typography.Text className="email-responder-filename"><FileTextOutlined /> {fileName}</Typography.Text> : <Typography.Text type="secondary">TXT, CSV, JSON, MD · do 200 KB</Typography.Text>}</Flex>
        <Form.Item name="history" label="Przykłady rozmów" rules={[{ max: 200000, message: 'Maksymalnie 200 000 znaków.' }]}><Input.TextArea rows={8} maxLength={200000} showCount placeholder="Wczytaj plik lub wklej przykłady wiadomości…" /></Form.Item>
        <input ref={fileInput} hidden type="file" accept=".txt,.csv,.json,.md,text/plain,text/csv,application/json" onChange={event => { const file = event.target.files?.[0]; if (file) void readFile(file); event.currentTarget.value = ''; }} />
      </Card>
      </Col></Row><div className="ai-settings-footer"><Typography.Text type="secondary">Sprawdź szkic przed wysłaniem. AI nie wysyła wiadomości automatycznie.</Typography.Text><Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saving}>Zapisz konfigurację</Button></div>
    </Form>
  </div>;
}

export default function EmailResponderSettingsApp() { return <AdminAntProvider><EmailResponderSettingsContent /></AdminAntProvider>; }

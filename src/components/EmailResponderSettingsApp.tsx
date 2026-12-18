import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Flex, Form, Input, Space, Tag, Typography } from 'antd';
import { FileTextOutlined, SaveOutlined, UploadOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';
import '../styles/email-responder.css';

type Settings = { prompt: string; history: string; fileName: string; updatedAt: string | null };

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
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => { void (async () => { try { const data = await request('/v1/admin/ai/message-settings') as Settings; form.setFieldsValue(data); setFileName(data.fileName || ''); } catch (error) { setFeedback({ type: 'error', text: (error as Error).message }); } finally { setLoading(false); } })(); }, [form]);
  const readFile = async (file: File) => {
    if (file.size > 200_000) { setFeedback({ type: 'error', text: 'Plik może mieć maksymalnie 200 KB.' }); return; }
    const text = await file.text();
    form.setFieldValue('history', text.slice(0, 200_000)); setFileName(file.name); setFeedback(null);
  };
  const save = async (values: Settings) => { setSaving(true); setFeedback(null); try { const data = await request('/v1/admin/ai/message-settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: values.prompt || '', history: values.history || '', fileName }) }); form.setFieldsValue(data); setFileName(data.fileName || ''); setFeedback({ type: 'success', text: 'Ustawienia Email responder zostały zapisane.' }); } catch (error) { setFeedback({ type: 'error', text: (error as Error).message }); } finally { setSaving(false); } };
  return <div className="email-responder-settings" aria-busy={loading || saving}>
    {feedback && <Alert type={feedback.type} showIcon message={feedback.text} closable onClose={() => setFeedback(null)} style={{ marginBottom: 16 }} />}
    <Form form={form} layout="vertical" onFinish={save} disabled={loading || saving} initialValues={{ prompt: '', history: '' }}>
      <Card title={<Space><FileTextOutlined /><span>Styl komunikacji marki</span></Space>} extra={<Tag>Tylko szkic</Tag>} loading={loading}>
        <Form.Item name="prompt" label="Instrukcje dla AI" extra="Opisz ton, zwroty, zasady obsługi i informacje, których AI ma nie obiecywać." rules={[{ max: 10000, message: 'Maksymalnie 10 000 znaków.' }]}><Input.TextArea rows={7} maxLength={10000} showCount placeholder="Np. Pisz rzeczowo i ciepło. Zawsze zwracaj się per Pan/Pani…" /></Form.Item>
      </Card>
      <Card title="Historia wiadomości marki" loading={loading}>
        <Typography.Paragraph type="secondary">Wgraj plik TXT, CSV, JSON lub Markdown z przykładami rozmów. Usuń dane osobowe i numery zamówień przed zapisaniem.</Typography.Paragraph>
        <Flex align="center" gap={12} wrap className="email-responder-upload"><Button size="large" icon={<UploadOutlined />} onClick={() => fileInput.current?.click()}>Wczytaj plik</Button>{fileName ? <Typography.Text className="email-responder-filename"><FileTextOutlined /> {fileName}</Typography.Text> : <Typography.Text type="secondary">TXT, CSV, JSON, MD · do 200 KB</Typography.Text>}</Flex>
        <Form.Item name="history" label="Przykłady rozmów" rules={[{ max: 200000, message: 'Maksymalnie 200 000 znaków.' }]}><Input.TextArea rows={8} maxLength={200000} showCount placeholder="Wczytaj plik lub wklej przykłady wiadomości…" /></Form.Item>
        <input ref={fileInput} hidden type="file" accept=".txt,.csv,.json,.md,text/plain,text/csv,application/json" onChange={event => { const file = event.target.files?.[0]; if (file) void readFile(file); event.currentTarget.value = ''; }} />
      </Card>
      <Flex className="email-responder-footer" justify="space-between" align="center" gap={16} wrap><Typography.Text type="secondary">Sprawdź szkic przed wysłaniem. AI nie wysyła wiadomości automatycznie.</Typography.Text><Button size="large" type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saving}>Zapisz ustawienia</Button></Flex>
    </Form>
  </div>;
}

export default function EmailResponderSettingsApp() { return <AdminAntProvider><EmailResponderSettingsContent /></AdminAntProvider>; }

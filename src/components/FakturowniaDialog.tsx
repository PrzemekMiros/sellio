import { useEffect, useState } from 'react';
import { Alert, Button, Form, Input, Modal, Popconfirm, Space, Tabs, Typography } from 'antd';
import { authenticatedFetch, isDemo } from '../lib/auth';
import { FakturowniaInvoices } from './FakturowniaInvoices';
export default function FakturowniaDialog({ open, onClose, externalId }: { open: boolean; onClose: () => void; externalId?: string }) {
  const [form] = Form.useForm(); const [id, setId] = useState(externalId); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [success, setSuccess] = useState(''); const [ready, setReady] = useState(false);
  const demo = isDemo();
  async function call(path: string, init?: RequestInit) {
    const response = await authenticatedFetch(path, init); const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Nie udało się wykonać operacji.'); return data;
  }
  useEffect(() => {
    if (!open) return;
    setId(externalId); setError(''); setSuccess(''); form.resetFields(); setReady(!externalId);
    if (!externalId || demo) return;
    const controller = new AbortController(); setBusy(true);
    void call(`/v1/admin/fakturownia/accounts/${encodeURIComponent(externalId)}`, { signal: controller.signal }).then(data => { if (!controller.signal.aborted) { form.setFieldsValue(data); setReady(true); } }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [open, externalId, demo, form]);
  async function submit(values: Record<string, string>) {
    if (demo || busy || !ready) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      const data = await call(id ? `/v1/admin/fakturownia/accounts/${encodeURIComponent(id)}` : '/v1/admin/fakturownia/connection', { method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
      setId(data.id); form.setFieldValue('api_token', ''); setSuccess('Połączenie sprawdzone i zapisane. Faktury znajdziesz w zakładce obok.'); window.dispatchEvent(new Event('sellio:integrations-changed'));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Błąd połączenia.'); } finally { setBusy(false); }
  }
  async function disconnect() {
    if (!id || demo || busy) return; setBusy(true); setError('');
    try { await call(`/v1/admin/fakturownia/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' }); window.dispatchEvent(new Event('sellio:integrations-changed')); onClose(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Błąd rozłączania.'); } finally { setBusy(false); }
  }
  return <Modal open={open} onCancel={() => !busy && onClose()} closable={!busy} maskClosable={!busy} footer={null} destroyOnHidden width={960} title={id ? 'Fakturownia — konto i dokumenty' : 'Połącz Fakturownię'}>
    <div className="flex flex-col gap-4">
      {error && <Alert type="error" showIcon message={error} />}{success && <Alert type="success" showIcon message={success} />}
      {demo && <Alert type="info" message="W demo nie zapisujemy danych kont ani nie pobieramy rzeczywistych faktur." />}
      <Tabs items={[{ key: 'settings', label: 'Ustawienia konta', children: <Form form={form} layout="vertical" onFinish={submit} initialValues={{ name: 'Fakturownia' }} disabled={busy || demo || !ready}>
        <Typography.Paragraph>W Fakturowni otwórz Ustawienia → Ustawienia konta → Integracja → Kody autoryzacyjne API. Skopiuj token i wklej go poniżej.</Typography.Paragraph>
        <Form.Item label="Nazwa konta w Sellnexo" name="name" rules={[{ required: true, whitespace: true }]}><Input maxLength={100} placeholder="Np. Faktury — sklep internetowy" /></Form.Item>
        <Form.Item label="Adres konta Fakturowni" name="account_url" rules={[{ required: true }, { type: 'url' }]}><Input disabled={!!id} placeholder="https://twoja-firma.fakturownia.pl" /></Form.Item>
        <Form.Item label="Token API" name="api_token" extra={id ? 'Pozostaw puste, aby zachować zapisany token.' : undefined} rules={[{ required: !id, whitespace: true }]}><Input.Password autoComplete="new-password" maxLength={4096} /></Form.Item>
        <Space wrap><Button type="primary" htmlType="submit" loading={busy}>{id ? 'Sprawdź i zapisz' : 'Sprawdź i połącz'}</Button>{id && <Popconfirm title="Rozłączyć to konto?" description="Dokumenty w Fakturowni pozostaną bez zmian." okText="Rozłącz" cancelText="Anuluj" onConfirm={disconnect}><Button danger>Rozłącz konto</Button></Popconfirm>}</Space>
      </Form> }, { key: 'invoices', label: 'Faktury i PDF', disabled: !id, children: id ? <FakturowniaInvoices accountId={id} demo={demo} /> : null }]} />
    </div>
  </Modal>;
}

import { useState } from 'react';
import { Alert, Button, Form, Input, Modal, Popconfirm, Select, Typography } from 'antd';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';

export type PolkurierStatus = { connected: boolean; canManage: boolean; login?: string; sandbox?: boolean };
const demoKey = 'sellnexo-polkurier-demo';

export class ProviderError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function polkurierApi(method: string, values?: object) {
  if (isLocalPreview()) throw Error('Demo nie łączy się z Polkurierem.');
  const response = await authenticatedFetch('/v1/admin/integrations/polkurier', {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    signal: AbortSignal.timeout(38000),
  });
  if (response.ok && response.headers.get('content-type')?.startsWith('application/pdf')) return response.blob();
  const data = await response.json();
  if (!response.ok) throw new ProviderError(data.error || 'Nie udało się wykonać operacji.', response.status);
  return data;
}

export async function polkurierStatus(method = 'GET', values?: object): Promise<PolkurierStatus> {
  if (!isLocalPreview()) return polkurierApi(method, values);
  if (method === 'PUT') localStorage.setItem(demoKey, '1');
  if (method === 'DELETE') localStorage.removeItem(demoKey);
  return { connected: !!localStorage.getItem(demoKey), canManage: true, sandbox: true, login: 'Demo' };
}

export default function PolkurierSettings({ status, update, close }: {
  status: PolkurierStatus; update: (next: PolkurierStatus) => void; close: () => void;
}) {
  const demo = isLocalPreview();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(!status.connected);
  const [form] = Form.useForm();
  async function save(method: string, values?: object) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await polkurierStatus(method, values);
      form.resetFields();
      update(result);
      setEditing(false);
      if (!result.connected) setOpen(false);
    } catch { setError('Nie potwierdzono operacji. Sprawdź ID konta, token API i środowisko Polkuriera.'); }
    finally { setBusy(false); }
  }
  return <Modal title="Polkurier · Dostawy" open={open} afterClose={close} centered
    onCancel={() => !busy && setOpen(false)} closable={!busy} maskClosable={!busy} footer={null}
    classNames={{ body: 'max-h-[70dvh] overflow-y-auto' }}>
    <div className="grid gap-4">
      {demo && <Alert showIcon type="info" message="Demo korzysta z przykładowych przesyłek. Nie podawaj danych konta." />}
      {error && <Alert type="error" showIcon message={error} />}
      {!status.canManage ? <Alert message="Integracją zarządza właściciel lub administrator firmy." /> :
        editing ? <Form form={form} layout="vertical" disabled={busy} initialValues={{ mode: status.sandbox === false ? "production" : "sandbox", login: status.login }}
          onFinish={({ mode, ...values }) => save('PUT', { ...values, sandbox: mode === 'sandbox' })}>
          {!demo && <>
            <Form.Item name="mode" label="Środowisko" rules={[{ required: true }]}>
              <Select options={[{ value: 'sandbox', label: 'Sandbox · testowe' }, { value: 'production', label: 'Produkcja · rzeczywiste zlecenia' }]} />
            </Form.Item>
            <Form.Item name="login" label="ID konta Polkurier" rules={[{ required: true, pattern: /^\d{1,20}$/, message: 'Podaj numeryczny identyfikator konta.' }]}>
              <Input inputMode="numeric" autoComplete="off" />
            </Form.Item>
            <Form.Item name="token" label="Token API" rules={[{ required: true, whitespace: true, message: 'Podaj token API.' }]}
              extra="W panelu Polkuriera wybierz Ustawienia → Token API. Sandbox wymaga osobnego dostępu.">
              <Input.Password autoComplete="new-password" maxLength={2048} />
            </Form.Item>
          </>}
          <div className="flex flex-wrap gap-2">
            {status.connected && <Button onClick={() => { form.resetFields(); setEditing(false); setError(''); }}>Anuluj</Button>}
            <Button type="primary" htmlType="submit" loading={busy}>{demo ? 'Połącz w demo' : 'Sprawdź i połącz'}</Button>
          </div>
        </Form> : <>
          <Alert type="success" showIcon message={'Połączono · ' + status.login + (demo ? '' : status.sandbox ? ' · Sandbox' : ' · Produkcja')} />
          <Typography.Text type="secondary">Wyceniaj paczki krajowe, sprawdzaj statusy i pobieraj etykiety w zakładce Przesyłki.</Typography.Text>
          <div className="flex flex-wrap gap-2">
            <Popconfirm title="Odłączyć konto Polkurier?" description="Istniejące zlecenia pozostaną w Polkurierze." okText="Odłącz" cancelText="Anuluj" onConfirm={() => save('DELETE')}>
              <Button danger type="text" disabled={busy}>Odłącz</Button>
            </Popconfirm>
            {!demo && <Button disabled={busy} onClick={() => setEditing(true)}>Zmień dane</Button>}
            <Button type="primary" href={(location.pathname.startsWith('/demo/') ? '/demo' : '/admin') + '/przesylki'}>Otwórz przesyłki</Button>
          </div>
        </>}
    </div>
  </Modal>;
}

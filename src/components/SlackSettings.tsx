import { useState } from 'react';
import { Alert, Button, Checkbox, Flex, Form, Input, Modal, Popconfirm, Typography } from 'antd';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';
import { slackEvents, slackTestText, slackWebhook, type SlackEvent, type SlackStatus } from '../lib/slack-events';

const storageKey = 'sellnexo-demo-slack-v1';
type Values = { events: SlackEvent[]; webhook?: string };

export async function slackRequest(method = 'GET', values?: Values): Promise<SlackStatus> {
  if (isLocalPreview()) {
    if (method === 'PUT') localStorage.setItem(storageKey, JSON.stringify(values?.events));
    if (method === 'DELETE') localStorage.removeItem(storageKey);
    const events = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return { connected: !!events.length, canManage: true, events };
  }
  const response = await authenticatedFetch('/v1/admin/integrations/slack', {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok || !Array.isArray(result?.events)) throw Error(result?.error || 'Nie udało się odczytać konfiguracji Slacka.');
  return result;
}

export default function SlackSettings({ status, update, close }: {
  status: SlackStatus; update: (value: SlackStatus) => void; close: () => void;
}) {
  const demo = isLocalPreview();
  const [form] = Form.useForm<Values>();
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ type: 'error' | 'success' | 'info'; message: string }>();
  async function run(method: string, values?: Values) {
    if (busy) return;
    setBusy(method);
    setNotice(undefined);
    try {
      const result = await slackRequest(method, values);
      update(result);
      if (method === 'DELETE') return close();
      if (method === 'POST') {
        setNotice(demo ? { type: 'info', message: slackTestText } : { type: 'success', message: 'Slack potwierdził przyjęcie wiadomości testowej.' });
      } else {
        form.resetFields(['webhook']);
        setNotice({ type: 'success', message: demo ? 'Zapisano ustawienia w demo.' : 'Zapisano ustawienia. Wyślij test, aby sprawdzić połączenie.' });
      }
    } catch (e) { setNotice({ type: 'error', message: (e as Error).message }); }
    finally { setBusy(''); }
  }
  return <Modal open title="Slack · Powiadomienia" centered width={580} onCancel={close} footer={null} closable={!busy} maskClosable={!busy} keyboard={!busy}
    classNames={{ body: 'max-h-[75dvh] overflow-y-auto px-1' }}>
    <Typography.Paragraph type="secondary">Wybierz zdarzenia z Centrum zadań dla jednego kanału firmy. Powiadomienie zawiera rodzaj operacji, wynik, identyfikator zadania i link do panelu.</Typography.Paragraph>
    {demo && <Alert showIcon type="info" className="!mb-4" message="Demo zapisuje wybór lokalnie. Podgląd nie wysyła wiadomości do Slacka." />}
    {!status.canManage && <Alert className="!mb-4" type="info" message="Ustawieniami zarządza właściciel lub administrator firmy." />}
    <Form form={form} name="slack" layout="vertical" disabled={!!busy || !status.canManage} initialValues={{ events: status.connected ? status.events : ['attention'] }}
      onFinish={values => run('PUT', values)}>
      {!demo && <Form.Item name="webhook" label="Adres Incoming Webhook" extra={<Typography.Link href="https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/" target="_blank" rel="noopener noreferrer">Jak utworzyć webhook dla kanału Slack?</Typography.Link>}
        rules={[{ required: !status.connected, message: 'Wprowadź adres webhooka.' }, { pattern: slackWebhook, message: 'Sprawdź adres webhooka Slacka.' }]}>
        <Input.Password autoComplete="new-password" maxLength={512} placeholder={status.connected ? 'Pozostaw puste, aby zachować zapisany adres' : 'https://hooks.slack.com/services/…'} />
      </Form.Item>}
      <Form.Item name="events" label="Zdarzenia" rules={[{ type: 'array', min: 1, required: true, message: 'Wybierz co najmniej jedno zdarzenie.' }]}>
        <Checkbox.Group className="!flex !flex-col gap-3" options={Object.entries(slackEvents).map(([value, label]) => ({ value, label }))} />
      </Form.Item>
      {notice && <Alert showIcon className="!mb-4" {...notice} />}
      {status.canManage && <Flex wrap gap="small">
        <Button type="primary" htmlType="submit" loading={busy === 'PUT'}>Zapisz ustawienia</Button>
        {status.connected && <>
          <Button loading={busy === 'POST'} onClick={() => run('POST')}>{demo ? 'Podgląd testu' : 'Wyślij test na zapisany kanał'}</Button>
          <Popconfirm title="Odłączyć Slack od firmy?" okText="Odłącz" cancelText="Anuluj" onConfirm={() => run('DELETE')}>
            <Button danger loading={busy === 'DELETE'}>Odłącz Slack</Button>
          </Popconfirm>
        </>}
      </Flex>}
    </Form>
  </Modal>;
}

import { useState } from 'react';
import { Alert, Button, Checkbox, Flex, Form, Input, Modal, Popconfirm, Select, Typography } from 'antd';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';
import { activeSlackEvents, slackEvents, slackTestText, slackWebhook, type SlackEvent, type SlackStatus } from '../lib/slack-events';

const storageKey = 'sellnexo-demo-slack-v1';
type Values = { events: SlackEvent[]; webhook?: string; channel?: string };

export async function slackRequest(method = 'GET', values?: Values): Promise<SlackStatus> {
  if (isLocalPreview()) {
    if (method === 'PUT') localStorage.setItem(storageKey, JSON.stringify({ events: values?.events, channel: values?.channel }));
    if (method === 'DELETE') localStorage.removeItem(storageKey);
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    const events = activeSlackEvents(Array.isArray(saved) ? saved : saved?.events);
    return { connected: !!saved, canManage: true, events, channel: saved?.channel || '#sprzedaż', team: 'Demo' };
  }
  const response = await authenticatedFetch('/v1/admin/integrations/slack', {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok || !Array.isArray(result?.events)) throw Error(result?.error || 'Nie udało się odczytać konfiguracji Slacka.');
  return result;
}

export default function SlackSettings({ status, update, close, outcome }: {
  outcome?: string;
  status: SlackStatus; update: (value: SlackStatus) => void; close: () => void;
}) {
  const demo = isLocalPreview();
  const [manual, setManual] = useState(false);
  const [form] = Form.useForm<Values>();
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ type: 'error' | 'success' | 'info'; message: string }>();
  async function connect() {
    if (busy) return;
    const values = await form.validateFields(['events']).catch(() => null);
    if (!values) return;
    setBusy('connect');
    try {
      const response = await authenticatedFetch('/v1/admin/integrations/slack/connect', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: values.events }), signal: AbortSignal.timeout(20000),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'Nie udało się rozpocząć połączenia.');
      const target = new URL(result.url);
      if (target.origin !== 'https://slack.com' || target.pathname !== '/oauth/v2/authorize') throw Error('Nieprawidłowy adres autoryzacji.');
      window.location.assign(target.href);
    } catch (e) { setNotice({ type: 'error', message: (e as Error).message }); setBusy(''); }
  }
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
        setManual(false);
        setNotice({ type: 'success', message: demo ? 'Zapisano ustawienia w demo.' : 'Zapisano ustawienia. Wyślij test, aby sprawdzić połączenie.' });
      }
    } catch (e) { setNotice({ type: 'error', message: (e as Error).message }); }
    finally { setBusy(''); }
  }
  return <Modal open title="Slack · Powiadomienia" centered width={580} onCancel={close} footer={null} closable={!busy} maskClosable={!busy} keyboard={!busy}
    classNames={{ body: 'max-h-[75dvh] overflow-y-auto px-1' }}>
    {status.connected ? <Alert className="!mb-4" type="success" showIcon message={status.channel ? [status.team, status.channel].filter(Boolean).join(' · ') : 'Zapisano webhook Slacka'} />
      : <Typography.Paragraph type="secondary">{demo ? 'Wybierz przykładowy kanał powiadomień.' : 'W Slacku wskaż kanał i zatwierdź dostęp.'}</Typography.Paragraph>}
    {outcome === 'cancelled' && <Alert className="!mb-4" type="info" message="Anulowano łączenie ze Slackiem." />}
    {outcome === 'failed' && <Alert className="!mb-4" type="error" message="Nie udało się połączyć ze Slackiem. Spróbuj ponownie." />}
    {demo && <Alert showIcon type="info" className="!mb-4" message="Demo zapisuje wybór lokalnie. Podgląd nie wysyła wiadomości do Slacka." />}
    {!status.canManage && <Alert className="!mb-4" type="info" message="Ustawieniami zarządza właściciel lub administrator firmy." />}
    <Form form={form} name="slack" layout="vertical" disabled={!!busy || !status.canManage} initialValues={{ channel: status.channel, events: status.events }}
      onFinish={values => run('PUT', values)}>
      {demo && <Form.Item name="channel" label="Kanał Slack"><Select options={['#sprzedaż', '#magazyn', '#obsługa-klienta'].map(value => ({ value, label: value }))} /></Form.Item>}
      {!demo && status.canManage && <>
        {!status.oauthReady && !status.connected && <Alert className="!mb-3" showIcon type="info" message="Połączenie jednym kliknięciem wymaga konfiguracji aplikacji Slack na serwerze. Możesz użyć webhooka." />}
        {status.oauthReady && !manual && <Button className="!mb-4" type={status.connected ? 'default' : 'primary'} block
          icon={<img src="/brands/slack-logo.svg" alt="" width={20} height={20} />} loading={busy === 'connect'} onClick={connect}>
          {status.connected ? 'Zmień kanał w Slacku' : 'Połącz ze Slackiem'}
        </Button>}
        <Button type="link" className="!mb-2 !px-0" onClick={() => { form.resetFields(['webhook']); setManual(!manual); }}>
          {manual ? 'Ukryj konfigurację ręczną' : 'Użyj webhooka ręcznie'}
        </Button>
      </>}
      {!demo && manual && <Form.Item preserve={false} name="webhook" label="Adres Incoming Webhook" extra={<Typography.Link href="https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/" target="_blank" rel="noopener noreferrer">Jak utworzyć webhook dla kanału Slack?</Typography.Link>}
        rules={[{ required: !status.connected, message: 'Wprowadź adres webhooka.' }, { pattern: slackWebhook, message: 'Sprawdź adres webhooka Slacka.' }]}>
        <Input.Password autoComplete="new-password" maxLength={512} placeholder={status.connected ? 'Pozostaw puste, aby zachować zapisany adres' : 'https://hooks.slack.com/services/…'} />
      </Form.Item>}
      <Form.Item name="events" label="Powiadomienia" extra="Możesz połączyć Slack teraz, a powiadomienia włączyć później.">
        <Checkbox.Group className="!flex !flex-col gap-3" options={Object.entries(slackEvents).map(([value, label]) => ({ value, label }))} />
      </Form.Item>
      {notice && <Alert showIcon className="!mb-4" {...notice} />}
      {status.canManage && <Flex wrap gap="small">
        {(demo || status.connected || manual) && <Button type="primary" htmlType="submit" loading={busy === 'PUT'}>Zapisz ustawienia</Button>}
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

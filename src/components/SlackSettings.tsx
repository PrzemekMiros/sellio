import { useState } from 'react';
import { Alert, Button, Checkbox, Form, Input, Modal, Popconfirm, Select, Tag, Typography } from 'antd';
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
  const [open, setOpen] = useState(true);
  const [manual, setManual] = useState(false);
  const [form] = Form.useForm<Values>();
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ type: 'error' | 'success' | 'info'; message: string }>();
  async function connect(channels = !!status.channelAccess) {
    if (busy) return;
    setBusy('connect');
    setNotice(undefined);
    try {
      const response = await authenticatedFetch('/v1/admin/integrations/slack/connect', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: form.getFieldValue('events') ?? [], ...(channels ? { channels } : {}) }), signal: AbortSignal.timeout(20000),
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
      if (method === 'DELETE') return setOpen(false);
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
  const canSave = status.canManage && (demo || status.connected || manual);
  const actions = canSave && <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
    {status.connected && <>
      <Popconfirm title="Odłączyć Slack od firmy?" okText="Odłącz" cancelText="Anuluj" onConfirm={() => run('DELETE')}>
        <Button type="text" danger className="sm:!mr-auto" disabled={!!busy} loading={busy === 'DELETE'}>Odłącz Slack</Button>
      </Popconfirm>
      <Button disabled={!!busy} loading={busy === 'POST'} onClick={() => run('POST')}>
        {demo ? 'Podgląd testu' : 'Wyślij test'}
      </Button>
    </>}
    <Button type="primary" disabled={!!busy} loading={busy === 'PUT'} onClick={() => form.submit()}>Zapisz ustawienia</Button>
  </div>;

  return <Modal open={open} afterClose={close} onCancel={() => setOpen(false)} centered width={580}
    title={<div className="flex items-center gap-3 pr-6">
      <img src="/brands/slack-logo.svg" alt="" width={24} height={24} />
      <span>Slack · Powiadomienia</span>
    </div>}
    footer={actions || null} closable={!busy} maskClosable={!busy} keyboard={!busy}
    classNames={{ content: '!p-0 flex flex-col max-h-[calc(100dvh-64px)]', body: 'min-h-0 overflow-y-auto', footer: '!mt-0' }}>
    {status.connected ? <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-solid border-[var(--border)] p-3">
      <div className="flex min-w-0 flex-col items-start gap-1">
        <Tag color="success" bordered={false}>Połączono</Tag>
        <Typography.Text strong className="break-all">{status.channel ? [status.team, status.channel].filter(Boolean).join(' · ') : 'Zapisano webhook Slacka'}</Typography.Text>
      </div>
      {!demo && status.canManage && !manual && <Button disabled={!!busy} loading={busy === 'connect'} onClick={() => connect()}>Zmień kanał</Button>}
    </div> : <Typography.Paragraph type="secondary">{demo ? 'Wybierz przykładowy kanał powiadomień.' : 'Zaloguj się do Slacka, wybierz kanał i zatwierdź dostęp.'}</Typography.Paragraph>}
    {outcome === 'cancelled' && <Alert className="!mb-4" type="info" message="Anulowano łączenie ze Slackiem." />}
    {outcome === 'failed' && <Alert className="!mb-4" type="error" message="Nie udało się połączyć ze Slackiem. Spróbuj ponownie." />}
    {demo && <Alert showIcon type="info" className="!mb-4" message="Demo zapisuje wybór lokalnie. Podgląd nie wysyła wiadomości do Slacka." />}
    {!status.canManage && <Alert className="!mb-4" type="info" message="Ustawieniami zarządza właściciel lub administrator firmy." />}
    <Form form={form} name="slack" layout="vertical" disabled={!!busy || !status.canManage} initialValues={{ channel: status.channel, events: status.events }}
      onFinish={values => run('PUT', values)}>
      {demo && <Form.Item name="channel" label="Kanał Slack"><Select options={['#sprzedaż', '#magazyn', '#obsługa-klienta'].map(value => ({ value, label: value }))} /></Form.Item>}
      {!demo && status.canManage && <>
        {!status.connected && !manual && <Button aria-label="Połącz" className="!mb-2" type="primary" block loading={busy === 'connect'} onClick={() => connect()}>Połącz</Button>}
        {status.connected && !manual && (status.channelAccess
          ? <Typography.Paragraph type="secondary">Kanał dla każdej reguły wybierzesz w automatycznych akcjach zamówień i produktów.</Typography.Paragraph>
          : <Button block className="!mb-2" onClick={() => connect(true)} loading={busy === 'connect'}>Włącz wybór kanałów w regułach</Button>)}
        <Button aria-expanded={manual} type="link" className="!mb-2 !px-0" onClick={() => { setNotice(undefined); form.resetFields(['webhook']); setManual(!manual); }}>
          {manual ? 'Ukryj konfigurację ręczną' : 'Użyj webhooka ręcznie'}
        </Button>
      </>}
      {manual && status.channelAccess && <Alert type="warning" showIcon className="!mb-3" message="Zapisanie nowego webhooka wyłączy wysyłkę do kanałów wybranych w regułach." />}
      {!demo && manual && <Form.Item preserve={false} name="webhook" label="Adres Incoming Webhook" extra={<Typography.Link href="https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/" target="_blank" rel="noopener noreferrer">Jak utworzyć webhook dla kanału Slack?</Typography.Link>}
        rules={[{ required: !status.connected, message: 'Wprowadź adres webhooka.' }, { pattern: slackWebhook, message: 'Sprawdź adres webhooka Slacka.' }]}>
        <Input.Password autoComplete="new-password" maxLength={512} placeholder={status.connected ? 'Pozostaw puste, aby zachować zapisany adres' : 'https://hooks.slack.com/services/…'} />
      </Form.Item>}
      {notice && <Alert showIcon className="!mb-4" {...notice} />}
      <Form.Item name="events" className="!mb-0" label={<strong>Powiadomienia</strong>} extra={status.connected ? 'Odznacz wszystkie opcje, aby wstrzymać alerty z Centrum zadań.' : 'Powiadomienia możesz włączyć później.'}>
        <Checkbox.Group className="!flex !flex-col gap-3" options={Object.entries(slackEvents).map(([value, label]) => ({ value, label }))} />
      </Form.Item>
    </Form>
  </Modal>;
}

import InpostPanel from './InpostPanel';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, Empty, Form, Input, InputNumber, Modal, Popconfirm, Skeleton, Table, Tag, Timeline, Typography } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { ProviderError, polkurierApi, polkurierStatus, type PolkurierStatus } from '../lib/polkurier-client';

type Account = PolkurierStatus & { demo: boolean };
type Price = { code: string; name: string; gross: number };
type Shipment = { number: string; status: string; labels: string; date: string; courier: string; gross: number };
type Tracking = { status: string; events: { date: string; text: string; location?: string }[] };
const money = (n: number) => Number.isFinite(n) ? n.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' }) : '—';
const demoRows: Shipment[] = [
  { number: 'DEMO-101', labels: 'TEST-001', courier: 'DPD', status: 'W przewozie', gross: 21.86, date: '2026-08-03' },
  { number: 'DEMO-102', labels: 'TEST-002', courier: 'DHL', status: 'Doręczona', gross: 18.45, date: '2026-08-02' },
];
const request = (account: Account, action: string, values: object = {}) =>
  polkurierApi('POST', { ...values, action, login: account.login, sandbox: account.sandbox });

const fields = [
  ['person', 'Imię i nazwisko', 35], ['company', 'Firma', 35], ['street', 'Ulica', 40],
  ['housenumber', 'Nr domu', 5], ['flatnumber', 'Nr lokalu', 5], ['postcode', 'Kod pocztowy', 6],
  ['city', 'Miejscowość', 35], ['phone', 'Telefon', 9], ['email', 'E-mail', 100],
] as const;
function Address({ side }: { side: 'sender' | 'recipient' }) {
  return <section className="min-w-0">
    <Typography.Title level={5}>{side === 'sender' ? 'Nadawca' : 'Odbiorca'}</Typography.Title>
    <div className="grid grid-cols-2 gap-x-3">
      {fields.map(([name, label, max]) => <Form.Item key={name} name={[side, name]} label={label}
        className={['housenumber','flatnumber','postcode','city'].includes(name) ? '' : 'col-span-2'}
        rules={[{ required: name !== 'company' && name !== 'flatnumber', whitespace: true, message: 'Uzupełnij pole.' },
          ...(name === 'postcode' ? [{ pattern: /^\d{2}-\d{3}$/, message: 'Format 00-000' }] :
            name === 'phone' ? [{ pattern: /^\d{9}$/, message: 'Wpisz 9 cyfr.' }] :
            name === 'email' ? [{ type: 'email' as const, message: 'Sprawdź adres e-mail.' }] : [])]}>
        <Input maxLength={max} />
      </Form.Item>)}
    </div>
  </section>;
}
const sample = { person: 'Jan Testowy', city: 'Poznań', postcode: '60-001', street: 'Testowa', housenumber: '1', email: 'test@example.invalid', phone: '123456789' };
function NewShipment({ account, close, done }: { account: Account; close: () => void; done: (message: string) => void }) {
  const [form] = Form.useForm();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [prices, setPrices] = useState<Price[]>();
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  async function submit(price?: Price) {
    if (busy || uncertain || (price && account.demo)) return;
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    setBusy(true);
    setError('');
    try {
      if (price) {
        const result = await request(account, 'create', { ...values, code: price.code, gross: price.gross, confirm: true });
        done('Utworzono zlecenie ' + result.number + ' · ' + money(result.gross) + (result.paid ? ' · opłacone' : ' · sprawdź płatność w Polkurierze'));
        setOpen(false);
      } else {
        const rates = account.demo ? demoRows.map(row => ({ code: row.courier, name: row.courier, gross: row.gross }))
          : (await request(account, 'quote', values)).prices;
        setPrices(rates);
      }
    } catch (e) {
      const message = (e as Error).message;
      if (price && !(e instanceof ProviderError && e.status === 400)) {
        setUncertain(true);
        setError('Nie potwierdzono nadania. Sprawdź listę zleceń w Polkurierze przed kolejną próbą.');
      } else setError(message);
      setPrices(undefined);
    } finally { setBusy(false); }
  }
  return <Modal title="Nowa przesyłka krajowa · Polkurier" centered width={880} open={open} afterClose={close}
    closable={!busy} maskClosable={false} keyboard={!busy} onCancel={() => !busy && setOpen(false)}
    classNames={{ content: 'flex flex-col max-h-[calc(100dvh-48px)] max-sm:p-0!', body: 'min-h-0 overflow-y-auto', footer: 'shrink-0' }}
    footer={<div className="grid gap-3">
      {error && <Alert showIcon type="error" message={error} />}
      {prices && !prices.length && <Alert type="info" message="Brak ofert dla tej paczki bez zamawiania podjazdu." />}
      {!!prices?.length && <div className="grid max-h-[22dvh] gap-2 overflow-auto">
        {prices.map(p => <div key={p.code} className="flex flex-wrap items-center justify-between gap-2">
          <Typography.Text strong>{p.name} · {money(p.gross)} brutto</Typography.Text>
          {!account.demo && <Popconfirm title={account.sandbox ? 'Utworzyć zlecenie testowe?' : 'Potwierdź płatne zlecenie'}
            description={p.name + ' · ' + money(p.gross) + ' brutto. Bez podjazdu kuriera.'}
            okText={account.sandbox ? 'Utwórz' : 'Zamawiam i płacę'} cancelText="Anuluj"
            onOpenChange={setConfirmed} onConfirm={() => submit(p)}>
            <Button disabled={busy || uncertain}>Wybierz</Button>
          </Popconfirm>}
        </div>)}
      </div>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button disabled={busy} onClick={() => setOpen(false)}>Zamknij</Button>
        <Button type="primary" loading={busy} disabled={uncertain || confirmed} onClick={() => submit()}>Wyceń przesyłkę</Button>
      </div>
    </div>}>
    <Alert showIcon className="!mb-4" type={account.sandbox ? 'info' : 'warning'}
      message={account.demo ? 'Demo · przykładowe ceny bez nadania. Używaj fikcyjnych danych.' :
        account.sandbox ? 'Sandbox · zlecenia testowe' : 'Produkcja · potwierdzone nadanie generuje koszt.'}
      description="Jedna standardowa paczka w Polsce. Podjazd kuriera organizujesz osobno." />
    <Form form={form} layout="vertical" disabled={busy || uncertain || confirmed} scrollToFirstError
      onValuesChange={() => { setPrices(undefined); setError(''); }}
      initialValues={account.demo ? { reference: 'DEMO-103', description: 'Książki', length: 30, width: 20, height: 10, weight: 5,
        sender: { ...sample, postcode: '63-400', city: 'Ostrów Wielkopolski' }, recipient: sample } : undefined}>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Form.Item label="Unikalny numer przesyłki w Sellnexo" name="reference" rules={[{ required: true, whitespace: true, message: 'Wpisz unikalny numer.' }]}>
          <Input maxLength={50} placeholder="np. ZAM-123-1" />
        </Form.Item>
        <Form.Item label="Zawartość" name="description" rules={[{ required: true, pattern: /[\p{L}\p{N}]/u, message: 'Opisz zawartość.' }]}><Input maxLength={30} /></Form.Item>
      </div>
      <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-4">
        {Object.entries({ length: 'Długość (cm)', width: 'Szerokość (cm)', height: 'Wysokość (cm)', weight: 'Waga (kg)' }).map(([name,label]) =>
          <Form.Item key={name} name={name} label={label} rules={[{ required: true, message: 'Podaj wartość.' }]}>
            <InputNumber min={name === 'weight' ? 0.001 : 1} precision={name === 'weight' ? 3 : 0} decimalSeparator="," className="!w-full" />
          </Form.Item>)}
      </div>
      <div className="grid gap-x-6 md:grid-cols-2"><Address side="sender" /><Address side="recipient" /></div>
    </Form>
  </Modal>;
}

function Orders({ account }: { account: Account }) {
  const [query, setQuery] = useState({ page: 1, search: '' });
  const [list, setList] = useState<{ total: number; rows: Shipment[] }>({ total: 0, rows: [] });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(true);
  const [action, setAction] = useState('');
  const [create, setCreate] = useState(false);
  const [tracking, setTracking] = useState<Tracking & { number: string }>();
  useEffect(() => {
    let current = true;
    setBusy(true);
    setError('');
    const rows = demoRows.filter(r => (r.number + ' ' + r.labels).toLowerCase().includes(query.search.toLowerCase()));
    const result = account.demo ? Promise.resolve({ total: rows.length, rows }) : request(account, 'list', query);
    result.then(data => { if (current) setList(data); })
      .catch(() => { if (current) { setList({ total: 0, rows: [] }); setError('Nie udało się pobrać zleceń. Sprawdź połączenie w Integracjach.'); } })
      .finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [account, query]);

  async function inspect(row: Shipment, kind: 'label' | 'status') {
    setAction(kind + row.number);
    setError('');
    try {
      if (kind === 'status') {
        const data = account.demo ? { status: row.status, events: [{ date: row.date, text: row.status }] }
          : await request(account, kind, { number: row.number });
        setTracking({ ...data, number: row.number });
      } else {
        const pdf = await request(account, kind, { number: row.number });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(pdf);
        link.download = 'Polkurier-' + row.number + '.pdf';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }
    } catch (e) { setError(e instanceof ProviderError ? e.message : 'Nie udało się pobrać danych przesyłki.'); }
    finally { setAction(''); }
  }

  return <Card className="min-w-0">
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><Typography.Text strong>Polkurier</Typography.Text>
          <Tag color={account.sandbox ? 'blue' : 'green'}>{account.demo ? 'Demo' : account.sandbox ? 'Sandbox' : 'Produkcja'}</Tag>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={<ReloadOutlined />} disabled={busy} onClick={() => setQuery({ ...query })}>Odśwież</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreate(true)}>Nowa przesyłka</Button>
        </div>
      </div>
      <Input.Search className="max-w-md" aria-label="Szukaj przesyłki" placeholder="Numer zlecenia lub listu przewozowego"
        maxLength={80} allowClear onSearch={search => setQuery({ page: 1, search: search.trim() })} />
      {notice && <Alert showIcon type="success" message={notice} />}
      {error && <Alert showIcon type="error" message={error} />}
      <Table<Shipment> className="min-w-0" rowKey="number" loading={busy} dataSource={list.rows} scroll={{ x: 900 }}
        pagination={{ current: query.page, total: list.total, pageSize: 20, showSizeChanger: false, hideOnSinglePage: true,
          onChange: page => setQuery({ ...query, page }) }}
        locale={{ emptyText: busy ? null : 'Brak przesyłek' }}
        columns={[
          { title: 'Zlecenie', dataIndex: 'number' },
          { title: 'Data', dataIndex: 'date', render: (date: string) => date?.slice(0, 10) },
          { title: 'Przewoźnik', dataIndex: 'courier' },
          { title: 'List przewozowy', dataIndex: 'labels' },
          { title: 'Status', dataIndex: 'status' },
          { title: 'Brutto', dataIndex: 'gross', render: money },
          { title: 'Akcje', render: (_, row) => <div className="flex gap-2">
            <Button disabled={!!action} loading={action === 'status' + row.number} onClick={() => inspect(row, 'status')}>Śledź</Button>
            <Button disabled={account.demo || !!action} loading={action === 'label' + row.number} onClick={() => inspect(row, 'label')}>Etykieta PDF</Button>
          </div> },
        ]} />
    </div>
    {create && <NewShipment account={account} close={() => setCreate(false)}
      done={text => { setNotice(text); setQuery({ page: 1, search: '' }); }} />}
    <Modal open={!!tracking} title={'Przesyłka ' + (tracking?.number ?? '')} onCancel={() => setTracking(undefined)}
      footer={null} centered classNames={{ body: 'max-h-[70dvh] overflow-y-auto' }}>
      <Typography.Paragraph strong>{tracking?.status}</Typography.Paragraph>
      <Timeline className="!mt-5" items={tracking?.events.map(event => ({ children: [event.date, event.text, event.location].filter(Boolean).join(' · ') }))} />
    </Modal>
  </Card>;
}

export default function Shipments({ demo }: { demo: boolean }) {
  const [account, setAccount] = useState<Account>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    polkurierStatus().then(status => setAccount({ ...status, demo })).catch(() => setFailed(true));
  }, [demo]);
  return <AdminAntProvider>
    <InpostPanel demo={demo} />
    {failed ? <Alert type="error" message="Nie udało się sprawdzić połączenia z Polkurierem." /> :
      !account ? <Skeleton active /> : !account.canManage ? <Alert type="info" message="Przesyłki Polkurier są dostępne dla administratora lub właściciela." /> :
      !account.connected ? <Card><Empty description="Połącz konto Polkurier, aby wyceniać i nadawać przesyłki.">
        <Button type="primary" href={(demo && location.pathname.startsWith('/demo/') ? '/demo' : '/admin') + '/integracje'}>Przejdź do integracji</Button>
      </Empty></Card> : <Orders account={account} />}
  </AdminAntProvider>;
}

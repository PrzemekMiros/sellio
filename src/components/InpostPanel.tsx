import { useEffect, useState } from 'react';
import { Alert, Button, Card, Collapse, Form, Input, Popconfirm, Select, Space, Steps, Table, Tag, Typography } from 'antd';
import { authenticatedFetch } from '../lib/auth';
const endpoint = '/v1/admin/integrations/inpost';
type Account = { id: string; organization: string; sandbox: boolean; name: string };
type Organization = { id: string; name: string };
type Shipment = { id: number; tracking_number?: string; reference?: string; status: string };
export default function InpostPanel({ demo = false }: { demo?: boolean }) {
  const [accounts, setAccounts] = useState<Account[]>([]), [selected, setSelected] = useState('');
  const [rows, setRows] = useState<Shipment[]>([]), [organizations, setOrganizations] = useState<Organization[]>([]);
  const [error, setError] = useState(''), [success, setSuccess] = useState(''), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false);
  const [adding, setAdding] = useState(false), [verified, setVerified] = useState(false), [page, setPage] = useState(1), [count, setCount] = useState(0);
  const [form] = Form.useForm();
  const environment = Form.useWatch('environment', form);
  async function call(path = '', init?: RequestInit) {
    const response = await authenticatedFetch(endpoint + path, init);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Nie udało się połączyć z InPost.');
    return data;
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(''); setSuccess('');
    try { await action(); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Błąd InPost.'); }
    finally { setBusy(false); }
  }
  async function load() {
    await run(async () => { const data = await call(); setAccounts(data.accounts); setSelected(data.accounts[0]?.id || ''); setLoaded(true); });
  }
  useEffect(() => { if (!demo) void load(); }, [demo]);
  async function discover() {
    const values = await form.validateFields(['token', 'environment']);
    await run(async () => {
      const data = await call('?action=discover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: values.token, sandbox: values.environment === 'sandbox' }) });
      if (!data.organizations?.length) throw new Error('Token działa, ale nie ma dostępu do organizacji. Sprawdź konto w Managerze Paczek.');
      setOrganizations(data.organizations); setVerified(true);
      form.setFieldsValue({ organization: data.organizations[0].id, name: data.organizations[0].name });
    });
  }
  async function connect() {
    const values = await form.validateFields();
    await run(async () => {
      const sandbox = values.environment === 'sandbox';
      const data = await call('', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...values, sandbox }) });
      setAccounts(data.accounts); setSelected(`${sandbox ? 'test' : 'live'}-${values.organization}`); setRows([]); setCount(0);
      setAdding(false); setVerified(false); form.resetFields(); setSuccess('Konto InPost zostało połączone. Możesz pobrać jego przesyłki i etykiety.');
    });
  }
  async function shipments(next = 1) {
    await run(async () => { const data = await call(`?action=shipments&account=${encodeURIComponent(selected)}&page=${next}`); setRows(data.items || []); setCount(data.count || 0); setPage(next); });
  }
  async function label(id: number) {
    await run(async () => {
      const response = await authenticatedFetch(endpoint + `?action=label&account=${encodeURIComponent(selected)}&id=${id}`);
      if (!response.ok) throw new Error((await response.json()).error || 'Nie można pobrać etykiety.');
      const url = URL.createObjectURL(await response.blob()), link = document.createElement('a');
      link.href = url; link.download = `inpost-${id}.pdf`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  return <Card title="Konta InPost" style={{ marginTop: 16 }} extra={<Tag>{accounts.length} połączonych kont</Tag>}>
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      {error && <Alert type="error" showIcon message={error} action={!loaded && <Button onClick={() => void load()}>Spróbuj ponownie</Button>} />}
      {success && <Alert type="success" showIcon message={success} />}
      {demo ? <Alert type="info" message="Konta InPost możesz podłączyć w panelu rzeczywistej firmy." /> : <>
        <Typography.Paragraph>Dodaj konta używane przez Twoją firmę. Każde może mieć własną nazwę, token i organizację InPost.</Typography.Paragraph>
        {!adding && <Button type="primary" disabled={busy || !loaded} onClick={() => { setAdding(true); setVerified(false); form.resetFields(); }}>Dodaj konto InPost</Button>}
        {adding && <>
          <Steps size="small" current={verified ? 1 : 0} items={[{ title: 'Wklej token z InPost' }, { title: 'Wybierz konto i połącz' }]} />
          <Alert type="info" showIcon message="Skąd wziąć token?" description={<ol><li>Otwórz <a href={environment === 'sandbox' ? 'https://sandbox-manager.paczkomaty.pl/' : 'https://manager.paczkomaty.pl/'} target="_blank" rel="noopener noreferrer">Manager Paczek InPost</a> i zaloguj się.</li><li>Wejdź w „Moje konto” → „API” i wygeneruj lub skopiuj token ShipX. Jeśli nie możesz go wygenerować, uzupełnij dane firmy i dane do faktury.</li><li>Wklej token poniżej. Dostępne organizacje znajdziemy automatycznie.</li></ol>} />
          <Form form={form} layout="vertical" disabled={busy} initialValues={{ environment: 'production' }} onValuesChange={changed => { if ('token' in changed || 'environment' in changed) { setVerified(false); setOrganizations([]); form.setFieldsValue({ organization: undefined }); } }}>
            <Form.Item name="token" label="Token ShipX skopiowany z InPost" rules={[{ required: true, whitespace: true, message: 'Wklej token z Managera Paczek.' }]}><Input.Password autoComplete="new-password" maxLength={4096} /></Form.Item>
            <Collapse items={[{ key: 'advanced', forceRender: true, label: 'Ustawienia testowe (opcjonalne)', children: <Form.Item name="environment" label="Rodzaj konta"><Select options={[{ value: 'production', label: 'Zwykłe konto — prawdziwe przesyłki' }, { value: 'sandbox', label: 'Sandbox — konto testowe' }]} /></Form.Item> }]} />
            {!verified ? <Button style={{ marginTop: 16 }} type="primary" loading={busy} onClick={() => void discover().catch(() => {})}>Sprawdź token i znajdź konta</Button> : <>
              <Form.Item name="organization" label="Organizacja InPost" rules={[{ required: true }]}><Select options={organizations.map(item => ({ value: item.id, label: `${item.name} (ID ${item.id})` }))} /></Form.Item>
              <Form.Item name="name" label="Nazwa konta w Sellnexo" extra="Np. Magazyn Warszawa lub Sklep internetowy." rules={[{ required: true, whitespace: true }]}><Input maxLength={100} /></Form.Item>
              <Typography.Paragraph type="secondary">Ponowne połączenie tej samej organizacji zaktualizuje jej token i nazwę. Pozostałe konta pozostaną podłączone.</Typography.Paragraph>
              <Button type="primary" loading={busy} onClick={() => void connect().catch(() => {})}>Połącz konto</Button>
            </>}
            <Button disabled={busy} onClick={() => { setAdding(false); setVerified(false); form.resetFields(); }}>Anuluj</Button>
          </Form>
        </>}
        {!!accounts.length && <>
          <Space wrap><Select aria-label="Konto InPost" style={{ minWidth: 240, maxWidth: '100%' }} value={selected} disabled={busy} onChange={value => { setSelected(value); setRows([]); setCount(0); setPage(1); }} options={accounts.map(account => ({ value: account.id, label: `${account.name} · ${account.sandbox ? 'Testowe' : 'Produkcyjne'} · ${account.organization}` }))} />
            <Button disabled={busy} onClick={() => void shipments()}>Pobierz przesyłki</Button>
            <Popconfirm title="Rozłączyć wybrane konto InPost?" description="Pozostałe konta i przesyłki w InPost pozostaną dostępne." okText="Rozłącz" cancelText="Anuluj" onConfirm={() => run(async () => { const data = await call(`?account=${encodeURIComponent(selected)}`, { method: 'DELETE' }); setAccounts(data.accounts); setSelected(data.accounts[0]?.id || ''); setRows([]); setCount(0); })}><Button danger disabled={busy}>Rozłącz konto</Button></Popconfirm>
          </Space>
          <Table<Shipment> rowKey="id" loading={busy} dataSource={rows} scroll={{ x: 650 }} pagination={{ current: page, total: count, pageSize: 25, showSizeChanger: false, onChange: next => void shipments(next) }} columns={[{ title: 'Numer', dataIndex: 'tracking_number' }, { title: 'Referencja', dataIndex: 'reference' }, { title: 'Status', dataIndex: 'status' }, { title: 'Etykieta', render: (_, row) => <Button disabled={busy || !row.tracking_number} onClick={() => void label(row.id)}>PDF</Button> }]} />
        </>}
      </>}
    </Space>
  </Card>;
}


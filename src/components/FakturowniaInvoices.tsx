import { useEffect, useState } from 'react';
import { Alert, Button, Card, Empty, Select, Space, Table, Tag, Typography } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';
type Account = { external_id: string; name: string; provider: string };
type Invoice = { id: number; number: string; buyer_name: string; issue_date: string; price_gross: string; currency: string; status: string; kind: string };
const statusNames: Record<string, string> = { issued: 'Wystawiona', sent: 'Wysłana', paid: 'Opłacona', partial: 'Częściowo opłacona', rejected: 'Odrzucona' };
export function FakturowniaInvoices({ accountId, demo = false }: { accountId?: string; demo?: boolean }) {
  const [accounts, setAccounts] = useState<Account[]>([]), [selected, setSelected] = useState(accountId || '');
  const [rows, setRows] = useState<Invoice[]>([]), [page, setPage] = useState(1), [more, setMore] = useState(false);
  const [accountsReload, setAccountsReload] = useState(0);
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [reload, setReload] = useState(0), [downloading, setDownloading] = useState<number>();
  useEffect(() => {
    setSelected(accountId || ''); setPage(1); setRows([]);
    if (accountId || demo) return;
    const controller = new AbortController();
    void authenticatedFetch('/v1/admin/integrations/stores', { signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok || !Array.isArray(data)) throw new Error('Nie udało się pobrać kont Fakturowni.');
      if (!controller.signal.aborted) { const list = data.filter((item: Account) => item.provider === 'fakturownia'); setAccounts(list); setSelected(list[0]?.external_id || ''); }
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [accountId, demo, accountsReload]);
  useEffect(() => {
    setRows([]); setMore(false);
    if (!selected || demo) return;
    const controller = new AbortController(); setLoading(true); setError('');
    void authenticatedFetch(`/v1/admin/fakturownia/accounts/${encodeURIComponent(selected)}/invoices?page=${page}`, { signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Nie udało się pobrać faktur.');
      if (!controller.signal.aborted) { setRows(data.invoices); setMore(data.has_more); }
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selected, page, reload, demo]);
  async function pdf(invoice: Invoice) {
    if (downloading !== undefined || demo) return;
    setDownloading(invoice.id); setError('');
    try {
      const response = await authenticatedFetch(`/v1/admin/fakturownia/accounts/${encodeURIComponent(selected)}/invoices/${invoice.id}/pdf`);
      if (!response.ok) throw new Error((await response.json()).error || 'Nie udało się pobrać PDF.');
      const url = URL.createObjectURL(await response.blob()), link = document.createElement('a');
      link.href = url; link.download = `faktura-${invoice.id}.pdf`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Błąd pobierania PDF.'); }
    finally { setDownloading(undefined); }
  }
  return <div className="flex min-w-0 flex-col gap-4">
    {demo ? <Alert type="info" message="Faktury Fakturowni są dostępne po podłączeniu rzeczywistego konta." /> : <>
      <Space wrap>{!accountId && <Select aria-label="Konto Fakturowni" className="min-w-60 max-w-full" placeholder="Wybierz konto Fakturowni" value={selected || undefined} disabled={loading} options={accounts.map(account => ({ value: account.external_id, label: account.name }))} onChange={value => { setRows([]); setMore(false); setSelected(value); setPage(1); }} />}<Button disabled={loading} onClick={() => { if (!selected) setAccountsReload(value => value + 1); else setReload(value => value + 1); }}>Odśwież</Button></Space>
      {error && <Alert type="error" showIcon message={error} />}
      {!selected ? <Empty description="Podłącz konto Fakturowni w Integracjach, aby przeglądać dokumenty." /> : <>
        <Table<Invoice> rowKey="id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: 760 }} columns={[
          { title: 'Numer', dataIndex: 'number' }, { title: 'Nabywca', dataIndex: 'buyer_name' }, { title: 'Data wystawienia', dataIndex: 'issue_date' },
          { title: 'Brutto', render: (_, row) => `${row.price_gross} ${row.currency}` }, { title: 'Status', render: (_, row) => <Tag>{statusNames[row.status] || row.status}</Tag> },
          { title: 'Dokument', render: (_, row) => <Button loading={downloading === row.id} disabled={downloading !== undefined} onClick={() => void pdf(row)}>Pobierz PDF</Button> },
        ]} locale={{ emptyText: 'Brak dokumentów na tej stronie.' }} />
        <Space><Button disabled={loading || page === 1} onClick={() => setPage(value => value - 1)}>Poprzednia</Button><Typography.Text>Strona {page}</Typography.Text><Button disabled={loading || !more} onClick={() => setPage(value => value + 1)}>Następna</Button></Space>
      </>}
    </>}
  </div>;
}
export default function FakturowniaInvoicesPanel({ demo = false }: { demo?: boolean }) {
  return <AdminAntProvider><Card title="Faktury z Fakturowni" className="mb-4"><FakturowniaInvoices demo={demo} /></Card></AdminAntProvider>;
}

import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Empty, Input, Select, Statistic, Table, Tag, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';
import { useTablePreference } from '../lib/use-table-preference';


type Activity = { id?: string; created_at?: string; action?: string; module?: string; type?: string; status?: string; details?: string; user_email?: string };
const typeLabels: Record<string, string> = { user: 'Użytkownik', system: 'System', sync: 'Synchronizacja', error: 'Błąd' };
const date = (value?: string) => { const parsed = new Date(value || 0); return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }); };

function describeAction(value?: string) {
  const match = String(value || '').match(/^(.*?)(\d+)$/);
  if (!match) return value || 'Nieopisane działanie';
  const label = match[1];
  if (/^(Trw|Zako|W kolej|Szkice|B)/.test(label)) return `Wybrano status ofert: ${label} (${match[2]})`;
  return value || 'Nieopisane działanie';
}

export default function ActivityHistory() {
  const [events, setEvents] = useState<Activity[]>([]);
  const [search, setSearch] = useState('');
  const [type, setType] = useTablePreference('eventType', '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const load = async () => {
    setLoading(true); setError('');
    try {
      const all: Activity[] = [];
      let offset = 0;
      for (;;) {
        const response = await authenticatedFetch(`/v1/admin/activity?limit=250&offset=${offset}`);
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.error || 'Nie udało się pobrać historii.');
        all.push(...(Array.isArray(data?.events) ? data.events : []));
        if (!Number.isSafeInteger(data?.nextOffset) || data.nextOffset <= offset) break;
        offset = data.nextOffset;
      }
      setEvents([...new Map(all.map(item => [item.id, item])).values()]);
    } catch (reason) {
      setEvents([]); setError(reason instanceof Error ? reason.message : 'Nie udało się pobrać historii.');
    } finally { setLoading(false); }
  };
  useEffect(() => { setPreview(isLocalPreview()); void load(); }, []);
  const filtered = useMemo(() => { const phrase = search.trim().toLocaleLowerCase('pl'); return events.filter(item => (!type || item.type === type) && (!phrase || `${item.user_email || ''} ${item.action || ''} ${item.module || ''} ${item.details || ''}`.toLocaleLowerCase('pl').includes(phrase))); }, [events, search, type]);
  const todayCount = events.filter(item => { const value = new Date(item.created_at || 0); const now = new Date(); return value.toDateString() === now.toDateString(); }).length;
  const columns: TableColumnsType<Activity> = [
    { title: 'Data', dataIndex: 'created_at', width: 165, render: value => date(value) },
    { title: 'Użytkownik', dataIndex: 'user_email', width: 220, render: value => value || 'Nieznany użytkownik' },
    { title: 'Działanie', dataIndex: 'action', render: (value, item) => <div><Typography.Text>{describeAction(value)}</Typography.Text>{item.details && <Typography.Text type="secondary" className="activity-details !text-xs block mt-[3px]">Szczegóły: {item.details}</Typography.Text>}</div> },
    { title: 'Moduł', dataIndex: 'module', width: 180, render: value => value || 'System' },
    { title: 'Typ', dataIndex: 'type', width: 145, render: value => <Tag>{typeLabels[value] || 'Inne'}</Tag> },
    { title: 'Status', dataIndex: 'status', width: 100, render: value => <Tag color={value === 'error' ? 'error' : 'success'}>{value || 'OK'}</Tag> },
  ];
  return <AdminAntProvider>
    <div className="activity-history-ant grid grid-cols-[minmax(0,_1fr)] w-full min-w-0 gap-[18px] [overflow-x:hidden]">
      <div className="grid min-w-0 grid-cols-1 gap-[14px] md:grid-cols-3">
        <div className="min-w-0"><Card><Statistic title="Wszystkie zdarzenia" value={events.length} /></Card></div>
        <div className="min-w-0"><Card><Statistic title="Dzisiaj" value={todayCount} /></Card></div>
        <div className="min-w-0"><Card><Statistic title="Błędy" value={events.filter(item => item.type === 'error' || item.status === 'error').length} /></Card></div>
      </div>
      <Card className="activity-history-ant-list min-w-0" classNames={{ body: "min-w-0 max-w-full overflow-hidden !p-4" }}>
        <div className="activity-history-ant-toolbar grid grid-cols-[minmax(0,_1fr)_minmax(180px,_220px)_152px_112px] [align-items:end] gap-3 w-full min-w-0 mb-4 [@media(max-width:1100px)]:grid-cols-[repeat(2,_minmax(0,_1fr))] [@media(max-width:600px)]:grid-cols-[minmax(0,_1fr)]">
          <Input.Search className="w-full min-w-0" aria-label="Szukaj w historii" placeholder="Szukaj po użytkowniku, opisie lub module" allowClear value={search} onChange={event => setSearch(event.target.value)} />
          <Select className="w-full min-w-0" aria-label="Filtruj typ zdarzenia" value={type} onChange={setType} options={[{ value: '', label: 'Wszystkie typy' }, ...Object.entries(typeLabels).map(([value, label]) => ({ value, label }))]} />
          <Button onClick={async () => {
            try {
              const response = await authenticatedFetch('/v1/admin/activity', { method: 'DELETE' });
              if (!response.ok) throw new Error('Nie udało się wyczyścić własnych wpisów.');
              await load();
            } catch (reason) { setError(reason instanceof Error ? reason.message : 'Nie udało się wyczyścić historii.'); }
          }}>{preview ? 'Wyczyść historię' : 'Usuń moje wpisy'}</Button>
          <Button onClick={() => void load()} loading={loading}>Odśwież</Button>
        </div>
        {error && <Alert className="activity-history-ant-alert mb-4" type="warning" showIcon message={error} description="Nie udało się odczytać historii. Spróbuj ponownie przyciskiem Odśwież." />}
        <Table<Activity> className="w-full min-w-0 max-w-full overflow-x-auto [&_.ant-table-cell]:[overflow-wrap:anywhere]" tableLayout="fixed" rowKey={(item, index) => item.id || `${item.created_at}-${index}`} loading={loading} columns={columns} dataSource={filtered} pagination={{ pageSize: 25, showSizeChanger: false, hideOnSinglePage: true }} locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak zarejestrowanych działań" /> }} scroll={{ x: 900 }} />
      </Card>
      <Typography.Paragraph className="activity-retention-note !m-0" type="secondary">Historia obejmuje ostatnie 7 dni. Starsze wpisy są automatycznie usuwane z bazy danych.</Typography.Paragraph>
    </div>
  </AdminAntProvider>;
}

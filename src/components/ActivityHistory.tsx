import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, ConfigProvider, Empty, Input, Row, Select, Statistic, Table, Tag, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';
import { useTablePreference } from '../lib/use-table-preference';
import '../styles/activity-history.css';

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
  useEffect(() => { void load(); }, []);
  const filtered = useMemo(() => { const phrase = search.trim().toLocaleLowerCase('pl'); return events.filter(item => (!type || item.type === type) && (!phrase || `${item.action || ''} ${item.module || ''} ${item.details || ''}`.toLocaleLowerCase('pl').includes(phrase))); }, [events, search, type]);
  const todayCount = events.filter(item => { const value = new Date(item.created_at || 0); const now = new Date(); return value.toDateString() === now.toDateString(); }).length;
  const columns: TableColumnsType<Activity> = [
    { title: 'Data', dataIndex: 'created_at', width: 165, render: value => date(value) },
    { title: 'Użytkownik', dataIndex: 'user_email', width: 220, render: value => value || 'Nieznany użytkownik' },
    { title: 'Działanie', dataIndex: 'action', render: (value, item) => <div><Typography.Text>{describeAction(value)}</Typography.Text>{item.details && <Typography.Text type="secondary" className="activity-details">Szczegóły: {item.details}</Typography.Text>}</div> },
    { title: 'Moduł', dataIndex: 'module', width: 180, render: value => value || 'System' },
    { title: 'Typ', dataIndex: 'type', width: 145, render: value => <Tag>{typeLabels[value] || 'Inne'}</Tag> },
    { title: 'Status', dataIndex: 'status', width: 100, render: value => <Tag color={value === 'error' ? 'error' : 'success'}>{value || 'OK'}</Tag> },
  ];
  return <AdminAntProvider>
    <div className="activity-history-ant">
      <Row gutter={[14, 14]}>
        <Col xs={24} md={8}><Card><Statistic title="Wszystkie zdarzenia" value={events.length} /></Card></Col>
        <Col xs={24} md={8}><Card><Statistic title="Dzisiaj" value={todayCount} /></Card></Col>
        <Col xs={24} md={8}><Card><Statistic title="Błędy" value={events.filter(item => item.type === 'error' || item.status === 'error').length} /></Card></Col>
      </Row>
      <Card className="activity-history-ant-list" styles={{ body: { padding: 16 } }}>
        <ConfigProvider componentSize="middle" theme={{ token: { controlHeight: 40, fontSize: 14 } }}>
        <div className="activity-history-ant-toolbar">
          <Input.Search aria-label="Szukaj w historii" placeholder="Szukaj po opisie lub module" allowClear value={search} onChange={event => setSearch(event.target.value)} />
          <Select aria-label="Filtruj typ zdarzenia" value={type} onChange={setType} options={[{ value: '', label: 'Wszystkie typy' }, ...Object.entries(typeLabels).map(([value, label]) => ({ value, label }))]} />
          <Button onClick={async () => { const response = await authenticatedFetch('/v1/admin/activity', { method: 'DELETE' }); if (response.ok) setEvents([]); }}>Wyczyść historię</Button>
          <Button onClick={() => void load()} loading={loading}>Odśwież</Button>
        </div>
        </ConfigProvider>
        {error && <Alert className="activity-history-ant-alert" type="warning" showIcon message={error} description="Nie udało się odczytać historii. Spróbuj ponownie przyciskiem Odśwież." />}
        <Table<Activity> rowKey={(item, index) => item.id || `${item.created_at}-${index}`} loading={loading} columns={columns} dataSource={filtered} pagination={{ pageSize: 25, showSizeChanger: false, hideOnSinglePage: true }} locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak zarejestrowanych działań" /> }} scroll={{ x: 'max-content' }} />
      </Card>
      <Typography.Paragraph className="activity-retention-note" type="secondary">Historia obejmuje ostatnie 7 dni. Starsze wpisy są automatycznie usuwane z bazy danych.</Typography.Paragraph>
    </div>
  </AdminAntProvider>;
}

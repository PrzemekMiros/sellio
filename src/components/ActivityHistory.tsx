import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Empty, Input, Row, Select, Space, Statistic, Table, Tag, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';
import '../styles/activity-history.css';

type Activity = { id?: string; created_at?: string; action?: string; module?: string; type?: string; status?: string; details?: string };
const localKey = 'sellnexo-activity-log';
const typeLabels: Record<string, string> = { user: 'Użytkownik', system: 'System', sync: 'Synchronizacja', error: 'Błąd' };
const date = (value?: string) => { const parsed = new Date(value || 0); return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }); };
const localEvents = (): Activity[] => { try { const value = JSON.parse(localStorage.getItem(localKey) || '[]'); return Array.isArray(value) ? value : []; } catch { return []; } };

export default function ActivityHistory() {
  const [events, setEvents] = useState<Activity[]>([]);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    const local = localEvents();
    try {
      const response = await authenticatedFetch('/v1/admin/activity?limit=250');
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || 'Nie udało się pobrać historii.');
      const merged = [...(Array.isArray(data?.events) ? data.events : []), ...local];
      setEvents([...new Map(merged.map(item => [item.id || `${item.created_at}-${item.action}`, item])).values()].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))));
    } catch (reason) {
      setEvents(local); if (!local.length) setError(reason instanceof Error ? reason.message : 'Nie udało się pobrać historii.');
    } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const filtered = useMemo(() => { const phrase = search.trim().toLocaleLowerCase('pl'); return events.filter(item => (!type || item.type === type) && (!phrase || `${item.action || ''} ${item.module || ''} ${item.details || ''}`.toLocaleLowerCase('pl').includes(phrase))); }, [events, search, type]);
  const todayCount = events.filter(item => { const value = new Date(item.created_at || 0); const now = new Date(); return value.toDateString() === now.toDateString(); }).length;
  const columns: TableColumnsType<Activity> = [
    { title: 'Data', dataIndex: 'created_at', width: 165, render: value => date(value) },
    { title: 'Działanie', dataIndex: 'action', render: (value, item) => <div><Typography.Text>{value || 'Nieopisane działanie'}</Typography.Text>{item.details && <Typography.Text type="secondary" className="activity-details">{item.details}</Typography.Text>}</div> },
    { title: 'Moduł', dataIndex: 'module', width: 180, render: value => value || 'System' },
    { title: 'Typ', dataIndex: 'type', width: 145, render: value => <Tag>{typeLabels[value] || 'Inne'}</Tag> },
    { title: 'Status', dataIndex: 'status', width: 100, render: value => <Tag color={value === 'error' ? 'error' : 'success'}>{value || 'OK'}</Tag> },
  ];
  return <AdminAntProvider>
    <div className="activity-history-ant">
      <Card className="activity-history-ant-header">
        <div><Typography.Text className="activity-eyebrow">AUDYT SYSTEMU</Typography.Text><Typography.Title level={2}>Historia i logi</Typography.Title><Typography.Paragraph type="secondary">Pełna historia działań wykonanych w panelu, synchronizacji i zdarzeń systemowych.</Typography.Paragraph></div>
        <Button onClick={() => void load()} loading={loading}>Odśwież</Button>
      </Card>
      <Row gutter={[14, 14]}>
        <Col xs={24} md={8}><Card><Statistic title="Wszystkie zdarzenia" value={events.length} /></Card></Col>
        <Col xs={24} md={8}><Card><Statistic title="Dzisiaj" value={todayCount} /></Card></Col>
        <Col xs={24} md={8}><Card><Statistic title="Błędy" value={events.filter(item => item.type === 'error' || item.status === 'error').length} /></Card></Col>
      </Row>
      <Card className="activity-history-ant-list" styles={{ body: { padding: 16 } }}>
        <Space className="activity-history-ant-toolbar" align="end" wrap>
          <Input.Search aria-label="Szukaj w historii" placeholder="Szukaj po opisie lub module" allowClear value={search} onChange={event => setSearch(event.target.value)} />
          <Select aria-label="Filtruj typ zdarzenia" value={type} onChange={setType} options={[{ value: '', label: 'Wszystkie typy' }, ...Object.entries(typeLabels).map(([value, label]) => ({ value, label }))]} />
          <Button onClick={() => { localStorage.removeItem(localKey); setEvents(current => current.filter(item => !String(item.id || '').startsWith('local-'))); }}>Wyczyść lokalną historię</Button>
        </Space>
        {error && <Alert className="activity-history-ant-alert" type="warning" showIcon message={error} description="Wyświetlam dane zapisane lokalnie w tej przeglądarce." />}
        <Table<Activity> rowKey={(item, index) => item.id || `${item.created_at}-${index}`} loading={loading} columns={columns} dataSource={filtered} pagination={{ pageSize: 25, showSizeChanger: false, hideOnSinglePage: true }} locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak zarejestrowanych działań" /> }} scroll={{ x: 760 }} />
      </Card>
    </div>
  </AdminAntProvider>;
}

import { useEffect, useState } from 'react';
import { Alert, Button, Card, Space, Table, Tag, Typography } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';

type Job = { id: string; kind: string; status: string; progress: number; attempts: number; max_attempts: number;
  next_attempt_at: string; created_at: string; error_code?: string; canRetry: boolean };
const labels: Record<string, string> = { queued: 'W kolejce', running: 'W trakcie', retry_wait: 'Oczekuje na ponowienie', succeeded: 'Ukończone', failed: 'Błąd', unknown: 'Wymaga rozstrzygnięcia' };
const errors: Record<string, string> = { worker_lease_expired: 'Praca przerwana. Zadanie odzyskano po zatrzymaniu workera.', integration_requires_attention: 'Sprawdź połączenie i uprawnienia integracji.', rate_limited: 'Limit API. Ponowienie po wymaganej przerwie.', temporary_failure: 'Przejściowy błąd połączenia.', provider_result_unknown: 'Wynik u dostawcy jest nieznany. Przed kolejną operacją trzeba go zweryfikować.' };
export default function JobsCenter() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const response = await authenticatedFetch('/v1/admin/jobs');
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Nie udało się pobrać zadań.');
        if (!disposed) { setJobs(data.jobs); setError(''); }
      } catch (reason) { if (!disposed) setError(reason instanceof Error ? reason.message : 'Błąd połączenia.'); }
      finally { if (!disposed) { setLoading(false); timer = setTimeout(load, 5000); } }
    };
    void load();
    return () => { disposed = true; clearTimeout(timer); };
  }, [refresh]);
  const retry = async (id: string) => {
    setBusy(id);
    try {
      const response = await authenticatedFetch(`/v1/admin/jobs/${id}/retry`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Nie można ponowić zadania.');
      setRefresh(value => value + 1);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Błąd połączenia.'); }
    finally { setBusy(undefined); }
  };
  return <AdminAntProvider><Card className="jobs-center" aria-busy={loading} title="Centrum zadań" extra={<Button onClick={() => setRefresh(value => value + 1)}>Odśwież</Button>}>
    <Space direction="vertical" style={{ width: '100%', minWidth: 0 }}>
      <Typography.Paragraph>Zadania działają po zamknięciu panelu. Wyświetlamy ostatnie 100 zadań Twoich firm.</Typography.Paragraph>
      {error && <Alert type="error" message={error} showIcon />}
      <Table<Job> rowKey="id" dataSource={jobs} loading={loading} locale={{ emptyText: loading ? 'Ładowanie zadań…' : 'Brak zadań' }} scroll={{ x: 900 }} pagination={{ pageSize: 20 }} columns={[
        { title: 'Zadanie', dataIndex: 'kind', render: (kind, job) => <><Typography.Text>{kind === 'orders.allegro.import' ? 'Import zamówień Allegro' : kind}</Typography.Text><br /><Typography.Text type="secondary" copyable>{job.id}</Typography.Text></> },
        { title: 'Status', dataIndex: 'status', render: (status, job) => <><Tag color={status === 'succeeded' ? 'success' : status === 'unknown' || status === 'failed' ? 'error' : 'processing'}>{labels[status] || status}</Tag>{job.error_code && <div>{errors[job.error_code] || 'Operacja wymaga sprawdzenia.'}</div>}</> },
        { title: 'Zapisy', dataIndex: 'progress' },
        { title: 'Próby', render: (_, job) => `${job.attempts}/${job.max_attempts}` },
        { title: 'Kolejna próba', render: (_, job) => job.status === 'retry_wait' ? new Date(job.next_attempt_at).toLocaleString('pl-PL') : '—' },
        { title: 'Działania', render: (_, job) => job.canRetry ? <Button loading={busy === job.id} disabled={!!busy} onClick={() => void retry(job.id)}>Ponów bezpiecznie</Button> : null },
      ]} />
    </Space>
  </Card></AdminAntProvider>;
}

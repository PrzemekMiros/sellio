import { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Modal, Space, Table, Tag, Typography } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';
import { offerJobMessages } from '../lib/allegro-job-errors';

type Job = { id: string; kind: string; status: string; progress: number; attempts: number; max_attempts: number;
  invalidParameters?: { id: string; name: string }[];
  next_attempt_at: string; created_at: string; error_code?: string; canRetry: boolean; canReconcile?: boolean; needsOfferId?: boolean; result?: { offerId?: string; imported?: number } };
const kinds: Record<string, string> = { 'orders.allegro.import': 'Import zamówień Allegro', 'allegro.offer.publish': 'Publikacja oferty Allegro', 'allegro.offer.sync': 'Aktualizacja oferty Allegro', 'catalog.sync': 'Import katalogu sklepu' };
const labels: Record<string, string> = { queued: 'W kolejce', running: 'W trakcie', retry_wait: 'Oczekuje na ponowienie', succeeded: 'Ukończone', failed: 'Błąd', unknown: 'Wymaga rozstrzygnięcia' };
const errors: Record<string, string> = { worker_lease_expired: 'Praca przerwana. Zadanie odzyskano po zatrzymaniu workera.', integration_requires_attention: 'Sprawdź połączenie i uprawnienia integracji.', rate_limited: 'Limit API. Ponowienie po wymaganej przerwie.', temporary_failure: 'Przejściowy błąd połączenia.', provider_result_unknown: 'Wynik u dostawcy jest nieznany. Przed kolejną operacją trzeba go zweryfikować.' };
errors.product_sync_disabled = 'Zadanie zatrzymano: synchronizacja produktów jest wyłączona w konfiguracji integracji.';
errors.catalog_variants_unverified = 'Import przerwany: brak potwierdzenia pełnej listy wariantów. Zaktualizuj moduł PrestaShop do wersji 1.1.2 i ponów import. Poprzedni katalog został zachowany.';
function jobMessage(job: Job, code: string) {
  if (code === 'provider_result_unknown' && job.status === 'retry_wait') {
    return 'Nie udało się jeszcze potwierdzić wyniku. System automatycznie ponowi odczyt statusu oferty; nie wyśle ponownie zmian.';
  }
  if (code === 'provider_result_unknown' && job.status === 'unknown') {
    return 'Nie udało się potwierdzić wyniku. Przed kolejnym zapisem sprawdź ofertę lub wybierz „Sprawdź wynik”.';
  }
  if (code === 'offer_invalid_parameters' && !job.invalidParameters?.length) {
    return 'Błąd parametrów oferty. W tym zadaniu nie zapisano, którego parametru dotyczy błąd.';
  }
  if (code === 'integration_requires_attention' && job.kind.startsWith('allegro.offer.')) {
    return 'Brak szczegółów błędu. Sprawdź dane oferty, zdjęcia i połączenie z Allegro.';
  }
  return offerJobMessages[code] || errors[code] || 'Operacja wymaga sprawdzenia.';
}
export default function JobsCenter() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [resolve, setResolve] = useState<Job>();
  const [offerId, setOfferId] = useState('');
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
  const retry = async (id: string, reconcile = false) => {
    setBusy(id);
    try {
      const response = await authenticatedFetch(`/v1/admin/jobs/${id}/${reconcile ? 'reconcile' : 'retry'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(reconcile && resolve?.needsOfferId ? { offerId: offerId.trim() } : {}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Nie można ponowić zadania.');
      setRefresh(value => value + 1);
      setResolve(undefined);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Błąd połączenia.'); }
    finally { setBusy(undefined); }
  };
  return <AdminAntProvider><Card className="jobs-center w-full min-w-0 max-w-full [&_.ant-card-head-wrapper]:gap-3 [&_.ant-card-head-title]:!whitespace-normal" classNames={{ body: "min-w-0 max-w-full overflow-x-clip" }} aria-busy={loading} title="Centrum zadań" extra={<Button onClick={() => setRefresh(value => value + 1)}>Odśwież</Button>}>
    <Space direction="vertical" className="w-full min-w-0 [&_.ant-space-item]:min-w-0 [&_.ant-space-item]:max-w-full">
      <Typography.Paragraph>Zadania działają po zamknięciu panelu. Wyświetlamy ostatnie 100 zadań Twoich firm.</Typography.Paragraph>
      {error && <Alert type="error" message={error} showIcon />}
      <Table<Job> className="min-w-0 max-w-full [&_.ant-table-cell]:[overflow-wrap:anywhere]" rowKey="id" dataSource={jobs} loading={loading} locale={{ emptyText: loading ? 'Ładowanie zadań…' : 'Brak zadań' }} scroll={{ x: 900 }} pagination={{ pageSize: 20 }} columns={[
        { title: 'Zadanie', dataIndex: 'kind', render: (kind, job) => <><Typography.Text>{kinds[kind] || kind}</Typography.Text><br /><Typography.Text type="secondary" copyable>{job.id}</Typography.Text>{job.result?.offerId && <div>Oferta Allegro: {job.result.offerId}</div>}</> },
        { title: 'Status', dataIndex: 'status', render: (status, job) => <>
          <Tag color={status === 'succeeded' ? 'success' : status === 'unknown' || status === 'failed' ? 'error' : 'processing'}>{labels[status] || status}</Tag>
          {job.error_code && !((job.error_code === 'offer_invalid_parameters' || job.error_code === 'offer_invalid') && job.invalidParameters?.length)
            && <div>{jobMessage(job, job.error_code)}</div>}
          {!!job.invalidParameters?.length && <div className="mt-2 grid gap-1">
            <Typography.Text strong>{job.invalidParameters.length === 1 ? 'Sprawdź parametr' : 'Sprawdź parametry'}</Typography.Text>
            {job.invalidParameters.map(({ id, name }) => <div key={id} className="flex flex-wrap items-center gap-2">
              {name && <Tag color="error" className="!m-0 !whitespace-normal">{name}</Tag>}
              <Typography.Text type="secondary" copyable={{ text: id }}>ID {id}</Typography.Text>
            </div>)}
          </div>}
        </> },
        { title: 'Zapisy', dataIndex: 'progress', render: (progress, job) => job.kind === 'catalog.sync' ? job.result?.imported ?? progress : progress },
        { title: 'Próby', render: (_, job) => `${job.attempts}/${job.max_attempts}` },
        { title: 'Kolejna próba', render: (_, job) => job.status === 'retry_wait' ? new Date(job.next_attempt_at).toLocaleString('pl-PL') : '—' },
        { title: 'Działania', render: (_, job) => job.canRetry ? <Button loading={busy === job.id} disabled={!!busy} onClick={() => void retry(job.id)}>Ponów bezpiecznie</Button> : job.canReconcile ? <Button disabled={!!busy} onClick={() => { setResolve(job); setOfferId(''); }}>Sprawdź wynik</Button> : null },
      ]} />
    </Space>
    <Modal title="Sprawdź wynik w Allegro" open={!!resolve} onCancel={() => setResolve(undefined)} okText="Sprawdź wynik" cancelText="Anuluj" confirmLoading={!!busy} okButtonProps={{ disabled: !!resolve?.needsOfferId && !/^\d{1,30}$/.test(offerId.trim()) }} onOk={() => resolve && void retry(resolve.id, true)}>
      <Typography.Paragraph>Sprawdzimy ofertę na połączonym koncie Allegro. To działanie nie wysyła ponownie publikacji ani aktualizacji.</Typography.Paragraph>
      {resolve?.needsOfferId && <><Typography.Paragraph>Allegro nie zwróciło identyfikatora. Znajdź utworzoną ofertę w Sales Center i podaj jej numer. System porówna dane z wysłaną publikacją. Jeśli nie możesz wskazać oferty, pozostaw zadanie do wyjaśnienia.</Typography.Paragraph><Input aria-label="Numer oferty Allegro" value={offerId} onChange={event => setOfferId(event.target.value)} /></>}
    </Modal>
  </Card></AdminAntProvider>;
}

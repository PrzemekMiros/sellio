import { useEffect, useState } from 'react';
import { Alert, Button, Card, Switch, Typography } from 'antd';
import { authenticatedFetch, isDemo } from '../lib/auth';

export default function IntegrationProductSync({ endpoint }: { endpoint?: string }) {
  const demo = isDemo();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    setEnabled(null); setError(''); setSaved(false); setBusy(false);
    if (!endpoint || demo) return;
    const controller = new AbortController();
    setBusy(true);
    void authenticatedFetch(endpoint, { signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok || typeof data.enabled !== 'boolean') throw new Error(data.error || 'Nie można odczytać ustawienia synchronizacji.');
      if (!controller.signal.aborted) setEnabled(data.enabled);
    }).catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [endpoint, reload, demo]);
  const change = async (value: boolean) => {
    if (!endpoint || busy || demo) return;
    setBusy(true); setError(''); setSaved(false);
    try {
      const response = await authenticatedFetch(endpoint, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: value }) });
      const data = await response.json();
      if (!response.ok || data.enabled !== value) throw new Error(data.error || 'Nie udało się zapisać ustawienia.');
      setEnabled(data.enabled); setSaved(true);
      window.dispatchEvent(new Event('sellio:integrations-changed'));
    } catch (error) { setError(error instanceof Error ? error.message : 'Nie udało się zapisać ustawienia.'); }
    finally { setBusy(false); }
  };
  return <Card size="small">
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <Typography.Text strong>Synchronizacja produktów</Typography.Text>
        <Switch aria-label="Synchronizacja produktów" checked={enabled === true} loading={busy} disabled={!endpoint || enabled === null || busy}
          checkedChildren="Wł." unCheckedChildren="Wył." onChange={value => void change(value)} />
      </div>
      <Typography.Text type="secondary">Oba kierunki: pobieranie produktów oraz wysyłanie zmian produktów, cen i stanów. Wyłącz, jeśli zarządza nimi Base.com lub inny system.</Typography.Text>
      <Typography.Text type="secondary">Wyłączenie zachowuje katalog, zamówienia i wiadomości. Nie cofa operacji już wysłanych do dostawcy. Włączenie nie uruchamia importu automatycznie.</Typography.Text>
      {demo && <Alert type="info" showIcon message="W wersji demo synchronizacja jest wyłączona. Ustawienie będzie dostępne po podłączeniu sklepu w panelu administracyjnym." />}
      {!demo && !endpoint && <Typography.Text>Nowe połączenie ma synchronizację wyłączoną. Możesz ją włączyć po połączeniu konta.</Typography.Text>}
      {saved && <Typography.Text type="success" role="status">Zapisano — synchronizacja {enabled ? 'włączona' : 'wyłączona'}.</Typography.Text>}
      {error && <Alert type="error" showIcon message={error} action={<Button size="small" onClick={() => setReload(value => value + 1)} disabled={busy}>Odśwież</Button>} />}
    </div>
  </Card>;
}

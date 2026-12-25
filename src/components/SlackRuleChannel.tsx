import { useState } from 'react';
import { Alert, Button, Select, Typography } from 'antd';
import { authenticatedFetch, isLocalPreview } from '../lib/auth';
import type { SlackChannel } from '../lib/slack-events';

const demoChannels = ['general', 'sprzedaż', 'magazyn', 'obsługa-klienta'].map((name, i) => ({
  team: 'TDEMO', id: 'CDEMO' + i, name,
}));

export default function SlackRuleChannel({ value, onChange }: {
  value?: SlackChannel;
  onChange: (channel?: SlackChannel) => void;
}) {
  const demo = isLocalPreview();
  const [channels, setChannels] = useState<SlackChannel[] | undefined>(demo ? demoChannels : undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    if (loading || demo) return;
    setLoading(true);
    setError('');
    try {
      const response = await authenticatedFetch('/v1/admin/integrations/slack?channels=1', {
        signal: AbortSignal.timeout(16000),
      });
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.channels))
        throw Error(result.error || 'Nie udało się pobrać kanałów.');
      setChannels(result.channels);
    } catch (e) {
      setError(e instanceof Error && e.name === 'Error' ? e.message : 'Nie udało się pobrać kanałów Slack.');
    } finally { setLoading(false); }
  }
  return <div className="grid min-w-0 gap-2">
    <Typography.Text strong>Wyślij wiadomość Slack</Typography.Text>
    <Select
      aria-label="Kanał Slack"
      className="w-full"
      placeholder="Bez powiadomienia"
      allowClear showSearch optionFilterProp="label" loading={loading}
      notFoundContent={loading ? 'Pobieranie kanałów…' : 'Brak dostępnych kanałów'}
      onOpenChange={open => { if (open && !channels) void load(); }}
      value={value && { value: value.id, label: '#' + value.name }}
      labelInValue
      options={channels?.map(c => ({ value: c.id, label: '#' + c.name }))}
      onChange={option => onChange(channels?.find(c => c.id === option?.value))}
    />
    {error && <Alert showIcon type="warning" message={error} description={
      <Typography.Link href="/admin/integracje" target="_blank" rel="noopener">Otwórz integracje</Typography.Link>
    } />}
    {value && <Typography.Text type="secondary">
      {demo ? 'Demo nie wysyła wiadomości do Slacka.' : 'Wiadomość zawiera nazwę reguły i identyfikator zamówienia lub produktu.'}
    </Typography.Text>}
    {!demo && channels && <div className="flex flex-wrap items-center justify-between gap-1">
      <Typography.Text type="secondary">Na kanał prywatny zaproś aplikację Sellnexo.</Typography.Text>
      <Button type="link" size="small" loading={loading} onClick={load}>Odśwież kanały</Button>
    </div>}
  </div>;
}

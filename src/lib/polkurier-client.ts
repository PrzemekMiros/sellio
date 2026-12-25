import { authenticatedFetch, isLocalPreview } from './auth';
export type PolkurierStatus = { connected: boolean; canManage: boolean; login?: string; sandbox?: boolean };
const demoKey = 'sellnexo-polkurier-demo';

export class ProviderError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function polkurierApi(method: string, values?: object) {
  if (isLocalPreview()) throw Error('Demo nie łączy się z Polkurierem.');
  const response = await authenticatedFetch('/v1/admin/integrations/polkurier', {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    signal: AbortSignal.timeout(38000),
  });
  if (response.ok && response.headers.get('content-type')?.startsWith('application/pdf')) return response.blob();
  const data = await response.json();
  if (!response.ok) throw new ProviderError(data.error || 'Nie udało się wykonać operacji.', response.status);
  return data;
}

export async function polkurierStatus(method = 'GET', values?: object): Promise<PolkurierStatus> {
  if (!isLocalPreview()) return polkurierApi(method, values);
  if (method === 'PUT') localStorage.setItem(demoKey, '1');
  if (method === 'DELETE') localStorage.removeItem(demoKey);
  return { connected: !!localStorage.getItem(demoKey), canManage: true, sandbox: true, login: 'Demo' };
}


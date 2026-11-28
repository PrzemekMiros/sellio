import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAllegroSettings } from '../netlify/lib/allegro-settings.ts';

test('loads and sorts Allegro shipping, return and complaint settings', async () => {
  const responses: Record<string, unknown> = {
    '/sale/shipping-rates': { shippingRates: [{ id: 's2', name: 'Zwykły' }, { id: 's1', name: 'Allegro Smart' }] },
    '/after-sales-service-conditions/return-policies': { returnPolicies: [{ id: 'r1', name: 'Zwroty 14 dni' }] },
    '/after-sales-service-conditions/implied-warranties': { impliedWarranties: [{ id: 'w1', name: 'Reklamacje 2 lata' }] }
  };
  const service = { api: async (_userId: string, path: string) => Response.json(responses[path]) };
  const result = await loadAllegroSettings(service as any, 'owner');
  assert.deepEqual(result.shippingRates.map(item => item.name), ['Allegro Smart', 'Zwykły']);
  assert.equal(result.returnPolicies[0].id, 'r1');
  assert.equal(result.impliedWarranties[0].id, 'w1');
});

test('rejects malformed settings responses', async () => {
  const service = { api: async () => Response.json({ wrong: [] }) };
  await assert.rejects(loadAllegroSettings(service as any, 'owner'), /nieprawidłową listę/);
});

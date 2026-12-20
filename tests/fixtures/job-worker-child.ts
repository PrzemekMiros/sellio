// Real worker and import service against PostgreSQL; only transport/provider are fixtures.
import { mock } from 'node:test';
import { execFileSync } from 'node:child_process';

const container = process.argv[2];
const crashMode = process.argv[3] === 'pause';
const sql = (input: string) => execFileSync('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input, encoding: 'utf8' }).trim();
const literal = (value: unknown) => value === null || value === undefined ? 'null' : `'${(typeof value === 'string' ? value : JSON.stringify(value)).replaceAll("'", "''")}'`;
mock.module('../../backend/lib/database-store.ts', { namedExports: {
  databaseRequest: async (path: string, init: RequestInit) => {
    const args = JSON.parse(String(init.body || '{}'));
    const name = path.replace('rpc/', '');
    const signatures: Record<string, string[]> = {
      operation_job_guard: ['p_id', 'p_token'], commit_order_event: ['p_id', 'p_token', 'p_records'], job_health: [], claim_job: ['p_kinds'], touch_job: ['p_id', 'p_token'], checkpoint_job: ['p_id', 'p_token', 'p_checkpoint'],
      write_job_record: ['p_id', 'p_token', 'p_key', 'p_payload'], finish_job: ['p_id', 'p_token', 'p_status', 'p_error', 'p_delay', 'p_result'],
    };
    if (!signatures[name]) throw new Error('Unsupported fixture RPC');
    const values = signatures[name].map(key => key === 'p_kinds' ? `array[${args[key].map(literal).join(',')}]` : key === 'p_delay' ? String(args[key] || 0) : literal(args[key]));
    if (name === 'claim_job') {
      const result = sql(`select coalesce(json_agg(t), '[]'::json) from ${name}(${values.join(',')}) t`);
      return Response.json(JSON.parse(result));
    }
    const result = sql(`select to_json(${name}(${values.join(',')}))`);
    return Response.json(result ? JSON.parse(result) : null);
  },
} });
mock.module('../../backend/lib/app-store.ts', { namedExports: { getStore: () => ({
  get: async (key: string) => {
    const data = sql(`select payload from app_records where namespace='sellio-allegro' and record_key=${literal(key)}`);
    return data ? JSON.parse(data) : null;
  },
}) } });
class FixtureError extends Error { status = 502; }
class FixtureAllegro {
  async status() { return { connected: true, account: { id: '456' } }; }
  async api(_account: string, path: string) {
    if (path.includes('/checkout-forms?')) return Response.json({ checkoutForms: [{ id: 'process-restart-order' }] });
    if (path.includes('/events?')) {
      if (crashMode) {
        console.log('fixture_ready_for_kill');
        await new Promise(() => {});
      }
      return Response.json({ events: [] });
    }
    throw new Error('Unexpected provider request');
  }
}
mock.module('../../backend/lib/allegro-oauth.ts', { namedExports: { AllegroOAuth: FixtureAllegro, AllegroError: FixtureError } });
process.env.WORKER_HEALTH_PORT = '0';
process.env.WORKER_CONCURRENCY = '1';
await import('../../backend/worker.ts');

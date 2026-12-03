import { getStore as getLegacyStore } from '@netlify/blobs';
import { DatabaseStore } from './database-store.ts';

/** Explicit cutover, never fall back to old products after a database error. */
export function getStore(options: string | { name: string; consistency?: 'strong' | 'eventual' }): DatabaseStore {
  const backend = process.env.SELLNEXO_STORAGE_BACKEND || 'blobs';
  if (backend === 'supabase') return new DatabaseStore(typeof options === 'string' ? options : options.name);
  if (backend !== 'blobs') throw new Error('Nieprawidłowy SELLNEXO_STORAGE_BACKEND.');
  return (typeof options === 'string' ? getLegacyStore(options) : getLegacyStore(options)) as unknown as DatabaseStore;
}

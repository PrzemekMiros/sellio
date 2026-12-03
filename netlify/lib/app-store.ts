import { DatabaseStore } from './database-store.ts';

/** Explicit cutover, never fall back to old products after a database error. */
export function getStore(options: string | { name: string; consistency?: 'strong' | 'eventual' }): DatabaseStore {
  return new DatabaseStore(typeof options === 'string' ? options : options.name);
}

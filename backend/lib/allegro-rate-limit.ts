import { createHash } from 'node:crypto';
import type { DatabaseStore } from './database-store.ts';

type Store = Pick<DatabaseStore, 'getWithMetadata' | 'setJSON'>;
type Budget = { next: number; blockedUntil: number };
const INTERVAL = 1000 / 140; // 8,400/min sustained + 100 burst < Allegro's 9,000/min.
const BURST = 100;
export class AllegroRateLimitError extends Error {
  retryAfter: number;
  constructor(seconds: number) {
    super(`Limit zapytań Allegro. Spróbuj ponownie za ${seconds} s. Operacja nie jest ponawiana automatycznie.`);
    this.retryAfter = seconds;
  }
}
export function retryAfterSeconds(header: string | null, now = Date.now()) {
  const parsed = header && /^\d+$/.test(header.trim()) ? Number(header) : header && /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(header.trim()) ? (Date.parse(header) - now) / 1000 : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.max(1, Math.ceil(parsed)) : 60;
}

/** Global to Client ID, shared by every function instance; bounded CAS, no sleep/retry of API writes. */
export class AllegroRateLimit {
  key: string;
  store: Store;
  now: () => number;
  interval: number;
  burst: number;
  constructor(store: Store, clientId: string, now = Date.now, budget = { interval: INTERVAL, burst: BURST }) {
    this.store = store; this.now = now;
    this.interval = budget.interval; this.burst = budget.burst;
    this.key = `rate:${createHash('sha256').update(clientId).digest('hex')}`;
  }
  private async update(blockSeconds?: number) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const row = await this.store.getWithMetadata(this.key, { type: 'json' });
      const now = this.now();
      const budget: Budget = row?.data ?? { next: now, blockedUntil: 0 };
      if (!Number.isFinite(budget.next) || !Number.isFinite(budget.blockedUntil)) throw new Error('Invalid shared Allegro rate budget');
      if (blockSeconds === undefined) {
        const wait = Math.max(budget.blockedUntil, budget.next - (this.burst - 1) * this.interval) - now;
        if (wait > 0.001) throw new AllegroRateLimitError(Math.max(1, Math.ceil(wait / 1000)));
      }
      const updated: Budget = blockSeconds === undefined
        ? { ...budget, next: Math.max(now, budget.next) + this.interval }
        : { ...budget, blockedUntil: Math.max(budget.blockedUntil, now + blockSeconds * 1000) };
      const result = await this.store.setJSON(this.key, updated, row ? { onlyIfMatch: row.etag } : { onlyIfNew: true });
      if (result.modified) return;
    }
    // Fail closed on contention or storage errors; never bypass the shared budget.
    throw new AllegroRateLimitError(1);
  }
  take() { return this.update(); }
  cooldown(header: string | null) { return this.update(retryAfterSeconds(header, this.now())); }
}

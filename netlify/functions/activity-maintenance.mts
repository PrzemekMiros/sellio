import type { Config } from '@netlify/functions';
import { pruneActivity } from '../lib/activity-history.ts';

export default async () => { await pruneActivity(); };
export const config: Config = { schedule: '0 * * * *' };

import type { Config } from '@netlify/functions';
import { appOrigin } from '../lib/app-origin.ts';
import { randomUUID } from 'node:crypto';
import { EbayError, EbayOAuth, ebayCookie } from '../lib/ebay-oauth.ts';

export default async (request: Request) => {
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  const destination = new URL('/admin/integracje', appOrigin()); destination.hash = 'ebay-connection';
  try { await new EbayOAuth().callback(request); destination.searchParams.set('ebay', 'connected'); }
  catch (error) {
    const reference = randomUUID(); destination.searchParams.set('ebay', 'failed'); destination.searchParams.set('ebay_ref', reference);
    console.warn('eBay callback failed', { reference, status: error instanceof EbayError ? error.status : 500 });
  }
  return new Response(null, { status: 303, headers: { Location: destination.href, 'Set-Cookie': ebayCookie('', 0), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
};
export const config: Config = { path: '/api/ebay/callback' };

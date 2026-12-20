import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { withLoading } from './loading';

export const supabaseUrl = (import.meta.env.PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
export const supabaseKey = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
const storageKey = 'sellio-auth-session';
let client: SupabaseClient | undefined;
let refreshing: Promise<string> | undefined;
let choosingOrganization: Promise<string | null> | undefined;
function chooseOrganization(ids: string[]) {
  return choosingOrganization ??= new Promise<string | null>(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'integration-picker';
    const title = document.createElement('h2'); title.id = 'organization-picker-title'; title.textContent = 'Wybierz aktywną firmę';
    dialog.setAttribute('aria-labelledby', title.id);
    const select = document.createElement('select'); select.setAttribute('aria-label', 'Firma');
    for (const id of ids) select.add(new Option(id, id));
    const confirm = document.createElement('button'); confirm.type = 'button'; confirm.textContent = 'Wybierz firmę';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Anuluj';
    const finish = (id: string | null) => { if (id) sessionStorage.setItem('sellnexo-active-organization', id); dialog.close(); dialog.remove(); choosingOrganization = undefined; resolve(id); };
    confirm.onclick = () => finish(select.value); cancel.onclick = () => finish(null);
    dialog.oncancel = event => { event.preventDefault(); finish(null); };
    dialog.append(title, select, confirm, cancel); document.body.append(dialog); dialog.showModal(); select.focus();
  });
}

export function isDemo() {
  return typeof window !== 'undefined' && /^\/demo(?:\/|$)/.test(window.location.pathname);
}

// Public demo uses fixtures only. The real /admin still requires authentication.
export function isLocalPreview() {
  return isDemo() || (import.meta.env.DEV && import.meta.env.PUBLIC_LOCAL_PREVIEW !== 'false'
    && typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname));
}

export function authClient() {
  if (isLocalPreview()) throw new Error('Logowanie jest wyłączone w lokalnym podglądzie.');
  if (client) return client;
  if (!supabaseUrl || !supabaseKey) throw new Error('Brakuje konfiguracji Supabase.');
  // Keep sessions created by the previous REST login, including Google callbacks.
  // Missing expiry must trigger a refresh, never extend an expired access token.
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved?.access_token && saved?.refresh_token && !saved.expires_at) {
      saved.expires_at = 1;
      localStorage.setItem(storageKey, JSON.stringify(saved));
    }
  } catch { localStorage.removeItem(storageKey); }
  client = createClient(supabaseUrl, supabaseKey, {
    auth: { storageKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}

export async function accessToken() {
  const { data, error } = await authClient().auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error('Sesja została zakończona. Zaloguj się ponownie.');
  return data.session.access_token;
}

async function renewedToken(rejectedToken: string) {
  const current = await accessToken();
  if (current !== rejectedToken) return current;
  if (!refreshing) {
    refreshing = (async () => {
      const { data, error } = await authClient().auth.refreshSession();
      if (error) throw error;
      if (!data.session) throw new Error('Sesja została zakończona. Zaloguj się ponownie.');
      return data.session.access_token;
    })().finally(() => { refreshing = undefined; });
  }
  return refreshing;
}

/** Refresh before requests and retry one rejected token, preserving body and headers. */
export async function authenticatedFetch(url: string, init: RequestInit = {}) {
  if (init.method && !['GET', 'HEAD'].includes(init.method.toUpperCase()) && !url.includes('/activity')) {
    window.dispatchEvent(new Event('catalog:invalidate'));
  }
  return withLoading(async () => {
  if (isLocalPreview()) return (await import('./local-preview')).previewRequest(url, init);
  // Saved connections may still reference the former hosting domain.
  const target = new URL(url, location.origin);
  if (['https://allsellio.netlify.app', 'https://sellnexo.pl'].includes(target.origin) && /^\/(?:v1|api)\//.test(target.pathname)) {
    url = `${location.origin}${target.pathname}${target.search}`;
  }
  const commandId = crypto.randomUUID();
  const send = (token: string) => {
    const headers = new Headers(init.headers);
    if (init.method && !['GET', 'HEAD'].includes(init.method.toUpperCase()) && !headers.has('Idempotency-Key')) headers.set('Idempotency-Key', commandId);
    headers.set('Authorization', `Bearer ${token}`);
    const organization = sessionStorage.getItem('sellnexo-active-organization');
    if (organization) headers.set('X-Organization-Id', organization);
    return fetch(url, { ...init, headers });
  };
  const token = await accessToken();
  const response = await send(token);
  if (response.status === 409 || response.status === 403) {
    const data = await response.clone().json().catch(() => null);
    if (['organization_required', 'organization_access_denied'].includes(data?.code) && Array.isArray(data.organizations) && data.organizations.length && data.organizations.every((id: unknown) => typeof id === 'string')) {
      sessionStorage.removeItem('sellnexo-active-organization');
      if (await chooseOrganization(data.organizations)) return send(token);
    }
  }
  if (response.status !== 401) return response;
  return send(await renewedToken(token));
  }).finally(() => {
    if (init.method && !['GET', 'HEAD'].includes(init.method.toUpperCase()) && !url.includes('/activity')) {
      window.dispatchEvent(new Event('catalog:invalidate'));
    }
  });
}

export function databaseFetch(path: string, init: RequestInit = {}) {
  if (isLocalPreview()) return withLoading(() => import('./local-preview').then(preview => preview.previewDatabase(path, init)));
  const headers = new Headers(init.headers);
  headers.set('apikey', supabaseKey);
  headers.set('Content-Type', 'application/json');
  return authenticatedFetch(`${supabaseUrl}/rest/v1/${path}`, { ...init, headers });
}

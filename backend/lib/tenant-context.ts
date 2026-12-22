import { databaseRequest } from './database-store.ts';
export class TenantError extends Error {
  status: number;
  organizations?: string[];
  constructor(message: string, status: number, organizations?: string[]) { super(message); this.status = status; this.organizations = organizations; }
}
export async function resolveTenant(request: Request, userId: string) {
  const rows = await (await databaseRequest(`organization_members?${new URLSearchParams({ user_id: `eq.${userId}`, select: 'organization_id,role' })}`)).json() as { organization_id: string; role: string }[];
  const selected = request.headers.get('x-organization-id');
  const membership = selected ? rows.find(row => row.organization_id === selected) : rows.length === 1 ? rows[0] : undefined;
  if (!membership) throw new TenantError(rows.length > 1 ? 'Wybierz aktywną firmę.' : 'Brak dostępu do wybranej firmy.', rows.length > 1 && !selected ? 409 : 403, rows.map(row => row.organization_id));
  const ownActivity = new URL(request.url).pathname === '/v1/admin/activity' && ['POST', 'DELETE'].includes(request.method);
  const aiPreview = request.method === 'POST' && membership.role === 'member' && ['/v1/admin/ai/product-descriptions', '/v1/admin/ai/message-translations', '/v1/admin/ai/message-replies'].includes(new URL(request.url).pathname);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !ownActivity && !aiPreview && !['owner', 'admin'].includes(membership.role)) throw new TenantError('Ta rola nie pozwala zmieniać danych firmy.', 403);
  return membership;
}

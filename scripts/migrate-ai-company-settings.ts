import { databaseRequest } from '../backend/lib/database-store.ts';
import { migrateAISettingsToOrganization } from '../backend/lib/ai-descriptions.ts';

// Run in the backend environment. No credentials or decrypted settings are printed.
const [organizationId, sourceUserId, mode] = process.argv.slice(2);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (!uuid.test(organizationId || '') || !uuid.test(sourceUserId || '') || (mode && mode !== '--apply')) {
  throw new Error('Usage: node --experimental-strip-types scripts/migrate-ai-company-settings.ts ORGANIZATION_ID SOURCE_USER_ID [--apply]');
}
const memberships = await (await databaseRequest(`organization_members?${new URLSearchParams({
  user_id: `eq.${sourceUserId}`, select: 'organization_id,role',
})}`)).json();
if (!Array.isArray(memberships) || memberships.length !== 1 || memberships[0].organization_id !== organizationId) {
  throw new Error('Source must belong exclusively to the target organization; migration stopped.');
}
const owners = await (await databaseRequest(`organization_members?${new URLSearchParams({
  organization_id: `eq.${organizationId}`, role: 'eq.owner', select: 'user_id',
})}`)).json();
if (!Array.isArray(owners) || owners.length !== 1) throw new Error('Target organization must have one owner.');
console.log(JSON.stringify(await migrateAISettingsToOrganization(sourceUserId, organizationId, mode === '--apply')));

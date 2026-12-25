import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const fields = ['catalog_token', 'api_token', 'webhook', 'slack_bot_token'];
const protectedRecord = (key: string) => key.startsWith('store:') || key.startsWith('slack:') || key.startsWith('polkurier:');
function key() {
  const value = Buffer.from(process.env.SELLIO_INTEGRATION_ENCRYPTION_KEY || '', 'base64');
  if (value.length !== 32) throw new Error('Integration encryption key is not configured');
  return value;
}
export function sealIntegration(namespace: string, recordKey: string, value: any) {
  if (namespace !== 'sellio-connector' || !protectedRecord(recordKey) || !value?.metadata) return value;
  const metadata = { ...value.metadata }, secrets: Record<string, string> = {};
  for (const field of fields) if (typeof metadata[field] === 'string' && metadata[field]) { secrets[field] = metadata[field]; delete metadata[field]; }
  if (!Object.keys(secrets).length) return value;
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(recordKey));
  const body = Buffer.concat([cipher.update(JSON.stringify(secrets), 'utf8'), cipher.final()]);
  metadata.sealed_credentials = Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  return { ...value, metadata };
}
export function openIntegration(namespace: string, recordKey: string, value: any) {
  if (namespace !== 'sellio-connector' || !protectedRecord(recordKey) || !value?.metadata?.sealed_credentials) return value;
  const data = Buffer.from(value.metadata.sealed_credentials, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(recordKey)); decipher.setAuthTag(data.subarray(12, 28));
  const secrets = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'));
  return { ...value, metadata: { ...value.metadata, ...secrets } };
}

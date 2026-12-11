import { spawnSync } from 'node:child_process';

const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run using npm run verify:release.');
const steps = [
  ['audit', '--omit=dev', '--audit-level=high'],
  ['run', 'check'],
  ['run', 'test:admin-api'],
  ['run', 'test:allegro'],
  ['run', 'test:ebay'],
  ['exec', '--', 'playwright', 'test', '--config', 'playwright.readiness.config.ts'],
  ['exec', '--', 'playwright', 'test', '--config', 'playwright.readiness.config.ts'],
  ['exec', '--', 'playwright', 'test', '--config', 'playwright.auth.config.ts', '--grep', 'renews an expired legacy session|product list retries a transient|local skeleton separates navigation from API /admin/produkty', '--workers=1'],
  ['run', 'build'],
];
for (const [index, args] of steps.entries()) {
  console.log(`\nRelease check ${index + 1}/${steps.length}: npm ${args.join(' ')}`);
  const result = spawnSync(process.execPath, [npm, ...args], {
    stdio: 'inherit',
    env: { ...process.env, READINESS_PRODUCTION: index === 6 ? 'true' : 'false' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log('\nLocal release checks passed. Staging integration checks and deployment approval are still required.');

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const id = randomUUID().slice(0, 8);
const containers = [];
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
try {
  for (const role of ['site', 'panel', 'runtime']) {
    execFileSync('docker', ['build', '-f', 'deploy/hostinger/Dockerfile', '--target', role, '-t', `sellnexo-${role}:test`, '.'], { stdio: 'inherit' });
    const name = `sellnexo-smoke-${role}-${id}`;
    docker('run', '-d', '--name', name, '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges:true', '-p', '127.0.0.1::8080',
      '-e', 'APP_ORIGIN=https://app.sellnexo.pl',
      '-e', 'PUBLIC_SUPABASE_URL=https://example.invalid', '-e', 'PUBLIC_SUPABASE_PUBLISHABLE_KEY=test',
      `sellnexo-${role}:test`);
    containers.push(name);
    const port = docker('port', name, '8080/tcp').split(':').at(-1);
    const origin = `http://127.0.0.1:${port}`;
    let healthy = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      try { if ((await fetch(`${origin}/healthz`)).ok) { healthy = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.ok(healthy, `${role}: startup failed: ${docker('logs', name)}`);
    if (role === 'site') {
      const response = await fetch(origin); assert.equal(response.status, 200);
      assert.match(await response.text(), /Sellnexo/);
      assert.equal((await fetch(`${origin}/admin`, { redirect: 'manual' })).headers.get('location'), 'https://app.sellnexo.pl/admin');
    } else if (role === 'panel') {
      assert.equal((await fetch(`${origin}/logowanie`)).status, 200);
      assert.equal((await fetch(`${origin}/demo/zadania`)).status, 200);
      assert.equal((await fetch(`${origin}/sitemap.xml`)).status, 404);
    } else {
      assert.equal((await fetch(`${origin}/v1/admin/status`)).status, 401);
    }
    // Test signal handling in the same Linux runtime as production.
    docker('stop', '--time', '5', name);
    assert.equal(docker('inspect', '--format', '{{.State.ExitCode}}', name), '0');
    console.log(`OK: ${role} image starts read-only, serves requests and shuts down cleanly.`);
  }
} finally {
  for (const name of containers) docker('rm', '-f', name);
}

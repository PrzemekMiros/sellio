import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/components/consent/consent-bootstrap.js', import.meta.url), 'utf8');
const all = { preferences: true, analytics: true, marketing: true };
function boot({ stored = null, gpc = false, blocked = false } = {}) {
  const listeners = {};
  const window = { addEventListener: (name, fn) => { listeners[name] = fn; }, dispatchEvent() {} };
  const localStorage = { getItem: () => stored, setItem: (_, value) => { if (blocked) throw Error('Storage disabled'); stored = value; } };
  runInNewContext(source, { window, localStorage, navigator: { globalPrivacyControl: gpc }, CustomEvent: class { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } } });
  return { api: window.sellnexoConsent, calls: window.dataLayer, listeners };
}
test('default denies all four measurement signals; choices can be withdrawn', () => {
  const { api, calls } = boot();
  const keys = ['analytics_storage', 'ad_storage', 'ad_user_data', 'ad_personalization'];
  assert.equal(calls[0][1], 'default');
  keys.forEach(key => assert.equal(calls[0][2][key], 'denied'));
  api.save(all);
  keys.forEach(key => assert.equal(calls.at(-1)[2][key], 'granted'));
  api.save({ preferences: false, analytics: true, marketing: false });
  assert.equal(calls.at(-1)[2].analytics_storage, 'granted');
  keys.slice(1).forEach(key => assert.equal(calls.at(-1)[2][key], 'denied'));
});
test('expired, malformed, future and incomplete records cannot restore consent', () => {
  for (const stored of ['broken', JSON.stringify({ version: 1, savedAt: Date.now() }), JSON.stringify({ version: 1, savedAt: Date.now() + 60000, ...all }), JSON.stringify({ version: 1, savedAt: Date.now() - 181 * 86400000, ...all })]) {
    const { api, calls } = boot({ stored });
    assert.equal(api.get(), null);
    assert.equal(calls.length, 1);
  }
});
test('saved choices restore only after denied defaults and GPC overrides marketing', () => {
  const { api, calls } = boot({ gpc: true, stored: JSON.stringify({ version: 1, savedAt: Date.now(), ...all }) });
  assert.equal(calls[0][1], 'default');
  assert.equal(calls[1][1], 'update');
  assert.equal(api.get().marketing, false);
  api.save(all);
  assert.equal(calls.at(-1)[2].ad_user_data, 'denied');
});
test('blocked storage still applies choices and reports persistence failure', () => {
  const { api, calls } = boot({ blocked: true });
  assert.equal(api.save(all), false);
  assert.equal(calls.at(-1)[2].analytics_storage, 'granted');
});
test('clearing storage in another tab revokes current consent', () => {
  const { api, calls, listeners } = boot({ blocked: true });
  api.save(all);
  listeners.storage({ key: null });
  assert.equal(api.get(), null);
  assert.equal(calls.at(-1)[2].ad_storage, 'denied');
});

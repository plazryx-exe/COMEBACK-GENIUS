import assert from 'node:assert/strict';

const origin = 'https://strongroom-community.mr-sharmaji-personal.workers.dev';
const sent = [];
const calls = [];
let listener;
globalThis.location = { origin };
globalThis.window = {
  addEventListener(type, callback) { if (type === 'message') listener = callback; },
  postMessage(data, target) { sent.push({ data, target }); },
};
globalThis.chrome = { runtime: { async sendMessage(message) {
  calls.push(message);
  if (message.type === 'STRONGROOM_STATUS') return { connected: true, paired: true, rules: 3, active: true };
  return { ok: true };
} } };

await import('../dist/siteBridge.js');
assert.equal(sent[0].data.ready, true);
const request = (id, action, extra = {}) => listener({
  source: window, origin, data: { channel: 'strongroom-site-v1', direction: 'to-extension', id, action, ...extra },
});
await request('status-1', 'status');
assert.equal(sent.at(-1).data.status.connected, true);
assert.equal(sent.at(-1).data.status.rules, 3);
const key = 'A'.repeat(44);
await request('profile-1', 'connect-profile', { deviceKey: key });
assert.deepEqual(calls.at(-1), { type: 'STRONGROOM_CONNECT_PROFILE', deviceKey: key, siteUrl: origin });
assert.equal(sent.at(-1).data.status.connectedProfile, true);
const before = calls.length;
await request('profile-2', 'connect-profile', { deviceKey: 'short' });
assert.equal(calls.length, before);
await listener({ source: window, origin: 'https://example.com', data: { channel: 'strongroom-site-v1', direction: 'to-extension', id: 'evil', action: 'connect-profile', deviceKey: key } });
assert.equal(calls.length, before);
console.log('Website extension bridge status, profile handoff, and origin checks passed.');

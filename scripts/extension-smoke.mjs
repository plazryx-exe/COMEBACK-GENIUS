import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const interval = globalThis.setInterval;
globalThis.setInterval = (callback, delay) => {
  const timer = interval(callback, delay);
  timer.unref();
  return timer;
};

const listeners = {};
const tabs = [
  { id: 1, url: 'https://www.youtube.com/shorts/example' },
  { id: 2, url: 'https://www.youtube.com/watch?v=study' },
  { id: 3, url: 'https://discord.com/channels/example' },
];
const state = {
  session: { status: 'SEALED', endsAt: Date.now() + 300000, passUntil: null },
  browserSettings: { hideShorts: true, hideReels: true, youtubeStudyMode: false, hideRecommendations: true, allowedChannels: [] },
  categories: [
    { id: 'video', enabled: true, items: [{ id: 'youtube-shorts', enabled: true }] },
    { id: 'chat', enabled: true, items: [{ id: 'discord', enabled: true, domain: 'discord.com' }] },
  ],
};
const data = { strongroomState: state };
let installedRules = [];
let accessLevel = '';
const redirects = [];
const opened = [];
globalThis.chrome = {
  storage: {
    local: {
      get: async key => ({ [key]: data[key] }),
      set: async value => Object.assign(data, value),
      setAccessLevel: async value => { accessLevel = value.accessLevel; },
    },
    onChanged: { addListener: fn => { listeners.storage = fn; } },
  },
  declarativeNetRequest: {
    getDynamicRules: async () => installedRules,
    updateDynamicRules: async ({ removeRuleIds, addRules }) => {
      installedRules = installedRules.filter(rule => !removeRuleIds.includes(rule.id)).concat(addRules);
    },
  },
  alarms: {
    create: async () => {},
    clear: async () => true,
    onAlarm: { addListener: fn => { listeners.alarm = fn; } },
  },
  tabs: {
    query: async () => tabs,
    update: async (id, value) => { redirects.push({ id, url: value.url }); },
    create: async value => { opened.push(value.url); },
    sendMessage: async () => {},
  },
  runtime: {
    getURL: path => `chrome-extension://test/${path}`,
    openOptionsPage: async () => {},
    onInstalled: { addListener: fn => { listeners.installed = fn; } },
    onStartup: { addListener: fn => { listeners.startup = fn; } },
    onMessage: { addListener: fn => { listeners.message = fn; } },
  },
  action: { onClicked: { addListener: fn => { listeners.action = fn; } } },
  idle: { queryState: async () => 'idle' },
  windows: { getLastFocused: async () => ({ focused: false }) },
};

await import('../dist/background.js');
await new Promise(resolve => setTimeout(resolve, 50));
assert.equal(accessLevel, 'TRUSTED_CONTEXTS');
assert.ok(installedRules.some(rule => rule.condition.urlFilter === '||youtube.com/shorts/'));
assert.ok(installedRules.some(rule => rule.condition.requestDomains?.includes('discord.com')));
assert.deepEqual(redirects.map(item => item.id).sort(), [1, 3]);
assert.ok(redirects.every(item => item.url.endsWith('/blocked.html')));

const send = (message, sender = {}) => new Promise(resolve => {
  assert.equal(listeners.message(message, sender, resolve), true);
});
const ready = await send({ type: 'STRONGROOM_STATUS' });
assert.equal(ready.active, true);
assert.equal(ready.rules, installedRules.length);
assert.equal(ready.connected, false);
assert.equal(ready.paired, false);
assert.deepEqual(await send({ type: 'STRONGROOM_SYNC' }), { ok: true });
assert.deepEqual(await send({ type: 'STRONGROOM_TEST' }), { ok: true });
assert.deepEqual(opened, ['https://example.com/strongroom-check']);
assert.ok(installedRules.some(rule => rule.id === 900000));

const oldState = data.strongroomState;
const passState = { ...oldState, session: { ...oldState.session, status: 'PASS_ACTIVE', passUntil: Date.now() + 300000 } };
data.strongroomState = passState;
listeners.storage({ strongroomState: { oldValue: oldState, newValue: passState } }, 'local');
await new Promise(resolve => setTimeout(resolve, 50));
assert.deepEqual(installedRules.map(rule => rule.id), [900000]);
const pass = await send({ type: 'STRONGROOM_STATUS' });
assert.equal(pass.active, false);
assert.equal(pass.rules, 0);

let socketOpened = false;
globalThis.fetch = async url => {
  if (url === 'http://127.0.0.1:35327/pair') return { ok: true, json: async () => ({ token: 'local-token' }) };
  if (url === 'http://127.0.0.1:35327/pair-request') return { ok: true, json: async () => ({ id: 'A'.repeat(32) }) };
  if (url === `http://127.0.0.1:35327/pair-result/${'A'.repeat(32)}`)
    return { ok: true, json: async () => ({ status: 'approved', token: 'local-token' }) };
  assert.fail(`Unexpected bridge request: ${url}`);
};
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 0;
  constructor(url) {
    assert.equal(url, 'ws://127.0.0.1:35327/bridge?token=local-token');
    setTimeout(() => { this.readyState = 1; socketOpened = true; this.onopen(); }, 20);
  }
  send(raw) {
    const message = JSON.parse(raw);
    if (message.type === 'cloud-profile-request')
      setTimeout(() => this.onmessage({ data: JSON.stringify({ type: 'cloud-profile-result', requestId: message.requestId, accepted: true }) }), 10);
  }
  close() { this.readyState = 3; this.onclose?.(); }
};
const pairing = send({ type: 'STRONGROOM_PAIR', code: '123456', state });
assert.equal(socketOpened, false);
assert.deepEqual(await pairing, { ok: true });
assert.equal(socketOpened, true);
assert.equal((await send({ type: 'STRONGROOM_STATUS' })).connected, true);
const communityOrigin = 'https://strongroom-community.mr-sharmaji-personal.workers.dev';
const profileRequest = { type: 'STRONGROOM_CONNECT_PROFILE', siteUrl: communityOrigin, deviceKey: 'A'.repeat(44) };
assert.deepEqual(await send(profileRequest, { tab: { id: 9 }, url: `${communityOrigin}/` }), { ok: true });
assert.equal((await send(profileRequest)).ok, false);
assert.deepEqual(await send({ type: 'STRONGROOM_REQUEST_APPROVAL' }), { ok: true });
assert.equal((await send({ type: 'STRONGROOM_STATUS' })).connected, true);

const manifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
assert.equal(manifest.background.service_worker, 'background.js');
assert.equal(manifest.content_scripts[0].js[0], 'content.js');
assert.doesNotMatch(await readFile('dist/content.js', 'utf8'), /^import\s/m);
console.log('Extension rule sync, code and approval pairing, test block, redirects, pass, and package checks passed.');

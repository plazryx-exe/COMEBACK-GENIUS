import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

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

const send = message => new Promise(resolve => {
  assert.equal(listeners.message(message, {}, resolve), true);
});
assert.deepEqual(await send({ type: 'STRONGROOM_STATUS' }), { active: true, rules: installedRules.length });
assert.deepEqual(await send({ type: 'STRONGROOM_SYNC' }), { ok: true });

const oldState = data.strongroomState;
const passState = { ...oldState, session: { ...oldState.session, status: 'PASS_ACTIVE', passUntil: Date.now() + 300000 } };
data.strongroomState = passState;
listeners.storage({ strongroomState: { oldValue: oldState, newValue: passState } }, 'local');
await new Promise(resolve => setTimeout(resolve, 50));
assert.equal(installedRules.length, 0);
assert.deepEqual(await send({ type: 'STRONGROOM_STATUS' }), { active: false, rules: 0 });

const manifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
assert.equal(manifest.background.service_worker, 'background.js');
assert.equal(manifest.content_scripts[0].js[0], 'content.js');
assert.doesNotMatch(await readFile('dist/content.js', 'utf8'), /^import\s/m);
console.log('Extension rule sync, status check, existing-tab redirects, pass, and package checks passed.');

import { createBlockRules, guardActive, isBlockedUrl, normalizeDomain } from './rules';
import type { AppState, BrowserStats } from '../state/types';

const STATE_KEY = 'strongroomState';
const STATS_KEY = 'strongroomStats';
const TICK_ALARM = 'strongroom-minute';
const EXPIRY_ALARM = 'strongroom-expiry';
const TEST_ALARM = 'strongroom-test-clear';
const TEST_RULE_ID = 900000;
const TOKEN_KEY = 'strongroomDesktopToken';
const CONNECTED_KEY = 'strongroomBridgeConnected';
const BRIDGE_HTTP = 'http://127.0.0.1:35327';
const BRIDGE_WS = 'ws://127.0.0.1:35327/bridge';
let bridgeSocket: WebSocket | null = null;
let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let connectPromise: Promise<boolean> | null = null;
let bridgeError = '';
let lastDesktopState = '';
const profileRequests = new Map<string, (accepted: boolean) => void>();
const communityOrigin = 'https://strongroom-community.mr-sharmaji-personal.workers.dev';

function sendBridge(message: unknown): void {
  if (bridgeSocket?.readyState === WebSocket.OPEN) bridgeSocket.send(JSON.stringify(message));
}

async function connectBridge(): Promise<boolean> {
  if (bridgeSocket?.readyState === WebSocket.OPEN) return true;
  if (connectPromise) return connectPromise;
  const token = (await chrome.storage.local.get(TOKEN_KEY))[TOKEN_KEY] as string | undefined;
  if (!token) return false;
  if (connectPromise) return connectPromise;
  connectPromise = new Promise<boolean>(resolve => {
    const socket = new WebSocket(`${BRIDGE_WS}?token=${encodeURIComponent(token)}`);
    bridgeSocket = socket;
    let settled = false;
    const finish = (connected: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      resolve(connected);
    };
    const deadline = setTimeout(() => { bridgeError = 'The Windows connection timed out.'; socket.close(); finish(false); }, 6000);
    socket.onopen = () => {
    bridgeError = '';
    void chrome.storage.local.set({ [CONNECTED_KEY]: true });
    keepAliveTimer = setInterval(() => sendBridge({ type: 'ping' }), 20_000);
    void chrome.storage.local.get(STATS_KEY).then(data => {
      if (data[STATS_KEY]) sendBridge({ type: 'stats', stats: data[STATS_KEY] });
    });
    finish(true);
  };
  socket.onmessage = event => {
    try {
      const message = JSON.parse(String(event.data)) as { type: string; state?: AppState; requestId?: string; accepted?: boolean };
      if (message.type === 'cloud-profile-result' && message.requestId) {
        profileRequests.get(message.requestId)?.(message.accepted === true);
        profileRequests.delete(message.requestId);
      }
      if (message.type === 'state' && message.state) {
        lastDesktopState = JSON.stringify(message.state);
        void chrome.storage.local.set({ [STATE_KEY]: message.state });
      }
      if (message.type === 'need-state') void readState().then(state => { if (state) sendBridge({ type: 'state', state }); });
    } catch { /* Ignore malformed local bridge data. */ }
  };
  socket.onclose = () => {
    finish(false);
    if (bridgeSocket !== socket) return;
    bridgeSocket = null;
    bridgeError ||= 'Connection closed. Check that the Windows app is open, then reconnect.';
    if (keepAliveTimer) clearInterval(keepAliveTimer);
    keepAliveTimer = null;
    void chrome.storage.local.set({ [CONNECTED_KEY]: false });
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => { void connectBridge(); }, 5_000);
  };
    socket.onerror = () => { bridgeError = 'Connection refused. Reconnect with the current code if the app was reinstalled.'; socket.close(); };
  });
  try { return await connectPromise; }
  finally { connectPromise = null; }
}

async function pairDesktop(code: string, state?: AppState): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetch(`${BRIDGE_HTTP}/pair`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, state }),
    });
    if (!response.ok) return { ok: false, error: response.status === 401 ? 'Code rejected. Read the current code in the Windows app.' : response.status === 429 ? 'Too many attempts. Wait one minute.' : 'Windows app unavailable.' };
    const data = await response.json() as { token?: string };
    if (!data.token) return { ok: false, error: 'Windows app did not return a pairing token.' };
    return await savePairing(data.token);
  } catch { return { ok: false, error: 'Windows app unavailable. Keep STRONGROOM.exe open.' }; }
}

async function savePairing(token: string): Promise<{ ok: boolean; error?: string }> {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (keepAliveTimer) clearInterval(keepAliveTimer);
  keepAliveTimer = null;
  const previousSocket = bridgeSocket;
  bridgeSocket = null;
  previousSocket?.close();
  await chrome.storage.local.set({ [TOKEN_KEY]: token, [CONNECTED_KEY]: false });
  const connected = await connectBridge();
  return connected ? { ok: true } : { ok: false, error: bridgeError || 'Approved, but the live connection did not open. Try Connect again.' };
}

async function requestDesktopApproval(): Promise<{ ok: boolean; error?: string }> {
  try {
    const request = await fetch(`${BRIDGE_HTTP}/pair-request`, { method: 'POST' });
    if (request.status === 429) return { ok: false, error: 'Too many requests. Wait two minutes, then try again.' };
    if (!request.ok) return { ok: false, error: `Windows app rejected the request (HTTP ${request.status}). Restart Strongroom.` };
    const { id } = await request.json() as { id?: string };
    if (!id || !/^[A-F0-9]{32}$/.test(id)) return { ok: false, error: 'Windows app returned an invalid approval request.' };
    for (let attempt = 0; attempt < 30; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const result = await fetch(`${BRIDGE_HTTP}/pair-result/${id}`);
      if (result.status === 403) return { ok: false, error: 'Connection was declined in the Windows app.' };
      if (!result.ok) return { ok: false, error: `Approval expired (HTTP ${result.status}). Try again.` };
      const body = await result.json() as { status?: string; token?: string };
      if (body.status === 'approved' && body.token) return savePairing(body.token);
    }
    return { ok: false, error: 'Approval timed out. Try again or use the code.' };
  } catch { return { ok: false, error: 'Windows app unavailable. Open it and try again.' }; }
}

async function bridgeStatus() {
  const token = (await chrome.storage.local.get(TOKEN_KEY))[TOKEN_KEY] as string | undefined;
  const connected = bridgeSocket?.readyState === WebSocket.OPEN;
  if (token && !connected && !connectPromise) void connectBridge();
  return { appOnline: connected, paired: !!token, connected, connecting: !!connectPromise, error: bridgeError };
}

async function connectCloudProfile(deviceKey: string, siteUrl: string): Promise<{ ok: boolean; error?: string }> {
  if (siteUrl !== communityOrigin && siteUrl !== 'http://127.0.0.1:8791') return { ok: false, error: 'Unrecognized Strongroom website.' };
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(deviceKey)) return { ok: false, error: 'Invalid profile key.' };
  if (!(await connectBridge()) || bridgeSocket?.readyState !== WebSocket.OPEN)
    return { ok: false, error: 'Connect the extension to the Windows app first.' };
  const requestId = crypto.randomUUID();
  const accepted = await new Promise<boolean>(resolve => {
    const timeout = setTimeout(() => { profileRequests.delete(requestId); resolve(false); }, 45_000);
    profileRequests.set(requestId, result => { clearTimeout(timeout); resolve(result); });
    sendBridge({ type: 'cloud-profile-request', requestId, siteUrl, deviceKey });
  });
  return accepted ? { ok: true } : { ok: false, error: 'Windows app did not approve the profile. Try again or use the key manually.' };
}

async function readState(): Promise<AppState | undefined> {
  const data = await chrome.storage.local.get(STATE_KEY);
  return data[STATE_KEY] as AppState | undefined;
}

async function performSync(state?: AppState): Promise<void> {
  const current = state ?? await readState();
  const rules = createBlockRules(current);
  const installed = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: installed.filter(rule => rule.id !== TEST_RULE_ID).map(rule => rule.id),
    addRules: rules,
  });
  await chrome.alarms.clear(EXPIRY_ALARM);
  if (current?.session) {
    const next = [current.session.endsAt, current.session.status === 'PASS_ACTIVE' ? current.session.passUntil : null]
      .filter((value): value is number => typeof value === 'number' && value > Date.now())
      .sort((a, b) => a - b)[0];
    if (next) await chrome.alarms.create(EXPIRY_ALARM, { when: next });
  }
}

let syncQueue: Promise<void> = Promise.resolve();
function syncRules(state?: AppState): Promise<void> {
  syncQueue = syncQueue.catch(() => {}).then(() => performSync(state));
  return syncQueue;
}

function contentState(state?: AppState) {
  return state ? {
    session: state.session,
    categories: state.categories.map(category => ({
      id: category.id, enabled: category.enabled,
      items: category.items.map(item => ({ id: item.id, enabled: item.enabled })),
    })),
    browserSettings: state.browserSettings,
  } : {};
}

async function updateContentScripts(state?: AppState): Promise<void> {
  const tabs = await chrome.tabs.query({ url: ['*://*.youtube.com/*', '*://*.instagram.com/*'] });
  await Promise.all(tabs.filter(tab => tab.id !== undefined).map(tab =>
    chrome.tabs.sendMessage(tab.id!, { type: 'STRONGROOM_CONTENT_UPDATE', state: contentState(state) }).catch(() => {})));
}

async function enforceExistingTabs(state?: AppState): Promise<void> {
  if (!guardActive(state)) return;
  const tabs = await chrome.tabs.query({});
  const blockedPage = chrome.runtime.getURL('blocked.html');
  await Promise.all(tabs.filter(tab => tab.id !== undefined && tab.url && isBlockedUrl(state, tab.url))
    .map(tab => chrome.tabs.update(tab.id!, { url: blockedPage }).catch(() => {})));
}

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function sampleUsage(): Promise<void> {
  const idle = await chrome.idle.queryState(60);
  if (idle !== 'active') return;
  const window = await chrome.windows.getLastFocused({ populate: true });
  if (!window.focused) return;
  const activeTab = window.tabs?.find(tab => tab.active);
  if (!activeTab?.url) return;
  let host: string | null = null;
  try { host = normalizeDomain(new URL(activeTab.url).hostname); } catch { return; }
  if (!host) return;
  const stored = await chrome.storage.local.get(STATS_KEY);
  const current = (stored[STATS_KEY] as BrowserStats | undefined) ?? { byDay: {}, sampledAt: null };
  if (current.sampledAt && Date.now() - current.sampledAt < 55_000) return;
  const day = localDayKey(new Date());
  const days = { ...current.byDay, [day]: { ...(current.byDay[day] ?? {}) } };
  days[day][host] = (days[day][host] ?? 0) + 1;
  const keys = Object.keys(days).sort();
  for (const oldKey of keys.slice(0, Math.max(0, keys.length - 30))) delete days[oldKey];
  await chrome.storage.local.set({ [STATS_KEY]: { byDay: days, sampledAt: Date.now() } satisfies BrowserStats });
}

async function initialize(): Promise<void> {
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
  await syncRules();
  await enforceExistingTabs(await readState());
  await connectBridge();
}

chrome.runtime.onInstalled.addListener(details => {
  void initialize();
  if (details.reason === 'install') void chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(() => { void initialize(); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STATE_KEY]) {
    const state = changes[STATE_KEY].newValue as AppState;
    void syncRules(state);
    void updateContentScripts(state);
    void enforceExistingTabs(state);
    const serial = JSON.stringify(state);
    if (serial !== lastDesktopState) sendBridge({ type: 'state', state });
    lastDesktopState = '';
  }
  if (area === 'local' && changes[STATS_KEY]) sendBridge({ type: 'stats', stats: changes[STATS_KEY].newValue ?? { byDay: {}, sampledAt: null } });
  if (area === 'local' && changes[TOKEN_KEY]?.newValue) void connectBridge();
});
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === TICK_ALARM) { void sampleUsage(); void syncRules(); }
  if (alarm.name === EXPIRY_ALARM) void syncRules();
  if (alarm.name === TEST_ALARM) void chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [TEST_RULE_ID] });
});
chrome.action.onClicked.addListener(() => { void chrome.runtime.openOptionsPage(); });
chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
  if (typeof message !== 'object' || message === null || !('type' in message)) return;
  if (message.type === 'STRONGROOM_STATUS') {
    void (async () => {
      try {
        await syncRules();
        const state = await readState();
        const rules = await chrome.declarativeNetRequest.getDynamicRules();
        respond({ active: guardActive(state), rules: rules.filter(rule => rule.id !== TEST_RULE_ID).length, ...await bridgeStatus() });
      } catch (error) { respond({ active: false, rules: 0, error: error instanceof Error ? error.message : 'Could not install website rules.' }); }
    })();
    return true;
  }
  if (message.type === 'STRONGROOM_CONTENT_STATE') {
    void readState().then(state => respond(contentState(state)));
    return true;
  }
  if (message.type === 'STRONGROOM_PAIR') {
    const code = 'code' in message && typeof message.code === 'string' ? message.code : '';
    const state = 'state' in message ? message.state as AppState : undefined;
    void pairDesktop(code, state).then(respond);
    return true;
  }
  if (message.type === 'STRONGROOM_REQUEST_APPROVAL') {
    void requestDesktopApproval().then(respond);
    return true;
  }
  if (message.type === 'STRONGROOM_CONNECT_PROFILE') {
    const senderOrigin = sender.url ? new URL(sender.url).origin : '';
    if (!sender.tab || (senderOrigin !== communityOrigin && senderOrigin !== 'http://127.0.0.1:8791')) {
      respond({ ok: false, error: 'Only the Strongroom website can request a profile link.' });
      return true;
    }
    const deviceKey = 'deviceKey' in message && typeof message.deviceKey === 'string' ? message.deviceKey : '';
    const siteUrl = 'siteUrl' in message && typeof message.siteUrl === 'string' ? message.siteUrl : '';
    if (siteUrl !== senderOrigin) { respond({ ok: false, error: 'Website origin changed.' }); return true; }
    void connectCloudProfile(deviceKey, siteUrl).then(respond);
    return true;
  }
  if (message.type === 'STRONGROOM_TEST') {
    void (async () => {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({
          removeRuleIds: [TEST_RULE_ID],
          addRules: [{ id: TEST_RULE_ID, priority: 100, action: { type: 'block' }, condition: { urlFilter: '||example.com/strongroom-check', resourceTypes: ['main_frame'] } }],
        });
        await chrome.alarms.create(TEST_ALARM, { delayInMinutes: 0.5 });
        await chrome.tabs.create({ url: 'https://example.com/strongroom-check' });
        respond({ ok: true });
      } catch (error) { respond({ ok: false, error: error instanceof Error ? error.message : 'Could not test website blocking.' }); }
    })();
    return true;
  }
  if (message.type === 'STRONGROOM_OPEN') { void chrome.runtime.openOptionsPage(); respond({ ok: true }); }
  if (message.type === 'STRONGROOM_SYNC') { void syncRules().then(() => respond({ ok: true }), error => respond({ ok: false, error: String(error) })); return true; }
});

void initialize();

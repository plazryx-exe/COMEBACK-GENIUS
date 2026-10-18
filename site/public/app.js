const root = document.getElementById('root');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = minutes => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
const hours = minutes => `${(minutes / 60).toFixed(1)}H`;
const date = value => value ? new Date(value).toLocaleString() : '—';
const state = { user: null, stats: null, leaderboard: [], ranks: [], tab: 'Overview', room: 'Study Hall', rooms: [], messages: [], children: [], parents: [], authMode: 'register', modal: null, invite: '', light: localStorage.getItem('sr-site-light') === '1', extension: { available: false, connected: false, paired: false, rules: 0 } };
const menu = ['Overview', 'Leaderboard', 'Parents', 'Community', 'Connect', 'Profile', 'Credits'];
let poll;
const siteRequests = new Map();

function extensionRequest(action, extras = {}, timeoutMs = 4000) {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { siteRequests.delete(id); reject(new Error('Chrome extension did not answer. Reload this page and check the extension.')); }, timeoutMs);
    siteRequests.set(id, result => { clearTimeout(timer); resolve(result); });
    window.postMessage({ channel: 'strongroom-site-v1', direction: 'to-extension', id, action, ...extras }, location.origin);
  });
}

window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin) return;
  const data = event.data;
  if (!data || data.channel !== 'strongroom-site-v1' || data.direction !== 'from-extension') return;
  if (data.ready) { state.extension.available = true; void refreshExtension(); return; }
  if (typeof data.id !== 'string') return;
  siteRequests.get(data.id)?.(data.status);
  siteRequests.delete(data.id);
});

async function refreshExtension() {
  try {
    const result = await extensionRequest('status');
    state.extension = { available: true, connected: result.connected === true, paired: result.paired === true, rules: result.rules || 0 };
  } catch { state.extension = { available: false, connected: false, paired: false, rules: 0 }; }
  if (state.tab === 'Connect' && state.user) render();
}

async function api(path, options = {}) {
  const response = await fetch(path, { credentials: 'same-origin', headers: options.body ? { 'content-type': 'application/json' } : {}, ...options, body: options.body ? JSON.stringify(options.body) : undefined });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
function notice(message, warning = false) {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const node = document.createElement('div');
  node.className = 'toast'; node.setAttribute('role', 'status');
  node.style.borderColor = warning ? 'var(--signal)' : 'var(--amber)'; node.textContent = message;
  document.body.append(node); setTimeout(() => node.remove(), 5500);
}
function modal(title, text, key) {
  state.modal = { title, text, key }; render();
}
function renderModal() {
  if (!state.modal) return '';
  const { title, text, key } = state.modal;
  return `<div class="modal-backdrop"><div class="modal plate" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="eyebrow">KEEP THIS PRIVATE</div><h2>${esc(title)}</h2><p>${esc(text)}</p><div class="key-box" id="one-time-key">${esc(key)}</div><div class="actions"><button class="button" data-action="copy-key">COPY CODE</button><button class="button secondary" data-action="close-modal">I SAVED IT</button></div></div></div>`;
}
function rankStrip() {
  const score = state.stats?.verifiedMinutes || 0;
  return `<div class="rank-strip">${state.ranks.map(item => `<div class="rank-step ${score >= item.minutes ? 'active' : ''}" title="${esc(item.name)} at ${item.minutes / 60} hours"><span class="rank-emblem rank-${esc(item.name.toLowerCase())}" aria-hidden="true"></span>${esc(item.name)}<small>${item.minutes / 60}H</small></div>`).join('')}</div>`;
}
function renderAuth() {
  const register = state.authMode === 'register';
  return `<div class="auth-layout"><section class="plate auth-hero"><div class="eyebrow">STRONGROOM / COMMUNITY CIRCUIT</div><h1>LOCK THE<br>WORLD OUT.<br>STUDY IN.</h1><p>See your verified study time from anywhere, invite a parent to view your totals, and join adult study rooms. Your app list, blocked websites, notes, and camera data stay on your device.</p><div class="readout"><strong>${state.leaderboard.length.toString().padStart(2, '0')}</strong><span>FOCUS LEADERS ONLINE</span></div>${rankStrip()}<button class="button secondary" data-action="show-credits">EXPLORE MEGA CREDITS</button></section><section class="plate auth-panel"><div class="eyebrow">${register ? 'CREATE A PROFILE' : 'RETURN TO YOUR PROFILE'}</div><h2>${register ? 'START HERE.' : 'WELCOME BACK.'}</h2><div class="auth-switch"><button class="button ${register ? '' : 'secondary'}" data-action="auth-register">NEW PROFILE</button><button class="button ${register ? 'secondary' : ''}" data-action="auth-login">RECOVERY CODE</button></div>${register ? `<form id="register-form"><label class="field"><span class="label">DISPLAY NAME</span><input class="input" name="handle" maxlength="24" required placeholder="Your study name"></label><label class="field"><span class="label">PROFILE TYPE</span><select class="input" name="role"><option value="student">Student</option><option value="parent">Parent / guardian</option></select></label><label class="checkrow"><input type="checkbox" name="minor">I am under 18</label><p class="helper">Under-18 profiles stay private until linked to a parent and cannot enter chat. A recovery code is shown once; keep it safe because there is no email reset.</p><button class="button" type="submit">CREATE CLOUD PROFILE</button></form>` : `<form id="login-form"><label class="field"><span class="label">PRIVATE RECOVERY CODE</span><input class="input" name="recoveryKey" required autocomplete="off" placeholder="Paste your saved code"></label><p class="helper">This code opens your profile on a new device. Never share it in a study room.</p><button class="button" type="submit">OPEN PROFILE</button></form>`}<div class="notice" style="margin-top:20px">Leaderboards are opt-in. Idle minutes never add to ranked time. Activity is an estimate, not proof of learning.</div></section></div>`;
}
function renderOverview() {
  const stats = state.stats || { verifiedMinutes: 0, inactiveMinutes: 0, sessions: 0, rank: 'Bronze', weekly: [] };
  const days = Array.from({ length: 7 }, (_, offset) => { const d = new Date(); d.setDate(d.getDate() - 6 + offset); return d; });
  const byDay = Object.fromEntries((stats.weekly || []).map(item => [item.day, item.minutes]));
  const bar = days.map(d => { const key = d.toISOString().slice(0, 10), n = Number(byDay[key] || 0); return `<div class="bar"><i style="height:${Math.max(4, Math.min(100, n / 180 * 100))}%"></i><span>${d.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase()}</span></div>`; }).join('');
  return `<div class="screen-head"><div><div class="eyebrow">01 / PERSONAL INSTRUMENT</div><h1>YOUR FOCUS.</h1></div><span class="serial">${esc(state.user.handle)} / ${esc(stats.rank)}</span></div><div class="plate hero"><div><div class="eyebrow">VERIFIED STUDY TIME</div><h2>THE WORK ADDS UP.</h2><p>Only completed sessions with recent Windows activity contribute to the shared score. Sessions remain in your local log even when your PC is idle.</p><div class="actions"><button class="button" data-tab="Connect">CONNECT WINDOWS APP</button><button class="button secondary" data-tab="Leaderboard">VIEW LEADERBOARD</button></div></div><div class="readout"><strong>${hours(stats.verifiedMinutes)}</strong><span>RANKED FOCUS · ${esc(stats.rank)}</span></div></div><div class="stats" style="margin:17px 0"><div class="stat"><span>RANK</span><strong>${esc(stats.rank)}</strong></div><div class="stat"><span>COMPLETED SEALS</span><strong>${stats.sessions}</strong></div><div class="stat"><span>ACTIVE TIME</span><strong>${fmt(stats.verifiedMinutes)}</strong></div><div class="stat"><span>INACTIVE TIME</span><strong>${fmt(stats.inactiveMinutes)}</strong></div></div><div class="grid two"><section class="plate"><div class="eyebrow">RANK LADDER</div><h2>YOUR NEXT METAL.</h2>${rankStrip()}<p class="helper">Rank thresholds count verified hours. Public placement requires your choice in Profile.</p></section><section class="plate"><div class="eyebrow">PAST SEVEN DAYS</div><h2>WORK LOG.</h2><div class="bars">${bar}</div><p class="helper">Last completed session: ${date(stats.lastSessionAt)}</p></section></div>`;
}
function renderLeaderboard() {
  return `<div class="screen-head"><div><div class="eyebrow">02 / PUBLIC SCOREBOARD</div><h1>THE RANKS.</h1></div><span class="serial">OPT-IN / VERIFIED MINUTES</span></div><section class="plate"><p class="muted">A shared board for people who choose to appear. Only activity-checked minutes from completed Windows seals count. A keyboard or mouse can be automated, so this is a friendly challenge rather than proof of honesty.</p>${rankStrip()}<div class="list">${state.leaderboard.length ? state.leaderboard.map(entry => `<div class="list-row"><span class="number">${entry.place.toString().padStart(2, '0')}</span><strong>${esc(entry.handle)}</strong><span class="chip">${esc(entry.rank)}</span><span class="spacer"></span><span class="small-muted">${entry.sessions} SEALS</span><strong>${fmt(entry.minutes)}</strong></div>`).join('') : '<div class="notice">The board is waiting for its first opted-in focus session.</div>'}</div></section>`;
}
function renderParents() {
  const student = state.user.role === 'student';
  return `<div class="screen-head"><div><div class="eyebrow">03 / FAMILY LINK</div><h1>STAY IN SYNC.</h1></div><span class="serial">PRIVATE / INVITE ONLY</span></div><div class="grid two"><section class="plate"><div class="eyebrow">${student ? 'INVITE A PARENT' : 'LINK A STUDENT'}</div><h2>${student ? 'SHARE A VIEW.' : 'ENTER THEIR CODE.'}</h2><p class="muted">A parent sees only verified study totals, session counts, and rank. Your app names, sites, notes, and chat stay private.</p>${student ? `<button class="button" data-action="create-invite">MAKE 10-MINUTE LINK CODE</button>${state.invite ? `<p class="key-box">${esc(state.invite)}</p>` : ''}` : `<form id="claim-form"><label class="field"><span class="label">STUDENT'S 12-CHARACTER CODE</span><input class="input" name="code" required maxlength="12" placeholder="CODE FROM STUDENT"></label><button class="button" type="submit">LINK PROFILE</button></form>`}<p class="helper">Parent identity is not independently verified in this version. Only share an invite with someone you know and trust.</p></section><section class="plate"><div class="eyebrow">${student ? 'LINKED PARENTS' : 'LINKED STUDENTS'}</div><h2>${student ? 'YOUR VIEWERS.' : 'FAMILY READOUT.'}</h2><div class="list">${student ? state.parents.length ? state.parents.map(parent => `<div class="list-row"><strong>${esc(parent.handle)}</strong><span class="spacer"></span><button class="button small danger" data-action="revoke-parent" data-id="${esc(parent.id)}">REMOVE</button></div>`).join('') : '<div class="notice">No parent linked yet.</div>' : state.children.length ? state.children.map(child => `<div class="list-row"><strong>${esc(child.handle)}</strong><span class="spacer"></span><span class="chip">${esc(child.stats.rank)}</span><span>${fmt(child.stats.verifiedMinutes)}</span></div>`).join('') : '<div class="notice">No student linked yet.</div>'}</div></section></div>`;
}
function messageHtml(message) {
  const own = message.userId === state.user.id;
  return `<article class="chat-item"><div class="chat-meta"><strong>${esc(message.handle)}</strong><span>${new Date(message.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>${own ? '' : `<span class="spacer"></span><button data-action="report" data-id="${esc(message.id)}" title="Report unsafe message">REPORT</button><button data-action="mute" data-id="${esc(message.userId)}" title="Hide this user">MUTE</button>`}</div><p>${esc(message.body)}</p></article>`;
}
function renderCommunity() {
  const locked = state.user.minor;
  return `<div class="screen-head"><div><div class="eyebrow">04 / STUDY ROOMS</div><h1>COMMUNITY.</h1></div><span class="serial">NO DMs / NO LINKS</span></div><div class="grid two"><section class="plate" style="grid-column:1/-1"><div class="eyebrow">SHARED FOCUS CHANNELS</div><h2>A QUIET PLACE TO CHECK IN.</h2><div class="notice">Use a nickname. Do not share personal details or contact information. Report or mute messages that make you uncomfortable. Rooms refresh every few seconds.</div>${locked ? '<div class="notice warn" style="margin-top:14px">Community chat is available to adult profiles only. Under-18 profiles can still use focus stats and a parent link.</div>' : `<div class="room-tabs" role="tablist">${state.rooms.map(room => `<button class="${room === state.room ? 'active' : ''}" data-room="${esc(room)}" role="tab" aria-selected="${room === state.room}">${esc(room)}</button>`).join('')}</div><div class="chat-feed" role="log" aria-live="polite">${state.messages.length ? state.messages.map(messageHtml).join('') : '<div class="helper">No messages here yet. Start with a study goal.</div>'}</div><form id="chat-form" class="chat-compose"><input class="input" name="body" maxlength="400" required placeholder="What are you working on?"><button class="button" type="submit">SEND</button></form>`}</section></div>`;
}
function renderConnect() {
  const locked = state.user.role !== 'student' || (state.user.minor && !state.user.guardianApproved);
  const extension = state.extension;
  const stage = !extension.available ? 'EXTENSION NOT DETECTED · INSTALL OR RELOAD IT IN CHROME' : !extension.connected ? 'EXTENSION FOUND · CONNECT IT TO THE WINDOWS APP' : 'EXTENSION AND WINDOWS APP CONNECTED';
  return `<div class="screen-head"><div><div class="eyebrow">05 / DEVICE CONNECTION</div><h1>BRING YOUR PC.</h1></div><span class="serial">HTTPS / OPT-IN</span></div><div class="grid two"><section class="plate"><div class="eyebrow">WEBSITE → CHROME → WINDOWS</div><h2>ONE GUIDED LINK.</h2><p class="muted">${esc(stage)}</p><div class="actions"><button class="button secondary" data-action="check-extension">CHECK CONNECTION</button>${extension.available && !extension.connected ? '<button class="button" data-action="open-extension">OPEN EXTENSION TO CONNECT</button>' : ''}</div><p class="helper">Install the extension from Strongroom's Browser screen if Chrome cannot find it. Approve Chrome's local connection request in the Windows app once.</p>${locked ? '<div class="notice warn">A student profile with parent link is required for under-18 cloud sync.</div>' : `<button class="button" data-action="connect-device" ${extension.connected ? '' : 'disabled'}>CONNECT THIS PROFILE TO MY PC</button><button class="button secondary" data-action="device-key">USE A DEVICE KEY MANUALLY</button>`}<p class="helper">Only completed focus totals and activity-checked minutes go online. Website targets, app names, browser history, notes, and flashcards stay on your PC.</p><button class="button secondary" data-action="revoke-devices">REVOKE DEVICE KEYS</button></section><section class="plate"><div class="eyebrow">MOBILE STATUS</div><h2>NO FALSE CLAIMS.</h2><p class="muted">STRONGROOM has no mobile app yet. A web page cannot tell if you are using another mobile app. Mobile time is not accepted for the shared leaderboard until a mobile app with its own activity checks exists.</p><div class="notice">Windows activity is an estimate too. If you study on paper while the PC is idle, your local session remains valid but those minutes stay off the public score.</div></section></div>`;
}
function renderProfile() {
  return `<div class="screen-head"><div><div class="eyebrow">06 / YOUR ACCOUNT</div><h1>PROFILE.</h1></div><span class="serial">${esc(state.user.role).toUpperCase()} PROFILE</span></div><div class="grid two"><section class="plate"><div class="eyebrow">PUBLIC IDENTITY</div><h2>YOUR SETTINGS.</h2><form id="profile-form"><label class="field"><span class="label">DISPLAY NAME</span><input class="input" name="handle" maxlength="24" value="${esc(state.user.handle)}"></label><label class="checkrow"><input type="checkbox" name="leaderboard" ${state.user.leaderboard ? 'checked' : ''} ${state.user.role !== 'student' || (state.user.minor && !state.user.guardianApproved) ? 'disabled' : ''}>Show my name on the leaderboard</label><p class="helper">Public placement is off until you choose it. Under-18 profiles require a linked parent before joining.</p><button class="button" type="submit">SAVE PROFILE</button></form></section><section class="plate"><div class="eyebrow">PRIVACY READOUT</div><h2>YOU CONTROL THE LINK.</h2><p>Profile access uses a private recovery code. Your parents can see summary stats only after you give them a short-lived link code.</p><div class="notice">This version does not verify parental identity or prove a person is studying. Keep your recovery and device keys private.</div><div class="actions"><button class="button secondary" data-action="logout">SIGN OUT</button></div><form id="delete-form"><label class="field"><span class="label">DELETE CLOUD PROFILE</span><input class="input" name="recoveryKey" required autocomplete="off" placeholder="Enter recovery code to delete"></label><button class="button danger" type="submit">DELETE PROFILE AND CLOUD DATA</button></form></section></div>`;
}
function renderCredits() {
  return `<div class="credits-page"><div class="credits-eyebrow">STRONGROOM / THE PEOPLE AND PARTS</div><h1>BUILT FOR<br><em>FOCUS.</em></h1><p class="credits-lede">A study instrument made with care for the moments when attention matters most. Every seal, graph, and guard is designed to make starting easier.</p><div class="credits-hero-grid"><section class="plate credits-emblem"><span class="credits-overline">01 / THE IDEA</span><div class="credits-symbol">S</div><h2>LOCK THE WORLD OUT. STUDY IN.</h2><p>Strongroom joins a local Windows app, a Chrome guard, and an optional community site. The privacy choice stays with the student.</p></section><section class="plate credits-ranks"><span class="credits-overline">02 / THE JOURNEY</span><h2>EIGHT METALS.<br>ONE HABIT.</h2><p>Bronze, Copper, Iron, Steel, Titanium, Vanadium, Tungsten, Chromium. The supplied rank emblems celebrate completed focus time.</p>${rankStrip()}</section></div><div class="credits-grid"><section class="plate"><span class="credits-overline">03 / DESIGN</span><h2>AN INSTRUMENT,<br>NOT A GUILT TRIP.</h2><p>Graphite metal, amber readouts, deliberate motion, and clear controls. The interface is made to feel steady and easy to use.</p></section><section class="plate"><span class="credits-overline">04 / ENGINEERING</span><h2>LOCALLY<br>GROUNDED.</h2><p>Windows protection in C#, a React interface, a Chrome extension for website rules, and optional Cloudflare community features.</p></section><section class="plate"><span class="credits-overline">05 / OPEN TOOLS</span><h2>BUILT ON<br>GOOD WORK.</h2><p>React, TypeScript, Vite, Framer Motion, Lucide, IBM Plex Sans, Barlow Condensed, Inno Setup, and Cloudflare Workers help power this project.</p></section><section class="plate"><span class="credits-overline">06 / ARTWORK</span><h2>RANKS WITH<br>WEIGHT.</h2><p>The eight ornate rank emblems were supplied by the project owner. They are used here with the owner's direction.</p></section></div><div class="credits-outro"><span>TO EVERY STUDENT RETURNING TO THE DESK</span><strong>KEEP GOING.</strong><button class="button secondary" data-action="back-credits">BACK TO STRONGROOM</button></div></div>`;
}
function render() {
  const content = state.tab === 'Credits' ? renderCredits() : !state.user ? renderAuth() : ({ Overview: renderOverview, Leaderboard: renderLeaderboard, Parents: renderParents, Community: renderCommunity, Connect: renderConnect, Profile: renderProfile })[state.tab]();
  root.innerHTML = `<div class="shell ${state.light ? 'light' : ''}"><div class="frame"><header class="topbar"><a href="/" class="brand"><span class="brand-mark">S</span><span>STRONGROOM<small>LOCK THE WORLD OUT. STUDY IN.</small></span></a><div class="top-actions"><span class="tag">COMMUNITY / CLOUD</span><button class="button small secondary" data-action="theme">${state.light ? 'DARK' : 'DAYLIGHT'} LAB</button></div></header>${state.user ? `<div class="layout"><nav class="nav" aria-label="Main navigation">${menu.map(tab => `<button class="${state.tab === tab ? 'active' : ''}" data-tab="${tab}">${tab.toUpperCase()}</button>`).join('')}</nav><main class="content">${content}</main></div>` : content}<footer class="footer"><span>PERSONAL FOCUS INSTRUMENT / COMMUNITY</span><span>LOCAL BLOCKING · OPT-IN CLOUD TOTALS</span></footer></div></div>${renderModal()}`;
}
async function refreshAccount() {
  try { const response = await api('/api/auth/me'); state.user = response.user; state.stats = response.stats; }
  catch { state.user = null; state.stats = null; }
}
async function refreshTab() {
  if (state.tab === 'Leaderboard') { const result = await api('/api/leaderboard'); state.leaderboard = result.entries; state.ranks = result.ranks; }
  if (state.tab === 'Parents' && state.user) {
    if (state.user.role === 'parent') state.children = (await api('/api/parent/children')).children;
    else state.parents = (await api('/api/parent/links')).parents;
  }
  if (state.tab === 'Community' && state.user) {
    state.rooms = (await api('/api/chat/rooms')).rooms;
    if (!state.user.minor) state.messages = (await api(`/api/chat/messages?room=${encodeURIComponent(state.room)}`)).messages;
  }
  render();
}
async function loadChat() {
  if (state.tab !== 'Community' || !state.user || state.user.minor) return;
  try {
    state.messages = (await api(`/api/chat/messages?room=${encodeURIComponent(state.room)}`)).messages;
    const feed = document.querySelector('.chat-feed');
    if (feed) feed.innerHTML = state.messages.length ? state.messages.map(messageHtml).join('') : '<div class="helper">No messages here yet. Start with a study goal.</div>';
  } catch { /* Keep the previous messages if the network pauses. */ }
}
async function boot() {
  try { const result = await api('/api/leaderboard'); state.leaderboard = result.entries; state.ranks = result.ranks; }
  catch { state.ranks = [['Bronze',0],['Copper',300],['Iron',900],['Steel',1800],['Titanium',3600],['Vanadium',6000],['Tungsten',9600],['Chromium',14400]].map(([name,minutes])=>({name,minutes})); }
  await refreshAccount(); render();
  poll = setInterval(() => { if (document.visibilityState === 'visible') void loadChat(); }, 10000);
  void refreshExtension();
  setInterval(() => { if (state.tab === 'Connect' && document.visibilityState === 'visible') void refreshExtension(); }, 10000);
}

root.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  try {
    if (button.dataset.tab) { state.tab = button.dataset.tab; await refreshTab(); if (state.tab === 'Connect') void refreshExtension(); return; }
    if (button.dataset.room) { state.room = button.dataset.room; await loadChat(); render(); return; }
    switch (button.dataset.action) {
      case 'theme': state.light = !state.light; localStorage.setItem('sr-site-light', state.light ? '1' : '0'); render(); break;
      case 'show-credits': state.tab = 'Credits'; render(); break;
      case 'back-credits': state.tab = 'Overview'; render(); break;
      case 'auth-register': state.authMode = 'register'; render(); break;
      case 'auth-login': state.authMode = 'login'; render(); break;
      case 'close-modal': state.modal = null; render(); break;
      case 'copy-key': await navigator.clipboard.writeText(state.modal?.key || ''); notice('Copied. Keep the code private.'); break;
      case 'create-invite': state.invite = (await api('/api/parent/invite', { method: 'POST', body: {} })).code; render(); break;
      case 'device-key': modal('DEVICE KEY', 'Copy this key into STRONGROOM Settings → Cloud Profile. It will not be shown again.', (await api('/api/device/new', { method: 'POST', body: {} })).deviceKey); break;
      case 'check-extension': await refreshExtension(); notice(state.extension.available ? state.extension.connected ? 'Chrome and the Windows app are connected.' : 'Extension found. Connect it to the Windows app.' : 'Extension not detected. Install it from Strongroom, then reload this page.'); break;
      case 'open-extension': await extensionRequest('open-extension'); break;
      case 'connect-device': {
        if (!state.extension.connected) { notice('Connect the extension to the Windows app first.', true); break; }
        const { deviceKey } = await api('/api/device/new', { method: 'POST', body: {} });
        try {
          const result = await extensionRequest('connect-profile', { deviceKey }, 50000);
          if (!result.connectedProfile) throw new Error(result.error || 'Windows app did not approve the profile.');
          notice('Profile connected. Completed focus totals will sync from the Windows app.');
        } catch (failure) {
          modal('DEVICE KEY', `${failure.message} You can paste this key into Strongroom Settings → Cloud Profile.`, deviceKey);
        }
        break;
      }
      case 'revoke-devices': if (confirm('Revoke all Windows device keys for this profile?')) { await api('/api/device/revoke', { method: 'POST', body: {} }); notice('Device keys revoked.'); } break;
      case 'logout': await api('/api/auth/logout', { method: 'POST', body: {} }); state.user = null; render(); break;
      case 'report': await api('/api/chat/report', { method: 'POST', body: { messageId: button.dataset.id, reason: 'unsafe' } }); notice('Message reported.'); break;
      case 'mute': await api('/api/chat/block', { method: 'POST', body: { userId: button.dataset.id } }); await loadChat(); notice('User muted in your rooms.'); break;
      case 'revoke-parent': await api('/api/parent/revoke', { method: 'POST', body: { userId: button.dataset.id } }); await refreshAccount(); await refreshTab(); break;
    }
  } catch (failure) { notice(failure.message, true); }
});
root.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const fields = new FormData(form);
  try {
    if (form.id === 'register-form') {
      const result = await api('/api/auth/register', { method: 'POST', body: { handle: fields.get('handle'), role: fields.get('role'), minor: fields.has('minor') } });
      state.user = result.user; await refreshAccount(); modal('SAVE YOUR RECOVERY CODE', 'This is the only way to open your profile on another device. It is shown once.', result.recoveryKey);
    }
    if (form.id === 'login-form') { await api('/api/auth/login', { method: 'POST', body: { recoveryKey: fields.get('recoveryKey') } }); await refreshAccount(); state.tab = 'Overview'; render(); }
    if (form.id === 'claim-form') { await api('/api/parent/claim', { method: 'POST', body: { code: fields.get('code') } }); await refreshTab(); notice('Student profile linked.'); }
    if (form.id === 'profile-form') { await api('/api/profile', { method: 'PATCH', body: { handle: fields.get('handle'), leaderboard: fields.has('leaderboard') } }); await refreshAccount(); render(); notice('Profile saved.'); }
    if (form.id === 'chat-form') { await api('/api/chat/messages', { method: 'POST', body: { room: state.room, body: fields.get('body') } }); form.reset(); await loadChat(); }
    if (form.id === 'delete-form' && confirm('Permanently delete this cloud profile, study totals, parent links, and chat messages? This cannot be undone.')) { await api('/api/account/delete', { method: 'POST', body: { recoveryKey: fields.get('recoveryKey') } }); state.user = null; state.stats = null; render(); notice('Cloud profile deleted.'); }
  } catch (failure) { notice(failure.message, true); }
});
void boot();

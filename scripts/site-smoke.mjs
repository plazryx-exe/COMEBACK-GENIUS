import assert from 'node:assert/strict';

const base = process.env.STRONGROOM_TEST_URL || 'http://127.0.0.1:8791';
const run = Math.random().toString(36).slice(2, 9);

async function call(path, method = 'GET', body, cookie, bearer) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], data: await response.json() };
}

const health = await call('/api/health');
assert.equal(health.status, 200);
assert.deepEqual(health.data.ranks.map(item => item.name), ['Bronze', 'Copper', 'Iron', 'Steel', 'Titanium', 'Vanadium', 'Tungsten', 'Chromium']);

const student = await call('/api/auth/register', 'POST', { handle: `Student${run}`, role: 'student', minor: true });
assert.equal(student.status, 201);
const studentCookie = student.cookie;
assert.equal((await call('/api/device/new', 'POST', {}, studentCookie)).status, 403);
assert.equal((await call('/api/chat/messages', 'GET', undefined, studentCookie)).status, 403);
const invite = await call('/api/parent/invite', 'POST', {}, studentCookie);
assert.equal(invite.status, 201);

const parent = await call('/api/auth/register', 'POST', { handle: `Parent${run}`, role: 'parent' });
assert.equal(parent.status, 201);
const parentCookie = parent.cookie;
assert.equal((await call('/api/parent/claim', 'POST', { code: invite.data.code }, parentCookie)).status, 200);
const key = await call('/api/device/new', 'POST', {}, studentCookie);
assert.equal(key.status, 201);

const endedAt = Date.now() - 10000;
const receipt = { id: crypto.randomUUID(), startedAt: endedAt - 300000, endedAt, plannedMin: 5, verifiedMin: 4 };
const synced = await call('/api/device/sync', 'POST', { receipts: [receipt] }, undefined, key.data.deviceKey);
assert.equal(synced.status, 200);
assert.equal(synced.data.accepted, 1);
assert.deepEqual(synced.data.storedIds, [receipt.id]);
const child = await call('/api/parent/children', 'GET', undefined, parentCookie);
assert.equal(child.data.children[0].stats.verifiedMinutes, 4);
assert.equal(child.data.children[0].stats.rank, 'Bronze');
assert.equal((await call('/api/profile', 'PATCH', { leaderboard: true }, studentCookie)).status, 200);
const board = await call('/api/leaderboard');
assert.ok(board.data.entries.some(entry => entry.handle === `Student${run}` && entry.minutes === 4));

assert.equal((await call('/api/chat/messages', 'POST', { room: 'Maths', body: 'Working on algebra today.' }, parentCookie)).status, 201);
assert.equal((await call('/api/chat/messages?room=Maths', 'GET', undefined, parentCookie)).data.messages.length, 1);
assert.equal((await call('/api/chat/messages', 'POST', { room: 'Maths', body: 'Visit https://example.com' }, parentCookie)).status, 400);
assert.equal((await call('/api/account/delete', 'POST', { recoveryKey: parent.data.recoveryKey }, parentCookie)).status, 200);
assert.equal((await call('/api/auth/me', 'GET', undefined, parentCookie)).status, 401);
assert.equal((await call('/api/account/delete', 'POST', { recoveryKey: student.data.recoveryKey }, studentCookie)).status, 200);

const page = await fetch(base);
assert.equal(page.status, 200);
assert.ok((await page.text()).includes('STRONGROOM'));
console.log('Site auth, parent link, minor chat gate, device sync, ranks, leaderboard, chat, deletion, and assets passed.');

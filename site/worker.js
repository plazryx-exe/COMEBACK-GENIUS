const ranks = [
  ['Bronze', 0], ['Copper', 300], ['Iron', 900], ['Steel', 1800],
  ['Titanium', 3600], ['Vanadium', 6000], ['Tungsten', 9600], ['Chromium', 14400],
];
const rooms = ['Study Hall', 'Maths', 'SST', 'English', 'Hindi', 'Science', 'Computer Science'];
const now = () => Date.now();
const randomKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const sha = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(b => b.toString(16).padStart(2, '0')).join('');
const rank = minutes => ranks.reduce((found, entry) => minutes >= entry[1] ? entry[0] : found, 'Bronze');
const json = (value, status = 200, extra = {}) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const error = (message, status = 400) => json({ error: message }, status);
const cookie = token => `sr_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`;
const clearCookie = 'sr_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0';

async function body(request, max = 8192) {
  if (!request.body) return {};
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw new Error('Request is too large.'); }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error('Invalid JSON.'); }
}
async function sessionUser(request, env) {
  const token = /(?:^|;\s*)sr_session=([^;]+)/.exec(request.headers.get('cookie') || '')?.[1];
  if (!token) return null;
  return env.DB.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').bind(await sha(token), now()).first();
}
async function deviceUser(request, env) {
  const token = /^Bearer ([A-Za-z0-9_-]{32,})$/.exec(request.headers.get('authorization') || '')?.[1];
  if (!token) return null;
  return env.DB.prepare('SELECT u.* FROM devices d JOIN users u ON u.id=d.user_id WHERE d.token_hash=? AND d.revoked=0').bind(await sha(token)).first();
}
async function limit(env, key, max, windowMs) {
  const timestamp = now();
  await env.DB.prepare('INSERT INTO rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires_at<? THEN 1 ELSE count+1 END, expires_at=CASE WHEN expires_at<? THEN excluded.expires_at ELSE expires_at END').bind(key, timestamp + windowMs, timestamp, timestamp).run();
  const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE key=?').bind(key).first();
  return Number(row?.count || 0) <= max;
}
async function issueSession(env, userId) {
  const token = randomKey();
  await env.DB.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(await sha(token), userId, now() + 2_592_000_000).run();
  return token;
}
function publicUser(user) {
  return { id: user.id, handle: user.handle, role: user.role, minor: !!user.minor, guardianApproved: !!user.guardian_ok, leaderboard: !!user.leaderboard };
}
async function totals(env, userId) {
  const row = await env.DB.prepare('SELECT COUNT(*) sessions, COALESCE(SUM(verified_min),0) verified, COALESCE(SUM(inactive_min),0) inactive, MAX(ended_at) latest FROM focus_receipts WHERE user_id=?').bind(userId).first();
  const weekly = await env.DB.prepare('SELECT date(ended_at/1000,\'unixepoch\') day, SUM(verified_min) minutes FROM focus_receipts WHERE user_id=? AND ended_at>? GROUP BY day ORDER BY day').bind(userId, now() - 7 * 86400000).all();
  return { sessions: Number(row?.sessions || 0), verifiedMinutes: Number(row?.verified || 0), inactiveMinutes: Number(row?.inactive || 0), lastSessionAt: row?.latest || null, rank: rank(Number(row?.verified || 0)), weekly: weekly.results || [] };
}
async function api(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const origin = request.headers.get('origin');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && origin && origin !== url.origin && !(path === '/api/device/sync' && origin === 'https://strongroom.local')) return error('Origin denied.', 403);
  if (method !== 'GET' && method !== 'OPTIONS' && request.headers.get('content-type')?.split(';')[0] !== 'application/json') return error('Use JSON.', 415);
  const input = ['POST', 'PATCH'].includes(method) ? await body(request, path === '/api/device/sync' ? 40000 : 8192) : {};
  const user = await sessionUser(request, env);

  if (path === '/api/health' && method === 'GET') return json({ ok: true, service: 'STRONGROOM', ranks: ranks.map(([name, minutes]) => ({ name, minutes })) });
  if (path === '/api/auth/register' && method === 'POST') {
    const handle = String(input.handle || '').trim();
    const role = input.role === 'parent' ? 'parent' : 'student';
    const minor = role === 'student' && input.minor === true;
    if (!/^[A-Za-z][A-Za-z0-9 _-]{2,23}$/.test(handle)) return error('Use 3–24 letters, numbers, spaces, _ or - for your name.');
    const ipKey = await sha(`${request.headers.get('cf-connecting-ip') || 'local'}:${Math.floor(now() / 3600000)}`);
    if (!await limit(env, `register:${ipKey}`, 5, 3600000)) return error('Too many new profiles. Try later.', 429);
    const key = randomKey(), id = crypto.randomUUID();
    try { await env.DB.prepare('INSERT INTO users (id,handle,role,minor,recovery_hash,created_at) VALUES (?,?,?,?,?,?)').bind(id, handle, role, minor ? 1 : 0, await sha(key), now()).run(); }
    catch { return error('That display name is taken.', 409); }
    return json({ user: { id, handle, role, minor, guardianApproved: false, leaderboard: false }, recoveryKey: key }, 201, { 'set-cookie': cookie(await issueSession(env, id)) });
  }
  if (path === '/api/auth/login' && method === 'POST') {
    const key = String(input.recoveryKey || '');
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(key)) return error('Invalid recovery key.', 401);
    const ipKey = await sha(`${request.headers.get('cf-connecting-ip') || 'local'}:${Math.floor(now() / 3600000)}`);
    if (!await limit(env, `login:${ipKey}`, 20, 3600000)) return error('Too many attempts. Try later.', 429);
    const found = await env.DB.prepare('SELECT * FROM users WHERE recovery_hash=?').bind(await sha(key)).first();
    if (!found) return error('Invalid recovery key.', 401);
    return json({ user: publicUser(found) }, 200, { 'set-cookie': cookie(await issueSession(env, found.id)) });
  }
  if (path === '/api/auth/logout' && method === 'POST') {
    const token = /(?:^|;\s*)sr_session=([^;]+)/.exec(request.headers.get('cookie') || '')?.[1];
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha(token)).run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie });
  }
  if (path === '/api/leaderboard' && method === 'GET') {
    const data = await env.DB.prepare('SELECT u.handle, COALESCE(SUM(r.verified_min),0) minutes, COUNT(r.id) sessions FROM users u LEFT JOIN focus_receipts r ON r.user_id=u.id WHERE u.role=\'student\' AND u.leaderboard=1 AND (u.minor=0 OR u.guardian_ok=1) GROUP BY u.id ORDER BY minutes DESC, sessions DESC LIMIT 50').all();
    return json({ entries: (data.results || []).map((entry, index) => ({ place: index + 1, handle: entry.handle, minutes: Number(entry.minutes), sessions: Number(entry.sessions), rank: rank(Number(entry.minutes)) })), ranks: ranks.map(([name, minutes]) => ({ name, minutes })) });
  }
  if (!user && path !== '/api/device/sync') return error('Sign in to continue.', 401);
  if (path === '/api/auth/me' && method === 'GET') return json({ user: publicUser(user), stats: await totals(env, user.id) });
  if (path === '/api/profile' && method === 'PATCH') {
    const handle = String(input.handle || user.handle).trim();
    if (!/^[A-Za-z][A-Za-z0-9 _-]{2,23}$/.test(handle)) return error('Invalid display name.');
    const leaderboard = user.role === 'student' && (!user.minor || user.guardian_ok) && input.leaderboard === true ? 1 : 0;
    try { await env.DB.prepare('UPDATE users SET handle=?, leaderboard=? WHERE id=?').bind(handle, leaderboard, user.id).run(); }
    catch { return error('That display name is taken.', 409); }
    return json({ ok: true });
  }
  if (path === '/api/device/new' && method === 'POST') {
    if (user.role !== 'student' || (user.minor && !user.guardian_ok)) return error('A linked parent is required before a minor syncs study data.', 403);
    if (!await limit(env, `device-new:${user.id}`, 10, 86400000)) return error('Too many device keys today.', 429);
    const key = randomKey();
    await env.DB.prepare('INSERT INTO devices VALUES (?,?,?,0)').bind(await sha(key), user.id, now()).run();
    return json({ deviceKey: key }, 201);
  }
  if (path === '/api/device/revoke' && method === 'POST') {
    await env.DB.prepare('UPDATE devices SET revoked=1 WHERE user_id=?').bind(user.id).run();
    return json({ ok: true });
  }
  if (path === '/api/device/sync' && method === 'POST') {
    const owner = await deviceUser(request, env);
    if (!owner || (owner.minor && !owner.guardian_ok)) return error('Device key unavailable.', 401);
    const items = Array.isArray(input.receipts) ? input.receipts.slice(0, 20) : [];
    let accepted = 0;
    const storedIds = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const started = Number(item.startedAt), ended = Number(item.endedAt), planned = Number(item.plannedMin), verified = Number(item.verifiedMin);
      if (typeof item.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(item.id) || ![started, ended, planned, verified].every(Number.isInteger) ||
          planned < 5 || planned > 180 || verified < 0 || verified > planned || started > ended || Math.abs((ended - started) - planned * 60000) > 120000 || ended > now() + 300000 || ended < now() - 30 * 86400000 ||
          verified > Math.ceil((ended - started) / 60000)) continue;
      const dayStart = Math.floor(ended / 86400000) * 86400000;
      const day = await env.DB.prepare('SELECT COALESCE(SUM(verified_min),0) minutes FROM focus_receipts WHERE user_id=? AND ended_at>=? AND ended_at<?').bind(owner.id, dayStart, dayStart + 86400000).first();
      const credited = Math.max(0, Math.min(verified, 960 - Number(day?.minutes || 0)));
      const result = await env.DB.prepare('INSERT OR IGNORE INTO focus_receipts VALUES (?,?,?,?,?,?,?,?)').bind(item.id, owner.id, started, ended, planned, credited, Math.max(0, planned - credited), 'windows').run();
      if (result.meta?.changes) accepted++;
      storedIds.push(item.id);
    }
    return json({ accepted, storedIds, stats: await totals(env, owner.id) });
  }
  if (path === '/api/stats' && method === 'GET') return json({ stats: await totals(env, user.id) });
  if (path === '/api/parent/invite' && method === 'POST') {
    if (user.role !== 'student') return error('Only a student can invite a parent.', 403);
    if (!await limit(env, `invite:${user.id}`, 6, 3600000)) return error('Too many invites. Try later.', 429);
    const code = randomKey().slice(0, 12).toUpperCase();
    await env.DB.prepare('INSERT INTO parent_invites VALUES (?,?,?)').bind(await sha(code), user.id, now() + 600000).run();
    return json({ code, expiresInMinutes: 10 }, 201);
  }
  if (path === '/api/parent/claim' && method === 'POST') {
    if (user.role !== 'parent') return error('Use a parent profile to claim an invite.', 403);
    const code = String(input.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{12}$/.test(code)) return error('Invalid invite.');
    if (!await limit(env, `claim:${user.id}`, 10, 3600000)) return error('Too many attempts.', 429);
    const invite = await env.DB.prepare('SELECT child_id FROM parent_invites WHERE code_hash=? AND expires_at>?').bind(await sha(code), now()).first();
    if (!invite) return error('Invite expired or not found.', 404);
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO parent_links VALUES (?,?,?)').bind(user.id, invite.child_id, now()),
      env.DB.prepare('UPDATE users SET guardian_ok=1 WHERE id=?').bind(invite.child_id),
      env.DB.prepare('DELETE FROM parent_invites WHERE code_hash=?').bind(await sha(code)),
    ]);
    return json({ ok: true });
  }
  if (path === '/api/parent/children' && method === 'GET') {
    if (user.role !== 'parent') return error('Parent profile required.', 403);
    const rows = await env.DB.prepare('SELECT u.id,u.handle FROM parent_links l JOIN users u ON u.id=l.child_id WHERE l.parent_id=?').bind(user.id).all();
    return json({ children: await Promise.all((rows.results || []).map(async child => ({ handle: child.handle, stats: await totals(env, child.id) }))) });
  }
  if (path === '/api/parent/revoke' && method === 'POST') {
    const target = String(input.userId || '');
    if (user.role === 'student') {
      await env.DB.prepare('DELETE FROM parent_links WHERE child_id=? AND parent_id=?').bind(user.id, target).run();
      const remaining = await env.DB.prepare('SELECT COUNT(*) count FROM parent_links WHERE child_id=?').bind(user.id).first();
      if (!remaining?.count && user.minor) await env.DB.prepare('UPDATE users SET guardian_ok=0,leaderboard=0 WHERE id=?').bind(user.id).run();
    } else {
      await env.DB.prepare('DELETE FROM parent_links WHERE parent_id=? AND child_id=?').bind(user.id, target).run();
      const remaining = await env.DB.prepare('SELECT COUNT(*) count FROM parent_links WHERE child_id=?').bind(target).first();
      if (!remaining?.count) await env.DB.prepare('UPDATE users SET guardian_ok=0,leaderboard=CASE WHEN minor=1 THEN 0 ELSE leaderboard END WHERE id=?').bind(target).run();
    }
    return json({ ok: true });
  }
  if (path === '/api/parent/links' && method === 'GET') {
    const rows = await env.DB.prepare('SELECT u.id,u.handle FROM parent_links l JOIN users u ON u.id=l.parent_id WHERE l.child_id=?').bind(user.id).all();
    return json({ parents: rows.results || [] });
  }
  if (path === '/api/chat/rooms' && method === 'GET') return json({ rooms });
  if (path === '/api/chat/messages' && method === 'GET') {
    if (user.minor) return error('Community chat is available to adult profiles only.', 403);
    const room = url.searchParams.get('room') || 'Study Hall';
    if (!rooms.includes(room)) return error('Unknown room.');
    const after = Math.max(0, Number(url.searchParams.get('after') || 0));
    if (!Number.isFinite(after)) return error('Invalid message cursor.');
    const rows = await env.DB.prepare('SELECT m.id,m.body,m.created_at time,u.handle,u.id userId FROM chat_messages m JOIN users u ON u.id=m.user_id WHERE m.room=? AND m.hidden=0 AND m.created_at>? AND m.user_id NOT IN (SELECT blocked_id FROM chat_blocks WHERE user_id=?) ORDER BY m.created_at DESC LIMIT 60').bind(room, after, user.id).all();
    return json({ messages: (rows.results || []).reverse() });
  }
  if (path === '/api/chat/messages' && method === 'POST') {
    if (user.minor) return error('Community chat is available to adult profiles only.', 403);
    const room = String(input.room || 'Study Hall'), text = String(input.body || '').trim().replace(/\s+/g, ' ');
    if (!rooms.includes(room) || text.length < 1 || text.length > 400) return error('Keep your message under 400 characters.');
    if (/(https?:\/\/|www\.|@[^\s]+\.[a-z]{2,}|\b\d{8,}\b)/i.test(text)) return error('Links and contact details are not allowed in public rooms.');
    if (!await limit(env, `chat:${user.id}`, 1, 4000) || !await limit(env, `chat-day:${user.id}`, 80, 86400000)) return error('Slow down before sending another message.', 429);
    const id = crypto.randomUUID(), time = now();
    await env.DB.prepare('INSERT INTO chat_messages VALUES (?,?,?,?,?,0)').bind(id, room, user.id, text, time).run();
    return json({ message: { id, body: text, time, handle: user.handle, userId: user.id } }, 201);
  }
  if (path === '/api/chat/report' && method === 'POST') {
    if (user.minor) return error('Community chat is available to adult profiles only.', 403);
    const messageId = String(input.messageId || ''), reason = String(input.reason || 'unsafe').slice(0, 80);
    if (!/^[0-9a-f-]{36}$/i.test(messageId)) return error('Invalid message.');
    if (!await limit(env, `report:${user.id}`, 20, 86400000)) return error('Too many reports today.', 429);
    const target = await env.DB.prepare('SELECT id FROM chat_messages WHERE id=?').bind(messageId).first();
    if (!target) return error('Message not found.', 404);
    await env.DB.prepare('INSERT OR IGNORE INTO chat_reports VALUES (?,?,?,?)').bind(user.id, messageId, reason, now()).run();
    const count = await env.DB.prepare('SELECT COUNT(*) count FROM chat_reports WHERE message_id=?').bind(messageId).first();
    if (Number(count?.count || 0) >= 3) await env.DB.prepare('UPDATE chat_messages SET hidden=1 WHERE id=?').bind(messageId).run();
    return json({ ok: true });
  }
  if (path === '/api/chat/block' && method === 'POST') {
    if (user.minor) return error('Community chat is available to adult profiles only.', 403);
    const target = String(input.userId || '');
    if (target === user.id) return error('You cannot mute yourself.');
    await env.DB.prepare('INSERT OR IGNORE INTO chat_blocks VALUES (?,?)').bind(user.id, target).run();
    return json({ ok: true });
  }
  if (path === '/api/account/delete' && method === 'POST') {
    const key = String(input.recoveryKey || '');
    if (!key || await sha(key) !== user.recovery_hash) return error('Recovery code does not match.', 403);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(user.id),
      env.DB.prepare('DELETE FROM devices WHERE user_id=?').bind(user.id),
      env.DB.prepare('DELETE FROM focus_receipts WHERE user_id=?').bind(user.id),
      env.DB.prepare('DELETE FROM parent_invites WHERE child_id=?').bind(user.id),
      env.DB.prepare('DELETE FROM parent_links WHERE parent_id=? OR child_id=?').bind(user.id, user.id),
      env.DB.prepare('DELETE FROM chat_reports WHERE user_id=? OR message_id IN (SELECT id FROM chat_messages WHERE user_id=?)').bind(user.id, user.id),
      env.DB.prepare('DELETE FROM chat_blocks WHERE user_id=? OR blocked_id=?').bind(user.id, user.id),
      env.DB.prepare('DELETE FROM chat_messages WHERE user_id=?').bind(user.id),
      env.DB.prepare('DELETE FROM users WHERE id=?').bind(user.id),
    ]);
    if (user.role === 'parent') await env.DB.prepare('UPDATE users SET guardian_ok=0,leaderboard=0 WHERE minor=1 AND id NOT IN (SELECT child_id FROM parent_links)').run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie });
  }
  return error('Not found.', 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      if (request.method === 'OPTIONS' && request.headers.get('origin') === 'https://strongroom.local' && url.pathname === '/api/device/sync')
        return new Response(null, { status: 204, headers: { 'access-control-allow-origin': 'https://strongroom.local', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600', 'vary': 'Origin' } });
      let result;
      try { result = await api(request, env); }
      catch (caught) { console.error(JSON.stringify({ event: 'api_error', route: url.pathname, message: caught?.message || 'unknown' })); result = error(caught?.message === 'Invalid JSON.' || caught?.message === 'Request is too large.' ? caught.message : 'Service unavailable.', caught?.message === 'Invalid JSON.' || caught?.message === 'Request is too large.' ? 400 : 503); }
      if (url.pathname === '/api/device/sync' && request.headers.get('origin') === 'https://strongroom.local') {
        const headers = new Headers(result.headers);
        headers.set('access-control-allow-origin', 'https://strongroom.local');
        headers.set('vary', 'Origin');
        return new Response(result.body, { status: result.status, headers });
      }
      return result;
    }
    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    headers.set('x-content-type-options', 'nosniff');
    headers.set('referrer-policy', 'no-referrer');
    headers.set('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");
    return new Response(asset.body, { status: asset.status, headers });
  },
};

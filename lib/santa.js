// Secret Santa core. No database: pairings and personal codes are derived from
// the employee list plus one secret (SANTA_SECRET), so they are the same on every
// request and every server, and cannot be worked out without the secret.
const crypto = require('node:crypto');
const config = require('../config.json');
const employees = require('../employees.json');

const SECRET = process.env.SANTA_SECRET || '';
const READY = SECRET.length >= 8;

const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const hmac = (label) => crypto.createHmac('sha256', SECRET).update(label).digest();

const names = employees.map((n) => String(n).trim()).filter(Boolean);
{
  const seen = new Set();
  for (const n of names) {
    if (seen.has(norm(n))) throw new Error(`Duplicate name in employees.json: ${n}`);
    seen.add(norm(n));
  }
  if (names.length < 2) throw new Error('employees.json needs at least 2 names');
}

// One random loop through everyone: each person gives to the next one in a
// secret-dependent order. Nobody gets themselves; everybody receives one gift.
// SHUFFLE picks which random arrangement is used; change it to reshuffle everyone.
const SHUFFLE = 7074;
const orderKey = (n) => hmac(`order:${SHUFFLE}:${norm(n)}`).toString('hex');
const order = [...names].sort((a, b) => orderKey(a).localeCompare(orderKey(b)));

// Optional fixed pairings, kept out of the code: SANTA_CHAIN="A>B>C" means A gives
// to B and B gives to C. Separate several chains with ";". The people after the
// first name of a chain are moved to sit right behind it in the loop.
{
  const used = new Set();
  for (const part of String(process.env.SANTA_CHAIN || '').split(';')) {
    if (!part.trim()) continue;
    const chain = part.split('>').map((typed) => {
      const name = names.find((n) => norm(n) === norm(typed));
      if (!name) throw new Error(`SANTA_CHAIN: "${typed.trim()}" is not in employees.json`);
      if (used.has(name)) throw new Error(`SANTA_CHAIN: "${name}" appears more than once`);
      used.add(name);
      return name;
    });
    if (chain.length < 2) throw new Error('SANTA_CHAIN: each chain needs at least 2 names');
    const tail = chain.slice(1);
    for (const n of tail) order.splice(order.indexOf(n), 1);
    order.splice(order.indexOf(chain[0]) + 1, 0, ...tail);
  }
}
const receiverOf = new Map(order.map((n, i) => [n, order[(i + 1) % order.length]]));

// 6 characters, no look-alikes (0/O, 1/I/L).
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function toCode(bytes, length) {
  let code = '';
  for (let i = 0; i < length; i++) code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  return code;
}
const codeOf = (name) => toCode(hmac('code:' + norm(name)), 6);

// Second organiser code, needed on top of the organiser key to see who has whom.
const PAIRS_KEY = toCode(hmac('pairs-key'), 8);

const safeEqual = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// Lockout against code guessing, per visitor address + name, so one person
// cannot lock a colleague out from a different network. Best effort: it is kept
// in memory per server instance. Failed attempts are also slowed down (see FAIL_DELAY_MS).
const MAX_FAILS = 8;
const LOCK_MS = 10 * 60 * 1000;
const FAIL_DELAY_MS = 500;
const fails = new Map();

function clientIp(headers) {
  return String(headers['x-real-ip'] || String(headers['x-forwarded-for'] || '').split(',')[0] || 'local').trim();
}

function authenticate(body, headers) {
  const typed = norm(String(body.name || '').slice(0, 80));
  const key = clientIp(headers).slice(0, 64) + '|' + typed;
  const now = Date.now();
  let f = fails.get(key);
  if (f && now > f.until) {
    fails.delete(key);
    f = null;
  }
  if (f && f.count >= MAX_FAILS) return { status: 429, error: 'too_many_attempts' };

  const name = names.find((n) => norm(n) === typed);
  const given = String(body.code || '').slice(0, 32).replace(/\s+/g, '').toUpperCase();
  if (!name || !safeEqual(given, codeOf(name))) {
    if (fails.size > 5000) fails.clear();
    fails.set(key, { count: (f ? f.count : 0) + 1, until: now + LOCK_MS });
    return { status: 401, error: 'no_match' };
  }
  fails.delete(key);
  return { name };
}

// route: path after /api/, e.g. "verify" or "admin/state"
function handle(method, route, query, body, headers) {
  const key = `${method} ${route.replace(/^\/+|\/+$/g, '')}`;

  if (key === 'GET state') return { status: 200, body: { config, names: [...names].sort() } };
  if (!READY) return { status: 503, body: { error: 'not_configured' } };

  if (key === 'POST verify' || key === 'POST draw') {
    const auth = authenticate(body && typeof body === 'object' ? body : {}, headers);
    if (!auth.name) return { status: auth.status, body: { error: auth.error } };
    if (key === 'POST verify') return { status: 200, body: { name: auth.name } };
    return { status: 200, body: { name: auth.name, receiver: receiverOf.get(auth.name) } };
  }

  if (key === 'GET admin/state') {
    if (!safeEqual(String(headers['x-admin-key'] || ''), SECRET)) {
      return { status: 401, body: { error: 'bad_key' } };
    }
    const showPairs = query.get('pairs') === '1';
    if (showPairs) {
      const given = String(headers['x-pairs-key'] || '').slice(0, 32).replace(/\s+/g, '').toUpperCase();
      if (!safeEqual(given, PAIRS_KEY)) return { status: 403, body: { error: 'bad_pairs_key' } };
    }
    const people = [...names].sort().map((name) => ({
      name,
      code: codeOf(name),
      ...(showPairs ? { receiver: receiverOf.get(name) } : {}),
    }));
    return { status: 200, body: { people } };
  }

  return { status: 404, body: { error: 'not_found' } };
}

module.exports = { handle, READY, PAIRS_KEY, FAIL_DELAY_MS };

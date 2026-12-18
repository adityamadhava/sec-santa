// Secret Santa server. No npm dependencies: Node 22.13+ only (uses built-in node:sqlite).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'data', 'santa.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS people (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    receiver_id INTEGER NOT NULL,
    drawn_at    TEXT,
    code        TEXT
  );
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

// Personal codes: 6 characters, no look-alikes (0/O, 1/I/L).
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode(taken) {
  for (;;) {
    let code = '';
    for (let i = 0; i < 6; i++) code += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!taken.has(code)) {
      taken.add(code);
      return code;
    }
  }
}

// Databases created before codes existed: add the column and fill it in.
if (!db.prepare('PRAGMA table_info(people)').all().some((c) => c.name === 'code')) {
  db.exec('ALTER TABLE people ADD COLUMN code TEXT');
}
{
  const taken = new Set(db.prepare('SELECT code FROM people WHERE code IS NOT NULL').all().map((r) => r.code));
  const set = db.prepare('UPDATE people SET code = ? WHERE id = ?');
  for (const r of db.prepare('SELECT id FROM people WHERE code IS NULL').all()) set.run(newCode(taken), r.id);
}

// ---------- pairing ----------

function loadEmployees() {
  const names = readJson('employees.json').map((n) => String(n).trim()).filter(Boolean);
  const dupes = names.filter((n, i) => names.indexOf(n) !== i);
  if (dupes.length) throw new Error(`Duplicate names in employees.json: ${[...new Set(dupes)].join(', ')}`);
  if (names.length < 2) throw new Error('employees.json needs at least 2 names');
  return names;
}

// One random loop through everyone: each person gives to the next one.
// Guarantees nobody draws themselves and everybody receives exactly one gift.
function shuffleAndStore(names) {
  const order = [...names];
  for (let i = order.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  const idOf = new Map(sorted.map((n, i) => [n, i + 1]));
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM people');
    const ins = db.prepare('INSERT INTO people (id, name, receiver_id, code) VALUES (?, ?, ?, ?)');
    const taken = new Set();
    order.forEach((name, i) =>
      ins.run(idOf.get(name), name, idOf.get(order[(i + 1) % order.length]), newCode(taken))
    );
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function syncEmployees() {
  const names = loadEmployees();
  const existing = db.prepare('SELECT name, drawn_at FROM people').all();
  const same =
    existing.length === names.length && existing.every((p) => names.includes(p.name));
  if (same) return;
  const drawn = existing.filter((p) => p.drawn_at).length;
  if (drawn && process.env.FORCE_RESHUFFLE !== '1') {
    console.warn(
      `! employees.json changed, but ${drawn} people have already drawn. Keeping the existing pairings.\n` +
        '  Start once with FORCE_RESHUFFLE=1 to wipe all draws and re-pair everyone.'
    );
    return;
  }
  shuffleAndStore(names);
  console.log(`Paired ${names.length} people.`);
}

function adminKey() {
  if (process.env.ADMIN_KEY) return process.env.ADMIN_KEY;
  const row = db.prepare("SELECT value FROM meta WHERE key = 'admin_key'").get();
  if (row) return row.value;
  const key = crypto.randomBytes(9).toString('base64url');
  db.prepare("INSERT INTO meta (key, value) VALUES ('admin_key', ?)").run(key);
  return key;
}

syncEmployees();
const ADMIN_KEY = adminKey();

// ---------- http helpers ----------

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 10_000) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function isAdmin(req) {
  const given = Buffer.from(String(req.headers['x-admin-key'] || ''));
  const want = Buffer.from(ADMIN_KEY);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

// Name + code check, with a lockout per name so codes cannot be guessed by brute force.
const MAX_FAILS = 8;
const LOCK_MS = 10 * 60 * 1000;
const fails = new Map();

function authenticate(body) {
  const key = norm(body.name);
  const now = Date.now();
  let f = fails.get(key);
  if (f && now > f.until) {
    fails.delete(key);
    f = null;
  }
  if (f && f.count >= MAX_FAILS) return { status: 429, error: 'too_many_attempts' };

  const person = db.prepare('SELECT * FROM people').all().find((p) => norm(p.name) === key);
  const given = Buffer.from(String(body.code || '').replace(/\s+/g, '').toUpperCase());
  const want = Buffer.from(person ? person.code : '');
  if (!person || given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    if (fails.size > 5000) fails.clear();
    fails.set(key, { count: (f ? f.count : 0) + 1, until: now + LOCK_MS });
    return { status: 401, error: 'no_match' };
  }
  fails.delete(key);
  return { person };
}

const PAGES = { '/': 'index.html', '/admin': 'admin.html' };
const ASSETS = { '/logo.webp': 'image/webp', '/favicon.png': 'image/png' };

function servePage(res, file, type = 'text/html; charset=utf-8') {
  fs.readFile(path.join(ROOT, 'public', file), (err, buf) => {
    if (err) return send(res, 404, { error: 'not_found' });
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

// ---------- routes ----------

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const route = `${req.method} ${url.pathname}`;

  if (req.method === 'GET' && PAGES[url.pathname]) return servePage(res, PAGES[url.pathname]);
  if (req.method === 'GET' && ASSETS[url.pathname]) {
    return servePage(res, url.pathname.slice(1), ASSETS[url.pathname]);
  }

  if (route === 'GET /api/state') {
    const names = db.prepare('SELECT name FROM people ORDER BY name').all().map((p) => p.name);
    return send(res, 200, { config: readJson('config.json'), names });
  }

  // Step 1: check name + code. Step 2 (draw) opens the gift and records the draw.
  if (route === 'POST /api/verify' || route === 'POST /api/draw') {
    const auth = authenticate(await readBody(req));
    if (!auth.person) return send(res, auth.status, { error: auth.error });
    const { person } = auth;
    if (route === 'POST /api/verify') {
      return send(res, 200, { name: person.name, drawn: !!person.drawn_at });
    }
    db.prepare('UPDATE people SET drawn_at = ? WHERE id = ? AND drawn_at IS NULL').run(
      new Date().toISOString(),
      person.id
    );
    const receiver = db.prepare('SELECT name FROM people WHERE id = ?').get(person.receiver_id).name;
    return send(res, 200, { name: person.name, receiver });
  }

  if (url.pathname.startsWith('/api/admin/')) {
    if (!isAdmin(req)) return send(res, 401, { error: 'bad_key' });

    if (route === 'GET /api/admin/state') {
      const showPairs = url.searchParams.get('pairs') === '1';
      const people = db
        .prepare(
          `SELECT p.id, p.name, p.code, p.drawn_at, r.name AS receiver
           FROM people p JOIN people r ON r.id = p.receiver_id ORDER BY p.name`
        )
        .all()
        .map((p) => ({
          id: p.id,
          name: p.name,
          code: p.code,
          drawnAt: p.drawn_at,
          ...(showPairs ? { receiver: p.receiver } : {}),
        }));
      return send(res, 200, { people });
    }

    if (route === 'POST /api/admin/reset') {
      const { id } = await readBody(req);
      const result = db
        .prepare('UPDATE people SET drawn_at = NULL WHERE id = ?')
        .run(Number(id));
      return send(res, result.changes ? 200 : 404, { ok: !!result.changes });
    }
  }

  send(res, 404, { error: 'not_found' });
}

http
  .createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) send(res, 400, { error: 'bad_request' });
    });
  })
  .listen(PORT, () => {
    console.log(`Secret Santa running on http://localhost:${PORT}`);
    console.log(`Organiser page: http://localhost:${PORT}/admin   key: ${ADMIN_KEY}`);
  });

// Plain Node server for running locally or on your own machine (EC2 etc).
// On Vercel this file is not used: public/ is served as static files and api/index.js handles /api.
//   SANTA_SECRET=your-secret node local.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { handle, READY, FAIL_DELAY_MS } = require('./lib/santa');

// Same security headers as the Vercel deployment.
const SECURITY = Object.fromEntries(require('./vercel.json').headers[0].headers.map((h) => [h.key, h.value]));

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const PAGES = { '/': 'index.html', '/admin': 'admin.html' };

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 10_000) req.destroy();
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) {
      const out = handle(req.method, url.pathname.slice(5), url.searchParams, await readBody(req), req.headers);
      if (out.status === 401 || out.status === 403) await new Promise((r) => setTimeout(r, FAIL_DELAY_MS));
      res.writeHead(out.status, { ...SECURITY, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(out.body));
    }
    const file = PAGES[url.pathname] || path.basename(url.pathname);
    fs.readFile(path.join(PUBLIC, file), (err, buf) => {
      if (err) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, { ...SECURITY, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
  })
  .listen(PORT, () => {
    console.log(`Secret Santa running on http://localhost:${PORT}  (organiser page: /admin)`);
    if (!READY) console.warn('! SANTA_SECRET is not set (needs 8+ characters). Nobody can sign in until it is.');
  });

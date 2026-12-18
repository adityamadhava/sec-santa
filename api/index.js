// Vercel serverless function: handles every /api/* request (see vercel.json).
const { handle, FAIL_DELAY_MS } = require('../lib/santa');

module.exports = async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const route = url.searchParams.get('route') || url.pathname.replace(/^\/api\/?/, '');
  let body = req.body || {};
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  const out = handle(req.method, route, url.searchParams, body, req.headers);
  // Slow down wrong guesses (personal codes and organiser keys).
  if (out.status === 401 || out.status === 403) await new Promise((r) => setTimeout(r, FAIL_DELAY_MS));
  res.statusCode = out.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(out.body));
};

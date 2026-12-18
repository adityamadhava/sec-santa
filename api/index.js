// Vercel serverless function: handles every /api/* request (see vercel.json).
const { handle } = require('../lib/santa');

module.exports = (req, res) => {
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
  res.statusCode = out.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(out.body));
};

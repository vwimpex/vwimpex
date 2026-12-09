// Local-only server for the admin data tabs (./dev.sh starts it): runs the Netlify function in mock mode on http://localhost:8889.
// No secrets, no Identity: it only ever serves fake data (the function refuses mock mode in production).
import http from 'node:http';
import { handler } from '../netlify/functions/admin-data.mjs';
process.env.NODE_ENV = 'development';
const PORT = process.env.ADMIN_DATA_PORT || 8889;
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const origin = req.headers.origin || '';
  const cors = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization' } : {};
  const r = await handler({ httpMethod: req.method, queryStringParameters: Object.fromEntries(u.searchParams) }, {});
  res.writeHead(r.statusCode, { ...r.headers, ...cors });
  res.end(r.body);
}).listen(PORT, '127.0.0.1', () => console.log('admin-data mock on http://localhost:' + PORT));

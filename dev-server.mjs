// Local server: serves the site and answers the api/ routes with dev-api.mjs,
// which keeps accounts and data in .local-data.json. It never uses a real database.
// Usage: node dev-server.mjs
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localApi } from './dev-api.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT) || 8080;

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

function vercelRes(res) {
  res.status = code => { res.statusCode = code; return res; };
  res.json = data => {
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(data));
    return res;
  };
  res.send = data => { res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data)); return res; };
  return res;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  if ((req.headers['content-type'] || '').includes('application/json')) {
    try { return JSON.parse(text); } catch { return text; }
  }
  return text;
}

async function handleApi(req, res, pathname) {
  const name = pathname.replace(/^\/api\//, '').replace(/\.js$/, '');
  const handler = Object.hasOwn(localApi, name) ? localApi[name] : null;
  if (!handler) return res.status(404).json({ error: 'not_found' });
  res.setHeader('Cache-Control', 'no-store');
  req.body = await readBody(req);
  req.query = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  await handler(req, res);
}

async function handleStatic(req, res, pathname) {
  let file = normalize(join(root, decodeURIComponent(pathname)));
  if (!file.startsWith(root) || /(^|\/)\./.test(pathname)) return res.status(403).end();
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const data = await readFile(file);
    res.setHeader('Content-Type', types[extname(file).toLowerCase()] || 'application/octet-stream');
    res.end(data);
  } catch {
    res.status(404).end('Not found');
  }
}

createServer(async (req, res) => {
  vercelRes(res);
  const { pathname } = new URL(req.url, 'http://x');
  const started = Date.now();
  try {
    if (pathname.startsWith('/api/')) await handleApi(req, res, pathname);
    else await handleStatic(req, res, pathname);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.status(500).json({ error: 'server_error', message: error.message });
    else res.end();
  }
  console.log(`${req.method} ${pathname} ${res.statusCode} ${Date.now() - started}ms`);
}).listen(port, () => {
  console.log(`Site em http://localhost:${port}`);
  console.log('Dados locais em .local-data.json (sem banco real)');
});

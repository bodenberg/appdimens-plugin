// Serves a folder of dist/ for the tools that load a plugin from an address: Penpot and Framer.
//
//   npm run serve -- penpot            http://localhost:4400/manifest.json
//   npm run serve -- framer            http://localhost:5173
//   … --cert cert.pem --key key.pem    the same over https
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const PORTS = { penpot: 4400, framer: 5173 };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const { values, positionals } = parseArgs({ allowPositionals: true, options: { port: { type: 'string' }, cert: { type: 'string' }, key: { type: 'string' } } });
const tool = positionals[0] ?? 'penpot';
if (!PORTS[tool]) { console.error(`choose one of: ${Object.keys(PORTS).join(', ')}`); process.exit(1); }

const root = fileURLToPath(new URL(`../dist/${tool}/`, import.meta.url));
const answer = (req, res) => {
  // The tool's page is on another origin, so it needs permission to read these files.
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Private-Network': 'true', 'Cache-Control': 'no-store' };
  if (req.method === 'OPTIONS') return res.writeHead(204, headers).end();
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(root, path === '/' ? (tool === 'framer' ? 'index.html' : 'manifest.json') : path);
    const body = readFileSync(file);
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404, headers).end('not found');
  }
};
const secure = values.cert && values.key;
const server = secure ? https.createServer({ cert: readFileSync(values.cert), key: readFileSync(values.key) }, answer) : http.createServer(answer);
const port = Number(values.port ?? PORTS[tool]);
server.listen(port, 'localhost', () => console.log(`${secure ? 'https' : 'http'}://localhost:${port}/${tool === 'penpot' ? 'manifest.json' : ''}`));

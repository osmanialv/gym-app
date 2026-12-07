// Servidor para Render (Node). Guarda en memoria y vuelca a un archivo cada pocos segundos.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import nacl from 'tweetnacl';
import { makeHandler } from './handler.js';

const FILE = process.env.DATA_FILE || '/tmp/mygym-data.json';
const mem = new Map();
try { for (const [k, v] of JSON.parse(fs.readFileSync(FILE, 'utf8'))) mem.set(k, v); } catch (e) {}
const key = (k) => JSON.stringify(k);
if (!mem.has(key(['boot']))) mem.set(key(['boot']), JSON.stringify(crypto.randomBytes(6).toString('hex')));
let dirty = true;
setInterval(() => { if (dirty) { dirty = false; try { fs.writeFileSync(FILE, JSON.stringify([...mem])); } catch (e) {} } }, 5000);
const kv = {
  get: async (k) => (mem.has(key(k)) ? JSON.parse(mem.get(key(k))) : null),
  set: async (k, v) => { mem.set(key(k), JSON.stringify(v)); dirty = true; },
  delete: async (k) => { mem.delete(key(k)); dirty = true; },
};
const handle = makeHandler({ kv, nacl });
http.createServer((rq, rs) => {
  let b = ''; let big = false;
  rq.on('data', (c) => { b += c; if (b.length > 250000) { big = true; rq.destroy(); } });
  rq.on('end', async () => {
    if (big) return;
    const r = await handle(new Request('http://x' + rq.url, { method: rq.method, body: rq.method === 'GET' || rq.method === 'OPTIONS' ? undefined : b }));
    rs.writeHead(r.status, Object.fromEntries(r.headers)); rs.end(await r.text());
  });
}).listen(process.env.PORT || 8787, () => console.log('MyGym sync listo'));

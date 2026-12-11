// Servidor de pruebas: sirve /public y la API con un almacén en memoria.
// Uso: CODIGO_ACCESO=prueba node tools/servidor-local.mjs  → http://localhost:8888
//      HOJA_SIMULADA=1 … → además, simula la hoja de Google ejecutando hoja/Codigo.gs en memoria
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { manejar } from '../lib/api.mjs';
import { crearHojaSimulada, hojaComoLaActual } from './hoja-simulada.mjs';

const hoja = process.env.HOJA_SIMULADA ? crearHojaSimulada(hojaComoLaActual()).puente : null;

const mem = new Map();
const store = {
  async get(k) { return mem.has(k) ? structuredClone(mem.get(k)) : null; },
  async setJSON(k, v) { mem.set(k, structuredClone(v)); },
  async list({ prefix = '' } = {}) { return { blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
};
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const raiz = new URL('../public/', import.meta.url).pathname;

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    const cuerpo = ['GET', 'HEAD'].includes(req.method) ? undefined : await new Promise((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => ok(b)); });
    const r = await manejar(new Request(url, { method: req.method, headers: req.headers, body: cuerpo }), store, process.env.CODIGO_ACCESO || 'prueba', hoja);
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text()); return;
  }
  const ruta = join(raiz, url.pathname === '/' ? 'index.html' : url.pathname);
  try { const f = await readFile(ruta); res.writeHead(200, { 'content-type': tipos[extname(ruta)] || 'application/octet-stream' }); res.end(f); }
  catch { res.writeHead(404); res.end('No encontrado'); }
}).listen(8888, () => console.log('http://localhost:8888 (código: ' + (process.env.CODIGO_ACCESO || 'prueba') + ')'));

import { getStore } from '@netlify/blobs';
import { manejar } from '../../lib/api.mjs';

// Puente con la hoja de Google (Apps Script publicado como aplicación web).
// Si faltan HOJA_URL o HOJA_CLAVE, el panel funciona solo, sin hoja.
function puenteHoja() {
  const url = process.env.HOJA_URL, clave = process.env.HOJA_CLAVE;
  if (!url || !clave) return null;
  const pedir = async (init, extra = '') => {
    const r = await fetch(url + extra, { ...init, redirect: 'follow', signal: AbortSignal.timeout(25000) });
    const texto = await r.text();
    try { return JSON.parse(texto); } catch { throw new Error('La hoja no devolvió datos (¿está publicada como aplicación web con acceso para cualquiera?)'); }
  };
  return {
    leer: () => pedir({ method: 'GET' }, '?clave=' + encodeURIComponent(clave)),
    escribir: (cuerpo) => pedir({ method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...cuerpo, clave }) }),
  };
}

export default async (req) => {
  const store = getStore({ name: 'seguimiento-lealtad', consistency: 'strong' });
  return manejar(req, store, process.env.CODIGO_ACCESO, puenteHoja());
};

export const config = { path: '/api/*' };

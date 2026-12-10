// Lógica de la API, separada de Netlify para poder probarla en local.
// `store` es un almacén con get(key,{type:'json'}), setJSON(key,val) y list({prefix}).
import datos from './datos.generado.mjs'; // lo crea tools/comprobar-datos.mjs a partir de datos/tareas.json

const ESTADOS = ['pendiente', 'en_curso', 'bloqueado', 'hecho'];
const json = (cuerpo, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

function autorizado(req, codigo) {
  if (!codigo) return false; // sin código configurado, nadie entra
  const dado = req.headers.get('x-codigo') || '';
  if (dado.length !== codigo.length) return false;
  let r = 0;
  for (let i = 0; i < dado.length; i++) r |= dado.charCodeAt(i) ^ codigo.charCodeAt(i);
  return r === 0;
}

async function leerEstados(store) {
  const { blobs } = await store.list({ prefix: 't/' });
  const pares = await Promise.all(blobs.map(async (b) => [b.key.slice(2), await store.get(b.key, { type: 'json' })]));
  return Object.fromEntries(pares.filter(([, v]) => v));
}

export async function manejar(req, store, codigo) {
  const url = new URL(req.url);
  const ruta = url.pathname.replace(/^\/api\/?/, '');

  if (!autorizado(req, codigo)) return json({ error: 'Código de acceso incorrecto' }, 401);

  if (req.method === 'GET' && ruta === 'datos') {
    return json({ ...datos, estados: await leerEstados(store) });
  }

  if (req.method === 'POST' && ruta === 'tarea') {
    let b;
    try { b = await req.json(); } catch { return json({ error: 'Petición mal formada' }, 400); }
    const tarea = datos.tareas.find((t) => t.id === b.id);
    if (!tarea) return json({ error: 'Tarea desconocida' }, 404);
    const por = String(b.por || '').slice(0, 40).trim();
    if (!datos.personas.includes(por)) return json({ error: 'Indica quién eres' }, 400);
    if (!ESTADOS.includes(b.estado)) return json({ error: 'Estado no válido' }, 400);
    const evidencia = String(b.evidencia || '').slice(0, 500).trim();
    if (b.estado === 'hecho' && evidencia.length < 4) return json({ error: 'Para marcarla como hecha, enlaza la prueba (documento, acta, captura…)' }, 400);
    const nota = String(b.nota || '').slice(0, 1000).trim();

    const clave = `t/${tarea.id}`;
    const previo = (await store.get(clave, { type: 'json' })) || { historial: [] };
    const ahora = new Date().toISOString();
    const nuevo = {
      estado: b.estado,
      evidencia: evidencia || previo.evidencia || '',
      nota,
      por,
      fecha: ahora,
      historial: [...(previo.historial || []), { fecha: ahora, por, estado: b.estado, nota, evidencia }].slice(-50),
    };
    await store.setJSON(clave, nuevo);
    return json({ ok: true, id: tarea.id, estado: nuevo });
  }

  return json({ error: 'No encontrado' }, 404);
}

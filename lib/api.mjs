// Lógica de la API, separada de Netlify para poder probarla en local.
// `store` es un almacén con get(key,{type:'json'}), setJSON(key,val) y list({prefix}).
import datos from './datos.generado.mjs'; // lo crea tools/comprobar-datos.mjs a partir de datos/tareas.json

const ESTADOS = ['pendiente', 'en_curso', 'bloqueado', 'hecho'];
// Campos del plan que se pueden corregir desde la web. Lo editado prevalece sobre datos/tareas.json.
const EDITABLES = { titulo: 300, responsable: 40, apoyo: 200, fecha: 10, entregable: 300, nota: 500 };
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
    const estados = await leerEstados(store);
    const tareas = datos.tareas.map((t) => (estados[t.id]?.campos ? { ...t, ...estados[t.id].campos, editada: true } : t));
    return json({ ...datos, tareas, estados });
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
      ...previo,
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

  if (req.method === 'POST' && ruta === 'editar') {
    let b;
    try { b = await req.json(); } catch { return json({ error: 'Petición mal formada' }, 400); }
    const base = datos.tareas.find((t) => t.id === b.id);
    if (!base) return json({ error: 'Tarea desconocida' }, 404);
    const por = String(b.por || '').slice(0, 40).trim();
    if (!datos.personas.includes(por)) return json({ error: 'Indica quién eres' }, 400);
    if (!b.campos || typeof b.campos !== 'object') return json({ error: 'No hay cambios' }, 400);

    const clave = `t/${base.id}`;
    const previo = (await store.get(clave, { type: 'json' })) || { historial: [] };
    const actual = { ...base, ...(previo.campos || {}) };
    const campos = { ...(previo.campos || {}) };
    const cambios = [];
    for (const [k, max] of Object.entries(EDITABLES)) {
      if (!(k in b.campos)) continue;
      const v = String(b.campos[k] ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
      if (k === 'titulo' && v.length < 5) return json({ error: 'La descripción es demasiado corta' }, 400);
      if (k === 'responsable' && !datos.personas.includes(v) && v !== 'Todos') return json({ error: 'Responsable no válido' }, 400);
      if (k === 'fecha' && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v + 'T00:00:00')))) return json({ error: 'Fecha no válida' }, 400);
      if (v === String(actual[k] ?? '')) continue;
      cambios.push({ campo: k, antes: String(actual[k] ?? ''), despues: v });
      if (v === String(base[k] ?? '')) delete campos[k]; else campos[k] = v;
    }
    if (!cambios.length) return json({ ok: true, id: base.id, estado: previo, tarea: actual });

    const ahora = new Date().toISOString();
    const nuevo = {
      ...previo,
      campos,
      historial: [...(previo.historial || []), { fecha: ahora, por, tipo: 'edicion', cambios }].slice(-50),
    };
    if (!Object.keys(campos).length) delete nuevo.campos;
    await store.setJSON(clave, nuevo);
    return json({ ok: true, id: base.id, estado: nuevo, tarea: { ...base, ...campos, editada: !!nuevo.campos } });
  }

  return json({ error: 'No encontrado' }, 404);
}

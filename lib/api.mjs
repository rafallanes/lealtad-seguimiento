// Lógica de la API, separada de Netlify para poder probarla en local.
// `store` es un almacén con get(key,{type:'json'}), setJSON(key,val), delete(key) y list({prefix}).
// `hoja` (opcional) es el puente con la hoja de Google: { leer(): Promise<obj>, escribir(cuerpo): Promise<obj> }.
//   Sin hoja, el panel funciona solo con datos/tareas.json y Netlify Blobs (modo autónomo).
//   Con hoja unificada, la hoja manda: tareas, estados y pruebas se leen y se escriben allí;
//   Netlify Blobs solo guarda el historial de cambios y una copia de la última lectura.
import datos from './datos.generado.mjs'; // lo crea tools/comprobar-datos.mjs a partir de datos/tareas.json

const ESTADOS = ['pendiente', 'en_curso', 'bloqueado', 'hecho'];
const RANGO = { pendiente: 0, en_curso: 1, bloqueado: 1, hecho: 2 };
// Campos del plan que se pueden corregir desde la web.
const EDITABLES = { titulo: 300, responsable: 40, apoyo: 200, fecha: 10, entregable: 300, nota: 500 };
const FRESCURA_MS = 20000; // la hoja se vuelve a leer como mucho cada 20 s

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

async function leerBlobs(store, prefijo) {
  const { blobs } = await store.list({ prefix: prefijo });
  const pares = await Promise.all(blobs.map(async (b) => [b.key.slice(prefijo.length), await store.get(b.key, { type: 'json' })]));
  return Object.fromEntries(pares.filter(([, v]) => v));
}

/* ---------- Lectura de la hoja con copia de respaldo ---------- */
let memoria = null; // { t, datos } en la instancia de la función
async function leerHoja(store, hoja, forzar = false) {
  if (!forzar && memoria && Date.now() - memoria.t < FRESCURA_MS) return { ...memoria.datos, estadoHoja: 'ok' };
  try {
    const d = await hoja.leer();
    if (!d || d.error || !Array.isArray(d.tareas)) throw new Error(d?.error || 'Respuesta de la hoja no válida');
    memoria = { t: Date.now(), datos: d };
    await store.setJSON('hoja/copia', d);
    return { ...d, estadoHoja: 'ok' };
  } catch (e) {
    const copia = memoria?.datos || (await store.get('hoja/copia', { type: 'json' }));
    if (copia) return { ...copia, estadoHoja: 'sin_conexion', errorHoja: String(e.message || e) };
    return null;
  }
}
const olvidarHoja = () => { memoria = null; };

/* ---------- Montaje de los datos que ve el panel ---------- */
const areaDe = (id) => (datos.areas.some((a) => a.id === id[0]) ? id[0] : 'I');

function desdeHoja(h, historiales) {
  const base = Object.fromEntries(datos.tareas.map((t) => [t.id, t]));
  const tareas = [], estados = {};
  for (const x of h.tareas) {
    const b = base[x.id] || {};
    tareas.push({
      id: x.id, area: areaDe(x.id), titulo: x.titulo, responsable: x.responsable, apoyo: x.apoyo,
      fecha: x.fecha || b.fecha || '2099-12-31', estadoInicial: 'pendiente', entregable: x.entregable,
      lealtad: x.lealtad, nota: x.nota,
      carpeta: datos.carpetas[x.carpeta] ? x.carpeta : (b.carpeta || 'raiz'),
      depende: x.depende?.length ? x.depende : (b.depende || []),
    });
    estados[x.id] = {
      estado: x.estado, evidencia: x.prueba, nota: x.comentario, por: x.por,
      fecha: x.actualizado || '', historial: historiales[x.id]?.historial || [],
    };
  }
  return { tareas, estados, hitos: h.hitos?.length ? h.hitos : datos.hitos };
}

function autonomo(guardados) {
  const tareas = datos.tareas.map((t) => (guardados[t.id]?.campos ? { ...t, ...guardados[t.id].campos, editada: true } : t));
  return { tareas, estados: guardados, hitos: datos.hitos };
}

async function montar(store, hoja) {
  const guardados = await leerBlobs(store, 't/');
  const comun = { ...datos, hojaUrl: datos.hojaUrl || '' };
  if (!hoja) return { ...comun, ...autonomo(guardados), hoja: { estado: 'desactivada' } };
  const h = await leerHoja(store, hoja);
  if (!h) return { ...comun, ...autonomo(guardados), hoja: { estado: 'sin_conexion', error: 'No se ha podido leer la hoja' } };
  if (!h.migrada) return { ...comun, ...autonomo(guardados), hoja: { estado: 'sin_unificar', leido: h.leido } };
  return { ...comun, ...desdeHoja(h, guardados), hoja: { estado: h.estadoHoja, leido: h.leido, error: h.errorHoja } };
}

// Para la unificación: lo que hoy sabe el panel, más los estados de la hoja que estén más avanzados.
function paraUnificar(h, guardados) {
  const deHoja = Object.fromEntries((h?.tareas || []).map((t) => [t.id, t]));
  const delPanel = autonomo(guardados).tareas;
  // Las tareas que solo existen en la hoja no se pierden: se añaden al final de su área
  const soloHoja = (h?.tareas || []).filter((x) => !delPanel.some((t) => t.id === x.id))
    .map((x) => ({ ...x, area: areaDe(x.id), estadoInicial: 'pendiente', depende: x.depende || [] }));
  return [...delPanel, ...soloHoja].map((t) => {
    const s = guardados[t.id];
    let estado = s?.estado || t.estadoInicial || 'pendiente';
    let prueba = s?.evidencia || '', comentario = s?.nota || '', por = s?.por || '', actualizado = s?.fecha || '';
    const enHoja = deHoja[t.id];
    if (enHoja && RANGO[enHoja.estado] > RANGO[estado]) {
      estado = enHoja.estado;
      if (estado === 'hecho' && !prueba) prueba = 'Marcada como hecha en la hoja antes de unificar';
    }
    if (estado === 'hecho' && !prueba && t.estadoInicial === 'hecho') prueba = t.nota || 'Hecha según el plan';
    return { id: t.id, area: t.area, titulo: t.titulo, responsable: t.responsable, apoyo: t.apoyo, fecha: t.fecha, estado,
      entregable: t.entregable, lealtad: t.lealtad, nota: t.nota, prueba, comentario, por, actualizado,
      carpeta: t.carpeta, depende: t.depende || [] };
  });
}

/* ---------- Historial en Netlify Blobs ---------- */
async function anotar(store, id, entrada, extra = {}) {
  const clave = `t/${id}`;
  const previo = (await store.get(clave, { type: 'json' })) || { historial: [] };
  const nuevo = { ...previo, ...extra, historial: [...(previo.historial || []), entrada].slice(-50) };
  await store.setJSON(clave, nuevo);
  return nuevo;
}

async function escribirEnHoja(hoja, cuerpo) {
  try {
    const r = await hoja.escribir(cuerpo);
    if (!r || r.error) throw new Error(r?.error || 'La hoja no ha respondido');
    return r;
  } finally { olvidarHoja(); }
}

/* ---------- Rutas ---------- */
export async function manejar(req, store, codigo, hoja = null) {
  const url = new URL(req.url);
  const ruta = url.pathname.replace(/^\/api\/?/, '');

  if (!autorizado(req, codigo)) return json({ error: 'Código de acceso incorrecto' }, 401);

  if (req.method === 'GET' && ruta === 'datos') return json(await montar(store, hoja));

  if (req.method !== 'POST') return json({ error: 'No encontrado' }, 404);
  let b;
  try { b = await req.json(); } catch { return json({ error: 'Petición mal formada' }, 400); }
  const por = String(b.por || '').slice(0, 40).trim();
  if (!datos.personas.includes(por)) return json({ error: 'Indica quién eres' }, 400);
  const ahora = new Date().toISOString();

  // Estado de la hoja para decidir el modo
  const h = hoja ? await leerHoja(store, hoja) : null;
  const conHoja = !!(h && h.migrada);
  if (hoja && h && h.migrada && h.estadoHoja !== 'ok' && ruta !== 'migrar') {
    return json({ error: 'Ahora mismo no hay conexión con la hoja de cálculo. Inténtalo en un minuto.' }, 503);
  }
  const existe = (id) => (conHoja ? h.tareas.find((t) => t.id === id) : datos.tareas.find((t) => t.id === id));

  if (ruta === 'tarea') {
    const tarea = existe(b.id);
    if (!tarea) return json({ error: 'Tarea desconocida' }, 404);
    if (!ESTADOS.includes(b.estado)) return json({ error: 'Estado no válido' }, 400);
    const evidencia = String(b.evidencia || '').slice(0, 500).trim();
    if (b.estado === 'hecho' && evidencia.length < 4) return json({ error: 'Para marcarla como hecha, enlaza la prueba (documento, acta, captura…)' }, 400);
    const nota = String(b.nota || '').slice(0, 1000).trim();
    const entrada = { fecha: ahora, por, estado: b.estado, nota, evidencia };

    if (conHoja) {
      const campos = { estado: b.estado };
      if (evidencia) campos.prueba = evidencia;
      if (nota) campos.comentario = nota;
      try { await escribirEnHoja(hoja, { accion: 'actualizar', id: tarea.id, por, campos }); }
      catch (e) { return json({ error: 'No se ha podido guardar en la hoja: ' + e.message }, 502); }
      const r = await anotar(store, tarea.id, entrada);
      return json({ ok: true, id: tarea.id, estado: { estado: b.estado, evidencia: evidencia || tarea.prueba, nota: nota || tarea.comentario, por, fecha: ahora, historial: r.historial } });
    }
    const previo = (await store.get(`t/${tarea.id}`, { type: 'json' })) || {};
    const r = await anotar(store, tarea.id, entrada, { estado: b.estado, evidencia: evidencia || previo.evidencia || '', nota, por, fecha: ahora });
    return json({ ok: true, id: tarea.id, estado: r });
  }

  if (ruta === 'editar') {
    const base = existe(b.id);
    if (!base) return json({ error: 'Tarea desconocida' }, 404);
    if (!b.campos || typeof b.campos !== 'object') return json({ error: 'No hay cambios' }, 400);
    const previo = (await store.get(`t/${base.id}`, { type: 'json' })) || { historial: [] };
    const original = datos.tareas.find((t) => t.id === base.id) || {};
    const actual = conHoja ? base : { ...original, ...(previo.campos || {}) };
    const campos = conHoja ? {} : { ...(previo.campos || {}) };
    const cambios = [];
    for (const [k, max] of Object.entries(EDITABLES)) {
      if (!(k in b.campos)) continue;
      const v = String(b.campos[k] ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
      if (k === 'titulo' && v.length < 5) return json({ error: 'La descripción es demasiado corta' }, 400);
      if (k === 'responsable' && !datos.personas.includes(v) && v !== 'Todos') return json({ error: 'Responsable no válido' }, 400);
      if (k === 'fecha' && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v + 'T00:00:00')))) return json({ error: 'Fecha no válida' }, 400);
      if (v === String(actual[k] ?? '')) continue;
      cambios.push({ campo: k, antes: String(actual[k] ?? ''), despues: v });
      if (conHoja) campos[k] = v;
      else if (v === String(original[k] ?? '')) delete campos[k]; else campos[k] = v;
    }
    if (!cambios.length) return json({ ok: true, id: base.id, estado: previo, tarea: conHoja ? null : { ...original, ...campos } });
    const entrada = { fecha: ahora, por, tipo: 'edicion', cambios };

    if (conHoja) {
      try { await escribirEnHoja(hoja, { accion: 'actualizar', id: base.id, por, campos }); }
      catch (e) { return json({ error: 'No se ha podido guardar en la hoja: ' + e.message }, 502); }
      const r = await anotar(store, base.id, entrada);
      const d = await montar(store, hoja);
      return json({ ok: true, id: base.id, estado: { ...d.estados[base.id], historial: r.historial }, tarea: d.tareas.find((t) => t.id === base.id) });
    }
    const nuevo = { ...previo, campos, historial: [...(previo.historial || []), entrada].slice(-50) };
    if (!Object.keys(campos).length) delete nuevo.campos;
    await store.setJSON(`t/${base.id}`, nuevo);
    return json({ ok: true, id: base.id, estado: nuevo, tarea: { ...original, ...campos, editada: !!nuevo.campos } });
  }

  if (ruta === 'migrar') {
    if (!hoja) return json({ error: 'La hoja no está conectada (faltan HOJA_URL y HOJA_CLAVE en Netlify)' }, 400);
    if (por !== 'Rafa') return json({ error: 'Solo el Secretario puede unificar el panel con la hoja' }, 403);
    const fresca = await leerHoja(store, hoja, true);
    if (!fresca || fresca.estadoHoja !== 'ok') return json({ error: 'No se ha podido leer la hoja' }, 502);
    if (fresca.migrada && !b.forzar) return json({ error: 'La hoja ya está unificada' }, 409);
    const guardados = await leerBlobs(store, 't/');
    const tareas = paraUnificar(fresca, guardados);
    try {
      await escribirEnHoja(hoja, { accion: 'reconstruir', tareas, areas: datos.areas, personas: datos.personas, hitos: datos.hitos });
    } catch (e) { return json({ error: 'No se ha podido escribir en la hoja: ' + e.message }, 502); }
    return json({ ok: true, tareas: tareas.length });
  }

  return json({ error: 'No encontrado' }, 404);
}

const nd = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;
// Seguimiento del plan de acción Fundación Lealtad · Holystic ProÁfrica
const PERSONAS = ['Pablo', 'Luis Manuel', 'Rafa', 'Mateo', 'Yolanda', 'Juan', 'Cecilia', 'Jon'];
const NOMBRE_ESTADO = { pendiente: 'Pendiente', en_curso: 'En curso', bloqueado: 'Bloqueada', hecho: 'Hecha' };
const DIA = 86400000;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoy = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const fechaDe = (iso) => new Date(iso + 'T00:00:00');
const dias = (iso) => Math.round((fechaDe(iso) - hoy()) / DIA);
const fmt = (iso, op = { day: 'numeric', month: 'short' }) => fechaDe(iso).toLocaleDateString('es-ES', op);
const fmtHora = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const esUrl = (s) => /^https?:\/\/\S+$/i.test(s || '');

let D = null;                 // datos del servidor
let yo = localStorage.getItem('lealtad-yo') || '';
let codigo = localStorage.getItem('lealtad-codigo') || '';
let soloMio = false;
let plazo = localStorage.getItem('lealtad-plazo') ?? '';  // '', 'vencidas', '7', '14', '31' o 'hasta'

/* ---------- Estado de cada tarea ---------- */
const estadoDe = (t) => D.estados[t.id]?.estado || t.estadoInicial || 'pendiente';
const abierta = (t) => estadoDe(t) !== 'hecho';
const vencida = (t) => abierta(t) && dias(t.fecha) < 0;
const tarea = (id) => D.tareas.find((t) => t.id === id);
const dependientes = (t) => D.tareas.filter((x) => (x.depende || []).includes(t.id));
const bloqueadaPor = (t) => (t.depende || []).map(tarea).filter((x) => x && abierta(x));
const FUERA_DE_JUNTA = ['Jon']; // colaboradores que no son miembros: «Todos» no les incluye
const esDe = (t, p) => t.responsable === p || (t.responsable === 'Todos' && !FUERA_DE_JUNTA.includes(p)) || (t.apoyo || '').split(/,\s*/).includes(p);
const proximoHito = () => D.hitos.find((h) => dias(h.fecha) >= 0);
// La tarea afecta al hito si vence antes que él
const hitoDe = (t) => D.hitos.find((h) => h.fecha >= t.fecha);

/* ---------- API ---------- */
async function api(ruta, opciones = {}) {
  const r = await fetch('/api/' + ruta, { ...opciones, headers: { 'content-type': 'application/json', 'x-codigo': codigo, ...(opciones.headers || {}) } });
  const cuerpo = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(cuerpo.error || 'Error ' + r.status); e.status = r.status; throw e; }
  return cuerpo;
}
async function cargar() {
  D = await api('datos');
  pintarTodo();
}
// Con la hoja conectada, se refresca sola cada minuto (si no estás editando una ficha)
setInterval(async () => {
  if (!D || document.hidden || $('#ficha').open || $('#app').hidden || D.hoja?.estado === 'desactivada') return;
  try { D = await api('datos'); pintarTodo(); } catch { /* se reintenta en el siguiente ciclo */ }
}, 60000);

/* ---------- Conexión con la hoja de cálculo ---------- */
function pintarHoja() {
  const c = $('#hoja-estado'), h = D.hoja || { estado: 'desactivada' }, url = D.hojaUrl;
  const enlace = url ? ` <a href="${esc(url)}" target="_blank" rel="noopener">Abrir la hoja</a>` : '';
  const hora = h.leido ? ' · leída a las ' + new Date(h.leido).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '';
  c.className = 'hoja-estado';
  if (h.estado === 'ok') c.innerHTML = `<span class="punto punto--ok"></span>Sincronizado con la hoja del plan${hora}.${enlace}`;
  else if (h.estado === 'sin_conexion') { c.classList.add('hoja-estado--alerta'); c.innerHTML = `<span class="punto punto--mal"></span>Sin conexión con la hoja: ves la última copia${hora} y no se puede guardar hasta que vuelva.${enlace}`; }
  else if (h.estado === 'sin_unificar') {
    c.classList.add('hoja-estado--alerta');
    c.innerHTML = `<span class="punto punto--mal"></span>La hoja está conectada pero aún no unificada: el panel sigue con sus propios datos.${enlace}` +
      (yo === 'Rafa' ? ` <button type="button" class="boton boton--pequeno" id="unificar">Unificar panel y hoja</button>` : ' Rafa tiene que unificarla.');
  } else { c.hidden = true; return; }
  c.hidden = false;
  $('#unificar')?.addEventListener('click', unificar);
}
async function unificar() {
  if (!confirm('Se reescribirá la pestaña «Plan de acción» con las 48+ tareas del panel. Si la hoja tenía una tarea marcada como hecha, se respeta. ¿Seguimos?')) return;
  const b = $('#unificar'); b.disabled = true; b.textContent = 'Unificando…';
  try {
    const r = await api('migrar', { method: 'POST', body: JSON.stringify({ por: yo }) });
    await cargar(); avisar(`Hoja unificada: ${r.tareas} tareas`);
  } catch (err) { alert(err.message); b.disabled = false; b.textContent = 'Unificar panel y hoja'; }
}

/* ---------- Acceso ---------- */
function mostrarAcceso(msg = '') {
  $('#app').hidden = true; $('#acceso').hidden = false;
  const sel = $('#acceso-persona');
  if (sel.options.length === 1) PERSONAS.forEach((p) => sel.add(new Option(p, p)));
  sel.value = yo; $('#acceso-error').textContent = msg;
}
$('#form-acceso').addEventListener('submit', async (e) => {
  e.preventDefault();
  yo = $('#acceso-persona').value; codigo = $('#acceso-codigo').value.trim();
  try {
    await cargar();
    localStorage.setItem('lealtad-yo', yo); localStorage.setItem('lealtad-codigo', codigo);
    entrar();
  } catch (err) { $('#acceso-error').textContent = err.status === 401 ? 'Código incorrecto' : err.message; }
});
$('#salir').addEventListener('click', () => { localStorage.removeItem('lealtad-codigo'); codigo = ''; mostrarAcceso(); });
function entrar() {
  $('#acceso').hidden = true; $('#app').hidden = false;
  $('#yo').textContent = yo;
  const rol = D.roles?.[yo]; $('#sub-cabecera').textContent = rol ? `${yo}: ${rol}` : '';
}

/* ---------- Pestañas ---------- */
$$('.pestanas button').forEach((b) => b.addEventListener('click', () => verVista(b.dataset.vista)));
function verVista(v) {
  $$('.pestanas button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.vista === v)));
  $$('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== v));
  history.replaceState(null, '', '#' + v); // sin saltar al elemento con ese id
}

/* ---------- Pintado ---------- */
function pintarTodo() {
  pintarHoja(); pintarFiltros(); pintarKpis(); pintarChecklist(); pintarTareas(); pintarColgadas(); pintarLinea(); pintarMapa(); pintarLealtad(); pintarInforme();
}
function pintarFiltros() {
  const r = $('#f-resp');
  if (!r.options.length) {
    r.add(new Option('Todos', ''));
    PERSONAS.forEach((p) => r.add(new Option(p, p)));
    r.add(new Option('Sin responsable concreto ("Todos")', '__todos'));
    D.areas.forEach((a) => $('#f-area').add(new Option(a.nombre, a.id)));
  }
}
function pintarKpis() {
  const total = D.tareas.length, hechas = D.tareas.filter((t) => !abierta(t)).length;
  const venc = D.tareas.filter(vencida).length, mias = D.tareas.filter((t) => abierta(t) && esDe(t, yo)).length;
  const h = proximoHito(); const pct = Math.round((hechas / total) * 100);
  $('#kpis').innerHTML = `
    <div class="kpi"><b>${pct}%</b><span>${hechas} de ${total} hechas</span><div class="barra"><i style="width:${pct}%"></i></div></div>
    <div class="kpi ${venc ? 'kpi--alerta' : ''}"><b>${venc}</b><span>vencidas</span></div>
    <div class="kpi"><b>${mias}</b><span>abiertas tuyas</span></div>
    ${h ? `<div class="kpi"><b>${dias(h.fecha)}</b><span>días para: ${esc(h.nombre)} (${fmt(h.fecha)})</span></div>` : ''}`;
  $('#n-colgadas').textContent = colgadas().total || '';
}

function filaTarea(t, extra = '') {
  const e = estadoDe(t), s = D.estados[t.id], d = dias(t.fecha);
  const cls = !abierta(t) ? '' : d < 0 ? 'fecha--vencida' : d <= 7 ? 'fecha--pronto' : '';
  const cuando = !abierta(t) ? fmt(t.fecha) : d < 0 ? `vencida hace ${-d} d` : d === 0 ? 'hoy' : d <= 14 ? `en ${d} d · ${fmt(t.fecha)}` : fmt(t.fecha);
  const carpeta = D.carpetas[t.carpeta];
  const bloq = bloqueadaPor(t);
  return `<div class="tarea tarea--${e}" data-id="${t.id}">
    <button class="check" type="button" data-check="${t.id}" aria-label="${abierta(t) ? 'Marcar como hecha' : 'Reabrir'}: ${esc(t.titulo)}">${e === 'hecho' ? '✓' : ''}</button>
    <div>
      <div class="tarea__titulo" data-abrir="${t.id}"><span class="etiqueta">${t.id}</span> ${esc(t.titulo)}${t.editada ? '<span class="editada" title="Corregida desde la web">corregida</span>' : ''}</div>
      <div class="tarea__meta">
        <span class="persona">${esc(t.responsable)}</span>${t.apoyo ? `<span>apoyo: ${esc(t.apoyo)}</span>` : ''}
        ${t.entregable ? `<span>→ ${esc(t.entregable)}</span>` : ''}
        ${t.lealtad ? `<span class="etiqueta">${esc(t.lealtad)}</span>` : ''}
        ${carpeta ? `<a href="${carpeta.url}" target="_blank" rel="noopener">📁 ${esc(carpeta.nombre)}</a>` : ''}
        ${s?.evidencia && esUrl(s.evidencia) ? `<a href="${esc(s.evidencia)}" target="_blank" rel="noopener">✔ prueba</a>` : ''}
      </div>
      ${bloq.length ? `<div class="tarea__nota">Espera a: ${bloq.map((x) => `${x.id} (${esc(x.responsable)})`).join(', ')}</div>` : ''}
      ${s?.nota ? `<div class="tarea__nota">«${esc(s.nota)}» — ${esc(s.por)}, ${fmtHora(s.fecha)}</div>` : t.nota ? `<div class="tarea__nota">${esc(t.nota)}</div>` : ''}
      ${extra}
    </div>
    <div class="tarea__lado"><span class="fecha ${cls}">${cuando}</span><span class="estado estado--${e}">${NOMBRE_ESTADO[e]}</span></div>
  </div>`;
}

function filtradas() {
  const resp = $('#f-resp').value, est = $('#f-estado').value, area = $('#f-area').value, txt = $('#f-texto').value.trim().toLowerCase();
  return D.tareas.filter((t) => {
    if (soloMio && !esDe(t, yo)) return false;
    if (resp === '__todos' ? t.responsable !== 'Todos' : resp && !esDe(t, resp)) return false;
    const e = estadoDe(t);
    if (est === 'abiertas' ? e === 'hecho' : est && e !== est) return false;
    if (area && t.area !== area) return false;
    if (plazo) {
      const d = dias(t.fecha), venc = e !== 'hecho' && d < 0;
      if (plazo === 'vencidas' && !venc) return false;
      if (plazo === 'hasta' && t.fecha > $('#f-hasta').value) return false;
      if (/^\d+$/.test(plazo) && d > +plazo) return false;
      if (plazo !== 'vencidas' && d < 0 && !venc) return false; // lo ya hecho y pasado no es corto plazo
    }
    if (txt && !`${t.id} ${t.titulo} ${t.responsable} ${t.apoyo} ${t.lealtad} ${t.entregable} ${t.nota}`.toLowerCase().includes(txt)) return false;
    return true;
  }).sort((a, b) => a.fecha.localeCompare(b.fecha));
}
function pintarTareas() {
  const lista = filtradas();
  if (!lista.length) { $('#lista-tareas').innerHTML = '<p class="vacio">No hay tareas con estos filtros. 🎉</p>'; return; }
  const modo = $('#f-agrupar').value === 'auto' ? (plazo ? 'fecha' : 'area') : $('#f-agrupar').value;
  if (modo === 'fecha') {
    const grupos = new Map();
    for (const t of lista) {
      const k = tramo(t);
      if (!grupos.has(k.clave)) grupos.set(k.clave, { ...k, ts: [] });
      grupos.get(k.clave).ts.push(t);
    }
    $('#lista-tareas').innerHTML = [...grupos.values()].map((g) =>
      `<section class="grupo${g.clave === '0' ? ' grupo--vencidas' : ''}"><h2>${esc(g.nombre)} <small>${g.ts.length} ${g.ts.length === 1 ? 'tarea' : 'tareas'}</small></h2>${g.ts.map((t) => filaTarea(t)).join('')}</section>`).join('');
    return;
  }
  $('#lista-tareas').innerHTML = D.areas.map((a) => {
    const ts = lista.filter((t) => t.area === a.id);
    if (!ts.length) return '';
    const todas = D.tareas.filter((t) => t.area === a.id), h = todas.filter((t) => !abierta(t)).length;
    return `<section class="grupo"><h2>${esc(a.nombre)} <small>${h}/${todas.length} hechas</small></h2>${ts.map((t) => filaTarea(t)).join('')}</section>`;
  }).join('');
}
// Tramo temporal de una tarea para agrupar por fecha (semanas de lunes a domingo)
function tramo(t) {
  const d = dias(t.fecha);
  if (abierta(t) && d < 0) return { clave: '0', nombre: 'Vencidas' };
  if (d === 0) return { clave: '1', nombre: 'Hoy' };
  const finSemana = 7 - ((hoy().getDay() + 6) % 7) - 1; // días hasta el domingo
  if (d > 0 && d <= finSemana) return { clave: '2', nombre: 'Esta semana' };
  if (d > finSemana && d <= finSemana + 7) return { clave: '3', nombre: 'La semana que viene' };
  const f = fechaDe(t.fecha);
  const mes = f.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return { clave: '4-' + t.fecha.slice(0, 7), nombre: mes.charAt(0).toUpperCase() + mes.slice(1) };
}
function marcarPlazo() {
  $$('[data-plazo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.plazo === plazo)));
}
$$('[data-plazo]').forEach((b) => b.addEventListener('click', () => {
  plazo = b.dataset.plazo; $('#f-hasta').value = ''; localStorage.setItem('lealtad-plazo', plazo); marcarPlazo(); pintarTareas();
}));
$('#f-hasta').addEventListener('change', (e) => {
  plazo = e.target.value ? 'hasta' : ''; localStorage.setItem('lealtad-plazo', plazo === 'hasta' ? '' : plazo); marcarPlazo(); pintarTareas();
});
$('#f-agrupar').addEventListener('change', pintarTareas);
marcarPlazo();
['#f-resp', '#f-estado', '#f-area'].forEach((s) => $(s).addEventListener('change', pintarTareas));
$('#f-texto').addEventListener('input', pintarTareas);
$('#b-mio').addEventListener('click', (e) => { soloMio = !soloMio; e.target.setAttribute('aria-pressed', String(soloMio)); pintarTareas(); });

/* ---------- Colgadas ---------- */
function colgadas() {
  const ab = D.tareas.filter(abierta);
  const g = {
    vencidas: ab.filter(vencida),
    bloqueadas: ab.filter((t) => estadoDe(t) === 'bloqueado' || bloqueadaPor(t).some(vencida)),
    sinEmpezar: ab.filter((t) => !vencida(t) && dias(t.fecha) <= 7 && estadoDe(t) === 'pendiente'),
    sinDueno: ab.filter((t) => t.responsable === 'Todos' || !t.responsable),
  };
  g.total = new Set([...g.vencidas, ...g.bloqueadas, ...g.sinEmpezar, ...g.sinDueno].map((t) => t.id)).size;
  return g;
}
function pintarColgadas() {
  const g = colgadas();
  const bloque = (titulo, ts, cls = '') => ts.length ? `<div class="alerta ${cls}"><h3>${titulo} (${ts.length})</h3>${ts.map((t) => filaTarea(t)).join('')}</div>` : '';
  $('#lista-colgadas').innerHTML = (bloque('Vencidas', g.vencidas) + bloque('Bloqueadas o esperando a una tarea vencida', g.bloqueadas)
    + bloque('Vencen en 7 días y siguen sin empezar', g.sinEmpezar, 'alerta--ambar')
    + bloque('Sin un responsable concreto: asignad a una persona', g.sinDueno, 'alerta--ambar')) || '<p class="vacio">Nada colgado. Así da gusto.</p>';
}

/* ---------- Mapa ---------- */
/* ---------- Línea del tiempo ---------- */
function pintarLinea() {
  if (!D.hitos.length) return;
  const h0 = hoy(), DIA_MS = DIA;
  const inicio = new Date(Math.min(h0, fechaDe(D.hitos[0].fecha))); inicio.setDate(1);
  const fin = fechaDe(D.hitos[D.hitos.length - 1].fecha); fin.setDate(fin.getDate() + 25);
  const pos = (f) => Math.max(0, Math.min(100, ((f - inicio) / (fin - inicio)) * 100)).toFixed(2) + '%';
  const ph = proximoHito();
  // Meses
  const meses = []; const m = new Date(inicio);
  while (m <= fin) { meses.push(new Date(m)); m.setMonth(m.getMonth() + 1); }
  const htmlMeses = meses.map((x) => `<div class="lt-mes" style="left:${pos(x)}">${x.toLocaleDateString('es-ES', { month: 'short' })}${x.getMonth() === 0 ? ' <b>' + x.getFullYear() + '</b>' : ''}</div>`).join('');
  const htmlHitos = D.hitos.map((h, i) => {
    const d = dias(h.fecha), cls = d < 0 ? 'lt-hito--pasado' : h === ph ? 'lt-hito--proximo' : '';
    return `<button type="button" class="lt-hito ${cls} ${i % 2 ? 'lt-hito--abajo' : ''}" data-hito="${i}" style="left:${pos(fechaDe(h.fecha))}" title="${esc(h.detalle)}">
      <span class="lt-hito__punto"></span><span class="lt-hito__texto"><b>${esc(h.nombre)}</b><small>${fmt(h.fecha, { day: 'numeric', month: 'short' })}${d >= 0 ? ' · ' + (d === 0 ? 'hoy' : 'en ' + nd(d)) : ''}</small></span></button>`;
  }).join('');
  const abiertas = D.tareas.filter(abierta);
  // Las tareas del mismo día (o casi) se apilan para que todas se puedan pulsar
  const ocupado = {};
  const htmlTareas = abiertas.sort((a, b) => a.fecha.localeCompare(b.fecha)).map((t) => {
    const x = pos(fechaDe(t.fecha)), col = Math.round(parseFloat(x) / 1.1);
    const k = ocupado[col] = (ocupado[col] ?? -1) + 1;
    return `<span class="lt-tarea lt-tarea--${vencida(t) ? 'vencida' : estadoDe(t)}" data-abrir="${t.id}" style="left:${x};top:${k * 11}px" title="${t.id} · ${fmt(t.fecha)} · ${esc(t.responsable)}: ${esc(t.titulo)}"></span>`;
  }).join('');
  const alto = Math.max(...Object.values(ocupado), 0) * 11 + 12;
  $('#linea').innerHTML = `<div class="lt-eje"><div class="lt-pasado" style="width:${pos(h0)}"></div></div>${htmlMeses}<div class="lt-hoy" style="left:${pos(h0)}"><span>hoy</span></div>${htmlHitos}<div class="lt-tareas" style="height:${alto}px"><span class="lt-tareas__rotulo">Tareas abiertas</span>${htmlTareas}</div>`;
  $('#linea').style.height = 250 + alto + 'px';

  // Tarjetas por hito: lo que vence entre el hito anterior y este
  const grupos = D.hitos.map((h, i) => ({ h, i, desde: i ? D.hitos[i - 1].fecha : '0000', hasta: h.fecha }));
  const tarjeta = ({ h, i, desde, hasta }) => {
    const ts = D.tareas.filter((t) => t.fecha > desde && t.fecha <= hasta).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const hechas = ts.filter((t) => !abierta(t)).length, venc = ts.filter(vencida).length, pct = ts.length ? Math.round((hechas / ts.length) * 100) : 100;
    const d = dias(h.fecha), pasado = d < 0;
    const lista = ts.filter(abierta).map((t) => `<li data-abrir="${t.id}" class="${vencida(t) ? 'vencida' : ''}"><span class="etiqueta">${t.id}</span> <b>${fmt(t.fecha)}</b> · ${esc(t.responsable)} · ${esc(t.titulo)}</li>`).join('');
    return `<details class="lt-tarjeta ${h === ph ? 'lt-tarjeta--proximo' : ''} ${pasado ? 'lt-tarjeta--pasado' : ''}" id="hito-${i}" ${h === ph || (!pasado && i <= D.hitos.indexOf(ph) + 1) ? 'open' : ''}>
      <summary><span class="lt-tarjeta__fecha">${fmt(h.fecha, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        <span class="lt-tarjeta__nombre"><b>${esc(h.nombre)}</b><small>${esc(h.detalle)}</small></span>
        <span class="lt-tarjeta__estado">${pasado ? 'pasado' : d === 0 ? 'hoy' : 'en ' + nd(d)}${venc ? ` · <em>${venc} vencida${venc > 1 ? 's' : ''}</em>` : ''}</span>
        <span class="lt-tarjeta__barra" title="${hechas} de ${ts.length} hechas"><i style="width:${pct}%"></i></span><span class="lt-tarjeta__pct">${hechas}/${ts.length}</span></summary>
      ${lista ? `<ul>${lista}</ul>` : '<p class="vacio">Todo lo previsto para este hito está hecho.</p>'}</details>`;
  };
  const despues = D.tareas.filter((t) => t.fecha > D.hitos[D.hitos.length - 1].fecha && abierta(t));
  $('#linea-hitos').innerHTML = grupos.map(tarjeta).join('') +
    (despues.length ? `<details class="lt-tarjeta"><summary><span class="lt-tarjeta__fecha">Después</span><span class="lt-tarjeta__nombre"><b>Tras la solicitud</b><small>Lo que sigue en marcha</small></span><span class="lt-tarjeta__estado"></span><span></span><span class="lt-tarjeta__pct">${despues.length}</span></summary><ul>${despues.map((t) => `<li data-abrir="${t.id}"><span class="etiqueta">${t.id}</span> <b>${fmt(t.fecha)}</b> · ${esc(t.responsable)} · ${esc(t.titulo)}</li>`).join('')}</ul></details>` : '');
}
function pintarMapa() {
  const ph = proximoHito();
  $('#hitos').innerHTML = D.hitos.map((h) => {
    const d = dias(h.fecha), cls = d < 0 ? 'hito--pasado' : h === ph ? 'hito--proximo' : '';
    return `<div class="hito ${cls}"><b>${esc(h.nombre)}</b><small>${fmt(h.fecha, { day: 'numeric', month: 'short', year: 'numeric' })}</small><small>${esc(h.detalle)}</small>${d >= 0 ? `<span class="dias">en ${nd(d)}</span>` : ''}</div>`;
  }).join('');
  const meses = [...new Set([...D.tareas.map((t) => t.fecha.slice(0, 7)), ...D.hitos.map((h) => h.fecha.slice(0, 7))])].sort();
  $('#mapa').innerHTML = meses.map((m) => {
    const nombre = new Date(m + '-01T00:00:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    const hs = D.hitos.filter((h) => h.fecha.startsWith(m)).map((h) => `<div class="mes__hito">◆ ${fmt(h.fecha)} · ${esc(h.nombre)}</div>`).join('');
    const ts = D.tareas.filter((t) => t.fecha.startsWith(m)).sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map((t) => `<div class="mes__tarea mes__tarea--${vencida(t) ? 'vencida' : estadoDe(t)}" data-abrir="${t.id}"><b>${t.id} · ${fmt(t.fecha)} · ${esc(t.responsable)}</b>${esc(t.titulo)}</div>`).join('');
    return `<div class="mes"><h3>${nombre}</h3>${hs}${ts}</div>`;
  }).join('');
}

/* ---------- Por subprincipio ---------- */
function pintarLealtad() {
  const porBloque = {};
  D.tareas.forEach((t) => (t.lealtad || '').split(/\s*·\s*/).forEach((c) => {
    const m = c.match(/^(\d)([A-Z])$/); const k = m ? m[1] : 'otros';
    (porBloque[k] ||= new Map()).set(t.id, t);
  }));
  const claves = Object.keys(porBloque).sort();
  $('#lista-lealtad').innerHTML = claves.map((k) => {
    const ts = [...porBloque[k].values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
    const h = ts.filter((t) => !abierta(t)).length, pct = Math.round((h / ts.length) * 100);
    const nombre = k === 'otros' ? 'Requisitos de acceso y estrategia' : `Bloque ${k} · ${D.bloques[k] || ''}`;
    return `<section class="bloque grupo"><h2>${esc(nombre)} <div class="barra"><i style="width:${pct}%"></i></div><small>${h}/${ts.length}</small></h2>${ts.map((t) => filaTarea(t)).join('')}</section>`;
  }).join('');
}

/* ---------- Checklist ---------- */
function pintarChecklist() {
  const r = $('#c-resp');
  if (!r.options.length) {
    r.add(new Option('Todos', '')); r.add(new Option('Solo lo mío', '__yo'));
    PERSONAS.forEach((p) => r.add(new Option(p, p)));
    D.areas.forEach((a) => $('#c-area').add(new Option(a.nombre, a.id)));
  }
  const quien = r.value === '__yo' ? yo : r.value, area = $('#c-area').value;
  const ts = D.tareas.filter((t) => (!quien || esDe(t, quien)) && (!area || t.area === area));
  const porFecha = (a, b) => a.fecha.localeCompare(b.fecha);
  const abiertas = ts.filter(abierta).sort(porFecha);
  const hechas = ts.filter((t) => !abierta(t)).sort((a, b) => porFecha(b, a));
  const fila = (t) => {
    const hecha = !abierta(t), d = dias(t.fecha);
    const cuando = hecha ? '' : d < 0 ? `<span class="ck__venc">vencida hace ${nd(-d)}</span>` : d <= 7 ? `<span class="ck__pronto">${d === 0 ? 'hoy' : 'en ' + nd(d)}</span>` : '';
    return `<li class="ck${hecha ? ' ck--hecha' : ''}${estadoDe(t) === 'en_curso' ? ' ck--curso' : ''}">
      <button type="button" class="ck__caja" data-check="${t.id}" aria-label="${hecha ? 'Reabrir' : 'Marcar como hecha'}: ${esc(t.titulo)}">${hecha ? '✓' : ''}</button>
      <button type="button" class="ck__texto" data-abrir="${t.id}">${esc(t.titulo)}</button>
      <span class="ck__meta"><span class="ck__resp">${esc(t.responsable)}</span><span class="ck__fecha">${fmt(t.fecha)}</span>${cuando}</span>
    </li>`;
  };
  const pct = ts.length ? Math.round((hechas.length / ts.length) * 100) : 0;
  $('#checklist').innerHTML = `
    <p class="ck__resumen"><b>${hechas.length}</b> de ${ts.length} hechas · ${pct}%<span class="barra"><i style="width:${pct}%"></i></span></p>
    <h3 class="ck__titulo">Pendiente (${abiertas.length})</h3>
    <ul class="cklista">${abiertas.map(fila).join('') || '<li class="vacio">Nada pendiente. 🎉</li>'}</ul>
    ${$('#c-hechas').checked ? `<h3 class="ck__titulo">Hecho (${hechas.length})</h3><ul class="cklista">${hechas.map(fila).join('')}</ul>` : ''}`;
}
['#c-resp', '#c-area', '#c-hechas'].forEach((s) => $(s).addEventListener('change', pintarChecklist));

/* ---------- Ficha de tarea ---------- */
let abiertaId = null;
document.addEventListener('click', (e) => {
  const ht = e.target.closest('[data-hito]');
  if (ht) { const c = $('#hito-' + ht.dataset.hito); c.open = true; c.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  const a = e.target.closest('[data-abrir]'); if (a) return abrirFicha(a.dataset.abrir);
  const c = e.target.closest('[data-check]'); if (c) {
    const t = tarea(c.dataset.check);
    return abrirFicha(t.id, abierta(t) ? 'hecho' : 'en_curso');
  }
});
function abrirFicha(id, estadoPropuesto) {
  const t = tarea(id), s = D.estados[id]; abiertaId = id;
  $('#ficha-id').textContent = `${t.id} · ${D.areas.find((a) => a.id === t.area)?.nombre || ''}`;
  $('#ficha-titulo').textContent = t.titulo;
  modoEdicion(false);
  const carpeta = D.carpetas[t.carpeta];
  const deps = (t.depende || []).map(tarea).filter(Boolean), deps2 = dependientes(t);
  const fila = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : '';
  $('#ficha-datos').innerHTML = fila('Responsable', `<b>${esc(t.responsable)}</b>`) + fila('Apoyo', esc(t.apoyo)) + fila('Fecha límite', fmt(t.fecha, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))
    + fila('Entregable', esc(t.entregable)) + fila('Lealtad', esc(t.lealtad)) + fila('Nota del plan', esc(t.nota))
    + fila('Documentación', carpeta ? `<a href="${carpeta.url}" target="_blank" rel="noopener">📁 ${esc(carpeta.nombre)}</a>` : '')
    + fila('Depende de', deps.map((x) => `${x.id} (${NOMBRE_ESTADO[estadoDe(x)]})`).join(', '))
    + fila('Desbloquea', deps2.map((x) => x.id).join(', '))
    + fila('Prueba', s?.evidencia ? (esUrl(s.evidencia) ? `<a href="${esc(s.evidencia)}" target="_blank" rel="noopener">${esc(s.evidencia)}</a>` : esc(s.evidencia)) : '');
  $('#ficha-estado').value = estadoPropuesto || estadoDe(t);
  $('#ficha-evidencia').value = s?.evidencia || '';
  $('#ficha-nota').value = '';
  $('#ficha-error').textContent = '';
  pintarHistorial(s);
  actualizarObligatorio();
  $('#ficha').showModal();
  if (estadoPropuesto === 'hecho') $('#ficha-evidencia').focus();
}
const NOMBRE_CAMPO = { titulo: 'descripción', responsable: 'responsable', apoyo: 'apoyo', fecha: 'fecha', entregable: 'entregable', nota: 'nota del plan' };
function pintarHistorial(s) {
  $('#ficha-historial').innerHTML = (s?.historial || []).slice().reverse().map((h) => h.tipo === 'edicion'
    ? `<li>${fmtHora(h.fecha)} · <b>${esc(h.por)}</b> corrigió ${h.cambios.map((c) => `<span class="cambio">${NOMBRE_CAMPO[c.campo] || esc(c.campo)}: «${esc(c.antes)}» → «${esc(c.despues)}»</span>`).join('; ')}</li>`
    : `<li>${fmtHora(h.fecha)} · <b>${esc(h.por)}</b>: ${NOMBRE_ESTADO[h.estado]}${h.nota ? ` — «${esc(h.nota)}»` : ''}</li>`).join('') || '<li>Sin cambios todavía.</li>';
}
function modoEdicion(on) {
  $('#ficha-edicion').hidden = !on; $('#ficha-actualizar').hidden = on; $('#ficha-editar').hidden = on; $('#ed-error').textContent = '';
  if (!on) return;
  const t = tarea(abiertaId);
  $('#ed-responsable').innerHTML = [...PERSONAS, 'Todos'].map((p) => `<option${p === t.responsable ? ' selected' : ''}>${esc(p)}</option>`).join('');
  for (const k of ['titulo', 'fecha', 'apoyo', 'entregable', 'nota']) $('#ed-' + k).value = t[k] || '';
  $('#ed-titulo').focus();
}
$('#ficha-editar').addEventListener('click', () => modoEdicion(true));
$('#ed-cancelar').addEventListener('click', () => modoEdicion(false));
$('#ed-guardar').addEventListener('click', async () => {
  const campos = Object.fromEntries(['titulo', 'responsable', 'fecha', 'apoyo', 'entregable', 'nota'].map((k) => [k, $('#ed-' + k).value.trim()]));
  if (campos.titulo.length < 5) { $('#ed-error').textContent = 'La descripción es demasiado corta.'; return; }
  if (!campos.fecha) { $('#ed-error').textContent = 'Pon una fecha límite.'; return; }
  $('#ed-guardar').disabled = true;
  try {
    const r = await api('editar', { method: 'POST', body: JSON.stringify({ id: abiertaId, por: yo, campos }) });
    D.estados[abiertaId] = r.estado;
    if (r.tarea) D.tareas = D.tareas.map((t) => (t.id === abiertaId ? r.tarea : t));
    pintarTodo(); abrirFicha(abiertaId); avisar(`${abiertaId} corregida`);
  } catch (err) {
    if (err.status === 401) return mostrarAcceso('El código ha cambiado: vuelve a entrar.');
    $('#ed-error').textContent = err.message;
  } finally { $('#ed-guardar').disabled = false; }
});
function actualizarObligatorio() { $('#ev-obl').hidden = $('#ficha-estado').value !== 'hecho'; }
$('#ficha-estado').addEventListener('change', actualizarObligatorio);
$('#ficha-guardar').addEventListener('click', async (e) => {
  e.preventDefault();
  const cuerpo = { id: abiertaId, por: yo, estado: $('#ficha-estado').value, evidencia: $('#ficha-evidencia').value.trim(), nota: $('#ficha-nota').value.trim() };
  if (cuerpo.estado === 'hecho' && cuerpo.evidencia.length < 4) { $('#ficha-error').textContent = 'Para marcarla como hecha, pega el enlace a la prueba (o indica dónde está archivada).'; return; }
  $('#ficha-guardar').disabled = true;
  try {
    const r = await api('tarea', { method: 'POST', body: JSON.stringify(cuerpo) });
    D.estados[abiertaId] = r.estado;
    $('#ficha').close(); pintarTodo(); avisar(`${abiertaId} guardada`);
  } catch (err) {
    if (err.status === 401) return mostrarAcceso('El código ha cambiado: vuelve a entrar.');
    $('#ficha-error').textContent = err.message;
  } finally { $('#ficha-guardar').disabled = false; }
});
function avisar(txt) { const a = $('#aviso'); a.textContent = txt; a.hidden = false; clearTimeout(avisar.t); avisar.t = setTimeout(() => (a.hidden = true), 2500); }

/* ---------- Asistente (por reglas) ---------- */
function puntuar(t) {
  const d = dias(t.fecha), razones = []; let p = 0;
  if (d < 0) { p += 100 + Math.min(-d, 30) * 2; razones.push(`vencida hace ${nd(-d)}`); }
  else if (d <= 3) { p += 80 - d * 5; razones.push(d === 0 ? 'vence hoy' : `vence en ${nd(d)}`); }
  else if (d <= 14) { p += 50 - d * 2; razones.push(`vence en ${d} días`); }
  else p += Math.max(0, 20 - d / 7);
  const ds = dependientes(t).filter(abierta);
  if (ds.length) { p += ds.length * 12; razones.push(`desbloquea ${ds.length} tarea${ds.length > 1 ? 's' : ''} (${ds.map((x) => x.id).join(', ')})`); }
  const h = hitoDe(t), ph = proximoHito();
  if (h && ph && h === ph) { p += 25; razones.push(`es para el próximo hito: ${h.nombre}`); }
  if (bloqueadaPor(t).length) { p -= 40; razones.push(`espera a ${bloqueadaPor(t).map((x) => x.id).join(', ')}`); }
  if (estadoDe(t) === 'en_curso') { p += 5; razones.push('ya está en curso'); }
  return { t, p, razones };
}
function responder(q) {
  const s = q.toLowerCase();
  const persona = PERSONAS.find((p) => s.includes(p.toLowerCase())) || (/\b(m[ií]o|mis|me toca|tengo|yo)\b/.test(s) ? yo : null);
  let ts = D.tareas.filter(abierta), titulo = 'Prioridades';
  if (persona) { ts = ts.filter((t) => esDe(t, persona)); titulo = `Prioridades de ${persona}`; }
  if (/semana/.test(s)) { ts = ts.filter((t) => dias(t.fecha) <= 7); titulo += ' (hasta dentro de 7 días, incluidas vencidas)'; }
  else if (/\bmes\b/.test(s)) { ts = ts.filter((t) => dias(t.fecha) <= 31); titulo += ' (próximos 30 días)'; }
  else if (/hoy|ahora|urgente/.test(s)) { ts = ts.filter((t) => dias(t.fecha) <= 7); titulo = (persona ? `Lo urgente de ${persona}` : 'Lo urgente') + ' (vence en 7 días o ya vencido)'; }
  if (/hito/.test(s)) { const h = proximoHito(); ts = ts.filter((t) => t.fecha <= h.fecha); titulo = `Lo que falta antes de «${h.nombre}» (${fmt(h.fecha)}, en ${nd(dias(h.fecha))})`; }
  if (/colgad|olvid|retras|venc/.test(s)) {
    const g = colgadas(); const ids = new Set([...g.vencidas, ...g.bloqueadas, ...g.sinEmpezar, ...g.sinDueno].map((t) => t.id));
    ts = ts.filter((t) => ids.has(t.id)); titulo = 'Lo que está colgado';
  }
  let lista = ts.map(puntuar).sort((a, b) => b.p - a.p);
  if (/bloque|depend/.test(s)) { lista = ts.map((t) => ({ t, n: dependientes(t).filter(abierta).length })).filter((x) => x.n).sort((a, b) => b.n - a.n).map(({ t, n }) => ({ t, razones: [`${n} tarea${n > 1 ? 's' : ''} esperan a esta: ${dependientes(t).filter(abierta).map((x) => x.id).join(', ')}`] })); titulo = 'Las tareas que más cosas bloquean'; }
  if (!lista.length) return `<b>${esc(titulo)}</b><p>No hay nada abierto que encaje con la pregunta. 👌</p>`;
  const top = lista.slice(0, 7);
  return `<b>${esc(titulo)}</b><ol>${top.map(({ t, razones }) => `<li><a href="#" data-abrir="${t.id}">${t.id}</a> ${esc(t.titulo)} <span class="porque">${esc(t.responsable)} · ${fmt(t.fecha)} · ${esc(razones.join(' · ') || 'sin urgencia')}</span></li>`).join('')}</ol>${lista.length > 7 ? `<p>…y ${lista.length - 7} más.</p>` : ''}`;
}
function preguntar(q) {
  if (!q.trim()) return;
  const chat = $('#chat');
  chat.insertAdjacentHTML('beforeend', `<div class="burbuja burbuja--yo">${esc(q)}</div><div class="burbuja burbuja--asistente">${responder(q)}</div>`);
  chat.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
$('#form-chat').addEventListener('submit', (e) => { e.preventDefault(); preguntar($('#pregunta').value); $('#pregunta').value = ''; });
$$('#sugerencias button').forEach((b) => b.addEventListener('click', () => preguntar(b.dataset.q)));

/* ---------- Texto para WhatsApp ---------- */
$('#b-whatsapp').addEventListener('click', async () => {
  const resp = $('#f-resp').value && $('#f-resp').value !== '__todos' ? $('#f-resp').value : (soloMio ? yo : '');
  const ab = D.tareas.filter((t) => abierta(t) && (!resp || esDe(t, resp))).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const semana = ab.filter((t) => dias(t.fecha) <= 14);
  const hechas = D.tareas.filter((t) => !abierta(t) && D.estados[t.id] && Date.now() - new Date(D.estados[t.id].fecha) < 7 * DIA);
  const h = proximoHito();
  const linea = (t) => `• ${vencida(t) ? '🔴' : dias(t.fecha) <= 3 ? '🟠' : '⚪'} ${t.titulo} — *${t.responsable}* (${fmt(t.fecha)})`;
  const txt = [
    `*Plan Lealtad · ${resp ? resp : 'Junta'}* (${new Date().toLocaleDateString('es-ES')})`,
    h ? `Próximo hito: *${h.nombre}* el ${fmt(h.fecha)} (en ${nd(dias(h.fecha))})` : '',
    '', hechas.length ? `✅ *Hechas esta semana (${hechas.length})*\n` + hechas.map((t) => `• ${t.titulo}`).join('\n') : '',
    '', `📌 *Próximas 2 semanas (${semana.length})*`, ...semana.map(linea),
    '', `Total abiertas: ${ab.length}. Detalle y para marcar: ${location.origin}`,
  ].filter((x, i, a) => !(x === '' && a[i - 1] === '')).join('\n');
  try { await navigator.clipboard.writeText(txt); avisar('Texto copiado: pégalo en WhatsApp'); }
  catch { prompt('Copia este texto:', txt); }
});

/* ---------- Informe para la Junta ---------- */
function pintarInforme() {
  const fecha = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  const total = D.tareas.length, hechas = D.tareas.filter((t) => !abierta(t)).length;
  const fila = (t) => { const s = D.estados[t.id]; return `<tr><td>${t.id}</td><td>${esc(t.titulo)}</td><td>${esc(t.responsable)}</td><td>${fmt(t.fecha, { day: '2-digit', month: '2-digit', year: '2-digit' })}</td><td>${NOMBRE_ESTADO[estadoDe(t)]}${vencida(t) ? ' (vencida)' : ''}</td><td>${s?.evidencia ? esc(s.evidencia) : ''}</td></tr>`; };
  $('#informe').innerHTML = `<div class="informe">
    <h2>Estado del plan de acción Fundación Lealtad</h2>
    <p>Asociación Holystic Fisioterapia Pro África · Anexo para la Junta Directiva · ${fecha}<br>
    <b>${hechas} de ${total} tareas hechas (${Math.round((hechas / total) * 100)} %)</b> · ${D.tareas.filter(vencida).length} vencidas · próximo hito: ${proximoHito() ? `${esc(proximoHito().nombre)} (${fmt(proximoHito().fecha)})` : '—'}</p>
    ${D.areas.map((a) => `<h3>${esc(a.nombre)}</h3><table><thead><tr><th>Id</th><th>Tarea</th><th>Responsable</th><th>Fecha</th><th>Estado</th><th>Prueba</th></tr></thead><tbody>${D.tareas.filter((t) => t.area === a.id).sort((x, y) => x.fecha.localeCompare(y.fecha)).map(fila).join('')}</tbody></table>`).join('')}
  </div>`;
}
$('#b-imprimir').addEventListener('click', () => window.print());
$('#b-csv').addEventListener('click', () => {
  const c = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const filas = [['Id', 'Área', 'Tarea', 'Responsable', 'Apoyo', 'Fecha', 'Estado', 'Prueba', 'Última nota', 'Actualizado por', 'Actualizado el', 'Lealtad']];
  D.tareas.forEach((t) => { const s = D.estados[t.id] || {}; filas.push([t.id, D.areas.find((a) => a.id === t.area)?.nombre, t.titulo, t.responsable, t.apoyo, t.fecha, NOMBRE_ESTADO[estadoDe(t)], s.evidencia, s.nota, s.por, s.fecha, t.lealtad]); });
  const blob = new Blob(['﻿' + filas.map((f) => f.map(c).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `plan-lealtad-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
});

/* ---------- Arranque ---------- */
(async () => {
  if (!codigo || !yo) return mostrarAcceso();
  try { await cargar(); entrar(); verVista(location.hash.slice(1) || 'checklist'); }
  catch (err) { mostrarAcceso(err.status === 401 ? 'Vuelve a introducir el código.' : 'No se pudo cargar: ' + err.message); }
})();
setInterval(() => { if (!document.hidden && codigo && !$('#ficha').open) cargar().catch(() => {}); }, 60000);

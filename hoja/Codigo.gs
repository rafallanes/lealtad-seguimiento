/**
 * Puente entre la hoja «01 Plan de acción (por áreas)» y el panel de seguimiento.
 *
 * La hoja manda: el panel lee de aquí las tareas y escribe aquí los cambios.
 * Instalación (una vez): Extensiones › Apps Script › pegar este código › cambiar CLAVE ›
 * Implementar › Nueva implementación › Aplicación web › Ejecutar como: yo ·
 * Quién tiene acceso: cualquier usuario › Implementar › copiar la URL en Netlify (HOJA_URL).
 */
const CLAVE = 'CAMBIA-ESTO-POR-UNA-CLAVE-LARGA'; // la misma que HOJA_CLAVE en Netlify
const PESTANA = 'Plan de acción';

const COLUMNAS = ['Nº', 'Tarea', 'Responsable', 'Apoyo', 'Fecha', 'Estado', 'Entregable', 'Lealtad', 'Notas',
  'Prueba', 'Último comentario', 'Actualizado por', 'Actualizado', 'Carpeta', 'Depende de'];
const CAMPO = { id: 'Nº', titulo: 'Tarea', responsable: 'Responsable', apoyo: 'Apoyo', fecha: 'Fecha', estado: 'Estado',
  entregable: 'Entregable', lealtad: 'Lealtad', nota: 'Notas', prueba: 'Prueba', comentario: 'Último comentario',
  por: 'Actualizado por', actualizado: 'Actualizado', carpeta: 'Carpeta', depende: 'Depende de' };
const ESTADO_HOJA = { pendiente: 'Pendiente', en_curso: 'En curso', bloqueado: 'Bloqueada', hecho: 'Hecho' };
const COLOR = { rojo: '#B80D19', tierra: '#2B1F1A', barro: '#6B5850', lino: '#EADFD0', arena: '#F7F1E8',
  verde: '#E3F1E8', ambar: '#FDF0DC', rojoClaro: '#FBE4E5' };

/* ------------------------------------------------------------------ Web */
function doGet(e) {
  if (!claveValida(e && e.parameter && e.parameter.clave)) return salida({ error: 'Clave incorrecta' });
  return salida(leer());
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (x) { return salida({ error: 'Petición mal formada' }); }
  if (!claveValida(b.clave)) return salida({ error: 'Clave incorrecta' });
  const cerrojo = LockService.getScriptLock();
  if (!cerrojo.tryLock(20000)) return salida({ error: 'La hoja está ocupada, inténtalo de nuevo' });
  try {
    if (b.accion === 'actualizar') return salida(actualizar(b.id, b.campos || {}, b.por));
    if (b.accion === 'reconstruir') return salida(reconstruir(b));
    return salida({ error: 'Acción desconocida' });
  } catch (x) {
    return salida({ error: String(x && x.message || x) });
  } finally {
    cerrojo.releaseLock();
  }
}

function claveValida(c) { return CLAVE.length >= 16 && CLAVE.indexOf('CAMBIA-ESTO') !== 0 && c === CLAVE; }
function salida(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }

/* ------------------------------------------------------------------ Lectura */
function hoja_() {
  const h = SpreadsheetApp.getActive().getSheetByName(PESTANA);
  if (!h) throw new Error('No encuentro la pestaña «' + PESTANA + '»');
  return h;
}

// Devuelve { fila (1-based) de la cabecera, mapa nombre→columna (0-based) }
function cabecera_(valores) {
  for (let i = 0; i < valores.length; i++) {
    if (String(valores[i][0]).trim() === 'Nº') {
      const mapa = {};
      valores[i].forEach(function (v, j) { const n = String(v).trim(); if (n) mapa[n] = j; });
      return { fila: i + 1, mapa: mapa };
    }
  }
  return null;
}

function fechaIso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const s = String(v || '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  m = s.match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : '';
}

function estadoPanel_(v) {
  const s = String(v || '').trim().toLowerCase();
  if (s.indexOf('hech') === 0 || s === 'no aplica') return 'hecho';
  if (s.indexOf('curso') >= 0) return 'en_curso';
  if (s.indexOf('bloque') === 0) return 'bloqueado';
  return 'pendiente';
}

function leer() {
  const h = hoja_();
  const valores = h.getDataRange().getValues();
  const cab = cabecera_(valores);
  if (!cab) throw new Error('No encuentro la fila de cabecera (celda «Nº» en la columna A)');
  const c = function (fila, campo) { const j = cab.mapa[CAMPO[campo]]; return j === undefined ? '' : fila[j]; };
  const tareas = [];
  for (let i = cab.fila; i < valores.length; i++) {
    const f = valores[i], id = String(f[0]).trim();
    if (!/^[A-Z]\d+$/.test(id)) continue;
    const act = c(f, 'actualizado');
    tareas.push({
      id: id,
      titulo: String(c(f, 'titulo')).trim(),
      responsable: String(c(f, 'responsable')).trim(),
      apoyo: String(c(f, 'apoyo')).trim(),
      fecha: fechaIso_(c(f, 'fecha')),
      estado: estadoPanel_(c(f, 'estado')),
      entregable: String(c(f, 'entregable')).trim(),
      lealtad: String(c(f, 'lealtad')).trim(),
      nota: String(c(f, 'nota')).trim(),
      prueba: String(c(f, 'prueba')).trim(),
      comentario: String(c(f, 'comentario')).trim(),
      por: String(c(f, 'por')).trim(),
      actualizado: act instanceof Date ? act.toISOString() : String(act || ''),
      carpeta: String(c(f, 'carpeta')).trim(),
      depende: String(c(f, 'depende')).split(/[,;·\s]+/).filter(function (x) { return /^[A-Z]\d+$/.test(x); }),
    });
  }
  const hitos = [];
  const ph = SpreadsheetApp.getActive().getSheetByName('Hitos');
  if (ph) {
    ph.getDataRange().getValues().slice(1).forEach(function (f) {
      const fecha = fechaIso_(f[0]);
      if (fecha && f[1]) hitos.push({ fecha: fecha, nombre: String(f[1]).trim(), detalle: String(f[2] || '').trim() });
    });
  }
  return { migrada: cab.mapa['Prueba'] !== undefined, tareas: tareas, hitos: hitos, leido: new Date().toISOString() };
}

/* ------------------------------------------------------------------ Escritura de una tarea */
function actualizar(id, campos, por) {
  const h = hoja_();
  const valores = h.getDataRange().getValues();
  const cab = cabecera_(valores);
  if (!cab || cab.mapa['Prueba'] === undefined) throw new Error('La hoja aún no está unificada con el panel');
  let fila = -1;
  for (let i = cab.fila; i < valores.length; i++) if (String(valores[i][0]).trim() === id) { fila = i + 1; break; }
  if (fila < 0) throw new Error('No encuentro la tarea ' + id + ' en la hoja');
  const poner = function (campo, valor) {
    const j = cab.mapa[CAMPO[campo]];
    if (j !== undefined) h.getRange(fila, j + 1).setValue(valor);
  };
  Object.keys(campos).forEach(function (k) {
    if (!CAMPO[k] || k === 'id' || k === 'por' || k === 'actualizado') return;
    let v = campos[k];
    if (k === 'estado') v = ESTADO_HOJA[v] || 'Pendiente';
    else if (k === 'fecha') v = aFecha_(v);
    else if (k === 'depende') v = [].concat(v || []).join(', ');
    else v = String(v == null ? '' : v);
    poner(k, v);
  });
  poner('por', String(por || ''));
  poner('actualizado', new Date());
  return { ok: true };
}

function aFecha_(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : '';
}

/* ------------------------------------------------------------------ Reconstrucción completa (unificación) */
// b = { tareas: [...ordenadas], areas: [{id, nombre, descripcion}], personas: [...], hitos: [...] }
function reconstruir(b) {
  const h = hoja_();
  const valores = h.getDataRange().getValues();
  const cab = cabecera_(valores);
  const filaCab = cab ? cab.fila : 6;

  // Se borra todo desde la cabecera hacia abajo; el título de arriba se conserva
  const resto = h.getMaxRows() - filaCab + 1;
  const rango = h.getRange(filaCab, 1, resto, Math.max(h.getMaxColumns(), COLUMNAS.length));
  rango.clear();
  rango.clearDataValidations();
  h.setConditionalFormatRules([]);
  if (h.getMaxColumns() < COLUMNAS.length) h.insertColumnsAfter(h.getMaxColumns(), COLUMNAS.length - h.getMaxColumns());

  const filas = [COLUMNAS.slice()];
  const tipo = ['cabecera'];
  (b.areas || []).forEach(function (a) {
    const ts = (b.tareas || []).filter(function (t) { return t.area === a.id; });
    if (!ts.length) return;
    const sec = new Array(COLUMNAS.length).fill('');
    sec[0] = String(a.nombre).toUpperCase(); sec[2] = a.descripcion || '';
    filas.push(sec); tipo.push('seccion');
    ts.forEach(function (t) {
      filas.push([t.id, t.titulo || '', t.responsable || '', t.apoyo || '', aFecha_(t.fecha), ESTADO_HOJA[t.estado] || 'Pendiente',
        t.entregable || '', t.lealtad || '', t.nota || '', t.prueba || '', t.comentario || '', t.por || '',
        t.actualizado ? new Date(t.actualizado) : '', t.carpeta || '', (t.depende || []).join(', ')]);
      tipo.push('tarea');
    });
  });
  const pie = new Array(COLUMNAS.length).fill('');
  filas.push(pie.slice()); tipo.push('vacia');
  pie[0] = 'Asociación Holystic Fisioterapia Pro África · NIF G86028990 · Declarada de Utilidad Pública';
  filas.push(pie); tipo.push('pie');

  if (h.getMaxRows() < filaCab + filas.length) h.insertRowsAfter(h.getMaxRows(), filaCab + filas.length - h.getMaxRows());
  h.getRange(filaCab, 1, filas.length, COLUMNAS.length).setValues(filas);

  // Formato
  const n = COLUMNAS.length;
  h.getRange(filaCab, 1, 1, n).setFontWeight('bold').setFontColor('#FFFFFF').setBackground(COLOR.rojo).setVerticalAlignment('middle');
  tipo.forEach(function (tp, i) {
    const r = h.getRange(filaCab + i, 1, 1, n);
    if (tp === 'seccion') r.setFontWeight('bold').setBackground(COLOR.arena).setFontColor(COLOR.tierra);
    if (tp === 'pie') r.setFontColor(COLOR.barro).setFontSize(9);
  });
  const primera = filaCab + 1, total = filas.length - 1;
  h.getRange(primera, 5, total, 1).setNumberFormat('dd/mm/yyyy');
  h.getRange(primera, 13, total, 1).setNumberFormat('dd/mm/yyyy hh:mm');
  h.getRange(primera, 1, total, n).setVerticalAlignment('top').setWrap(true);
  h.setFrozenRows(filaCab);
  [70, 380, 110, 150, 95, 95, 220, 110, 240, 220, 240, 110, 120, 100, 100].forEach(function (w, i) { h.setColumnWidth(i + 1, w); });

  const filasTarea = [];
  tipo.forEach(function (tp, i) { if (tp === 'tarea') filasTarea.push(filaCab + i); });
  if (filasTarea.length) {
    const validacion = SpreadsheetApp.newDataValidation().requireValueInList(['Pendiente', 'En curso', 'Bloqueada', 'Hecho'], true).setAllowInvalid(false).build();
    filasTarea.forEach(function (f) { h.getRange(f, 6).setDataValidation(validacion); });
  }
  const zona = h.getRange(primera, 1, total, n);
  const estado = h.getRange(primera, 6, total, 1);
  const reglas = [
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=AND($A' + primera + '<>"",$E' + primera + '<>"",$E' + primera + '<TODAY(),$F' + primera + '<>"Hecho")')
      .setFontColor(COLOR.rojo).setBold(true).setRanges([zona]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Hecho').setBackground(COLOR.verde).setRanges([estado]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('En curso').setBackground(COLOR.ambar).setRanges([estado]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Bloqueada').setBackground(COLOR.rojoClaro).setRanges([estado]).build(),
  ];
  h.setConditionalFormatRules(reglas);

  porPersona_(b.personas || [], primera, filaCab + filas.length - 1);
  if (b.hitos && b.hitos.length) hitos_(b.hitos);
  return { ok: true, tareas: filasTarea.length };
}

function porPersona_(personas, desde, hasta) {
  const libro = SpreadsheetApp.getActive();
  const p = libro.getSheetByName('Por persona') || libro.insertSheet('Por persona');
  p.clear();
  const rangoResp = "'" + PESTANA + "'!$C$" + desde + ':$C$' + hasta;
  const rangoEst = "'" + PESTANA + "'!$F$" + desde + ':$F$' + hasta;
  const filas = [['Persona', 'Pendientes', 'En curso', 'Bloqueadas', 'Hechas']];
  personas.concat(['Todos']).forEach(function (nombre, i) {
    const r = i + 2;
    filas.push([nombre,
      '=COUNTIFS(' + rangoResp + ',$A' + r + ',' + rangoEst + ',"Pendiente")',
      '=COUNTIFS(' + rangoResp + ',$A' + r + ',' + rangoEst + ',"En curso")',
      '=COUNTIFS(' + rangoResp + ',$A' + r + ',' + rangoEst + ',"Bloqueada")',
      '=COUNTIFS(' + rangoResp + ',$A' + r + ',' + rangoEst + ',"Hecho")']);
  });
  p.getRange(1, 1, filas.length, 5).setValues(filas);
  p.getRange(1, 1, 1, 5).setFontWeight('bold').setFontColor('#FFFFFF').setBackground(COLOR.rojo);
}

function hitos_(hitos) {
  const libro = SpreadsheetApp.getActive();
  const p = libro.getSheetByName('Hitos') || libro.insertSheet('Hitos');
  p.clear();
  const filas = [['Fecha', 'Hito', 'Qué se cierra']].concat(hitos.map(function (x) { return [aFecha_(x.fecha), x.nombre, x.detalle || '']; }));
  p.getRange(1, 1, filas.length, 3).setValues(filas);
  p.getRange(2, 1, filas.length - 1, 1).setNumberFormat('dd/mm/yyyy');
  p.getRange(1, 1, 1, 3).setFontWeight('bold').setFontColor('#FFFFFF').setBackground(COLOR.rojo);
}

/* Para probar desde el editor: Ejecutar › probarLectura (mira el registro de ejecución). */
function probarLectura() { const d = leer(); Logger.log('Unificada: ' + d.migrada + ' · tareas: ' + d.tareas.length + ' · hitos: ' + d.hitos.length); }

// Hoja de Google simulada para pruebas locales: ejecuta el Apps Script real (hoja/Codigo.gs)
// sobre una cuadrícula en memoria con un SpreadsheetApp mínimo.
// Uso: import { crearHojaSimulada } from './hoja-simulada.mjs'; const { puente, libro } = crearHojaSimulada();
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const CLAVE_PRUEBA = 'clave-de-prueba-larga-123';

// Cualquier llamada de formato devuelve el propio objeto (encadenable) y no hace nada
const formatoNulo = (base) => new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => formatoNulo(base)) });

function crearPestana(nombre, filas = []) {
  const g = filas.map((f) => [...f]);
  const p = {
    nombre, g,
    getMaxRows: () => Math.max(g.length, 1000),
    getMaxColumns: () => Math.max(26, ...g.map((f) => f.length)),
    getDataRange() {
      const nf = g.reduce((m, f, i) => (f.some((v) => v !== '' && v != null) ? i + 1 : m), 0);
      const nc = g.reduce((m, f) => Math.max(m, f.reduce((mm, v, j) => (v !== '' && v != null ? j + 1 : mm), 0)), 0);
      return { getValues: () => Array.from({ length: nf }, (_, i) => Array.from({ length: nc }, (_, j) => g[i]?.[j] ?? '')) };
    },
    getRange(r, c, nr = 1, nc = 1) {
      const fijar = (i, j, v) => { while (g.length < i) g.push([]); const f = g[i - 1]; while (f.length < j) f.push(''); f[j - 1] = v; };
      return formatoNulo({
        setValue(v) { fijar(r, c, v); return this; },
        setValues(vs) { vs.forEach((f, i) => f.forEach((v, j) => fijar(r + i, c + j, v))); return this; },
        clear() { for (let i = r; i < r + nr && i <= g.length; i++) for (let j = c; j < c + nc; j++) if (g[i - 1]) g[i - 1][j - 1] = ''; return this; },
      });
    },
    clear() { g.length = 0; return p; },
  };
  return formatoNulo(p);
}

export function crearHojaSimulada(pestanas) {
  const libro = new Map(Object.entries(pestanas).map(([n, f]) => [n, crearPestana(n, f)]));
  const activo = formatoNulo({
    getSheetByName: (n) => libro.get(n) || null,
    insertSheet: (n) => { const p = crearPestana(n); libro.set(n, p); return p; },
  });
  const ctx = {
    SpreadsheetApp: formatoNulo({ getActive: () => activo, newDataValidation: () => formatoNulo({}), newConditionalFormatRule: () => formatoNulo({}) }),
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType() { return this; }, t }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { formatDate: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` },
    Session: { getScriptTimeZone: () => 'Europe/Madrid' },
    Logger: { log: console.log },
  };
  vm.createContext(ctx);
  const codigo = readFileSync(new URL('../hoja/Codigo.gs', import.meta.url), 'utf8').replace(/const CLAVE = '[^']*'/, `const CLAVE = '${CLAVE_PRUEBA}'`);
  // Las Date del script deben ser las de Node para que instanceof funcione al leer lo escrito desde aquí
  ctx.Date = Date;
  vm.runInContext(codigo + '\n;globalThis.__api = { doGet, doPost };', ctx);
  const caida = { activa: false };
  const puente = {
    async leer() {
      if (caida.activa) throw new Error('fetch failed');
      return JSON.parse(ctx.__api.doGet({ parameter: { clave: CLAVE_PRUEBA } }).t);
    },
    async escribir(cuerpo) {
      if (caida.activa) throw new Error('fetch failed');
      return JSON.parse(ctx.__api.doPost({ postData: { contents: JSON.stringify({ ...cuerpo, clave: CLAVE_PRUEBA }) } }).t);
    },
  };
  return { puente, libro, caida, ctx };
}

// Una hoja como la actual (antes de unificar): título arriba, cabecera en la fila 6, columnas A–I
export function hojaComoLaActual() {
  const vacia = Array(9).fill('');
  return {
    'Plan de acción': [
      ['PLAN DE ACCIÓN FUNDACIÓN LEALTAD', ...vacia.slice(1)], [...vacia], [...vacia], [...vacia], [...vacia],
      ['Nº', 'Tarea', 'Responsable', 'Apoyo', 'Fecha', 'Estado', 'Entregable', 'Lealtad', 'Notas'],
      ['GOBIERNO', '', '', '', '', '', '', '', ''],
      ['G1', 'Convocar la Junta', 'Rafa', '', '10/12/2026', 'Hecho', '', '', ''],
      ['G2', 'Texto viejo', 'Pablo', '', '15/12/2026', 'Pendiente', '', '', ''],
      ['C0', 'Algo de comunicación', 'Juan', '', new Date(2026, 10, 30), 'Hecho', '', '', ''],
      ['I0', 'Algo de información', 'Rafa', '', '01/12/2026', 'Hecho', '', '', ''],
      ['A1', 'Cuentas', 'Yolanda', '', '20/12/2026', 'En curso', '', '', ''],
      ['F1', 'Financiación', 'Luis Manuel', '', '20/12/2026', 'En curso', '', '', ''],
      ['X9', 'Tarea que solo está en la hoja', 'Rafa', '', '20/12/2026', 'Hecho', '', '', ''],
    ],
    Hitos: [['Fecha', 'Hito', 'Qué'], ['17/12/2026', 'Junta', '']],
    'Por persona': [['Persona', 'Total'], ['Rafa', 3]],
  };
}

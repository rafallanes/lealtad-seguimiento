// Se ejecuta en cada publicación: si tareas.json tiene un error, la publicación se para
// y la versión anterior sigue en línea.
import { readFileSync, writeFileSync } from 'node:fs';
let d;
try { d = JSON.parse(readFileSync(new URL('../datos/tareas.json', import.meta.url))); }
catch (e) { console.error('ERROR: datos/tareas.json no es un JSON válido:', e.message); process.exit(1); }
const ids = new Set(); const errores = [];
const areas = new Set(d.areas.map((a) => a.id));
for (const t of d.tareas) {
  if (ids.has(t.id)) errores.push(`Id repetido: ${t.id}`);
  ids.add(t.id);
  if (!areas.has(t.area)) errores.push(`${t.id}: área desconocida ${t.area}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.fecha)) errores.push(`${t.id}: fecha con formato incorrecto (AAAA-MM-DD)`);
  if (t.responsable !== 'Todos' && !d.personas.includes(t.responsable)) errores.push(`${t.id}: responsable "${t.responsable}" no está en la lista de personas`);
  if (t.carpeta && !d.carpetas[t.carpeta]) errores.push(`${t.id}: carpeta "${t.carpeta}" no existe`);
}
for (const t of d.tareas) for (const x of t.depende || []) if (!ids.has(x)) errores.push(`${t.id}: depende de ${x}, que no existe`);
if (errores.length) { console.error('ERRORES en datos/tareas.json:\n- ' + errores.join('\n- ')); process.exit(1); }
writeFileSync(new URL('../lib/datos.generado.mjs', import.meta.url), '// Generado automáticamente desde datos/tareas.json. No editar.\nexport default ' + JSON.stringify(d) + ';\n');
console.log(`OK: ${d.tareas.length} tareas`);

# Seguimiento del plan Fundación Lealtad · Holystic ProÁfrica

Web interna para el seguimiento del plan de acción hacia la acreditación de Fundación Lealtad. Uso exclusivo de la Junta Directiva.

**Qué hace**
- Lista de tareas con filtros por responsable, estado y área, y un botón «Solo lo mío».
- Para marcar una tarea como hecha hay que enlazar la prueba: el acta, el documento o la captura.
- Pestaña «Colgadas» con:
  - lo vencido;
  - lo bloqueado;
  - lo que vence en 7 días y sigue sin empezar;
  - lo que no tiene dueño («Todos»).
- Filtro por plazo (7, 15 o 30 días, vencidas o hasta una fecha), que agrupa por Hoy / Esta semana / La semana que viene / mes. Los plazos cortos incluyen siempre lo vencido.
- Mapa con los hitos y las tareas mes a mes.
- Vista por subprincipio de Lealtad.
- Asistente de prioridades. Ordena las tareas por fecha, por próximo hito y por cuántas tareas desbloquea cada una. Entiende preguntas como «¿qué tiene Yolanda este mes?».
- Texto para WhatsApp listo para pegar en el grupo.
- Informe imprimible para la Junta y exportación a CSV.
- Corrección de cada tarea desde la propia web (descripción, responsable, apoyo, fecha, entregable y nota), con el antes y el después en el historial.
- Historial de cambios de cada tarea: quién la tocó y cuándo.

Los datos de las tareas **no** son públicos. Solo los sirve la función `/api` cuando la petición lleva el código de acceso. La web lleva `noindex`.

## Puesta en marcha en Netlify (plan gratuito)

1. Netlify → **Add new site → Import an existing project → GitHub**, y elige este repositorio. No hay que tocar nada más: `netlify.toml` ya lo configura todo.
2. **Site configuration → Environment variables → Add a variable**:
   - nombre: `CODIGO_ACCESO`;
   - valor: un código largo que compartirás con la Junta por privado, no en el grupo.
3. **Deploys → Trigger deploy**.

El estado de las tareas se guarda en Netlify Blobs y sobrevive a los nuevos despliegues. Para cambiar el código, edita la variable y vuelve a desplegar.

## Cómo cambiar las tareas

Para corregir una tarea existente, lo más fácil es hacerlo desde la web: abre la tarea y pulsa «Corregir descripción, responsable o fecha». Lo corregido en la web **prevalece** sobre `datos/tareas.json` en esos campos. Si vuelves a dejar un campo como estaba en el JSON, la corrección se borra.

Para añadir o quitar tareas, área, carpeta, subprincipio o dependencias, hay que tocar el JSON:

El plan está en `datos/tareas.json`. Se puede editar en GitHub con el lápiz. Al guardar, Netlify redespliega solo.

- **Añadir una tarea:** copia una existente y ponle un `id` nuevo (por ejemplo `F8`).
- **Campos de cada tarea:**
  - `responsable`: una de las `personas` o `Todos`;
  - `fecha`: `AAAA-MM-DD`;
  - `carpeta`: una clave de `carpetas`;
  - `depende`: ids de las tareas que tienen que estar hechas antes.
- **Estado:** no lo cambies en el JSON. Se marca desde la web; `estadoInicial` solo se usa mientras nadie la haya tocado.
- **Si el despliegue falla** tras editar, mira el log de Netlify. La comprobación (`tools/comprobar-datos.mjs`) dice qué está mal: id repetido, fecha mal escrita, dependencia inexistente…

Si cambian las personas, actualiza `personas` en el JSON **y** la constante `PERSONAS` en `public/app.js`.

## Enlaces a Drive

Cada tarea enlaza a su carpeta de «Fundación Lealtad 2026». Para que los enlaces funcionen, la carpeta raíz tiene que estar compartida con todos los miembros de la Junta.

## Probar en local

```bash
npm install
```

```bash
npm run local
```

Abre http://localhost:8888 con el código `prueba`. En local, los datos se guardan en memoria y se pierden al parar el servidor.

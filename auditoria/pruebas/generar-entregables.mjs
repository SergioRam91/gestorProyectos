/**
 * Genera MATRIZ_CUMPLIMIENTO.xlsx, CASOS_DE_PRUEBA.xlsx y REGISTRO_DE_DEFECTOS.xlsx
 * exclusivamente a partir de los resultados registrados por las suites (auditoria/evidencias/resultados-*.json).
 * También escribe auditoria/evidencias/consolidado.json para los informes.
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { EVID, ExcelJS, RAIZ } from './lib.mjs';

const SUITES = [
  ['funcional', 'Funcional (módulos A–K)'],
  ['tecnica', 'Cálculos, BD y seguridad'],
  ['rendimiento', 'Rendimiento'],
  ['ui', 'UI/UX y E2E'],
  ['extra', 'Requisitos transversales'],
  ['adversarial', 'Adversarial (2.ª auditoría)'],
];
const SALIDA = join(RAIZ, 'auditoria');

const casos = [];
const defectosBrutos = [];
const fechas = {};
for (const [s, etiqueta] of SUITES) {
  const f = join(EVID, `resultados-${s}.json`);
  if (!existsSync(f)) throw new Error(`Falta ${f}: ejecute la suite antes de generar entregables`);
  const r = JSON.parse(readFileSync(f, 'utf8'));
  fechas[s] = r.fecha;
  for (const c of r.casos) casos.push({ ...c, suite: etiqueta, suiteId: s });
  for (const d of r.defectos) defectosBrutos.push({ ...d, suite: etiqueta, suiteId: s });
}
const errArnes = casos.filter((c) => c.estado === 'ERROR_ARNES');
if (errArnes.length) throw new Error(`Hay errores de arnés sin resolver: ${errArnes.map((c) => c.id).join(', ')}`);

// Defectos detectados por observación directa durante la ejecución (con evidencia en los casos citados)
const manuales = [
  {
    codigo: 'D-M07',
    modulo: 'Cálculos / mensajes',
    titulo: 'Valores fuera de rango se rechazan con el mensaje técnico "numeric field overflow" sin indicar el campo',
    descripcion: 'Cantidades, costos o tipos de cambio que exceden la precisión de la columna llegan a PostgreSQL y vuelven como 422 REGLA_INTEGRIDAD "numeric field overflow" (inglés, sin campo). En la importación, el usuario no sabe qué fila ni qué columna corregir. El rechazo y el rollback son correctos (BD16, BD17).',
    pasos: '1) Línea con cantidad 10^12 o componente con costo 10^15. 2) Guardar.',
    esperado: '422 de validación con el campo y el máximo permitido, en español',
    obtenido: '422 {"codigo":"REGLA_INTEGRIDAD","message":"numeric field overflow"}',
    severidad: 'BAJO',
    prioridad: 'Media',
    impacto: 'El usuario no puede corregir el dato sin ayuda técnica.',
    recomendacion: 'Validar máximos en los esquemas zod compartidos (alineados con NUMERIC(p,s)) y traducir el error residual.',
    casos: 'M07, S09, BD17',
    suite: 'Cálculos, BD y seguridad',
    suiteId: 'tecnica',
  },
  {
    codigo: 'D-UI-VENTA-NUEVA',
    modulo: 'Interfaz y E2E',
    titulo: 'La venta creada con "+" desde el formulario de proyecto se asocia al guardar, pero el selector muestra "Sin venta asociada"',
    descripcion: 'Tras crear una venta con el botón "+", el formulario asigna su id al estado interno antes de que la opción exista en el <select>; la pantalla sigue mostrando "Sin venta asociada" y, al guardar, el proyecto queda asociado a esa venta. Lo que se ve no coincide con lo que se guarda. Ocurre con pocas ventas (E2E-1: 14 ventas) y con más de 200 (sonda: 211 ventas, la opción ni siquiera aparece).',
    pasos: '1) Nuevo proyecto. 2) Botón "+" junto a "Venta o licitación". 3) Crear venta privada. 4) Observar el selector: "Sin venta asociada". 5) Crear proyecto. 6) Abrir el proyecto o consultar la BD: tiene la venta.',
    esperado: 'El selector muestra la venta recién creada como seleccionada',
    obtenido: 'Selector: "Sin venta asociada" (valor vacío) durante 6 s; BD: proyecto asociado a la venta',
    severidad: 'MEDIO',
    prioridad: 'Alta',
    impacto: 'El usuario cree que el proyecto no tiene venta (puede crear ventas duplicadas o asociar otra) mientras se guarda una asociación que no vio.',
    recomendacion: 'Esperar a que la lista de ventas se actualice antes de fijar el valor, o agregar la venta creada a las opciones de forma inmediata; verificar con prueba E2E.',
    casos: 'E2E-1, sonda-venta (salida-sonda-venta.txt, ui/SONDA-venta-selector.png)',
    suite: 'UI/UX y E2E',
    suiteId: 'ui',
  },
  {
    codigo: 'D-V01',
    modulo: 'Ventas',
    titulo: 'Editar el monto referencial de una venta exige reenviar la moneda aunque ya esté registrada',
    descripcion: 'PATCH /ventas/:id con solo montoReferencial responde 422; la validación exige monedaMonto en cada edición parcial.',
    pasos: '1) Venta con monto y moneda. 2) PATCH /ventas/:id {montoReferencial:"..."}.',
    esperado: '200 usando la moneda ya registrada',
    obtenido: 'HTTP 422 (observado al preparar AD08b; el arnés debió enviar monedaMonto)',
    severidad: 'BAJO',
    prioridad: 'Baja',
    impacto: 'Clientes de la API (integraciones) deben conocer y reenviar datos no modificados.',
    recomendacion: 'En edición parcial, validar el par monto/moneda contra el valor persistido.',
    casos: 'AD08b',
    suite: 'Adversarial (2.ª auditoría)',
    suiteId: 'adversarial',
  },
];

const ORDEN = { CRÍTICO: 0, ALTO: 1, MEDIO: 2, BAJO: 3 };
const vistos = new Map();
for (const d of [...defectosBrutos, ...manuales]) if (!vistos.has(d.codigo)) vistos.set(d.codigo, d);
const casosDe = (cod) => casos.filter((c) => (c.defectos ?? []).includes(cod)).map((c) => c.id);
const defectos = [...vistos.values()]
  .sort((a, b) => ORDEN[a.severidad] - ORDEN[b.severidad] || (a.suiteId === 'adversarial') - (b.suiteId === 'adversarial') || a.codigo.localeCompare(b.codigo))
  .map((d, i) => ({ ...d, id: `DEF-${String(i + 1).padStart(3, '0')}`, casos: d.casos ?? casosDe(d.codigo).join(', ') }));
const idPorCodigo = Object.fromEntries(defectos.map((d) => [d.codigo, d.id]));

const observaciones = [
  ['OBS-01', 'Seguridad', 'Cookies sin atributo Secure en el entorno de auditoría (COOKIE_SECURE=false, HTTP local). En producción con HTTPS debe activarse.', 'S04', 'Configuración de despliegue'],
  ['OBS-02', 'Seguridad', 'No se envían cabeceras Content-Security-Policy ni Strict-Transport-Security.', 'S05', 'Agregar CSP y HSTS en el proxy o en Next/Nest'],
  ['OBS-03', 'Base de datos', 'Claves foráneas sin índice de soporte (ver BD14 y INFORME_BASE_DE_DATOS.md).', 'BD14', 'Crear índices en FKs consultadas'],
  ['OBS-04', 'Rendimiento', 'El índice trigram de componentes no es elegido por el planificador con 10.000 componentes (Seq Scan).', 'R03', 'Reevaluar con volumen real; usar ILIKE con prefijo o pg_trgm con operador %'],
  ['OBS-05', 'Rendimiento/Seguridad', 'Detrás del frontend (o en Docker) todas las solicitudes llegan a la API con la IP del proxy: el límite de 600/min y el de autenticación se comparten entre todos los usuarios.', 'AD13', 'Ver defecto de AD13; configurar trust proxy por red y propagar la IP real'],
  ['OBS-06', 'Funcionalidad incompleta', 'Cálculo de margen/precio de propuesta no implementado (solo costo). Módulos satélite (relevamiento, propuesta, precios referenciales, especificaciones, licitación) son navegación "Pronto" sin funcionalidad.', 'X01', 'Planificar como alcance pendiente'],
  ['OBS-07', 'Documentación', 'Swagger documenta rutas y cuerpos pero no respuestas ni ejemplos.', 'X05', 'Completar decoradores @ApiResponse'],
  ['OBS-08', 'Infraestructura', 'Despliegue Docker en Windows 11 no verificado en esta auditoría.', 'X07', 'Verificación en el equipo del usuario'],
];

const cuenta = (lista, e) => lista.filter((c) => c.estado === e).length;
const resumenSuites = SUITES.map(([s, et]) => {
  const l = casos.filter((c) => c.suiteId === s);
  return { suite: et, total: l.length, aprobados: cuenta(l, 'APROBADO'), rechazados: cuenta(l, 'RECHAZADO'), bloqueados: cuenta(l, 'BLOQUEADO'), noEjecutados: cuenta(l, 'NO EJECUTADO') };
});
const porSev = Object.fromEntries(Object.keys(ORDEN).map((s) => [s, defectos.filter((d) => d.severidad === s).length]));

// ---------------------------------------------------------------- utilidades xlsx
const AZUL = 'FF1E3A5F';
const COLOR = { APROBADO: 'FFD1FAE5', RECHAZADO: 'FFFEE2E2', BLOQUEADO: 'FFE5E7EB', 'NO EJECUTADO': 'FFFEF3C7', 'PENDIENTE DE CORRECCIÓN': 'FFFFEDD5', CRÍTICO: 'FFFCA5A5', ALTO: 'FFFED7AA', MEDIO: 'FFFEF08A', BAJO: 'FFDBEAFE' };
function hoja(wb, nombre, columnas, filas, colorear = []) {
  const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columnas.map(([header, key, width]) => ({ header, key, width }));
  ws.getRow(1).eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
    c.alignment = { vertical: 'middle', wrapText: true };
  });
  // Neutralizar texto que una planilla de cálculo interpretaría como fórmula
  const seguro = (x) => (typeof x === 'string' && /^[=+\-@\t\r]/.test(x) ? `'${x}` : x);
  for (const f of filas) ws.addRow(Object.fromEntries(Object.entries(f).map(([k, x]) => [k, seguro(x)])));
  ws.eachRow((row, n) => {
    if (n === 1) return;
    row.alignment = { vertical: 'top', wrapText: true };
    for (const k of colorear) {
      const c = row.getCell(k);
      if (COLOR[c.value]) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR[c.value] } };
    }
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  return ws;
}

// ---------------------------------------------------------------- CASOS_DE_PRUEBA.xlsx
{
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Auditoría funcional';
  hoja(wb, 'Resumen', [['Suite', 'suite', 34], ['Casos', 'total', 10], ['Aprobados', 'aprobados', 12], ['Rechazados', 'rechazados', 12], ['Bloqueados', 'bloqueados', 12], ['No ejecutados', 'noEjecutados', 14]], [
    ...resumenSuites,
    { suite: 'TOTAL', total: casos.length, aprobados: cuenta(casos, 'APROBADO'), rechazados: cuenta(casos, 'RECHAZADO'), bloqueados: cuenta(casos, 'BLOQUEADO'), noEjecutados: cuenta(casos, 'NO EJECUTADO') },
  ]);
  hoja(
    wb,
    'Casos',
    [['ID', 'id', 9], ['Suite', 'suite', 18], ['Módulo', 'modulo', 20], ['Requisito', 'requisito', 26], ['Descripción', 'descripcion', 50], ['Resultado esperado', 'esperado', 45], ['Resultado obtenido', 'obtenido', 60], ['Estado', 'estado', 15], ['Verificaciones', 'verif', 50], ['Defectos', 'defectos', 14], ['Evidencia', 'evidencia', 40], ['Duración (ms)', 'ms', 11]],
    casos.map((c) => ({
      ...c,
      verif: (c.verificaciones ?? []).map((v) => `${v.ok ? '✓' : '✗'} ${v.msg}`).join('\n').slice(0, 3000),
      defectos: (c.defectos ?? []).map((d) => idPorCodigo[d] ?? d).join(', '),
      obtenido: String(c.obtenido).slice(0, 3000),
    })),
    ['estado'],
  );
  await wb.xlsx.writeFile(join(SALIDA, 'CASOS_DE_PRUEBA.xlsx'));
}

// ---------------------------------------------------------------- REGISTRO_DE_DEFECTOS.xlsx
{
  const wb = new ExcelJS.Workbook();
  hoja(
    wb,
    'Defectos',
    [['ID', 'id', 9], ['Código origen', 'codigo', 13], ['Severidad', 'severidad', 11], ['Prioridad', 'prioridad', 10], ['Módulo', 'modulo', 18], ['Título', 'titulo', 45], ['Descripción', 'descripcion', 55], ['Pasos para reproducir', 'pasos', 50], ['Resultado esperado', 'esperado', 35], ['Resultado obtenido', 'obtenido', 45], ['Evidencia (casos)', 'casos', 14], ['Impacto', 'impacto', 40], ['Recomendación', 'recomendacion', 50], ['Origen', 'suite', 18], ['Estado', 'estadoDef', 22]],
    defectos.map((d) => ({ ...d, estadoDef: 'PENDIENTE DE CORRECCIÓN' })),
    ['severidad', 'estadoDef'],
  );
  hoja(wb, 'Observaciones', [['ID', 'id', 9], ['Área', 'area', 20], ['Observación', 'obs', 80], ['Caso', 'caso', 10], ['Recomendación', 'rec', 50]], observaciones.map(([id, area, obs, caso, rec]) => ({ id, area, obs, caso, rec })));
  hoja(wb, 'Resumen', [['Severidad', 's', 14], ['Cantidad', 'n', 10]], Object.entries(porSev).map(([s, n]) => ({ s, n })), ['s']);
  await wb.xlsx.writeFile(join(SALIDA, 'REGISTRO_DE_DEFECTOS.xlsx'));
}

// ---------------------------------------------------------------- MATRIZ_CUMPLIMIENTO.xlsx
const requisitos = new Map();
for (const c of casos) {
  const k = `${c.modulo}¦${c.requisito}`;
  if (!requisitos.has(k)) requisitos.set(k, { modulo: c.modulo, requisito: c.requisito, casos: [] });
  requisitos.get(k).casos.push(c);
}
const matriz = [...requisitos.values()].map((r) => {
  const est = r.casos.map((c) => c.estado);
  const defs = [...new Set(r.casos.flatMap((c) => c.defectos ?? []))].map((d) => idPorCodigo[d] ?? d);
  let estado = 'APROBADO';
  if (est.includes('RECHAZADO')) estado = defs.length ? 'PENDIENTE DE CORRECCIÓN' : 'RECHAZADO';
  else if (est.includes('BLOQUEADO')) estado = 'BLOQUEADO';
  else if (est.every((e) => e === 'NO EJECUTADO')) estado = 'NO EJECUTADO';
  return {
    modulo: r.modulo,
    requisito: r.requisito,
    casos: r.casos.map((c) => c.id).join(', '),
    n: r.casos.length,
    ap: est.filter((e) => e === 'APROBADO').length,
    re: est.filter((e) => e === 'RECHAZADO').length,
    ne: est.filter((e) => e === 'NO EJECUTADO' || e === 'BLOQUEADO').length,
    estado,
    defectos: defs.join(', '),
  };
});
// Requisitos del alcance sin implementación (no hay caso que pueda aprobarlos)
matriz.push(
  { modulo: 'Costeo', requisito: 'Margen y precio de propuesta', casos: '—', n: 0, ap: 0, re: 0, ne: 0, estado: 'NO EJECUTADO', defectos: 'OBS-06 (no implementado)' },
);
{
  const wb = new ExcelJS.Workbook();
  hoja(
    wb,
    'Matriz',
    [['Módulo', 'modulo', 22], ['Requisito', 'requisito', 40], ['Casos de prueba', 'casos', 40], ['Casos', 'n', 8], ['Aprob.', 'ap', 8], ['Rech.', 're', 8], ['No ejec./Bloq.', 'ne', 10], ['Estado', 'estado', 24], ['Defectos', 'defectos', 26]],
    matriz,
    ['estado'],
  );
  const est = (e) => matriz.filter((m) => m.estado === e).length;
  hoja(wb, 'Resumen', [['Estado', 'e', 26], ['Requisitos', 'n', 12]], ['APROBADO', 'PENDIENTE DE CORRECCIÓN', 'RECHAZADO', 'BLOQUEADO', 'NO EJECUTADO'].map((e) => ({ e, n: est(e) })), ['e']);
  await wb.xlsx.writeFile(join(SALIDA, 'MATRIZ_CUMPLIMIENTO.xlsx'));
}

writeFileSync(
  join(EVID, 'consolidado.json'),
  JSON.stringify({ fechas, resumenSuites, total: casos.length, porEstado: Object.fromEntries(['APROBADO', 'RECHAZADO', 'BLOQUEADO', 'NO EJECUTADO'].map((e) => [e, cuenta(casos, e)])), porSev, defectos, observaciones, matrizResumen: Object.fromEntries(['APROBADO', 'PENDIENTE DE CORRECCIÓN', 'RECHAZADO', 'BLOQUEADO', 'NO EJECUTADO'].map((e) => [e, matriz.filter((m) => m.estado === e).length])), requisitos: matriz.length, rechazados: casos.filter((c) => c.estado !== 'APROBADO').map((c) => ({ id: c.id, estado: c.estado, suite: c.suite, descripcion: c.descripcion, obtenido: c.obtenido, defectos: (c.defectos ?? []).map((d) => idPorCodigo[d] ?? d) })) }, null, 2),
);
console.log(JSON.stringify({ total: casos.length, resumenSuites, porSev, defectos: defectos.map((d) => `${d.id} ${d.codigo} ${d.severidad} ${d.titulo}`) }, null, 1));

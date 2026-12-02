/** Módulos F (catálogo), G (planillas), H (servicios y recursos), I (costos administrativos), J (dashboard), K (exportaciones). */
import { execFileSync } from 'child_process';
import { writeFileSync } from 'fs';
import { join } from 'path';
import Decimal from '../../packages/shared/node_modules/decimal.js/decimal.mjs';
import { caso, Cliente, defecto, EVID, ExcelJS, resumen, sql, sql1, sqlError } from './lib.mjs';

const D = (x) => new Decimal(String(x));
const r4 = (x) => D(x).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
const r6 = (x) => D(x).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
const igual = (a, b) => D(a).eq(D(b));

/** Recalcula una planilla desde SQL, de forma independiente al código de la aplicación. */
export function recalculoIndependiente(idPlanilla) {
  const lineas = sql(
    `SELECT ci.id_item, ci.estado, ic.cantidad, ic.costo_unitario_snapshot, ic.costo_total, ic.tipo_snapshot
       FROM costo_item ci LEFT JOIN item_componente ic USING (id_item) WHERE ci.id_planilla = :'p1'`,
    idPlanilla,
  );
  let comp = D(0);
  const items = new Map();
  let lineasMal = 0;
  for (const [idItem, estado, q, u, tot] of lineas) {
    if (!q) continue;
    const t = r4(D(q).mul(u));
    if (!t.eq(tot)) lineasMal++;
    items.set(idItem, (items.get(idItem) ?? D(0)).add(t));
    if (estado === 'ACTIVO') comp = comp.add(t);
  }
  const itemsMal = sql(`SELECT id_item, costo_total FROM costo_item WHERE id_planilla=:'p1'`, idPlanilla).filter(([id, t]) => !(items.get(id) ?? D(0)).eq(t)).length;
  const p = sql(
    `SELECT costo_componentes, costo_gestiones, costo_administrativo_externo, costo_administrativo_interno, costo_total, costo_total_local, tipo_cambio FROM planilla_costo WHERE id_planilla=:'p1'`,
    idPlanilla,
  )[0];
  const admin = sql(`SELECT categoria, importe FROM costo_administrativo WHERE id_planilla=:'p1'`, idPlanilla);
  const suma = (cat) => admin.filter((a) => a[0] === cat).reduce((s, a) => s.add(a[1]), D(0));
  const total = comp.add(suma('GESTION')).add(suma('ADMIN_EXTERNO')).add(suma('ADMIN_INTERNO'));
  return {
    componentesCalc: comp.toFixed(4),
    componentesBD: p[0],
    totalCalc: total.toFixed(4),
    totalBD: p[4],
    localCalc: total.mul(p[6]).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0),
    localBD: p[5],
    lineasMal,
    itemsMal,
    consistente: lineasMal === 0 && itemsMal === 0 && comp.eq(p[0]) && total.eq(p[4]) && suma('GESTION').eq(p[1]) && suma('ADMIN_EXTERNO').eq(p[2]) && suma('ADMIN_INTERNO').eq(p[3]),
  };
}

async function moduloF(ctx) {
  const A = ctx.admin;
  const M = 'F. Catálogo maestro';
  let marca;
  let dist1;
  let dist2;
  await caso('F03', M, 'RF 7 marcas', 'Crear una marca', '201; nombre único', async (v) => {
    const r = await A.post('/maestros/marcas', { nombre: 'Fortinet' });
    const dup = await A.post('/maestros/marcas', { nombre: 'Fortinet' });
    marca = r.body.id;
    v(r.status === 201 && dup.status === 409, `crear ${r.status}; duplicada ${dup.status}`);
    return { obtenido: `${r.status}/${dup.status}` };
  });
  await caso('F04', M, 'RF 7 unidades', 'Crear una unidad de medida', '201', async (v) => {
    const r = await A.post('/maestros/unidades', { nombre: 'Rack', abreviatura: 'rk' });
    v(r.status === 201, `${r.status}`);
    return { obtenido: resumen(r) };
  });
  await caso('F05', M, 'RF 7 distribuidores', 'Crear distribuidores', '201', async (v) => {
    dist1 = (await A.post('/maestros/distribuidores', { razonSocial: 'Distribuidor Uno SA', ruc: '80200001-1' })).body.id;
    dist2 = (await A.post('/maestros/distribuidores', { razonSocial: 'Distribuidor Dos SRL' })).body.id;
    v(dist1 && dist2, 'creados');
    ctx.dist1 = dist1;
    ctx.dist2 = dist2;
    return { obtenido: `ids ${dist1}, ${dist2}` };
  });
  await caso('F01', M, 'RF 7 bienes', 'Crear un bien', '201; tipo BIEN sin modo de costo; historial de precio inicial', async (v) => {
    const r = await A.post('/componentes', { codigoComponente: 'FG-50G', descripcion: 'FortiGate 50G', tipoComponente: 'BIEN', costoUnitarioReferencia: '650', idUnidadMedida: ctx.un.u, idMarca: marca, modelo: 'FG-50G', idDistribuidor: dist1 });
    ctx.fg = r.body.id;
    const h = sql1(`SELECT count(*) FROM historial_precio WHERE id_componente=:'p1'`, ctx.fg);
    v(r.status === 201 && r.body.modoCosto === null && h === '1', `201, historial ${h}`);
    return { obtenido: `id ${ctx.fg}` };
  });
  await caso('F02', M, 'RF 7 servicios', 'Crear un servicio (costo directo, en guaraníes)', '201; modo DIRECTO', async (v) => {
    const r = await A.post('/componentes', { codigoComponente: 'HH-ING', descripcion: 'Hora ingeniero', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '180000', monedaReferencia: 'PYG', idUnidadMedida: ctx.un.h });
    ctx.hhIng = r.body.id;
    const sinModo = await A.post('/componentes', { codigoComponente: 'SRV-SIN-MODO', descripcion: 'x', tipoComponente: 'SERVICIO', idUnidadMedida: ctx.un.h });
    v(r.status === 201 && sinModo.status === 400, `servicio ${r.status}; sin modo ${sinModo.status}`);
    return { obtenido: `${r.status}; sin modo de costo → ${sinModo.status}` };
  });
  await caso('F06', M, 'RF 7', 'Componente con todos sus atributos', 'Todos los campos persistidos', async (v) => {
    const pais = sql1(`SELECT id_pais FROM pais_procedencia WHERE codigo='TW'`);
    const r = await A.post('/componentes', { codigoComponente: 'FC-50G-3Y', descripcion: 'FortiCare 3 años 50G', tipoComponente: 'BIEN', costoUnitarioReferencia: '310.5', monedaReferencia: 'USD', idUnidadMedida: ctx.un.lic, idMarca: marca, modelo: 'FC-10-0050G', idPaisProcedencia: Number(pais), idDistribuidor: dist1 });
    ctx.fc = r.body.id;
    const f = sql(`SELECT codigo_componente, tipo_componente, costo_unitario_referencia, moneda_referencia, id_marca, modelo, id_pais_procedencia, id_distribuidor FROM componente WHERE id_componente=:'p1'`, ctx.fc)[0];
    v(f.join('|') === `FC-50G-3Y|BIEN|310.500000|USD|${marca}|FC-10-0050G|${pais}|${dist1}`, `SQL ${f.join('|')}`);
    return { obtenido: f.join(' | ') };
  });
  await caso('F07', M, 'RF 7', 'Componente con opcionales omitidos', '201 con nulos', async (v) => {
    const r = await A.post('/componentes', { codigoComponente: 'MIN-1', descripcion: 'Mínimo', tipoComponente: 'BIEN', idUnidadMedida: ctx.un.u });
    const f = sql(`SELECT coalesce(id_marca::text,'∅'), coalesce(modelo,'∅'), costo_unitario_referencia FROM componente WHERE id_componente=:'p1'`, r.body.id)[0];
    v(r.status === 201 && f.join('|') === '∅|∅|0.000000', f.join('|'));
    ctx.min1 = r.body.id;
    return { obtenido: f.join(' | ') };
  });
  await caso('F08', M, 'RF 7 código único', 'Código de componente duplicado (incl. minúsculas/espacios)', '409; una sola fila', async (v) => {
    const a = await A.post('/componentes', { codigoComponente: 'FG-50G', descripcion: 'dup', tipoComponente: 'BIEN', idUnidadMedida: ctx.un.u });
    const b = await A.post('/componentes', { codigoComponente: ' fg-50g ', descripcion: 'dup', tipoComponente: 'BIEN', idUnidadMedida: ctx.un.u });
    v(a.status === 409 && b.status === 409 && sql1(`SELECT count(*) FROM componente WHERE upper(codigo_componente)='FG-50G'`) === '1', `${a.status}/${b.status}`);
    return { obtenido: `${a.status}/${b.status}` };
  });
  await caso('F09', M, 'RF 7', 'Editar un componente', 'Cambios persistidos y auditados', async (v) => {
    const r = await A.patch(`/componentes/${ctx.min1}`, { descripcion: 'Mínimo editado', modelo: 'M1' });
    v(r.status === 200 && sql1(`SELECT descripcion FROM componente WHERE id_componente=:'p1'`, ctx.min1) === 'Mínimo editado', 'SQL');
    return { obtenido: `HTTP ${r.status}` };
  });
  await caso('F10', M, 'RF 7 historial de precios', 'Modificar el costo de referencia', 'Fila en historial_precio con anterior y nuevo', async (v) => {
    const r = await A.patch(`/componentes/${ctx.min1}`, { costoUnitarioReferencia: '12.5' });
    const h = sql(`SELECT coalesce(costo_anterior::text,'∅'), costo_nuevo, origen FROM historial_precio WHERE id_componente=:'p1' ORDER BY id_historial_precio DESC LIMIT 1`, ctx.min1)[0];
    v(r.status === 200 && h?.join('|') === '0.000000|12.500000|MANUAL', `historial ${h?.join('|')}`);
    return { obtenido: h?.join(' → ') };
  });
  await caso('F17', M, 'RF 7 multi-distribuidor', 'Registrar distintos distribuidores para un componente', '2 filas componente_distribuidor', async (v) => {
    await A.put(`/componentes/${ctx.fg}/precios`, { idDistribuidor: dist1, costoAdquisicion: '620', moneda: 'USD' });
    await A.put(`/componentes/${ctx.fg}/precios`, { idDistribuidor: dist2, costoAdquisicion: '641.9', moneda: 'USD' });
    const n = sql1(`SELECT count(*) FROM componente_distribuidor WHERE id_componente=:'p1'`, ctx.fg);
    v(n === '2', `filas ${n}`);
    return { obtenido: `${n} distribuidores` };
  });
  await caso('F18', M, 'RF 7 costos por distribuidor', 'Costos distintos según distribuidor y su historial', 'Precios distintos; historial por distribuidor', async (v) => {
    const f = sql(`SELECT id_distribuidor, costo_adquisicion FROM componente_distribuidor WHERE id_componente=:'p1' ORDER BY 1`, ctx.fg);
    const h = sql1(`SELECT count(*) FROM historial_precio WHERE id_componente=:'p1' AND id_distribuidor IS NOT NULL`, ctx.fg);
    v(f[0][1] === '620.000000' && f[1][1] === '641.900000' && h === '2', `${f.map((x) => x.join(':')).join(', ')}; historial ${h}`);
    return { obtenido: f.map((x) => x.join(':')).join(', ') };
  });
  await caso('F12', M, 'RF 7 búsqueda', 'Buscar por código', 'Resultado = SQL ILIKE', async (v) => {
    const r = await A.get('/componentes?q=fg-50&pageSize=100');
    const s = sql1(`SELECT count(*) FROM componente c LEFT JOIN marca m USING(id_marca) WHERE codigo_componente ILIKE '%fg-50%' OR descripcion ILIKE '%fg-50%' OR modelo ILIKE '%fg-50%' OR m.nombre ILIKE '%fg-50%'`);
    v(r.body.total === Number(s) && r.body.datos.some((c) => c.codigoComponente === 'FG-50G'), `API ${r.body.total} / SQL ${s}`);
    return { obtenido: `API ${r.body.total} / SQL ${s}` };
  });
  await caso('F13', M, 'RF 7 búsqueda', 'Buscar por descripción (sin distinguir mayúsculas)', 'Encuentra "FortiCare" con "forticare"', async (v) => {
    const r = await A.get('/componentes?q=forticare');
    v(r.body.datos.some((c) => c.id === ctx.fc), `${r.body.total} resultado(s)`);
    return { obtenido: `${r.body.total}` };
  });
  await caso('F14', M, 'RF 7 filtros', 'Filtrar por marca', 'Total = SQL', async (v) => {
    const r = await A.get(`/componentes?idMarca=${marca}&pageSize=100`);
    const s = sql1(`SELECT count(*) FROM componente WHERE id_marca=:'p1'`, marca);
    v(r.body.total === Number(s), `API ${r.body.total} / SQL ${s}`);
    return { obtenido: `API ${r.body.total} / SQL ${s}` };
  });
  await caso('F15', M, 'RF 7 filtros', 'Filtrar por distribuidor (preferido o con precio)', 'Total = SQL', async (v) => {
    const r = await A.get(`/componentes?idDistribuidor=${dist2}&pageSize=100`);
    const s = sql1(`SELECT count(DISTINCT c.id_componente) FROM componente c LEFT JOIN componente_distribuidor cd ON cd.id_componente=c.id_componente AND cd.estado='ACTIVO' WHERE c.id_distribuidor=:'p1' OR cd.id_distribuidor=:'p1'`, dist2);
    v(r.body.total === Number(s) && s === '1', `API ${r.body.total} / SQL ${s}`);
    return { obtenido: `API ${r.body.total} / SQL ${s}` };
  });
  await caso('F16', M, 'RF 7 filtros', 'Filtrar por tipo', 'Totales BIEN/SERVICIO = SQL', async (v) => {
    const b = await A.get('/componentes?tipo=BIEN&pageSize=1');
    const s = await A.get('/componentes?tipo=SERVICIO&pageSize=1');
    const sb = sql1(`SELECT count(*) FROM componente WHERE tipo_componente='BIEN'`);
    const ss = sql1(`SELECT count(*) FROM componente WHERE tipo_componente='SERVICIO'`);
    v(b.body.total === Number(sb) && s.body.total === Number(ss), `${b.body.total}/${sb} ; ${s.body.total}/${ss}`);
    const pag = await A.get('/componentes?pageSize=2&page=2&sort=codigoComponente&dir=asc');
    const esperado = sql(`SELECT codigo_componente FROM componente ORDER BY codigo_componente OFFSET 2 LIMIT 2`).map((x) => x[0]).join(',');
    v(pag.body.datos.map((c) => c.codigoComponente).join(',') === esperado, `paginación/orden (${esperado})`);
    return { obtenido: `bienes ${b.body.total}, servicios ${s.body.total}; página 2 = ${esperado}` };
  });
  await caso('F11', M, 'RF 7 borrado lógico', 'Desactivar un componente', 'INACTIVO; no se puede incorporar a nuevas planillas; filas históricas intactas', async (v) => {
    const r = await A.patch(`/componentes/${ctx.min1}`, { estado: 'INACTIVO' });
    const pl = (await A.post(`/proyectos/${ctx.p1}/planillas`, { nombre: 'F11' })).body.id;
    const it = (await A.post(`/planillas/${pl}/items`, { descripcion: 'x' })).body.items[0].id;
    const add = await A.post(`/items/${it}/componentes`, { idComponente: ctx.min1 });
    v(r.status === 200 && add.status === 422, `desactivar ${r.status}; usar inactivo ${add.status}`);
    return { obtenido: `${r.status}; incorporar inactivo → ${resumen(add)}` };
  });
  await caso('F19', M, 'RF 7 importación', 'Importar CSV/Excel (válido, con errores, todo-o-nada)', 'Previsualiza; con errores no confirma; válido crea y registra historial', async (v) => {
    const csv = 'codigo,descripcion,tipo,costo_referencia,moneda,unidad,marca,distribuidor\nIMP-1,Importado uno,BIEN,100.25,USD,u,MarcaImportada,Distribuidor Uno SA\nIMP-2,,BIEN,1,USD,zz,,\n';
    const fd = () => {
      const f = new FormData();
      f.append('archivo', new Blob([csv]), 'c.csv');
      return f;
    };
    const prev = await A.post('/componentes/importar?crearFaltantes=true', fd());
    const conf = await A.post('/componentes/importar?confirmar=true&crearFaltantes=true', fd());
    v(prev.status === 201 && prev.body.resumen.errores === 1 && conf.status === 422, `previa ${prev.status} (${prev.body.resumen?.errores} err); confirmar con errores ${conf.status}`);
    v(sql1(`SELECT count(*) FROM componente WHERE codigo_componente='IMP-1'`) === '0', 'nada importado');
    const ok = new FormData();
    ok.append('archivo', new Blob([csv.split('\n').slice(0, 2).join('\n')]), 'c.csv');
    const c2 = await A.post('/componentes/importar?confirmar=true&crearFaltantes=true', ok);
    v(c2.status === 201 && sql1(`SELECT count(*) FROM historial_precio h JOIN componente c USING(id_componente) WHERE c.codigo_componente='IMP-1' AND origen='IMPORTACION'`) === '1', `confirmado ${c2.status}`);
    // Excel real
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('C');
    ws.addRow(['codigo', 'descripcion', 'tipo', 'costo_referencia', 'moneda', 'unidad']);
    ws.addRow(['IMP-XLSX', 'Desde Excel', 'BIEN', 55.5, 'USD', 'u']);
    const fx = new FormData();
    fx.append('archivo', new Blob([await wb.xlsx.writeBuffer()]), 'c.xlsx');
    const x = await A.post('/componentes/importar?confirmar=true', fx);
    v(x.status === 201 && sql1(`SELECT costo_unitario_referencia FROM componente WHERE codigo_componente='IMP-XLSX'`) === '55.500000', `xlsx ${x.status}`);
    return { obtenido: `previa ${prev.status}; con errores ${conf.status}; válido ${c2.status}; xlsx ${x.status}` };
  });
  await caso('F20', M, 'RF 7 exportación', 'Exportar el catálogo (xlsx y csv)', 'Filas = SQL; columnas reimportables', async (v) => {
    const r = await A.get('/componentes/exportar?formato=xlsx', { bin: true });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.body);
    const filas = wb.worksheets[0].rowCount - 1;
    const s = sql1('SELECT count(*) FROM componente');
    const csv = await A.get('/componentes/exportar?formato=csv', { bin: true });
    v(r.status === 200 && filas === Number(s) && csv.status === 200, `xlsx ${filas} filas / SQL ${s}`);
    return { obtenido: `xlsx ${filas} filas, SQL ${s}, csv ${csv.body.length} bytes` };
  });
}

async function moduloG(ctx) {
  const A = ctx.admin;
  const M = 'G. Planillas de costos';
  let pl;
  let items;
  await caso('G01', M, 'RF 8.1', 'Crear una planilla para un proyecto', '201; FK proyecto; TC vigente', async (v) => {
    const r = await A.post(`/proyectos/${ctx.p5}/planillas`, { nombre: 'Planilla G' });
    pl = r.body.id;
    ctx.plG = pl;
    v(r.status === 201 && r.body.tipoCambio === '7350' && sql1(`SELECT id_proyecto FROM planilla_costo WHERE id_planilla=:'p1'`, pl) === String(ctx.p5), 'creada');
    return { obtenido: `${r.body.codigoPlanilla} v${r.body.version}` };
  });
  await caso('G02', M, 'RF 8.1', 'Dos planillas para el mismo proyecto', 'Códigos de serie distintos', async (v) => {
    const r = await A.post(`/proyectos/${ctx.p5}/planillas`, { nombre: 'Planilla G bis' });
    v(r.status === 201 && r.body.codigoPlanilla === 'PC-002', `${r.body.codigoPlanilla}`);
    ctx.plG2 = r.body.id;
    return { obtenido: r.body.codigoPlanilla };
  });
  await caso('G03', M, 'Validación', 'Planilla para proyecto inexistente', '404', async (v) => {
    const r = await A.post('/proyectos/999999/planillas', { nombre: 'x' });
    v(r.status === 404, `${r.status}`);
    return { obtenido: resumen(r) };
  });
  await caso('G04', M, 'RF 8.1 estados', 'Planilla nueva en estado borrador', 'BORRADOR, versión 1, totales 0', async (v) => {
    const f = sql(`SELECT estado, version, costo_total FROM planilla_costo WHERE id_planilla=:'p1'`, pl)[0];
    v(f.join('|') === 'BORRADOR|1|0.0000', f.join('|'));
    return { obtenido: f.join(' | ') };
  });
  await caso('G05', M, 'RF 8.2', 'Crear un ítem', 'Ítem 001, número 1', async (v) => {
    const r = await A.post(`/planillas/${pl}/items`, { descripcion: 'FortiGate + FortiCare' });
    items = r.body.items;
    v(r.status === 201 && items[0].codigoItem === '001' && items[0].numeroItem === 1, `${items[0].codigoItem}`);
    return { obtenido: items[0].codigoItem };
  });
  await caso('G06', M, 'RF 8.2', 'Crear varios ítems', '3 ítems', async (v) => {
    await A.post(`/planillas/${pl}/items`, { descripcion: 'Servicio de instalación' });
    const r = await A.post(`/planillas/${pl}/items`, { descripcion: 'Ítem a eliminar' });
    items = r.body.items;
    v(items.length === 3, `${items.length}`);
    return { obtenido: items.map((i) => i.codigoItem).join(',') };
  });
  await caso('G07', M, 'RF 8.2 numeración', 'Numeración de ítems (incl. eliminar y reordenar)', 'Códigos estables; números consecutivos 1..n; nuevos no reutilizan código', async (v) => {
    const borrar = await A.del(`/items/${items[2].id}`);
    const r = await A.post(`/planillas/${pl}/items`, { descripcion: 'Ítem nuevo' });
    const f = sql(`SELECT numero_item, codigo_item FROM costo_item WHERE id_planilla=:'p1' ORDER BY numero_item`, pl).map((x) => x.join(':'));
    const ok = v(borrar.status === 200 && f.join(',') === '1:001,2:002,3:004', `código del ítem eliminado reutilizado (${f.join(',')})`);
    items = r.body.items;
    ctx.itemNuevo = items[2].id;
    const d = ok
      ? null
      : defecto({
          codigo: 'D-G07',
          modulo: M,
          titulo: 'Al eliminar el último ítem de un borrador, el siguiente ítem reutiliza su código',
          descripcion: 'El código de ítem se calcula como máximo existente + 1. Si se elimina el ítem de código más alto, el nuevo ítem recibe el mismo código. La auditoría registra dos ítems distintos con el mismo identificador.',
          pasos: '1) Crear ítems 001, 002, 003. 2) Eliminar 003. 3) Crear un ítem nuevo.',
          esperado: 'Código 004 (los códigos no se reutilizan dentro de la planilla)',
          obtenido: f.join(', '),
          evidencia: sql(`SELECT accion, valor_anterior->>'codigoItem', valor_nuevo->>'codigoItem' FROM auditoria WHERE entidad='COSTO_ITEM' AND (valor_anterior->>'idPlanilla'=:'p1' OR valor_nuevo->>'idPlanilla'=:'p1') ORDER BY id_auditoria`, pl).map((x) => x.join(' ')).join(' ; '),
          severidad: 'BAJO',
          prioridad: 'Baja',
          impacto: 'Ambigüedad en la trazabilidad de borradores (dos ítems distintos con código 003 en la auditoría).',
          recomendacion: 'Guardar un contador de códigos por planilla (o usar el máximo histórico de la auditoría) para no reutilizar códigos.',
        });
    return { obtenido: f.join(', '), defectos: d ? [d] : [] };
  });
  await caso('G08', M, 'RF 8.2 unicidad', 'Duplicar identificador de ítem en la misma planilla', 'BD lo impide', async (v) => {
    const e = sqlError(`INSERT INTO costo_item (id_planilla, numero_item, codigo_item, descripcion) VALUES (${pl}, 99, '001', 'dup')`);
    v(/unique|duplicate|duplicad/i.test(e ?? ''), e);
    return { obtenido: e };
  });
  await caso('G09', M, 'RF 8.2', 'Misma numeración en planillas diferentes', 'Permitido', async (v) => {
    const r = await A.post(`/planillas/${ctx.plG2}/items`, { descripcion: 'Otro 001' });
    v(r.body.items[0].codigoItem === '001', 'código 001 también en otra planilla');
    return { obtenido: `PC-002 ítem ${r.body.items[0].codigoItem}` };
  });
  let lFg;
  let lFc;
  await caso('G10', M, 'RF 8.3 snapshot', 'Agregar un componente a un ítem', 'Snapshot completo (descripción, marca, modelo, distribuidor, unidad, costo)', async (v) => {
    const r = await A.post(`/items/${items[0].id}/componentes`, { idComponente: ctx.fg, cantidad: '2' });
    lFg = r.body.items[0].componentes[0];
    const f = sql(`SELECT descripcion_snapshot, marca_snapshot, modelo_snapshot, distribuidor_snapshot, unidad_medida_snapshot, costo_unitario_snapshot, costo_total FROM item_componente WHERE id_item_componente=:'p1'`, lFg.id)[0];
    v(r.status === 201 && f.join('|') === 'FortiGate 50G|Fortinet|FG-50G|Distribuidor Uno SA|u|620.000000|1240.0000', f.join('|'));
    return { obtenido: f.join(' | ') };
  });
  await caso('G11', M, 'RF 8.3', 'Varios componentes en el mismo ítem', 'Ítem = suma de líneas', async (v) => {
    const r = await A.post(`/items/${items[0].id}/componentes`, { idComponente: ctx.fc, cantidad: '2' });
    lFc = r.body.items[0].componentes[1];
    v(r.body.items[0].costoTotal === '1861', `ítem ${r.body.items[0].costoTotal}`);
    return { obtenido: `ítem 001 = ${r.body.items[0].costoTotal}` };
  });
  await caso('G12', M, 'RF 10 editor', 'Eliminar un componente de un borrador', 'Fila eliminada, totales recalculados, auditoría con valor anterior', async (v) => {
    const add = await A.post(`/items/${ctx.itemNuevo}/componentes`, { idComponente: ctx.fc, cantidad: '1' });
    const id = add.body.items[2].componentes[0].id;
    const r = await A.del(`/item-componentes/${id}`);
    const existe = sql1(`SELECT count(*) FROM item_componente WHERE id_item_componente=:'p1'`, id);
    const aud = sql1(`SELECT valor_anterior->>'codigoSnapshot' FROM auditoria WHERE accion='COMPONENTE_QUITADO' AND id_registro=:'p1'`, id);
    v(r.status === 200 && existe === '0' && r.body.items[2].costoTotal === '0' && aud === 'FC-50G-3Y', `existe ${existe}, auditoría ${aud}`);
    return { obtenido: `HTTP ${r.status}; ítem en 0; auditado ${aud}` };
  });
  await caso('G13', M, 'RF 8.3', 'Modificar cantidades', 'Línea, ítem y planilla recalculados', async (v) => {
    const r = await A.patch(`/item-componentes/${lFg.id}`, { cantidad: '3' });
    v(r.body.items[0].componentes[0].costoTotal === '1860' && r.body.items[0].costoTotal === '2481' && r.body.costoComponentes === '2481', `${r.body.items[0].costoTotal}`);
    return { obtenido: `línea 1860, ítem 2481` };
  });
  await caso('G14', M, 'RF 10 costo aplicado', 'Modificar costo unitario aplicado (con y sin permiso)', 'Override marcado; costo de catálogo preservado; sin permiso → 403', async (v) => {
    await A.post(`/proyectos/${ctx.p5}/miembros`, { idUsuario: ctx.u.ase, idRol: ctx.rol.ASESOR_COMERCIAL });
    const sin = await ctx.c.ase.patch(`/item-componentes/${lFc.id}`, { costoUnitarioOriginal: '1' });
    const r = await A.patch(`/item-componentes/${lFc.id}`, { costoUnitarioOriginal: '300' });
    const f = sql(`SELECT costo_modificado, costo_unitario_snapshot, costo_unitario_catalogo FROM item_componente WHERE id_item_componente=:'p1'`, lFc.id)[0];
    v(sin.status === 403 && f.join('|') === 't|300.000000|310.500000', `sin permiso ${sin.status}; ${f.join('|')}`);
    return { obtenido: `${f.join(' | ')}` };
  });
  await caso('G15-G17', M, 'RF 8.3 fórmulas', 'Subtotales, total de ítem y de componentes = recálculo independiente', 'Coincidencia exacta (SQL vs cálculo propio)', async (v) => {
    const r = recalculoIndependiente(pl);
    v(r.consistente, JSON.stringify(r));
    return { obtenido: `componentes BD ${r.componentesBD} / calculado ${r.componentesCalc}; total ${r.totalBD}/${r.totalCalc}`, evidencia: JSON.stringify(r) };
  });
  await caso('G18-G20', M, 'RF 8.2 registro de oportunidad', 'Marcar/desmarcar RO y consolidado del ítem', 'NINGUNO → PARCIAL → TOTAL → NINGUNO', async (v) => {
    const est = () => sql1(`SELECT registro_oportunidad FROM costo_item WHERE id_item=:'p1'`, items[0].id);
    const s = [est()];
    await A.patch(`/item-componentes/${lFg.id}`, { registroOportunidad: true, numeroRegistro: 'DR-1' });
    s.push(est());
    await A.patch(`/item-componentes/${lFc.id}`, { registroOportunidad: true });
    s.push(est());
    await A.patch(`/item-componentes/${lFg.id}`, { registroOportunidad: false });
    await A.patch(`/item-componentes/${lFc.id}`, { registroOportunidad: false });
    s.push(est());
    const nro = sql1(`SELECT coalesce(numero_registro,'∅') FROM item_componente WHERE id_item_componente=:'p1'`, lFg.id);
    v(s.join(',') === 'NINGUNO,PARCIAL,TOTAL,NINGUNO' && nro === '∅', `${s.join(',')}; nro al desmarcar ${nro}`);
    await A.patch(`/item-componentes/${lFg.id}`, { registroOportunidad: true, numeroRegistro: 'DR-1' });
    return { obtenido: s.join(' → ') };
  });
  let v2;
  let fotoV1;
  const foto = (id) =>
    sql(
      `SELECT pc.costo_total, pc.estado, ci.codigo_item, ci.costo_total, ic.cantidad, ic.costo_unitario_snapshot, ic.descripcion_snapshot
         FROM planilla_costo pc JOIN costo_item ci USING (id_planilla) LEFT JOIN item_componente ic USING (id_item)
        WHERE pc.id_planilla=:'p1' ORDER BY ci.numero_item, ic.orden`,
      id,
    )
      .map((x) => x.join('|'))
      .join('\n');
  await caso('G24', M, 'RF 8.1 aprobación', 'Aprobar una planilla (revisión → aprobada)', 'APROBADA con aprobador y fecha; BORRADOR→APROBADA directo rechazado', async (v) => {
    const directo = await A.post(`/planillas/${pl}/aprobar`);
    await A.post(`/planillas/${pl}/enviar-revision`);
    const r = await A.post(`/planillas/${pl}/aprobar`);
    const f = sql(`SELECT estado, aprobado_por IS NOT NULL, fecha_aprobacion IS NOT NULL FROM planilla_costo WHERE id_planilla=:'p1'`, pl)[0];
    v(directo.status === 422 && r.status === 201 && f.join('|') === 'APROBADA|t|t', `directo ${directo.status}; ${f.join('|')}`);
    fotoV1 = foto(pl);
    return { obtenido: f.join(' | ') };
  });
  await caso('G23', M, 'RF 8.1 inmutabilidad', 'Modificar una planilla aprobada (API y SQL)', 'API 409 en todas las operaciones; la BD rechaza UPDATE directo', async (v) => {
    const ops = [
      await A.post(`/planillas/${pl}/items`, { descripcion: 'x' }),
      await A.patch(`/item-componentes/${lFg.id}`, { cantidad: '9' }),
      await A.patch(`/planillas/${pl}`, { tipoCambio: '9999' }),
      await A.del(`/items/${items[0].id}`),
      await A.post(`/planillas/${pl}/costos-admin`, { categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'IMPORTE_FIJO', importe: '1' }),
    ].map((r) => r.status);
    const e = sqlError(`UPDATE item_componente SET cantidad=9, costo_total=round(9*costo_unitario_snapshot,4) WHERE id_item_componente=${lFg.id}`);
    v(ops.every((s) => s === 409) && /no puede modificarse/.test(e ?? ''), `API ${ops.join(',')}; SQL ${e}`);
    v(foto(pl) === fotoV1, 'contenido idéntico');
    return { obtenido: `API ${ops.join(',')}; SQL: ${e}` };
  });
  await caso('G21', M, 'RF 8.1 versionado', 'Crear nueva versión', 'v2 BORRADOR con copia exacta y vínculo a v1', async (v) => {
    const r = await A.post(`/planillas/${pl}/nueva-version`);
    v2 = r.body.id;
    ctx.plGv2 = v2;
    const iguales = foto(v2).split('\n').map((l) => l.split('|').slice(2).join('|')).join('\n') === fotoV1.split('\n').map((l) => l.split('|').slice(2).join('|')).join('\n');
    v(r.status === 201 && r.body.version === 2 && igual(r.body.costoTotal, sql1(`SELECT costo_total FROM planilla_costo WHERE id_planilla=:'p1'`, pl)) && iguales, 'copia exacta');
    return { obtenido: `v${r.body.version} id ${v2}` };
  });
  await caso('G22', M, 'RF 8.1 versionado', 'La versión anterior permanece intacta al editar la nueva', 'v1 sin cambios tras modificar v2', async (v) => {
    const it = (await A.get(`/planillas/${v2}`)).body.items[0].componentes[0].id;
    await A.patch(`/item-componentes/${it}`, { cantidad: '10' });
    v(foto(pl) === fotoV1, 'v1 idéntica');
    v(sql1(`SELECT costo_total FROM planilla_costo WHERE id_planilla=:'p1'`, v2) !== sql1(`SELECT costo_total FROM planilla_costo WHERE id_planilla=:'p1'`, pl), 'v2 cambió');
    return { obtenido: 'v1 sin cambios' };
  });
  await caso('G25', M, 'RF 8.1', 'Reemplazar una planilla (aprobar v2)', 'v1 REEMPLAZADA, v2 APROBADA, una sola aprobada por serie', async (v) => {
    await A.post(`/planillas/${v2}/enviar-revision`);
    await A.post(`/planillas/${v2}/aprobar`);
    const s = sql(`SELECT version, estado FROM planilla_costo WHERE id_proyecto=:'p1' AND codigo_planilla='PC-001' ORDER BY version`, ctx.p5).map((x) => x.join(':'));
    v(s.join(',') === '1:REEMPLAZADA,2:APROBADA', s.join(','));
    return { obtenido: s.join(', ') };
  });
  await caso('G26', M, 'RF 8.1', 'Anular una planilla', 'ANULADA con motivo; sin motivo → 400; anulada es final', async (v) => {
    const sin = await A.post(`/planillas/${ctx.plG2}/anular`, {});
    const r = await A.post(`/planillas/${ctx.plG2}/anular`, { motivo: 'Prueba de anulación' });
    const otra = await A.post(`/planillas/${ctx.plG2}/enviar-revision`);
    v(sin.status === 400 && r.status === 201 && otra.status === 422, `${sin.status}/${r.status}/${otra.status}`);
    return { obtenido: `sin motivo ${sin.status}; anular ${r.status}; luego enviar ${otra.status}` };
  });
  const contenido = (id) => foto(id).split('\n').map((l) => l.split('|').slice(2).join('|')).join('\n');
  await caso('G27', M, 'RF 7 snapshot histórico', 'Costo histórico no cambia al modificar el catálogo', 'Snapshots intactos tras cambiar precio, descripción y desactivar', async (v) => {
    const antes = contenido(v2);
    const antesV1 = contenido(pl);
    await A.put(`/componentes/${ctx.fg}/precios`, { idDistribuidor: ctx.dist1, costoAdquisicion: '999', moneda: 'USD' });
    await A.patch(`/componentes/${ctx.fg}`, { descripcion: 'FortiGate 50G NUEVO', costoUnitarioReferencia: '888' });
    v(contenido(v2) === antes && contenido(pl) === antesV1, 'sin cambios');
    await A.put(`/componentes/${ctx.fg}/precios`, { idDistribuidor: ctx.dist1, costoAdquisicion: '620', moneda: 'USD' });
    await A.patch(`/componentes/${ctx.fg}`, { descripcion: 'FortiGate 50G', costoUnitarioReferencia: '650' });
    return { obtenido: 'v1 y v2 sin cambios' };
  });
  await caso('G28', M, 'RF 9 fuente de verdad', 'Importes de la API = PostgreSQL = recálculo independiente (todas las planillas)', 'Sin diferencias', async (v) => {
    const ids = sql('SELECT id_planilla FROM planilla_costo').map((x) => x[0]);
    const mal = [];
    for (const id of ids) {
      const api = (await A.get(`/planillas/${id}`)).body;
      const ind = recalculoIndependiente(id);
      if (!ind.consistente || !igual(api.costoTotal, ind.totalBD) || !igual(api.costoComponentes, ind.componentesBD) || ind.localBD !== ind.localCalc) mal.push({ id, api: api.costoTotal, ...ind });
    }
    v(!mal.length, JSON.stringify(mal).slice(0, 400));
    return { obtenido: `${ids.length} planillas verificadas; inconsistentes ${mal.length}` };
  });
}

async function moduloH(ctx) {
  const A = ctx.admin;
  const M = 'H. Servicios y recursos';
  let srv;
  let tec;
  let viat;
  await caso('H01-H03', M, 'RF 8.4', 'Crear servicio por recursos y asociar varios recursos', 'servicio_recurso con 3 filas', async (v) => {
    tec = (await A.post('/componentes', { codigoComponente: 'HH-TEC', descripcion: 'Hora técnico', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '90000', monedaReferencia: 'PYG', idUnidadMedida: ctx.un.h })).body.id;
    viat = (await A.post('/componentes', { codigoComponente: 'VIAT', descripcion: 'Viático', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '40', idUnidadMedida: ctx.un['día'] })).body.id;
    srv = (await A.post('/componentes', { codigoComponente: 'SRV-INST', descripcion: 'Instalación', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: ctx.un.gl })).body.id;
    ctx.srv = srv;
    const r = await A.put(`/componentes/${srv}/recursos`, { recursos: [{ idRecurso: ctx.hhIng, cantidad: '8' }, { idRecurso: tec, cantidad: '4' }, { idRecurso: viat, cantidad: '1' }] });
    v(r.status === 200 && sql1(`SELECT count(*) FROM servicio_recurso WHERE id_servicio=:'p1'`, srv) === '3', `${r.status}`);
    return { obtenido: `servicio ${srv}` };
  });
  await caso('H04', M, 'RF 8.4 cálculo', 'Costo del servicio según recursos (PYG→USD con TC 7350)', 'Σ cantidad × (costo PYG / 7350 a 6 decimales) + 40 = 284,897960 (regla del catálogo)', async (v) => {
    const esperado = r6(D(8).mul(r6(D(180000).div(7350))).add(D(4).mul(r6(D(90000).div(7350)))).add(40));
    const c = sql1(`SELECT costo_unitario_referencia FROM componente WHERE id_componente=:'p1'`, srv);
    v(igual(c, esperado), `BD ${c} / esperado ${esperado}`);
    return { obtenido: `BD ${c}; esperado ${esperado.toFixed(6)}` };
  });
  await caso('H05', M, 'RF 8.4', 'Modificar cantidad de un recurso', 'Costo recalculado y en historial (RECALCULO_RECURSOS)', async (v) => {
    await A.put(`/componentes/${srv}/recursos`, { recursos: [{ idRecurso: ctx.hhIng, cantidad: '10' }, { idRecurso: tec, cantidad: '4' }, { idRecurso: viat, cantidad: '1' }] });
    const esperado = r6(D(10).mul(r6(D(180000).div(7350))).add(D(4).mul(r6(D(90000).div(7350)))).add(40));
    const c = sql1(`SELECT costo_unitario_referencia FROM componente WHERE id_componente=:'p1'`, srv);
    const h = sql1(`SELECT count(*) FROM historial_precio WHERE id_componente=:'p1' AND origen='RECALCULO_RECURSOS'`, srv);
    v(igual(c, esperado) && Number(h) >= 2, `BD ${c}/${esperado}; historial ${h}`);
    return { obtenido: `${c}` };
  });
  await caso('H06', M, 'RF 8.4 propagación', 'Modificar el costo de un recurso propaga al servicio', 'Servicio recalculado', async (v) => {
    await A.patch(`/componentes/${viat}`, { costoUnitarioReferencia: '50' });
    const esperado = r6(D(10).mul(r6(D(180000).div(7350))).add(D(4).mul(r6(D(90000).div(7350)))).add(50));
    const c = sql1(`SELECT costo_unitario_referencia FROM componente WHERE id_componente=:'p1'`, srv);
    v(igual(c, esperado), `${c}/${esperado}`);
    return { obtenido: c };
  });
  await caso('H07', M, 'RF 8.4', 'Servicio con costo directo', 'Sin recursos; costo propio; no admite recursos', async (v) => {
    const r = await A.put(`/componentes/${ctx.hhIng}/recursos`, { recursos: [{ idRecurso: viat, cantidad: '1' }] });
    v(r.status === 422, `${r.status}`);
    return { obtenido: resumen(r) };
  });
  await caso('H08', M, 'RF 8.4 anti-ciclos', 'Servicio asociado consigo mismo', '422 (API) y rechazo en BD', async (v) => {
    const r = await A.put(`/componentes/${srv}/recursos`, { recursos: [{ idRecurso: srv, cantidad: '1' }] });
    const e = sqlError(`INSERT INTO servicio_recurso (id_servicio, id_recurso, cantidad) VALUES (${srv}, ${srv}, 1)`);
    v(r.status === 422 && e, `${r.status}; SQL ${e}`);
    v(sql1(`SELECT count(*) FROM servicio_recurso WHERE id_servicio=:'p1'`, srv) === '3', 'recursos previos conservados tras el rechazo (rollback)');
    return { obtenido: `${r.status}; ${e}` };
  });
  await caso('H09', M, 'RF 8.4 anti-ciclos', 'Referencias circulares entre servicios (A→B→A, A→B→C→A)', '422 y estructura intacta', async (v) => {
    const b = (await A.post('/componentes', { codigoComponente: 'SRV-B', descripcion: 'B', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: ctx.un.gl })).body.id;
    const c = (await A.post('/componentes', { codigoComponente: 'SRV-C', descripcion: 'C', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: ctx.un.gl })).body.id;
    await A.put(`/componentes/${b}/recursos`, { recursos: [{ idRecurso: srv, cantidad: '1' }] });
    await A.put(`/componentes/${c}/recursos`, { recursos: [{ idRecurso: b, cantidad: '1' }] });
    const r1 = await A.put(`/componentes/${srv}/recursos`, { recursos: [{ idRecurso: ctx.hhIng, cantidad: '10' }, { idRecurso: tec, cantidad: '4' }, { idRecurso: viat, cantidad: '1' }, { idRecurso: b, cantidad: '1' }] });
    const r2 = await A.put(`/componentes/${srv}/recursos`, { recursos: [{ idRecurso: c, cantidad: '1' }] });
    v(r1.status === 422 && r2.status === 422, `${r1.status}/${r2.status}`);
    v(sql1(`SELECT count(*) FROM servicio_recurso WHERE id_servicio=:'p1'`, srv) === '3', 'estructura intacta');
    return { obtenido: `${r1.body.message} / ${r2.status}` };
  });
  await caso('H10', M, 'RF 8.4', 'Servicio incorporado a un ítem', 'Desglose de recursos copiado; unitario = suma', async (v) => {
    const pl = (await A.post(`/proyectos/${ctx.p1}/planillas`, { nombre: 'H10' })).body.id;
    ctx.plH = pl;
    const it = (await A.post(`/planillas/${pl}/items`, { descripcion: 'Instalación' })).body.items[0].id;
    const r = await A.post(`/items/${it}/componentes`, { idComponente: srv, cantidad: '2' });
    const l = r.body.items[0].componentes[0];
    const suma = l.recursos.reduce((s, x) => s.add(x.costoTotalUsd), D(0));
    v(l.recursos.length === 3 && igual(l.costoUnitarioSnapshot, suma), `${l.recursos.length} recursos; unitario ${l.costoUnitarioSnapshot} / suma ${suma}`);
    ctx.lineaSrv = l.id;
    return { obtenido: `unitario ${l.costoUnitarioSnapshot}` };
  });
  await caso('H10b', M, 'RF 9 redondeo', 'Mismo servicio: costo unitario en catálogo = en planilla (mismo TC)', 'Mismo valor con la misma regla de redondeo', async (v) => {
    const cat = sql1(`SELECT costo_unitario_referencia FROM componente WHERE id_componente=:'p1'`, srv);
    const plan = sql1(`SELECT costo_unitario_snapshot FROM item_componente WHERE id_item_componente=:'p1'`, ctx.lineaSrv);
    const ok = v(igual(cat, plan), `catálogo ${cat} vs planilla ${plan}`);
    const d = ok
      ? null
      : defecto({
          codigo: 'D-H10b',
          modulo: M,
          titulo: 'Regla de redondeo distinta para el costo de un servicio en el catálogo y en la planilla',
          descripcion: 'El catálogo calcula el servicio como Σ(cantidad × costo USD) redondeado a 6 decimales; la planilla redondea cada recurso a 4 decimales y luego suma. Con el mismo tipo de cambio, el mismo servicio tiene costos unitarios distintos.',
          pasos: '1) Servicio por recursos con recursos en PYG. 2) Comparar costo_unitario_referencia del catálogo con costo_unitario_snapshot al incorporarlo a una planilla con el mismo TC.',
          esperado: 'Mismo costo unitario',
          obtenido: `catálogo ${cat} / planilla ${plan} (diferencia ${D(plan).sub(cat).toFixed(6)} USD por unidad)`,
          severidad: 'BAJO',
          prioridad: 'Baja',
          impacto: 'Diferencias de centésimos de centavo por unidad; confunde la conciliación entre catálogo, planilla y trazabilidad.',
          recomendacion: 'Unificar la regla (una única función en el motor compartido para costo de servicio por recursos).',
        });
    return { obtenido: `catálogo ${cat} / planilla ${plan}`, defectos: d ? [d] : [] };
  });
  await caso('H11', M, 'RF 7 / 8.4 histórico', 'Costos de recursos se conservan en la planilla', 'Cambiar costo del recurso no altera la planilla', async (v) => {
    const antes = sql(`SELECT costo_unitario_usd FROM item_componente_recurso WHERE id_item_componente=:'p1' ORDER BY 1`, ctx.lineaSrv).join(',');
    await A.patch(`/componentes/${ctx.hhIng}`, { costoUnitarioReferencia: '250000' });
    const despues = sql(`SELECT costo_unitario_usd FROM item_componente_recurso WHERE id_item_componente=:'p1' ORDER BY 1`, ctx.lineaSrv).join(',');
    await A.patch(`/componentes/${ctx.hhIng}`, { costoUnitarioReferencia: '180000' });
    v(antes === despues, `${antes} vs ${despues}`);
    return { obtenido: 'desglose intacto' };
  });
  await caso('H12', M, 'RF 8.4 coherencia', 'Costo de servicio del catálogo tras registrar un nuevo tipo de cambio', 'Costo de referencia coherente con el TC vigente (o advertencia)', async (v) => {
    await A.post('/tipos-cambio', { fecha: '2026-12-02', valor: '7500', fuente: 'Auditoría' });
    const det = (await A.get(`/componentes/${srv}`)).body;
    const ok = igual(det.costoUnitarioReferencia, det.desglose.costoUnitarioUsd);
    v(ok, `catálogo ${det.costoUnitarioReferencia} vs desglose con TC vigente ${det.desglose.costoUnitarioUsd}`);
    const d = ok
      ? null
      : defecto({
          codigo: 'D-H12',
          modulo: M,
          titulo: 'El costo de referencia de servicios por recursos queda desactualizado al registrar un nuevo tipo de cambio',
          descripcion: 'El costo almacenado de un servicio POR_RECURSOS solo se recalcula al cambiar sus recursos o el costo de un recurso. Al registrar un nuevo TC, el listado del catálogo muestra un costo calculado con el TC anterior mientras la ficha (desglose) usa el vigente.',
          pasos: '1) Servicio con recursos en PYG. 2) POST /tipos-cambio con un TC distinto. 3) Comparar costo_unitario_referencia con desglose.costoUnitarioUsd.',
          esperado: 'Recalcular servicios dependientes de PYG al registrar un TC, o indicar fecha/TC del costo mostrado',
          obtenido: `catálogo ${det.costoUnitarioReferencia} USD vs desglose ${det.desglose.costoUnitarioUsd} USD (TC ${det.desglose.tipoCambio?.valor})`,
          severidad: 'MEDIO',
          prioridad: 'Media',
          impacto: 'Listados, exportación del catálogo y trazabilidad muestran un costo de referencia distinto al que se aplicará en una planilla nueva.',
          recomendacion: 'Al registrar un tipo de cambio, recalcular los servicios POR_RECURSOS con recursos en PYG (y registrar historial), o mostrar el TC usado.',
        });
    await A.post('/tipos-cambio', { fecha: '2026-12-02', valor: '7350', fuente: 'Auditoría (restaurado)' });
    return { obtenido: `catálogo ${det.costoUnitarioReferencia} / desglose ${det.desglose.costoUnitarioUsd}`, defectos: d ? [d] : [] };
  });
}

async function moduloI(ctx) {
  const A = ctx.admin;
  const M = 'I. Costos administrativos';
  // Planilla con componentes en USD conocidos: 2×1000 + 1×500 = 2500
  const b1 = (await A.post('/componentes', { codigoComponente: 'I-BIEN', descripcion: 'Bien para I', tipoComponente: 'BIEN', costoUnitarioReferencia: '1000', idUnidadMedida: ctx.un.u })).body.id;
  const s1 = (await A.post('/componentes', { codigoComponente: 'I-SERV', descripcion: 'Servicio para I', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '500', idUnidadMedida: ctx.un.gl })).body.id;
  await A.patch(`/ventas/${ctx.vPriv}`, { montoReferencial: '10000', monedaMonto: 'USD' });
  const pl = (await A.post(`/proyectos/${ctx.p5}/planillas`, { nombre: 'Planilla I' })).body.id;
  ctx.plI = pl;
  const it = (await A.post(`/planillas/${pl}/items`, { descripcion: 'Ítem I' })).body.items[0].id;
  await A.post(`/items/${it}/componentes`, { idComponente: b1, cantidad: '2' });
  const base = await A.post(`/items/${it}/componentes`, { idComponente: s1, cantidad: '1' });
  const lineaBien = base.body.items[0].componentes[0].id;
  const add = (b) => A.post(`/planillas/${pl}/costos-admin`, b);
  const B = ctx.bases;
  const tot = () => sql(`SELECT costo_gestiones, costo_administrativo_externo, costo_administrativo_interno, costo_total FROM planilla_costo WHERE id_planilla=:'p1'`, pl)[0];
  let polizaGar;
  await caso('I01', M, 'RF 9 A', 'Póliza de garantía (1 % sobre monto manual 30 000)', 'Importe 300', async (v) => {
    const r = await add({ categoria: 'GESTION', descripcion: 'Póliza garantía', tipoCalculo: 'PORCENTAJE', porcentaje: '1', idBaseCalculo: B.MONTO_MANUAL, montoBase: '30000' });
    polizaGar = r.body.costosAdmin.find((a) => a.descripcion === 'Póliza garantía').id;
    v(r.status === 201 && sql1(`SELECT importe FROM costo_administrativo WHERE id_costo_admin=:'p1'`, polizaGar) === '300.0000', `${r.status}`);
    return { obtenido: '300' };
  });
  await caso('I02', M, 'RF 9 A', 'Póliza de fiel cumplimiento (2 % sobre monto referencial de la venta 10 000 USD)', 'Importe 200', async (v) => {
    const r = await add({ categoria: 'GESTION', descripcion: 'Fiel cumplimiento', tipoCalculo: 'PORCENTAJE', porcentaje: '2', idBaseCalculo: B.MONTO_REFERENCIAL_VENTA });
    v(r.status === 201 && tot()[0] === '500.0000', `gestiones ${tot()[0]}`);
    return { obtenido: `gestiones ${tot()[0]}` };
  });
  await caso('I03', M, 'RF 9 B', 'Costo por porcentaje (externo 3 % sobre componentes+gestiones)', '(2500+500)×3 % = 90', async (v) => {
    const r = await add({ categoria: 'ADMIN_EXTERNO', descripcion: 'Externo %', tipoCalculo: 'PORCENTAJE', porcentaje: '3', idBaseCalculo: B.SUBTOTAL_CON_GESTIONES });
    v(r.status === 201 && tot()[1] === '90.0000', `externo ${tot()[1]}`);
    return { obtenido: tot()[1] };
  });
  await caso('I04', M, 'RF 9 tipo de cálculo', 'Costo por importe fijo', 'Suma 15,5 al externo', async (v) => {
    const r = await add({ categoria: 'ADMIN_EXTERNO', descripcion: 'Externo fijo', tipoCalculo: 'IMPORTE_FIJO', importe: '15.5' });
    v(r.status === 201 && tot()[1] === '105.5000', `externo ${tot()[1]}`);
    return { obtenido: tot()[1] };
  });
  await caso('I05', M, 'RF 9 tipo de cálculo', 'Importe manual (exige justificación)', 'Sin observaciones → 400; con observaciones → 201', async (v) => {
    const sin = await add({ categoria: 'ADMIN_INTERNO', descripcion: 'Manual', tipoCalculo: 'MANUAL', importe: '20' });
    const con = await add({ categoria: 'ADMIN_INTERNO', descripcion: 'Manual', tipoCalculo: 'MANUAL', importe: '20', observaciones: 'Cotización aseguradora' });
    v(sin.status === 400 && con.status === 201, `${sin.status}/${con.status}`);
    return { obtenido: `${sin.status}/${con.status}` };
  });
  await caso('I09', M, 'RF 9 C', 'Costo interno 5 % sobre subtotal con externos', '(2500+500+105,5)×5 % = 155,275', async (v) => {
    const r = await add({ categoria: 'ADMIN_INTERNO', descripcion: 'Interno %', tipoCalculo: 'PORCENTAJE', porcentaje: '5', idBaseCalculo: B.SUBTOTAL_CON_EXTERNOS });
    v(r.status === 201 && tot()[2] === '175.2750', `interno ${tot()[2]} (155,275 + 20 manual)`);
    return { obtenido: tot()[2] };
  });
  await caso('I08', M, 'RF 9 B', 'Agregar costos administrativos externos', 'Dos líneas externas suman 105,5', async (v) => {
    v(sql1(`SELECT count(*) FROM costo_administrativo WHERE id_planilla=:'p1' AND categoria='ADMIN_EXTERNO'`, pl) === '2', 'dos filas');
    return { obtenido: '2 filas' };
  });
  await caso('I10-I13', M, 'RF 9 sumas', 'Sumas por categoría y costo total', 'Totales = SQL suma de líneas = recálculo independiente', async (v) => {
    const r = recalculoIndependiente(pl);
    const t = tot();
    v(r.consistente && t.join('|') === '500.0000|105.5000|175.2750|3280.7750', `${t.join('|')}; ${JSON.stringify(r)}`);
    return { obtenido: `gestiones ${t[0]}, externo ${t[1]}, interno ${t[2]}, total ${t[3]}` };
  });
  await caso('I06', M, 'RF 9 bases configurables', 'Cambiar la base de cálculo', 'Póliza pasa a 1 % de componentes = 25; cascada recalculada', async (v) => {
    const r = await A.patch(`/costos-admin/${polizaGar}`, { categoria: 'GESTION', descripcion: 'Póliza garantía', tipoCalculo: 'PORCENTAJE', porcentaje: '1', idBaseCalculo: B.COSTO_COMPONENTES });
    const t = tot();
    // gestiones 25+200=225; ext (2725)*3%=81.75+15.5=97.25; int (2822.25)*5%=141.1125+20=161.1125; total 2500+225+97.25+161.1125
    v(r.status === 200 && t.join('|') === '225.0000|97.2500|161.1125|2983.3625', t.join('|'));
    return { obtenido: t.join(' | ') };
  });
  await caso('I07', M, 'RF 9', 'Cambiar un porcentaje', '1 % → 2 %: póliza 50', async (v) => {
    await A.patch(`/costos-admin/${polizaGar}`, { categoria: 'GESTION', descripcion: 'Póliza garantía', tipoCalculo: 'PORCENTAJE', porcentaje: '2', idBaseCalculo: B.COSTO_COMPONENTES });
    v(sql1(`SELECT importe FROM costo_administrativo WHERE id_costo_admin=:'p1'`, polizaGar) === '50.0000' && recalculoIndependiente(pl).consistente, 'recalculado');
    const aud = sql1(`SELECT count(*) FROM auditoria WHERE accion='COSTO_ADMIN_EDITADO' AND id_registro=:'p1'`, polizaGar);
    v(Number(aud) >= 2, `cambios de porcentaje auditados (${aud})`);
    return { obtenido: `importe 50; auditoría ${aud}` };
  });
  await caso('I14', M, 'Validación', 'Porcentajes inválidos (-1, 100,01, texto, 7 decimales, vacío) y base circular', 'Todos rechazados sin filas nuevas', async (v) => {
    const n0 = sql1(`SELECT count(*) FROM costo_administrativo WHERE id_planilla=:'p1'`, pl);
    const casosPct = ['-1', '100.01', 'abc', '1.1234567', ''];
    const res = [];
    for (const p of casosPct) res.push((await add({ categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'PORCENTAJE', porcentaje: p, idBaseCalculo: B.COSTO_COMPONENTES })).status);
    const circ = await add({ categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'PORCENTAJE', porcentaje: '1', idBaseCalculo: B.SUBTOTAL_CON_GESTIONES });
    const neg = await add({ categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'IMPORTE_FIJO', importe: '-5' });
    v(res.every((s) => s === 400) && circ.status === 422 && neg.status === 400, `${res.join(',')}; circular ${circ.status}; negativo ${neg.status}`);
    v(sql1(`SELECT count(*) FROM costo_administrativo WHERE id_planilla=:'p1'`, pl) === n0, 'sin filas nuevas');
    return { obtenido: `${res.join(',')}; circular ${circ.status}; importe negativo ${neg.status}` };
  });
  await caso('I15', M, 'RF 9', 'Cambio en componentes actualiza costos administrativos', 'Porcentajes recalculados al cambiar cantidad', async (v) => {
    const antes = tot()[3];
    await A.patch(`/item-componentes/${lineaBien}`, { cantidad: '3' });
    const r = recalculoIndependiente(pl);
    v(tot()[3] !== antes && r.consistente, `total ${antes} → ${tot()[3]}`);
    return { obtenido: `${antes} → ${tot()[3]}` };
  });
  await caso('I16', M, 'RF 9', 'Recalcular repetidamente no duplica importes', 'Totales y filas idénticos tras 5 recálculos', async (v) => {
    const antes = [tot().join('|'), sql1(`SELECT count(*) FROM costo_administrativo WHERE id_planilla=:'p1'`, pl)];
    for (let i = 0; i < 5; i++) await A.post(`/planillas/${pl}/actualizar-costos`);
    for (let i = 0; i < 3; i++) await A.patch(`/planillas/${pl}`, { nombre: 'Planilla I' });
    const despues = [tot().join('|'), sql1(`SELECT count(*) FROM costo_administrativo WHERE id_planilla=:'p1'`, pl)];
    v(antes.join('#') === despues.join('#'), `${antes} / ${despues}`);
    return { obtenido: despues.join(' ; ') };
  });
  await caso('I17', M, 'RF 9 consistencia', 'Fórmulas consistentes frontend/backend (mismo motor)', 'Motor compartido usado por la UI = importes de la API', async (v) => {
    const { calcularPlanilla } = await import('../../packages/shared/dist/index.js').then((m) => m.default ?? m);
    const p = (await A.get(`/planillas/${pl}`)).body;
    const r = calcularPlanilla({
      tipoCambio: p.tipoCambio,
      montoReferencialVentaUsd: '10000',
      items: p.items.map((i) => ({ estado: i.estado, componentes: i.componentes.map((c) => ({ tipo: c.tipoSnapshot, cantidad: c.cantidad, costoUnitarioUsd: c.costoUnitarioSnapshot, registroOportunidad: c.registroOportunidad })) })),
      costosAdmin: p.costosAdmin.map((a) => ({ categoria: a.categoria, tipoCalculo: a.tipoCalculo, porcentaje: a.porcentaje, estrategiaBase: a.baseCalculo?.estrategia, montoBaseManual: a.montoBase, importe: a.importe })),
    });
    v(igual(r.totales.costoTotal, p.costoTotal), `motor UI ${r.totales.costoTotal} / API ${p.costoTotal}`);
    return { obtenido: `${r.totales.costoTotal} = ${p.costoTotal}. La vista previa del diálogo de la UI se audita en la suite UI (I17-UI).` };
  });
}

async function moduloJ(ctx) {
  const A = ctx.admin;
  const M = 'J. Dashboard';
  const k = async (q = '') => (await A.get(`/dashboard${q}`)).body.kpis;
  const n = (q, ...p) => Number(sql1(q, ...p));
  await caso('J01-J02', M, 'RF 12', 'Total de proyectos y activos', 'KPI = SQL', async (v) => {
    const x = await k();
    const tot = n('SELECT count(*) FROM proyecto');
    const act = n(`SELECT count(*) FROM proyecto WHERE estado NOT IN ('CERRADO','PERDIDO','CANCELADO')`);
    v(x.totalProyectos === tot && x.proyectosActivos === act, `${x.totalProyectos}/${tot}, ${x.proyectosActivos}/${act}`);
    return { obtenido: `total ${tot}, activos ${act}` };
  });
  await caso('J03', M, 'RF 12', 'Proyectos por tipo de venta', 'KPI = SQL', async (v) => {
    const x = await k();
    const lic = n(`SELECT count(*) FROM proyecto p JOIN venta v USING(id_venta) JOIN tipo_venta t USING(id_tipo_venta) WHERE t.codigo='LICITACION'`);
    const pri = n(`SELECT count(*) FROM proyecto p JOIN venta v USING(id_venta) JOIN tipo_venta t USING(id_tipo_venta) WHERE t.codigo='VENTA_PRIVADA'`);
    v(x.licitaciones === lic && x.ventasPrivadas === pri, `${x.licitaciones}/${lic}, ${x.ventasPrivadas}/${pri}`);
    return { obtenido: `licitación ${lic}, privada ${pri}` };
  });
  await caso('J04', M, 'RF 12 filtros', 'Proyectos por entidad licitante', 'Filtro idEntidad = SQL', async (v) => {
    const x = await k(`?idEntidad=${ctx.ent.DNCP}`);
    const s = n(`SELECT count(*) FROM proyecto p JOIN venta v USING(id_venta) WHERE v.id_entidad=:'p1'`, ctx.ent.DNCP);
    v(x.totalProyectos === s, `${x.totalProyectos}/${s}`);
    return { obtenido: `${s}` };
  });
  await caso('J05-J06', M, 'RF 12', 'Planillas en revisión y aprobadas', 'KPI = SQL', async (v) => {
    const x = await k();
    const rev = n(`SELECT count(*) FROM planilla_costo WHERE estado='EN_REVISION'`);
    const apr = n(`SELECT count(*) FROM planilla_costo WHERE estado='APROBADA'`);
    v(x.planillasEnRevision === rev && x.planillasAprobadas === apr, `${x.planillasEnRevision}/${rev}, ${x.planillasAprobadas}/${apr}`);
    return { obtenido: `revisión ${rev}, aprobadas ${apr}` };
  });
  await caso('J07', M, 'RF 12', 'Costos totales (planilla activa aprobada por proyecto)', 'KPI = SQL independiente', async (v) => {
    const x = await k();
    const s = sql1(
      `SELECT coalesce(sum(costo_total),0) FROM (SELECT DISTINCT ON (id_proyecto) id_proyecto, costo_total FROM planilla_costo WHERE estado='APROBADA' ORDER BY id_proyecto, fecha_aprobacion DESC) t`,
    );
    v(igual(x.costoTotalAprobadoUsd, D(s).toFixed(2)), `${x.costoTotalAprobadoUsd}/${s}`);
    return { obtenido: `${x.costoTotalAprobadoUsd} / SQL ${s}` };
  });
  await caso('J08', M, 'RF 12 filtros', 'Filtros por empresa, estado, responsable y fecha', 'KPI = SQL para cada filtro', async (v) => {
    await A.patch(`/proyectos/${ctx.p1}`, { idResponsable: ctx.u.coo });
    const pares = [
      [`?idEmpresa=${ctx.e1}`, n(`SELECT count(*) FROM proyecto WHERE id_empresa=:'p1'`, ctx.e1)],
      ['?estado=PREVENTA', n(`SELECT count(*) FROM proyecto WHERE estado='PREVENTA'`)],
      [`?idResponsable=${ctx.u.coo}`, n(`SELECT count(*) FROM proyecto WHERE id_responsable=:'p1'`, ctx.u.coo)],
      [`?desde=2000-01-01&hasta=2000-12-31`, 0],
      [`?idTipoVenta=${ctx.tipos.VENTA_PRIVADA}`, n(`SELECT count(*) FROM proyecto p JOIN venta v USING(id_venta) WHERE v.id_tipo_venta=:'p1'`, ctx.tipos.VENTA_PRIVADA)],
    ];
    const res = [];
    for (const [q, esperado] of pares) res.push([q, (await k(q)).totalProyectos, esperado]);
    v(res.every(([, a, b]) => a === b), res.map((x) => x.join(':')).join(' '));
    return { obtenido: res.map((x) => `${x[0]} ${x[1]}/${x[2]}`).join('; ') };
  });
  await caso('J09', M, 'RF 12', 'Indicadores cambian al modificar datos', 'Crear proyecto incrementa total y pendientes de costeo', async (v) => {
    const a = await k();
    await A.post('/proyectos', { idEmpresa: ctx.e1, nombre: 'J09' });
    const b = await k();
    v(b.totalProyectos === a.totalProyectos + 1 && b.pendientesCosteo === a.pendientesCosteo + 1, `${a.totalProyectos}→${b.totalProyectos}; pendientes ${a.pendientesCosteo}→${b.pendientesCosteo}`);
    return { obtenido: `total +1, pendientes +1` };
  });
  await caso('J10', M, 'RF 12 visibilidad', 'Indicadores respetan visibilidad del usuario', 'Usuario con rol en un proyecto ve solo ese', async (v) => {
    const x = (await ctx.c.pre.get('/dashboard')).body.kpis;
    const s = n(`SELECT count(DISTINCT id_proyecto) FROM proyecto_usuario WHERE id_usuario=:'p1'`, ctx.u.pre);
    v(x.totalProyectos === s, `${x.totalProyectos}/${s}`);
    return { obtenido: `${x.totalProyectos} proyecto(s)` };
  });
}

async function moduloK(ctx) {
  const A = ctx.admin;
  const M = 'K. Exportaciones';
  // Planilla con descripción larga para probar truncamiento
  const largo = 'Descripción extensa para verificar que no se trunca en las exportaciones: ' + 'cámara IP domo 4 MP con IR 30 m, IP67, PoE, analítica básica, '.repeat(4) + 'FIN-DESCRIPCION';
  const comp = (await A.post('/componentes', { codigoComponente: 'K-LARGO', descripcion: largo.slice(0, 500), tipoComponente: 'BIEN', costoUnitarioReferencia: '123.45', idUnidadMedida: ctx.un.u })).body.id;
  const pl = ctx.plI;
  const it = (await A.post(`/planillas/${pl}/items`, { descripcion: 'Ítem con descripción larga ' + 'x'.repeat(200) + ' FIN-ITEM' })).body.items.at(-1).id;
  await A.post(`/items/${it}/componentes`, { idComponente: comp, cantidad: '3' });
  const p = (await A.get(`/planillas/${pl}`)).body;
  let xlsx;
  let pdfTexto;
  await caso('K01', M, 'RF 10 exportar', 'Exportar planilla a Excel', 'XLSX válido con nombre de archivo', async (v) => {
    const r = await A.get(`/planillas/${pl}/exportar/excel`, { bin: true });
    writeFileSync(join(EVID, 'K01-planilla.xlsx'), r.body);
    xlsx = new ExcelJS.Workbook();
    await xlsx.xlsx.load(r.body);
    v(r.status === 200 && /\.xlsx"/.test(r.headers.get('content-disposition')), r.headers.get('content-disposition'));
    return { obtenido: r.headers.get('content-disposition'), evidencia: 'auditoria/evidencias/K01-planilla.xlsx' };
  });
  await caso('K02', M, 'RF 10 exportar', 'Exportar planilla a PDF', 'PDF válido legible', async (v) => {
    const r = await A.get(`/planillas/${pl}/exportar/pdf`, { bin: true });
    writeFileSync(join(EVID, 'K02-planilla.pdf'), r.body);
    pdfTexto = execFileSync('pdftotext', ['-layout', join(EVID, 'K02-planilla.pdf'), '-'], { encoding: 'utf8' });
    v(r.status === 200 && r.body.subarray(0, 4).toString() === '%PDF' && pdfTexto.length > 200, `${r.body.length} bytes`);
    return { obtenido: `${r.body.length} bytes`, evidencia: 'auditoria/evidencias/K02-planilla.pdf' };
  });
  await caso('K03', M, 'RF 10', 'Importes del Excel = BD (cada línea y totales)', 'Coincidencia exacta', async (v) => {
    const ws = xlsx.worksheets[0];
    const lineasBD = sql(`SELECT ic.codigo_snapshot, ic.costo_total FROM item_componente ic JOIN costo_item ci USING(id_item) WHERE ci.id_planilla=:'p1'`, pl);
    const mal = [];
    for (const [cod, tot] of lineasBD) {
      let encontrada = false;
      ws.eachRow((row) => {
        if (row.getCell(2).value === cod && D(row.getCell(12).value).eq(tot)) encontrada = true;
      });
      if (!encontrada) mal.push(cod);
    }
    let totalXlsx;
    ws.eachRow((row) => {
      if (row.getCell(10).value === 'COSTO TOTAL (USD)') totalXlsx = row.getCell(12).value;
    });
    v(!mal.length && D(totalXlsx).eq(p.costoTotal), `líneas sin coincidencia: ${mal.join(',')}; total ${totalXlsx}/${p.costoTotal}`);
    return { obtenido: `${lineasBD.length} líneas; total ${totalXlsx}` };
  });
  await caso('K04', M, 'RF 10', 'Descripciones no truncadas (Excel y PDF)', 'Texto completo presente', async (v) => {
    let enXlsx = false;
    let itemXlsx = false;
    xlsx.worksheets[0].eachRow((row) => {
      if (String(row.getCell(3).value).includes('FIN-DESCRIPCION')) enXlsx = true;
      if (String(row.getCell(3).value).includes('FIN-ITEM')) itemXlsx = true;
    });
    const plano = pdfTexto.replace(/\s+/g, ' ');
    const enPdf = plano.includes('FIN-DESCRIPCION');
    const itemPdf = plano.includes('FIN-ITEM');
    v(enXlsx && itemXlsx && enPdf && itemPdf, `xlsx ${enXlsx}/${itemXlsx}; pdf ${enPdf}/${itemPdf}`);
    return { obtenido: `Excel: componente ${enXlsx}, ítem ${itemXlsx}; PDF: componente ${enPdf}, ítem ${itemPdf}` };
  });
  await caso('K05', M, 'RF 10', 'Totales del PDF = planilla original', 'Total y componentes presentes con formato es-PY', async (v) => {
    const fmt = (x) => `US$ ${new Intl.NumberFormat('es-PY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(x))}`;
    const ok = [p.costoTotal, p.costoComponentes, p.costoGestiones].map((x) => pdfTexto.includes(fmt(x)));
    v(ok.every(Boolean), `${ok.join(',')} (${fmt(p.costoTotal)})`);
    return { obtenido: `total ${fmt(p.costoTotal)} presente: ${ok[0]}` };
  });
  await caso('K06', M, 'RF 6 / 10', 'La exportación respeta permisos', 'Sin acceso al proyecto → 403; con rol de lectura → 200', async (v) => {
    const pre = await ctx.c.pre.get(`/planillas/${pl}/exportar/pdf`, { bin: true });
    const ase = await ctx.c.ase.get(`/planillas/${pl}/exportar/excel`, { bin: true });
    const sin = await ctx.c.sin.get(`/planillas/${pl}/exportar/excel`, { bin: true });
    v(pre.status === 403 && ase.status === 200 && sin.status === 403, `preventa ${pre.status}; asesor (miembro) ${ase.status}; sin roles ${sin.status}`);
    return { obtenido: `${pre.status}/${ase.status}/${sin.status}` };
  });
}

export const modulos = { F: moduloF, G: moduloG, H: moduloH, I: moduloI, J: moduloJ, K: moduloK };

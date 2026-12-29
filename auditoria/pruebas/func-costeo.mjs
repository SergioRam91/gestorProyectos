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
    `SELECT ci.id_item, ci.estado, ic.cantidad, ic.costo_unitario_snapshot, ic.costo_total, ic.tipo_snapshot,
            ic.condicion_iva, ic.tasa_iva, ic.porcentaje_credito_fiscal, ic.costo_total_local
       FROM costo_item ci LEFT JOIN item_componente ic USING (id_item) WHERE ci.id_planilla = :'p1'`,
    idPlanilla,
  );
  let comp = D(0);
  // Desglose de IVA (reingeniería): el costo INCLUYE IVA; base = costo / (1 + tasa); crédito = IVA × % acreditable
  let iva = D(0);
  let credito = D(0);
  const items = new Map();
  let lineasMal = 0;
  // Consolidación en guaraníes línea por línea (mejoras Parte 2): total Gs = suma de los subtotales Gs de línea
  let local = D(0);
  let hayLocal = false;
  const lineasUsd = [];
  for (const [idItem, estado, q, u, tot, , condicion, tasa, pctCredito, totLocal] of lineas) {
    if (!q) continue;
    const t = r4(D(q).mul(u));
    if (!t.eq(tot)) lineasMal++;
    items.set(idItem, (items.get(idItem) ?? D(0)).add(t));
    if (estado === 'ACTIVO') {
      comp = comp.add(t);
      if (totLocal !== null && totLocal !== undefined && totLocal !== '') { hayLocal = true; local = local.add(totLocal); }
      lineasUsd.push([t, totLocal]);
      if (tasa) {
        const base = condicion === 'GRAVADO' ? r4(t.div(D(1).add(D(tasa).div(100)))) : t;
        const ivaL = t.sub(base);
        iva = iva.add(ivaL);
        credito = credito.add(pctCredito ? r4(ivaL.mul(pctCredito).div(100)) : D(0));
      }
    }
  }
  const itemsMal = sql(`SELECT id_item, costo_total FROM costo_item WHERE id_planilla=:'p1'`, idPlanilla).filter(([id, t]) => !(items.get(id) ?? D(0)).eq(t)).length;
  const p = sql(
    `SELECT costo_componentes, costo_gestiones, costo_administrativo_externo, costo_administrativo_interno, costo_total, costo_total_local, tipo_cambio,
            modelo_calculo, iva_incluido, credito_fiscal, costo_economico FROM planilla_costo WHERE id_planilla=:'p1'`,
    idPlanilla,
  )[0];
  const admin = sql(`SELECT categoria, importe FROM costo_administrativo WHERE id_planilla=:'p1'`, idPlanilla);
  const suma = (cat) => admin.filter((a) => a[0] === cat).reduce((s, a) => s.add(a[1]), D(0));
  const total = comp.add(suma('GESTION')).add(suma('ADMIN_EXTERNO')).add(suma('ADMIN_INTERNO'));
  // Cada línea en Gs debe equivaler a su subtotal USD × TC (±1 Gs por el redondeo de las líneas cotizadas en PYG)
  const lineasLocalMal = hayLocal ? lineasUsd.filter(([t, l]) => l !== null && l !== undefined && l !== '' && t.mul(p[6]).sub(l).abs().gt(1)).length : 0;
  const localCalc = hayLocal
    ? local.add(suma('GESTION').add(suma('ADMIN_EXTERNO')).add(suma('ADMIN_INTERNO')).mul(p[6])).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0)
    : total.mul(p[6]).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0);
  return {
    componentesCalc: comp.toFixed(4),
    componentesBD: p[0],
    totalCalc: total.toFixed(4),
    totalBD: p[4],
    localCalc,
    lineasLocalMal,
    localBD: p[5],
    lineasMal,
    itemsMal,
    ivaCalc: iva.toFixed(4),
    ivaBD: p[8],
    creditoCalc: credito.toFixed(4),
    creditoBD: p[9],
    ivaConsistente: p[7] !== 'EJECUCION_V2' || (iva.eq(p[8]) && credito.eq(p[9]) && comp.sub(credito).eq(p[10])),
    consistente:
      lineasMal === 0 && lineasLocalMal === 0 && itemsMal === 0 && comp.eq(p[0]) && total.eq(p[4]) && suma('GESTION').eq(p[1]) && suma('ADMIN_EXTERNO').eq(p[2]) && suma('ADMIN_INTERNO').eq(p[3]) &&
      (p[7] !== 'EJECUCION_V2' || (iva.eq(p[8]) && credito.eq(p[9]) && comp.sub(credito).eq(p[10]))),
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
    // Los costos administrativos ya no existen en la planilla (reingeniería): ese endpoint responde 422
    v(ops.slice(0, 4).every((s) => s === 409) && ops[4] === 422 && /no puede modificarse/.test(e ?? ''), `API ${ops.join(',')}; SQL ${e}`);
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
  // Catálogo de recursos (separado de los componentes que se venden): ingeniero 28.800.000 / 160 h = 180.000 por hora
  const hoy = new Date().toISOString().slice(0, 10);
  let ing;
  const recurso = async (d, costo) => {
    const id = (await A.post('/recursos', d)).body.id;
    await A.post(`/recursos/${id}/costos`, { vigenteDesde: '2026-01-01', ...costo });
    return id;
  };
  await caso('H01-H03', M, 'RF 8.4 / §2', 'Crear servicio por recursos y asociar varios recursos del catálogo de recursos', 'servicio_recurso con 3 filas que referencian recursos', async (v) => {
    ing = await recurso({ codigo: 'AUD-ING', tipo: 'HUMANO', nombre: 'Hora ingeniero' }, { moneda: 'PYG', costoLaboralMensual: '28800000', horasProductivas: '160' });
    tec = await recurso({ codigo: 'AUD-TEC', tipo: 'HUMANO', nombre: 'Hora técnico' }, { moneda: 'PYG', costoLaboralMensual: '14400000', horasProductivas: '160' });
    viat = await recurso({ codigo: 'AUD-VIAT', tipo: 'OPERATIVO', nombre: 'Viático', idUnidadMedida: ctx.un['día'], condicionIva: 'NO_GRAVADO' }, { moneda: 'USD', costoUnitario: '40' });
    srv = (await A.post('/componentes', { codigoComponente: 'SRV-INST', descripcion: 'Instalación', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: ctx.un.gl })).body.id;
    ctx.srv = srv;
    const r = await A.put(`/componentes/${srv}/recursos`, { recursos: [{ idRecurso: ing, cantidad: '8' }, { idRecurso: tec, cantidad: '4' }, { idRecurso: viat, cantidad: '1' }] });
    v(r.status === 200 && sql1(`SELECT count(*) FROM servicio_recurso WHERE id_servicio=:'p1' AND id_recurso_interno IS NOT NULL`, srv) === '3', `${r.status}`);
    return { obtenido: `servicio ${srv}` };
  });
  // DEF-020: regla única (catálogo = planilla): cada recurso se redondea como una línea a 4 decimales y luego se suma
  const linea = (q, pyg) => r4(D(q).mul(r6(D(pyg).div(7350))));
  await caso('H04', M, 'RF 8.4 cálculo', 'Costo del servicio según recursos (PYG→USD con TC 7350)', 'Σ round4(cantidad × costo PYG / 7350) + 40 = 284,8980 (misma regla que la planilla)', async (v) => {
    const esperado = linea(8, 180000).add(linea(4, 90000)).add(40);
    const c = sql1(`SELECT costo_unitario_referencia FROM componente WHERE id_componente=:'p1'`, srv);
    v(igual(c, esperado), `BD ${c} / esperado ${esperado}`);
    return { obtenido: `BD ${c}; esperado ${esperado.toFixed(6)}` };
  });
  await caso('H05', M, 'RF 8.4', 'Modificar cantidad de un recurso', 'Costo recalculado y en historial (RECALCULO_RECURSOS)', async (v) => {
    await A.put(`/componentes/${srv}/recursos`, { recursos: [{ idRecurso: ing, cantidad: '10' }, { idRecurso: tec, cantidad: '4' }, { idRecurso: viat, cantidad: '1' }] });
    const esperado = linea(10, 180000).add(linea(4, 90000)).add(40);
    const c = sql1(`SELECT costo_unitario_referencia FROM componente WHERE id_componente=:'p1'`, srv);
    const h = sql1(`SELECT count(*) FROM historial_precio WHERE id_componente=:'p1' AND origen='RECALCULO_RECURSOS'`, srv);
    v(igual(c, esperado) && Number(h) >= 2, `BD ${c}/${esperado}; historial ${h}`);
    return { obtenido: `${c}` };
  });
  await caso('H06', M, 'RF 8.4 propagación', 'Nueva vigencia de costo de un recurso propaga al servicio', 'Servicio recalculado', async (v) => {
    await A.post(`/recursos/${viat}/costos`, { vigenteDesde: hoy, moneda: 'USD', costoUnitario: '50' });
    const esperado = linea(10, 180000).add(linea(4, 90000)).add(50);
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
    const r = await A.put(`/componentes/${srv}/recursos`, { recursos: [{ idComponente: srv, cantidad: '1' }] });
    const e = sqlError(`INSERT INTO servicio_recurso (id_servicio, id_recurso, cantidad) VALUES (${srv}, ${srv}, 1)`);
    v(r.status === 422 && e, `${r.status}; SQL ${e}`);
    v(sql1(`SELECT count(*) FROM servicio_recurso WHERE id_servicio=:'p1'`, srv) === '3', 'recursos previos conservados tras el rechazo (rollback)');
    return { obtenido: `${r.status}; ${e}` };
  });
  await caso('H09', M, 'RF 8.4 / §2 anti-ciclos', 'Un servicio no se compone de otros servicios ni de componentes del catálogo maestro (sin ciclos posibles)', '422 RECURSO_NO_CATALOGO y estructura intacta', async (v) => {
    const b = (await A.post('/componentes', { codigoComponente: 'SRV-B', descripcion: 'B', tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS', idUnidadMedida: ctx.un.gl })).body.id;
    const r1 = await A.put(`/componentes/${b}/recursos`, { recursos: [{ idComponente: srv, cantidad: '1' }] });
    const r2 = await A.put(`/componentes/${srv}/recursos`, { recursos: [{ idRecurso: ing, cantidad: '10' }, { idRecurso: tec, cantidad: '4' }, { idRecurso: viat, cantidad: '1' }, { idComponente: b, cantidad: '1' }] });
    v(r1.status === 422 && r2.status === 422 && r1.body.codigo === 'RECURSO_NO_CATALOGO', `${r1.status}/${r2.status} ${r1.body.codigo}`);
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
    // Nueva vigencia del costo laboral (40.000.000 / 160 = 250.000 por hora): la planilla conserva su snapshot
    await A.post(`/recursos/${ing}/costos`, { vigenteDesde: hoy, moneda: 'PYG', costoLaboralMensual: '40000000', horasProductivas: '160' });
    const despues = sql(`SELECT costo_unitario_usd FROM item_componente_recurso WHERE id_item_componente=:'p1' ORDER BY 1`, ctx.lineaSrv).join(',');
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

/**
 * Módulo I (reingeniería 2026-12): administración, pólizas y análisis financiero.
 * Reemplaza los "costos administrativos" de la planilla. Cada caso verifica con SQL independiente.
 *   ADMINISTRACIÓN INTERNA = PV BRUTO × %   ·   ADMINISTRACIÓN EXTERNA = PV NETO × %
 */
async function moduloI(ctx) {
  const A = ctx.admin;
  const M = 'I. Administración, pólizas y análisis financiero';
  // Planilla con costos en USD conocidos (IVA 10 % incluido): 2×1000 + 1×500 = 2500
  const b1 = (await A.post('/componentes', { codigoComponente: 'I-BIEN', descripcion: 'Bien para I', tipoComponente: 'BIEN', costoUnitarioReferencia: '1000', idUnidadMedida: ctx.un.u })).body.id;
  const s1 = (await A.post('/componentes', { codigoComponente: 'I-SERV', descripcion: 'Servicio para I', tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO', costoUnitarioReferencia: '500', idUnidadMedida: ctx.un.gl })).body.id;
  const pl = (await A.post(`/proyectos/${ctx.p5}/planillas`, { nombre: 'Planilla I' })).body.id;
  ctx.plI = pl;
  const it = (await A.post(`/planillas/${pl}/items`, { descripcion: 'Ítem I' })).body.items[0].id;
  await A.post(`/items/${it}/componentes`, { idComponente: b1, cantidad: '2' });
  const base = await A.post(`/items/${it}/componentes`, { idComponente: s1, cantidad: '1' });
  const lineaBien = base.body.items[0].componentes[0].id;
  const tipos = (await A.get('/finanzas/tipos-poliza')).body;
  const tipo = (c) => tipos.find((t) => t.codigo === c).id;
  const res = (id) => sql(`SELECT precio_venta_bruto, precio_venta_neto, costo_economico, costo_administrativo_interno, costo_administrativo_externo, costo_polizas,
      otros_costos_definitivos, utilidad_antes_impuestos, impuestos_definitivos, utilidad_despues_impuestos, flujo_caja, pendiente_recuperar, costo_proyecto, credito_fiscal
      FROM resultado_financiero WHERE id_analisis=:'p1'`, id)[0];
  const n = (x) => D(x ?? 0);
  /** Recálculo independiente desde las filas persistidas (no usa el motor de la aplicación). */
  const verificar = (id) => {
    const r = res(id);
    const conf = sql(`SELECT tasa_iva, porcentaje_admin_interno, admin_interno_activo, porcentaje_admin_externo, admin_externo_activo, renta_aplica, tasa_renta FROM configuracion_financiera WHERE id_analisis=:'p1'`, id)[0];
    const pvb = n(r[0]);
    const pvn = r4(pvb.div(D(1).add(n(conf[0]).div(100))));
    const ai = conf[2] === 't' ? r4(pvb.mul(conf[1]).div(100)) : D(0);
    const ae = conf[4] === 't' ? r4(pvn.mul(conf[3]).div(100)) : D(0);
    const pol = sql(`SELECT coalesce(sum(costo_calculado),0) FROM analisis_poliza WHERE id_analisis=:'p1' AND activa`, id)[0][0];
    const rai = pvn.sub(r[2]).sub(ai).sub(ae).sub(pol).sub(r[6]);
    const ir = conf[5] === 't' ? r4(Decimal.max(rai, 0).mul(conf[6]).div(100)) : D(0);
    const un = rai.sub(ir);
    const ok = pvn.eq(r[1]) && ai.eq(r[3]) && ae.eq(r[4]) && n(pol).eq(r[5]) && rai.eq(r[7]) && ir.eq(r[8]) && un.eq(r[9]);
    return { ok, pvb, pvn, ai, ae, pol: n(pol), rai, ir, un, r };
  };
  let an;
  await caso('I01', M, 'Reingeniería: costo de ejecución', 'La planilla es costo de ejecución con IVA incluido; no admite costos administrativos', 'costo_total = 2500 (sin adm. ni pólizas); IVA desglosado; endpoint de costos administrativos → 422', async (v) => {
    const r = await A.post(`/planillas/${pl}/costos-admin`, { categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'IMPORTE_FIJO', importe: '10' });
    const ind = recalculoIndependiente(pl);
    v(r.status === 422 && r.body.codigo === 'COSTOS_ADMIN_REEMPLAZADOS', `costos-admin ${r.status} ${r.body.codigo}`);
    v(ind.consistente && ind.totalBD === '2500.0000' && ind.ivaCalc === '227.2727', JSON.stringify(ind));
    return { obtenido: `total ${ind.totalBD}; IVA incluido ${ind.ivaBD} (calc. independiente ${ind.ivaCalc}); crédito ${ind.creditoBD}` };
  });
  await caso('I02', M, 'Regla 2.3/2.4', 'Administración interna sobre PV bruto y externa sobre PV neto (presupuesto USD 5.500 con IVA)', 'AI 1,5 % × 5.500 = 82,5; AE 20 % × 5.000 = 1.000; bases guardadas', async (v) => {
    const r = await A.post(`/proyectos/${ctx.p5}/analisis`, { idPlanilla: pl, nombreEscenario: 'Auditoría I', modoCalculo: 'PRESUPUESTO_CLIENTE', presupuestoCliente: '5500', moneda: 'USD' });
    an = r.body.id;
    ctx.analisisI = an;
    await A.patch(`/analisis/${an}/configuracion`, { porcentajeAdminInterno: '1.5', porcentajeAdminExterno: '20', tasaIva: '10', rentaAplica: true, tasaRenta: '10', retencionIvaAplica: false, retencionDncpAplica: false, criterioUtilidad: 'NETO_SOBRE_PRECIO_NETO', porcentajeUtilidadDeseada: '35' });
    const adm = sql(`SELECT tipo_administracion, base_calculo, base_utilizada, importe_calculado FROM administracion_financiera WHERE id_analisis=:'p1' ORDER BY tipo_administracion::text`, an);
    v(r.status === 201, `${r.status}`);
    v(adm.map((x) => x.join('|')).join(';') === 'EXTERNA|PRECIO_VENTA_NETO|5000.0000|1000.0000;INTERNA|PRECIO_VENTA_BRUTO|5500.0000|82.5000', JSON.stringify(adm));
    return { obtenido: adm.map((x) => x.join(' ')).join(' · ') };
  });
  await caso('I03', M, 'Pólizas 6.1', 'Fiel cumplimiento 30 % × 0,4 % y mantenimiento de oferta 5 % × 0,7 % sobre PV bruto', '6,6 y 1,925 (montos asegurados 1.650 y 275 no suman)', async (v) => {
    await A.post(`/analisis/${an}/polizas`, { idTipoPoliza: tipo('FIEL_CUMPLIMIENTO'), modalidadCalculo: 'PCT_PRECIO_BRUTO', porcentajeBaseAsegurada: '30', tarifaAseguradora: '0.4' });
    await A.post(`/analisis/${an}/polizas`, { idTipoPoliza: tipo('MANTENIMIENTO_OFERTA'), modalidadCalculo: 'PCT_PRECIO_BRUTO', porcentajeBaseAsegurada: '5', tarifaAseguradora: '0.7' });
    const p = sql(`SELECT costo_calculado, monto_asegurado_calculado FROM analisis_poliza WHERE id_analisis=:'p1' ORDER BY orden`, an);
    v(p.map((x) => x.join('|')).join(';') === '6.6000|1650.0000;1.9250|275.0000', JSON.stringify(p));
    return { obtenido: JSON.stringify(p) };
  });
  await caso('I04', M, 'Pólizas 6.2', 'Póliza por cotización (accidentes personales): cobertura USD 100.000, costo USD 450', 'Costo 450; total pólizas 458,525; el monto asegurado no se suma', async (v) => {
    await A.post(`/analisis/${an}/polizas`, { idTipoPoliza: tipo('ACCIDENTES_PERSONALES'), modalidadCalculo: 'COTIZACION', montoAsegurado: '100000', monedaCobertura: 'USD', costoCotizado: '450', monedaCotizacion: 'USD', vigenciaHasta: '2099-12-31' });
    const r = res(an);
    v(r[5] === '458.5250', `pólizas ${r[5]}`);
    return { obtenido: `costo pólizas ${r[5]}` };
  });
  await caso('I05', M, 'Pólizas 6.4', 'Póliza manual exige observación; modalidades validan sus datos', 'Sin observación → 400; % sin tarifa → 400; con datos → 201', async (v) => {
    const sin = await A.post(`/analisis/${an}/polizas`, { idTipoPoliza: tipo('OTRA'), modalidadCalculo: 'MANUAL', costoCotizado: '20' });
    const pct = await A.post(`/analisis/${an}/polizas`, { idTipoPoliza: tipo('OTRA'), modalidadCalculo: 'PCT_PRECIO_NETO', porcentajeBaseAsegurada: '5' });
    const con = await A.post(`/analisis/${an}/polizas`, { idTipoPoliza: tipo('OTRA'), modalidadCalculo: 'MANUAL', costoCotizado: '20', observaciones: 'Cotización telefónica' });
    v(sin.status === 400 && pct.status === 400 && con.status === 201, `${sin.status}/${pct.status}/${con.status}`);
    return { obtenido: `${sin.status}/${pct.status}/${con.status}` };
  });
  await caso('I06', M, 'Motor 10.2', 'Estado de resultados recalculado de forma independiente desde las tablas', 'PVN, AI, AE, pólizas, resultado, renta y utilidad = recálculo SQL', async (v) => {
    const x = verificar(an);
    v(x.ok, JSON.stringify({ pvn: x.pvn, ai: x.ai, ae: x.ae, pol: x.pol, rai: x.rai, ir: x.ir, un: x.un, bd: x.r }));
    return { obtenido: `PVB ${x.pvb} · PVN ${x.pvn} · AI ${x.ai} · AE ${x.ae} · pólizas ${x.pol} · RAI ${x.rai} · renta ${x.ir} · utilidad ${x.un}` };
  });
  await caso('I07', M, 'Actualización 6.5', 'Cambiar el presupuesto a 6.600: AI, AE y pólizas sobre precio se recalculan; la cotización se conserva', 'AI 99; AE 1.200; fiel 7,92; oferta 2,31; cotización 450', async (v) => {
    await A.patch(`/analisis/${an}`, { presupuestoCliente: '6600' });
    const adm = sql(`SELECT importe_calculado FROM administracion_financiera WHERE id_analisis=:'p1' ORDER BY tipo_administracion::text`, an).map((x) => x[0]);
    const p = sql(`SELECT costo_calculado FROM analisis_poliza WHERE id_analisis=:'p1' ORDER BY orden`, an).map((x) => x[0]);
    v(adm.join('|') === '1200.0000|99.0000' && p.slice(0, 3).join('|') === '7.9200|2.3100|450.0000' && verificar(an).ok, `${adm} / ${p}`);
    return { obtenido: `adm ${adm.join(', ')}; pólizas ${p.join(', ')}` };
  });
  await caso('I08', M, 'Porcentajes variables 2.5', 'Cambiar porcentajes (AE 15 %, AI 2 %, IVA 5 %)', 'Cada importe usa su base con el nuevo porcentaje; sin valores rígidos', async (v) => {
    await A.patch(`/analisis/${an}/configuracion`, { porcentajeAdminExterno: '15', porcentajeAdminInterno: '2', tasaIva: '5' });
    const x = verificar(an);
    v(x.ok && x.pvn.eq(r4(D(6600).div(1.05))) && x.ae.eq(r4(x.pvn.mul(0.15))) && x.ai.eq(r4(D(6600).mul(0.02))), JSON.stringify(x));
    await A.patch(`/analisis/${an}/configuracion`, { porcentajeAdminExterno: '20', porcentajeAdminInterno: '1.5', tasaIva: '10' });
    return { obtenido: `PVN ${x.pvn}; AI ${x.ai}; AE ${x.ae}` };
  });
  await caso('I09', M, 'Cálculo inverso 10', 'Precio por utilidad deseada 35 % del PV neto', 'Utilidad ≥ 35 % × PVN y exceso < US$ 0,01 × factor; PVB con 2 decimales', async (v) => {
    await A.patch(`/analisis/${an}`, { modoCalculo: 'UTILIDAD_DESEADA' });
    const x = verificar(an);
    const objetivo = r4(x.pvn.mul(0.35));
    v(x.ok && x.un.gte(objetivo) && x.un.sub(objetivo).lt(0.01) && x.pvb.decimalPlaces() <= 2, `UN ${x.un} / objetivo ${objetivo}; PVB ${x.pvb}`);
    return { obtenido: `PVB ${x.pvb}; utilidad ${x.un}; objetivo ${objetivo}` };
  });
  await caso('I10', M, 'Retenciones 9 y 13', 'Retención de IVA 30 % y DNCP 0,5 %: utilidad igual; flujo de caja menor; conciliación', 'utilidad sin cambio; flujo + pendiente = utilidad', async (v) => {
    await A.patch(`/analisis/${an}`, { modoCalculo: 'PRESUPUESTO_CLIENTE' });
    const antes = res(an);
    await A.patch(`/analisis/${an}/configuracion`, { retencionIvaAplica: true, porcentajeRetencionIva: '30', retencionDncpAplica: true, porcentajeRetencionDncp: '0.5' });
    const despues = res(an);
    const f = sql(`SELECT retencion_iva, retencion_dncp FROM resultado_fiscal WHERE id_analisis=:'p1'`, an)[0];
    v(antes[9] === despues[9] && n(despues[10]).lt(antes[10]) && n(despues[10]).add(despues[11]).eq(despues[9]), `UN ${antes[9]}→${despues[9]}; flujo ${antes[10]}→${despues[10]}; pendiente ${despues[11]}`);
    return { obtenido: `retención IVA ${f[0]}, DNCP ${f[1]}; utilidad ${despues[9]}; flujo ${despues[10]} + pendiente ${despues[11]}` };
  });
  await caso('I11', M, 'IVA 8.1 (criterio de crédito, mejoras Parte 3)', 'Criterio automático predeterminado = 100 % del IVA contenido; criterio heredado «según componentes»: no configurada = 0 y 100 % separa el crédito', 'Automático 227,2727; según componentes 0 → 227,2727; costo económico 2.272,7273', async (v) => {
    const auto = res(an)[13];
    await A.patch(`/analisis/${an}/configuracion`, { tratamientoCredito: 'SEGUN_COMPONENTES' });
    const c0 = res(an)[13];
    await A.patch(`/item-componentes/${lineaBien}`, { porcentajeCreditoFiscal: '100' });
    await A.patch(`/item-componentes/${base.body.items[0].componentes[1].id}`, { porcentajeCreditoFiscal: '100' });
    await A.post(`/analisis/${an}/recalcular`);
    const r = res(an);
    await A.patch(`/analisis/${an}/configuracion`, { tratamientoCredito: 'AUTOMATICO' });
    const ind = recalculoIndependiente(pl);
    v(auto === '227.2727' && c0 === '0.0000' && r[13] === '227.2727' && r[2] === '2272.7273' && ind.ivaConsistente, `automático ${auto}; según componentes ${c0}→${r[13]}; CE ${r[2]}; ${JSON.stringify(ind)}`);
    return { obtenido: `automático ${auto}; según componentes ${c0} → ${r[13]}; costo económico ${r[2]}` };
  });
  await caso('I12', M, 'Escenarios imposibles 10.3', 'AE 60 % y utilidad 45 % del PV neto', 'Se guarda sin resultado y con explicación', async (v) => {
    await A.patch(`/analisis/${an}`, { modoCalculo: 'UTILIDAD_DESEADA' });
    const r = await A.patch(`/analisis/${an}/configuracion`, { porcentajeAdminExterno: '60', porcentajeUtilidadDeseada: '45' });
    const filas = sql1(`SELECT count(*) FROM resultado_financiero WHERE id_analisis=:'p1'`, an);
    v(r.status === 200 && /imposible/i.test(r.body.errorCalculo ?? '') && filas === '0', `${r.status} ${r.body.errorCalculo}; filas ${filas}`);
    await A.patch(`/analisis/${an}/configuracion`, { porcentajeAdminExterno: '20', porcentajeUtilidadDeseada: '35' });
    await A.patch(`/analisis/${an}`, { modoCalculo: 'PRESUPUESTO_CLIENTE' });
    return { obtenido: r.body.errorCalculo };
  });
  await caso('I13', M, 'Validación', 'Porcentajes inválidos (-1, 100,01, texto, 7 decimales, vacío) y base de administración cambiada por SQL', 'API 400 sin cambios; CHECK de la BD rechaza otra base', async (v) => {
    const antes = res(an)[4];
    const st = [];
    for (const p of ['-1', '100.01', 'abc', '1.1234567', '']) st.push((await A.patch(`/analisis/${an}/configuracion`, { porcentajeAdminExterno: p })).status);
    const e = sqlError(`UPDATE configuracion_financiera SET base_admin_externo='PRECIO_VENTA_BRUTO' WHERE id_analisis=${an}`);
    v(st.every((x) => x === 400) && res(an)[4] === antes && /ck_conf_base_admin_externo/.test(e ?? ''), `${st.join(',')}; SQL ${e}`);
    return { obtenido: `${st.join(',')}; SQL: ${e}` };
  });
  await caso('I14', M, 'Costos de la planilla', 'Cambiar la cantidad de un componente: el análisis lo detecta y se recalcula', 'costosDesactualizados = true; tras recalcular el costo del proyecto es el nuevo', async (v) => {
    await A.patch(`/item-componentes/${lineaBien}`, { cantidad: '3' });
    const g = await A.get(`/analisis/${an}`);
    await A.post(`/analisis/${an}/recalcular`);
    const r = res(an);
    v(g.body.costosDesactualizados === true && r[12] === '3500.0000' && verificar(an).ok, `desactualizado ${g.body.costosDesactualizados}; costo ${r[12]}`);
    return { obtenido: `desactualizado ${g.body.costosDesactualizados}; costo ${r[12]}` };
  });
  await caso('I15', M, 'Idempotencia del cálculo', 'Recalcular 5 veces no duplica filas ni cambia importes', 'Mismas filas e importes', async (v) => {
    const foto = () => [JSON.stringify(res(an)), sql1(`SELECT count(*) FROM administracion_financiera WHERE id_analisis=:'p1'`, an), sql1(`SELECT count(*) FROM analisis_poliza WHERE id_analisis=:'p1'`, an)].join('#');
    const antes = foto();
    for (let i = 0; i < 5; i++) await A.post(`/analisis/${an}/recalcular`);
    v(foto() === antes, 'sin cambios');
    return { obtenido: 'idéntico tras 5 recálculos' };
  });
  await caso('I16', M, 'Motor único', 'Motor compartido (el que usa la UI) = resultado persistido por la API', 'Mismos importes', async (v) => {
    const { calcularDesdePrecioBruto } = await import('../../packages/shared/dist/index.js').then((m) => m.default ?? m);
    const d = (await A.get(`/analisis/${an}`)).body.resultado.detalle;
    const r = calcularDesdePrecioBruto(d.entrada, d.resultado.precio.bruto);
    v(r.resultados.utilidadNeta === d.resultado.resultados.utilidadNeta && igual(r.resultados.utilidadNeta, res(an)[9]), `${r.resultados.utilidadNeta} / ${res(an)[9]}`);
    return { obtenido: `utilidad motor ${r.resultados.utilidadNeta} = BD ${res(an)[9]}` };
  });
  await caso('I17', M, 'Simulador 15.6', 'Simular no guarda', 'Respuesta con otro resultado; BD sin cambios', async (v) => {
    const antes = JSON.stringify(res(an));
    const s = await A.post(`/analisis/${an}/simular`, { configuracion: { porcentajeAdminExterno: '10' } });
    v(s.body.guardado === false && s.body.resultado.administracion.externa.importe !== res(an)[4] && JSON.stringify(res(an)) === antes, 'no persistió');
    return { obtenido: `AE simulada ${s.body.resultado.administracion.externa.importe}; guardada ${res(an)[4]}` };
  });
  await caso('I18', M, 'Versionado 16.11', 'Aprobado inmutable (API y SQL); nueva versión deja la anterior intacta', 'API 409; trigger rechaza UPDATE; v1 idéntica tras modificar v2', async (v) => {
    await A.post(`/planillas/${pl}/enviar-revision`);
    await A.post(`/planillas/${pl}/aprobar`);
    const ap = await A.post(`/analisis/${an}/aprobar`);
    const foto = JSON.stringify(res(an));
    const api = (await A.patch(`/analisis/${an}`, { presupuestoCliente: '9999' })).status;
    const e = sqlError(`UPDATE resultado_financiero SET flujo_caja = 1 WHERE id_analisis = ${an}`);
    const v2 = await A.post(`/analisis/${an}/nueva-version`);
    await A.patch(`/analisis/${v2.body.id}/configuracion`, { porcentajeAdminExterno: '25' });
    v(ap.status === 201 && api === 409 && /no puede modificarse/.test(e ?? '') && v2.status === 201 && JSON.stringify(res(an)) === foto, `aprobar ${ap.status}; API ${api}; SQL ${e}; v2 ${v2.status}`);
    return { obtenido: `aprobado; edición API ${api}; SQL: ${e}; v2 ${v2.body.codigoAnalisis} v${v2.body.version}` };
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
  // La planilla del módulo I quedó aprobada (inmutable): se exporta una planilla propia en borrador
  const pl = (await A.post(`/proyectos/${ctx.p5}/planillas`, { nombre: 'Planilla K (exportaciones)' })).body.id;
  ctx.plK = pl;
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
      if (/^COSTO TOTAL/.test(String(row.getCell(10).value))) totalXlsx = row.getCell(12).value;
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

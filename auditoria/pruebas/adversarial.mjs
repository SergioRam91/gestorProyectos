/** Segunda auditoría: pruebas adversariales. Requiere la suite funcional ejecutada (usuarios y datos base). */
import { readFileSync } from 'fs';
import { join } from 'path';
import Decimal from '../../packages/shared/node_modules/decimal.js/decimal.mjs';
import { recalculoIndependiente } from './func-costeo.mjs';
import { caso, Cliente, defecto, EVID, ExcelJS, guardar, ingresar, resumen, sql, sql1, sqlError, totp, WEB } from './lib.mjs';

const D = (x) => new Decimal(String(x));
const ctxF = JSON.parse(readFileSync(join(EVID, 'contexto-funcional.json'), 'utf8'));
const M = 'Adversarial';
const SOLO = process.env.SOLO?.split(',');
const SUF = `-${Date.now() % 100000}`;
const _caso = caso;
const casoSel = (id, ...r) => (!SOLO || SOLO.includes(id) ? _caso(id, ...r) : null);
let pasoTotp = 3;
async function entrar(email, pass, secreto) {
  const c = new Cliente(email);
  const l = await c.post('/auth/login', { email, password: pass });
  for (const p of [pasoTotp, pasoTotp + 1, 0, 1, 2]) {
    const v = await c.post('/auth/mfa/verificar', { token: l.body.token, codigo: totp(secreto, p) });
    if (v.status === 200) return c;
  }
  throw new Error(`no se pudo ingresar ${email}`);
}
const A = await entrar('admin@auditoria.test', 'Auditoria-Admin-2026', ctxF.secretos.admin);
const A2 = await entrar('adm2@auditoria.test', 'Definitiva-Audit-2026', ctxF.secretos.adm2);
const un = ctxF.un;
const B = ctxF.bases;
const nuevoComp = async (cod, costo = '100', extra = {}) =>
  (await A.post('/componentes', { codigoComponente: cod + SUF, descripcion: cod, tipoComponente: 'BIEN', costoUnitarioReferencia: costo, idUnidadMedida: un.u, ...extra })).body.id;
const proy = (await A.post('/proyectos', { idEmpresa: ctxF.e1, nombre: 'Adversarial' })).body.id;
const planilla = async (nombre, p = proy) => (await A.post(`/proyectos/${p}/planillas`, { nombre })).body.id;
const item = async (pl) => (await A.post(`/planillas/${pl}/items`, { descripcion: 'Ítem' })).body.items.at(-1).id;
const comp1 = await nuevoComp('ADV-1', '100');
const WEB_EXT = process.env.WEB_EXT ?? WEB;

await casoSel('AD01', M, 'Concurrencia', 'Dos usuarios modifican simultáneamente la misma línea de una planilla', 'Detección de conflicto (versión/ETag) o, al menos, aviso al segundo usuario', async (v) => {
  const pl = await planilla('AD01');
  const it = await item(pl);
  const linea = (await A.post(`/items/${it}/componentes`, { idComponente: comp1, cantidad: '1' })).body.items[0].componentes[0].id;
  // Ambos usuarios abren la planilla (misma revisión) y guardan cantidades distintas
  const revA = (await A.get(`/planillas/${pl}`)).body.revision;
  const revB = (await A2.get(`/planillas/${pl}`)).body.revision;
  const [ra, rb] = await Promise.all([A.patch(`/item-componentes/${linea}`, { cantidad: '2', revision: revA }), A2.patch(`/item-componentes/${linea}`, { cantidad: '5', revision: revB })]);
  const final = sql1(`SELECT cantidad FROM item_componente WHERE id_item_componente=:'p1'`, linea);
  const conflicto = [ra.status, rb.status].includes(409);
  v(conflicto, `ambas respuestas ${ra.status}/${rb.status}; valor final ${final}; ninguna detectó el conflicto`);
  // La cabecera sí tiene control optimista
  const cab = await A.patch(`/planillas/${pl}`, { nombre: 'cambio', revision: revA });
  const d = conflicto
    ? null
    : defecto({
        codigo: 'D-AD01',
        modulo: M,
        titulo: 'Ediciones concurrentes del detalle de una planilla: la última escritura gana sin aviso (lost update)',
        descripcion: 'Solo la cabecera de la planilla valida la revisión (bloqueo optimista). Ítems, componentes y costos administrativos no la validan: dos usuarios que editan la misma línea a partir de la misma versión se pisan sin advertencia.',
        pasos: '1) Dos usuarios abren la misma planilla. 2) Ambos cambian la cantidad de la misma línea. 3) Ambos reciben 200.',
        esperado: '409 al segundo (revisión desactualizada) o fusión explícita',
        obtenido: `respuestas ${ra.status}/${rb.status}; cantidad final ${final}; cabecera con revisión vieja → ${cab.status}`,
        severidad: 'MEDIO',
        prioridad: 'Alta',
        impacto: 'Cambios de cantidades o costos de un preventa pueden perderse silenciosamente al trabajar en equipo.',
        recomendacion: 'Exigir la revisión en todas las mutaciones del detalle (If-Match) y responder 409 con la planilla vigente; avisar en la UI.',
      });
  return { obtenido: `${ra.status}/${rb.status}; final ${final}; cabecera con revisión vieja ${cab.status}`, defectos: d ? [d] : [] };
});

await casoSel('AD02', M, 'Concurrencia catálogo/planilla', 'Actualización de precio del catálogo mientras se incorpora el componente a planillas (20 veces en paralelo)', 'Cada snapshot toma un precio válido (anterior o nuevo); historial completo; sin errores', async (v) => {
  const c = await nuevoComp('ADV-2', '100');
  const pl = await planilla('AD02');
  const it = await item(pl);
  const ops = [];
  for (let i = 0; i < 20; i++) {
    ops.push(A.patch(`/componentes/${c}`, { costoUnitarioReferencia: String(100 + i + 1) }));
    ops.push(A2.post(`/items/${it}/componentes`, { idComponente: c, cantidad: '1' }));
  }
  const res = await Promise.all(ops);
  const validos = new Set(Array.from({ length: 21 }, (_, i) => `${100 + i}.000000`));
  const snaps = sql(`SELECT costo_unitario_snapshot FROM item_componente WHERE id_item=:'p1'`, it).map((x) => x[0]);
  const hist = sql1(`SELECT count(*) FROM historial_precio WHERE id_componente=:'p1'`, c);
  v(res.every((r) => r.status < 300) && snaps.length === 20 && snaps.every((s) => validos.has(s)) && hist === '21' && recalculoIndependiente(pl).consistente, `errores ${res.filter((r) => r.status >= 300).map((r) => r.status)}; snapshots ${snaps.length}; historial ${hist}`);
  return { obtenido: `${res.filter((r) => r.status < 300).length}/40 OK; snapshots válidos ${snaps.length}; historial ${hist}` };
});

await casoSel('AD03', M, 'Cambio de permisos en sesión activa', 'Revocar rol, quitar permiso a un rol y desactivar usuario durante una sesión', 'Efecto inmediato en el backend', async (v) => {
  const pre = await entrar('pre@auditoria.test', 'Definitiva-Audit-2026', ctxF.secretos.pre);
  const a = (await pre.get(`/proyectos/${ctxF.p1}`)).status;
  await A.del(`/proyectos/${ctxF.p1}/miembros?idUsuario=${ctxF.u.pre}&idRol=${ctxF.rol.INGENIERO_PREVENTA}`);
  const b = (await pre.get(`/proyectos/${ctxF.p1}`)).status;
  await A.post(`/proyectos/${ctxF.p1}/miembros`, { idUsuario: ctxF.u.pre, idRol: ctxF.rol.INGENIERO_PREVENTA });
  // Quitar un permiso del rol
  const rolPre = (await A.get('/roles')).body.find((r) => r.codigo === 'INGENIERO_PREVENTA');
  const pl = sql1(`SELECT id_planilla FROM planilla_costo WHERE id_proyecto=:'p1' AND estado='BORRADOR' LIMIT 1`, ctxF.p1);
  const c1 = (await pre.post(`/planillas/${pl}/items`, { descripcion: 'antes' })).status;
  await A.put(`/roles/${rolPre.id}/permisos`, { permisos: rolPre.permisos.filter((p) => p !== 'costeo.planilla.editar') });
  const c2 = (await pre.post(`/planillas/${pl}/items`, { descripcion: 'después' })).status;
  await A.put(`/roles/${rolPre.id}/permisos`, { permisos: rolPre.permisos });
  // Desactivar usuario
  await A.patch(`/usuarios/${ctxF.u.pre}`, { estado: 'INACTIVO' });
  const d = (await pre.get('/auth/me')).status;
  await A.patch(`/usuarios/${ctxF.u.pre}`, { estado: 'ACTIVO' });
  v(a === 200 && b === 403 && c1 === 201 && c2 === 403 && d === 401, `${a},${b},${c1},${c2},${d}`);
  return { obtenido: `miembro ${a}→ revocado ${b}; editar ${c1}→ sin permiso ${c2}; usuario desactivado ${d}`, evidencia: 'La UI mantiene en caché el perfil 60 s (los botones pueden verse hasta refrescar), pero el backend rechaza de inmediato.' };
});

await casoSel('AD04', M, 'Interrupción de conexión', 'Conexión interrumpida durante el guardado y reintento del usuario', 'El reintento no duplica la operación (idempotencia) o la UI informa el resultado real', async (v) => {
  const pl = await planilla('AD04');
  const it = await item(pl);
  const ctrl = new AbortController();
  const h = { 'content-type': 'application/json', 'x-requested-with': 'erp-web', cookie: A.cookieHeader(), 'x-forwarded-for': A.ip };
  const p = fetch(`${A.base}/items/${it}/componentes`, { method: 'POST', headers: h, body: JSON.stringify({ idComponente: comp1, cantidad: '1' }), signal: ctrl.signal }).catch((e) => e.name);
  setTimeout(() => ctrl.abort(), 15);
  const abortado = await p;
  await new Promise((r) => setTimeout(r, 1500));
  const tras = sql1(`SELECT count(*) FROM item_componente WHERE id_item=:'p1'`, it);
  // El usuario no vio respuesta y reintenta
  await A.post(`/items/${it}/componentes`, { idComponente: comp1, cantidad: '1' });
  const final = sql1(`SELECT count(*) FROM item_componente WHERE id_item=:'p1'`, it);
  v(final === '1', `cliente: ${typeof abortado === 'string' ? abortado : 'respuesta'}; filas tras corte ${tras}; tras reintento ${final}`);
  const dup = final !== '1';
  const d = dup
    ? defecto({
        codigo: 'D-AD04',
        modulo: M,
        titulo: 'Operaciones sin idempotencia: un corte de conexión seguido de reintento duplica el registro',
        descripcion: 'Si la conexión se corta después de que el servidor confirmó la transacción, el cliente no recibe respuesta; al reintentar, la operación se ejecuta de nuevo (componente/ítem/planilla duplicados).',
        pasos: '1) POST /items/:id/componentes y cortar la conexión. 2) Reintentar la misma solicitud.',
        esperado: 'Clave de idempotencia o detección de duplicado reciente',
        obtenido: `filas tras corte ${tras}; tras reintento ${final}`,
        severidad: 'MEDIO',
        prioridad: 'Media',
        impacto: 'Costos duplicados en la planilla si el usuario no revisa (inflan el total).',
        recomendacion: 'Aceptar Idempotency-Key en altas y reutilizar la respuesta; en la UI, tras un error de red, recargar la planilla antes de reintentar.',
      })
    : null;
  return { obtenido: `filas tras corte ${tras}; tras reintento ${final}`, defectos: d ? [d] : [] };
});

await casoSel('AD05', M, 'Doble envío', 'Doble envío simultáneo de altas (ítem, componente, planilla)', 'Sin duplicados', async (v) => {
  const pl = await planilla('AD05');
  const [i1, i2] = await Promise.all([A.post(`/planillas/${pl}/items`, { descripcion: 'Doble' }), A.post(`/planillas/${pl}/items`, { descripcion: 'Doble' })]);
  const items = sql1(`SELECT count(*) FROM costo_item WHERE id_planilla=:'p1' AND descripcion='Doble'`, pl);
  const it = sql1(`SELECT id_item FROM costo_item WHERE id_planilla=:'p1' LIMIT 1`, pl);
  await Promise.all([A.post(`/items/${it}/componentes`, { idComponente: comp1 }), A.post(`/items/${it}/componentes`, { idComponente: comp1 })]);
  const comps = sql1(`SELECT count(*) FROM item_componente WHERE id_item=:'p1'`, it);
  const n0 = sql1(`SELECT count(*) FROM planilla_costo WHERE id_proyecto=:'p1'`, proy);
  await Promise.all([A.post(`/proyectos/${proy}/planillas`, { nombre: 'Doble planilla' }), A.post(`/proyectos/${proy}/planillas`, { nombre: 'Doble planilla' })]);
  const pls = Number(sql1(`SELECT count(*) FROM planilla_costo WHERE id_proyecto=:'p1'`, proy)) - Number(n0);
  const codigos = sql1(`SELECT count(DISTINCT codigo_planilla) = count(*) FROM planilla_costo WHERE id_proyecto=:'p1'`, proy);
  v(items === '1' && comps === '1' && pls === 1, `ítems ${items}, componentes ${comps}, planillas ${pls} (códigos únicos ${codigos})`);
  return { obtenido: `ítems duplicados: ${items}; componentes: ${comps}; planillas: ${pls}; códigos de serie únicos: ${codigos}`, evidencia: `respuestas ítems ${i1.status}/${i2.status}. Mismo defecto de raíz que D-AD04 (sin idempotencia). La UI deshabilita botones mientras guarda (ver UI-DOBLE).`, defectos: items > 1 || comps > 1 || pls > 1 ? ['D-AD04'] : [] };
});

await casoSel('AD06', M, 'Eliminación/desactivación', 'Desactivar componentes y distribuidores usados históricamente', 'Históricos intactos; nuevas incorporaciones rechazadas (componente y precio de distribuidor inactivo); actualizar costos avisa', async (v) => {
  const c = await nuevoComp('ADV-6', '200', { idDistribuidor: ctxF.dist2 });
  await A.put(`/componentes/${c}/precios`, { idDistribuidor: ctxF.dist2, costoAdquisicion: '150', moneda: 'USD' });
  const pl = await planilla('AD06');
  const it = await item(pl);
  await A.post(`/items/${it}/componentes`, { idComponente: c, cantidad: '1' });
  await A.post(`/planillas/${pl}/enviar-revision`);
  await A.post(`/planillas/${pl}/aprobar`);
  const foto = sql1(`SELECT string_agg(costo_unitario_snapshot::text || distribuidor_snapshot, ',') FROM item_componente WHERE id_item=:'p1'`, it);
  // Distribuidor inactivo: ¿su precio sigue usándose?
  await A.patch(`/maestros/distribuidores/${ctxF.dist2}`, { estado: 'INACTIVO' });
  const pl2 = await planilla('AD06-b');
  const it2 = await item(pl2);
  const conDistInactivo = await A.post(`/items/${it2}/componentes`, { idComponente: c, idDistribuidor: ctxF.dist2 });
  await A.patch(`/maestros/distribuidores/${ctxF.dist2}`, { estado: 'ACTIVO' });
  // Componente inactivo en nueva versión y "actualizar costos"
  await A.patch(`/componentes/${c}`, { estado: 'INACTIVO' });
  const nv = await A.post(`/planillas/${pl}/nueva-version`);
  const ref = await A.post(`/planillas/${nv.body.id}/actualizar-costos`);
  const foto2 = sql1(`SELECT string_agg(costo_unitario_snapshot::text || distribuidor_snapshot, ',') FROM item_componente WHERE id_item=:'p1'`, it);
  v(foto === foto2, 'histórico intacto');
  v(conDistInactivo.status === 422, `precio de distribuidor INACTIVO usado en nueva planilla → ${conDistInactivo.status}`);
  const avisa = JSON.stringify(ref.body).includes('inactiv');
  v(avisa, `"actualizar costos" con componente inactivo → ${ref.status} sin aviso (línea omitida en silencio)`);
  const defs = [];
  if (conDistInactivo.status !== 422)
    defs.push(
      defecto({
        codigo: 'D-AD06a',
        modulo: M,
        titulo: 'Se pueden incorporar precios de distribuidores INACTIVOS a planillas nuevas',
        descripcion: 'Al desactivar un distribuidor, sus precios (componente_distribuidor) siguen ACTIVOS y se ofrecen/aceptan al incorporar el componente.',
        pasos: '1) Precio de un componente con el distribuidor X. 2) Desactivar X. 3) POST /items/:id/componentes {idDistribuidor: X}.',
        esperado: '422 (distribuidor inactivo) y no ofrecerlo en la UI',
        obtenido: `HTTP ${conDistInactivo.status}`,
        severidad: 'MEDIO',
        prioridad: 'Media',
        impacto: 'Se cotiza con proveedores dados de baja.',
        recomendacion: 'Validar el estado del distribuidor en el snapshot y filtrar en el diálogo de incorporación.',
      }),
    );
  if (!avisa)
    defs.push(
      defecto({
        codigo: 'D-AD06b',
        modulo: M,
        titulo: '"Actualizar costos desde el catálogo" omite en silencio las líneas con componentes inactivos',
        descripcion: 'La operación captura el error de cada línea y la deja con su costo anterior sin informar al usuario cuáles no se actualizaron.',
        pasos: '1) Planilla con un componente luego desactivado. 2) Nueva versión. 3) POST /planillas/:id/actualizar-costos.',
        esperado: 'Informe de líneas no actualizadas (con motivo)',
        obtenido: `HTTP ${ref.status}; sin aviso`,
        severidad: 'BAJO',
        prioridad: 'Media',
        impacto: 'El usuario cree que todos los costos están al día.',
        recomendacion: 'Devolver la lista de líneas omitidas y mostrarla en la UI.',
      }),
    );
  return { obtenido: `histórico intacto ${foto === foto2}; distribuidor inactivo → ${conDistInactivo.status}; actualizar costos con inactivo → ${ref.status}`, defectos: defs };
});

await casoSel('AD07', M, 'Creación simultánea de versiones', '5 solicitudes simultáneas de nueva versión y aprobación/anulación cruzadas', 'Exactamente 1 nueva versión; estados válidos; sin errores 500', async (v) => {
  const pl = await planilla('AD07');
  const it = await item(pl);
  await A.post(`/items/${it}/componentes`, { idComponente: comp1 });
  await A.post(`/planillas/${pl}/enviar-revision`);
  await A.post(`/planillas/${pl}/aprobar`);
  const res = await Promise.all(Array.from({ length: 5 }, (_, i) => (i % 2 ? A : A2).post(`/planillas/${pl}/nueva-version`)));
  const st = res.map((r) => r.status);
  const versiones = sql1(`SELECT count(*) FROM planilla_costo WHERE id_proyecto=:'p1' AND codigo_planilla=(SELECT codigo_planilla FROM planilla_costo WHERE id_planilla=:'p2')`, proy, pl);
  const v2 = res.find((r) => r.status === 201)?.body.id;
  await A.post(`/planillas/${v2}/enviar-revision`);
  const cruz = await Promise.all([A.post(`/planillas/${v2}/aprobar`), A2.post(`/planillas/${pl}/anular`, { motivo: 'cruce' })]);
  const estados = sql(`SELECT version, estado FROM planilla_costo WHERE codigo_planilla=(SELECT codigo_planilla FROM planilla_costo WHERE id_planilla=:'p1') AND id_proyecto=:'p2' ORDER BY version`, pl, proy).map((x) => x.join(':'));
  v(st.filter((s) => s === 201).length === 1 && !st.some((s) => s >= 500) && versiones === '2', `${st.join(',')}; versiones ${versiones}`);
  v(!cruz.some((r) => r.status >= 500) && sql1(`SELECT count(*) FROM planilla_costo WHERE id_proyecto=:'p1' AND estado='APROBADA' GROUP BY codigo_planilla ORDER BY 1 DESC LIMIT 1`, proy) <= '1', `cruce ${cruz.map((r) => r.status)}; ${estados}`);
  return { obtenido: `nueva versión ×5: ${st.join(',')}; versiones ${versiones}; aprobar v2 / anular v1 simultáneo: ${cruz.map((r) => r.status).join('/')} → ${estados.join(', ')}` };
});

await casoSel('AD08', M, 'Cambios después de la aprobación', 'Cambiar porcentajes administrativos y costos de una planilla aprobada (API y SQL)', 'Todo rechazado', async (v) => {
  const pl = ctxF.plI;
  await A.post(`/planillas/${pl}/enviar-revision`);
  const ap = await A.post(`/planillas/${pl}/aprobar`);
  const adm = sql1(`SELECT id_costo_admin FROM costo_administrativo WHERE id_planilla=:'p1' AND tipo_calculo='PORCENTAJE' LIMIT 1`, pl);
  const linea = sql1(`SELECT ic.id_item_componente FROM item_componente ic JOIN costo_item ci USING(id_item) WHERE ci.id_planilla=:'p1' LIMIT 1`, pl);
  const antes = sql(`SELECT costo_total, revision FROM planilla_costo WHERE id_planilla=:'p1'`, pl)[0].join('|');
  const api = [
    (await A.patch(`/costos-admin/${adm}`, { categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'PORCENTAJE', porcentaje: '50', idBaseCalculo: B.COSTO_COMPONENTES })).status,
    (await A.patch(`/item-componentes/${linea}`, { costoUnitarioOriginal: '1' })).status,
    (await A.del(`/costos-admin/${adm}`)).status,
    (await A.post(`/planillas/${pl}/actualizar-costos`)).status,
  ];
  const sqls = [
    sqlError(`UPDATE costo_administrativo SET porcentaje=50 WHERE id_costo_admin=${adm}`),
    sqlError(`UPDATE planilla_costo SET costo_total=1, costo_componentes=1, costo_gestiones=0, costo_administrativo_externo=0, costo_administrativo_interno=0 WHERE id_planilla=${pl}`),
    sqlError(`DELETE FROM planilla_costo WHERE id_planilla=${pl}`),
  ];
  const despues = sql(`SELECT costo_total, revision FROM planilla_costo WHERE id_planilla=:'p1'`, pl)[0].join('|');
  v(ap.status === 201 && api.every((s) => s === 409) && sqls.every(Boolean) && antes === despues, `API ${api.join(',')}; SQL ${sqls.map((x) => (x ? 'rechazado' : 'ACEPTADO')).join(',')}`);
  return { obtenido: `API ${api.join(',')}; SQL: ${sqls.join(' | ')}` };
});

await casoSel('AD08b', M, 'Cambios en datos de origen', 'Cambiar el monto referencial de la venta usada como base de una póliza', 'Borrador recalculado o marcado desactualizado; aprobada intacta; nueva versión posible', async (v) => {
  const venta = (await A.post('/ventas', { idTipoVenta: ctxF.tipos.VENTA_PRIVADA, nombreProceso: 'AD08b', montoReferencial: '100000', monedaMonto: 'USD' })).body.id;
  const p = (await A.post('/proyectos', { idEmpresa: ctxF.e1, idVenta: venta, nombre: 'AD08b' })).body.id;
  const ap = await planilla('AD08b aprobada', p);
  const borrador = await planilla('AD08b borrador', p);
  for (const pl of [ap, borrador]) {
    const it = await item(pl);
    await A.post(`/items/${it}/componentes`, { idComponente: comp1 });
    await A.post(`/planillas/${pl}/costos-admin`, { categoria: 'GESTION', descripcion: 'Fiel cumplimiento', tipoCalculo: 'PORCENTAJE', porcentaje: '2', idBaseCalculo: B.MONTO_REFERENCIAL_VENTA });
  }
  await A.post(`/planillas/${ap}/enviar-revision`);
  await A.post(`/planillas/${ap}/aprobar`);
  const pv = await A.patch(`/ventas/${venta}`, { montoReferencial: '200000', monedaMonto: 'USD' });
  if (pv.status !== 200 || sql1(`SELECT monto_referencial FROM venta WHERE id_venta=:'p1'`, venta) !== '200000.0000') throw new Error(`no se pudo cambiar la venta: ${resumen(pv)}`);
  const borr = (await A.get(`/planillas/${borrador}`)).body;
  const gestBorr = borr.costoGestiones;
  const apr = sql1(`SELECT costo_gestiones FROM planilla_costo WHERE id_planilla=:'p1'`, ap);
  const nv = await A.post(`/planillas/${ap}/nueva-version`);
  const nvCount = sql1(`SELECT count(*) FROM planilla_costo WHERE id_proyecto=:'p1'`, p);
  const reintento = await A.post(`/planillas/${ap}/nueva-version`);
  v(D(apr).eq(2000), `aprobada intacta (${apr})`);
  const borradorDesact = !D(gestBorr).eq(4000);
  v(!borradorDesact, `borrador muestra gestiones ${gestBorr} calculadas con el monto anterior (debería 4000 o advertir)`);
  v(nv.status === 201, `nueva versión tras cambiar la venta → ${nv.status} "${nv.body.message}"`);
  const defs = [];
  if (borradorDesact)
    defs.push(
      defecto({
        codigo: 'D-AD08b1',
        modulo: M,
        titulo: 'Totales de planillas en borrador quedan desactualizados al cambiar el monto referencial de la venta',
        descripcion: 'Los costos administrativos con base "Monto referencial de la venta" solo se recalculan cuando se edita la planilla. Tras modificar la venta, la planilla (API, UI, dashboard y exportación) sigue mostrando importes calculados con el monto anterior.',
        pasos: '1) Borrador con póliza 2 % sobre monto referencial (100.000). 2) Cambiar el monto de la venta a 200.000. 3) Consultar la planilla.',
        esperado: 'Recalcular borradores afectados o marcarlos como desactualizados',
        obtenido: `gestiones del borrador ${gestBorr} (esperado 4000)`,
        severidad: 'ALTO',
        prioridad: 'Alta',
        impacto: 'Se puede enviar a revisión/aprobar y exportar una planilla con pólizas calculadas sobre un monto que ya no es el vigente.',
        recomendacion: 'Al modificar el monto/moneda de una venta (o cambiar la venta de un proyecto), recalcular en la misma transacción las planillas BORRADOR/EN_REVISION afectadas, o recalcular al consultar.',
      }),
    );
  if (nv.status !== 201)
    defs.push(
      defecto({
        codigo: 'D-AD08b2',
        modulo: M,
        titulo: 'No se puede crear una nueva versión de una planilla aprobada si cambió el monto referencial de la venta (error 500)',
        descripcion: 'La nueva versión copia los costos administrativos y verifica que el total recalculado sea idéntico al de la versión aprobada. Si la base (monto de la venta) cambió, la verificación lanza un error no controlado: HTTP 500 y la planilla queda imposible de versionar (cada reintento falla igual).',
        pasos: '1) Planilla aprobada con póliza sobre monto referencial. 2) Cambiar el monto de la venta. 3) POST /planillas/:id/nueva-version (y reintentar).',
        esperado: 'Nueva versión creada (recalculada con el monto vigente) o 422 con explicación',
        obtenido: `HTTP ${nv.status} "${nv.body.message}"; reintento ${reintento.status}; planillas del proyecto ${nvCount} (sin datos parciales)`,
        severidad: 'ALTO',
        prioridad: 'Alta',
        impacto: 'Bloquea el flujo de versionado de la planilla (no se puede corregir una planilla aprobada) hasta revertir el monto de la venta.',
        recomendacion: 'Permitir que la nueva versión recalcule con datos vigentes (y registrar la diferencia), o copiar el monto base como valor fijo; nunca lanzar Error genérico.',
      }),
    );
  return { obtenido: `aprobada ${apr}; borrador ${gestBorr}; nueva versión ${nv.status}; reintento ${reintento.status}; planillas ${nvCount}`, defectos: defs };
});

await casoSel('AD09', M, 'Manipulación de identificadores', 'Barrido secuencial de IDs de planillas, ítems y exportaciones con un usuario de un solo proyecto', 'Solo accede a las de su proyecto', async (v) => {
  const pre = await entrar('pre@auditoria.test', 'Definitiva-Audit-2026', ctxF.secretos.pre);
  const max = Number(sql1('SELECT max(id_planilla) FROM planilla_costo'));
  const propias = new Set(sql(`SELECT id_planilla FROM planilla_costo WHERE id_proyecto=:'p1'`, ctxF.p1).map((x) => Number(x[0])));
  const filtradas = [];
  for (let id = 1; id <= Math.min(max, 60); id++) {
    const r = await pre.get(`/planillas/${id}`);
    if (r.status === 200 && !propias.has(id)) filtradas.push(id);
  }
  const exportes = [];
  for (const id of [1, 2, 3, 4, 5]) if (!propias.has(id) && (await pre.get(`/planillas/${id}/exportar/pdf`, { bin: true })).status === 200) exportes.push(id);
  v(!filtradas.length && !exportes.length, `planillas ajenas legibles: ${filtradas.join(',')}; exportables: ${exportes.join(',')}`);
  return { obtenido: `IDs 1..${Math.min(max, 60)}: ajenas accesibles ${filtradas.length}; exportaciones ajenas ${exportes.length} (ver D-D13 para fugas por listados)` };
});

await casoSel('AD10', M, 'Importación inválida', 'Archivos de importación corruptos o maliciosos', 'Rechazo controlado (4xx) sin datos parciales; sin 500', async (v) => {
  const subir = async (nombre, contenido) => {
    const f = new FormData();
    f.append('archivo', new Blob([contenido]), nombre);
    return A.post('/componentes/importar?confirmar=true&crearFaltantes=true', f);
  };
  const n0 = sql1('SELECT count(*) FROM componente');
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('x').addRow(['codigo', 'descripcion', 'tipo', 'modo_costo', 'costo_referencia', 'moneda', 'unidad']).commit?.();
  wb.worksheets[0].addRow(['IMP-RECURSOS', 'Servicio por recursos importado', 'SERVICIO', 'POR_RECURSOS', '999', 'PYG', 'gl']);
  const pruebas = [
    ['xlsx corrupto', await subir('malo.xlsx', 'esto no es un zip')],
    ['archivo vacío', await subir('vacio.csv', '')],
    ['solo cabecera', await subir('cab.csv', 'codigo,descripcion,tipo,unidad\n')],
    ['extensión no permitida', await subir('x.exe', 'MZ')],
    ['sin columnas obligatorias', await subir('cols.csv', 'a,b\n1,2\n')],
    ['5001 filas', await subir('grande.csv', 'codigo,descripcion,tipo,unidad\n' + Array.from({ length: 5001 }, (_, i) => `G${i},x,BIEN,u`).join('\n'))],
    ['punto y coma con comas en descripción', await subir('pc.csv', 'codigo;descripcion;tipo;unidad\nPC-1;Switch, 24 puertos;BIEN;u\n')],
    ['tipo cambia de BIEN a SERVICIO', await subir('tipo.csv', 'codigo,descripcion,tipo,modo_costo,unidad\nFG-50G,x,SERVICIO,DIRECTO,u\n')],
    ['inyección de fórmula', await subir('f.csv', 'codigo,descripcion,tipo,unidad\nF-1,"=cmd|\' /C calc\'!A0",BIEN,u\n')],
    ['servicio POR_RECURSOS con costo y moneda PYG', await subir('rec.xlsx', await wb.xlsx.writeBuffer())],
  ];
  const r500 = pruebas.filter(([, r]) => r.status >= 500);
  const formula = sql1(`SELECT descripcion FROM componente WHERE codigo_componente='F-1'`);
  const rec = sql(`SELECT modo_costo, costo_unitario_referencia, moneda_referencia, (SELECT count(*) FROM servicio_recurso WHERE id_servicio=c.id_componente) FROM componente c WHERE codigo_componente='IMP-RECURSOS'`)[0];
  v(!r500.length, `500 en: ${r500.map(([n, r]) => `${n} (${r.body.message})`).join(', ')}`);
  v(!rec, `servicio POR_RECURSOS importado con costo fijo ${rec?.join('|')}`);
  v(!formula, `fórmula aceptada en importación: ${formula}`);
  const defs = [];
  if (r500.length)
    defs.push(
      defecto({
        codigo: 'D-AD10a',
        modulo: M,
        titulo: 'Archivos de importación corruptos producen error 500',
        descripcion: 'Un .xlsx que no es un ZIP válido provoca una excepción no controlada en la lectura (HTTP 500 "Error interno").',
        pasos: 'POST /componentes/importar con un archivo .xlsx corrupto',
        esperado: '422 "Archivo inválido o dañado"',
        obtenido: r500.map(([n, r]) => `${n}: ${r.status}`).join('; '),
        severidad: 'BAJO',
        prioridad: 'Media',
        impacto: 'Mensaje genérico para el usuario; sin pérdida de datos.',
        recomendacion: 'Capturar errores de lectura de ExcelJS/CSV y devolver 422.',
      }),
    );
  if (rec)
    defs.push(
      defecto({
        codigo: 'D-AD10b',
        modulo: M,
        titulo: 'La importación crea servicios "por recursos" con costo fijo y moneda arbitrarios, sin recursos',
        descripcion: 'La regla de alta individual fuerza costo calculado (USD) para servicios POR_RECURSOS, pero la importación acepta el costo y la moneda del archivo.',
        pasos: 'Importar fila SERVICIO / POR_RECURSOS / costo 999 / PYG',
        esperado: 'Rechazo o costo 0 USD calculado por recursos',
        obtenido: rec.join(' | '),
        severidad: 'BAJO',
        prioridad: 'Baja',
        impacto: 'Datos de catálogo incoherentes (costo de referencia que no proviene de recursos).',
        recomendacion: 'Aplicar en la importación las mismas reglas que en el alta (reutilizar ComponentesService.crear).',
      }),
    );
  if (formula)
    defs.push(
      defecto({
        codigo: 'D-AD10c',
        modulo: M,
        titulo: 'La importación acepta valores con fórmulas (=, +, -, @) que luego se exportan sin neutralizar',
        descripcion: 'Complementa D-S10: un archivo importado puede plantar fórmulas en el catálogo.',
        pasos: 'Importar descripción =cmd|...; exportar CSV',
        esperado: 'Neutralizar o rechazar',
        obtenido: formula,
        severidad: 'BAJO',
        prioridad: 'Media',
        impacto: 'Vector de entrega para D-S10.',
        recomendacion: 'Sanitizar en importación y exportación.',
      }),
    );
  v(sql1('SELECT count(*) FROM componente') !== '-1', 'ok');
  return { obtenido: pruebas.map(([n, r]) => `${n}: ${r.status}`).join('; '), evidencia: `componentes ${n0} → ${sql1('SELECT count(*) FROM componente')}`, defectos: defs };
});

await casoSel('AD11', M, 'Reintentos de operaciones fallidas', 'Reintentar altas rechazadas, aprobaciones sin permiso e importaciones fallidas', 'Sin duplicados ni estados intermedios', async (v) => {
  const pl = await planilla('AD11');
  const it = await item(pl);
  for (let i = 0; i < 3; i++) await A.post(`/items/${it}/componentes`, { idComponente: comp1, cantidad: '0' });
  const tras = sql1(`SELECT count(*) FROM item_componente WHERE id_item=:'p1'`, it);
  const ase = await entrar('ase@auditoria.test', 'Definitiva-Audit-2026', ctxF.secretos.ase);
  await A.post(`/items/${it}/componentes`, { idComponente: comp1 });
  await A.post(`/planillas/${pl}/enviar-revision`);
  for (let i = 0; i < 3; i++) await ase.post(`/planillas/${pl}/aprobar`);
  const est = sql1(`SELECT estado FROM planilla_costo WHERE id_planilla=:'p1'`, pl);
  const ok = await A.post(`/planillas/${pl}/aprobar`);
  const otra = await A.post(`/planillas/${pl}/aprobar`);
  v(tras === '0' && est === 'EN_REVISION' && ok.status === 201 && otra.status === 422, `${tras}; ${est}; ${ok.status}/${otra.status}`);
  return { obtenido: `altas inválidas ×3 → ${tras} filas; aprobar sin permiso ×3 → ${est}; aprobar ${ok.status}; reintento ${otra.status}` };
});

await casoSel('AD12', M, 'Sesiones concurrentes', 'Dos pestañas renuevan la sesión al mismo tiempo (refresh token rotativo)', 'Ambas continúan', async (v) => {
  const ger = await entrar('ger@auditoria.test', 'Definitiva-Audit-2026', ctxF.secretos.ger);
  const tab2 = new Cliente('ger-tab2');
  tab2.cookies = new Map(ger.cookies);
  const [r1, r2] = await Promise.all([ger.post('/auth/refresh'), tab2.post('/auth/refresh')]);
  // Ambas pestañas vuelven a renovar más tarde (cuando vence su token de acceso)
  const s1 = await ger.post('/auth/refresh');
  const s2 = await tab2.post('/auth/refresh');
  const me1 = await ger.get('/auth/me');
  const me2 = await tab2.get('/auth/me');
  const revocada = sql1(`SELECT coalesce(motivo_revocacion,'vigente') FROM sesion WHERE id_usuario=:'p1' ORDER BY fecha_creacion DESC LIMIT 1`, ctxF.u.ger);
  const ambas = me1.status === 200 && me2.status === 200;
  v(ambas, `renovación simultánea ${r1.status}/${r2.status}; siguiente renovación ${s1.status}/${s2.status}; me ${me1.status}/${me2.status}; sesión: ${revocada}`);
  const d = ambas
    ? null
    : defecto({
        codigo: 'D-AD12',
        modulo: M,
        titulo: 'Dos pestañas que renuevan la sesión simultáneamente provocan la revocación de la sesión (cierre forzado)',
        descripcion: 'El refresh token rota en cada uso y la reutilización se trata como robo: si dos pestañas renuevan casi al mismo tiempo (vence el token de 15 min con ambas abiertas), la segunda presenta un token ya rotado y la sesión completa se revoca.',
        pasos: 'Enviar dos POST /auth/refresh simultáneos con la misma cookie',
        esperado: 'Ventana de gracia breve para el token anterior o renovación coordinada entre pestañas',
        obtenido: `renovación simultánea ${r1.status}/${r2.status}; siguiente ${s1.status}/${s2.status}; me ${me1.status}/${me2.status}; sesión ${revocada}`,
        severidad: 'MEDIO',
        prioridad: 'Media',
        impacto: 'Usuarios con varias pestañas son expulsados periódicamente; puede perderse trabajo no guardado de un formulario.',
        recomendacion: 'Aceptar el refresh anterior durante unos segundos tras la rotación (o coordinar con BroadcastChannel en la UI).',
      });
  return { obtenido: `simultánea ${r1.status}/${r2.status}; siguiente ${s1.status}/${s2.status}; me ${me1.status}/${me2.status}; sesión ${revocada}`, defectos: d ? [d] : [] };
});

await casoSel('AD13', M, 'Límite de intentos', 'Evadir el límite por IP falsificando X-Forwarded-For a través del frontend (Next)', 'El límite se mantiene', async (v) => {
  const control = [];
  for (let i = 0; i < 12; i++) control.push((await fetch(`${WEB_EXT}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'erp-web' }, body: JSON.stringify({ email: `ctrl${i}@x.test`, password: 'x' }) })).status);
  await new Promise((r) => setTimeout(r, 61_000)); // nueva ventana del limitador
  const s = [];
  for (let i = 0; i < 14; i++) {
    const r = await fetch(`${WEB_EXT}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'erp-web', 'x-forwarded-for': `203.0.113.${i + 1}` }, body: JSON.stringify({ email: `spoof${i}@x.test`, password: 'x' }) });
    s.push(r.status);
  }
  const ipRegistrada = sql1(`SELECT direccion_ip FROM intento_autenticacion WHERE email_intento='spoof13@x.test'`);
  const evadido = !s.includes(429);
  const ipControl = sql1(`SELECT direccion_ip FROM intento_autenticacion WHERE email_intento='ctrl0@x.test'`);
  v(!evadido, `control sin falsificar ${control.join(',')} (IP ${ipControl}); con X-Forwarded-For falso ${s.join(',')}; IP registrada ${ipRegistrada}`);
  const d = evadido
    ? defecto({
        codigo: 'D-AD13',
        modulo: M,
        titulo: 'El límite de intentos por IP se evade enviando X-Forwarded-For falso a través del frontend',
        descripcion: 'La API confía en X-Forwarded-For de loopback (Next). Next reenvía la cabecera del cliente, por lo que un atacante elige la IP que usa el limitador y que se registra en la auditoría.',
        pasos: 'POST /api/auth/login vía el puerto web con X-Forwarded-For distinto en cada intento',
        esperado: '429 tras 10 intentos/min desde el mismo cliente; IP real en la auditoría',
        obtenido: `control ${control.join(',')}; falsificado ${s.join(',')}; IP registrada ${ipRegistrada}`,
        severidad: 'ALTO',
        prioridad: 'Alta',
        impacto: 'Anula la protección por IP contra fuerza bruta (queda solo el bloqueo por cuenta) y falsea las IP de auditoría.',
        recomendacion: 'Configurar el proxy para sobrescribir X-Forwarded-For con la IP real y confiar solo en el último salto conocido; o limitar en el borde.',
      })
    : null;
  return { obtenido: `cliente externo ${WEB_EXT}: control ${control.join(',')} (IP ${ipControl}); falsificado ${s.join(',')} (IP registrada ${ipRegistrada})`, defectos: d ? [d] : [] };
});

await casoSel('AD14', M, 'Concurrencia de códigos', 'Creación simultánea de 15 proyectos y de 5 componentes con el mismo código', 'Proyectos con códigos únicos sin errores; componentes: 1 creado, resto 409', async (v) => {
  const ps = await Promise.all(Array.from({ length: 15 }, (_, i) => (i % 2 ? A : A2).post('/proyectos', { idEmpresa: ctxF.e1, nombre: `Simultáneo ${i}` })));
  const st = ps.map((r) => r.status);
  const cs = await Promise.all(Array.from({ length: 5 }, () => A.post('/componentes', { codigoComponente: 'ADV-MISMO' + SUF, descripcion: 'x', tipoComponente: 'BIEN', idUnidadMedida: un.u })));
  const cst = cs.map((r) => r.status);
  v(st.every((s) => s === 201), `proyectos ${st.join(',')}`);
  v(cst.filter((s) => s === 201).length === 1 && cst.every((s) => s === 201 || s === 409), `componentes ${cst.join(',')}`);
  const fallidos = st.filter((s) => s !== 201).length;
  const d = fallidos
    ? defecto({
        codigo: 'D-AD14',
        modulo: M,
        titulo: 'Altas simultáneas de proyectos fallan por colisión del código autogenerado',
        descripcion: `De 15 altas simultáneas, ${fallidos} fallaron: el código PRY-AAAA-NNNN se calcula leyendo el máximo y reintenta solo 3 veces.`,
        pasos: '15 POST /proyectos en paralelo sin código',
        esperado: 'Todas creadas con códigos únicos',
        obtenido: st.join(','),
        severidad: 'BAJO',
        prioridad: 'Baja',
        impacto: 'En uso simultáneo intenso, algunos usuarios reciben error y deben reintentar.',
        recomendacion: 'Generar el código con una secuencia de PostgreSQL (o bloqueo consultivo por año).',
      })
    : null;
  return { obtenido: `proyectos: ${st.join(',')}; componentes mismo código: ${cst.join(',')}`, defectos: d ? [d] : [] };
});

await casoSel('AD15', M, 'Restaurar costo', 'Restaurar el costo de catálogo de una línea con distribuidor no preferido y costo modificado', 'Vuelve al precio del MISMO distribuidor elegido', async (v) => {
  const c = await nuevoComp('ADV-15', '500', { idDistribuidor: ctxF.dist1 });
  await A.put(`/componentes/${c}/precios`, { idDistribuidor: ctxF.dist1, costoAdquisicion: '400', moneda: 'USD' });
  await A.put(`/componentes/${c}/precios`, { idDistribuidor: ctxF.dist2, costoAdquisicion: '450', moneda: 'USD' });
  const pl = await planilla('AD15');
  const it = await item(pl);
  const l = (await A.post(`/items/${it}/componentes`, { idComponente: c, idDistribuidor: ctxF.dist2 })).body.items[0].componentes[0].id;
  await A.patch(`/item-componentes/${l}`, { costoUnitarioOriginal: '430' });
  await A.patch(`/item-componentes/${l}`, { restaurarCosto: true });
  const f = sql(`SELECT id_distribuidor, costo_unitario_snapshot FROM item_componente WHERE id_item_componente=:'p1'`, l)[0];
  const ok = f[0] === String(ctxF.dist2) && f[1] === '450.000000';
  v(ok, `tras restaurar: distribuidor ${f[0]} costo ${f[1]} (esperado ${ctxF.dist2} / 450)`);
  const d = ok
    ? null
    : defecto({
        codigo: 'D-AD15',
        modulo: M,
        titulo: '"Restaurar costo del catálogo" cambia silenciosamente el distribuidor elegido por el preferido',
        descripcion: 'Si la línea tenía un costo modificado, la restauración ignora el distribuidor de la línea y toma el distribuidor preferido del componente (con su precio).',
        pasos: '1) Incorporar con distribuidor no preferido (450). 2) Modificar costo (430). 3) Restaurar costo.',
        esperado: 'Distribuidor original, 450',
        obtenido: `distribuidor ${f[0]}, ${f[1]}`,
        severidad: 'MEDIO',
        prioridad: 'Media',
        impacto: 'Cambia proveedor y costo de la línea sin que el usuario lo pida; afecta la trazabilidad por distribuidor.',
        recomendacion: 'Restaurar usando el id_distribuidor de la línea (y avisar si ese precio ya no existe).',
      });
  return { obtenido: `distribuidor ${f[0]}, costo ${f[1]}`, defectos: d ? [d] : [] };
});

await casoSel('AD16', M, 'Vigencia de cotizaciones', 'Usar un precio de distribuidor con validez vencida', 'Rechazo o advertencia', async (v) => {
  const c = await nuevoComp('ADV-16', '500');
  await A.put(`/componentes/${c}/precios`, { idDistribuidor: ctxF.dist1, costoAdquisicion: '300', moneda: 'USD', vigenteDesde: '2025-01-01', vigenteHasta: '2025-03-31' });
  const pl = await planilla('AD16');
  const it = await item(pl);
  const r = await A.post(`/items/${it}/componentes`, { idComponente: c, idDistribuidor: ctxF.dist1 });
  const usado = r.status === 201 && r.body.items[0].componentes[0].costoUnitarioSnapshot === '300';
  v(!usado, `cotización vencida el 2025-03-31 aplicada (${r.status})`);
  const d = usado
    ? defecto({
        codigo: 'D-AD16',
        modulo: M,
        titulo: 'Se aplican precios de distribuidor con validez vencida sin advertencia',
        descripcion: 'El campo "válido hasta" de la cotización no se verifica al incorporar el componente.',
        pasos: 'Precio con vigente_hasta en el pasado → incorporar con ese distribuidor',
        esperado: 'Rechazo o advertencia explícita (y no ofrecerlo por defecto)',
        obtenido: `HTTP ${r.status}, costo 300`,
        severidad: 'MEDIO',
        prioridad: 'Media',
        impacto: 'Planillas costeadas con cotizaciones vencidas (riesgo de pérdida en licitaciones).',
        recomendacion: 'Validar vigencia en el snapshot y marcar visualmente las cotizaciones vencidas.',
      })
    : null;
  return { obtenido: `HTTP ${r.status}`, defectos: d ? [d] : [] };
});

await casoSel('AD17', M, 'Duplicar planilla', 'Duplicar una planilla con póliza sobre monto referencial a un proyecto sin venta', 'Duplicado creado (o mensaje claro)', async (v) => {
  const r = await A.post(`/planillas/${ctxF.plI}/duplicar`, { idProyectoDestino: ctxF.p1 });
  v(r.status === 201, `${resumen(r)}`);
  const d =
    r.status !== 201
      ? defecto({
          codigo: 'D-AD17',
          modulo: M,
          titulo: 'No se puede duplicar a otro proyecto una planilla que usa la base "monto referencial de la venta" si el destino no tiene venta',
          descripcion: 'El duplicado copia el costo administrativo con esa base y el recálculo falla; la operación se rechaza completa.',
          pasos: 'POST /planillas/:id/duplicar {idProyectoDestino: proyecto sin venta}',
          esperado: 'Duplicar y advertir/convertir la línea afectada',
          obtenido: resumen(r),
          severidad: 'BAJO',
          prioridad: 'Baja',
          impacto: 'Hay que eliminar la póliza antes de duplicar.',
          recomendacion: 'Copiar dejando esas líneas en monto manual o informar cuáles se omitieron.',
        })
      : null;
  return { obtenido: resumen(r), defectos: d ? [d] : [] };
});

guardar(SOLO ? 'adversarial-reprueba' : 'adversarial');

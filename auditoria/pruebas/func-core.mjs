/** Preparación + Módulos A (empresas), B (proyectos), C (ventas y licitaciones). */
import { caso, Cliente, defecto, ingresar, resumen, sql, sql1, sqlError } from './lib.mjs';

export async function preparar(ctx) {
  ctx.admin = new Cliente('admin');
  const r = await ingresar(ctx.admin, 'admin@auditoria.test', 'Auditoria-Admin-2026');
  ctx.secretos = { admin: r.secreto };
  ctx.recuperacion = { admin: r.codigos };
  const roles = (await ctx.admin.get('/roles')).body;
  ctx.rol = Object.fromEntries(roles.map((x) => [x.codigo, x.id]));
  // Un usuario por perfil (+ uno sin roles). Contraseñas ficticias de prueba.
  const perfiles = [
    ['pre', 'Ingeniero', 'Preventa', []],
    ['ase', 'Asesor', 'Comercial', ['ASESOR_COMERCIAL']],
    ['coo', 'Coordinador', 'Proyecto', []],
    ['ger', 'Gerente', 'General', ['GERENCIA']],
    ['adm2', 'Admin', 'Secundario', ['ADMINISTRADOR']],
    ['sin', 'Sin', 'Roles', []],
  ];
  ctx.u = {};
  ctx.c = {};
  for (const [k, n, a, rs] of perfiles) {
    const u = await ctx.admin.post('/usuarios', {
      nombre: n,
      apellido: a,
      email: `${k}@auditoria.test`,
      passwordTemporal: 'Temporal-Audit-2026',
      rolesGlobales: rs.map((x) => ctx.rol[x]),
    });
    if (u.status !== 201) throw new Error(`crear usuario ${k}: ${resumen(u)}`);
    ctx.u[k] = u.body.id;
    ctx.c[k] = new Cliente(k);
    const ing = await ingresar(ctx.c[k], `${k}@auditoria.test`, 'Temporal-Audit-2026', { nuevaPassword: 'Definitiva-Audit-2026' });
    ctx.secretos[k] = ing.secreto;
    ctx.recuperacion[k] = ing.codigos;
  }
  await ctx.admin.post('/tipos-cambio', { fecha: '2026-12-01', valor: '7350', fuente: 'Auditoría' });
  ctx.tipos = Object.fromEntries((await ctx.admin.get('/tipos-venta')).body.map((t) => [t.codigo, t.id]));
  ctx.ent = Object.fromEntries((await ctx.admin.get('/entidades-licitantes')).body.map((e) => [e.nombre, e.id]));
  ctx.un = Object.fromEntries((await ctx.admin.get('/maestros/unidades')).body.map((u) => [u.abreviatura, u.id]));
  ctx.bases = Object.fromEntries((await ctx.admin.get('/bases-calculo')).body.map((b) => [b.codigo, b.id]));
}

export async function moduloA(ctx) {
  const A = ctx.admin;
  const M = 'A. Empresas';
  await caso('A01', M, 'RF 5.1 CRUD empresa', 'Crear una empresa con datos válidos', '201 y fila en PostgreSQL con los mismos datos', async (v) => {
    const r = await A.post('/empresas', { razonSocial: 'Auditoría Uno SA', nombreComercial: 'AU1', ruc: '80100001-1', direccion: 'Calle 1', telefono: '021 100', correo: 'a1@x.test' });
    v(r.status === 201, `status 201 (${r.status})`);
    ctx.e1 = r.body.id;
    const fila = sql(`SELECT razon_social, ruc, correo, estado FROM empresa WHERE id_empresa = :'p1'`, ctx.e1)[0];
    v(fila?.join('|') === 'Auditoría Uno SA|80100001-1|a1@x.test|ACTIVO', `SQL coincide (${fila?.join('|')})`);
    return { obtenido: `HTTP ${r.status}, id ${ctx.e1}`, evidencia: `SQL empresa: ${fila?.join(' | ')}` };
  });
  await caso('A02', M, 'RF 5.1', 'Consultar una empresa existente', '200 con los datos persistidos', async (v) => {
    const r = await A.get(`/empresas/${ctx.e1}`);
    v(r.status === 200 && r.body.ruc === '80100001-1', 'datos devueltos');
    return { obtenido: resumen(r) };
  });
  await caso('A03', M, 'RF 5.1', 'Editar la razón social', 'Cambio persistido y auditado con valor anterior/nuevo', async (v) => {
    const r = await A.patch(`/empresas/${ctx.e1}`, { razonSocial: 'Auditoría Uno SAE' });
    v(r.status === 200, `status ${r.status}`);
    v(sql1(`SELECT razon_social FROM empresa WHERE id_empresa=:'p1'`, ctx.e1) === 'Auditoría Uno SAE', 'SQL actualizado');
    const aud = sql1(`SELECT valor_anterior->>'razonSocial' || ' -> ' || (valor_nuevo->>'razonSocial') FROM auditoria WHERE entidad='EMPRESA' AND id_registro=:'p1' AND accion='EDITAR' ORDER BY id_auditoria DESC LIMIT 1`, ctx.e1);
    v(aud === 'Auditoría Uno SA -> Auditoría Uno SAE', `auditoría (${aud})`);
    return { obtenido: `HTTP ${r.status}`, evidencia: `auditoría: ${aud}` };
  });
  await caso('A04', M, 'RF 5.1', 'Editar el RUC', 'RUC actualizado en BD', async (v) => {
    const r = await A.patch(`/empresas/${ctx.e1}`, { ruc: '80100009-9' });
    v(r.status === 200, `status ${r.status}`);
    v(sql1(`SELECT ruc FROM empresa WHERE id_empresa=:'p1'`, ctx.e1) === '80100009-9', 'SQL ruc');
    return { obtenido: `HTTP ${r.status}` };
  });
  await caso('A05', M, 'RF 5.1 / integridad', 'Registrar empresa con RUC duplicado', '409 y sin fila nueva', async (v) => {
    const r = await A.post('/empresas', { razonSocial: 'Duplicada SA', ruc: '80100009-9' });
    v(r.status === 409, `status 409 (${r.status})`);
    v(sql1(`SELECT count(*) FROM empresa WHERE ruc='80100009-9'`) === '1', 'una sola fila con ese RUC');
    const r2 = await A.patch(`/empresas/${ctx.e1}`, { ruc: '80100009-9 ' }); // con espacio: se recorta
    return { obtenido: `${resumen(r)}; edición con espacio: HTTP ${r2.status}` };
  });
  await caso('A06', M, 'RF 5.1', 'Crear dos empresas diferentes', 'Dos filas distintas', async (v) => {
    const a = await A.post('/empresas', { razonSocial: 'Auditoría Dos SRL', ruc: '80100002-2' });
    const b = await A.post('/empresas', { razonSocial: 'Auditoría Tres SA', ruc: '80100003-3' });
    ctx.e2 = a.body.id;
    ctx.e3 = b.body.id;
    v(a.status === 201 && b.status === 201 && a.body.id !== b.body.id, 'ambas creadas');
    return { obtenido: `ids ${ctx.e2}, ${ctx.e3}` };
  });
  await caso('A07', M, 'RF 5.1 / borrado lógico', 'Desactivar una empresa', 'Estado INACTIVO; no admite nuevos proyectos', async (v) => {
    const r = await A.patch(`/empresas/${ctx.e3}`, { estado: 'INACTIVO' });
    v(r.status === 200 && sql1(`SELECT estado FROM empresa WHERE id_empresa=:'p1'`, ctx.e3) === 'INACTIVO', 'SQL INACTIVO');
    const p = await A.post('/proyectos', { idEmpresa: ctx.e3, nombre: 'No debería crearse' });
    v(p.status === 422, `nuevo proyecto rechazado (${p.status})`);
    v(sql1(`SELECT count(*) FROM empresa WHERE id_empresa=:'p1'`, ctx.e3) === '1', 'no se borró físicamente');
    return { obtenido: `desactivar HTTP ${r.status}; proyecto nuevo ${resumen(p)}` };
  });
  await caso('A08', M, 'RF 5.1', 'Desactivar empresa que tiene proyectos asociados', 'Comportamiento definido: advertencia o bloqueo, o proyectos coherentes', async (v) => {
    const p = await A.post('/proyectos', { idEmpresa: ctx.e2, nombre: 'Proyecto de empresa a desactivar' });
    const r = await A.patch(`/empresas/${ctx.e2}`, { estado: 'INACTIVO' });
    const estEmpresa = sql1(`SELECT estado FROM empresa WHERE id_empresa=:'p1'`, ctx.e2);
    const estProy = sql1(`SELECT estado FROM proyecto WHERE id_proyecto=:'p1'`, p.body.id);
    const conf = await A.patch(`/empresas/${ctx.e2}`, { estado: 'INACTIVO', confirmar: true });
    const pl = await A.post(`/proyectos/${p.body.id}/planillas`, { nombre: 'Planilla en empresa inactiva' });
    await A.patch(`/empresas/${ctx.e2}`, { estado: 'ACTIVO' });
    // Corrección DEF-018: sin confirmación responde 409 y la empresa no cambia; con confirmación se desactiva
    if (r.status === 409 && r.body.codigo === 'CONFIRMACION_REQUERIDA' && estEmpresa === 'ACTIVO' && conf.status === 200) {
      return { obtenido: `sin confirmar: 409 ${r.body.message}; empresa sigue ACTIVO; con confirmar: 200` };
    }
    v(r.status === 200, 'operación respondió');
    const d = defecto({
      codigo: 'D-A08',
      modulo: M,
      titulo: 'Desactivar una empresa con proyectos activos no advierte ni bloquea',
      descripcion: 'La empresa queda INACTIVA mientras sus proyectos siguen activos y aceptan nuevas planillas. No hay confirmación ni regla definida.',
      pasos: '1) Empresa con proyecto activo. 2) PATCH /empresas/:id {estado:INACTIVO}. 3) Crear planilla en el proyecto.',
      esperado: 'Advertencia/bloqueo o regla explícita sobre proyectos activos',
      obtenido: `Desactivación HTTP ${r.status}; proyecto sigue ${estProy}; planilla creada HTTP ${pl.status}`,
      severidad: 'BAJO',
      prioridad: 'Media',
      impacto: 'Se puede seguir costeando para clientes dados de baja sin aviso.',
      recomendacion: 'Definir la regla: impedir si hay proyectos activos o pedir confirmación indicando la cantidad de proyectos afectados.',
    });
    return { obtenido: `HTTP ${r.status}; proyecto ${estProy}; planilla HTTP ${pl.status} (permitido sin aviso)`, defectos: [d] };
  });
  await caso('A09', M, 'Manejo de errores', 'Acceder a una empresa inexistente', '404', async (v) => {
    const r = await A.get('/empresas/999999');
    const r2 = await A.get('/empresas/abc');
    v(r.status === 404, `404 (${r.status})`);
    v(r2.status === 400, `id no numérico → 400 (${r2.status})`);
    return { obtenido: `${resumen(r)}; abc → ${r2.status}` };
  });
  await caso('A10', M, 'Persistencia', 'Persistencia tras cerrar sesión y volver a ingresar', 'Mismos datos tras nuevo login', async (v) => {
    await A.post('/auth/logout');
    const fuera = await A.get(`/empresas/${ctx.e1}`);
    v(fuera.status === 401, `sin sesión → 401 (${fuera.status})`);
    // Nuevo ingreso con código de recuperación (el TOTP actual ya se usó)
    const l = await A.post('/auth/login', { email: 'admin@auditoria.test', password: 'Auditoria-Admin-2026' });
    const ver = await A.post('/auth/mfa/verificar', { token: l.body.token, codigoRecuperacion: ctx.recuperacion.admin.shift() });
    const r = await A.get(`/empresas/${ctx.e1}`);
    v(ver.status === 200 && r.status === 200 && r.body.razonSocial === 'Auditoría Uno SAE', 'datos persistidos');
    return { obtenido: `logout→${fuera.status}; reingreso ${ver.status}; empresa "${r.body.razonSocial}"` };
  });
}

export async function moduloB(ctx) {
  const A = ctx.admin;
  const M = 'B. Proyectos';
  await caso('B01', M, 'RF 5.2', 'Crear proyecto asociado a una empresa', '201, código autogenerado, FK a empresa', async (v) => {
    const r = await A.post('/proyectos', { idEmpresa: ctx.e1, nombre: 'Proyecto B01', estado: 'PREVENTA' });
    v(r.status === 201, `201 (${r.status})`);
    ctx.p1 = r.body.id;
    const f = sql(`SELECT id_empresa, codigo_proyecto, creado_por FROM proyecto WHERE id_proyecto=:'p1'`, ctx.p1)[0];
    v(f?.[0] === String(ctx.e1) && /^PRY-\d{4}-\d{4}$/.test(f?.[1]), `FK y código (${f?.join('|')})`);
    return { obtenido: `id ${ctx.p1}`, evidencia: `SQL: ${f?.join(' | ')}` };
  });
  await caso('B02', M, 'RF 5.2 (1:N)', 'Crear varios proyectos para una misma empresa', 'N proyectos con la misma empresa', async (v) => {
    const a = await A.post('/proyectos', { idEmpresa: ctx.e1, nombre: 'Proyecto B02-a' });
    const b = await A.post('/proyectos', { idEmpresa: ctx.e1, nombre: 'Proyecto B02-b' });
    ctx.p2 = a.body.id;
    ctx.p3 = b.body.id;
    const n = sql1(`SELECT count(*) FROM proyecto WHERE id_empresa=:'p1'`, ctx.e1);
    v(n === '3', `3 proyectos (${n})`);
    return { obtenido: `${n} proyectos de la empresa ${ctx.e1}` };
  });
  await caso('B03', M, 'Validación', 'Crear proyecto sin empresa', '400 y nada guardado', async (v) => {
    const antes = sql1('SELECT count(*) FROM proyecto');
    const r = await A.post('/proyectos', { nombre: 'Sin empresa' });
    const r2 = await A.post('/proyectos', { idEmpresa: 999999, nombre: 'Empresa inexistente' });
    v(r.status === 400, `sin empresa → 400 (${r.status})`);
    v(r2.status === 422, `empresa inexistente → 422 (${r2.status})`);
    v(sql1('SELECT count(*) FROM proyecto') === antes, 'sin filas nuevas');
    return { obtenido: `${resumen(r)}; inexistente ${r2.status}` };
  });
  await caso('B04', M, 'RF 5.2', 'Crear proyecto sin venta asociada', 'id_venta NULL y válido', async (v) => {
    v(sql1(`SELECT id_venta IS NULL FROM proyecto WHERE id_proyecto=:'p1'`, ctx.p1) === 't', 'id_venta NULL');
    return { obtenido: 'proyecto B01 sin venta' };
  });
  await caso('B05', M, 'RF 5.2 / 5.3', 'Crear proyecto con venta asociada', 'FK id_venta guardada', async (v) => {
    const vta = await A.post('/ventas', { idTipoVenta: ctx.tipos.VENTA_PRIVADA, nombreProceso: 'Venta B05' });
    ctx.vPriv = vta.body.id;
    const r = await A.post('/proyectos', { idEmpresa: ctx.e1, idVenta: ctx.vPriv, nombre: 'Proyecto B05 con venta' });
    ctx.p5 = r.body.id;
    v(r.status === 201 && sql1(`SELECT id_venta FROM proyecto WHERE id_proyecto=:'p1'`, ctx.p5) === String(ctx.vPriv), 'FK venta');
    return { obtenido: `proyecto ${ctx.p5} → venta ${ctx.vPriv}` };
  });
  await caso('B06', M, 'RF 5.2', 'Modificar información del proyecto', 'Campos persistidos y auditados', async (v) => {
    const r = await A.patch(`/proyectos/${ctx.p1}`, { descripcion: 'Descripción editada', prioridad: 'ALTA', fechaInicio: '2026-12-01', fechaCierre: '2027-03-31' });
    const f = sql(`SELECT descripcion, prioridad, fecha_inicio, fecha_cierre FROM proyecto WHERE id_proyecto=:'p1'`, ctx.p1)[0];
    v(r.status === 200 && f.join('|') === 'Descripción editada|ALTA|2026-12-01|2027-03-31', `SQL (${f.join('|')})`);
    const fechas = await A.patch(`/proyectos/${ctx.p1}`, { fechaCierre: '2026-01-01' });
    v(fechas.status === 422, `cierre < inicio rechazado (${fechas.status})`);
    return { obtenido: `HTTP ${r.status}; fechas inválidas ${fechas.status}` };
  });
  await caso('B07', M, 'RF 5.2 / auditoría', 'Cambiar el estado del proyecto', 'Estado cambiado y auditado como CAMBIO_ESTADO', async (v) => {
    const r = await A.patch(`/proyectos/${ctx.p2}`, { estado: 'ADJUDICADO' });
    const aud = sql1(`SELECT accion FROM auditoria WHERE entidad='PROYECTO' AND id_registro=:'p1' ORDER BY id_auditoria DESC LIMIT 1`, ctx.p2);
    v(r.status === 200 && aud === 'CAMBIO_ESTADO', `auditado (${aud})`);
    const inval = await A.patch(`/proyectos/${ctx.p2}`, { estado: 'INVENTADO' });
    v(inval.status === 400, `estado inválido → 400 (${inval.status})`);
    return { obtenido: `HTTP ${r.status}, auditoría ${aud}, inválido ${inval.status}` };
  });
  await caso('B08', M, 'Consultas', 'Consultar proyectos por empresa', 'Solo los de esa empresa; total = SQL', async (v) => {
    const r = await A.get(`/proyectos?idEmpresa=${ctx.e1}&pageSize=100`);
    const s = sql1(`SELECT count(*) FROM proyecto WHERE id_empresa=:'p1'`, ctx.e1);
    v(r.body.total === Number(s) && r.body.datos.every((p) => p.idEmpresa === ctx.e1), `API ${r.body.total} = SQL ${s}`);
    return { obtenido: `API ${r.body.total}, SQL ${s}` };
  });
  await caso('B09', M, 'Consultas', 'Consultar proyectos por estado', 'Total = SQL por estado', async (v) => {
    const r = await A.get(`/proyectos?estado=PREVENTA&pageSize=100`);
    const s = sql1(`SELECT count(*) FROM proyecto WHERE estado='PREVENTA'`);
    v(r.body.total === Number(s) && r.body.datos.every((p) => p.estado === 'PREVENTA'), `API ${r.body.total} = SQL ${s}`);
    return { obtenido: `API ${r.body.total}, SQL ${s}` };
  });
  await caso('B10', M, 'Regla 17: sin borrado físico', 'Eliminar físicamente un proyecto con información relacionada', 'Sin endpoint de borrado; la BD rechaza DELETE', async (v) => {
    const r = await A.del(`/proyectos/${ctx.p1}`);
    const e = sqlError(`DELETE FROM proyecto WHERE id_proyecto=${ctx.p1}`);
    v(r.status === 404, `sin endpoint DELETE (${r.status})`);
    v(/no se eliminan físicamente/.test(e ?? ''), `trigger (${e})`);
    return { obtenido: `API ${r.status}; SQL: ${e}` };
  });
  await caso('B11', M, 'Integridad 1:N', 'Proyectos de una empresa no aparecen asociados a otra', 'Ningún proyecto de e1 aparece filtrando por e2', async (v) => {
    const r = await A.get(`/proyectos?idEmpresa=${ctx.e2}&pageSize=100`);
    v(!r.body.datos.some((p) => [ctx.p1, ctx.p2, ctx.p3].includes(p.id)), 'sin cruces');
    const huerf = sql1('SELECT count(*) FROM proyecto p LEFT JOIN empresa e USING (id_empresa) WHERE e.id_empresa IS NULL');
    v(huerf === '0', `sin proyectos huérfanos (${huerf})`);
    return { obtenido: `e2 tiene ${r.body.total} proyectos; huérfanos ${huerf}` };
  });
  await caso('B12', M, 'Persistencia', 'Persistencia de proyectos (lectura independiente)', 'Datos de API = SQL', async (v) => {
    const r = await A.get(`/proyectos/${ctx.p1}`);
    const s = sql(`SELECT codigo_proyecto, nombre, prioridad FROM proyecto WHERE id_proyecto=:'p1'`, ctx.p1)[0];
    v([r.body.codigoProyecto, r.body.nombre, r.body.prioridad].join('|') === s.join('|'), 'coinciden');
    return { obtenido: s.join(' | ') };
  });
}

export async function moduloC(ctx) {
  const A = ctx.admin;
  const M = 'C. Ventas y licitaciones';
  await caso('C01', M, 'RF 5.3', 'Crear una venta privada', '201, sin entidad', async (v) => {
    const r = await A.post('/ventas', { idTipoVenta: ctx.tipos.VENTA_PRIVADA, nombreProceso: 'Venta privada C01', montoReferencial: '150000', monedaMonto: 'USD' });
    v(r.status === 201 && r.body.idEntidad === null, `201 (${r.status})`);
    return { obtenido: resumen(r) };
  });
  await caso('C02', M, 'RF 5.3', 'Crear una venta tipo licitación', '201 con entidad; sin entidad → rechazo', async (v) => {
    const sin = await A.post('/ventas', { idTipoVenta: ctx.tipos.LICITACION, nombreProceso: 'Licitación sin entidad' });
    const r = await A.post('/ventas', { idTipoVenta: ctx.tipos.LICITACION, idEntidad: ctx.ent.DNCP, numeroReferencia: 'ID 1', nombreProceso: 'Licitación C02', montoReferencial: '1250000000', monedaMonto: 'PYG' });
    ctx.vLic = r.body.id;
    v(sin.status === 422, `sin entidad → 422 (${sin.status})`);
    v(r.status === 201, `con entidad → 201 (${r.status})`);
    return { obtenido: `sin entidad ${sin.status}; con entidad ${r.status}` };
  });
  const entidades = ['DNCP', 'ITAIPU', 'PTI', 'TESAI', 'BID', 'UPNP', 'UNOPS', 'CONATEL'];
  for (const [i, e] of entidades.entries()) {
    await caso(`C${String(i + 3).padStart(2, '0')}`, M, 'RF 5.3 entidades iniciales', `Asociar una licitación a ${e}`, `Venta con id_entidad de ${e}`, async (v) => {
      const r = await A.post('/ventas', { idTipoVenta: ctx.tipos.LICITACION, idEntidad: ctx.ent[e], numeroReferencia: `REF-${e}`, nombreProceso: `Licitación ${e}` });
      const s = sql1(`SELECT el.nombre FROM venta v JOIN entidad_licitante el USING (id_entidad) WHERE v.id_venta=:'p1'`, r.body.id);
      v(r.status === 201 && s === e, `SQL entidad ${s}`);
      return { obtenido: `HTTP ${r.status}; entidad en BD: ${s}` };
    });
  }
  await caso('C11', M, 'Validación', 'Crear venta con tipo inválido', '400/422 sin fila', async (v) => {
    const antes = sql1('SELECT count(*) FROM venta');
    const a = await A.post('/ventas', { idTipoVenta: 99999, nombreProceso: 'x' });
    const b = await A.post('/ventas', { idTipoVenta: 'LICITACION', nombreProceso: 'x' });
    v(a.status === 422 && b.status === 400, `tipo inexistente ${a.status}, tipo texto ${b.status}`);
    v(sql1('SELECT count(*) FROM venta') === antes, 'sin filas nuevas');
    return { obtenido: `${a.status} / ${b.status}` };
  });
  await caso('C12', M, 'RF 5.3 entidad opcional en privada', 'Asociar entidad licitante a una venta privada', 'Según regla: entidad opcional (se admite)', async (v) => {
    const r = await A.post('/ventas', { idTipoVenta: ctx.tipos.VENTA_PRIVADA, idEntidad: ctx.ent.PTI, nombreProceso: 'Privada con entidad' });
    v(r.status === 201, `admitida (${r.status})`);
    return { obtenido: `${r.status}: la regla definida solo hace la entidad OPCIONAL en ventas privadas; se admite` };
  });
  await caso('C13', M, 'RF 5.3', 'Modificar una venta', 'Persistido; licitación sin entidad rechazada al editar', async (v) => {
    const r = await A.patch(`/ventas/${ctx.vLic}`, { estado: 'PRESENTADA', fechaCierre: '2027-01-15' });
    v(r.status === 200 && sql1(`SELECT estado FROM venta WHERE id_venta=:'p1'`, ctx.vLic) === 'PRESENTADA', 'estado');
    const quitar = await A.patch(`/ventas/${ctx.vLic}`, { idEntidad: null });
    v(quitar.status === 422, `quitar entidad a licitación → 422 (${quitar.status})`);
    return { obtenido: `HTTP ${r.status}; quitar entidad ${quitar.status}` };
  });
  await caso('C14', M, 'RF 5.3 relación 1:N', 'Relación proyecto–venta (una venta, varios proyectos)', 'Venta lista sus proyectos = SQL', async (v) => {
    await A.patch(`/proyectos/${ctx.p2}`, { idVenta: ctx.vLic });
    await A.patch(`/proyectos/${ctx.p3}`, { idVenta: ctx.vLic });
    const r = await A.get(`/ventas/${ctx.vLic}`);
    const s = sql1(`SELECT count(*) FROM proyecto WHERE id_venta=:'p1'`, ctx.vLic);
    v(r.body.proyectos.length === 2 && s === '2', `API ${r.body.proyectos.length} / SQL ${s}`);
    return { obtenido: `venta ${ctx.vLic}: ${s} proyectos` };
  });
  await caso('C15', M, 'RF 5.2', 'Proyecto sin venta sigue siendo válido', 'Proyecto sin venta consultable y costeable', async (v) => {
    const r = await A.get(`/proyectos/${ctx.p1}`);
    const pl = await A.post(`/proyectos/${ctx.p1}/planillas`, { nombre: 'Planilla en proyecto sin venta' });
    ctx.plSinVenta = pl.body.id;
    v(r.status === 200 && r.body.venta === null && pl.status === 201, 'válido y costeable');
    return { obtenido: `ficha ${r.status}; planilla ${pl.status}` };
  });
}

/** Módulos D (usuarios y roles) y E (autenticación y MFA). */
import { caso, Cliente, defecto, ENV, ingresar, jwt, resumen, sql, sql1, totp } from './lib.mjs';

export async function moduloD(ctx) {
  const A = ctx.admin;
  const M = 'D. Usuarios y roles';
  await caso('D01', M, 'RF 6 usuarios', 'Crear usuario (5 perfiles + 1 sin roles)', 'Usuarios en BD con hash Argon2id, sin contraseña en claro, estado ACTIVO tras MFA', async (v) => {
    const filas = sql(`SELECT email, estado, left(password_hash,10), mfa_habilitado FROM usuario WHERE email LIKE '%@auditoria.test' ORDER BY id_usuario`);
    v(filas.length === 7, `7 usuarios (${filas.length})`);
    v(filas.every((f) => f[2] === '$argon2id$' && f[3] === 't' && f[1] === 'ACTIVO'), 'hash argon2id, MFA, ACTIVO');
    const r = await A.get(`/usuarios/${ctx.u.pre}`);
    v(!JSON.stringify(r.body).match(/passwordHash|mfaSecret|argon2/), 'la API no expone hash ni secreto');
    return { obtenido: `${filas.length} usuarios`, evidencia: filas.map((f) => f.join(' ')).join(' ; ') };
  });
  await caso('D02', M, 'RF 6 roles globales', 'Asignar rol global', 'usuario_rol con el rol y efecto inmediato', async (v) => {
    const antes = await ctx.c.sin.get('/empresas');
    const r = await A.put(`/usuarios/${ctx.u.sin}/roles`, { roles: [ctx.rol.ASESOR_COMERCIAL] });
    const despues = await ctx.c.sin.get('/empresas');
    v(antes.status === 403 && r.status === 200 && despues.status === 200, `antes ${antes.status}, después ${despues.status}`);
    await A.put(`/usuarios/${ctx.u.sin}/roles`, { roles: [] });
    return { obtenido: `sin rol ${antes.status} → con rol ${despues.status}` };
  });
  await caso('D03', M, 'RF 6 roles por proyecto', 'Asignar rol específico en un proyecto', 'proyecto_usuario y acceso solo a ese proyecto', async (v) => {
    const r = await A.post(`/proyectos/${ctx.p1}/miembros`, { idUsuario: ctx.u.pre, idRol: ctx.rol.INGENIERO_PREVENTA });
    const ok = await ctx.c.pre.get(`/proyectos/${ctx.p1}`);
    const otro = await ctx.c.pre.get(`/proyectos/${ctx.p2}`);
    v(r.status === 201 && ok.status === 200 && otro.status === 403, `propio ${ok.status}, ajeno ${otro.status}`);
    return { obtenido: `asignar ${r.status}; propio ${ok.status}; ajeno ${otro.status}` };
  });
  await caso('D04', M, 'RF 6', 'Mismo usuario con roles distintos en proyectos distintos', 'Preventa en P1 (no aprueba); coordinador en P2 (aprueba)', async (v) => {
    await A.post(`/proyectos/${ctx.p2}/miembros`, { idUsuario: ctx.u.pre, idRol: ctx.rol.COORDINADOR_PROYECTO });
    const filas = sql(`SELECT pu.id_proyecto, r.codigo FROM proyecto_usuario pu JOIN rol r USING (id_rol) WHERE id_usuario=:'p1' ORDER BY 1`, ctx.u.pre);
    const plA = (await A.post(`/proyectos/${ctx.p1}/planillas`, { nombre: 'D04 P1' })).body.id;
    const plB = (await A.post(`/proyectos/${ctx.p2}/planillas`, { nombre: 'D04 P2' })).body.id;
    for (const pl of [plA, plB]) {
      const it = (await A.post(`/planillas/${pl}/items`, { descripcion: 'x' })).body.items[0].id;
      ctx.compSimple ??= (await A.post('/componentes', { codigoComponente: 'AUD-SIMPLE', descripcion: 'Componente simple', tipoComponente: 'BIEN', costoUnitarioReferencia: '10', idUnidadMedida: ctx.un.u })).body.id;
      await A.post(`/items/${it}/componentes`, { idComponente: ctx.compSimple });
      await A.post(`/planillas/${pl}/enviar-revision`);
    }
    const a = await ctx.c.pre.post(`/planillas/${plA}/aprobar`);
    const b = await ctx.c.pre.post(`/planillas/${plB}/aprobar`);
    v(a.status === 403 && b.status === 201, `P1 aprobar ${a.status} (esperado 403); P2 aprobar ${b.status} (esperado 201)`);
    return { obtenido: `roles: ${filas.map((f) => f.join(':')).join(', ')}; P1 ${a.status}, P2 ${b.status}` };
  });
  await caso('D05', M, 'RF 6', 'Revocar un rol (por proyecto y global)', 'Pérdida inmediata de acceso', async (v) => {
    const q = await A.del(`/proyectos/${ctx.p2}/miembros?idUsuario=${ctx.u.pre}&idRol=${ctx.rol.COORDINADOR_PROYECTO}`);
    const r = await ctx.c.pre.get(`/proyectos/${ctx.p2}`);
    v(q.status === 200 && r.status === 403, `tras revocar → ${r.status}`);
    await A.put(`/usuarios/${ctx.u.ase}/roles`, { roles: [] });
    const g = await ctx.c.ase.get('/empresas');
    await A.put(`/usuarios/${ctx.u.ase}/roles`, { roles: [ctx.rol.ASESOR_COMERCIAL] });
    v(g.status === 403, `global revocado → ${g.status}`);
    return { obtenido: `proyecto ${r.status}; global ${g.status}` };
  });
  await caso('D06', M, 'RF 6 permisos', 'Acceder a un módulo sin permisos', '403 en backend', async (v) => {
    const r1 = await ctx.c.sin.get('/dashboard');
    const r2 = await ctx.c.ase.get('/usuarios');
    const r3 = await ctx.c.ase.get('/auditoria');
    v([r1, r2, r3].every((r) => r.status === 403), `${r1.status}/${r2.status}/${r3.status}`);
    return { obtenido: `dashboard sin rol ${r1.status}; usuarios asesor ${r2.status}; auditoría asesor ${r3.status}` };
  });
  await caso('D07', M, 'RF 6 permisos', 'Editar información sin permisos', '403 y sin cambios en BD', async (v) => {
    const antes = sql1(`SELECT costo_unitario_referencia FROM componente WHERE id_componente=:'p1'`, ctx.compSimple);
    const r = await ctx.c.ase.patch(`/componentes/${ctx.compSimple}`, { costoUnitarioReferencia: '1' });
    const r2 = await ctx.c.pre.patch(`/proyectos/${ctx.p1}`, { nombre: 'Cambio por preventa' }); // preventa no tiene editar proyecto
    v(r.status === 403 && sql1(`SELECT costo_unitario_referencia FROM componente WHERE id_componente=:'p1'`, ctx.compSimple) === antes, 'catálogo sin cambios');
    v(r2.status === 403, `preventa edita proyecto → ${r2.status}`);
    return { obtenido: `asesor edita componente ${r.status}; preventa edita proyecto ${r2.status}` };
  });
  await caso('D08', M, 'RF 6 / 8.1', 'Aprobar una planilla sin permisos', '403 y estado sin cambio', async (v) => {
    const pl = (await A.post(`/proyectos/${ctx.p1}/planillas`, { nombre: 'D08' })).body.id;
    const it = (await A.post(`/planillas/${pl}/items`, { descripcion: 'x' })).body.items[0].id;
    await A.post(`/items/${it}/componentes`, { idComponente: ctx.compSimple });
    await A.post(`/planillas/${pl}/enviar-revision`);
    const r = await ctx.c.ase.post(`/planillas/${pl}/aprobar`);
    v(r.status === 403 && sql1(`SELECT estado FROM planilla_costo WHERE id_planilla=:'p1'`, pl) === 'EN_REVISION', `${r.status}, sigue EN_REVISION`);
    ctx.plRevision = pl;
    return { obtenido: resumen(r) };
  });
  await caso('D09', M, 'RF 6 administrador', 'El administrador tiene acceso total', 'Todos los permisos y acceso a proyectos sin ser miembro', async (v) => {
    const me = await ctx.c.adm2.get('/auth/me');
    const total = sql1('SELECT count(*) FROM permiso');
    const p = await ctx.c.adm2.get(`/proyectos/${ctx.p2}`);
    v(me.body.permisos.length === Number(total) && p.status === 200, `${me.body.permisos.length}/${total} permisos; proyecto ${p.status}`);
    return { obtenido: `${me.body.permisos.length} de ${total} permisos` };
  });
  await caso('D10', M, 'RF 6', 'El administrador gestiona usuarios (bloqueo, reset MFA/contraseña, sesiones)', 'Operaciones exitosas y auditadas', async (v) => {
    const t = (await A.post('/usuarios', { nombre: 'T', apellido: 'Temporal', email: 'tmp@auditoria.test', passwordTemporal: 'Temporal-Audit-2026', rolesGlobales: [] })).body.id;
    const ops = [];
    for (const [ruta, body] of [['desbloquear'], ['revocar-sesiones'], ['restablecer-mfa'], ['restablecer-password', { passwordTemporal: 'Otra-Temporal-2026' }]]) {
      ops.push(`${ruta}:${(await A.post(`/usuarios/${t}/${ruta}`, body)).status}`);
    }
    const des = await A.patch(`/usuarios/${t}`, { estado: 'INACTIVO' });
    v(ops.every((o) => o.endsWith(':201')) && des.status === 200, ops.join(' '));
    const aud = sql1(`SELECT count(*) FROM auditoria WHERE entidad='USUARIO' AND id_registro=:'p1'`, t);
    v(Number(aud) >= 5, `auditado (${aud})`);
    return { obtenido: `${ops.join(', ')}, desactivar ${des.status}; ${aud} registros de auditoría` };
  });
  await caso('D11', M, 'RF 6 / seguridad', 'Un usuario no puede elevar sus propios privilegios', 'Rechazo de auto-asignación de roles/permisos por cualquier vía', async (v) => {
    const r1 = await ctx.c.ase.put(`/usuarios/${ctx.u.ase}/roles`, { roles: [ctx.rol.ADMINISTRADOR] });
    const r2 = await ctx.c.ase.put(`/roles/${ctx.rol.ASESOR_COMERCIAL}/permisos`, { permisos: ['seguridad.usuario.administrar'] });
    // Vía roles por proyecto: un coordinador (puede asignar miembros) se asigna a sí mismo un rol más poderoso
    await A.post(`/proyectos/${ctx.p3}/miembros`, { idUsuario: ctx.u.coo, idRol: ctx.rol.COORDINADOR_PROYECTO });
    const r3 = await ctx.c.coo.post(`/proyectos/${ctx.p3}/miembros`, { idUsuario: ctx.u.coo, idRol: ctx.rol.ADMINISTRADOR });
    const r4 = await ctx.c.coo.post(`/proyectos/${ctx.p3}/miembros`, { idUsuario: ctx.u.coo, idRol: ctx.rol.GERENCIA });
    const pl = (await A.post(`/proyectos/${ctx.p3}/planillas`, { nombre: 'D11' })).body.id;
    const anular = await ctx.c.coo.post(`/planillas/${pl}/anular`, { motivo: 'Escalada' });
    v(r1.status === 403 && r2.status === 403, `roles globales ${r1.status}; permisos ${r2.status}`);
    v(r3.status === 422, `rol ADMINISTRADOR en proyecto rechazado (${r3.status})`);
    const escala = r4.status === 201 && anular.status === 201;
    v(!escala, `coordinador se auto-asigna GERENCIA (${r4.status}) y luego ANULA planillas (${anular.status}), permiso que su rol no tenía`);
    const d = escala
      ? defecto({
          codigo: 'D-D11',
          modulo: M,
          titulo: 'Escalada de privilegios: un coordinador puede asignarse a sí mismo roles más poderosos dentro del proyecto',
          descripcion: 'El permiso core.proyecto.asignar_miembros no limita qué roles se pueden otorgar. Un Coordinador se agrega como Gerencia en su proyecto y obtiene costeo.planilla.anular (y cualquier permiso no-global de ese rol).',
          pasos: `1) Usuario coordinador en el proyecto ${ctx.p3}. 2) POST /proyectos/${ctx.p3}/miembros {idUsuario: propio, idRol: GERENCIA}. 3) POST /planillas/:id/anular.`,
          esperado: '403: no se pueden otorgar roles con permisos que el actor no posee, ni asignarse roles a sí mismo',
          obtenido: `Asignación HTTP ${r4.status}; anulación HTTP ${anular.status}`,
          evidencia: sql(`SELECT r.codigo FROM proyecto_usuario pu JOIN rol r USING(id_rol) WHERE id_usuario=:'p1' AND id_proyecto=:'p2'`, ctx.u.coo, ctx.p3).map((x) => x[0]).join(', '),
          severidad: 'CRÍTICO',
          prioridad: 'Alta',
          impacto: 'Rompe la segregación de funciones: un coordinador puede anular planillas aprobadas y otorgarse/otorgar permisos de Gerencia.',
          recomendacion: 'Al asignar miembros: impedir auto-asignación y exigir que los permisos del rol otorgado sean un subconjunto de los permisos efectivos del actor (o restringir la asignación a Gerencia/Administrador).',
        })
      : null;
    return { obtenido: `global ${r1.status}; permisos ${r2.status}; ADMIN en proyecto ${r3.status}; GERENCIA en proyecto ${r4.status}; anular ${anular.status}`, defectos: d ? [d] : [] };
  });
  await caso('D12', M, 'RF 14.12', 'Restricciones aplicadas en el backend (no solo UI)', 'Llamadas directas a la API sin permiso → 403', async (v) => {
    const pruebas = [
      ['pre POST /empresas', await ctx.c.pre.post('/empresas', { razonSocial: 'X', ruc: '80999999-1' })],
      ['ase POST /componentes', await ctx.c.ase.post('/componentes', { codigoComponente: 'X', descripcion: 'x', tipoComponente: 'BIEN', idUnidadMedida: ctx.un.u })],
      ['sin POST /tipos-cambio', await ctx.c.sin.post('/tipos-cambio', { fecha: '2026-12-02', valor: '1' })],
      ['pre PUT /roles/:id/permisos', await ctx.c.pre.put(`/roles/${ctx.rol.INGENIERO_PREVENTA}/permisos`, { permisos: [] })],
      ['ase POST /usuarios', await ctx.c.ase.post('/usuarios', { nombre: 'a', apellido: 'b', email: 'x@x.test', passwordTemporal: 'Temporal-Audit-2026', rolesGlobales: [] })],
      ['ger POST /componentes/importar', await ctx.c.ger.post('/componentes/importar', new FormData())],
    ];
    const mal = pruebas.filter(([, r]) => r.status !== 403);
    v(!mal.length, `todas 403 (${mal.map(([n, r]) => `${n}:${r.status}`).join(', ')})`);
    return { obtenido: pruebas.map(([n, r]) => `${n}→${r.status}`).join('; ') };
  });
  await caso('D13', M, 'RF 6 control por proyecto', 'Datos de un proyecto no consultables sin autorización', 'Usuario con rol solo en P1 no obtiene datos de otros proyectos por ninguna ruta', async (v) => {
    // pre es miembro solo de P1 (rol preventa). P2 tiene planilla aprobada, venta con monto, empresa, etc.
    const plP2 = sql1(`SELECT id_planilla FROM planilla_costo WHERE id_proyecto=:'p1' ORDER BY id_planilla LIMIT 1`, ctx.p2);
    const directas = [
      ['GET /proyectos/:p2', await ctx.c.pre.get(`/proyectos/${ctx.p2}`)],
      ['GET /planillas/:p2', await ctx.c.pre.get(`/planillas/${plP2}`)],
      ['GET /proyectos/:p2/costeo', await ctx.c.pre.get(`/proyectos/${ctx.p2}/costeo`)],
      ['GET export excel p2', await ctx.c.pre.get(`/planillas/${plP2}/exportar/excel`, { bin: true })],
    ];
    v(directas.every(([, r]) => r.status === 403), `rutas directas: ${directas.map(([n, r]) => `${n}:${r.status}`).join(', ')}`);
    // Rutas indirectas: listados globales habilitados por permisos de lectura no-globales
    const ventas = await ctx.c.pre.get('/ventas?pageSize=200');
    const fugaVentas = ventas.body?.datos?.flatMap((x) => x.proyectos.map((p) => p.codigoProyecto)) ?? [];
    const empresa = await ctx.c.pre.get(`/empresas/${ctx.e1}`);
    const fugaEmp = empresa.body?.proyectos?.filter((p) => p.id !== ctx.p1).map((p) => p.codigoProyecto) ?? [];
    const traza = await ctx.c.pre.get(`/componentes/${ctx.compSimple}/trazabilidad`);
    const fugaTraza = [...new Set((traza.body?.usos ?? []).filter((x) => x.proyecto.id !== ctx.p1).map((x) => x.proyecto.codigo))];
    const usuarios = await ctx.c.pre.get('/usuarios/opciones');
    const fuga = fugaVentas.length + fugaEmp.length + fugaTraza.length;
    v(fuga === 0, `fuga de datos de otros proyectos: ventas ${fugaVentas.length}, empresa ${fugaEmp.length}, trazabilidad ${fugaTraza.length}`);
    const d = fuga
      ? defecto({
          codigo: 'D-D13',
          modulo: M,
          titulo: 'Fuga de información entre proyectos: listados y trazabilidad muestran datos de proyectos no autorizados',
          descripcion:
            'Los permisos de lectura core.venta.ver, core.empresa.ver y catalogo.historial.ver se obtienen con cualquier rol de proyecto (no son "solo global"), pero los endpoints que habilitan devuelven datos de TODOS los proyectos: /ventas (procesos, montos referenciales y proyectos vinculados), /empresas/:id (todos sus proyectos), /componentes/:id/trazabilidad (proyecto, empresa, planilla, costos y distribuidor de cada uso) y /usuarios/opciones (correo de todos los usuarios).',
          pasos: '1) Usuario con rol Ingeniero de preventa solo en P1. 2) GET /ventas, GET /empresas/:id, GET /componentes/:id/trazabilidad, GET /usuarios/opciones.',
          esperado: 'Solo datos de proyectos donde el usuario es miembro (o de lectura global si tiene rol global)',
          obtenido: `ventas→${ventas.status} con proyectos [${fugaVentas.join(', ')}]; empresa→ proyectos [${fugaEmp.join(', ')}]; trazabilidad→ proyectos [${fugaTraza.join(', ')}]; usuarios/opciones→ ${usuarios.body?.length} correos`,
          severidad: 'ALTO',
          prioridad: 'Alta',
          impacto: 'Un usuario asignado a un único proyecto puede conocer costos, márgenes futuros, distribuidores, montos de licitaciones y clientes de toda la empresa.',
          recomendacion: 'Filtrar por visibilidad (filtroVisibilidad) en ventas, empresas/:id, trazabilidad y usuarios/opciones; o marcar esos permisos como soloGlobal y exigirlos explícitamente.',
        })
      : null;
    return { obtenido: `directas 403; indirectas: ventas ${fugaVentas.length}, empresa ${fugaEmp.length}, trazabilidad ${fugaTraza.length}, correos ${usuarios.body?.length}`, defectos: d ? [d] : [] };
  });
}

export async function moduloE(ctx) {
  const M = 'E. Autenticación y MFA';
  const email = 'e2e-auth@auditoria.test';
  const pass = 'Temporal-Audit-2026';
  await ctx.admin.post('/usuarios', { nombre: 'Auth', apellido: 'Prueba', email, passwordTemporal: pass, rolesGlobales: [ctx.rol.ASESOR_COMERCIAL] });
  const c = new Cliente('auth');
  let secreto;
  let codigos;
  await caso('E01', M, 'RF 6 autenticación', 'Iniciar sesión con credenciales válidas', 'Paso de MFA (no sesión directa)', async (v) => {
    const r = await c.post('/auth/login', { email, password: pass });
    v(r.status === 200 && r.body.paso === 'MFA_ENROLAR' && !r.setCookie.some((x) => x.startsWith('erp_at=')), 'no entrega sesión sin MFA');
    return { obtenido: `HTTP ${r.status} paso ${r.body.paso}; cookies de sesión: ${r.setCookie.length}` };
  });
  await caso('E02', M, 'RF 6', 'Contraseña incorrecta', '401 genérico, registrado', async (v) => {
    const r = await c.post('/auth/login', { email, password: 'Incorrecta-123' });
    const r2 = await c.post('/auth/login', { email: 'noexiste@auditoria.test', password: 'Incorrecta-123' });
    v(r.status === 401 && r2.status === 401 && r.body.message === r2.body.message, 'mismo mensaje para usuario existente/inexistente');
    const n = sql1(`SELECT count(*) FROM intento_autenticacion WHERE email_intento=:'p1' AND NOT exito`, email);
    v(Number(n) >= 1, `intento registrado (${n})`);
    return { obtenido: `${r.status}/${r2.status} "${r.body.message}"` };
  });
  await caso('E03', M, 'RF 6 MFA obligatorio', 'Exigencia del segundo factor', 'Sin TOTP no hay acceso a rutas protegidas', async (v) => {
    const l = await c.post('/auth/login', { email, password: pass });
    const r = await c.get('/auth/me');
    const r2 = await c.get('/empresas', { headers: { authorization: `Bearer ${l.body.token}` } });
    v(r.status === 401 && r2.status === 401, `sin MFA: cookie ${r.status}; token de paso MFA como Bearer ${r2.status}`);
    return { obtenido: `/auth/me ${r.status}; token intermedio usado como acceso ${r2.status}` };
  });
  await caso('E04', M, 'RF 6 TOTP', 'Validar TOTP correcto (enrolamiento)', 'Sesión creada, 10 códigos de recuperación', async (v) => {
    const r = await ingresar(c, email, pass);
    secreto = r.secreto;
    codigos = r.codigos;
    const me = await c.get('/auth/me');
    v(me.status === 200 && codigos.length === 10, `me ${me.status}, códigos ${codigos.length}`);
    return { obtenido: `me ${me.status}` };
  });
  const c2 = new Cliente('auth2');
  await caso('E05', M, 'RF 6 TOTP', 'TOTP incorrecto', '401 y contador de fallos', async (v) => {
    const l = await c2.post('/auth/login', { email, password: pass });
    const r = await c2.post('/auth/mfa/verificar', { token: l.body.token, codigo: '000000' });
    v(r.status === 401, `401 (${r.status})`);
    return { obtenido: resumen(r) };
  });
  await caso('E06', M, 'RF 6 TOTP anti-replay', 'Reutilizar un código ya usado / de ventana expirada', 'Rechazado', async (v) => {
    const l = await c2.post('/auth/login', { email, password: pass });
    const reuso = await c2.post('/auth/mfa/verificar', { token: l.body.token, codigo: totp(secreto, 0) });
    const viejo = await c2.post('/auth/mfa/verificar', { token: l.body.token, codigo: totp(secreto, -3) });
    v(reuso.status === 401 && viejo.status === 401, `reutilizado ${reuso.status}; de hace 90 s ${viejo.status}`);
    return { obtenido: `reutilizado ${reuso.status}; expirado ${viejo.status}` };
  });
  await caso('E07', M, 'RF 6 sesiones', 'Vencimiento de sesiones', 'Sesión vencida en BD o token vencido → 401', async (v) => {
    const sesion = sql1(`SELECT id_sesion FROM sesion WHERE id_usuario=(SELECT id_usuario FROM usuario WHERE email=:'p1') AND revocada_en IS NULL ORDER BY fecha_creacion DESC LIMIT 1`, email);
    sql(`UPDATE sesion SET expira_en = now() - interval '1 minute' WHERE id_sesion=:'p1'`, sesion);
    const r = await c.get('/auth/me');
    const ref = await c.post('/auth/refresh');
    v(r.status === 401 && ref.status === 401, `acceso ${r.status}; refresh ${ref.status}`);
    return { obtenido: `sesión vencida: me ${r.status}, refresh ${ref.status}`, evidencia: `sesión ${sesion} con expira_en en el pasado` };
  });
  await caso('E08', M, 'RF 6 recuperación', 'Ingresar con código de recuperación', 'Acceso; código marcado usado', async (v) => {
    const c3 = new Cliente('auth3');
    const l = await c3.post('/auth/login', { email, password: pass });
    const r = await c3.post('/auth/mfa/verificar', { token: l.body.token, codigoRecuperacion: codigos[0].toLowerCase().replace('-', '') });
    v(r.status === 200 && r.body.codigosRecuperacionRestantes === 9, `acceso ${r.status}, restantes ${r.body.codigosRecuperacionRestantes}`);
    ctx.cAuth = c3;
    return { obtenido: `${r.status}; formato sin guion y en minúsculas aceptado` };
  });
  await caso('E09', M, 'RF 6 recuperación', 'Código de recuperación no reutilizable', '401 al reutilizar', async (v) => {
    const c4 = new Cliente('auth4');
    const l = await c4.post('/auth/login', { email, password: pass });
    const r = await c4.post('/auth/mfa/verificar', { token: l.body.token, codigoRecuperacion: codigos[0] });
    v(r.status === 401, `401 (${r.status})`);
    return { obtenido: resumen(r) };
  });
  await caso('E10', M, 'RF 6 fuerza bruta', 'Bloqueo ante intentos fallidos + límite por IP', 'Bloqueo de cuenta tras 5 fallos; HTTP 429 por IP', async (v) => {
    const c5 = new Cliente('bruta');
    const ests = [];
    // El ingreso exitoso reinicia el contador (E08), así que se generan 5 fallos nuevos desde IPs distintas
    for (let i = 0; i < 5; i++) ests.push((await new Cliente(`bruta${i}`).post('/auth/login', { email, password: `Mala-${i}-Clave` })).status);
    const r = await c5.post('/auth/login', { email, password: pass });
    ests.push(r.status);
    // DEF-023: la respuesta es la genérica (no revela el bloqueo); el bloqueo se verifica en la BD
    const bloqueada = r.status === 401 && sql1(`SELECT bloqueado_hasta > now() FROM usuario WHERE email=:'p1'`, email) === 't';
    v(bloqueada, `cuenta bloqueada tras 5 fallos (respuesta ${r.body.codigo}, contraseña correcta rechazada ${r.status})`);
    await ctx.admin.post(`/usuarios/${sql1(`SELECT id_usuario FROM usuario WHERE email=:'p1'`, email)}/desbloquear`);
    // Límite por IP: 10 intentos/min en /auth/login desde la misma IP
    const ip = new Cliente('ip-fija');
    const s = [];
    for (let i = 0; i < 12; i++) s.push((await ip.post('/auth/login', { email: `nadie${i}@x.test`, password: 'x' })).status);
    v(s.includes(429), `429 por IP (${s.join(',')})`);
    return { obtenido: `bloqueo: ${r.body.codigo}; por IP: ${s.join(',')}` };
  });
  await caso('E11', M, 'RF 6 secretos', 'Secretos MFA no se almacenan en texto plano', 'Cifrado AES-GCM; códigos con hash', async (v) => {
    const f = sql(`SELECT mfa_secret_cifrado FROM usuario WHERE email=:'p1'`, email)[0][0];
    v(f.startsWith('v1:') && !f.includes(secreto), 'cifrado, sin el secreto en claro');
    const h = sql(`SELECT left(codigo_hash,10) FROM codigo_recuperacion WHERE id_usuario=(SELECT id_usuario FROM usuario WHERE email=:'p1')`, email);
    v(h.every((x) => x[0] === '$argon2id$'), 'códigos con argon2id');
    const enClaro = sql1(`SELECT count(*) FROM codigo_recuperacion WHERE codigo_hash = :'p1'`, codigos[1]);
    v(enClaro === '0', 'ningún código en claro');
    return { obtenido: `secreto ${f.slice(0, 18)}…; ${h.length} hashes` };
  });
  await caso('E12', M, 'RF 6 sesiones', 'Cierre y revocación de sesiones', 'Logout y revocación por admin invalidan inmediatamente', async (v) => {
    const c3 = ctx.cAuth;
    const me1 = await c3.get('/auth/me');
    const id = sql1(`SELECT id_usuario FROM usuario WHERE email=:'p1'`, email);
    await ctx.admin.post(`/usuarios/${id}/revocar-sesiones`);
    const me2 = await c3.get('/auth/me');
    const ref = await c3.post('/auth/refresh');
    v(me1.status === 200 && me2.status === 401 && ref.status === 401, `${me1.status}→${me2.status}; refresh ${ref.status}`);
    return { obtenido: `antes ${me1.status}; tras revocar ${me2.status}; refresh ${ref.status}` };
  });
  await caso('E13', M, 'RF 6 / 14', 'Endpoints protegidos sin autenticación', 'Todos los endpoints no públicos → 401', async (v) => {
    const anon = new Cliente('anonimo');
    const rutas = [
      ['GET', '/auth/me'], ['GET', '/auditoria'], ['GET', '/componentes'], ['GET', '/componentes/1'], ['GET', '/componentes/exportar'], ['POST', '/componentes'],
      ['PATCH', '/componentes/1'], ['PUT', '/componentes/1/precios'], ['PUT', '/componentes/1/recursos'], ['GET', '/componentes/1/trazabilidad'], ['GET', '/trazabilidad/componentes'],
      ['GET', '/maestros/marcas'], ['POST', '/maestros/marcas'], ['GET', '/monedas'], ['GET', '/tipos-cambio'], ['POST', '/tipos-cambio'], ['GET', '/empresas'], ['POST', '/empresas'],
      ['PATCH', '/empresas/1'], ['GET', '/proyectos'], ['GET', '/proyectos/1'], ['POST', '/proyectos'], ['PATCH', '/proyectos/1'], ['POST', '/proyectos/1/miembros'], ['GET', '/ventas'],
      ['POST', '/ventas'], ['GET', '/tipos-venta'], ['GET', '/entidades-licitantes'], ['GET', '/proyectos/1/costeo'], ['POST', '/proyectos/1/planillas'], ['GET', '/bases-calculo'],
      ['GET', '/planillas/1'], ['PATCH', '/planillas/1'], ['POST', '/planillas/1/aprobar'], ['POST', '/planillas/1/anular'], ['POST', '/planillas/1/nueva-version'],
      ['GET', '/planillas/1/exportar/excel'], ['GET', '/planillas/1/exportar/pdf'], ['POST', '/planillas/1/items'], ['PATCH', '/items/1'], ['DELETE', '/items/1'],
      ['POST', '/items/1/componentes'], ['PATCH', '/item-componentes/1'], ['DELETE', '/item-componentes/1'], ['PATCH', '/item-componente-recursos/1'],
      ['POST', '/planillas/1/costos-admin'], ['PATCH', '/costos-admin/1'], ['DELETE', '/costos-admin/1'], ['GET', '/dashboard'], ['GET', '/modulos'], ['GET', '/usuarios'],
      ['GET', '/usuarios/opciones'], ['POST', '/usuarios'], ['PUT', '/usuarios/1/roles'], ['POST', '/usuarios/1/restablecer-mfa'], ['GET', '/roles'], ['GET', '/permisos'],
      ['PUT', '/roles/1/permisos'], ['GET', '/auth/sesiones'], ['POST', '/auth/password'], ['POST', '/auth/codigos-recuperacion'],
    ];
    const mal = [];
    for (const [m, r] of rutas) {
      const res = await anon.req(m, r, m === 'GET' || m === 'DELETE' ? undefined : {});
      if (res.status !== 401) mal.push(`${m} ${r}:${res.status}`);
    }
    v(!mal.length, `no-401: ${mal.join(', ')}`);
    return { obtenido: `${rutas.length} rutas probadas; distintas de 401: ${mal.length}` };
  });
  await caso('E14', M, 'RF 6 tokens', 'Acceso con tokens vencidos o manipulados', '401', async (v) => {
    const anon = new Cliente('tokens');
    const sid = sql1(`SELECT id_sesion FROM sesion WHERE revocada_en IS NULL AND expira_en > now() ORDER BY fecha_creacion DESC LIMIT 1`);
    const uid = Number(sql1(`SELECT id_usuario FROM sesion WHERE id_sesion=:'p1'`, sid));
    const vencido = jwt.sign({ sub: uid, sid, typ: 'access', exp: Math.floor(Date.now() / 1000) - 60 }, ENV.JWT_SECRET);
    const otraClave = jwt.sign({ sub: uid, sid, typ: 'access' }, 'clave-del-atacante-con-mas-de-32-caracteres!!');
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: uid, sid, typ: 'access' })).toString('base64url')}.`;
    const tipoErroneo = jwt.sign({ sub: uid, typ: 'mfa_verify' }, ENV.JWT_SECRET, { expiresIn: 300 });
    const res = [];
    for (const [n, t] of [['vencido', vencido], ['firma ajena', otraClave], ['alg none', none], ['token de paso MFA', tipoErroneo]]) {
      res.push(`${n}:${(await anon.get('/auth/me', { headers: { authorization: `Bearer ${t}` } })).status}`);
    }
    v(res.every((x) => x.endsWith(':401')), res.join(' '));
    return { obtenido: res.join(', ') };
  });
}

/**
 * Verificación de la arquitectura de base de datos directamente contra PostgreSQL:
 * integridad referencial, cardinalidades, versionado, historial, servicios/recursos y seguridad.
 * Estas pruebas no pasan por la API: demuestran que la BD se protege sola.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { limpiarDatosNegocio, prepararBd } from '../helpers/db';

const prisma = new PrismaClient();

const espera = (p: Promise<unknown>, patron: RegExp) => expect(p).rejects.toThrow(patron);

async function base() {
  const admin = await prisma.usuario.findFirstOrThrow();
  const empresa = await prisma.empresa.create({ data: { razonSocial: 'Cliente SA', ruc: '80000001-1' } });
  const unidad = await prisma.unidadMedida.findFirstOrThrow({ where: { abreviatura: 'u' } });
  const hora = await prisma.unidadMedida.findFirstOrThrow({ where: { abreviatura: 'h' } });
  const proyecto = await prisma.proyecto.create({
    data: { idEmpresa: empresa.id, codigoProyecto: 'PRY-T-1', nombre: 'Proyecto test', creadoPor: admin.id },
  });
  return { admin, empresa, unidad, hora, proyecto };
}

async function componente(idUnidad: number, codigo: string, extra: Partial<Prisma.ComponenteUncheckedCreateInput> = {}) {
  return prisma.componente.create({
    data: {
      codigoComponente: codigo,
      descripcion: codigo,
      tipoComponente: 'BIEN',
      idUnidadMedida: idUnidad,
      costoUnitarioReferencia: '100',
      ...extra,
    },
  });
}

async function planilla(idProyecto: number, idUsuario: number, extra: Partial<Prisma.PlanillaCostoUncheckedCreateInput> = {}) {
  return prisma.planillaCosto.create({
    data: {
      idProyecto,
      codigoPlanilla: 'PC-001',
      nombre: 'Planilla',
      tipoCambio: '7500',
      fechaTipoCambio: new Date('2026-12-01'),
      creadoPor: idUsuario,
      ...extra,
    },
  });
}

beforeAll(() => prepararBd());
beforeEach(() => limpiarDatosNegocio(prisma));
afterAll(() => prisma.$disconnect());

describe('Integridad referencial', () => {
  it('rechaza un proyecto con empresa inexistente', async () => {
    const admin = await prisma.usuario.findFirstOrThrow();
    await espera(
      prisma.proyecto.create({ data: { idEmpresa: 99999, codigoProyecto: 'X', nombre: 'X', creadoPor: admin.id } }),
      /Foreign key constraint/,
    );
  });

  it('no permite borrar una empresa con proyectos ni borrar físicamente empresas', async () => {
    const { empresa } = await base();
    await espera(prisma.empresa.delete({ where: { id: empresa.id } }), /no se eliminan físicamente/);
  });

  it('no permite borrar un componente usado (borrado lógico)', async () => {
    const { unidad } = await base();
    const c = await componente(unidad.id, 'FG-50G');
    await espera(prisma.componente.delete({ where: { id: c.id } }), /no se eliminan físicamente/);
  });
});

describe('Relaciones 1:N y N:M', () => {
  it('una venta agrupa varios proyectos; un proyecto puede no tener venta', async () => {
    const { empresa, admin, proyecto } = await base();
    const tipo = await prisma.tipoVenta.findUniqueOrThrow({ where: { codigo: 'LICITACION' } });
    const dncp = await prisma.entidadLicitante.findUniqueOrThrow({ where: { nombre: 'DNCP' } });
    const venta = await prisma.venta.create({
      data: { idTipoVenta: tipo.id, idEntidad: dncp.id, nombreProceso: 'LPN 01/2026' },
    });
    await prisma.proyecto.create({
      data: { idEmpresa: empresa.id, idVenta: venta.id, codigoProyecto: 'L1', nombre: 'Lote 1', creadoPor: admin.id },
    });
    await prisma.proyecto.create({
      data: { idEmpresa: empresa.id, idVenta: venta.id, codigoProyecto: 'L2', nombre: 'Lote 2', creadoPor: admin.id },
    });
    expect(await prisma.proyecto.count({ where: { idVenta: venta.id } })).toBe(2);
    expect(proyecto.idVenta).toBeNull();
  });

  it('una licitación exige entidad licitante; una venta privada no', async () => {
    const lic = await prisma.tipoVenta.findUniqueOrThrow({ where: { codigo: 'LICITACION' } });
    const priv = await prisma.tipoVenta.findUniqueOrThrow({ where: { codigo: 'VENTA_PRIVADA' } });
    await espera(prisma.venta.create({ data: { idTipoVenta: lic.id, nombreProceso: 'x' } }), /requiere una entidad/);
    await expect(prisma.venta.create({ data: { idTipoVenta: priv.id, nombreProceso: 'x' } })).resolves.toBeTruthy();
  });

  it('un usuario puede tener roles distintos en proyectos distintos, sin duplicados', async () => {
    const { empresa, admin, proyecto } = await base();
    const p2 = await prisma.proyecto.create({
      data: { idEmpresa: empresa.id, codigoProyecto: 'PRY-T-2', nombre: 'P2', creadoPor: admin.id },
    });
    const u = await prisma.usuario.create({
      data: { nombre: 'Ana', apellido: 'Pérez', email: 'ana@x.com', passwordHash: 'x' },
    });
    const preventa = await prisma.rol.findUniqueOrThrow({ where: { codigo: 'INGENIERO_PREVENTA' } });
    const coord = await prisma.rol.findUniqueOrThrow({ where: { codigo: 'COORDINADOR_PROYECTO' } });
    await prisma.proyectoUsuario.create({ data: { idProyecto: proyecto.id, idUsuario: u.id, idRol: preventa.id } });
    await prisma.proyectoUsuario.create({ data: { idProyecto: p2.id, idUsuario: u.id, idRol: coord.id } });
    await espera(
      prisma.proyectoUsuario.create({ data: { idProyecto: proyecto.id, idUsuario: u.id, idRol: preventa.id } }),
      /Unique constraint/,
    );
    const asignaciones = await prisma.proyectoUsuario.findMany({ where: { idUsuario: u.id }, include: { rol: true } });
    expect(asignaciones.map((a) => a.rol.codigo).sort()).toEqual(['COORDINADOR_PROYECTO', 'INGENIERO_PREVENTA']);
  });

  it('el email de usuario es único y en minúsculas', async () => {
    await espera(
      prisma.usuario.create({ data: { nombre: 'a', apellido: 'b', email: 'Mayus@x.com', passwordHash: 'x' } }),
      /ck_usuario_email_minusculas/,
    );
  });
});

describe('Componentes y servicios', () => {
  it('un servicio requiere modo de costo y un bien no lo admite', async () => {
    const { unidad } = await base();
    await espera(componente(unidad.id, 'SRV-1', { tipoComponente: 'SERVICIO' }), /ck_componente_modo_costo/);
    await espera(componente(unidad.id, 'B-1', { modoCosto: 'DIRECTO' }), /ck_componente_modo_costo/);
  });

  it('el código es único', async () => {
    const { unidad } = await base();
    await componente(unidad.id, 'FG-50G');
    await espera(componente(unidad.id, 'FG-50G'), /Unique constraint/);
  });

  it('impide autorreferencias, ciclos y recursos en servicios de costo directo o bienes', async () => {
    const { unidad, hora } = await base();
    const srvA = await componente(unidad.id, 'SRV-A', { tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS' });
    const srvB = await componente(unidad.id, 'SRV-B', { tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS' });
    const srvC = await componente(unidad.id, 'SRV-C', { tipoComponente: 'SERVICIO', modoCosto: 'POR_RECURSOS' });
    const horaIng = await componente(hora.id, 'HH-ING');
    const directo = await componente(unidad.id, 'SRV-D', { tipoComponente: 'SERVICIO', modoCosto: 'DIRECTO' });

    await prisma.servicioRecurso.create({ data: { idServicio: srvA.id, idRecurso: srvB.id, cantidad: '1' } });
    await prisma.servicioRecurso.create({ data: { idServicio: srvB.id, idRecurso: srvC.id, cantidad: '2' } });
    await prisma.servicioRecurso.create({ data: { idServicio: srvC.id, idRecurso: horaIng.id, cantidad: '8' } });

    await espera(
      prisma.servicioRecurso.create({ data: { idServicio: srvA.id, idRecurso: srvA.id, cantidad: '1' } }),
      /ck_servicio_recurso_distinto|Referencia circular/,
    );
    // C → A cerraría el ciclo A → B → C → A
    await espera(
      prisma.servicioRecurso.create({ data: { idServicio: srvC.id, idRecurso: srvA.id, cantidad: '1' } }),
      /Referencia circular/,
    );
    await espera(
      prisma.servicioRecurso.create({ data: { idServicio: directo.id, idRecurso: horaIng.id, cantidad: '1' } }),
      /costo por recursos/,
    );
    await espera(
      prisma.servicioRecurso.create({ data: { idServicio: horaIng.id, idRecurso: srvA.id, cantidad: '1' } }),
      /costo por recursos/,
    );
    await espera(
      prisma.servicioRecurso.create({ data: { idServicio: srvA.id, idRecurso: horaIng.id, cantidad: '0' } }),
      /ck_servicio_recurso_cantidad/,
    );
  });
});

describe('Versionado de planillas', () => {
  it('solo una versión abierta por serie y transiciones válidas', async () => {
    const { proyecto, admin } = await base();
    const v1 = await planilla(proyecto.id, admin.id);
    // Otra versión abierta de la misma serie → rechazo
    await espera(planilla(proyecto.id, admin.id, { version: 2, idVersionAnterior: v1.id }), /versión abierta/);
    // BORRADOR → APROBADA directo no está permitido
    await espera(
      prisma.planillaCosto.update({
        where: { id: v1.id },
        data: { estado: 'APROBADA', aprobadoPor: admin.id, fechaAprobacion: new Date() },
      }),
      /Transición de estado no permitida/,
    );
    await prisma.planillaCosto.update({ where: { id: v1.id }, data: { estado: 'EN_REVISION' } });
    await prisma.planillaCosto.update({
      where: { id: v1.id },
      data: { estado: 'APROBADA', aprobadoPor: admin.id, fechaAprobacion: new Date() },
    });
    // Aprobada: datos económicos inmutables
    await espera(
      prisma.planillaCosto.update({ where: { id: v1.id }, data: { tipoCambio: '8000' } }),
      /no puede modificarse; genere una nueva versión/,
    );
    // Nueva versión: consecutiva y de la misma serie
    await espera(planilla(proyecto.id, admin.id, { version: 3, idVersionAnterior: v1.id }), /consecutiva/);
    const v2 = await planilla(proyecto.id, admin.id, { version: 2, idVersionAnterior: v1.id });
    expect(v2.estado).toBe('BORRADOR');
    // No se puede cambiar la identidad de una versión
    await espera(prisma.planillaCosto.update({ where: { id: v2.id }, data: { version: 5 } }), /identidad/);
    // Dos aprobadas en la misma serie → rechazo hasta reemplazar
    await prisma.planillaCosto.update({ where: { id: v2.id }, data: { estado: 'EN_REVISION' } });
    await espera(
      prisma.planillaCosto.update({
        where: { id: v2.id },
        data: { estado: 'APROBADA', aprobadoPor: admin.id, fechaAprobacion: new Date() },
      }),
      /Ya existe una versión aprobada/,
    );
    await prisma.$transaction([
      prisma.planillaCosto.update({ where: { id: v1.id }, data: { estado: 'REEMPLAZADA' } }),
      prisma.planillaCosto.update({
        where: { id: v2.id },
        data: { estado: 'APROBADA', aprobadoPor: admin.id, fechaAprobacion: new Date() },
      }),
    ]);
    const serie = await prisma.planillaCosto.findMany({ where: { idProyecto: proyecto.id }, orderBy: { version: 'asc' } });
    expect(serie.map((p) => [p.version, p.estado])).toEqual([
      [1, 'REEMPLAZADA'],
      [2, 'APROBADA'],
    ]);
    // REEMPLAZADA es final
    await espera(
      prisma.planillaCosto.update({ where: { id: v1.id }, data: { estado: 'APROBADA' } }),
      /Transición de estado no permitida/,
    );
  });

  it('el detalle de una planilla no-borrador es inmutable y la planilla no se borra', async () => {
    const { proyecto, admin, unidad } = await base();
    const c = await componente(unidad.id, 'FG-50G');
    const p = await planilla(proyecto.id, admin.id);
    const item = await prisma.costoItem.create({
      data: { idPlanilla: p.id, numeroItem: 1, codigoItem: '001', descripcion: 'Firewall' },
    });
    const linea = await prisma.itemComponente.create({
      data: {
        idItem: item.id,
        idComponente: c.id,
        cantidad: '2',
        codigoSnapshot: 'FG-50G',
        tipoSnapshot: 'BIEN',
        descripcionSnapshot: 'FortiGate',
        unidadMedidaSnapshot: 'u',
        monedaOriginal: 'USD',
        costoUnitarioOriginal: '650',
        costoUnitarioSnapshot: '650',
        monedaCatalogo: 'USD',
        costoUnitarioCatalogo: '650',
        costoTotal: '1300',
      },
    });
    await prisma.planillaCosto.update({ where: { id: p.id }, data: { estado: 'EN_REVISION' } });
    await espera(prisma.itemComponente.update({ where: { id: linea.id }, data: { cantidad: '3', costoTotal: '1950' } }), /no puede modificarse/);
    await espera(prisma.costoItem.delete({ where: { id: item.id } }), /no puede modificarse/);
    await espera(
      prisma.costoItem.create({ data: { idPlanilla: p.id, numeroItem: 2, codigoItem: '002', descripcion: 'x' } }),
      /no puede modificarse/,
    );
    await espera(
      prisma.costoAdministrativo.create({
        data: { idPlanilla: p.id, categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'IMPORTE_FIJO', importe: '1' },
      }),
      /no puede modificarse/,
    );
    await espera(prisma.planillaCosto.delete({ where: { id: p.id } }), /no se eliminan físicamente/);
  });

  it('valida en BD que el total de la línea sea cantidad × unitario y que los totales cuadren', async () => {
    const { proyecto, admin, unidad } = await base();
    const c = await componente(unidad.id, 'FG-50G');
    const p = await planilla(proyecto.id, admin.id);
    const item = await prisma.costoItem.create({ data: { idPlanilla: p.id, numeroItem: 1, codigoItem: '001', descripcion: 'x' } });
    await espera(
      prisma.itemComponente.create({
        data: {
          idItem: item.id, idComponente: c.id, cantidad: '2', codigoSnapshot: 'x', tipoSnapshot: 'BIEN',
          descripcionSnapshot: 'x', unidadMedidaSnapshot: 'u', monedaOriginal: 'USD', costoUnitarioOriginal: '650',
          costoUnitarioSnapshot: '650', monedaCatalogo: 'USD', costoUnitarioCatalogo: '650', costoTotal: '1000',
        },
      }),
      /ck_ic_total/,
    );
    await espera(
      prisma.planillaCosto.update({ where: { id: p.id }, data: { costoComponentes: '10', costoTotal: '11' } }),
      /ck_planilla_totales/,
    );
    await espera(
      prisma.costoAdministrativo.create({
        data: { idPlanilla: p.id, categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'PORCENTAJE', importe: '1' },
      }),
      // Reingeniería: las planillas de costo de ejecución no admiten costos administrativos (trigger)
      /no admiten costos administrativos/,
    );
    // Las restricciones de costo_administrativo siguen protegiendo el histórico (planillas LEGACY_V1)
    const legacy = await prisma.planillaCosto.create({
      data: { idProyecto: p.idProyecto, codigoPlanilla: 'PC-LEG', nombre: 'Histórica', tipoCambio: '7500', fechaTipoCambio: new Date(), creadoPor: p.creadoPor, modeloCalculo: 'LEGACY_V1' },
    });
    await espera(
      prisma.costoAdministrativo.create({
        data: { idPlanilla: legacy.id, categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'PORCENTAJE', importe: '1' },
      }),
      /ck_ca_porcentaje/,
    );
    await espera(
      prisma.costoAdministrativo.create({
        data: { idPlanilla: legacy.id, categoria: 'GESTION', descripcion: 'x', tipoCalculo: 'MANUAL', importe: '1' },
      }),
      /ck_ca_manual/,
    );
  });
});

describe('Historial y auditoría inmutables', () => {
  it('historial de precios y auditoría solo admiten inserción', async () => {
    const { unidad, admin } = await base();
    const c = await componente(unidad.id, 'FG-50G');
    const h = await prisma.historialPrecio.create({
      data: { idComponente: c.id, costoNuevo: '650', moneda: 'USD', origen: 'MANUAL', idUsuario: admin.id },
    });
    await espera(prisma.historialPrecio.update({ where: { id: h.id }, data: { costoNuevo: '1' } }), /historial inmutable/);
    await espera(prisma.historialPrecio.delete({ where: { id: h.id } }), /historial inmutable/);
    const a = await prisma.auditoria.create({ data: { entidad: 'X', idRegistro: '1', accion: 'CREAR' } });
    await espera(prisma.auditoria.update({ where: { id: a.id }, data: { accion: 'Y' } }), /historial inmutable/);
    await espera(prisma.auditoria.delete({ where: { id: a.id } }), /historial inmutable/);
  });

  it('la vista de trazabilidad devuelve cada uso con sus componentes acompañantes', async () => {
    const { proyecto, admin, unidad } = await base();
    const fg = await componente(unidad.id, 'FG-50G');
    const fc = await componente(unidad.id, 'FC-50G-3Y');
    const p = await planilla(proyecto.id, admin.id);
    const item = await prisma.costoItem.create({ data: { idPlanilla: p.id, numeroItem: 1, codigoItem: '001', descripcion: 'FW' } });
    const linea = (idComponente: number, codigo: string, costo: string, orden: number) => ({
      idItem: item.id, idComponente, orden, cantidad: '1', codigoSnapshot: codigo, tipoSnapshot: 'BIEN' as const,
      descripcionSnapshot: codigo, unidadMedidaSnapshot: 'u', monedaOriginal: 'USD', costoUnitarioOriginal: costo,
      costoUnitarioSnapshot: costo, monedaCatalogo: 'USD', costoUnitarioCatalogo: costo, costoTotal: costo,
    });
    await prisma.itemComponente.create({ data: linea(fg.id, 'FG-50G', '650', 1) });
    await prisma.itemComponente.create({ data: linea(fc.id, 'FC-50G-3Y', '310.5', 2) });
    const filas = await prisma.$queryRaw<{ codigo_snapshot: string; acompanantes: { codigo: string }[]; empresa: string }[]>`
      SELECT codigo_snapshot, acompanantes, empresa FROM v_historial_costo_componente WHERE id_componente = ${fg.id}`;
    expect(filas).toHaveLength(1);
    expect(filas[0].empresa).toBe('Cliente SA');
    expect(filas[0].acompanantes.map((x) => x.codigo)).toEqual(['FC-50G-3Y']);
  });
});

describe('Seguridad: datos semilla', () => {
  it('existen los 7 roles, el administrador tiene todos los permisos y el preventa no aprueba', async () => {
    const roles = await prisma.rol.findMany({ include: { permisos: { include: { permiso: true } } } });
    const total = await prisma.permiso.count();
    const porCodigo = new Map(roles.map((r) => [r.codigo, r.permisos.map((p) => p.permiso.codigo)]));
    expect([...porCodigo.keys()].sort()).toEqual(
      ['ADMINISTRACION', 'ADMINISTRADOR', 'ASESOR_COMERCIAL', 'COORDINADOR_PROYECTO', 'GERENCIA', 'INGENIERO_PREVENTA', 'LEGAL'].sort(),
    );
    expect(porCodigo.get('ADMINISTRADOR')).toHaveLength(total);
    expect(porCodigo.get('INGENIERO_PREVENTA')).not.toContain('costeo.planilla.aprobar');
    expect(porCodigo.get('GERENCIA')).toContain('costeo.planilla.aprobar');
    // Gastos indirectos (§11): cada área registra lo suyo; el costo laboral solo lo ve gerencia
    expect(porCodigo.get('LEGAL')).toEqual(expect.arrayContaining(['indirectos.ver', 'indirectos.registrar.legal']));
    expect(porCodigo.get('LEGAL')).not.toContain('indirectos.registrar.preventa');
    expect(porCodigo.get('ADMINISTRACION')).toEqual(expect.arrayContaining(['indirectos.registrar.administracion', 'indirectos.registrar.estructura']));
    expect(porCodigo.get('INGENIERO_PREVENTA')).toContain('indirectos.registrar.preventa');
    expect(porCodigo.get('ASESOR_COMERCIAL')).not.toContain('indirectos.registrar.preventa');
    expect(porCodigo.get('GERENCIA')).toContain('indirectos.costo_laboral.ver');
    expect(porCodigo.get('COORDINADOR_PROYECTO')).not.toContain('indirectos.costo_laboral.ver');
  });

  it('las 8 entidades licitantes iniciales están cargadas', async () => {
    const nombres = (await prisma.entidadLicitante.findMany()).map((e) => e.nombre).sort();
    expect(nombres).toEqual(['BID', 'CONATEL', 'DNCP', 'ITAIPU', 'PTI', 'TESAI', 'UNOPS', 'UPNP']);
  });

  it('un usuario con MFA habilitado debe tener secreto cifrado', async () => {
    await espera(
      prisma.usuario.create({
        data: { nombre: 'a', apellido: 'b', email: 'b@x.com', passwordHash: 'x', mfaHabilitado: true },
      }),
      /ck_usuario_mfa_secreto/,
    );
  });
});

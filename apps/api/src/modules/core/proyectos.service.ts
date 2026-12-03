import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { type Paginacion, type ProyectoInput } from '@erp/shared';
import { Conflicto, Prohibido, NoEncontrado, ReglaNegocio } from '../../common/errores';
import { orden, pagina, skipTake } from '../../common/paginacion';
import { planillaActiva } from '../../common/planilla-activa';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService, diferencias } from '../audit/audit.service';
import { PermisosService, TODOS } from '../security/permisos.service';

export interface FiltroProyectos extends Paginacion {
  idEmpresa?: number;
  estado?: string;
  prioridad?: string;
  idResponsable?: number;
  idTipoVenta?: number;
  sinVenta?: boolean;
}

const SELECT_PLANILLA_RESUMEN = {
  id: true,
  codigoPlanilla: true,
  version: true,
  estado: true,
  costoTotal: true,
  fechaAprobacion: true,
  fechaActualizacion: true,
} satisfies Prisma.PlanillaCostoSelect;

const fecha = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);

@Injectable()
export class ProyectosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly permisos: PermisosService,
  ) {}

  /** Restringe a proyectos de los que el usuario es miembro, salvo que tenga visión global. */
  async filtroVisibilidad(idUsuario: number): Promise<Prisma.ProyectoWhereInput> {
    if (await this.permisos.veTodosLosProyectos(idUsuario)) return {};
    return { miembros: { some: { idUsuario } } };
  }

  async listar(f: FiltroProyectos, idUsuario: number) {
    const where: Prisma.ProyectoWhereInput = {
      AND: [
        await this.filtroVisibilidad(idUsuario),
        {
          idEmpresa: f.idEmpresa,
          estado: f.estado as Prisma.ProyectoWhereInput['estado'],
          prioridad: f.prioridad as Prisma.ProyectoWhereInput['prioridad'],
          idResponsable: f.idResponsable,
          ...(f.sinVenta ? { idVenta: null } : {}),
          ...(f.idTipoVenta ? { venta: { idTipoVenta: f.idTipoVenta } } : {}),
        },
        f.q
          ? {
              OR: [
                { nombre: { contains: f.q, mode: 'insensitive' } },
                { codigoProyecto: { contains: f.q, mode: 'insensitive' } },
                { empresa: { razonSocial: { contains: f.q, mode: 'insensitive' } } },
              ],
            }
          : {},
      ],
    };
    const [datos, total] = await Promise.all([
      this.prisma.proyecto.findMany({
        where,
        orderBy: orden(f, ['codigoProyecto', 'nombre', 'estado', 'prioridad', 'fechaCreacion', 'fechaActualizacion', 'fechaCierre'] as const, 'fechaActualizacion'),
        ...skipTake(f),
        include: {
          empresa: { select: { id: true, razonSocial: true, nombreComercial: true } },
          venta: { select: { id: true, nombreProceso: true, tipoVenta: true, entidad: { select: { nombre: true } } } },
          responsable: { select: { id: true, nombre: true, apellido: true } },
          planillas: { select: SELECT_PLANILLA_RESUMEN },
        },
      }),
      this.prisma.proyecto.count({ where }),
    ]);
    return pagina(
      datos.map(({ planillas, ...p }) => ({
        ...p,
        cantidadPlanillas: planillas.length,
        planillaActiva: planillaActiva(planillas),
      })),
      total,
      f,
    );
  }

  async opciones(idUsuario: number) {
    return this.prisma.proyecto.findMany({
      where: await this.filtroVisibilidad(idUsuario),
      select: { id: true, codigoProyecto: true, nombre: true },
      orderBy: { codigoProyecto: 'desc' },
    });
  }

  async ficha(id: number, idUsuario: number) {
    const p = await this.prisma.proyecto.findUnique({
      where: { id },
      include: {
        empresa: true,
        venta: { include: { tipoVenta: true, entidad: true } },
        responsable: { select: { id: true, nombre: true, apellido: true, email: true } },
        creador: { select: { id: true, nombre: true, apellido: true } },
        miembros: {
          include: {
            usuario: { select: { id: true, nombre: true, apellido: true, email: true } },
            rol: { select: { id: true, codigo: true, nombre: true } },
          },
          orderBy: { fechaCreacion: 'asc' },
        },
        planillas: { select: SELECT_PLANILLA_RESUMEN },
      },
    });
    if (!p) throw new NoEncontrado('Proyecto', id);
    const { planillas, ...resto } = p;
    return {
      ...resto,
      cantidadPlanillas: planillas.length,
      planillaActiva: planillaActiva(planillas),
      permisos: await this.permisos.listaEnProyecto(idUsuario, id),
    };
  }

  private async siguienteCodigo(tx: Prisma.TransactionClient) {
    const anio = new Date().getFullYear();
    const prefijo = `PRY-${anio}-`;
    // DEF-030: las altas simultáneas se serializan por año (bloqueo consultivo de la transacción)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('proyecto-codigo:' || ${anio}::text))`;
    const ultimo = await tx.proyecto.findFirst({
      where: { codigoProyecto: { startsWith: prefijo } },
      orderBy: { codigoProyecto: 'desc' },
      select: { codigoProyecto: true },
    });
    const n = ultimo ? Number(ultimo.codigoProyecto.slice(prefijo.length)) + 1 : 1;
    return `${prefijo}${String(n).padStart(4, '0')}`;
  }

  private async validar(d: Partial<ProyectoInput>) {
    if (d.idEmpresa) {
      const e = await this.prisma.empresa.findUnique({ where: { id: d.idEmpresa } });
      if (!e) throw new ReglaNegocio('La empresa no existe');
      if (e.estado !== 'ACTIVO') throw new ReglaNegocio('La empresa está inactiva');
    }
    if (d.idVenta) {
      if (!(await this.prisma.venta.findUnique({ where: { id: d.idVenta } }))) throw new ReglaNegocio('La venta no existe');
    }
    if (d.idResponsable) {
      const u = await this.prisma.usuario.findUnique({ where: { id: d.idResponsable } });
      if (!u || u.estado === 'INACTIVO') throw new ReglaNegocio('El responsable no existe o está inactivo');
    }
    if (d.fechaInicio && d.fechaCierre && d.fechaCierre < d.fechaInicio) {
      throw new ReglaNegocio('La fecha de cierre no puede ser anterior a la de inicio');
    }
  }

  async crear(d: ProyectoInput, idUsuario: number) {
    await this.validar(d);
    // Reintenta ante colisión de código autogenerado (creaciones concurrentes)
    for (let intento = 0; intento < 3; intento++) {
      try {
        return await this.prisma.tx(async (tx) => {
          const codigo = d.codigoProyecto?.trim() || (await this.siguienteCodigo(tx));
          const p = await tx.proyecto.create({
            data: {
              ...d,
              codigoProyecto: codigo.toUpperCase(),
              fechaInicio: fecha(d.fechaInicio),
              fechaCierre: fecha(d.fechaCierre),
              creadoPor: idUsuario,
            },
          });
          await this.audit.registrar(tx, { entidad: 'PROYECTO', idRegistro: p.id, idProyecto: p.id, accion: 'CREAR', despues: p });
          return p;
        });
      } catch (e) {
        const dup = e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
        if (!dup) throw e;
        if (d.codigoProyecto) throw new Conflicto('Ya existe un proyecto con ese código', 'CODIGO_DUPLICADO');
      }
    }
    throw new Conflicto('No se pudo generar un código de proyecto único; reintente');
  }

  async editar(id: number, d: Partial<ProyectoInput>) {
    const antes = await this.prisma.proyecto.findUnique({ where: { id } });
    if (!antes) throw new NoEncontrado('Proyecto', id);
    await this.validar({
      ...d,
      fechaInicio: d.fechaInicio !== undefined ? d.fechaInicio : antes.fechaInicio?.toISOString().slice(0, 10),
      fechaCierre: d.fechaCierre !== undefined ? d.fechaCierre : antes.fechaCierre?.toISOString().slice(0, 10),
    });
    return this.prisma.tx(async (tx) => {
      const p = await tx.proyecto.update({
        where: { id },
        data: {
          ...d,
          codigoProyecto: d.codigoProyecto ? d.codigoProyecto.toUpperCase() : undefined,
          fechaInicio: fecha(d.fechaInicio),
          fechaCierre: fecha(d.fechaCierre),
        },
      });
      const dif = diferencias(antes, p);
      if (dif.hayCambios) {
        await this.audit.registrar(tx, {
          entidad: 'PROYECTO',
          idRegistro: id,
          idProyecto: id,
          accion: d.estado && d.estado !== antes.estado ? 'CAMBIO_ESTADO' : 'EDITAR',
          antes: dif.antes,
          despues: dif.despues,
        });
      }
      return p;
    });
  }

  async agregarMiembro(idProyecto: number, idUsuario: number, idRol: number, idActor: number) {
    const [rol, usuario] = await Promise.all([
      this.prisma.rol.findUnique({ where: { id: idRol } }),
      this.prisma.usuario.findUnique({ where: { id: idUsuario } }),
    ]);
    if (!rol || !rol.asignableProyecto) throw new ReglaNegocio('El rol no existe o no puede asignarse a proyectos');
    if (!usuario || usuario.estado === 'INACTIVO') throw new ReglaNegocio('El usuario no existe o está inactivo');
    // DEF-001: sin escalada de privilegios. Nadie se asigna roles a sí mismo (salvo el administrador global)
    // y solo se otorgan roles cuyos permisos de proyecto ya tiene quien asigna en ese proyecto.
    const delActor = await this.permisos.enProyecto(idActor, idProyecto);
    const esAdmin = delActor.has(TODOS);
    if (idUsuario === idActor && !esAdmin) {
      throw new Prohibido('No puede asignarse roles a sí mismo; solicítelo a otro responsable del proyecto', 'AUTO_ASIGNACION');
    }
    if (!esAdmin) {
      const permisosRol = await this.prisma.rolPermiso.findMany({ where: { idRol, permiso: { soloGlobal: false } }, include: { permiso: true } });
      const faltantes = permisosRol.map((rp) => rp.permiso.codigo).filter((c) => !delActor.has(c));
      if (faltantes.length) {
        throw new Prohibido(`No puede otorgar el rol ${rol.nombre}: incluye permisos que usted no tiene en este proyecto (${faltantes.join(', ')})`, 'ESCALADA_PRIVILEGIOS');
      }
    }
    const existe = await this.prisma.proyectoUsuario.findUnique({
      where: { idProyecto_idUsuario_idRol: { idProyecto, idUsuario, idRol } },
    });
    if (existe) throw new Conflicto('El usuario ya tiene ese rol en el proyecto');
    return this.prisma.tx(async (tx) => {
      const m = await tx.proyectoUsuario.create({ data: { idProyecto, idUsuario, idRol, asignadoPor: idActor } });
      await this.audit.registrar(tx, {
        entidad: 'PROYECTO',
        idRegistro: idProyecto,
        idProyecto,
        accion: 'MIEMBRO_AGREGADO',
        despues: { usuario: usuario.email, rol: rol.codigo },
      });
      return m;
    });
  }

  async quitarMiembro(idProyecto: number, idUsuario: number, idRol: number) {
    const m = await this.prisma.proyectoUsuario.findUnique({
      where: { idProyecto_idUsuario_idRol: { idProyecto, idUsuario, idRol } },
      include: { usuario: true, rol: true },
    });
    if (!m) throw new NoEncontrado('Asignación');
    return this.prisma.tx(async (tx) => {
      await tx.proyectoUsuario.delete({ where: { idProyecto_idUsuario_idRol: { idProyecto, idUsuario, idRol } } });
      await this.audit.registrar(tx, {
        entidad: 'PROYECTO',
        idRegistro: idProyecto,
        idProyecto,
        accion: 'MIEMBRO_QUITADO',
        antes: { usuario: m.usuario.email, rol: m.rol.codigo },
      });
      return { ok: true };
    });
  }

  actividad(idProyecto: number) {
    return this.prisma.auditoria.findMany({
      where: { idProyecto },
      orderBy: { fechaHora: 'desc' },
      take: 30,
      include: { usuario: { select: { nombre: true, apellido: true } } },
    });
  }
}

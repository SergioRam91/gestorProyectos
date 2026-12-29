import { Injectable } from '@nestjs/common';
import { Prisma, TipoRecurso } from '@prisma/client';
import { costoPorHora, ErrorIndirectos } from '@erp/shared';
import { Conflicto, NoEncontrado, Prohibido, ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

type Datos = Record<string, any>;
const fecha = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const diaAnterior = (s: string) => new Date(fecha(s).getTime() - 86_400_000);

const PREFIJO: Record<TipoRecurso, string> = { HUMANO: 'RH', OPERATIVO: 'RO', TECNICO: 'RT', MATERIAL: 'RM' };
const RUBRO: Record<TipoRecurso, Prisma.RecursoInternoUncheckedCreateInput['rubroCosto']> = {
  HUMANO: 'MANO_OBRA',
  OPERATIVO: 'SERVICIO',
  TECNICO: 'EQUIPO',
  MATERIAL: 'BIEN',
};

/** Costo unitario de un recurso a una fecha, con su origen (trazabilidad del snapshot). */
export interface CostoRecurso {
  costoUnitario: string;
  moneda: string;
  /** Vigencia de costo usada; null si el costo viene del componente referenciado. */
  idRecursoCosto: number | null;
  origen: 'RECURSO' | 'COMPONENTE';
}

export interface PermisosRecurso {
  /** Ver y registrar el costo laboral (dato sensible) de los recursos humanos. */
  costoLaboral: boolean;
  /** Administrar el catálogo de recursos y los costos no laborales. */
  administrar: boolean;
}

/**
 * Catálogo centralizado de recursos (§2.2): humanos, operativos, técnicos/herramientas y materiales/consumibles.
 * Reutiliza `recurso_interno` / `recurso_costo` del módulo de gastos indirectos: un único catálogo para los servicios
 * por recursos, las líneas de recurso de la planilla y las horas de los gastos indirectos.
 *
 * - Recurso humano: costo por hora = costo laboral mensual total ÷ horas productivas (historial con vigencia; el
 *   costo laboral y el costo por hora individual son sensibles: solo con indirectos.costo_laboral.ver).
 * - Otros recursos: costo unitario por su unidad, con vigencia.
 * - Material que referencia un componente del catálogo maestro: el costo se toma del componente (no se duplica).
 * Los costos son de solo inserción: un cambio registra una nueva vigencia y no altera las planillas existentes.
 */
type OyenteCosto = (tx: Tx, idRecurso: number, idUsuario: number) => Promise<unknown>;

@Injectable()
export class RecursosService {
  private oyentes: OyenteCosto[] = [];
  /** El catálogo de componentes se suscribe para recalcular los servicios por recursos (evita una dependencia circular). */
  alCambiarCosto(f: OyenteCosto) {
    this.oyentes.push(f);
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ consulta
  async listar(f: { tipo?: TipoRecurso; soloActivos?: boolean; q?: string }, permisos: Pick<PermisosRecurso, 'costoLaboral'>) {
    const hoy = new Date();
    const filas = await this.prisma.recursoInterno.findMany({
      where: {
        ...(f.soloActivos ? { estado: 'ACTIVO' as const } : {}),
        ...(f.tipo ? { tipo: f.tipo } : {}),
        ...(f.q ? { OR: [{ nombre: { contains: f.q, mode: 'insensitive' as const } }, { codigo: { contains: f.q.toUpperCase() } }] } : {}),
      },
      orderBy: [{ tipo: 'asc' }, { nombre: 'asc' }],
      include: {
        departamento: { select: { id: true, nombre: true } },
        categoria: { select: { id: true, nombre: true, area: true } },
        unidadMedida: { select: { id: true, nombre: true, abreviatura: true } },
        componente: { select: { id: true, codigoComponente: true, descripcion: true, costoUnitarioReferencia: true, monedaReferencia: true, tipoComponente: true } },
        costos: { orderBy: { vigenteDesde: 'desc' } },
        _count: { select: { enServicios: true } },
      },
    });
    return filas.map(({ costos, componente, _count, ...r }) => {
      const vigente = costos.find((c) => c.vigenteDesde <= hoy && (!c.vigenteHasta || c.vigenteHasta >= hoy)) ?? null;
      const verImporte = r.tipo !== 'HUMANO' || permisos.costoLaboral;
      const delComponente = this.costoDelComponente(r.tipo, componente?.id ?? null, !!vigente);
      return {
        ...r,
        tasaIva: r.tasaIva.toString(),
        componente: componente
          ? { id: componente.id, codigoComponente: componente.codigoComponente, descripcion: componente.descripcion, tipoComponente: componente.tipoComponente }
          : null,
        serviciosQueLoUsan: _count.enServicios,
        tieneCostoVigente: !!vigente || delComponente,
        costoDelComponente: delComponente,
        // Costo unitario vigente (por hora en humanos). En humanos solo con el permiso de costo laboral.
        costoVigente: !verImporte
          ? null
          : vigente
            ? this.costoPublico(vigente, permisos.costoLaboral)
            : delComponente && componente
              ? { costoUnitario: componente.costoUnitarioReferencia.toString(), moneda: componente.monedaReferencia, origen: 'COMPONENTE' }
              : null,
        historialCostos: verImporte ? costos.map((c) => this.costoPublico(c, permisos.costoLaboral)) : null,
      };
    });
  }

  /** Un material que referencia un componente toma su costo; los demás, solo si no tienen costo propio (migrados). */
  private costoDelComponente(tipo: TipoRecurso, idComponente: number | null, tieneCostoPropio: boolean) {
    return !!idComponente && (tipo === 'MATERIAL' || !tieneCostoPropio);
  }

  private costoPublico(c: Prisma.RecursoCostoGetPayload<object>, verLaboral: boolean) {
    const laboral = c.costoLaboralMensual !== null;
    return {
      id: c.id,
      vigenteDesde: iso(c.vigenteDesde),
      vigenteHasta: iso(c.vigenteHasta),
      moneda: c.moneda,
      costoUnitario: c.costoHora.toString(),
      costoHora: c.costoHora.toString(),
      costoLaboralMensual: laboral && verLaboral ? c.costoLaboralMensual!.toString() : null,
      desglose: laboral && verLaboral ? c.desglose : null,
      horasProductivas: c.horasProductivas?.toString() ?? null,
      observaciones: c.observaciones,
      fechaRegistro: c.fechaRegistro,
      origen: 'RECURSO' as const,
    };
  }

  // ------------------------------------------------------------------ alta y edición
  private async validarComponente(tx: Tx, tipo: TipoRecurso, idComponente: number | null | undefined) {
    if (!idComponente) return;
    const c = await tx.componente.findUnique({ where: { id: idComponente }, select: { tipoComponente: true, modoCosto: true, codigoComponente: true } });
    if (!c) throw new NoEncontrado('Componente', idComponente);
    if (c.modoCosto === 'POR_RECURSOS') {
      throw new ReglaNegocio(`${c.codigoComponente} es un servicio por recursos: un recurso no puede referenciar a otro servicio`, 'COMPONENTE_POR_RECURSOS');
    }
    if (tipo === 'HUMANO' && c.tipoComponente !== 'SERVICIO') {
      throw new ReglaNegocio('Un recurso humano solo puede vincularse a un componente de tipo servicio (mano de obra)', 'COMPONENTE_NO_SERVICIO');
    }
    if (tipo === 'MATERIAL' && c.tipoComponente !== 'BIEN') {
      throw new ReglaNegocio('Un material o consumible solo puede referenciar un bien del catálogo maestro', 'COMPONENTE_NO_BIEN');
    }
  }

  private async siguienteCodigo(tx: Tx, tipo: TipoRecurso) {
    const prefijo = PREFIJO[tipo];
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('recurso-codigo'))`;
    const [fila] = await tx.$queryRaw<{ n: number | null }[]>`
      SELECT max(substring(codigo from ${`^${prefijo}-(\\d+)$`})::int) AS n FROM recurso_interno`;
    return `${prefijo}-${String((fila?.n ?? 0) + 1).padStart(3, '0')}`;
  }

  private async unidadPorDefecto(tx: Tx, tipo: TipoRecurso) {
    const u = await tx.unidadMedida.findFirst({ where: { abreviatura: tipo === 'HUMANO' ? 'h' : 'u' }, orderBy: { id: 'asc' } });
    return u?.id ?? null;
  }

  private ivaCoherente(d: Datos) {
    if (d.condicionIva && d.condicionIva !== 'GRAVADO' && d.tasaIva && Number(d.tasaIva) !== 0) {
      throw new ReglaNegocio('Un recurso exento o no gravado no lleva tasa de IVA', 'IVA_INCONSISTENTE');
    }
  }

  async crear(d: Datos, idUsuario: number) {
    const tipo = (d.tipo ?? 'HUMANO') as TipoRecurso;
    this.ivaCoherente(d);
    return this.prisma
      .tx(async (tx) => {
        await this.validarComponente(tx, tipo, d.idComponente);
        const humano = tipo === 'HUMANO';
        const condicionIva = d.condicionIva ?? (humano ? 'NO_GRAVADO' : 'GRAVADO');
        const r = await tx.recursoInterno.create({
          data: {
            ...(d as Prisma.RecursoInternoUncheckedCreateInput),
            tipo,
            codigo: d.codigo ?? (await this.siguienteCodigo(tx, tipo)),
            idUnidadMedida: d.idUnidadMedida ?? (await this.unidadPorDefecto(tx, tipo)),
            rubroCosto: d.rubroCosto ?? RUBRO[tipo],
            condicionIva,
            // Tasa por defecto: la del catálogo de componentes (10 %) para gravados; editable
            tasaIva: d.tasaIva ?? (condicionIva === 'GRAVADO' ? '10' : '0'),
            creadoPor: idUsuario,
          },
        });
        await this.audit.registrar(tx, { entidad: 'RECURSO_INTERNO', idRegistro: r.id, accion: 'CREAR', despues: r });
        return r;
      })
      .catch((e) => this.unico(e));
  }

  async editar(id: number, d: Datos) {
    this.ivaCoherente(d);
    return this.prisma
      .tx(async (tx) => {
        const antes = await tx.recursoInterno.findUnique({ where: { id }, include: { _count: { select: { costos: true } } } });
        if (!antes) throw new NoEncontrado('Recurso', id);
        const tipo = (d.tipo ?? antes.tipo) as TipoRecurso;
        if (tipo !== antes.tipo && (tipo === 'HUMANO' || antes.tipo === 'HUMANO') && antes._count.costos > 0) {
          throw new ReglaNegocio('No se puede cambiar entre recurso humano y otro tipo cuando ya tiene costos registrados', 'TIPO_CON_COSTOS');
        }
        await this.validarComponente(tx, tipo, d.idComponente === undefined ? antes.idComponente : d.idComponente);
        const condicion = d.condicionIva ?? antes.condicionIva;
        const data: Datos = { ...d, revisionPendiente: false }; // editar = revisado
        if (condicion !== 'GRAVADO') data.tasaIva = '0';
        const { _count, ...previo } = antes;
        const r = await tx.recursoInterno.update({ where: { id }, data });
        await this.audit.registrar(tx, { entidad: 'RECURSO_INTERNO', idRegistro: id, accion: 'EDITAR', antes: previo, despues: r });
        return r;
      })
      .catch((e) => this.unico(e));
  }

  private unico(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new Conflicto('Ya existe un recurso con ese código');
    throw e;
  }

  // ------------------------------------------------------------------ costos
  /**
   * Nuevo costo (solo inserción). Cierra la vigencia anterior el día previo. Lo ya usado en planillas, servicios
   * copiados y gastos indirectos conserva el costo de su snapshot: no se recalcula.
   */
  async registrarCosto(idRecurso: number, d: Datos, idUsuario: number, permisos: PermisosRecurso) {
    const r = await this.prisma.recursoInterno.findUnique({ where: { id: idRecurso } });
    if (!r) throw new NoEncontrado('Recurso', idRecurso);
    const humano = r.tipo === 'HUMANO';
    let costoUnitario: string;
    if (humano) {
      if (!permisos.costoLaboral) throw new Prohibido('Registrar el costo laboral de un recurso humano requiere el permiso indirectos.costo_laboral.ver');
      if (d.costoLaboralMensual === undefined || d.horasProductivas === undefined) {
        throw new ReglaNegocio('Indique el costo laboral mensual total y las horas productivas del mes', 'DATOS_INCOMPLETOS');
      }
      try {
        costoUnitario = costoPorHora(d.costoLaboralMensual, d.horasProductivas);
      } catch (e) {
        if (e instanceof ErrorIndirectos) throw new ReglaNegocio(e.message, e.codigo);
        throw e;
      }
    } else {
      if (!permisos.administrar) throw new Prohibido('Registrar el costo de un recurso requiere el permiso catalogo.recurso.administrar');
      if (r.tipo === 'MATERIAL' && r.idComponente) {
        throw new ReglaNegocio('Este material referencia un componente del catálogo maestro: su costo es el del componente', 'COSTO_DEL_COMPONENTE');
      }
      if (d.costoUnitario === undefined) throw new ReglaNegocio('Indique el costo unitario del recurso', 'DATOS_INCOMPLETOS');
      if (d.costoLaboralMensual !== undefined || d.horasProductivas !== undefined) {
        throw new ReglaNegocio('El costo laboral y las horas productivas solo corresponden a recursos humanos', 'DATOS_INCONSISTENTES');
      }
      costoUnitario = d.costoUnitario;
    }
    return this.prisma.tx(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('recurso-costo:' || ${idRecurso}::text))`;
      const desde = fecha(d.vigenteDesde);
      const posterior = await tx.recursoCosto.findFirst({ where: { idRecurso, vigenteDesde: { gte: desde } } });
      if (posterior) throw new ReglaNegocio(`Ya existe un costo con vigencia desde ${iso(posterior.vigenteDesde)}; la nueva vigencia debe ser posterior`, 'VIGENCIA_SUPERPUESTA');
      const abierto = await tx.recursoCosto.findFirst({ where: { idRecurso, vigenteHasta: null } });
      if (abierto) await tx.recursoCosto.update({ where: { id: abierto.id }, data: { vigenteHasta: diaAnterior(d.vigenteDesde) } });
      const c = await tx.recursoCosto.create({
        data: {
          idRecurso,
          vigenteDesde: desde,
          moneda: d.moneda,
          costoLaboralMensual: humano ? d.costoLaboralMensual : null,
          desglose: humano && d.desglose ? d.desglose : Prisma.JsonNull,
          horasProductivas: humano ? d.horasProductivas : null,
          costoHora: costoUnitario,
          observaciones: d.observaciones,
          registradoPor: idUsuario,
        },
      });
      // Auditoría: en recursos humanos sin importes (dato sensible)
      await this.audit.registrar(tx, {
        entidad: 'RECURSO_COSTO',
        idRegistro: c.id,
        accion: 'CREAR',
        despues: humano
          ? { idRecurso, vigenteDesde: d.vigenteDesde, horasProductivas: d.horasProductivas, moneda: d.moneda, cierraVigencia: abierto?.id ?? null }
          : { idRecurso, vigenteDesde: d.vigenteDesde, costoUnitario, moneda: d.moneda, cierraVigencia: abierto?.id ?? null },
      });
      const propagacion: unknown[] = [];
      for (const f of this.oyentes) propagacion.push(await f(tx, idRecurso, idUsuario));
      return { ...this.costoPublico(c, permisos.costoLaboral), propagacion };
    });
  }

  /** Costo laboral vigente de un recurso humano en una fecha (horas de los gastos indirectos). */
  async costoVigente(tx: Tx | PrismaService, idRecurso: number, en: Date) {
    const c = await tx.recursoCosto.findFirst({
      where: { idRecurso, vigenteDesde: { lte: en }, OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: en } }] },
      orderBy: { vigenteDesde: 'desc' },
    });
    if (!c) {
      const r = await tx.recursoInterno.findUnique({ where: { id: idRecurso }, select: { nombre: true } });
      throw new ReglaNegocio(`El recurso ${r?.nombre ?? idRecurso} no tiene un costo vigente al ${iso(en)}`, 'SIN_COSTO_VIGENTE');
    }
    return c;
  }

  /**
   * Costo unitario de cualquier recurso a una fecha (servicios por recursos y líneas de la planilla): el costo propio
   * vigente o, en materiales que referencian un componente (y recursos migrados sin costo propio), el costo de
   * referencia del componente.
   */
  async costoUnitario(tx: Tx | PrismaService, idRecurso: number, en: Date): Promise<CostoRecurso> {
    const r = await tx.recursoInterno.findUnique({
      where: { id: idRecurso },
      include: { componente: { select: { costoUnitarioReferencia: true, monedaReferencia: true } } },
    });
    if (!r) throw new NoEncontrado('Recurso', idRecurso);
    const propio =
      r.tipo === 'MATERIAL' && r.idComponente
        ? null
        : await tx.recursoCosto.findFirst({
            where: { idRecurso, vigenteDesde: { lte: en }, OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: en } }] },
            orderBy: { vigenteDesde: 'desc' },
          });
    if (propio) return { costoUnitario: propio.costoHora.toString(), moneda: propio.moneda, idRecursoCosto: propio.id, origen: 'RECURSO' };
    if (r.componente) {
      return { costoUnitario: r.componente.costoUnitarioReferencia.toString(), moneda: r.componente.monedaReferencia, idRecursoCosto: null, origen: 'COMPONENTE' };
    }
    throw new ReglaNegocio(`El recurso ${r.codigo} · ${r.nombre} no tiene un costo vigente al ${iso(en)}`, 'SIN_COSTO_VIGENTE');
  }
}

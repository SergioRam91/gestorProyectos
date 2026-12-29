import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { costoPorHora, ErrorIndirectos } from '@erp/shared';
import { Conflicto, NoEncontrado, ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

type Datos = Record<string, any>;
const fecha = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const diaAnterior = (s: string) => new Date(fecha(s).getTime() - 86_400_000);

/**
 * Configuración del módulo de gastos indirectos: categorías, conceptos, departamentos, recursos internos con su costo
 * laboral (historial con vigencia; dato sensible) y políticas de distribución (versionadas; una aprobada no cambia).
 */
@Injectable()
export class CatalogoIndirectosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ categorías y conceptos
  async catalogo(soloActivos: boolean) {
    const where = soloActivos ? { estado: 'ACTIVO' as const } : {};
    return this.prisma.indirectoCategoria.findMany({
      where,
      orderBy: [{ orden: 'asc' }, { id: 'asc' }],
      include: { conceptos: { where, orderBy: [{ orden: 'asc' }, { id: 'asc' }] } },
    });
  }

  private unico(err: unknown, que: string): never {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new Conflicto(`Ya existe ${que} con ese código`, 'CODIGO_DUPLICADO');
    throw err;
  }

  async crearCategoria(d: Datos) {
    return this.prisma
      .tx(async (tx) => {
        const c = await tx.indirectoCategoria.create({ data: d as Prisma.IndirectoCategoriaCreateInput });
        await this.audit.registrar(tx, { entidad: 'INDIRECTO_CATEGORIA', idRegistro: c.id, accion: 'CREAR', despues: c });
        return c;
      })
      .catch((e) => this.unico(e, 'una categoría'));
  }

  async editarCategoria(id: number, d: Datos) {
    return this.prisma
      .tx(async (tx) => {
        const antes = await tx.indirectoCategoria.findUnique({ where: { id } });
        if (!antes) throw new NoEncontrado('Categoría', id);
        const c = await tx.indirectoCategoria.update({ where: { id }, data: d });
        await this.audit.registrar(tx, { entidad: 'INDIRECTO_CATEGORIA', idRegistro: id, accion: 'EDITAR', antes, despues: c });
        return c;
      })
      .catch((e) => this.unico(e, 'una categoría'));
  }

  async crearConcepto(d: Datos) {
    return this.prisma
      .tx(async (tx) => {
        if (!(await tx.indirectoCategoria.findUnique({ where: { id: d.idCategoria } }))) throw new NoEncontrado('Categoría', d.idCategoria);
        const c = await tx.indirectoConcepto.create({ data: d as Prisma.IndirectoConceptoUncheckedCreateInput });
        await this.audit.registrar(tx, { entidad: 'INDIRECTO_CONCEPTO', idRegistro: c.id, accion: 'CREAR', despues: c });
        return c;
      })
      .catch((e) => this.unico(e, 'un concepto'));
  }

  async editarConcepto(id: number, d: Datos) {
    return this.prisma
      .tx(async (tx) => {
        const antes = await tx.indirectoConcepto.findUnique({ where: { id } });
        if (!antes) throw new NoEncontrado('Concepto', id);
        // Cambiar el método no altera los gastos ya registrados (cada gasto conserva su propio método).
        const c = await tx.indirectoConcepto.update({ where: { id }, data: d });
        await this.audit.registrar(tx, { entidad: 'INDIRECTO_CONCEPTO', idRegistro: id, accion: 'EDITAR', antes, despues: c });
        return c;
      })
      .catch((e) => this.unico(e, 'un concepto'));
  }

  // ------------------------------------------------------------------ departamentos
  departamentos() {
    return this.prisma.departamento.findMany({ orderBy: { nombre: 'asc' } });
  }
  async crearDepartamento(d: Datos) {
    return this.prisma
      .tx(async (tx) => {
        const x = await tx.departamento.create({ data: d as Prisma.DepartamentoCreateInput });
        await this.audit.registrar(tx, { entidad: 'DEPARTAMENTO', idRegistro: x.id, accion: 'CREAR', despues: x });
        return x;
      })
      .catch((e) => this.unico(e, 'un departamento'));
  }
  async editarDepartamento(id: number, d: Datos) {
    return this.prisma
      .tx(async (tx) => {
        const antes = await tx.departamento.findUnique({ where: { id } });
        if (!antes) throw new NoEncontrado('Departamento', id);
        const x = await tx.departamento.update({ where: { id }, data: d });
        await this.audit.registrar(tx, { entidad: 'DEPARTAMENTO', idRegistro: id, accion: 'EDITAR', antes, despues: x });
        return x;
      })
      .catch((e) => this.unico(e, 'un departamento'));
  }

  // ------------------------------------------------------------------ recursos internos
  /** Lista de recursos. Sin el permiso de costo laboral solo se informa si tienen costo vigente (no los importes). */
  async recursos(verCosto: boolean, soloActivos = false) {
    const hoy = new Date();
    const filas = await this.prisma.recursoInterno.findMany({
      where: soloActivos ? { estado: 'ACTIVO' } : {},
      orderBy: { nombre: 'asc' },
      include: {
        departamento: { select: { id: true, nombre: true } },
        categoria: { select: { id: true, nombre: true, area: true } },
        componente: { select: { id: true, codigoComponente: true, descripcion: true } },
        costos: { orderBy: { vigenteDesde: 'desc' } },
      },
    });
    return filas.map(({ costos, ...r }) => {
      const vigente = costos.find((c) => c.vigenteDesde <= hoy && (!c.vigenteHasta || c.vigenteHasta >= hoy)) ?? null;
      return {
        ...r,
        tieneCostoVigente: !!vigente,
        costoVigente: verCosto && vigente ? this.costoPublico(vigente) : null,
        historialCostos: verCosto ? costos.map((c) => this.costoPublico(c)) : null,
      };
    });
  }

  private costoPublico(c: Prisma.RecursoCostoGetPayload<object>) {
    return {
      id: c.id,
      vigenteDesde: iso(c.vigenteDesde),
      vigenteHasta: iso(c.vigenteHasta),
      moneda: c.moneda,
      costoLaboralMensual: c.costoLaboralMensual.toString(),
      desglose: c.desglose,
      horasProductivas: c.horasProductivas.toString(),
      costoHora: c.costoHora.toString(),
      observaciones: c.observaciones,
      fechaRegistro: c.fechaRegistro,
    };
  }

  private async validarComponente(tx: Tx, idComponente: number | null | undefined) {
    if (!idComponente) return;
    const c = await tx.componente.findUnique({ where: { id: idComponente }, select: { tipoComponente: true } });
    if (!c) throw new NoEncontrado('Componente', idComponente);
    if (c.tipoComponente !== 'SERVICIO') throw new ReglaNegocio('Solo se puede vincular un componente de tipo servicio (mano de obra)', 'COMPONENTE_NO_SERVICIO');
  }

  async crearRecurso(d: Datos, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      await this.validarComponente(tx, d.idComponente);
      const r = await tx.recursoInterno.create({ data: { ...(d as Prisma.RecursoInternoUncheckedCreateInput), creadoPor: idUsuario } });
      await this.audit.registrar(tx, { entidad: 'RECURSO_INTERNO', idRegistro: r.id, accion: 'CREAR', despues: r });
      return r;
    });
  }

  async editarRecurso(id: number, d: Datos) {
    return this.prisma.tx(async (tx) => {
      const antes = await tx.recursoInterno.findUnique({ where: { id } });
      if (!antes) throw new NoEncontrado('Recurso interno', id);
      await this.validarComponente(tx, d.idComponente);
      const r = await tx.recursoInterno.update({ where: { id }, data: d });
      await this.audit.registrar(tx, { entidad: 'RECURSO_INTERNO', idRegistro: id, accion: 'EDITAR', antes, despues: r });
      return r;
    });
  }

  /**
   * Nuevo costo laboral (solo inserción). Cierra la vigencia del costo anterior el día previo. Las estimaciones ya
   * registradas conservan el costo por hora que usaron (snapshot): no se recalculan.
   */
  async registrarCosto(idRecurso: number, d: Datos, idUsuario: number) {
    let costoHora: string;
    try {
      costoHora = costoPorHora(d.costoLaboralMensual, d.horasProductivas);
    } catch (e) {
      if (e instanceof ErrorIndirectos) throw new ReglaNegocio(e.message, e.codigo);
      throw e;
    }
    return this.prisma.tx(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('recurso-costo:' || ${idRecurso}::text))`;
      if (!(await tx.recursoInterno.findUnique({ where: { id: idRecurso } }))) throw new NoEncontrado('Recurso interno', idRecurso);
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
          costoLaboralMensual: d.costoLaboralMensual,
          desglose: d.desglose ?? Prisma.JsonNull,
          horasProductivas: d.horasProductivas,
          costoHora,
          observaciones: d.observaciones,
          registradoPor: idUsuario,
        },
      });
      // Auditoría sin importes (dato sensible): solo vigencia, horas y quién lo registró
      await this.audit.registrar(tx, {
        entidad: 'RECURSO_COSTO',
        idRegistro: c.id,
        accion: 'CREAR',
        despues: { idRecurso, vigenteDesde: d.vigenteDesde, horasProductivas: d.horasProductivas, moneda: d.moneda, cierraVigencia: abierto?.id ?? null },
      });
      return this.costoPublico(c);
    });
  }

  /** Costo vigente de un recurso en una fecha (snapshot para las horas). */
  async costoVigente(tx: Tx | PrismaService, idRecurso: number, en: Date) {
    const c = await tx.recursoCosto.findFirst({
      where: { idRecurso, vigenteDesde: { lte: en }, OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: en } }] },
      orderBy: { vigenteDesde: 'desc' },
    });
    if (!c) {
      const r = await tx.recursoInterno.findUnique({ where: { id: idRecurso }, select: { nombre: true } });
      throw new ReglaNegocio(`El recurso ${r?.nombre ?? idRecurso} no tiene un costo laboral vigente al ${iso(en)}`, 'SIN_COSTO_VIGENTE');
    }
    return c;
  }

  // ------------------------------------------------------------------ políticas de distribución
  politicas(idConcepto?: number) {
    return this.prisma.politicaDistribucion.findMany({
      where: idConcepto ? { idConcepto } : {},
      orderBy: [{ idConcepto: 'asc' }, { version: 'desc' }],
      include: {
        concepto: { select: { id: true, codigo: true, nombre: true, categoria: { select: { nombre: true } } } },
        creador: { select: { nombre: true, apellido: true } },
        aprobador: { select: { nombre: true, apellido: true } },
      },
    });
  }

  /** Nueva política (borrador). Si el concepto ya tiene versiones, se numera como la siguiente. */
  async crearPolitica(d: Datos, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('politica:' || ${d.idConcepto}::text))`;
      const concepto = await tx.indirectoConcepto.findUnique({ where: { id: d.idConcepto } });
      if (!concepto) throw new NoEncontrado('Concepto', d.idConcepto);
      if (concepto.metodo !== 'DISTRIBUCION') throw new ReglaNegocio('Solo los conceptos con método de distribución tienen política', 'CONCEPTO_NO_DISTRIBUCION');
      const ultima = await tx.politicaDistribucion.findFirst({ where: { idConcepto: d.idConcepto }, orderBy: { version: 'desc' } });
      if (ultima?.estado === 'BORRADOR') throw new ReglaNegocio('El concepto ya tiene una política en borrador: edítela o apruébela', 'POLITICA_BORRADOR_EXISTENTE');
      const p = await tx.politicaDistribucion.create({
        data: {
          idConcepto: d.idConcepto,
          version: (ultima?.version ?? 0) + 1,
          base: d.base,
          porcentaje: d.porcentaje,
          montoPool: d.montoPool,
          volumenTotal: d.volumenTotal,
          importe: d.importe,
          moneda: d.moneda,
          vigenteDesde: fecha(d.vigenteDesde),
          descripcion: d.descripcion,
          documentoSustento: d.documentoSustento,
          idVersionAnterior: ultima?.id ?? null,
          creadoPor: idUsuario,
        },
      });
      await this.audit.registrar(tx, { entidad: 'POLITICA_DISTRIBUCION', idRegistro: p.id, accion: 'CREAR', despues: p });
      return p;
    });
  }

  async editarPolitica(id: number, d: Datos) {
    return this.prisma.tx(async (tx) => {
      const antes = await tx.politicaDistribucion.findUnique({ where: { id } });
      if (!antes) throw new NoEncontrado('Política', id);
      if (antes.estado !== 'BORRADOR') throw new ReglaNegocio('Una política aprobada no se modifica: cree una nueva versión', 'POLITICA_APROBADA');
      const { idConcepto: _c, ...resto } = d;
      const p = await tx.politicaDistribucion.update({ where: { id }, data: { ...resto, ...(d.vigenteDesde ? { vigenteDesde: fecha(d.vigenteDesde) } : {}) } });
      await this.audit.registrar(tx, { entidad: 'POLITICA_DISTRIBUCION', idRegistro: id, accion: 'EDITAR', antes, despues: p });
      return p;
    });
  }

  /** Aprueba la política: la versión aprobada anterior pasa a REEMPLAZADA con vigencia hasta el día previo. */
  async aprobarPolitica(id: number, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      const p = await tx.politicaDistribucion.findUnique({ where: { id } });
      if (!p) throw new NoEncontrado('Política', id);
      if (p.estado !== 'BORRADOR') throw new ReglaNegocio('La política ya fue aprobada', 'POLITICA_APROBADA');
      const vigente = await tx.politicaDistribucion.findFirst({ where: { idConcepto: p.idConcepto, estado: 'APROBADA' } });
      if (vigente) {
        if (vigente.vigenteDesde >= p.vigenteDesde) throw new ReglaNegocio(`La vigencia debe ser posterior a la de la versión aprobada (${iso(vigente.vigenteDesde)})`, 'VIGENCIA_SUPERPUESTA');
        await tx.politicaDistribucion.update({ where: { id: vigente.id }, data: { estado: 'REEMPLAZADA', vigenteHasta: new Date(p.vigenteDesde.getTime() - 86_400_000) } });
      }
      const ap = await tx.politicaDistribucion.update({ where: { id }, data: { estado: 'APROBADA', aprobadoPor: idUsuario, fechaAprobacion: new Date() } });
      await this.audit.registrar(tx, { entidad: 'POLITICA_DISTRIBUCION', idRegistro: id, accion: 'APROBAR', antes: { estado: 'BORRADOR' }, despues: { estado: 'APROBADA', reemplaza: vigente?.id ?? null } });
      return ap;
    });
  }

  /** Política aprobada vigente en una fecha para un concepto. */
  async politicaVigente(tx: Tx | PrismaService, idConcepto: number, en: Date) {
    return tx.politicaDistribucion.findFirst({
      where: { idConcepto, estado: { in: ['APROBADA', 'REEMPLAZADA'] }, vigenteDesde: { lte: en }, OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: en } }] },
      orderBy: { version: 'desc' },
    });
  }
}

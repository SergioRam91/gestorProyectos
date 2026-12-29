import { Injectable } from '@nestjs/common';
import { Prisma, TipoRecurso } from '@prisma/client';
import { costoPorHora, ErrorIndirectos } from '@erp/shared';
import { Conflicto, NoEncontrado, ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RecursosService } from '../recursos/recursos.service';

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
    private readonly recursosSvc: RecursosService,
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
  // El catálogo de recursos es único (módulo de recursos); estas rutas se conservan por compatibilidad.
  recursos(verCosto: boolean, soloActivos = false, tipo?: TipoRecurso) {
    return this.recursosSvc.listar({ soloActivos, tipo }, { costoLaboral: verCosto });
  }
  crearRecurso(d: Datos, idUsuario: number) {
    return this.recursosSvc.crear(d, idUsuario);
  }
  editarRecurso(id: number, d: Datos) {
    return this.recursosSvc.editar(id, d);
  }
  /** Costo laboral desde la configuración de indirectos (requiere indirectos.costo_laboral.ver en la ruta). */
  registrarCosto(idRecurso: number, d: Datos, idUsuario: number) {
    return this.recursosSvc.registrarCosto(idRecurso, d, idUsuario, { costoLaboral: true, administrar: true });
  }
  /** Costo laboral vigente de un recurso humano en una fecha (snapshot para las horas). */
  costoVigente(tx: Tx | PrismaService, idRecurso: number, en: Date) {
    return this.recursosSvc.costoVigente(tx, idRecurso, en);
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

/**
 * Alternativas de adquisición (nivel 1 del costo): cómo y a qué costo se puede adquirir un bien o
 * servicio. Cada alternativa registra el precio bruto de origen, su tratamiento tributario y la
 * composición de costos adicionales; el COSTO TOTAL BRUTO y el COSTO ECONÓMICO se calculan SIEMPRE
 * aquí con el motor compartido (`calcularCostoAdquisicion`) y se persisten junto con el detalle.
 *
 * Sin cálculos de rentabilidad: el análisis financiero es exclusivamente del proyecto.
 */
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  type AlternativaAdquisicionDatos,
  type AlternativaAdquisicionInput,
  calcularCostoAdquisicion,
  type ConceptoAdquisicionDatos,
  ErrorAdquisicion,
  type ResultadoAdquisicion,
  type TratamientoIvaInput,
} from '@erp/shared';
import { z } from 'zod';
import type { incotermSchema, parametroEstimacionSchema, precioDistribuidorSchema, simularAdquisicionSchema, sugerenciaEstimacionSchema } from '@erp/shared';
import { Conflicto, NoEncontrado, ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

type PrecioSimple = z.infer<typeof precioDistribuidorSchema> & { modalidad?: AlternativaAdquisicionDatos['modalidad'] | null };
type Simulacion = z.infer<typeof simularAdquisicionSchema>;

export const INCLUDE_ALTERNATIVA = {
  distribuidor: { select: { id: true, razonSocial: true, estado: true } },
  incoterm: { select: { codigo: true, nombre: true } },
  paisOrigen: { select: { id: true, nombre: true, codigo: true } },
  conceptos: { orderBy: { orden: 'asc' } },
  _count: { select: { usosEnPlanillas: true } },
} satisfies Prisma.AlternativaAdquisicionInclude;

type FilaAlternativa = Prisma.AlternativaAdquisicionGetPayload<{ include: { conceptos: true } }>;

const s = (v: Prisma.Decimal | null | undefined) => (v === null || v === undefined ? null : v.toString());

/** Ejecuta el motor y traduce sus errores de validación a 422. */
export function calcularAdquisicion(input: AlternativaAdquisicionInput): ResultadoAdquisicion {
  try {
    return calcularCostoAdquisicion(input);
  } catch (e) {
    if (e instanceof ErrorAdquisicion) throw new ReglaNegocio(e.message, e.codigo);
    throw e;
  }
}

function ivaDesdeDatos(t: AlternativaAdquisicionDatos['ivaPrecio']): TratamientoIvaInput {
  return {
    condicion: t.condicion,
    tasa: t.tasa,
    modo: t.modo,
    acreditabilidad: t.acreditabilidad,
    porcentajeAcreditable: t.acreditabilidad === 'PARCIAL' ? (t.porcentajeAcreditable ?? null) : null,
  };
}

export function inputDesdeDatos(d: Simulacion, pendienteRevision = false): AlternativaAdquisicionInput {
  return {
    moneda: d.moneda,
    precioOrigen: d.precioBrutoOrigen,
    ivaPrecio: ivaDesdeDatos(d.ivaPrecio),
    metodo: d.metodoCostos,
    porcentajeEstimacion: d.porcentajeEstimacion ?? null,
    importeEstimacion: d.importeEstimacion ?? null,
    pendienteRevision,
    conceptos: (d.conceptos ?? []).map((c) => ({
      descripcion: c.descripcion,
      categoria: c.categoria,
      tipoCalculo: c.tipoCalculo,
      importe: c.importe ?? null,
      moneda: c.moneda,
      tipoCambio: c.tipoCambio ?? null,
      base: c.base ?? null,
      porcentaje: c.porcentaje ?? null,
      formula: c.formula ?? null,
      iva: ivaDesdeDatos(c.iva),
      estado: c.estado,
    })),
  };
}

/** Reconstruye la entrada del motor a partir de lo persistido (para recalcular o auditar). */
export function inputDesdeFila(a: FilaAlternativa): AlternativaAdquisicionInput {
  const iva = (x: { ivaCondicion: string; ivaTasa: Prisma.Decimal; ivaModo: string; ivaAcreditabilidad: string; ivaPorcentajeAcreditable: Prisma.Decimal | null }) =>
    ({
      condicion: x.ivaCondicion,
      tasa: x.ivaTasa.toString(),
      modo: x.ivaModo,
      acreditabilidad: x.ivaAcreditabilidad,
      porcentajeAcreditable: s(x.ivaPorcentajeAcreditable),
    }) as TratamientoIvaInput;
  return {
    moneda: a.moneda,
    precioOrigen: a.precioBrutoOrigen.toString(),
    ivaPrecio: iva(a),
    metodo: a.metodoCostos,
    porcentajeEstimacion: s(a.porcentajeEstimacion),
    importeEstimacion: s(a.importeEstimacion),
    pendienteRevision: a.pendienteRevision,
    conceptos: a.conceptos.map((c) => ({
      descripcion: c.descripcion,
      categoria: c.categoria,
      tipoCalculo: c.tipoCalculo,
      importe: s(c.importe),
      moneda: c.moneda,
      tipoCambio: s(c.tipoCambio),
      base: c.base,
      porcentaje: s(c.porcentaje),
      formula: c.formula,
      iva: iva(c),
      estado: c.estado,
    })),
  };
}

/** Columnas de resultado que se persisten en la alternativa. */
function totales(r: ResultadoAdquisicion) {
  return {
    costoAdquisicion: r.costoTotalBruto,
    totalAdicionales: r.totalAdicionales,
    ivaContenido: r.ivaContenido,
    ivaAdicional: r.ivaAdicional,
    creditoReconocido: r.creditoReconocido,
    costoEconomico: r.costoEconomico,
    importeEstimado: r.importeEstimado,
    estadoCosto: r.estadoCosto,
    detalleCalculo: r as unknown as Prisma.InputJsonValue,
  };
}

function filasConceptos(idAlternativa: number, conceptos: ConceptoAdquisicionDatos[], r: ResultadoAdquisicion) {
  return conceptos.map((c, i) => {
    const rc = r.conceptos[i];
    return {
      idAlternativa,
      orden: i + 1,
      descripcion: c.descripcion,
      categoria: c.categoria,
      tipoCalculo: c.tipoCalculo,
      importe: c.importe ?? null,
      moneda: c.moneda,
      tipoCambio: c.tipoCambio ?? null,
      fechaTipoCambio: c.fechaTipoCambio ? new Date(c.fechaTipoCambio) : null,
      fuenteTipoCambio: c.fuenteTipoCambio ?? null,
      base: c.tipoCalculo === 'PORCENTAJE_BASE' ? (c.base ?? null) : null,
      porcentaje: c.tipoCalculo === 'PORCENTAJE_BASE' ? (c.porcentaje ?? null) : null,
      formula: c.tipoCalculo === 'FORMULA' ? (c.formula ?? null) : null,
      ivaCondicion: c.iva.condicion,
      ivaTasa: c.iva.tasa,
      ivaModo: c.iva.modo,
      ivaAcreditabilidad: c.iva.acreditabilidad,
      ivaPorcentajeAcreditable: c.iva.acreditabilidad === 'PARCIAL' ? (c.iva.porcentajeAcreditable ?? null) : null,
      proveedorResponsable: c.proveedorResponsable ?? null,
      documentoRespaldo: c.documentoRespaldo ?? null,
      observaciones: c.observaciones ?? null,
      estado: c.estado,
      importeCalculado: rc.importe,
      ivaCalculado: rc.iva,
      creditoCalculado: rc.credito,
      totalCalculado: rc.total,
      computado: rc.computado,
    };
  });
}

@Injectable()
export class AlternativasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ consultas
  async listar(idComponente: number) {
    const c = await this.prisma.componente.findUnique({ where: { id: idComponente }, select: { id: true } });
    if (!c) throw new NoEncontrado('Componente', idComponente);
    return this.prisma.alternativaAdquisicion.findMany({
      where: { idComponente },
      include: INCLUDE_ALTERNATIVA,
      orderBy: [{ preferida: 'desc' }, { estado: 'asc' }, { costoEconomico: 'asc' }, { id: 'asc' }],
    });
  }

  async obtener(id: number) {
    const a = await this.prisma.alternativaAdquisicion.findUnique({
      where: { id },
      include: { ...INCLUDE_ALTERNATIVA, componente: { select: { id: true, codigoComponente: true, descripcion: true, tipoComponente: true } } },
    });
    if (!a) throw new NoEncontrado('Alternativa de adquisición', id);
    return a;
  }

  /** Vista previa: calcula sin guardar (el formulario la usa para mostrar la composición en vivo). */
  simular(d: Simulacion) {
    return calcularAdquisicion(inputDesdeDatos(d, d.pendienteRevision ?? false));
  }

  /**
   * Sugerencia del porcentaje de estimación: el parámetro ACTIVO más específico cuyos criterios
   * coinciden (proveedor, país, modalidad, rubro). Es una referencia editable, no una tasa legal.
   */
  async sugerirEstimacion(q: z.infer<typeof sugerenciaEstimacionSchema>) {
    let rubro: string | null = null;
    if (q.idComponente) {
      const c = await this.prisma.componente.findUnique({ where: { id: q.idComponente }, select: { rubroCosto: true } });
      rubro = c?.rubroCosto ?? null;
    }
    const params = await this.prisma.parametroEstimacionImportacion.findMany({ where: { estado: 'ACTIVO' }, orderBy: { id: 'desc' } });
    const coincide = (valor: unknown, buscado: unknown) => valor === null || valor === buscado;
    const candidatos = params
      .filter(
        (p) =>
          coincide(p.modalidad, q.modalidad ?? null) &&
          coincide(p.idPaisOrigen, q.idPaisOrigen ?? null) &&
          coincide(p.idDistribuidor, q.idDistribuidor ?? null) &&
          coincide(p.rubroCosto, rubro),
      )
      .map((p) => ({
        p,
        // El proveedor pesa más que el país, éste más que la modalidad y ésta más que el rubro
        peso: (p.idDistribuidor !== null ? 8 : 0) + (p.idPaisOrigen !== null ? 4 : 0) + (p.modalidad !== null ? 2 : 0) + (p.rubroCosto !== null ? 1 : 0),
      }))
      .sort((a, b) => b.peso - a.peso || b.p.id - a.p.id);
    const elegido = candidatos[0]?.p;
    return {
      porcentaje: elegido ? elegido.porcentaje.toString() : null,
      parametro: elegido ?? null,
      aviso: 'Sugerencia editable: es una referencia interna de estimación, no una tasa legal ni una regla tributaria.',
    };
  }

  // ------------------------------------------------------------------ altas y cambios
  private async validarReferencias(idComponente: number, d: AlternativaAdquisicionDatos) {
    const c = await this.prisma.componente.findUnique({ where: { id: idComponente } });
    if (!c) throw new NoEncontrado('Componente', idComponente);
    if (c.modoCosto === 'POR_RECURSOS') {
      throw new ReglaNegocio('Un servicio calculado por recursos no tiene alternativas de adquisición: su costo sale de sus recursos');
    }
    const dist = await this.prisma.distribuidor.findUnique({ where: { id: d.idDistribuidor } });
    if (!dist) throw new ReglaNegocio('El proveedor no existe');
    if (dist.estado !== 'ACTIVO' && d.estado === 'ACTIVO') throw new ReglaNegocio('El proveedor está inactivo');
    if (d.codigoIncoterm) {
      const inc = await this.prisma.incoterm.findUnique({ where: { codigo: d.codigoIncoterm } });
      if (!inc) throw new ReglaNegocio(`El Incoterm ${d.codigoIncoterm} no está configurado`);
      if (inc.estado !== 'ACTIVO') throw new ReglaNegocio(`El Incoterm ${d.codigoIncoterm} está inactivo`);
    }
    if (d.idPaisOrigen) {
      const p = await this.prisma.paisProcedencia.findUnique({ where: { id: d.idPaisOrigen } });
      if (!p) throw new ReglaNegocio('El país de origen no existe');
    }
    return { componente: c, distribuidor: dist };
  }

  private datosAlternativa(d: AlternativaAdquisicionDatos, r: ResultadoAdquisicion) {
    return {
      idDistribuidor: d.idDistribuidor,
      nombre: d.nombre ?? null,
      codigoProveedor: d.codigoProveedor ?? null,
      modalidad: d.modalidad,
      codigoIncoterm: d.codigoIncoterm ?? null,
      lugarConvenido: d.lugarConvenido ?? null,
      idPaisOrigen: d.idPaisOrigen ?? null,
      moneda: d.moneda,
      precioBrutoOrigen: d.precioBrutoOrigen,
      ivaCondicion: d.ivaPrecio.condicion,
      ivaTasa: d.ivaPrecio.tasa,
      ivaModo: d.ivaPrecio.modo,
      ivaAcreditabilidad: d.ivaPrecio.acreditabilidad,
      ivaPorcentajeAcreditable: d.ivaPrecio.acreditabilidad === 'PARCIAL' ? (d.ivaPrecio.porcentajeAcreditable ?? null) : null,
      metodoCostos: d.metodoCostos,
      porcentajeEstimacion: d.porcentajeEstimacion ?? null,
      importeEstimacion: d.metodoCostos === 'ESTIMACION_IMPORTE_FIJO' ? (d.importeEstimacion ?? null) : null,
      // Guardada con modalidad y composición explícitas: queda revisada
      pendienteRevision: false,
      vigenteDesde: d.vigenteDesde ? new Date(d.vigenteDesde) : new Date(),
      vigenteHasta: d.vigenteHasta ? new Date(d.vigenteHasta) : null,
      observaciones: d.observaciones ?? null,
      estado: d.estado,
      ...totales(r),
    };
  }

  /** Marca la alternativa como preferida (una por componente) y sincroniza el proveedor preferido del componente. */
  private async fijarPreferida(tx: Tx, idComponente: number, idAlternativa: number, idDistribuidor: number) {
    await tx.alternativaAdquisicion.updateMany({ where: { idComponente, preferida: true, NOT: { id: idAlternativa } }, data: { preferida: false } });
    await tx.alternativaAdquisicion.update({ where: { id: idAlternativa }, data: { preferida: true } });
    await tx.componente.update({ where: { id: idComponente }, data: { idDistribuidor } });
  }

  private async registrarHistorial(tx: Tx, idComponente: number, idDistribuidor: number, antes: Prisma.Decimal | null, despues: string, moneda: string, idUsuario: number) {
    if (antes && antes.equals(despues)) return;
    await tx.historialPrecio.create({
      data: { idComponente, idDistribuidor, costoAnterior: antes, costoNuevo: despues, moneda, origen: 'MANUAL', idUsuario },
    });
  }

  async crear(idComponente: number, d: AlternativaAdquisicionDatos, idUsuario: number) {
    await this.validarReferencias(idComponente, d);
    const r = calcularAdquisicion(inputDesdeDatos(d));
    return this.prisma.tx(async (tx) => {
      const nueva = await tx.alternativaAdquisicion.create({ data: { idComponente, ...this.datosAlternativa(d, r) } });
      if (d.conceptos.length) await tx.conceptoCostoAdquisicion.createMany({ data: filasConceptos(nueva.id, d.conceptos, r) });
      const hayPreferida = await tx.alternativaAdquisicion.count({ where: { idComponente, preferida: true } });
      if (d.preferida || (hayPreferida === 0 && d.estado === 'ACTIVO')) await this.fijarPreferida(tx, idComponente, nueva.id, d.idDistribuidor);
      await this.registrarHistorial(tx, idComponente, d.idDistribuidor, null, r.costoTotalBruto, d.moneda, idUsuario);
      const a = await tx.alternativaAdquisicion.findUniqueOrThrow({ where: { id: nueva.id }, include: INCLUDE_ALTERNATIVA });
      await this.audit.registrar(tx, { entidad: 'COMPONENTE', idRegistro: idComponente, accion: 'ALTERNATIVA_ADQUISICION_CREADA', despues: a });
      return a;
    });
  }

  /**
   * Reemplaza los datos y la composición completa de la alternativa. El estado anterior queda en la
   * auditoría y las planillas que ya la usaron conservan su propio snapshot (no se modifican).
   */
  async actualizar(id: number, d: AlternativaAdquisicionDatos, idUsuario: number) {
    const antes = await this.prisma.alternativaAdquisicion.findUnique({ where: { id }, include: { conceptos: { orderBy: { orden: 'asc' } } } });
    if (!antes) throw new NoEncontrado('Alternativa de adquisición', id);
    await this.validarReferencias(antes.idComponente, d);
    const r = calcularAdquisicion(inputDesdeDatos(d));
    return this.prisma.tx(async (tx) => {
      await tx.conceptoCostoAdquisicion.deleteMany({ where: { idAlternativa: id } });
      await tx.alternativaAdquisicion.update({ where: { id }, data: this.datosAlternativa(d, r) });
      if (d.conceptos.length) await tx.conceptoCostoAdquisicion.createMany({ data: filasConceptos(id, d.conceptos, r) });
      if (d.preferida && !antes.preferida) await this.fijarPreferida(tx, antes.idComponente, id, d.idDistribuidor);
      if (d.preferida === false && antes.preferida) await tx.alternativaAdquisicion.update({ where: { id }, data: { preferida: false } });
      if (d.estado !== 'ACTIVO' && antes.preferida) await tx.alternativaAdquisicion.update({ where: { id }, data: { preferida: false } });
      await this.registrarHistorial(tx, antes.idComponente, d.idDistribuidor, antes.moneda === d.moneda ? antes.costoAdquisicion : null, r.costoTotalBruto, d.moneda, idUsuario);
      const a = await tx.alternativaAdquisicion.findUniqueOrThrow({ where: { id }, include: INCLUDE_ALTERNATIVA });
      const { detalleCalculo: _da, ...antesPlano } = antes;
      const { detalleCalculo: _dd, ...despuesPlano } = a;
      await this.audit.registrar(tx, {
        entidad: 'COMPONENTE',
        idRegistro: antes.idComponente,
        accion: antes.pendienteRevision ? 'ALTERNATIVA_ADQUISICION_REVISADA' : 'ALTERNATIVA_ADQUISICION_EDITADA',
        antes: { idAlternativa: id, ...antesPlano },
        despues: { idAlternativa: id, ...despuesPlano },
      });
      return a;
    });
  }

  async marcarPreferida(id: number, idUsuario: number) {
    const a = await this.prisma.alternativaAdquisicion.findUnique({ where: { id } });
    if (!a) throw new NoEncontrado('Alternativa de adquisición', id);
    if (a.estado !== 'ACTIVO') throw new ReglaNegocio('Una alternativa inactiva no puede ser la preferida');
    return this.prisma.tx(async (tx) => {
      await this.fijarPreferida(tx, a.idComponente, id, a.idDistribuidor);
      await this.audit.registrar(tx, { entidad: 'COMPONENTE', idRegistro: a.idComponente, accion: 'ALTERNATIVA_PREFERIDA', despues: { idAlternativa: id, idUsuario } });
      return tx.alternativaAdquisicion.findUniqueOrThrow({ where: { id }, include: INCLUDE_ALTERNATIVA });
    });
  }

  /**
   * Alta simple compatible con versiones anteriores (`PUT /componentes/:id/precios`): un precio final
   * por proveedor. Si el proveedor tiene una sola alternativa se actualiza su precio de origen y se
   * recalcula con su composición; si tiene varias, se exige usar las alternativas. Un alta nueva sin
   * modalidad queda PENDIENTE DE REVISIÓN (no se inventa la modalidad ni los costos adicionales).
   */
  async guardarPrecioSimple(idComponente: number, d: PrecioSimple, idUsuario: number) {
    const c = await this.prisma.componente.findUnique({ where: { id: idComponente } });
    if (!c) throw new NoEncontrado('Componente', idComponente);
    if (c.modoCosto === 'POR_RECURSOS') throw new ReglaNegocio('Un servicio calculado por recursos no tiene precios por distribuidor');
    const dist = await this.prisma.distribuidor.findUnique({ where: { id: d.idDistribuidor } });
    if (!dist) throw new ReglaNegocio('El distribuidor no existe');
    if (dist.estado !== 'ACTIVO' && d.estado === 'ACTIVO') throw new ReglaNegocio('El distribuidor está inactivo');
    const existentes = await this.prisma.alternativaAdquisicion.findMany({
      where: { idComponente, idDistribuidor: d.idDistribuidor },
      include: { conceptos: { orderBy: { orden: 'asc' } } },
    });
    if (existentes.length > 1) {
      throw new Conflicto('El proveedor tiene varias alternativas de adquisición: edite la alternativa correspondiente', 'VARIAS_ALTERNATIVAS');
    }
    const antes = existentes[0] ?? null;
    const ivaComponente: TratamientoIvaInput = {
      condicion: c.condicionIva,
      tasa: c.tasaIva.toString(),
      modo: 'INCLUIDO',
      acreditabilidad:
        c.porcentajeCreditoFiscal === null ? 'NO_DEFINIDA' : c.porcentajeCreditoFiscal.gte(100) ? 'TOTAL' : c.porcentajeCreditoFiscal.lte(0) ? 'NO_ACREDITABLE' : 'PARCIAL',
      porcentajeAcreditable: c.porcentajeCreditoFiscal && c.porcentajeCreditoFiscal.gt(0) && c.porcentajeCreditoFiscal.lt(100) ? c.porcentajeCreditoFiscal.toString() : null,
    };
    const pendiente = antes ? antes.pendienteRevision : !d.modalidad;
    const input: AlternativaAdquisicionInput = antes
      ? { ...inputDesdeFila(antes), moneda: d.moneda, precioOrigen: d.costoAdquisicion, pendienteRevision: pendiente }
      : { moneda: d.moneda, precioOrigen: d.costoAdquisicion, ivaPrecio: ivaComponente, metodo: 'DETALLADO', conceptos: [], pendienteRevision: pendiente };
    if (antes && antes.moneda !== d.moneda && antes.conceptos.length) {
      throw new ReglaNegocio('Para cambiar la moneda de una alternativa con costos adicionales edite la alternativa completa');
    }
    const r = calcularAdquisicion(input);
    const comunes = {
      codigoProveedor: d.codigoProveedor ?? null,
      moneda: d.moneda,
      precioBrutoOrigen: d.costoAdquisicion,
      vigenteDesde: d.vigenteDesde ? new Date(d.vigenteDesde) : new Date(),
      vigenteHasta: d.vigenteHasta ? new Date(d.vigenteHasta) : null,
      observaciones: d.observaciones ?? null,
      estado: d.estado,
      ...totales(r),
    };
    return this.prisma.tx(async (tx) => {
      const precio = antes
        ? await tx.alternativaAdquisicion.update({ where: { id: antes.id }, data: { ...comunes, ...(d.modalidad && !antes.modalidad ? { modalidad: d.modalidad } : {}) } })
        : await tx.alternativaAdquisicion.create({
            data: {
              idComponente,
              idDistribuidor: d.idDistribuidor,
              modalidad: d.modalidad ?? null,
              pendienteRevision: pendiente,
              ivaCondicion: ivaComponente.condicion,
              ivaTasa: ivaComponente.tasa,
              ivaModo: 'INCLUIDO',
              ivaAcreditabilidad: ivaComponente.acreditabilidad,
              ivaPorcentajeAcreditable: ivaComponente.porcentajeAcreditable ?? null,
              ...comunes,
            },
          });
      if (antes && antes.conceptos.length) {
        // Los importes calculados de los conceptos dependen del precio de origen: se actualizan
        for (const [i, rc] of r.conceptos.entries()) {
          await tx.conceptoCostoAdquisicion.update({
            where: { id: antes.conceptos[i].id },
            data: { importeCalculado: rc.importe, ivaCalculado: rc.iva, creditoCalculado: rc.credito, totalCalculado: rc.total, computado: rc.computado },
          });
        }
      }
      if (!antes && d.estado === 'ACTIVO' && (c.idDistribuidor === d.idDistribuidor || !(await tx.alternativaAdquisicion.count({ where: { idComponente, preferida: true } })))) {
        await this.fijarPreferida(tx, idComponente, precio.id, d.idDistribuidor);
      }
      await this.registrarHistorial(tx, idComponente, d.idDistribuidor, antes && antes.moneda === d.moneda ? antes.costoAdquisicion : null, r.costoTotalBruto, d.moneda, idUsuario);
      const { detalleCalculo: _a, ...antesPlano } = antes ?? ({ detalleCalculo: null } as Partial<FilaAlternativa>);
      await this.audit.registrar(tx, {
        entidad: 'COMPONENTE',
        idRegistro: idComponente,
        accion: antes ? 'PRECIO_DISTRIBUIDOR_EDITADO' : 'PRECIO_DISTRIBUIDOR_CREADO',
        antes: antes ? antesPlano : null,
        despues: { ...precio, detalleCalculo: undefined, distribuidor: dist.razonSocial },
      });
      return tx.alternativaAdquisicion.findUniqueOrThrow({ where: { id: precio.id }, include: INCLUDE_ALTERNATIVA });
    });
  }

  // ------------------------------------------------------------------ catálogos de configuración
  listarIncoterms(todos = false) {
    return this.prisma.incoterm.findMany({ where: todos ? {} : { estado: 'ACTIVO' }, orderBy: [{ orden: 'asc' }, { codigo: 'asc' }] });
  }

  async guardarIncoterm(d: z.infer<typeof incotermSchema>) {
    return this.prisma.tx(async (tx) => {
      const antes = await tx.incoterm.findUnique({ where: { codigo: d.codigo } });
      const inc = await tx.incoterm.upsert({ where: { codigo: d.codigo }, create: d, update: d });
      await this.audit.registrar(tx, { entidad: 'INCOTERM', idRegistro: d.codigo, accion: antes ? 'EDITAR' : 'CREAR', antes, despues: inc });
      return inc;
    });
  }

  listarParametrosEstimacion() {
    return this.prisma.parametroEstimacionImportacion.findMany({
      include: { paisOrigen: { select: { id: true, nombre: true } }, distribuidor: { select: { id: true, razonSocial: true } } },
      orderBy: [{ estado: 'asc' }, { id: 'asc' }],
    });
  }

  async guardarParametroEstimacion(id: number | null, d: z.infer<typeof parametroEstimacionSchema>) {
    const datos = {
      descripcion: d.descripcion,
      modalidad: d.modalidad ?? null,
      idPaisOrigen: d.idPaisOrigen ?? null,
      idDistribuidor: d.idDistribuidor ?? null,
      rubroCosto: d.rubroCosto ?? null,
      porcentaje: d.porcentaje,
      estado: d.estado,
    };
    return this.prisma.tx(async (tx) => {
      const antes = id ? await tx.parametroEstimacionImportacion.findUnique({ where: { id } }) : null;
      if (id && !antes) throw new NoEncontrado('Parámetro de estimación', id);
      const p = id
        ? await tx.parametroEstimacionImportacion.update({ where: { id }, data: datos })
        : await tx.parametroEstimacionImportacion.create({ data: datos });
      await this.audit.registrar(tx, { entidad: 'PARAMETRO_ESTIMACION', idRegistro: p.id, accion: antes ? 'EDITAR' : 'CREAR', antes, despues: p });
      return p;
    });
  }
}

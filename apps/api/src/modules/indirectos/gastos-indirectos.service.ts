import { createHash } from 'crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import {
  type AreaIndirecto,
  convertirIndirecto,
  desgloseTributario,
  desviacion,
  detectarHorasDuplicadas,
  ErrorIndirectos,
  ESTADOS_PROYECTO_REAL_INDIRECTOS,
  type EstadoProyecto,
  etiquetaIndirecto,
  importeDirecto,
  importeDistribucion,
  importeHoras,
  type IndirectosDelAnalisis,
  PERMISO_REGISTRO_INDIRECTO,
  redondearMoneda,
  totalizarIndirectos,
} from '@erp/shared';
import { Conflicto, NoEncontrado, Prohibido, ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PermisosService } from '../security/permisos.service';
import { CatalogoIndirectosService } from './catalogo-indirectos.service';

type Datos = Record<string, any>;
type Dec = Decimal;
const D = (v: Decimal.Value | Prisma.Decimal | null | undefined) => new Decimal(v === null || v === undefined ? 0 : v.toString());
const s = (v: Prisma.Decimal | Decimal | null | undefined) => (v === null || v === undefined ? null : v.toString());
const r4 = (v: Decimal.Value) => new Decimal(v).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
const fecha = (x: string) => new Date(`${x}T00:00:00Z`);
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const hoy = () => fecha(new Date().toISOString().slice(0, 10));
const MONEDA_TOTAL = 'PYG';
const ESTADOS_SIN_INDIRECTOS: EstadoProyecto[] = ['PERDIDO', 'CANCELADO'];
const MIME_PERMITIDOS = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const MAX_ARCHIVO = 10 * 1024 * 1024;

const INCLUDE_GASTO = {
  categoria: { select: { id: true, codigo: true, nombre: true, area: true, cobertura: true } },
  concepto: { select: { id: true, codigo: true, nombre: true, tipoGasto: true, metodo: true } },
  horas: { orderBy: [{ orden: 'asc' }, { id: 'asc' }], include: { recurso: { select: { id: true, nombre: true, puesto: true, idComponente: true, idDepartamento: true } } } },
  documentos: { select: { id: true, etapa: true, tipo: true, numero: true, fecha: true, nombreArchivo: true, tipoMime: true, tamano: true, fechaSubida: true, usuario: { select: { nombre: true, apellido: true } } } },
  politica: { select: { id: true, version: true, descripcion: true, vigenteDesde: true, documentoSustento: true } },
  creador: { select: { nombre: true, apellido: true } },
  editor: { select: { nombre: true, apellido: true } },
  confirmador: { select: { nombre: true, apellido: true } },
  registrador: { select: { nombre: true, apellido: true } },
  revisor: { select: { nombre: true, apellido: true } },
} satisfies Prisma.GastoIndirectoInclude;
type GastoCompleto = Prisma.GastoIndirectoGetPayload<{ include: typeof INCLUDE_GASTO }>;

/** Referencia del proyecto para la estimación: planilla vigente (TC y costo directo) y precio del último análisis. */
export interface Referencia {
  idPlanilla: number | null;
  planilla: string | null;
  tipoCambio: string;
  costoDirecto: { PYG: string; USD: string };
  precioVentaNeto: { moneda: string; importe: string } | null;
}

/** Importes y desglose tributario de un gasto (estimado o real), ya redondeados a la unidad de su moneda. */
export interface Calculo {
  importe: string;
  base: string;
  iva: string;
  creditoPotencial: string;
  creditoGasto: string;
}

function errMotor<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ErrorIndirectos) throw new ReglaNegocio(e.message, e.codigo);
    throw e;
  }
}

/**
 * Gastos indirectos por proyecto: estimación (oferta), registro real (cierre), controles de duplicación, cierre,
 * comparación y consolidado. Todas las fórmulas están en packages/shared/src/indirectos/motor.ts.
 */
@Injectable()
export class GastosIndirectosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly permisos: PermisosService,
    private readonly catalogo: CatalogoIndirectosService,
  ) {}

  // ================================================================== utilidades
  private async permisosEn(idUsuario: number, idProyecto: number) {
    return this.permisos.enProyecto(idUsuario, idProyecto);
  }

  private async exigirArea(idUsuario: number, idProyecto: number, area: AreaIndirecto) {
    const p = await this.permisosEn(idUsuario, idProyecto);
    if (!this.permisos.tiene(p, PERMISO_REGISTRO_INDIRECTO[area])) {
      throw new Prohibido(`No tiene permiso para registrar gastos de «${etiquetaIndirecto(area)}» en este proyecto`, 'SIN_PERMISO_AREA');
    }
  }

  private async proyecto(tx: Tx | PrismaService, idProyecto: number) {
    const p = await tx.proyecto.findUnique({ where: { id: idProyecto }, select: { id: true, estado: true, codigoProyecto: true, nombre: true } });
    if (!p) throw new NoEncontrado('Proyecto', idProyecto);
    return p;
  }

  private async cierre(tx: Tx | PrismaService, idProyecto: number) {
    return tx.indirectosCierre.findUnique({ where: { idProyecto } });
  }

  private async exigirAbierto(tx: Tx | PrismaService, idProyecto: number) {
    if ((await this.cierre(tx, idProyecto))?.estado === 'CERRADO') {
      throw new ReglaNegocio('Los gastos indirectos del proyecto están cerrados; reábralos para modificarlos', 'INDIRECTOS_CERRADOS');
    }
  }

  /** Etapa real habilitada: proyecto en ejecución o cerrado, con los indirectos abiertos (decisión aprobada §6.1). */
  private async exigirEtapaReal(tx: Tx | PrismaService, idProyecto: number) {
    const p = await this.proyecto(tx, idProyecto);
    if (!ESTADOS_PROYECTO_REAL_INDIRECTOS.includes(p.estado)) {
      throw new ReglaNegocio(`El registro de gastos reales se habilita cuando el proyecto está en ejecución o cerrado (estado actual: ${etiquetaIndirecto(p.estado)})`, 'ETAPA_REAL_NO_HABILITADA');
    }
    await this.exigirAbierto(tx, idProyecto);
  }

  private async exigirEtapaEstimacion(tx: Tx | PrismaService, idProyecto: number) {
    const p = await this.proyecto(tx, idProyecto);
    if (ESTADOS_SIN_INDIRECTOS.includes(p.estado)) throw new ReglaNegocio(`El proyecto está ${etiquetaIndirecto(p.estado).toLowerCase()}: no admite nuevas estimaciones`, 'PROYECTO_INACTIVO');
    await this.exigirAbierto(tx, idProyecto);
  }

  /** Planilla de referencia (la más reciente no anulada) y precio neto del último análisis calculado. */
  async referencia(tx: Tx | PrismaService, idProyecto: number): Promise<Referencia> {
    const pl = await tx.planillaCosto.findFirst({
      where: { idProyecto, estado: { not: 'ANULADA' } },
      orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }],
      select: { id: true, codigoPlanilla: true, version: true, tipoCambio: true, costoEjecucion: true, costoEjecucionLocal: true },
    });
    let tipoCambio = pl?.tipoCambio.toString() ?? null;
    if (!tipoCambio) {
      const tc = await tx.tipoCambio.findFirst({ where: { monedaOrigen: 'USD', monedaDestino: 'PYG' }, orderBy: { fecha: 'desc' } });
      tipoCambio = tc?.valor.toString() ?? null;
    }
    const usd = pl ? r4(pl.costoEjecucion.toString()) : '0.0000';
    const pyg = pl ? (pl.costoEjecucionLocal !== null ? r4(pl.costoEjecucionLocal.toString()) : tipoCambio ? convertirIndirecto(usd, 'USD', 'PYG', tipoCambio) : '0.0000') : '0.0000';
    // Precio de referencia: el análisis aprobado más reciente; si no hay, el último borrador calculado
    const an =
      (await tx.analisisFinanciero.findFirst({ where: { idProyecto, estado: 'APROBADO', precioVentaNeto: { not: null } }, orderBy: { fechaActualizacion: 'desc' }, select: { moneda: true, precioVentaNeto: true } })) ??
      (await tx.analisisFinanciero.findFirst({ where: { idProyecto, estado: 'BORRADOR', precioVentaNeto: { not: null } }, orderBy: { fechaActualizacion: 'desc' }, select: { moneda: true, precioVentaNeto: true } }));
    return {
      idPlanilla: pl?.id ?? null,
      planilla: pl ? `${pl.codigoPlanilla} v${pl.version}` : null,
      tipoCambio: tipoCambio ?? '0',
      costoDirecto: { PYG: pyg, USD: usd },
      precioVentaNeto: an?.precioVentaNeto ? { moneda: an.moneda, importe: an.precioVentaNeto.toString() } : null,
    };
  }

  private convertir(importe: string, de: string, a: string, tc: string | null | undefined) {
    if (de === a) return redondearMoneda(importe, a);
    if (!tc || D(tc).lte(0)) throw new ReglaNegocio(`Indique el tipo de cambio para convertir de ${de} a ${a}`, 'TC_REQUERIDO');
    return errMotor(() => convertirIndirecto(importe, de, a, tc));
  }

  /** Aplica la condición tributaria y redondea a la unidad de la moneda (Gs sin decimales). */
  private tributario(monto: string, moneda: string, condicion: string, tasa: string | null, pctAcreditable: string | null): Calculo {
    const t = errMotor(() => desgloseTributario(monto, condicion as never, tasa, pctAcreditable));
    const importe = redondearMoneda(t.bruto, moneda);
    const iva = redondearMoneda(t.iva, moneda);
    const cg = redondearMoneda(t.creditoSegunGasto, moneda);
    return { importe, base: r4(D(importe).sub(iva)), iva, creditoPotencial: iva, creditoGasto: Decimal.min(cg, iva).toFixed(4) };
  }

  private tasaDe(condicion: string, tasa: string | null | undefined, concepto: { tasaIvaDefecto: Prisma.Decimal | null }) {
    if (!['IVA_INCLUIDO', 'IVA_DISCRIMINADO', 'OTRO'].includes(condicion)) return null;
    const t = tasa ?? s(concepto.tasaIvaDefecto);
    if (t === null || t === undefined) throw new ReglaNegocio('Indique la tasa de IVA del gasto', 'TASA_IVA_REQUERIDA');
    return t;
  }

  // ================================================================== estimación
  /** Calcula la estimación de un gasto según el método de su concepto. No persiste. */
  private async calcularEstimacion(tx: Tx, idProyecto: number, d: Datos, concepto: Prisma.IndirectoConceptoGetPayload<object>, ref: Referencia, idGastoExcluir?: number) {
    const moneda: string = d.moneda ?? 'PYG';
    const tc: string | null = d.tipoCambio ?? (moneda === 'USD' || ref.tipoCambio !== '0' ? ref.tipoCambio : null);
    const metodo = concepto.metodo;
    const advertencias: string[] = [];
    let condicion: string = d.condicionTributaria ?? concepto.condicionDefecto;
    let monto: string;
    const lineas: { idRecurso: number; actividad: string; horasEstimadas: string; costoHoraEstimado: string; idCostoEstimado: number; orden: number }[] = [];
    let dist: Datos = { idPolitica: null, distBase: null, distPorcentaje: null, distMontoPool: null, distVolumenTotal: null, distMontoBase: null };

    if (metodo === 'DIRECTO') {
      monto = errMotor(() => importeDirecto({ cantidad: d.cantidad, precioUnitario: d.precioUnitario, importe: d.monto }));
    } else if (metodo === 'HORAS') {
      if (!d.horas?.length) throw new ReglaNegocio('Registre al menos un recurso con sus horas estimadas', 'HORAS_REQUERIDAS');
      condicion = 'NO_GRAVADO'; // las horas del personal propio no llevan IVA
      for (const [i, h] of (d.horas as Datos[]).entries()) {
        const rec = await tx.recursoInterno.findUnique({ where: { id: h.idRecurso }, select: { estado: true, nombre: true, tipo: true } });
        if (!rec) throw new NoEncontrado('Recurso interno', h.idRecurso);
        if (rec.tipo !== 'HUMANO') throw new ReglaNegocio(`${rec.nombre} no es un recurso humano: las horas solo se asignan a personas`, 'RECURSO_NO_HUMANO');
        if (rec.estado !== 'ACTIVO') throw new ReglaNegocio(`El recurso ${rec.nombre} está inactivo`, 'RECURSO_INACTIVO');
        const c = await this.catalogo.costoVigente(tx, h.idRecurso, hoy());
        const costoHora = c.moneda === moneda ? c.costoHora.toString() : this.convertirTarifa(c.costoHora.toString(), c.moneda, moneda, tc);
        lineas.push({ idRecurso: h.idRecurso, actividad: h.actividad, horasEstimadas: h.horas, costoHoraEstimado: costoHora, idCostoEstimado: c.id, orden: i + 1 });
      }
      monto = importeHoras(lineas.map((l) => ({ horas: l.horasEstimadas, costoHora: l.costoHoraEstimado })));
    } else {
      const politica = d.idPolitica
        ? await tx.politicaDistribucion.findUnique({ where: { id: d.idPolitica } })
        : await this.catalogo.politicaVigente(tx, concepto.id, hoy());
      if (politica && politica.idConcepto !== concepto.id) throw new ReglaNegocio('La política no corresponde al concepto', 'POLITICA_INVALIDA');
      if (politica && politica.estado === 'BORRADOR') throw new ReglaNegocio('La política de distribución no está aprobada', 'POLITICA_NO_APROBADA');
      if (!politica) {
        // Sin política aprobada: distribución manual documentada
        if (d.monto === null || d.monto === undefined) throw new ReglaNegocio('El concepto no tiene una política de distribución aprobada vigente: ingrese el importe asignado y su justificación', 'SIN_POLITICA');
        if (!d.justificacion) throw new ReglaNegocio('La distribución manual requiere justificación', 'JUSTIFICACION_REQUERIDA');
        monto = errMotor(() => importeDirecto({ importe: d.monto }));
        dist = { ...dist, distBase: 'MANUAL', distMontoBase: null };
      } else {
        const enMoneda = (v: Prisma.Decimal | null) => (v === null ? null : this.convertir(v.toString(), politica.moneda, moneda, tc));
        const costoHoras = await this.costoHorasProyecto(tx, idProyecto, moneda, tc, idGastoExcluir);
        const pvn = ref.precioVentaNeto ? this.convertir(ref.precioVentaNeto.importe, ref.precioVentaNeto.moneda, moneda, tc) : null;
        const pol = {
          base: politica.base,
          porcentaje: s(politica.porcentaje),
          montoPool: enMoneda(politica.montoPool),
          volumenTotal: enMoneda(politica.volumenTotal),
          importe: politica.base === 'MANUAL' ? (d.monto ?? null) : enMoneda(politica.importe),
        };
        if (politica.base === 'MANUAL' && !d.justificacion) throw new ReglaNegocio('La distribución manual requiere justificación', 'JUSTIFICACION_REQUERIDA');
        const r = errMotor(() => importeDistribucion(pol, { costoDirecto: ref.costoDirecto[moneda as 'PYG' | 'USD'], costoHoras, precioVentaNeto: pvn }));
        if (r.importe === null) advertencias.push('La base es el precio de venta neto y el proyecto aún no tiene un análisis con precio: el importe se resolverá en el análisis financiero.');
        monto = r.importe ?? '0';
        dist = {
          idPolitica: politica.id,
          distBase: politica.base,
          distPorcentaje: pol.porcentaje,
          distMontoPool: pol.montoPool,
          distVolumenTotal: pol.volumenTotal,
          distMontoBase: r.montoBase ?? (politica.base === 'PRECIO_VENTA_NETO' ? pvn : null),
        };
        if (politica.base === 'COSTO_DIRECTO' || politica.base === 'VOLUMEN_PROYECTOS') {
          if (!ref.idPlanilla) advertencias.push('El proyecto no tiene planilla de costos: la base «costo directo» es 0.');
        }
      }
    }
    const tasa = this.tasaDe(condicion, d.tasaIva, concepto);
    const calc = this.tributario(monto, moneda, condicion, tasa, d.porcentajeAcreditable ?? null);
    return {
      datos: {
        metodo,
        moneda,
        condicionTributaria: condicion as Prisma.GastoIndirectoUncheckedCreateInput['condicionTributaria'],
        tasaIva: tasa,
        porcentajeAcreditable: d.porcentajeAcreditable ?? null,
        deducibleRenta: d.deducibleRenta ?? concepto.deducibleRenta,
        idPlanilla: ref.idPlanilla,
        estCantidad: metodo === 'DIRECTO' ? (d.cantidad ?? null) : null,
        estPrecioUnitario: metodo === 'DIRECTO' ? (d.precioUnitario ?? null) : null,
        estMonto: monto,
        estImporte: calc.importe,
        estBaseImponible: calc.base,
        estIva: calc.iva,
        estCreditoPotencial: calc.creditoPotencial,
        estCreditoGasto: calc.creditoGasto,
        estTipoCambio: moneda === MONEDA_TOTAL ? (tc && D(tc).gt(0) ? tc : null) : tc,
        ...dist,
      },
      lineas,
      advertencias,
    };
  }

  private convertirTarifa(costoHora: string, de: string, a: string, tc: string | null) {
    if (!tc || D(tc).lte(0)) throw new ReglaNegocio(`Indique el tipo de cambio para convertir el costo por hora de ${de} a ${a}`, 'TC_REQUERIDO');
    const v = de === 'USD' && a === 'PYG' ? D(costoHora).mul(tc) : D(costoHora).div(tc);
    return v.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);
  }

  /** Σ horas estimadas × costo por hora de los gastos por horas del proyecto (base COSTO_HORAS), en la moneda pedida. */
  private async costoHorasProyecto(tx: Tx | PrismaService, idProyecto: number, moneda: string, tc: string | null, excluir?: number) {
    const gastos = await tx.gastoIndirecto.findMany({
      where: { idProyecto, metodo: 'HORAS', estado: { not: 'CANCELADO' }, ...(excluir ? { id: { not: excluir } } : {}) },
      select: { estImporte: true, moneda: true, estTipoCambio: true },
    });
    return r4(gastos.reduce((t, g) => t.add(this.convertir(g.estImporte.toString(), g.moneda, moneda, s(g.estTipoCambio) ?? tc)), new Decimal(0)));
  }

  async crear(idProyecto: number, d: Datos, idUsuario: number) {
    const concepto = await this.prisma.indirectoConcepto.findUnique({ where: { id: d.idConcepto }, include: { categoria: true } });
    if (!concepto) throw new NoEncontrado('Concepto', d.idConcepto);
    if (concepto.estado !== 'ACTIVO' || concepto.categoria.estado !== 'ACTIVO') throw new ReglaNegocio('El concepto o su categoría están inactivos', 'CONCEPTO_INACTIVO');
    await this.exigirArea(idUsuario, idProyecto, concepto.categoria.area);
    return this.prisma.tx(async (tx) => {
      await this.bloquearProyecto(tx, idProyecto);
      await this.exigirEtapaEstimacion(tx, idProyecto);
      const ref = await this.referencia(tx, idProyecto);
      const { datos, lineas, advertencias } = await this.calcularEstimacion(tx, idProyecto, d, concepto, ref);
      const orden = (await tx.gastoIndirecto.count({ where: { idProyecto } })) + 1;
      const g = await tx.gastoIndirecto.create({
        data: {
          idProyecto,
          idCategoria: concepto.idCategoria,
          idConcepto: concepto.id,
          descripcion: d.descripcion,
          proveedor: d.proveedor ?? null,
          responsable: d.responsable ?? null,
          justificacion: d.justificacion ?? null,
          observaciones: d.observaciones ?? null,
          orden,
          creadoPor: idUsuario,
          ...datos,
          horas: { create: lineas },
        },
      });
      await this.revisarDuplicados(tx, idProyecto);
      await this.audit.registrar(tx, { entidad: 'GASTO_INDIRECTO', idRegistro: g.id, idProyecto, accion: 'CREAR', despues: { ...g, horas: lineas.map(({ costoHoraEstimado: _c, ...l }) => l) } });
      return { gasto: await this.uno(tx, g.id), advertencias };
    });
  }

  async editar(idGasto: number, d: Datos, idUsuario: number) {
    const actual = await this.prisma.gastoIndirecto.findUnique({ where: { id: idGasto }, include: { categoria: true } });
    if (!actual) throw new NoEncontrado('Gasto indirecto', idGasto);
    await this.exigirArea(idUsuario, actual.idProyecto, actual.categoria.area);
    return this.prisma.tx(async (tx) => {
      await this.bloquearProyecto(tx, actual.idProyecto);
      await this.exigirEtapaEstimacion(tx, actual.idProyecto);
      const g = await this.bloquearGasto(tx, idGasto, d.version);
      if (g.estado !== 'ESTIMADO') throw new ReglaNegocio('La estimación ya fue confirmada y no se sobrescribe. Registre el importe real en la etapa de cierre.', 'ESTIMACION_CONFIRMADA');
      if (d.idConcepto && d.idConcepto !== g.idConcepto) throw new ReglaNegocio('No se cambia el concepto de un gasto: cancélelo y registre uno nuevo', 'CONCEPTO_INMUTABLE');
      const concepto = await tx.indirectoConcepto.findUniqueOrThrow({ where: { id: g.idConcepto } });
      const horasPrevias = await tx.gastoIndirectoHora.findMany({ where: { idGasto } });
      const merged: Datos = {
        moneda: g.moneda,
        tipoCambio: s(g.estTipoCambio),
        condicionTributaria: g.condicionTributaria,
        tasaIva: s(g.tasaIva),
        porcentajeAcreditable: s(g.porcentajeAcreditable),
        deducibleRenta: g.deducibleRenta,
        cantidad: s(g.estCantidad),
        precioUnitario: s(g.estPrecioUnitario),
        monto: g.metodo === 'DIRECTO' && g.estPrecioUnitario === null ? s(g.estMonto) : g.distBase === 'MANUAL' ? s(g.estMonto) : null,
        horas: horasPrevias.map((h) => ({ idRecurso: h.idRecurso, actividad: h.actividad, horas: h.horasEstimadas.toString() })),
        idPolitica: g.idPolitica,
        justificacion: g.justificacion,
        ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)),
      };
      const ref = await this.referencia(tx, g.idProyecto);
      const { datos, lineas, advertencias } = await this.calcularEstimacion(tx, g.idProyecto, merged, concepto, ref, g.id);
      await tx.gastoIndirectoHora.deleteMany({ where: { idGasto } });
      const nuevo = await tx.gastoIndirecto.update({
        where: { id: idGasto },
        data: {
          descripcion: merged.descripcion ?? g.descripcion,
          proveedor: merged.proveedor ?? g.proveedor,
          responsable: merged.responsable ?? g.responsable,
          justificacion: merged.justificacion ?? null,
          observaciones: merged.observaciones ?? g.observaciones,
          actualizadoPor: idUsuario,
          version: { increment: 1 },
          ...datos,
          horas: { create: lineas },
        },
      });
      await this.revisarDuplicados(tx, g.idProyecto);
      await this.audit.registrar(tx, { entidad: 'GASTO_INDIRECTO', idRegistro: idGasto, idProyecto: g.idProyecto, accion: 'EDITAR', antes: g, despues: nuevo });
      return { gasto: await this.uno(tx, idGasto), advertencias };
    });
  }

  /** Cancela un gasto estimado (deja de sumar). Un gasto confirmado no se cancela: se marca como no ejecutado. */
  async cancelar(idGasto: number, motivo: string, idUsuario: number) {
    const actual = await this.prisma.gastoIndirecto.findUnique({ where: { id: idGasto }, include: { categoria: true } });
    if (!actual) throw new NoEncontrado('Gasto indirecto', idGasto);
    await this.exigirArea(idUsuario, actual.idProyecto, actual.categoria.area);
    return this.prisma.tx(async (tx) => {
      await this.exigirAbierto(tx, actual.idProyecto);
      const g = await this.bloquearGasto(tx, idGasto);
      if (g.estado !== 'ESTIMADO') throw new ReglaNegocio('Solo se cancela un gasto estimado; si ya fue confirmado, márquelo como no ejecutado', 'ESTADO_INVALIDO');
      await tx.gastoIndirecto.update({ where: { id: idGasto }, data: { estado: 'CANCELADO', observaciones: motivo, actualizadoPor: idUsuario, version: { increment: 1 } } });
      await this.revisarDuplicados(tx, g.idProyecto);
      await this.audit.registrar(tx, { entidad: 'GASTO_INDIRECTO', idRegistro: idGasto, idProyecto: g.idProyecto, accion: 'CANCELAR', antes: { estado: g.estado }, despues: { estado: 'CANCELADO', motivo } });
      return this.uno(tx, idGasto);
    });
  }

  /**
   * Confirma la estimación de los gastos del proyecto (línea base): desde aquí el estimado no se modifica. Se exige
   * para todos los gastos estimados que el usuario puede registrar; los que no puede quedan como están.
   */
  async confirmarEstimacion(idProyecto: number, idUsuario: number) {
    const p = await this.permisosEn(idUsuario, idProyecto);
    const areas = (Object.keys(PERMISO_REGISTRO_INDIRECTO) as AreaIndirecto[]).filter((a) => this.permisos.tiene(p, PERMISO_REGISTRO_INDIRECTO[a]));
    if (!areas.length) throw new Prohibido('No tiene permiso para registrar gastos indirectos en este proyecto', 'SIN_PERMISO_AREA');
    return this.prisma.tx(async (tx) => {
      await this.bloquearProyecto(tx, idProyecto);
      await this.exigirAbierto(tx, idProyecto);
      const pendientes = await tx.gastoIndirecto.count({ where: { idProyecto, estado: 'ESTIMADO', revisionDuplicado: 'PENDIENTE', categoria: { area: { in: areas } } } });
      if (pendientes) throw new ReglaNegocio(`Hay ${pendientes} gasto(s) con posible duplicación sin revisar`, 'DUPLICACION_PENDIENTE');
      const r = await tx.gastoIndirecto.updateMany({
        where: { idProyecto, estado: 'ESTIMADO', categoria: { area: { in: areas } } },
        data: { estado: 'CONFIRMADO', confirmadoPor: idUsuario, fechaConfirmacion: new Date(), version: { increment: 1 } },
      });
      await this.audit.registrar(tx, { entidad: 'PROYECTO', idRegistro: idProyecto, idProyecto, accion: 'INDIRECTOS_ESTIMACION_CONFIRMADA', despues: { gastos: r.count, areas } });
      return { confirmados: r.count };
    });
  }

  // ================================================================== etapa real
  async registrarReal(idGasto: number, d: Datos, idUsuario: number) {
    const actual = await this.prisma.gastoIndirecto.findUnique({ where: { id: idGasto }, include: { categoria: true } });
    if (!actual) throw new NoEncontrado('Gasto indirecto', idGasto);
    await this.exigirArea(idUsuario, actual.idProyecto, actual.categoria.area);
    return this.prisma.tx(async (tx) => {
      await this.bloquearProyecto(tx, actual.idProyecto);
      await this.exigirEtapaReal(tx, actual.idProyecto);
      const g = await this.bloquearGasto(tx, idGasto, d.version);
      if (g.estado === 'CANCELADO') throw new ReglaNegocio('El gasto fue cancelado en la estimación', 'ESTADO_INVALIDO');
      const confirmacion =
        g.estado === 'ESTIMADO' ? { confirmadoPor: idUsuario, fechaConfirmacion: new Date() } : {}; // la estimación queda congelada como línea base
      if (g.estado === 'ESTIMADO') await tx.gastoIndirecto.update({ where: { id: idGasto }, data: { estado: 'CONFIRMADO', ...confirmacion } });
      const real = await this.calcularReal(tx, g, d);
      const actualizado = await tx.gastoIndirecto.update({
        where: { id: idGasto },
        data: {
          ...real.datos,
          estado: 'EJECUTADO',
          realFecha: fecha(d.fecha),
          realRegistradoPor: idUsuario,
          realFechaRegistro: new Date(),
          justificacion: d.justificacion ?? g.justificacion,
          observaciones: d.observaciones ?? g.observaciones,
          actualizadoPor: idUsuario,
          version: { increment: 1 },
        },
      });
      await this.revisarDuplicados(tx, g.idProyecto);
      await this.audit.registrar(tx, {
        entidad: 'GASTO_INDIRECTO',
        idRegistro: idGasto,
        idProyecto: g.idProyecto,
        accion: 'REAL_REGISTRADO',
        antes: { estado: g.estado, realImporte: s(g.realImporte) },
        despues: { estado: 'EJECUTADO', realImporte: s(actualizado.realImporte), fecha: d.fecha, justificacion: d.justificacion ?? null },
      });
      return this.uno(tx, idGasto);
    });
  }

  private async calcularReal(tx: Tx, g: Prisma.GastoIndirectoGetPayload<object>, d: Datos) {
    const moneda = g.moneda;
    const tc: string | null = d.tipoCambio ?? s(g.estTipoCambio);
    let monto: string;
    if (g.metodo === 'HORAS') {
      const existentes = await tx.gastoIndirectoHora.findMany({ where: { idGasto: g.id } });
      const enviados = (d.horas ?? []) as Datos[];
      if (!enviados.length) throw new ReglaNegocio('Registre las horas reales consumidas por recurso y actividad', 'HORAS_REQUERIDAS');
      const enFecha = fecha(d.fecha);
      const tarifa = async (idRecurso: number, estimado?: { costo: string; id: number }) => {
        if (!d.usarCostoVigente && estimado) return estimado;
        const c = await this.catalogo.costoVigente(tx, idRecurso, enFecha);
        return { costo: c.moneda === moneda ? c.costoHora.toString() : this.convertirTarifa(c.costoHora.toString(), c.moneda, moneda, tc), id: c.id };
      };
      const vistos = new Set<number>();
      for (const h of enviados) {
        if (h.idLinea) {
          const l = existentes.find((x) => x.id === h.idLinea);
          if (!l) throw new NoEncontrado('Línea de horas', h.idLinea);
          const t = await tarifa(l.idRecurso, { costo: l.costoHoraEstimado.toString(), id: l.idCostoEstimado });
          await tx.gastoIndirectoHora.update({ where: { id: l.id }, data: { horasReales: h.horas, costoHoraReal: t.costo, idCostoReal: t.id } });
          vistos.add(l.id);
        } else {
          if (!h.idRecurso || !h.actividad) throw new ReglaNegocio('Las horas reales nuevas requieren recurso y actividad', 'DATOS_INCOMPLETOS');
          const rec = await tx.recursoInterno.findUnique({ where: { id: h.idRecurso }, select: { tipo: true, nombre: true } });
          if (rec && rec.tipo !== 'HUMANO') throw new ReglaNegocio(`${rec.nombre} no es un recurso humano: las horas solo se asignan a personas`, 'RECURSO_NO_HUMANO');
          const t = await tarifa(h.idRecurso);
          const nueva = await tx.gastoIndirectoHora.create({
            data: {
              idGasto: g.id,
              idRecurso: h.idRecurso,
              actividad: h.actividad,
              horasEstimadas: 0,
              costoHoraEstimado: t.costo,
              idCostoEstimado: t.id,
              horasReales: h.horas,
              costoHoraReal: t.costo,
              idCostoReal: t.id,
              orden: existentes.length + vistos.size + 1,
            },
          });
          vistos.add(nueva.id);
        }
      }
      // Las líneas estimadas no informadas quedan con 0 horas reales (no se ejecutaron)
      for (const l of existentes.filter((x) => !vistos.has(x.id))) {
        await tx.gastoIndirectoHora.update({ where: { id: l.id }, data: { horasReales: 0, costoHoraReal: l.costoHoraEstimado, idCostoReal: l.idCostoEstimado } });
      }
      const todas = await tx.gastoIndirectoHora.findMany({ where: { idGasto: g.id } });
      monto = importeHoras(todas.map((l) => ({ horas: (l.horasReales ?? 0).toString(), costoHora: (l.costoHoraReal ?? l.costoHoraEstimado).toString() })));
    } else {
      if (d.precioUnitario === null && d.monto === null) throw new ReglaNegocio('Ingrese el importe real', 'IMPORTE_REQUERIDO');
      monto = errMotor(() => importeDirecto({ cantidad: d.cantidad, precioUnitario: d.precioUnitario, importe: d.monto }));
    }
    const calc = this.tributario(monto, moneda, g.condicionTributaria, s(g.tasaIva), s(g.porcentajeAcreditable));
    if (moneda !== MONEDA_TOTAL && (!tc || D(tc).lte(0))) throw new ReglaNegocio('Indique el tipo de cambio del gasto real', 'TC_REQUERIDO');
    return {
      datos: {
        realCantidad: g.metodo === 'HORAS' ? null : (d.cantidad ?? null),
        realPrecioUnitario: g.metodo === 'HORAS' ? null : (d.precioUnitario ?? null),
        realMonto: monto,
        realImporte: calc.importe,
        realBaseImponible: calc.base,
        realIva: calc.iva,
        realCreditoPotencial: calc.creditoPotencial,
        realTipoCambio: moneda === MONEDA_TOTAL ? null : tc,
      },
    };
  }

  /** Gasto estimado que no se ejecutó: real = 0 (desviación −100 %), con justificación. */
  async marcarNoEjecutado(idGasto: number, d: Datos, idUsuario: number) {
    const actual = await this.prisma.gastoIndirecto.findUnique({ where: { id: idGasto }, include: { categoria: true } });
    if (!actual) throw new NoEncontrado('Gasto indirecto', idGasto);
    await this.exigirArea(idUsuario, actual.idProyecto, actual.categoria.area);
    return this.prisma.tx(async (tx) => {
      await this.exigirEtapaReal(tx, actual.idProyecto);
      const g = await this.bloquearGasto(tx, idGasto, d.version);
      if (g.estado === 'CANCELADO' || g.origen === 'NO_PREVISTO') throw new ReglaNegocio('Solo un gasto estimado puede marcarse como no ejecutado', 'ESTADO_INVALIDO');
      if (g.estado === 'ESTIMADO') await tx.gastoIndirecto.update({ where: { id: idGasto }, data: { estado: 'CONFIRMADO', confirmadoPor: idUsuario, fechaConfirmacion: new Date() } });
      if (g.metodo === 'HORAS') {
        const lineas = await tx.gastoIndirectoHora.findMany({ where: { idGasto } });
        for (const l of lineas) await tx.gastoIndirectoHora.update({ where: { id: l.id }, data: { horasReales: 0, costoHoraReal: l.costoHoraEstimado, idCostoReal: l.idCostoEstimado } });
      }
      await tx.gastoIndirecto.update({
        where: { id: idGasto },
        data: {
          estado: 'NO_EJECUTADO',
          realMonto: 0,
          realImporte: 0,
          realBaseImponible: 0,
          realIva: 0,
          realCreditoPotencial: 0,
          realFecha: hoy(),
          realRegistradoPor: idUsuario,
          realFechaRegistro: new Date(),
          justificacion: d.justificacion,
          actualizadoPor: idUsuario,
          version: { increment: 1 },
        },
      });
      await this.audit.registrar(tx, { entidad: 'GASTO_INDIRECTO', idRegistro: idGasto, idProyecto: g.idProyecto, accion: 'NO_EJECUTADO', antes: { estado: g.estado }, despues: { estado: 'NO_EJECUTADO', justificacion: d.justificacion } });
      return this.uno(tx, idGasto);
    });
  }

  /** Gasto no previsto: no tenía estimación (estimado 0, variación no aplicable). Requiere justificación. */
  async registrarNoPrevisto(idProyecto: number, d: Datos, idUsuario: number) {
    const concepto = await this.prisma.indirectoConcepto.findUnique({ where: { id: d.idConcepto }, include: { categoria: true } });
    if (!concepto) throw new NoEncontrado('Concepto', d.idConcepto);
    await this.exigirArea(idUsuario, idProyecto, concepto.categoria.area);
    return this.prisma.tx(async (tx) => {
      await this.bloquearProyecto(tx, idProyecto);
      await this.exigirEtapaReal(tx, idProyecto);
      const ref = await this.referencia(tx, idProyecto);
      const moneda = d.moneda ?? 'PYG';
      const tc = d.tipoCambio ?? (moneda === 'USD' ? ref.tipoCambio : null);
      const condicion = concepto.metodo === 'HORAS' ? 'NO_GRAVADO' : (d.condicionTributaria ?? concepto.condicionDefecto);
      const orden = (await tx.gastoIndirecto.count({ where: { idProyecto } })) + 1;
      const g = await tx.gastoIndirecto.create({
        data: {
          idProyecto,
          idCategoria: concepto.idCategoria,
          idConcepto: concepto.id,
          metodo: concepto.metodo,
          descripcion: d.descripcion,
          proveedor: d.proveedor ?? null,
          responsable: d.responsable ?? null,
          origen: 'NO_PREVISTO',
          estado: 'CONFIRMADO',
          moneda,
          condicionTributaria: condicion,
          tasaIva: this.tasaDe(condicion, d.tasaIva, concepto),
          porcentajeAcreditable: d.porcentajeAcreditable ?? null,
          deducibleRenta: d.deducibleRenta ?? concepto.deducibleRenta,
          idPlanilla: ref.idPlanilla,
          estTipoCambio: tc,
          justificacion: d.justificacion,
          observaciones: d.observaciones ?? null,
          orden,
          creadoPor: idUsuario,
          confirmadoPor: idUsuario,
          fechaConfirmacion: new Date(),
        },
      });
      const real = await this.calcularReal(tx, g, { ...d, usarCostoVigente: true, horas: (d.horas ?? []).map((h: Datos) => ({ ...h, idLinea: null })) });
      await tx.gastoIndirecto.update({
        where: { id: g.id },
        data: { ...real.datos, estado: 'EJECUTADO', realFecha: fecha(d.fecha), realRegistradoPor: idUsuario, realFechaRegistro: new Date() },
      });
      await this.revisarDuplicados(tx, idProyecto);
      await this.audit.registrar(tx, { entidad: 'GASTO_INDIRECTO', idRegistro: g.id, idProyecto, accion: 'NO_PREVISTO_REGISTRADO', despues: { ...g, realImporte: real.datos.realImporte } });
      return this.uno(tx, g.id);
    });
  }

  // ================================================================== documentos
  async adjuntar(idGasto: number, meta: Datos, archivo: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined, idUsuario: number) {
    if (!archivo) throw new ReglaNegocio('Adjunte el archivo del comprobante', 'ARCHIVO_REQUERIDO');
    if (!MIME_PERMITIDOS.has(archivo.mimetype) || !this.firmaValida(archivo.buffer, archivo.mimetype)) {
      throw new ReglaNegocio('Solo se admiten comprobantes PDF o imágenes (PNG, JPEG, WEBP)', 'TIPO_ARCHIVO_INVALIDO');
    }
    if (archivo.size > MAX_ARCHIVO || archivo.buffer.length > MAX_ARCHIVO) throw new ReglaNegocio('El comprobante supera los 10 MB', 'ARCHIVO_GRANDE');
    const g = await this.prisma.gastoIndirecto.findUnique({ where: { id: idGasto }, include: { categoria: true } });
    if (!g) throw new NoEncontrado('Gasto indirecto', idGasto);
    await this.exigirArea(idUsuario, g.idProyecto, g.categoria.area);
    return this.prisma.tx(async (tx) => {
      await this.exigirAbierto(tx, g.idProyecto);
      const doc = await tx.gastoIndirectoDocumento.create({
        data: {
          idGasto,
          etapa: meta.etapa,
          tipo: meta.tipo,
          numero: meta.numero ?? null,
          fecha: meta.fecha ? fecha(meta.fecha.slice(0, 10)) : null,
          nombreArchivo: archivo.originalname.replace(/[^\w.\- ()áéíóúñÁÉÍÓÚÑ]/g, '_').slice(0, 255),
          tipoMime: archivo.mimetype,
          tamano: archivo.buffer.length,
          sha256: createHash('sha256').update(archivo.buffer).digest('hex'),
          contenido: archivo.buffer,
          subidoPor: idUsuario,
        },
        select: { id: true, etapa: true, tipo: true, numero: true, nombreArchivo: true, tamano: true, sha256: true },
      });
      await this.audit.registrar(tx, { entidad: 'GASTO_INDIRECTO_DOCUMENTO', idRegistro: doc.id, idProyecto: g.idProyecto, accion: 'ADJUNTAR', despues: { idGasto, ...doc } });
      return doc;
    });
  }

  /** Verifica la firma del archivo (no confía solo en el tipo declarado). */
  private firmaValida(b: Buffer, mime: string) {
    const h = (bytes: number[], off = 0) => bytes.every((x, i) => b[off + i] === x);
    if (mime === 'application/pdf') return h([0x25, 0x50, 0x44, 0x46]);
    if (mime === 'image/png') return h([0x89, 0x50, 0x4e, 0x47]);
    if (mime === 'image/jpeg') return h([0xff, 0xd8, 0xff]);
    if (mime === 'image/webp') return h([0x52, 0x49, 0x46, 0x46]) && h([0x57, 0x45, 0x42, 0x50], 8);
    return false;
  }

  async documento(idDocumento: number) {
    const d = await this.prisma.gastoIndirectoDocumento.findUnique({ where: { id: idDocumento } });
    if (!d) throw new NoEncontrado('Documento', idDocumento);
    return d;
  }

  // ================================================================== duplicaciones (§9)
  /**
   * Regla 9.2 / caso 7: mismo recurso y misma actividad en gastos distintos → ambos quedan con revisión PENDIENTE.
   * Regla 9.1 / 1: el recurso está vinculado a un componente de mano de obra usado en una planilla del proyecto.
   * Una revisión ya registrada (REVISADA) se conserva.
   */
  /** Revisión de duplicaciones disparada desde la planilla de costos (cambios en recursos y componentes directos). */
  async revisarDuplicadosProyecto(tx: Tx, idProyecto: number) {
    // Con los indirectos cerrados no se modifica nada (regla 9); la revisión se rehace al reabrir
    const cierre = await tx.indirectosCierre.findUnique({ where: { idProyecto }, select: { estado: true } });
    if (cierre?.estado === 'CERRADO') return;
    return this.revisarDuplicados(tx, idProyecto);
  }

  private async revisarDuplicados(tx: Tx, idProyecto: number) {
    const gastos = await tx.gastoIndirecto.findMany({
      where: { idProyecto, estado: { not: 'CANCELADO' } },
      select: { id: true, idCategoria: true, revisionDuplicado: true, horas: { select: { idRecurso: true, actividad: true, recurso: { select: { nombre: true, idComponente: true } } } } },
    });
    const motivos = new Map<number, string[]>();
    const agregar = (id: number, m: string) => motivos.set(id, [...(motivos.get(id) ?? []), m]);
    const lineas = gastos.flatMap((g) => g.horas.map((h) => ({ idGasto: g.id, idCategoria: g.idCategoria, idRecurso: h.idRecurso, actividad: h.actividad })));
    const nombres = new Map(gastos.flatMap((g) => g.horas.map((h) => [h.idRecurso, h.recurso.nombre] as const)));
    for (const dup of detectarHorasDuplicadas(lineas)) {
      for (const id of dup.gastos) {
        agregar(id, `${nombres.get(dup.idRecurso)} · «${dup.actividad}» figura en ${dup.gastos.length} gastos${dup.categorias.length > 1 ? ' de categorías distintas' : ''}`);
      }
    }
    const componentes = [...new Set(gastos.flatMap((g) => g.horas.map((h) => h.recurso.idComponente).filter((x): x is number => x !== null)))];
    if (componentes.length) {
      const usados = await tx.itemComponente.findMany({
        where: { idComponente: { in: componentes }, item: { estado: 'ACTIVO', planilla: { idProyecto, estado: { not: 'ANULADA' } } } },
        select: { idComponente: true, codigoSnapshot: true, item: { select: { planilla: { select: { codigoPlanilla: true, version: true } } } } },
      });
      for (const g of gastos) {
        for (const h of g.horas) {
          const u = usados.find((x) => x.idComponente === h.recurso.idComponente);
          if (u) agregar(g.id, `${h.recurso.nombre} también es costo directo (componente ${u.codigoSnapshot} en ${u.item.planilla.codigoPlanilla} v${u.item.planilla.version})`);
        }
      }
    }
    // §6/§11: el mismo recurso humano tiene horas como costo directo (línea de recurso o recurso de un servicio)
    const idsRecursos = [...new Set(gastos.flatMap((g) => g.horas.map((h) => h.idRecurso)))];
    if (idsRecursos.length) {
      const enPlanilla = { item: { estado: 'ACTIVO' as const, planilla: { idProyecto, estado: { not: 'ANULADA' as const } } } };
      const lineas = await tx.itemComponente.findMany({
        where: { idRecursoInterno: { in: idsRecursos }, ...enPlanilla },
        select: { idRecursoInterno: true, item: { select: { codigoItem: true, planilla: { select: { codigoPlanilla: true, version: true } } } } },
      });
      const enServicios = await tx.itemComponenteRecurso.findMany({
        where: { idRecursoInterno: { in: idsRecursos }, eliminado: false, itemComponente: enPlanilla },
        select: { idRecursoInterno: true, itemComponente: { select: { codigoSnapshot: true, item: { select: { planilla: { select: { codigoPlanilla: true, version: true } } } } } } },
      });
      for (const g of gastos) {
        for (const h of g.horas) {
          const l = lineas.find((x) => x.idRecursoInterno === h.idRecurso);
          if (l) agregar(g.id, `${h.recurso.nombre} también tiene horas directas (ítem ${l.item.codigoItem} de ${l.item.planilla.codigoPlanilla} v${l.item.planilla.version})`);
          const sv = enServicios.find((x) => x.idRecursoInterno === h.idRecurso);
          if (sv) agregar(g.id, `${h.recurso.nombre} también es recurso del servicio ${sv.itemComponente.codigoSnapshot} en ${sv.itemComponente.item.planilla.codigoPlanilla} v${sv.itemComponente.item.planilla.version}`);
        }
      }
    }
    for (const g of gastos) {
      const m = motivos.get(g.id);
      if (m && g.revisionDuplicado === 'NINGUNA') {
        await tx.gastoIndirecto.update({ where: { id: g.id }, data: { revisionDuplicado: 'PENDIENTE', motivoDuplicado: m.join('; ').slice(0, 1000) } });
      } else if (m && g.revisionDuplicado === 'PENDIENTE') {
        await tx.gastoIndirecto.update({ where: { id: g.id }, data: { motivoDuplicado: m.join('; ').slice(0, 1000) } });
      } else if (!m && g.revisionDuplicado === 'PENDIENTE') {
        await tx.gastoIndirecto.update({ where: { id: g.id }, data: { revisionDuplicado: 'NINGUNA', motivoDuplicado: null } });
      }
    }
  }

  /** Revisión obligatoria de una posible duplicación (coordinador / gerencia). */
  async revisarDuplicado(idGasto: number, comentario: string, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      const g = await this.bloquearGasto(tx, idGasto);
      await this.exigirAbierto(tx, g.idProyecto);
      if (g.revisionDuplicado !== 'PENDIENTE') throw new ReglaNegocio('El gasto no tiene una revisión de duplicación pendiente', 'SIN_REVISION_PENDIENTE');
      await tx.gastoIndirecto.update({
        where: { id: idGasto },
        data: { revisionDuplicado: 'REVISADA', revisionComentario: comentario, revisadoPor: idUsuario, fechaRevision: new Date(), version: { increment: 1 } },
      });
      await this.audit.registrar(tx, { entidad: 'GASTO_INDIRECTO', idRegistro: idGasto, idProyecto: g.idProyecto, accion: 'DUPLICACION_REVISADA', antes: { motivo: g.motivoDuplicado }, despues: { comentario } });
      return this.uno(tx, idGasto);
    });
  }

  // ================================================================== consulta y resumen
  private async uno(tx: Tx | PrismaService, idGasto: number) {
    const g = await tx.gastoIndirecto.findUniqueOrThrow({ where: { id: idGasto }, include: INCLUDE_GASTO });
    return this.serializar(g, true);
  }

  private enGs(importe: Prisma.Decimal | string | null, moneda: string, tc: Prisma.Decimal | null) {
    if (importe === null) return null;
    if (moneda === MONEDA_TOTAL) return redondearMoneda(importe.toString(), MONEDA_TOTAL);
    if (!tc) return null;
    return convertirIndirecto(importe.toString(), moneda, MONEDA_TOTAL, tc.toString());
  }

  /** Gasto para la API. Sin el permiso de costo laboral se omite el costo por hora de cada línea (dato sensible). */
  private serializar(g: GastoCompleto, verCostoHora: boolean) {
    const estimadoGs = g.origen === 'NO_PREVISTO' ? '0.0000' : this.enGs(g.estImporte, g.moneda, g.estTipoCambio);
    const realGs = this.enGs(g.realImporte, g.moneda, g.realTipoCambio ?? g.estTipoCambio);
    const tieneReal = g.realImporte !== null;
    return {
      id: g.id,
      idProyecto: g.idProyecto,
      categoria: g.categoria,
      concepto: g.concepto,
      metodo: g.metodo,
      descripcion: g.descripcion,
      proveedor: g.proveedor,
      responsable: g.responsable,
      origen: g.origen,
      estado: g.estado,
      moneda: g.moneda,
      condicionTributaria: g.condicionTributaria,
      tasaIva: s(g.tasaIva),
      porcentajeAcreditable: s(g.porcentajeAcreditable),
      deducibleRenta: g.deducibleRenta,
      estimado: {
        cantidad: s(g.estCantidad),
        precioUnitario: s(g.estPrecioUnitario),
        monto: s(g.estMonto),
        importe: g.estImporte.toString(),
        baseImponible: g.estBaseImponible.toString(),
        iva: g.estIva.toString(),
        creditoPotencial: g.estCreditoPotencial.toString(),
        creditoSegunGasto: g.estCreditoGasto.toString(),
        tipoCambio: s(g.estTipoCambio),
        importeGs: estimadoGs,
      },
      distribucion: g.distBase
        ? { base: g.distBase, porcentaje: s(g.distPorcentaje), montoPool: s(g.distMontoPool), volumenTotal: s(g.distVolumenTotal), montoBase: s(g.distMontoBase), politica: g.politica }
        : null,
      real: tieneReal
        ? {
            cantidad: s(g.realCantidad),
            precioUnitario: s(g.realPrecioUnitario),
            monto: s(g.realMonto),
            importe: s(g.realImporte),
            baseImponible: s(g.realBaseImponible),
            iva: s(g.realIva),
            creditoPotencial: s(g.realCreditoPotencial),
            tipoCambio: s(g.realTipoCambio),
            fecha: iso(g.realFecha),
            importeGs: realGs,
            registradoPor: g.registrador,
            fechaRegistro: g.realFechaRegistro,
          }
        : null,
      desviacion: desviacion(estimadoGs, tieneReal ? realGs : null),
      horas: g.horas.map((h) => ({
        id: h.id,
        recurso: { id: h.recurso.id, nombre: h.recurso.nombre, puesto: h.recurso.puesto },
        actividad: h.actividad,
        horasEstimadas: h.horasEstimadas.toString(),
        horasReales: s(h.horasReales),
        costoHoraEstimado: verCostoHora ? h.costoHoraEstimado.toString() : null,
        costoHoraReal: verCostoHora ? s(h.costoHoraReal) : null,
        importeEstimado: verCostoHora ? r4(D(h.horasEstimadas).mul(h.costoHoraEstimado.toString())) : null,
      })),
      documentos: g.documentos,
      justificacion: g.justificacion,
      revision: { estado: g.revisionDuplicado, motivo: g.motivoDuplicado, comentario: g.revisionComentario, revisadoPor: g.revisor, fecha: g.fechaRevision },
      observaciones: g.observaciones,
      version: g.version,
      auditoria: {
        creadoPor: g.creador,
        fechaCreacion: g.fechaCreacion,
        actualizadoPor: g.editor,
        fechaActualizacion: g.fechaActualizacion,
        confirmadoPor: g.confirmador,
        fechaConfirmacion: g.fechaConfirmacion,
      },
    };
  }

  /** Sección «Gastos indirectos» del proyecto: gastos, subtotales por área, advertencias y estado de la etapa. */
  async delProyecto(idProyecto: number, idUsuario: number) {
    const p = await this.proyecto(this.prisma, idProyecto);
    const permisos = await this.permisosEn(idUsuario, idProyecto);
    const verCosto = this.permisos.tiene(permisos, 'indirectos.costo_laboral.ver');
    const gastos = await this.prisma.gastoIndirecto.findMany({ where: { idProyecto }, include: INCLUDE_GASTO, orderBy: [{ orden: 'asc' }, { id: 'asc' }] });
    const ser = gastos.map((g) => this.serializar(g, verCosto));
    const totales = totalizarIndirectos(
      ser.map((g) => ({
        area: g.categoria.area,
        estado: g.estado,
        cobertura: g.categoria.cobertura,
        estimado: g.estimado.importeGs,
        real: g.real?.importeGs ?? null,
        iva: g.estimado.importeGs === null ? null : this.enGs(gastos.find((x) => x.id === g.id)!.estIva, g.moneda, gastos.find((x) => x.id === g.id)!.estTipoCambio),
      })),
    );
    const cierre = await this.cierre(this.prisma, idProyecto);
    const ref = await this.referencia(this.prisma, idProyecto);
    return {
      proyecto: p,
      etapa: {
        estimacionHabilitada: !ESTADOS_SIN_INDIRECTOS.includes(p.estado) && cierre?.estado !== 'CERRADO',
        realHabilitada: ESTADOS_PROYECTO_REAL_INDIRECTOS.includes(p.estado) && cierre?.estado !== 'CERRADO',
        cierre: cierre ? { estado: cierre.estado, fechaCierre: cierre.fechaCierre, fechaReapertura: cierre.fechaReapertura, motivoReapertura: cierre.motivoReapertura } : { estado: 'ABIERTO' },
      },
      referencia: ref,
      monedaTotales: MONEDA_TOTAL,
      totales,
      gastos: ser,
      advertencias: await this.advertencias(this.prisma, idProyecto, gastos),
      permisos: {
        verCostoLaboral: verCosto,
        cerrar: this.permisos.tiene(permisos, 'indirectos.cerrar'),
        areas: (Object.keys(PERMISO_REGISTRO_INDIRECTO) as AreaIndirecto[]).filter((a) => this.permisos.tiene(permisos, PERMISO_REGISTRO_INDIRECTO[a])),
      },
    };
  }

  /** Advertencias de duplicación e inconsistencia (§9). */
  private async advertencias(tx: Tx | PrismaService, idProyecto: number, gastos: GastoCompleto[]) {
    const adv: { codigo: string; mensaje: string; gastos?: number[] }[] = [];
    const activos = gastos.filter((g) => g.estado !== 'CANCELADO');
    for (const g of activos.filter((x) => x.revisionDuplicado === 'PENDIENTE')) {
      adv.push({ codigo: 'DUPLICACION_PENDIENTE', mensaje: `Posible duplicación en «${g.descripcion}»: ${g.motivoDuplicado}. Requiere revisión.`, gastos: [g.id] });
    }
    // 9.3: un gasto general distribuido junto con gastos específicos de la misma categoría
    const porCategoria = new Map<number, GastoCompleto[]>();
    for (const g of activos) porCategoria.set(g.idCategoria, [...(porCategoria.get(g.idCategoria) ?? []), g]);
    for (const [, gs] of porCategoria) {
      const gen = gs.filter((g) => g.metodo === 'DISTRIBUCION');
      const esp = gs.filter((g) => g.metodo !== 'DISTRIBUCION');
      if (gen.length && esp.length) {
        adv.push({
          codigo: 'GENERAL_Y_ESPECIFICO',
          mensaje: `En «${gs[0].categoria.nombre}» hay gastos distribuidos y gastos específicos: verifique que la distribución no incluya lo ya registrado directamente.`,
          gastos: [...gen, ...esp].map((g) => g.id),
        });
      }
    }
    // 9.4: categorías cubiertas por la administración porcentual
    const cubiertos = activos.filter((g) => g.categoria.cobertura !== 'NINGUNA');
    if (cubiertos.length) {
      adv.push({
        codigo: 'CUBIERTO_POR_ADMINISTRACION',
        mensaje: `${cubiertos.length} gasto(s) pertenecen a categorías cubiertas por la administración porcentual: se muestran pero no suman al costo, para no contarlos dos veces.`,
        gastos: cubiertos.map((g) => g.id),
      });
    }
    const sinTc = activos.filter((g) => g.moneda !== MONEDA_TOTAL && !g.estTipoCambio);
    if (sinTc.length) adv.push({ codigo: 'SIN_TIPO_CAMBIO', mensaje: `${sinTc.length} gasto(s) en USD sin tipo de cambio: no se pueden consolidar en guaraníes.`, gastos: sinTc.map((g) => g.id) });
    const pvn = activos.filter((g) => g.distBase === 'PRECIO_VENTA_NETO');
    if (pvn.length) adv.push({ codigo: 'BASE_PRECIO', mensaje: 'Hay distribuciones sobre el precio de venta neto: en el análisis financiero se calculan junto con el precio.', gastos: pvn.map((g) => g.id) });
    void tx;
    void idProyecto;
    return adv;
  }

  // ================================================================== integración con el análisis financiero
  /**
   * Gastos indirectos estimados del proyecto convertidos a la moneda del análisis con el TC de su planilla. Las
   * distribuciones sobre el costo directo se recalculan con el costo directo del propio análisis; las de precio neto
   * quedan como % para el cálculo inverso. Excluye los cancelados y las categorías cubiertas por la administración.
   */
  async paraAnalisis(tx: Tx | PrismaService, idProyecto: number, moneda: string, tipoCambio: string, costoDirecto: string) {
    const gastos = await tx.gastoIndirecto.findMany({
      where: { idProyecto, estado: { not: 'CANCELADO' }, origen: 'ESTIMADO' },
      include: { categoria: { select: { nombre: true, area: true, cobertura: true } }, concepto: { select: { nombre: true } } },
      orderBy: [{ orden: 'asc' }, { id: 'asc' }],
    });
    if (!gastos.length) return { indirectos: undefined, detalle: [], advertencias: [] as string[], pendientes: 0 };
    const conv = (v: string, de: string) => (de === moneda ? redondearMoneda(v, moneda) : convertirIndirecto(v, de, moneda, tipoCambio));
    let importe = new Decimal(0);
    let iva = new Decimal(0);
    let cp = new Decimal(0);
    let cg = new Decimal(0);
    let pctPvn = new Decimal(0);
    let excluido = new Decimal(0);
    let noDeducible = new Decimal(0);
    const costoHoras = gastos.filter((g) => g.metodo === 'HORAS' && g.categoria.cobertura === 'NINGUNA').reduce((t, g) => t.add(conv(g.estImporte.toString(), g.moneda)), new Decimal(0));
    const detalle: { id: number; area: string; categoria: string; concepto: string; descripcion: string; metodo: string; importe: string | null; pctPrecioNeto: string | null; iva: string; excluido: boolean }[] = [];
    const advertencias: string[] = [];
    for (const g of gastos) {
      let imp: string | null;
      let ivaG = '0';
      let cpG = '0';
      let cgG = '0';
      let pct: string | null = null;
      const recalcular = g.metodo === 'DISTRIBUCION' && g.distBase && ['COSTO_DIRECTO', 'COSTO_HORAS', 'VOLUMEN_PROYECTOS', 'PRECIO_VENTA_NETO'].includes(g.distBase);
      if (recalcular) {
        const r = importeDistribucion(
          {
            base: g.distBase!,
            porcentaje: s(g.distPorcentaje),
            montoPool: g.distMontoPool ? conv(g.distMontoPool.toString(), g.moneda) : null,
            volumenTotal: g.distVolumenTotal ? conv(g.distVolumenTotal.toString(), g.moneda) : null,
          },
          { costoDirecto, costoHoras: r4(costoHoras) },
        );
        if (r.importe === null) {
          imp = null;
          pct = r.pctPrecioNeto;
        } else {
          const t = this.tributario(r.importe, moneda, g.condicionTributaria, s(g.tasaIva), s(g.porcentajeAcreditable));
          imp = t.importe;
          ivaG = t.iva;
          cpG = t.creditoPotencial;
          cgG = t.creditoGasto;
        }
      } else {
        imp = conv(g.estImporte.toString(), g.moneda);
        ivaG = conv(g.estIva.toString(), g.moneda);
        cpG = conv(g.estCreditoPotencial.toString(), g.moneda);
        cgG = conv(g.estCreditoGasto.toString(), g.moneda);
      }
      const excl = g.categoria.cobertura !== 'NINGUNA';
      if (excl) {
        excluido = excluido.add(imp ?? 0);
      } else {
        importe = importe.add(imp ?? 0);
        iva = iva.add(ivaG);
        cp = cp.add(cpG);
        cg = cg.add(cgG);
        if (pct) pctPvn = pctPvn.add(pct);
        // Gasto no deducible: su importe sin el IVA recuperable se suma a la base de la renta (§9)
        if (!g.deducibleRenta && imp !== null) noDeducible = noDeducible.add(new Decimal(imp).sub(cpG));
      }
      detalle.push({ id: g.id, area: g.categoria.area, categoria: g.categoria.nombre, concepto: g.concepto.nombre, descripcion: g.descripcion, metodo: g.metodo, importe: imp, pctPrecioNeto: pct, iva: r4(ivaG), excluido: excl });
    }
    if (excluido.gt(0)) advertencias.push(`Gastos indirectos excluidos por estar cubiertos por la administración porcentual: ${r4(excluido)} ${moneda} (no se cuentan dos veces).`);
    const pendientes = gastos.filter((g) => g.revisionDuplicado === 'PENDIENTE').length;
    if (pendientes) advertencias.push(`${pendientes} gasto(s) indirecto(s) con posible duplicación sin revisar: el análisis no puede aprobarse hasta revisarlos.`);
    const indirectos: IndirectosDelAnalisis = {
      importe: r4(importe),
      ivaIncluido: r4(iva),
      creditoPotencial: r4(cp),
      creditoSegunGasto: r4(cg),
      pctPrecioNeto: pctPvn.isZero() ? null : pctPvn.toString(),
      excluidoPorAdministracion: r4(excluido),
      noDeducibleRenta: noDeducible.isZero() ? null : r4(noDeducible),
    };
    return { indirectos, detalle, advertencias, pendientes };
  }

  // ================================================================== cierre
  async cerrar(idProyecto: number, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      await this.bloquearProyecto(tx, idProyecto);
      const p = await this.proyecto(tx, idProyecto);
      if (!ESTADOS_PROYECTO_REAL_INDIRECTOS.includes(p.estado)) throw new ReglaNegocio('Solo se cierran los indirectos de un proyecto en ejecución o cerrado', 'ETAPA_REAL_NO_HABILITADA');
      const c = await this.cierre(tx, idProyecto);
      if (c?.estado === 'CERRADO') throw new Conflicto('Los gastos indirectos ya están cerrados', 'YA_CERRADO');
      const gastos = await tx.gastoIndirecto.findMany({ where: { idProyecto }, include: INCLUDE_GASTO });
      const pend = gastos.filter((g) => g.estado !== 'CANCELADO' && g.revisionDuplicado === 'PENDIENTE');
      if (pend.length) throw new ReglaNegocio(`Hay ${pend.length} gasto(s) con posible duplicación sin revisar`, 'DUPLICACION_PENDIENTE');
      const sinReal = gastos.filter((g) => g.estado === 'ESTIMADO' || g.estado === 'CONFIRMADO');
      if (sinReal.length) {
        throw new ReglaNegocio(`Registre el importe real o marque como no ejecutados ${sinReal.length} gasto(s): ${sinReal.slice(0, 5).map((g) => g.descripcion).join(', ')}`, 'GASTOS_SIN_REAL');
      }
      const comparacion = await this.comparacionDe(tx, idProyecto, gastos);
      const totales = JSON.parse(JSON.stringify(comparacion)) as Prisma.InputJsonValue;
      await tx.indirectosCierre.upsert({
        where: { idProyecto },
        create: { idProyecto, estado: 'CERRADO', totales, cerradoPor: idUsuario, fechaCierre: new Date() },
        update: { estado: 'CERRADO', totales, cerradoPor: idUsuario, fechaCierre: new Date() },
      });
      await this.audit.registrar(tx, { entidad: 'INDIRECTOS_CIERRE', idRegistro: idProyecto, idProyecto, accion: 'CERRAR', despues: { totales: comparacion.totales } });
      return { estado: 'CERRADO', comparacion };
    });
  }

  async reabrir(idProyecto: number, motivo: string, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      const c = await this.cierre(tx, idProyecto);
      if (c?.estado !== 'CERRADO') throw new ReglaNegocio('Los gastos indirectos no están cerrados', 'NO_CERRADO');
      await tx.indirectosCierre.update({ where: { idProyecto }, data: { estado: 'ABIERTO', reabiertoPor: idUsuario, fechaReapertura: new Date(), motivoReapertura: motivo } });
      // El cierre anterior (totales congelados) queda en la auditoría
      await this.audit.registrar(tx, { entidad: 'INDIRECTOS_CIERRE', idRegistro: idProyecto, idProyecto, accion: 'REABRIR', antes: { estado: 'CERRADO', totales: c.totales, fechaCierre: c.fechaCierre }, despues: { estado: 'ABIERTO', motivo } });
      return { estado: 'ABIERTO' };
    });
  }

  // ================================================================== comparación (§8)
  async comparacion(idProyecto: number) {
    await this.proyecto(this.prisma, idProyecto);
    const c = await this.cierre(this.prisma, idProyecto);
    if (c?.estado === 'CERRADO' && c.totales) return { ...(c.totales as object), congelado: true, fechaCierre: c.fechaCierre };
    const gastos = await this.prisma.gastoIndirecto.findMany({ where: { idProyecto }, include: INCLUDE_GASTO });
    return { ...(await this.comparacionDe(this.prisma, idProyecto, gastos)), congelado: false };
  }

  private async comparacionDe(tx: Tx | PrismaService, idProyecto: number, gastos: GastoCompleto[]) {
    const ser = gastos.map((g) => this.serializar(g, false));
    const tot = totalizarIndirectos(ser.map((g) => ({ area: g.categoria.area, estado: g.estado, cobertura: g.categoria.cobertura, estimado: g.estimado.importeGs, real: g.real?.importeGs ?? null })));
    const conDesv = tot.areas.filter((a) => a.desviacion.absoluta !== null);
    const mayor = conDesv.length ? conDesv.reduce((m, a) => (D(a.desviacion.absoluta).abs().gt(D(m.desviacion.absoluta).abs()) ? a : m)) : null;
    // Recursos con mayor consumo de horas (reales si existen; si no, estimadas)
    const horas = new Map<string, { recurso: string; estimadas: Dec; reales: Dec }>();
    for (const g of ser.filter((x) => x.estado !== 'CANCELADO')) {
      for (const h of g.horas) {
        const k = h.recurso.nombre;
        const x = horas.get(k) ?? { recurso: k, estimadas: new Decimal(0), reales: new Decimal(0) };
        x.estimadas = x.estimadas.add(h.horasEstimadas);
        x.reales = x.reales.add(h.horasReales ?? 0);
        horas.set(k, x);
      }
    }
    const recursos = [...horas.values()]
      .sort((a, b) => b.reales.cmp(a.reales) || b.estimadas.cmp(a.estimadas))
      .slice(0, 5)
      .map((x) => ({ recurso: x.recurso, horasEstimadas: x.estimadas.toFixed(2), horasReales: x.reales.toFixed(2) }));
    const fila = (g: (typeof ser)[number]) => ({ id: g.id, descripcion: g.descripcion, categoria: g.categoria.nombre, estimado: g.estimado.importeGs, real: g.real?.importeGs ?? null, justificacion: g.justificacion });
    // Participación en el costo total y efecto en la utilidad (referencia: análisis aprobado más reciente; si no, el último calculado)
    const selAn = { id: true, codigoAnalisis: true, version: true, estado: true, moneda: true, tipoCambio: true, resultado: { select: { detalle: true, utilidadAntesImpuestos: true, utilidadDespuesImpuestos: true } }, configuracion: { select: { rentaAplica: true, tasaRenta: true } } } satisfies Prisma.AnalisisFinancieroSelect;
    const an =
      (await tx.analisisFinanciero.findFirst({ where: { idProyecto, estado: 'APROBADO', resultado: { isNot: null } }, orderBy: { fechaActualizacion: 'desc' }, select: selAn })) ??
      (await tx.analisisFinanciero.findFirst({ where: { idProyecto, estado: 'BORRADOR', resultado: { isNot: null } }, orderBy: { fechaActualizacion: 'desc' }, select: selAn }));
    let efecto: Record<string, unknown> | null = null;
    if (an?.resultado) {
      const det = an.resultado.detalle as { resultado?: { resumen?: { costoTotal?: string }; costos?: { gastosIndirectos?: string } } };
      const aGs = (v: string | Prisma.Decimal | undefined) => (v === undefined ? null : an.moneda === MONEDA_TOTAL ? r4(v.toString()) : convertirIndirecto(v.toString(), an.moneda, MONEDA_TOTAL, an.tipoCambio.toString()));
      const costoTotal = aGs(det.resultado?.resumen?.costoTotal);
      const indAnalisis = aGs(det.resultado?.costos?.gastosIndirectos ?? '0');
      const desv = tot.desviacion.absoluta ? D(tot.desviacion.absoluta) : new Decimal(0);
      const tasa = an.configuracion?.rentaAplica ? D(an.configuracion.tasaRenta) : new Decimal(0);
      const uai = aGs(an.resultado.utilidadAntesImpuestos)!;
      const un = aGs(an.resultado.utilidadDespuesImpuestos)!;
      const costoReal = costoTotal === null ? null : D(costoTotal).add(desv);
      efecto = {
        analisis: { id: an.id, codigo: `${an.codigoAnalisis} v${an.version}`, estado: an.estado },
        gastosIndirectosDelAnalisis: indAnalisis,
        costoTotalProyectado: costoTotal,
        participacionEstimada: costoTotal && !D(costoTotal).isZero() ? r4(D(tot.estimado).div(costoTotal).mul(100)) : null,
        participacionReal: costoReal && !costoReal.isZero() && tot.conReal ? r4(D(tot.real).div(costoReal).mul(100)) : null,
        utilidadAntesImpuestosProyectada: uai,
        utilidadAntesImpuestosFinal: r4(D(uai).sub(desv)),
        utilidadNetaProyectada: un,
        // Aproximación: la desviación modifica la base imponible a la tasa de renta del análisis
        utilidadNetaFinal: r4(D(un).sub(desv.mul(new Decimal(1).sub(tasa.div(100))))),
        diferenciaUtilidad: r4(desv.neg()),
        diferenciaUtilidadNeta: r4(desv.neg().mul(new Decimal(1).sub(tasa.div(100)))),
      };
    }
    return {
      moneda: MONEDA_TOTAL,
      totales: tot,
      indicadores: {
        porcentajeDesviacion: tot.desviacion.porcentaje,
        categoriaMayorDesviacion: mayor && !D(mayor.desviacion.absoluta).isZero() ? { area: mayor.area, nombre: etiquetaIndirecto(mayor.area), desviacion: mayor.desviacion } : null,
        recursosMayorConsumo: recursos,
        noPrevistos: ser.filter((g) => g.origen === 'NO_PREVISTO').map(fila),
        noEjecutados: ser.filter((g) => g.estado === 'NO_EJECUTADO').map(fila),
      },
      efectoEnResultado: efecto,
      gastos: ser.filter((g) => g.estado !== 'CANCELADO').map((g) => ({ ...fila(g), area: g.categoria.area, origen: g.origen, estado: g.estado, desviacion: g.desviacion })),
    };
  }

  // ================================================================== consolidado
  /**
   * Consolidado de todos los proyectos visibles, en guaraníes: por categoría, departamento (costo de horas), tipo de
   * proyecto (tipo de venta) y período (mes del gasto real o, si no hay, de la estimación).
   */
  async consolidado(idsVisibles: number[] | null, f: { desde?: string; hasta?: string; idCategoria?: number; idDepartamento?: number; idTipoVenta?: number }) {
    const where: Prisma.GastoIndirectoWhereInput = {
      estado: { not: 'CANCELADO' },
      ...(idsVisibles ? { idProyecto: { in: idsVisibles } } : {}),
      ...(f.idCategoria ? { idCategoria: f.idCategoria } : {}),
      ...(f.idTipoVenta ? { proyecto: { venta: { idTipoVenta: f.idTipoVenta } } } : {}),
      ...(f.idDepartamento ? { horas: { some: { recurso: { idDepartamento: f.idDepartamento } } } } : {}),
    };
    const gastos = await this.prisma.gastoIndirecto.findMany({
      where,
      include: {
        ...INCLUDE_GASTO,
        proyecto: { select: { id: true, codigoProyecto: true, nombre: true, venta: { select: { tipoVenta: { select: { id: true, nombre: true } } } } } },
        horas: { include: { recurso: { select: { id: true, nombre: true, puesto: true, idComponente: true, idDepartamento: true, departamento: { select: { nombre: true } } } } } },
      },
    });
    const periodo = (g: (typeof gastos)[number]) => (g.realFecha ?? g.fechaCreacion).toISOString().slice(0, 7);
    const enRango = gastos.filter((g) => (!f.desde || periodo(g) >= f.desde.slice(0, 7)) && (!f.hasta || periodo(g) <= f.hasta.slice(0, 7)));
    type Acum = { clave: string; estimado: Dec; real: Dec; conReal: boolean };
    const grupos: Record<'categoria' | 'tipoProyecto' | 'periodo' | 'proyecto' | 'departamento', Map<string, Acum>> = {
      categoria: new Map(),
      tipoProyecto: new Map(),
      periodo: new Map(),
      proyecto: new Map(),
      departamento: new Map(),
    };
    const sumar = (m: Map<string, Acum>, clave: string, e: string | null, r: string | null) => {
      const a = m.get(clave) ?? { clave, estimado: new Decimal(0), real: new Decimal(0), conReal: false };
      a.estimado = a.estimado.add(e ?? 0);
      if (r !== null) {
        a.real = a.real.add(r);
        a.conReal = true;
      }
      m.set(clave, a);
    };
    const sinTc: number[] = [];
    for (const g of enRango) {
      if (g.categoria.cobertura !== 'NINGUNA') continue;
      const e = g.origen === 'NO_PREVISTO' ? '0' : this.enGs(g.estImporte, g.moneda, g.estTipoCambio);
      const r = this.enGs(g.realImporte, g.moneda, g.realTipoCambio ?? g.estTipoCambio);
      if (e === null) sinTc.push(g.id);
      sumar(grupos.categoria, g.categoria.nombre, e, r);
      sumar(grupos.tipoProyecto, g.proyecto.venta?.tipoVenta.nombre ?? 'Sin venta', e, r);
      sumar(grupos.periodo, periodo(g), e, r);
      sumar(grupos.proyecto, `${g.proyecto.codigoProyecto} · ${g.proyecto.nombre}`, e, r);
      // Departamento: costo de las horas de sus recursos (estimadas y reales)
      for (const h of g.horas) {
        const tc = g.estTipoCambio;
        const he = this.enGs(r4(D(h.horasEstimadas).mul(h.costoHoraEstimado.toString())), g.moneda, tc);
        const hr = h.horasReales !== null ? this.enGs(r4(D(h.horasReales).mul((h.costoHoraReal ?? h.costoHoraEstimado).toString())), g.moneda, g.realTipoCambio ?? tc) : null;
        if (f.idDepartamento && h.recurso.idDepartamento !== f.idDepartamento) continue;
        sumar(grupos.departamento, h.recurso.departamento?.nombre ?? 'Sin departamento', g.origen === 'NO_PREVISTO' ? '0' : he, hr);
      }
    }
    const lista = (m: Map<string, Acum>) =>
      [...m.values()]
        .sort((a, b) => a.clave.localeCompare(b.clave))
        .map((a) => ({ clave: a.clave, estimado: r4(a.estimado), real: a.conReal ? r4(a.real) : null, desviacion: desviacion(r4(a.estimado), a.conReal ? r4(a.real) : null) }));
    return {
      moneda: MONEDA_TOTAL,
      filtros: f,
      gastos: enRango.length,
      porCategoria: lista(grupos.categoria),
      porDepartamento: lista(grupos.departamento),
      porTipoProyecto: lista(grupos.tipoProyecto),
      porPeriodo: lista(grupos.periodo),
      porProyecto: lista(grupos.proyecto),
      advertencias: sinTc.length ? [`${sinTc.length} gasto(s) en USD sin tipo de cambio no se incluyen en los totales en guaraníes.`] : [],
    };
  }

  // ================================================================== bloqueo
  private async bloquearProyecto(tx: Tx, idProyecto: number) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('indirectos-proyecto:' || ${idProyecto}::text))`;
  }

  private async bloquearGasto(tx: Tx, idGasto: number, version?: number) {
    await tx.$queryRaw`SELECT id_gasto FROM gasto_indirecto WHERE id_gasto = ${idGasto} FOR UPDATE`;
    const g = await tx.gastoIndirecto.findUnique({ where: { id: idGasto } });
    if (!g) throw new NoEncontrado('Gasto indirecto', idGasto);
    if (version !== undefined && version !== g.version) throw new Conflicto('El gasto fue modificado por otro usuario; recargue los datos', 'VERSION_DESACTUALIZADA');
    return g;
  }
}

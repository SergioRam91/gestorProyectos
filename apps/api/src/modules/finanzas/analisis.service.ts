import { Injectable } from '@nestjs/common';
import { ConfiguracionFinanciera, Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import {
  aGuaranies,
  type BasesRiesgo,
  calcularAnalisis,
  calcularImprevistos,
  compararEscenarios,
  GRUPO_DE_RUBRO,
  type ResultadoImprevistos,
  type RubroCosto,
  configuracionFinancieraSchema,
  type EntradaAnalisis,
  ErrorFinanciero,
  type ModoAnalisis,
  type ParametrosFinancieros,
  type ResultadoCompleto,
  type TipoEscenario,
} from '@erp/shared';
import { contexto } from '../../common/contexto';
import { Conflicto, NoEncontrado, ReglaNegocio } from '../../common/errores';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ProyectosService } from '../core/proyectos.service';
import { GastosIndirectosService } from '../indirectos/gastos-indirectos.service';
import { ConfiguracionService, datosConfiguracion } from './configuracion.service';

const INCLUDE_ANALISIS = {
  configuracion: true,
  polizas: { orderBy: [{ orden: 'asc' }, { id: 'asc' }], include: { tipoPoliza: { select: { codigo: true, nombre: true } } } },
  conceptos: { orderBy: [{ orden: 'asc' }, { id: 'asc' }] },
  administraciones: { orderBy: { tipoAdministracion: 'asc' } },
  resultado: true,
  resultadoFiscal: true,
  riesgos: { orderBy: [{ orden: 'asc' }, { id: 'asc' }] },
  planilla: {
    select: {
      id: true,
      codigoPlanilla: true,
      nombre: true,
      version: true,
      estado: true,
      modeloCalculo: true,
      tipoCambio: true,
      fechaTipoCambio: true,
      fuenteTipoCambio: true,
      monedaConsolidacion: true,
      costoEjecucion: true,
      costoGrupoComponentes: true,
      costoGrupoServicios: true,
      costoGrupoOtros: true,
      baseImponible: true,
      ivaIncluido: true,
      creditoFiscal: true,
      ivaNoRecuperable: true,
      costoEconomico: true,
      costoConfirmado: true,
      costoEstimado: true,
      lineasSinCredito: true,
      costoEjecucionLocal: true,
      costoGrupoComponentesLocal: true,
      costoGrupoServiciosLocal: true,
      costoGrupoOtrosLocal: true,
      ivaIncluidoLocal: true,
      creditoFiscalLocal: true,
      costoConfirmadoLocal: true,
      costoEstimadoLocal: true,
    },
  },
  proyecto: { select: { id: true, codigoProyecto: true, nombre: true, empresa: { select: { razonSocial: true } } } },
  creador: { select: { id: true, nombre: true, apellido: true } },
  aprobador: { select: { id: true, nombre: true, apellido: true } },
} satisfies Prisma.AnalisisFinancieroInclude;

type AnalisisCompleto = Prisma.AnalisisFinancieroGetPayload<{ include: typeof INCLUDE_ANALISIS }>;
type Datos = Record<string, unknown>;
const hoy = () => new Date().toISOString().slice(0, 10);
const str = (d: Prisma.Decimal | null | undefined) => (d === null || d === undefined ? null : d.toString());
const r4 = (v: Decimal.Value) => new Decimal(v).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);

/** Convierte la configuración persistida en los parámetros del motor. */
export function parametrosDe(c: ConfiguracionFinanciera): ParametrosFinancieros {
  return {
    tasaIva: c.tasaIva.toString(),
    adminInterno: { activo: c.adminInternoActivo, porcentaje: c.porcentajeAdminInterno.toString() },
    adminExterno: { activo: c.adminExternoActivo, porcentaje: c.porcentajeAdminExterno.toString() },
    credito: {
      tratamiento: c.tratamientoCredito,
      porcentajeUniforme: str(c.porcentajeCreditoUniforme),
      excepciones: Array.isArray(c.excepcionesCredito) ? (c.excepcionesCredito as { rubro: RubroCosto; porcentaje: string }[]) : [],
    },
    retencionIva: { aplica: c.retencionIvaAplica, porcentaje: c.porcentajeRetencionIva.toString(), base: c.baseRetencionIva, montoBase: str(c.montoBaseRetencionIva) },
    renta: { aplica: c.rentaAplica, tasa: c.tasaRenta.toString(), base: c.baseRenta, montoBase: str(c.montoBaseRenta), ajusteFiscal: c.ajusteFiscalRenta.toString(), deducciones: c.deduccionesRenta.toString() },
    retencionRenta: { aplica: c.retencionRentaAplica, porcentaje: c.porcentajeRetencionRenta.toString(), base: c.baseRetencionRenta, montoBase: str(c.montoBaseRetencionRenta) },
    retencionDncp: {
      aplica: c.retencionDncpAplica,
      porcentaje: c.porcentajeRetencionDncp.toString(),
      base: c.baseRetencionDncp,
      montoBase: str(c.montoBaseRetencionDncp),
      tratamiento: c.tratamientoDncp,
    },
    utilidad: { criterio: c.criterioUtilidad, porcentaje: str(c.porcentajeUtilidadDeseada), absoluta: str(c.utilidadAbsolutaDeseada) },
    escenarioPrecio: c.escenarioPrecio,
  };
}

/** Datos de las líneas de la planilla que el análisis necesita además de los totales (en la moneda del análisis). */
interface DatosLineas {
  ivaPorRubro: { rubro: RubroCosto; iva: string }[];
  bases: BasesRiesgo;
  /** Gastos indirectos estimados del proyecto (módulo de indirectos), en la moneda del análisis. */
  indirectos: Awaited<ReturnType<GastosIndirectosService['paraAnalisis']>>;
}

/** Errores del motor que dejan el análisis guardado pero sin resultado (el usuario debe ajustar parámetros). */
const ERRORES_DE_ESCENARIO = new Set(['ESCENARIO_IMPOSIBLE', 'SIN_CONVERGENCIA']);

@Injectable()
export class AnalisisService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly proyectos: ProyectosService,
    private readonly configuracion: ConfiguracionService,
    private readonly indirectos: GastosIndirectosService,
  ) {}

  // ------------------------------------------------------------------ consultas
  async listar(idUsuario: number, f: { idProyecto?: number; estado?: string }) {
    const lista = await this.prisma.analisisFinanciero.findMany({
      where: {
        proyecto: await this.proyectos.filtroVisibilidad(idUsuario),
        idProyecto: f.idProyecto,
        estado: f.estado as Prisma.AnalisisFinancieroWhereInput['estado'],
      },
      orderBy: [{ idProyecto: 'desc' }, { codigoAnalisis: 'asc' }, { version: 'desc' }],
      include: {
        proyecto: { select: { id: true, codigoProyecto: true, nombre: true } },
        planilla: { select: { id: true, idProyecto: true, codigoPlanilla: true, version: true, estado: true } },
        resultado: { select: { flujoCaja: true, costoPolizas: true, costoEconomico: true } },
      },
      take: 500,
    });
    // Última versión de cada serie de planillas (para marcar escenarios ligados a costos anteriores)
    const series = await this.prisma.planillaCosto.groupBy({
      by: ['idProyecto', 'codigoPlanilla'],
      where: { idProyecto: { in: [...new Set(lista.map((a) => a.idProyecto))] }, estado: { not: 'ANULADA' } },
      _max: { version: true },
    });
    const ultima = new Map(series.map((x) => [`${x.idProyecto}:${x.codigoPlanilla}`, x._max.version ?? 0]));
    return lista.map((a) => ({
      ...a,
      costosVersionAnterior:
        a.planilla.estado === 'REEMPLAZADA' || a.planilla.estado === 'ANULADA' || (ultima.get(`${a.planilla.idProyecto}:${a.planilla.codigoPlanilla}`) ?? 0) > a.planilla.version,
    }));
  }

  async obtener(id: number) {
    const a = await this.prisma.analisisFinanciero.findUnique({ where: { id }, include: INCLUDE_ANALISIS });
    if (!a) throw new NoEncontrado('Análisis financiero', id);
    const versiones = await this.prisma.analisisFinanciero.findMany({
      where: { idProyecto: a.idProyecto, codigoAnalisis: a.codigoAnalisis },
      select: { id: true, version: true, estado: true, fechaCreacion: true },
      orderBy: { version: 'desc' },
    });
    const planillas = await this.prisma.planillaCosto.findMany({
      where: { idProyecto: a.idProyecto, estado: { not: 'ANULADA' } },
      select: { id: true, codigoPlanilla: true, version: true, nombre: true, estado: true, costoEjecucion: true },
      orderBy: [{ codigoPlanilla: 'asc' }, { version: 'desc' }],
    });
    const costosDesactualizados = this.costosDesactualizados(a);
    const indirectosDesactualizados = await this.indirectosDesactualizados(a);
    const vinculo = this.vinculoPlanilla(a, planillas, costosDesactualizados);
    if (indirectosDesactualizados) {
      vinculo.motivos.push('Los gastos indirectos estimados del proyecto cambiaron desde el último cálculo');
      vinculo.estado = 'DESACTUALIZADO';
    }
    return {
      ...a,
      versiones,
      planillasDisponibles: planillas,
      costosDesactualizados,
      indirectosDesactualizados,
      calidadCosto: this.calidadCosto(a),
      vinculoPlanilla: vinculo,
    };
  }

  /**
   * Costo consolidado según su calidad (en la moneda del análisis): confirmado (alternativas con
   * todos sus conceptos confirmados), estimado (estimación porcentual o conceptos estimados) y
   * pendiente (líneas sin alternativa o migradas sin revisar). pendiente = ejecución − confirmado − estimado.
   */
  private calidadCosto(a: AnalisisCompleto) {
    const local = a.moneda !== 'USD' && a.planilla.costoEjecucionLocal !== null;
    const tc = new Decimal(a.planilla.tipoCambio.toString());
    const conv = (usd: Decimal.Value) => (a.moneda === 'USD' || local ? r4(usd) : r4(aGuaranies(new Decimal(usd).toString(), tc.toString())));
    const total = new Decimal((local ? a.planilla.costoEjecucionLocal! : a.planilla.costoEjecucion).toString());
    const conf = new Decimal((local ? a.planilla.costoConfirmadoLocal ?? 0 : a.planilla.costoConfirmado).toString());
    const est = new Decimal((local ? a.planilla.costoEstimadoLocal ?? 0 : a.planilla.costoEstimado).toString());
    const pend = Decimal.max(0, total.sub(conf).sub(est));
    const pct = (v: Decimal) => (total.isZero() ? '0.00' : v.div(total).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
    const grupo = (usd: Prisma.Decimal, loc: Prisma.Decimal | null) => (local ? r4((loc ?? 0).toString()) : conv(usd.toString()));
    return {
      bienes: grupo(a.planilla.costoGrupoComponentes, a.planilla.costoGrupoComponentesLocal),
      servicios: grupo(a.planilla.costoGrupoServicios, a.planilla.costoGrupoServiciosLocal),
      otros: grupo(a.planilla.costoGrupoOtros, a.planilla.costoGrupoOtrosLocal),
      costoBruto: conv(total),
      creditoFiscal: local ? r4((a.planilla.creditoFiscalLocal ?? 0).toString()) : conv(a.planilla.creditoFiscal.toString()),
      costoEconomico: local ? r4(total.sub((a.planilla.creditoFiscalLocal ?? 0).toString())) : conv(a.planilla.costoEconomico.toString()),
      confirmado: conv(conf),
      estimado: conv(est),
      pendiente: conv(pend),
      porcentajeConfirmado: pct(conf),
      porcentajeEstimado: pct(est),
      porcentajePendiente: pct(pend),
    };
  }

  /**
   * Vínculo del escenario con la versión de costos: VIGENTE o DESACTUALIZADO (con motivos). Un
   * escenario desactualizado conserva sus resultados; se proyecta uno nuevo con la versión vigente.
   */
  private vinculoPlanilla(
    a: AnalisisCompleto,
    planillas: { id: number; codigoPlanilla: string; version: number; estado: string }[],
    costosDesactualizados: boolean,
  ) {
    const serie = planillas.filter((p) => p.codigoPlanilla === a.planilla.codigoPlanilla);
    const vigente = serie.find((p) => p.estado === 'APROBADA') ?? serie[0] ?? null; // serie viene ordenada por versión desc
    const motivos: string[] = [];
    if (a.planilla.estado === 'REEMPLAZADA') motivos.push(`La planilla ${a.planilla.codigoPlanilla} v${a.planilla.version} fue reemplazada`);
    if (a.planilla.estado === 'ANULADA') motivos.push(`La planilla ${a.planilla.codigoPlanilla} v${a.planilla.version} fue anulada`);
    const posterior = serie.find((p) => p.version > a.planilla.version);
    if (posterior) motivos.push(`Existe una versión posterior de los costos: ${posterior.codigoPlanilla} v${posterior.version} (${posterior.estado})`);
    if (costosDesactualizados && a.estado === 'BORRADOR') motivos.push('Los costos de la planilla cambiaron desde el último cálculo');
    return {
      estado: motivos.length ? ('DESACTUALIZADO' as const) : ('VIGENTE' as const),
      motivos,
      planilla: { id: a.planilla.id, codigo: a.planilla.codigoPlanilla, version: a.planilla.version, estado: a.planilla.estado },
      planillaVigente: vigente && vigente.id !== a.planilla.id ? { id: vigente.id, codigo: vigente.codigoPlanilla, version: vigente.version, estado: vigente.estado } : null,
    };
  }

  /**
   * Nueva proyección con la versión vigente de los costos: crea un escenario nuevo (serie nueva) con
   * la misma configuración, pólizas y conceptos. El escenario original NO se modifica.
   */
  async proyectarConVersionVigente(id: number, idUsuario: number) {
    const a = await this.obtener(id);
    const v = a.vinculoPlanilla.planillaVigente;
    if (!v) throw new ReglaNegocio('El escenario ya usa la versión vigente de los costos', 'SIN_VERSION_POSTERIOR');
    const nuevo = await this.duplicar(id, { nombreEscenario: `${a.nombreEscenario} · ${v.codigo} v${v.version}`, idPlanilla: v.id }, idUsuario);
    await this.prisma.tx((tx) =>
      this.audit.registrar(tx, {
        entidad: 'ANALISIS_FINANCIERO',
        idRegistro: id,
        idProyecto: a.idProyecto,
        accion: 'PROYECTADO_CON_VERSION_VIGENTE',
        antes: { planilla: `${a.planilla.codigoPlanilla} v${a.planilla.version}` },
        despues: { idAnalisisNuevo: nuevo.id, planilla: `${v.codigo} v${v.version}` },
      }),
    );
    return nuevo;
  }

  /**
   * ¿Cambiaron los gastos indirectos estimados desde el último cálculo? Solo en borrador: un análisis aprobado conserva
   * el snapshot de los indirectos que usó.
   */
  private async indirectosDesactualizados(a: AnalisisCompleto) {
    if (a.estado !== 'BORRADOR' || !a.resultado) return false;
    const det = a.resultado.detalle as { entrada?: { costos?: { indirectos?: { importe?: string; pctPrecioNeto?: string | null; ivaIncluido?: string } } } };
    const previo = det.entrada?.costos?.indirectos;
    const actual = (await this.indirectos.paraAnalisis(this.prisma, a.idProyecto, a.moneda, a.planilla.tipoCambio.toString(), this.costosEnMoneda(a).costoBruto)).indirectos;
    const firma = (x?: { importe?: string; pctPrecioNeto?: string | null; ivaIncluido?: string }) => (x ? `${r4(x.importe ?? 0)}|${x.pctPrecioNeto ?? ''}|${r4(x.ivaIncluido ?? 0)}` : '');
    return firma(previo) !== firma(actual);
  }

  /** ¿La planilla de referencia cambió desde el último cálculo? (solo informativo en borrador) */
  private costosDesactualizados(a: AnalisisCompleto) {
    if (!a.resultado) return false;
    const c = this.costosEnMoneda(a);
    // El IVA contenido persistido incluye el de los gastos indirectos: la planilla solo aporta el de los costos directos
    const ivaDirecto = new Decimal(a.resultado.ivaIncluidoCostos.toString()).sub(a.resultado.ivaIndirectos.toString());
    return c.costoBruto !== r4(a.resultado.costoProyecto.toString()) || c.ivaIncluido !== r4(ivaDirecto);
  }

  /**
   * Costos de la planilla en la moneda del análisis. Regla de consistencia: en guaraníes se usan los totales
   * consolidados línea por línea de la planilla (los mismos que muestra la planilla); en planillas anteriores a la
   * consolidación por línea, o con un TC simulado, se convierte el total USD con el TC de la planilla.
   */
  private costosEnMoneda(a: Pick<AnalisisCompleto, 'planilla' | 'moneda'>, tcSimulado?: string) {
    const tc = tcSimulado ?? a.planilla.tipoCambio.toString();
    const local = a.moneda !== 'USD' && !tcSimulado && a.planilla.costoEjecucionLocal !== null;
    const conv = (usd: Prisma.Decimal, loc: Prisma.Decimal | null) =>
      a.moneda === 'USD' ? r4(usd.toString()) : local ? r4((loc ?? 0).toString()) : r4(aGuaranies(usd.toString(), tc));
    return {
      costoBruto: conv(a.planilla.costoEjecucion, a.planilla.costoEjecucionLocal),
      ivaIncluido: conv(a.planilla.ivaIncluido, a.planilla.ivaIncluidoLocal),
      creditoSegunComponentes: conv(a.planilla.creditoFiscal, a.planilla.creditoFiscalLocal),
      lineasSinCreditoConfigurado: a.planilla.lineasSinCredito,
    };
  }

  /**
   * IVA contenido por rubro y bases afectables por los riesgos, a partir de las líneas de los ítems ACTIVOS de la
   * planilla (las mismas que suma la planilla). Bienes / servicios / otros siguen la agrupación del costeo.
   */
  private async datosLineas(tx: Tx | PrismaService, a: Pick<AnalisisCompleto, 'planilla' | 'moneda' | 'idProyecto'>, tcSimulado?: string): Promise<DatosLineas> {
    const tc = tcSimulado ?? a.planilla.tipoCambio.toString();
    const local = a.moneda !== 'USD' && !tcSimulado && a.planilla.costoEjecucionLocal !== null;
    const enMoneda = (usd: Prisma.Decimal | null, loc: Prisma.Decimal | null) =>
      new Decimal(a.moneda === 'USD' ? (usd ?? 0).toString() : local ? (loc ?? 0).toString() : aGuaranies((usd ?? 0).toString(), tc));
    const items = await tx.costoItem.findMany({
      where: { idPlanilla: a.planilla.id, estado: 'ACTIVO' },
      select: { codigoItem: true, componentes: { select: { costoTotal: true, costoTotalLocal: true, ivaIncluido: true, ivaIncluidoLocal: true, rubroCosto: true, modalidadSnapshot: true } } },
    });
    const iva = new Map<RubroCosto, Decimal>();
    const grupo = { COMPONENTES: new Decimal(0), SERVICIOS: new Decimal(0), OTROS: new Decimal(0) };
    let importados = new Decimal(0);
    let total = new Decimal(0);
    const porItem: Record<string, string> = {};
    for (const i of items) {
      let sub = new Decimal(0);
      for (const c of i.componentes) {
        const costo = enMoneda(c.costoTotal, c.costoTotalLocal);
        const rubro = (c.rubroCosto ?? 'BIEN') as RubroCosto;
        sub = sub.add(costo);
        grupo[GRUPO_DE_RUBRO[rubro]] = grupo[GRUPO_DE_RUBRO[rubro]].add(costo);
        if (c.modalidadSnapshot === 'IMPORTACION_DIRECTA') importados = importados.add(costo);
        if (c.ivaIncluido !== null || c.ivaIncluidoLocal !== null) iva.set(rubro, (iva.get(rubro) ?? new Decimal(0)).add(enMoneda(c.ivaIncluido, c.ivaIncluidoLocal)));
      }
      porItem[i.codigoItem] = r4(sub);
      total = total.add(sub);
    }
    const costoDirecto = this.costosEnMoneda(a, tcSimulado).costoBruto;
    let indirectos: DatosLineas['indirectos'];
    try {
      indirectos = await this.indirectos.paraAnalisis(tx, a.idProyecto, a.moneda, tc, costoDirecto);
    } catch (err) {
      if (err instanceof Error && 'codigo' in err) throw new ReglaNegocio(`Gastos indirectos: ${err.message}`, String((err as { codigo: string }).codigo));
      throw err;
    }
    return {
      indirectos,
      ivaPorRubro: [...iva.entries()].map(([rubro, v]) => ({ rubro, iva: r4(v) })),
      bases: {
        COSTO_DIRECTO: this.costosEnMoneda(a, tcSimulado).costoBruto,
        BIENES: r4(grupo.COMPONENTES),
        SERVICIOS: r4(grupo.SERVICIOS),
        OTROS_COSTOS: r4(grupo.OTROS),
        IMPORTADOS: r4(importados),
        items: porItem,
      },
    };
  }

  /** Reserva de imprevistos del análisis (método de la configuración; matriz con los riesgos del análisis). */
  private imprevistos(a: Pick<AnalisisCompleto, 'planilla' | 'moneda' | 'riesgos'>, conf: ConfiguracionFinanciera, d: DatosLineas, tcSimulado?: string): ResultadoImprevistos {
    try {
      return calcularImprevistos({
        metodo: conf.metodoImprevistos,
        porcentaje: str(conf.porcentajeImprevistos),
        moneda: a.moneda,
        tipoCambio: tcSimulado ?? a.planilla.tipoCambio.toString(),
        bases: d.bases,
        riesgos: a.riesgos.map((r) => ({
          nombre: r.nombre,
          probabilidad: r.probabilidad.toString(),
          tipoImpacto: r.tipoImpacto,
          importeImpacto: str(r.importeImpacto),
          monedaImpacto: r.monedaImpacto,
          porcentajeImpacto: str(r.porcentajeImpacto),
          baseAfectada: r.baseAfectada,
          codigoItem: r.codigoItem,
          estado: r.estado,
        })),
        reservaAjustada: str(conf.reservaAjustada),
      });
    } catch (err) {
      if (err instanceof ErrorFinanciero) throw new ReglaNegocio(err.message, err.codigo);
      throw err;
    }
  }

  // ------------------------------------------------------------------ motor
  private entrada(a: AnalisisCompleto, conf: ConfiguracionFinanciera, d: DatosLineas, imp: ResultadoImprevistos, tcSimulado?: string): EntradaAnalisis {
    const tc = tcSimulado ?? a.planilla.tipoCambio.toString();
    return {
      moneda: a.moneda,
      fechaReferencia: hoy(),
      costos: { ...this.costosEnMoneda(a, tcSimulado), ivaPorRubro: d.ivaPorRubro, reservaImprevistos: imp.reserva, metodoImprevistos: imp.metodo, indirectos: d.indirectos.indirectos },
      parametros: parametrosDe(conf),
      polizas: a.polizas.map((p) => ({
        nombre: p.nombre,
        modalidad: p.modalidadCalculo,
        activa: p.activa,
        porcentajeBaseAsegurada: str(p.porcentajeBaseAsegurada),
        tarifa: str(p.tarifaAseguradora),
        montoAsegurado: str(p.montoAsegurado),
        monedaCobertura: p.monedaCobertura,
        importe: str(p.costoCotizado),
        monedaImporte: p.monedaCotizacion,
        tipoCambio: str(p.tipoCambio) ?? tc,
        vigenciaHasta: p.vigenciaHasta ? p.vigenciaHasta.toISOString().slice(0, 10) : null,
        observaciones: p.observaciones,
      })),
      conceptos: a.conceptos.map((c) => ({ nombre: c.nombre, modalidad: c.modalidad, clasificacion: c.clasificacion, valor: c.valor.toString(), activo: c.activo })),
    };
  }

  private ejecutar(e: EntradaAnalisis, modo: ModoAnalisis, presupuesto: string | null, incluyeIva: boolean, d?: DatosLineas): ResultadoCompleto {
    const r = calcularAnalisis(e, { modo, presupuesto, presupuestoIncluyeIva: incluyeIva });
    if (d) r.advertencias.push(...this.advertenciasIndirectos(e, d));
    return r;
  }

  /** Controles de duplicación entre los gastos indirectos y los demás cargos del análisis (§7.2 y §9). */
  private advertenciasIndirectos(e: EntradaAnalisis, d: DatosLineas) {
    const ind = d.indirectos;
    if (!ind.indirectos) return [];
    const adv = [...ind.advertencias];
    const incluidos = ind.detalle.filter((x) => !x.excluido);
    const areas = new Set(incluidos.map((x) => x.area));
    if (e.parametros.adminInterno.activo && Number(e.parametros.adminInterno.porcentaje) > 0 && (areas.has('ADMINISTRACION') || areas.has('ESTRUCTURA'))) {
      adv.push('La administración interna (% del precio bruto) está activa y el proyecto tiene gastos indirectos de administración o estructura: verifique que el porcentaje no los cubra ya. Si los cubre, marque la categoría como cubierta por la administración para excluirla.');
    }
    if ((e.conceptos ?? []).some((c) => c.activo !== false && c.clasificacion === 'COSTO_DEFINITIVO') && incluidos.length) {
      adv.push('El análisis tiene gastos definitivos adicionales y además gastos indirectos del proyecto: verifique que ningún gasto figure en ambos.');
    }
    return adv;
  }

  /** Recalcula y persiste el análisis (dentro de la transacción). Devuelve el error de escenario si lo hay. */
  private async calcularYGuardar(tx: Tx, id: number) {
    const a = await tx.analisisFinanciero.findUniqueOrThrow({ where: { id }, include: INCLUDE_ANALISIS });
    if (!a.configuracion) throw new ReglaNegocio('El análisis no tiene configuración financiera');
    const d = await this.datosLineas(tx, a);
    const imp = this.imprevistos(a, a.configuracion, d);
    for (const [i, rg] of a.riesgos.entries()) {
      const ri = imp.riesgos[i];
      await tx.analisisRiesgo.update({ where: { id: rg.id }, data: { baseCalculada: ri.base, impactoCalculado: ri.impacto, exposicion: ri.exposicion } });
    }
    const e = this.entrada(a, a.configuracion, d, imp);
    let r: ResultadoCompleto;
    try {
      r = this.ejecutar(e, a.modoCalculo, str(a.presupuestoCliente), a.presupuestoIncluyeIva, d);
    } catch (err) {
      if (err instanceof ErrorFinanciero && ERRORES_DE_ESCENARIO.has(err.codigo)) {
        // Se guarda el escenario sin resultado: el usuario debe ajustar los parámetros
        await tx.resultadoFinanciero.deleteMany({ where: { idAnalisis: id } });
        await tx.resultadoFiscal.deleteMany({ where: { idAnalisis: id } });
        await tx.administracionFinanciera.deleteMany({ where: { idAnalisis: id } });
        await tx.analisisFinanciero.update({
          where: { id },
          data: { errorCalculo: err.message, precioVentaBruto: null, precioVentaNeto: null, utilidadCalculada: null, margenNeto: null, cumpleObjetivo: null, calculadoEn: new Date(), revision: { increment: 1 } },
        });
        return { error: err.message, pendientesIndirectos: d.indirectos.pendientes };
      }
      if (err instanceof ErrorFinanciero) throw new ReglaNegocio(err.message, err.codigo);
      throw err;
    }
    await this.persistir(tx, a, e, r, imp, d);
    return { resultado: r, pendientesIndirectos: d.indirectos.pendientes };
  }

  private async persistir(tx: Tx, a: AnalisisCompleto, e: EntradaAnalisis, r: ResultadoCompleto, imp: ResultadoImprevistos, d: DatosLineas) {
    const res = r.resultados;
    const datosResultado = {
      precioVentaBruto: r.precio.bruto,
      precioVentaNeto: r.precio.neto,
      costoProyecto: r.costos.costoProyecto,
      reservaImprevistos: r.costos.reservaImprevistos,
      costoAjustado: r.costos.costoAjustado,
      ivaIncluidoCostos: r.costos.ivaIncluido,
      creditoFiscal: r.costos.creditoFiscal,
      costoEconomico: r.costos.costoEconomico,
      costoAdministrativoInterno: r.administracion.interna.importe,
      costoAdministrativoExterno: r.administracion.externa.importe,
      costoPolizas: r.costoPolizas,
      otrosCostosDefinitivos: new Decimal(res.costosDefinitivosAdicionales).add(res.retencionDncpComoGasto).toFixed(4),
      utilidadAntesImpuestos: res.utilidadAntesImpuestos,
      impuestosDefinitivos: res.impuestosDefinitivos,
      utilidadDespuesImpuestos: res.utilidadNeta,
      utilidadObjetivo: r.objetivo.utilidadObjetivo,
      margenNeto: res.margenNeto,
      rentabilidadSobreCosto: res.rentabilidadSobreCosto,
      importeCobrado: r.flujo.importeCobrado,
      flujoCaja: r.flujo.flujoCaja,
      pendienteRecuperar: r.flujo.pendienteRecuperar,
      gastosIndirectos: r.costos.gastosIndirectos,
      escenarioPrecio: r.escenario.tipo,
      margenContribucion: r.cascada.margenContribucion,
      resultadoDespuesIndirectos: r.cascada.resultadoDespuesIndirectos,
      ivaIndirectos: r.costos.ivaIndirectos,
      creditoIndirectos: r.costos.creditoIndirectos,
      precioMinimoAceptable: r.negociacion.precioMinimoAceptable,
      precioObjetivo: r.negociacion.precioObjetivo,
      metodoResolucion: r.resolucion?.metodo ?? null,
      iteraciones: r.resolucion?.iteraciones ?? null,
      // Parámetros usados + traza completa: el cálculo es reproducible
      // Snapshot de los gastos indirectos usados (cada gasto con su importe en la moneda del análisis)
      detalle: JSON.parse(JSON.stringify({ entrada: e, resultado: r, imprevistos: imp, indirectos: d.indirectos.detalle })) as Prisma.InputJsonValue,
      calculadoEn: new Date(),
    };
    await tx.resultadoFinanciero.upsert({ where: { idAnalisis: a.id }, create: { idAnalisis: a.id, ...datosResultado }, update: datosResultado });
    const fiscal = {
      ivaDebito: r.fiscal.ivaDebito,
      ivaCredito: r.fiscal.ivaCredito,
      ivaNeto: r.fiscal.ivaNeto,
      retencionIva: r.fiscal.retencionIva,
      ivaAPagar: r.fiscal.ivaAPagar,
      saldoIvaAFavor: r.fiscal.saldoIvaAFavor,
      baseImponibleRenta: r.fiscal.baseImponibleRenta,
      impuestoRenta: r.fiscal.impuestoRenta,
      retencionDncp: r.fiscal.retencionDncp,
    };
    await tx.resultadoFiscal.upsert({ where: { idAnalisis: a.id }, create: { idAnalisis: a.id, ...fiscal }, update: fiscal });
    for (const [tipo, adm] of [
      ['INTERNA', r.administracion.interna],
      ['EXTERNA', r.administracion.externa],
    ] as const) {
      const datos = { activo: adm.activo, porcentaje: adm.porcentaje, baseCalculo: adm.base, baseUtilizada: adm.baseUtilizada, importeCalculado: adm.importe, fechaAplicacion: new Date() };
      await tx.administracionFinanciera.upsert({
        where: { idAnalisis_tipoAdministracion: { idAnalisis: a.id, tipoAdministracion: tipo } },
        create: { idAnalisis: a.id, tipoAdministracion: tipo, ...datos },
        update: datos,
      });
    }
    for (const [i, p] of a.polizas.entries()) {
      const rp = r.polizas[i];
      const precioRef = p.modalidadCalculo === 'PCT_PRECIO_BRUTO' ? r.precio.bruto : p.modalidadCalculo === 'PCT_PRECIO_NETO' ? r.precio.neto : null;
      await tx.analisisPoliza.update({ where: { id: p.id }, data: { costoCalculado: rp.costo, montoAseguradoCalculado: rp.montoAsegurado, precioReferencia: precioRef } });
    }
    const activos = a.conceptos.filter((c) => c.activo);
    for (const c of a.conceptos) {
      const k = activos.indexOf(c);
      await tx.analisisConcepto.update({ where: { id: c.id }, data: { importeCalculado: k >= 0 ? r.conceptos[k].importe : 0 } });
    }
    await tx.analisisFinanciero.update({
      where: { id: a.id },
      data: {
        precioVentaBruto: r.precio.bruto,
        precioVentaNeto: r.precio.neto,
        costoTotalProyecto: r.costos.costoProyecto,
        utilidadCalculada: res.utilidadNeta,
        margenNeto: res.margenNeto,
        cumpleObjetivo: r.objetivo.cumple,
        errorCalculo: null,
        calculadoEn: new Date(),
        revision: { increment: 1 },
      },
    });
  }

  // ------------------------------------------------------------------ alta
  private async siguienteCodigo(tx: Tx, idProyecto: number) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('analisis-proyecto:' || ${idProyecto}::text))`;
    const filas = await tx.analisisFinanciero.findMany({ where: { idProyecto }, select: { codigoAnalisis: true }, distinct: ['codigoAnalisis'] });
    const max = Math.max(0, ...filas.map((f) => Number(f.codigoAnalisis.replace(/\D/g, '')) || 0));
    return `AF-${String(max + 1).padStart(3, '0')}`;
  }

  private async validarPlanilla(tx: Tx, idProyecto: number, idPlanilla: number) {
    const p = await tx.planillaCosto.findUnique({ where: { id: idPlanilla } });
    if (!p || p.idProyecto !== idProyecto) throw new ReglaNegocio('La planilla de costos no pertenece al proyecto', 'PLANILLA_INVALIDA');
    if (p.estado === 'ANULADA') throw new ReglaNegocio('No puede usarse una planilla anulada', 'PLANILLA_INVALIDA');
    return p;
  }

  async crear(
    idProyecto: number,
    d: {
      idPlanilla: number;
      nombreEscenario: string;
      tipoEscenario: TipoEscenario;
      modoCalculo: ModoAnalisis;
      presupuestoCliente: string | null;
      presupuestoIncluyeIva: boolean;
      moneda: 'PYG' | 'USD';
      tipoCambio: string | null;
      observaciones: string | null;
    },
    idUsuario: number,
    confOverride?: Datos,
  ) {
    return this.prisma.tx(async (tx) => {
      const pl = await this.validarPlanilla(tx, idProyecto, d.idPlanilla);
      // Copia propia de la configuración vigente del proyecto (o la predeterminada)
      const { configuracion: base } = await this.configuracion.vigenteParaProyecto(tx, idProyecto);
      const conf = confOverride ? this.configuracion.validar({ ...datosConfiguracion(base), ...confOverride }) : datosConfiguracion(base);
      const a = await tx.analisisFinanciero.create({
        data: {
          idProyecto,
          idPlanilla: pl.id,
          codigoAnalisis: await this.siguienteCodigo(tx, idProyecto),
          nombreEscenario: d.nombreEscenario,
          tipoEscenario: d.tipoEscenario,
          modoCalculo: d.modoCalculo,
          presupuestoCliente: d.presupuestoCliente,
          presupuestoIncluyeIva: d.presupuestoIncluyeIva,
          moneda: d.moneda,
          // El TC es el de la versión de planilla (regla de consistencia costo del análisis = costo de la planilla)
          tipoCambio: pl.tipoCambio,
          criterioUtilidad: conf.criterioUtilidad as never,
          porcentajeUtilidadDeseada: (conf.porcentajeUtilidadDeseada as string | null) ?? null,
          observaciones: d.observaciones,
          creadoPor: idUsuario,
        },
      });
      await tx.configuracionFinanciera.create({ data: { ...(conf as Prisma.ConfiguracionFinancieraUncheckedCreateInput), idProyecto, idAnalisis: a.id, creadoPor: idUsuario } });
      const calc = await this.calcularYGuardar(tx, a.id);
      await this.audit.registrar(tx, { entidad: 'ANALISIS_FINANCIERO', idRegistro: a.id, idProyecto, accion: 'CREAR', despues: { ...d, codigo: a.codigoAnalisis, error: calc.error ?? null } });
      return this.cargar(tx, a.id);
    });
  }

  private async cargar(tx: Tx | PrismaService, id: number) {
    const a = await tx.analisisFinanciero.findUniqueOrThrow({ where: { id }, include: INCLUDE_ANALISIS });
    return { ...a, costosDesactualizados: this.costosDesactualizados(a) };
  }

  /** Bloquea el análisis, exige BORRADOR y, si se informa, la revisión vigente (bloqueo optimista). */
  private async bloquear(tx: Tx, id: number, revision?: number) {
    const filas = await tx.$queryRaw<{ estado: string; revision: number; codigo_analisis: string; version: number }[]>`
      SELECT estado, revision, codigo_analisis, version FROM analisis_financiero WHERE id_analisis = ${id} FOR UPDATE`;
    const a = filas[0];
    if (!a) throw new NoEncontrado('Análisis financiero', id);
    if (a.estado !== 'BORRADOR') {
      throw new Conflicto(`El análisis ${a.codigo_analisis} v${a.version} está ${a.estado.toLowerCase()}: no se modifica. Use el simulador o genere una nueva versión.`, 'ANALISIS_NO_EDITABLE');
    }
    const esperada = revision ?? contexto().revisionEsperada;
    if (esperada !== undefined && esperada !== a.revision) {
      throw new Conflicto('El análisis fue modificado por otro usuario; recargue para ver la versión vigente', 'REVISION_DESACTUALIZADA');
    }
  }

  /** Plantilla de mutación: bloquea, ejecuta, recalcula, audita y devuelve el análisis completo. */
  private async operar(id: number, accion: string, revision: number | undefined, fn: (tx: Tx, a: AnalisisCompleto) => Promise<{ antes?: unknown; despues?: unknown } | void>) {
    return this.prisma.tx(async (tx) => {
      await this.bloquear(tx, id, revision);
      const a = await tx.analisisFinanciero.findUniqueOrThrow({ where: { id }, include: INCLUDE_ANALISIS });
      const ev = (await fn(tx, a)) ?? {};
      const calc = await this.calcularYGuardar(tx, id);
      const despues = await tx.analisisFinanciero.findUniqueOrThrow({ where: { id }, select: { precioVentaBruto: true, utilidadCalculada: true, margenNeto: true } });
      await this.audit.registrar(tx, {
        entidad: 'ANALISIS_FINANCIERO',
        idRegistro: id,
        idProyecto: a.idProyecto,
        accion,
        antes: { ...(ev.antes as object), precioVentaBruto: a.precioVentaBruto, utilidadCalculada: a.utilidadCalculada },
        despues: { ...(ev.despues as object), ...despues, error: calc.error ?? null },
      });
      return this.cargar(tx, id);
    });
  }

  editar(id: number, d: Datos & { revision?: number }) {
    const { revision, ...datos } = d;
    return this.operar(id, 'EDITAR', revision, async (tx, a) => {
      delete datos.tipoCambio; // el TC no se edita en el análisis: es el de la planilla
      if (datos.idPlanilla !== undefined) datos.tipoCambio = (await this.validarPlanilla(tx, a.idProyecto, datos.idPlanilla as number)).tipoCambio;
      const modo = (datos.modoCalculo ?? a.modoCalculo) as ModoAnalisis;
      const presupuesto = datos.presupuestoCliente !== undefined ? datos.presupuestoCliente : str(a.presupuestoCliente);
      if (modo === 'PRESUPUESTO_CLIENTE' && !presupuesto) throw new ReglaNegocio('Ingrese el presupuesto del cliente');
      await tx.analisisFinanciero.update({ where: { id }, data: datos as Prisma.AnalisisFinancieroUncheckedUpdateInput });
      return { antes: Object.fromEntries(Object.keys(datos).map((k) => [k, (a as Datos)[k]])), despues: datos };
    });
  }

  configurar(id: number, d: Datos & { revision?: number }) {
    const { revision, ...cambios } = d;
    return this.operar(id, 'CONFIGURACION', revision, async (tx, a) => {
      if (!a.configuracion) throw new ReglaNegocio('El análisis no tiene configuración');
      const nueva = this.configuracion.validar({ ...datosConfiguracion(a.configuracion), ...cambios });
      await tx.configuracionFinanciera.update({ where: { id: a.configuracion.id }, data: nueva as Prisma.ConfiguracionFinancieraUncheckedUpdateInput });
      await tx.analisisFinanciero.update({
        where: { id },
        data: { criterioUtilidad: nueva.criterioUtilidad as never, porcentajeUtilidadDeseada: (nueva.porcentajeUtilidadDeseada as string | null) ?? null },
      });
      return { antes: datosConfiguracion(a.configuracion), despues: nueva };
    });
  }

  recalcular(id: number) {
    return this.operar(id, 'RECALCULAR', undefined, async () => undefined);
  }

  // ------------------------------------------------------------------ pólizas y conceptos
  private async datosPoliza(tx: Tx, d: Datos) {
    const tipo = await tx.tipoPoliza.findUnique({ where: { id: d.idTipoPoliza as number } });
    if (!tipo || tipo.estado !== 'ACTIVO') throw new ReglaNegocio('El tipo de póliza no existe o está inactivo');
    const fecha = (v: unknown) => (v ? new Date(`${String(v)}T00:00:00Z`) : null);
    return { ...d, nombre: (d.nombre as string | null) ?? tipo.nombre, fechaCotizacion: fecha(d.fechaCotizacion), vigenciaDesde: fecha(d.vigenciaDesde), vigenciaHasta: fecha(d.vigenciaHasta) };
  }

  agregarPoliza(id: number, d: Datos) {
    return this.operar(id, 'POLIZA_AGREGADA', undefined, async (tx) => {
      const agg = await tx.analisisPoliza.aggregate({ where: { idAnalisis: id }, _max: { orden: true } });
      const p = await tx.analisisPoliza.create({ data: { ...((await this.datosPoliza(tx, d)) as Prisma.AnalisisPolizaUncheckedCreateInput), idAnalisis: id, orden: (agg._max.orden ?? 0) + 1 } });
      return { despues: p };
    });
  }

  async editarPoliza(idPoliza: number, d: Datos) {
    const p = await this.prisma.analisisPoliza.findUnique({ where: { id: idPoliza } });
    if (!p) throw new NoEncontrado('Póliza', idPoliza);
    return this.operar(p.idAnalisis, 'POLIZA_EDITADA', undefined, async (tx) => {
      const despues = await tx.analisisPoliza.update({ where: { id: idPoliza }, data: (await this.datosPoliza(tx, d)) as Prisma.AnalisisPolizaUncheckedUpdateInput });
      return { antes: p, despues };
    });
  }

  async eliminarPoliza(idPoliza: number) {
    const p = await this.prisma.analisisPoliza.findUnique({ where: { id: idPoliza } });
    if (!p) throw new NoEncontrado('Póliza', idPoliza);
    return this.operar(p.idAnalisis, 'POLIZA_ELIMINADA', undefined, async (tx) => {
      await tx.analisisPoliza.delete({ where: { id: idPoliza } });
      return { antes: p };
    });
  }

  agregarConcepto(id: number, d: Datos) {
    return this.operar(id, 'CONCEPTO_AGREGADO', undefined, async (tx) => {
      const agg = await tx.analisisConcepto.aggregate({ where: { idAnalisis: id }, _max: { orden: true } });
      const c = await tx.analisisConcepto.create({ data: { ...(d as Prisma.AnalisisConceptoUncheckedCreateInput), idAnalisis: id, orden: (agg._max.orden ?? 0) + 1 } });
      return { despues: c };
    });
  }

  async editarConcepto(idConcepto: number, d: Datos) {
    const c = await this.prisma.analisisConcepto.findUnique({ where: { id: idConcepto } });
    if (!c) throw new NoEncontrado('Concepto', idConcepto);
    return this.operar(c.idAnalisis, 'CONCEPTO_EDITADO', undefined, async (tx) => {
      const despues = await tx.analisisConcepto.update({ where: { id: idConcepto }, data: d as Prisma.AnalisisConceptoUncheckedUpdateInput });
      return { antes: c, despues };
    });
  }

  async eliminarConcepto(idConcepto: number) {
    const c = await this.prisma.analisisConcepto.findUnique({ where: { id: idConcepto } });
    if (!c) throw new NoEncontrado('Concepto', idConcepto);
    return this.operar(c.idAnalisis, 'CONCEPTO_ELIMINADO', undefined, async (tx) => {
      await tx.analisisConcepto.delete({ where: { id: idConcepto } });
      return { antes: c };
    });
  }

  // ------------------------------------------------------------------ matriz de riesgos
  agregarRiesgo(id: number, d: Datos) {
    return this.operar(id, 'RIESGO_AGREGADO', undefined, async (tx) => {
      const agg = await tx.analisisRiesgo.aggregate({ where: { idAnalisis: id }, _max: { orden: true } });
      const r = await tx.analisisRiesgo.create({ data: { ...(d as Prisma.AnalisisRiesgoUncheckedCreateInput), idAnalisis: id, orden: (agg._max.orden ?? 0) + 1 } });
      return { despues: r };
    });
  }

  async editarRiesgo(idRiesgo: number, d: Datos) {
    const r = await this.prisma.analisisRiesgo.findUnique({ where: { id: idRiesgo } });
    if (!r) throw new NoEncontrado('Riesgo', idRiesgo);
    return this.operar(r.idAnalisis, 'RIESGO_EDITADO', undefined, async (tx) => {
      const despues = await tx.analisisRiesgo.update({ where: { id: idRiesgo }, data: d as Prisma.AnalisisRiesgoUncheckedUpdateInput });
      return { antes: r, despues };
    });
  }

  async eliminarRiesgo(idRiesgo: number) {
    const r = await this.prisma.analisisRiesgo.findUnique({ where: { id: idRiesgo } });
    if (!r) throw new NoEncontrado('Riesgo', idRiesgo);
    return this.operar(r.idAnalisis, 'RIESGO_ELIMINADO', undefined, async (tx) => {
      await tx.analisisRiesgo.delete({ where: { id: idRiesgo } });
      return { antes: r };
    });
  }

  // ------------------------------------------------------------------ sincronización con la planilla
  /**
   * Tras cambiar el TC de una planilla en borrador: los análisis EN BORRADOR ligados a esa versión toman el TC
   * nuevo y se recalculan (con auditoría). Los aprobados, reemplazados o anulados no se tocan.
   */
  async sincronizarConPlanilla(tx: Tx, idPlanilla: number) {
    const pl = await tx.planillaCosto.findUniqueOrThrow({ where: { id: idPlanilla }, select: { tipoCambio: true } });
    const lista = await tx.analisisFinanciero.findMany({ where: { idPlanilla, estado: 'BORRADOR' }, select: { id: true, idProyecto: true, codigoAnalisis: true, version: true, tipoCambio: true, precioVentaBruto: true } });
    const hechos: string[] = [];
    for (const a of lista) {
      await tx.analisisFinanciero.update({ where: { id: a.id }, data: { tipoCambio: pl.tipoCambio } });
      const calc = await this.calcularYGuardar(tx, a.id);
      const despues = await tx.analisisFinanciero.findUniqueOrThrow({ where: { id: a.id }, select: { precioVentaBruto: true } });
      await this.audit.registrar(tx, {
        entidad: 'ANALISIS_FINANCIERO',
        idRegistro: a.id,
        idProyecto: a.idProyecto,
        accion: 'SINCRONIZADO_CON_PLANILLA',
        antes: { tipoCambio: a.tipoCambio, precioVentaBruto: a.precioVentaBruto },
        despues: { tipoCambio: pl.tipoCambio, precioVentaBruto: despues.precioVentaBruto, error: calc.error ?? null, motivo: 'Cambio del tipo de cambio de la planilla vinculada' },
      });
      hechos.push(`${a.codigoAnalisis} v${a.version}`);
    }
    return hechos;
  }

  // ------------------------------------------------------------------ simulador
  /** Calcula sin persistir aplicando cambios a la configuración, el modo o el precio. Válido también en análisis aprobados. */
  async simular(id: number, s: { configuracion?: Datos; modoCalculo?: ModoAnalisis; presupuestoCliente?: string | null; presupuestoIncluyeIva?: boolean; tipoCambio?: string }) {
    const a = await this.prisma.analisisFinanciero.findUnique({ where: { id }, include: INCLUDE_ANALISIS });
    if (!a || !a.configuracion) throw new NoEncontrado('Análisis financiero', id);
    const conf = this.configuracion.validar({ ...datosConfiguracion(a.configuracion), ...(s.configuracion ?? {}) });
    const confPersistible = { ...a.configuracion, ...this.configuracion.aDecimal(conf) } as ConfiguracionFinanciera;
    const tcSim = s.tipoCambio && !new Prisma.Decimal(s.tipoCambio).equals(a.planilla.tipoCambio) ? s.tipoCambio : undefined;
    const d = await this.datosLineas(this.prisma, a, tcSim);
    const modo = s.modoCalculo ?? a.modoCalculo;
    const presupuesto = s.presupuestoCliente !== undefined ? s.presupuestoCliente : str(a.presupuestoCliente);
    if (modo === 'PRESUPUESTO_CLIENTE' && !presupuesto) throw new ReglaNegocio('Ingrese el presupuesto del cliente');
    try {
      const imp = this.imprevistos(a, confPersistible, d, tcSim);
      const r = this.ejecutar(this.entrada(a, confPersistible, d, imp, tcSim), modo, presupuesto, s.presupuestoIncluyeIva ?? a.presupuestoIncluyeIva, d);
      return { simulacion: true, guardado: false, configuracion: conf, resultado: r, imprevistos: imp, error: null };
    } catch (err) {
      if (err instanceof ErrorFinanciero) return { simulacion: true, guardado: false, configuracion: conf, resultado: null, error: { codigo: err.codigo, mensaje: err.message } };
      throw err;
    }
  }

  /**
   * Comparación de escenarios (§7.3): el mismo análisis (configuración, costos, pólizas, conceptos) calculado con el
   * precio sobre costos directos y con el precio integral. No persiste ni modifica el análisis.
   */
  async escenarios(id: number) {
    const a = await this.prisma.analisisFinanciero.findUnique({ where: { id }, include: INCLUDE_ANALISIS });
    if (!a || !a.configuracion) throw new NoEncontrado('Análisis financiero', id);
    const d = await this.datosLineas(this.prisma, a);
    const imp = this.imprevistos(a, a.configuracion, d);
    const presupuesto = str(a.presupuestoCliente);
    try {
      const c = compararEscenarios(this.entrada(a, a.configuracion, d, imp), { modo: a.modoCalculo, presupuesto, presupuestoIncluyeIva: a.presupuestoIncluyeIva });
      return { moneda: a.moneda, modo: a.modoCalculo, escenarioActual: a.configuracion.escenarioPrecio, hayIndirectos: !!d.indirectos.indirectos, ...c, error: null };
    } catch (err) {
      if (err instanceof ErrorFinanciero) return { moneda: a.moneda, modo: a.modoCalculo, escenarioActual: a.configuracion.escenarioPrecio, error: { codigo: err.codigo, mensaje: err.message } };
      throw err;
    }
  }

  /** Guarda la simulación como un escenario NUEVO (nunca modifica el análisis de origen). */
  async guardarEscenario(id: number, s: Datos & { nombreEscenario: string; tipoEscenario: TipoEscenario }, idUsuario: number) {
    const a = await this.prisma.analisisFinanciero.findUnique({ where: { id }, include: { polizas: true, conceptos: true, configuracion: true } });
    if (!a || !a.configuracion) throw new NoEncontrado('Análisis financiero', id);
    const nuevo = await this.crear(
      a.idProyecto,
      {
        idPlanilla: a.idPlanilla,
        nombreEscenario: s.nombreEscenario,
        tipoEscenario: s.tipoEscenario,
        modoCalculo: (s.modoCalculo as ModoAnalisis) ?? a.modoCalculo,
        presupuestoCliente: s.presupuestoCliente !== undefined ? (s.presupuestoCliente as string | null) : str(a.presupuestoCliente),
        presupuestoIncluyeIva: (s.presupuestoIncluyeIva as boolean) ?? a.presupuestoIncluyeIva,
        moneda: a.moneda as 'PYG' | 'USD',
        tipoCambio: (s.tipoCambio as string) ?? a.tipoCambio.toString(),
        observaciones: `Escenario generado desde ${a.codigoAnalisis} v${a.version}`,
      },
      idUsuario,
      { ...datosConfiguracion(a.configuracion), ...((s.configuracion as Datos) ?? {}) },
    );
    return this.copiarDetalle(a.id, nuevo.id);
  }

  private async copiarDetalle(idOrigen: number, idDestino: number, tx?: Tx) {
    const hacer = async (t: Tx) => {
      const o = await t.analisisFinanciero.findUniqueOrThrow({ where: { id: idOrigen }, include: { polizas: true, conceptos: true, riesgos: true } });
      for (const p of o.polizas) {
        const { id: _i, idAnalisis: _a, costoCalculado: _c, montoAseguradoCalculado: _m, precioReferencia: _p, ...datos } = p;
        await t.analisisPoliza.create({ data: { ...datos, idAnalisis: idDestino } });
      }
      for (const c of o.conceptos) {
        const { id: _i, idAnalisis: _a, importeCalculado: _c, ...datos } = c;
        await t.analisisConcepto.create({ data: { ...datos, idAnalisis: idDestino } });
      }
      for (const r of o.riesgos) {
        const { id: _i, idAnalisis: _a, baseCalculada: _b, impactoCalculado: _m, exposicion: _e, ...datos } = r;
        await t.analisisRiesgo.create({ data: { ...datos, idAnalisis: idDestino } });
      }
      await this.calcularYGuardar(t, idDestino);
      return this.cargar(t, idDestino);
    };
    return tx ? hacer(tx) : this.prisma.tx(hacer);
  }

  // ------------------------------------------------------------------ ciclo de vida
  async aprobar(id: number, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      await this.bloquear(tx, id);
      // Se recalcula con los datos vigentes antes de aprobar: lo aprobado es lo que se ve
      const calc = await this.calcularYGuardar(tx, id);
      if (calc.error) throw new ReglaNegocio(`No se puede aprobar: ${calc.error}`, 'ANALISIS_SIN_RESULTADO');
      // Regla 9 (caso 7): una posible duplicación de gastos indirectos sin revisar bloquea la aprobación
      if (calc.pendientesIndirectos) {
        throw new ReglaNegocio(`No se puede aprobar: ${calc.pendientesIndirectos} gasto(s) indirecto(s) con posible duplicación sin revisar`, 'DUPLICACION_PENDIENTE');
      }
      const a = await tx.analisisFinanciero.findUniqueOrThrow({ where: { id }, include: { planilla: true } });
      if (a.planilla.estado !== 'APROBADA') {
        throw new ReglaNegocio(`La planilla de costos ${a.planilla.codigoPlanilla} v${a.planilla.version} debe estar aprobada antes de aprobar el análisis`, 'PLANILLA_NO_APROBADA');
      }
      const previa = await tx.analisisFinanciero.findFirst({ where: { idProyecto: a.idProyecto, codigoAnalisis: a.codigoAnalisis, estado: 'APROBADO' } });
      if (previa) await tx.analisisFinanciero.update({ where: { id: previa.id }, data: { estado: 'REEMPLAZADO' } });
      await tx.analisisFinanciero.update({ where: { id }, data: { estado: 'APROBADO', aprobadoPor: idUsuario, fechaAprobacion: new Date() } });
      await this.audit.registrar(tx, {
        entidad: 'ANALISIS_FINANCIERO',
        idRegistro: id,
        idProyecto: a.idProyecto,
        accion: 'APROBAR',
        antes: { estado: 'BORRADOR' },
        despues: { estado: 'APROBADO', precioVentaBruto: a.precioVentaBruto, utilidadCalculada: a.utilidadCalculada, reemplaza: previa?.id ?? null },
      });
      return this.cargar(tx, id);
    });
  }

  async anular(id: number, motivo: string, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      const a = await tx.analisisFinanciero.findUnique({ where: { id } });
      if (!a) throw new NoEncontrado('Análisis financiero', id);
      if (!['BORRADOR', 'APROBADO'].includes(a.estado)) throw new ReglaNegocio(`Un análisis ${a.estado.toLowerCase()} no puede anularse`);
      await tx.analisisFinanciero.update({ where: { id }, data: { estado: 'ANULADO', anuladoPor: idUsuario, fechaAnulacion: new Date(), motivoAnulacion: motivo } });
      await this.audit.registrar(tx, { entidad: 'ANALISIS_FINANCIERO', idRegistro: id, idProyecto: a.idProyecto, accion: 'ANULAR', antes: { estado: a.estado }, despues: { estado: 'ANULADO', motivo } });
      return this.cargar(tx, id);
    });
  }

  /** Nueva versión de la última versión cerrada: copia parámetros, pólizas y conceptos; la anterior queda intacta. */
  async nuevaVersion(id: number, idUsuario: number) {
    return this.prisma.tx(async (tx) => {
      const o = await tx.analisisFinanciero.findUnique({ where: { id }, include: { configuracion: true } });
      if (!o || !o.configuracion) throw new NoEncontrado('Análisis financiero', id);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('analisis:' || ${o.idProyecto}::text || ':' || ${o.codigoAnalisis}))`;
      const ultima = await tx.analisisFinanciero.findFirstOrThrow({ where: { idProyecto: o.idProyecto, codigoAnalisis: o.codigoAnalisis }, orderBy: { version: 'desc' } });
      if (ultima.id !== o.id) throw new ReglaNegocio(`Solo puede versionarse la última versión (v${ultima.version})`);
      if (o.estado === 'BORRADOR') throw new Conflicto('Esta versión todavía es un borrador: edítela directamente', 'VERSION_ABIERTA');
      const nueva = await tx.analisisFinanciero.create({
        data: {
          idProyecto: o.idProyecto,
          idPlanilla: o.idPlanilla,
          codigoAnalisis: o.codigoAnalisis,
          version: o.version + 1,
          idVersionAnterior: o.id,
          nombreEscenario: o.nombreEscenario,
          tipoEscenario: o.tipoEscenario,
          modoCalculo: o.modoCalculo,
          criterioUtilidad: o.criterioUtilidad,
          porcentajeUtilidadDeseada: o.porcentajeUtilidadDeseada,
          presupuestoCliente: o.presupuestoCliente,
          presupuestoIncluyeIva: o.presupuestoIncluyeIva,
          moneda: o.moneda,
          tipoCambio: o.tipoCambio,
          observaciones: o.observaciones,
          creadoPor: idUsuario,
        },
      });
      await tx.configuracionFinanciera.create({ data: { ...(datosConfiguracion(o.configuracion) as Prisma.ConfiguracionFinancieraUncheckedCreateInput), idProyecto: o.idProyecto, idAnalisis: nueva.id, creadoPor: idUsuario } });
      const r = await this.copiarDetalle(o.id, nueva.id, tx);
      await this.audit.registrar(tx, {
        entidad: 'ANALISIS_FINANCIERO',
        idRegistro: nueva.id,
        idProyecto: o.idProyecto,
        accion: 'NUEVA_VERSION',
        antes: { id: o.id, version: o.version, precioVentaBruto: o.precioVentaBruto, utilidadCalculada: o.utilidadCalculada },
        despues: { id: nueva.id, version: nueva.version, precioVentaBruto: r.precioVentaBruto, utilidadCalculada: r.utilidadCalculada },
      });
      return r;
    });
  }

  /** Duplica como un escenario independiente (serie nueva), opcionalmente con otra planilla o nombre. */
  async duplicar(id: number, d: { nombreEscenario?: string; tipoEscenario?: TipoEscenario; idPlanilla?: number }, idUsuario: number) {
    const o = await this.prisma.analisisFinanciero.findUnique({ where: { id }, include: { configuracion: true } });
    if (!o || !o.configuracion) throw new NoEncontrado('Análisis financiero', id);
    const nuevo = await this.crear(
      o.idProyecto,
      {
        idPlanilla: d.idPlanilla ?? o.idPlanilla,
        nombreEscenario: d.nombreEscenario ?? `${o.nombreEscenario} (copia)`,
        tipoEscenario: d.tipoEscenario ?? o.tipoEscenario,
        modoCalculo: o.modoCalculo,
        presupuestoCliente: str(o.presupuestoCliente),
        presupuestoIncluyeIva: o.presupuestoIncluyeIva,
        moneda: o.moneda as 'PYG' | 'USD',
        tipoCambio: o.tipoCambio.toString(),
        observaciones: `Duplicado de ${o.codigoAnalisis} v${o.version}`,
      },
      idUsuario,
      datosConfiguracion(o.configuracion),
    );
    return this.copiarDetalle(o.id, nuevo.id);
  }

  // ------------------------------------------------------------------ comparación
  async comparar(idProyecto: number, ids: number[]) {
    const lista = await this.prisma.analisisFinanciero.findMany({
      where: { idProyecto, ...(ids.length ? { id: { in: ids } } : { estado: { in: ['BORRADOR', 'APROBADO'] } }) },
      include: { resultado: true, resultadoFiscal: true, configuracion: true, planilla: { select: { codigoPlanilla: true, version: true } } },
      orderBy: [{ codigoAnalisis: 'asc' }, { version: 'desc' }],
    });
    return lista.map((a) => ({
      id: a.id,
      codigo: `${a.codigoAnalisis} v${a.version}`,
      nombreEscenario: a.nombreEscenario,
      tipoEscenario: a.tipoEscenario,
      modoCalculo: a.modoCalculo,
      estado: a.estado,
      moneda: a.moneda,
      planilla: `${a.planilla.codigoPlanilla} v${a.planilla.version}`,
      error: a.errorCalculo,
      precioVentaBruto: str(a.resultado?.precioVentaBruto),
      precioVentaNeto: str(a.resultado?.precioVentaNeto),
      costoProyecto: str(a.resultado?.costoProyecto),
      costoEconomico: str(a.resultado?.costoEconomico),
      gastosIndirectos: str(a.resultado?.gastosIndirectos),
      escenarioPrecio: a.configuracion?.escenarioPrecio ?? null,
      margenContribucion: str(a.resultado?.margenContribucion),
      resultadoDespuesIndirectos: str(a.resultado?.resultadoDespuesIndirectos),
      administracionInterna: str(a.resultado?.costoAdministrativoInterno),
      administracionExterna: str(a.resultado?.costoAdministrativoExterno),
      polizas: str(a.resultado?.costoPolizas),
      impuestoRenta: str(a.resultadoFiscal?.impuestoRenta),
      utilidadNeta: str(a.resultado?.utilidadDespuesImpuestos),
      margenNeto: str(a.resultado?.margenNeto),
      rentabilidadSobreCosto: str(a.resultado?.rentabilidadSobreCosto),
      flujoCaja: str(a.resultado?.flujoCaja),
      pendienteRecuperar: str(a.resultado?.pendienteRecuperar),
      precioMinimoAceptable: str(a.resultado?.precioMinimoAceptable),
      cumpleObjetivo: a.cumpleObjetivo,
      utilidadDeseada: a.configuracion ? { criterio: a.configuracion.criterioUtilidad, porcentaje: str(a.configuracion.porcentajeUtilidadDeseada), absoluta: str(a.configuracion.utilidadAbsolutaDeseada) } : null,
    }));
  }

  /** Esquema de configuración expuesto para validaciones del frontend. */
  static esquemaConfiguracion = configuracionFinancieraSchema;
}

import type { ResultadoCompleto, ResultadoImprevistos } from '@erp/shared';

type Dec = string;

export interface ConfiguracionFin {
  id: number;
  idProyecto: number | null;
  idAnalisis: number | null;
  porcentajeAdminInterno: Dec;
  adminInternoActivo: boolean;
  baseAdminInterno: 'PRECIO_VENTA_BRUTO';
  porcentajeAdminExterno: Dec;
  adminExternoActivo: boolean;
  baseAdminExterno: 'PRECIO_VENTA_NETO';
  criterioUtilidad: string;
  porcentajeUtilidadDeseada: Dec | null;
  utilidadAbsolutaDeseada: Dec | null;
  tasaIva: Dec;
  tratamientoCredito: string;
  porcentajeCreditoUniforme: Dec | null;
  /** Criterio PERSONALIZADO: % del IVA contenido acreditable por rubro (el resto usa el % general). */
  excepcionesCredito: { rubro: string; porcentaje: Dec }[];
  metodoImprevistos: 'NINGUNO' | 'PORCENTAJE' | 'MATRIZ_RIESGOS';
  porcentajeImprevistos: Dec;
  reservaAjustada: Dec | null;
  motivoAjusteReserva: string | null;
  retencionIvaAplica: boolean;
  porcentajeRetencionIva: Dec;
  baseRetencionIva: string;
  montoBaseRetencionIva: Dec | null;
  condicionRetencionIva: string | null;
  rentaAplica: boolean;
  tasaRenta: Dec;
  baseRenta: string;
  montoBaseRenta: Dec | null;
  ajusteFiscalRenta: Dec;
  retencionDncpAplica: boolean;
  porcentajeRetencionDncp: Dec;
  baseRetencionDncp: string;
  montoBaseRetencionDncp: Dec | null;
  tratamientoDncp: string;
  retencionRentaAplica: boolean;
  porcentajeRetencionRenta: Dec;
  baseRetencionRenta: string;
  montoBaseRetencionRenta: Dec | null;
  deduccionesRenta: Dec;
  fechaVigencia: string;
  observaciones: string | null;
  creador?: { nombre: string; apellido: string } | null;
}

export interface TipoPoliza {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  modalidadSugerida: string;
  baseAseguradaSugerida: Dec | null;
  tarifaSugerida: Dec | null;
  orden: number;
  estado: string;
}

export interface PolizaAnalisis {
  id: number;
  idTipoPoliza: number;
  nombre: string;
  modalidadCalculo: string;
  aseguradora: string | null;
  porcentajeBaseAsegurada: Dec | null;
  tarifaAseguradora: Dec | null;
  montoAsegurado: Dec | null;
  monedaCobertura: string | null;
  costoCotizado: Dec | null;
  monedaCotizacion: string | null;
  tipoCambio: Dec | null;
  fechaCotizacion: string | null;
  vigenciaDesde: string | null;
  vigenciaHasta: string | null;
  activa: boolean;
  observaciones: string | null;
  precioReferencia: Dec | null;
  montoAseguradoCalculado: Dec | null;
  costoCalculado: Dec;
  tipoPoliza: { codigo: string; nombre: string };
}

export interface ConceptoAnalisis {
  id: number;
  nombre: string;
  modalidad: string;
  clasificacion: string;
  valor: Dec;
  activo: boolean;
  importeCalculado: Dec;
}

export interface RiesgoAnalisis {
  id: number;
  nombre: string;
  categoria: string;
  descripcion: string | null;
  probabilidad: Dec;
  tipoImpacto: 'IMPORTE_FIJO' | 'PORCENTAJE_BASE';
  importeImpacto: Dec | null;
  monedaImpacto: string | null;
  porcentajeImpacto: Dec | null;
  baseAfectada: string;
  codigoItem: string | null;
  nivel: string;
  observaciones: string | null;
  estado: 'ACTIVO' | 'MITIGADO' | 'CERRADO';
  orden: number;
  baseCalculada: Dec | null;
  impactoCalculado: Dec | null;
  exposicion: Dec;
}

export interface ResultadoFin {
  precioVentaBruto: Dec;
  precioVentaNeto: Dec;
  costoProyecto: Dec;
  reservaImprevistos: Dec;
  costoAjustado: Dec | null;
  ivaIncluidoCostos: Dec;
  creditoFiscal: Dec;
  costoEconomico: Dec;
  costoAdministrativoInterno: Dec;
  costoAdministrativoExterno: Dec;
  costoPolizas: Dec;
  otrosCostosDefinitivos: Dec;
  utilidadAntesImpuestos: Dec;
  impuestosDefinitivos: Dec;
  utilidadDespuesImpuestos: Dec;
  utilidadObjetivo: Dec;
  margenNeto: Dec | null;
  rentabilidadSobreCosto: Dec | null;
  importeCobrado: Dec;
  flujoCaja: Dec;
  pendienteRecuperar: Dec;
  precioMinimoAceptable: Dec | null;
  precioObjetivo: Dec | null;
  metodoResolucion: string | null;
  iteraciones: number | null;
  detalle: { resultado: ResultadoCompleto; imprevistos?: ResultadoImprevistos };
  calculadoEn: string;
}

export interface Analisis {
  id: number;
  idProyecto: number;
  idPlanilla: number;
  codigoAnalisis: string;
  version: number;
  idVersionAnterior: number | null;
  nombreEscenario: string;
  tipoEscenario: string;
  modoCalculo: 'UTILIDAD_DESEADA' | 'PRESUPUESTO_CLIENTE';
  criterioUtilidad: string;
  porcentajeUtilidadDeseada: Dec | null;
  presupuestoCliente: Dec | null;
  presupuestoIncluyeIva: boolean;
  moneda: 'PYG' | 'USD';
  tipoCambio: Dec;
  precioVentaBruto: Dec | null;
  precioVentaNeto: Dec | null;
  costoTotalProyecto: Dec | null;
  utilidadCalculada: Dec | null;
  margenNeto: Dec | null;
  cumpleObjetivo: boolean | null;
  errorCalculo: string | null;
  calculadoEn: string | null;
  estado: 'BORRADOR' | 'APROBADO' | 'REEMPLAZADO' | 'ANULADO';
  revision: number;
  observaciones: string | null;
  fechaCreacion: string;
  fechaAprobacion: string | null;
  motivoAnulacion: string | null;
  configuracion: ConfiguracionFin | null;
  polizas: PolizaAnalisis[];
  conceptos: ConceptoAnalisis[];
  riesgos: RiesgoAnalisis[];
  administraciones: { tipoAdministracion: 'INTERNA' | 'EXTERNA'; activo: boolean; porcentaje: Dec; baseCalculo: string; baseUtilizada: Dec; importeCalculado: Dec }[];
  resultado: ResultadoFin | null;
  resultadoFiscal: { ivaDebito: Dec; ivaCredito: Dec; ivaNeto: Dec; retencionIva: Dec; ivaAPagar: Dec; saldoIvaAFavor: Dec; baseImponibleRenta: Dec; impuestoRenta: Dec; retencionDncp: Dec } | null;
  planilla: { id: number; codigoPlanilla: string; nombre: string; version: number; estado: string; modeloCalculo: string; tipoCambio: Dec; fechaTipoCambio?: string; fuenteTipoCambio?: string | null; costoEjecucion: Dec; costoGrupoComponentes: Dec; costoGrupoServicios: Dec; costoGrupoOtros: Dec; ivaIncluido: Dec; creditoFiscal: Dec; costoEconomico: Dec; lineasSinCredito: number };
  proyecto: { id: number; codigoProyecto: string; nombre: string; empresa: { razonSocial: string } };
  creador: { nombre: string; apellido: string };
  aprobador: { nombre: string; apellido: string } | null;
  versiones?: { id: number; version: number; estado: string; fechaCreacion: string }[];
  planillasDisponibles?: { id: number; codigoPlanilla: string; version: number; nombre: string; estado: string; costoEjecucion: Dec }[];
  costosDesactualizados: boolean;
  /** Costo consolidado según su calidad, en la moneda del análisis. */
  calidadCosto?: { bienes: Dec; servicios: Dec; otros: Dec; costoBruto: Dec; creditoFiscal: Dec; costoEconomico: Dec; confirmado: Dec; estimado: Dec; pendiente: Dec; porcentajeConfirmado: string; porcentajeEstimado: string; porcentajePendiente: string };
  /** Vínculo del escenario con la versión de costos. */
  vinculoPlanilla?: {
    estado: 'VIGENTE' | 'DESACTUALIZADO';
    motivos: string[];
    planilla: { id: number; codigo: string; version: number; estado: string };
    planillaVigente: { id: number; codigo: string; version: number; estado: string } | null;
  };
}

export interface FilaComparacion {
  id: number;
  codigo: string;
  nombreEscenario: string;
  tipoEscenario: string;
  modoCalculo: string;
  estado: string;
  moneda: string;
  planilla: string;
  error: string | null;
  precioVentaBruto: Dec | null;
  precioVentaNeto: Dec | null;
  costoProyecto: Dec | null;
  costoEconomico: Dec | null;
  administracionInterna: Dec | null;
  administracionExterna: Dec | null;
  polizas: Dec | null;
  impuestoRenta: Dec | null;
  utilidadNeta: Dec | null;
  margenNeto: Dec | null;
  rentabilidadSobreCosto: Dec | null;
  gastosIndirectos: Dec | null;
  escenarioPrecio: 'DIRECTO' | 'INTEGRAL' | null;
  margenContribucion: Dec | null;
  resultadoDespuesIndirectos: Dec | null;
  flujoCaja: Dec | null;
  pendienteRecuperar: Dec | null;
  precioMinimoAceptable: Dec | null;
  cumpleObjetivo: boolean | null;
}

/** Campos de parámetros que se envían al guardar la configuración. */
export const CAMPOS_CONFIG = [
  'porcentajeAdminInterno', 'adminInternoActivo', 'porcentajeAdminExterno', 'adminExternoActivo',
  'criterioUtilidad', 'porcentajeUtilidadDeseada', 'utilidadAbsolutaDeseada', 'tasaIva', 'tratamientoCredito',
  'porcentajeCreditoUniforme', 'excepcionesCredito', 'metodoImprevistos', 'porcentajeImprevistos', 'reservaAjustada', 'motivoAjusteReserva', 'retencionIvaAplica', 'porcentajeRetencionIva', 'baseRetencionIva', 'montoBaseRetencionIva',
  'condicionRetencionIva', 'rentaAplica', 'tasaRenta', 'baseRenta', 'montoBaseRenta', 'ajusteFiscalRenta',
  'retencionDncpAplica', 'porcentajeRetencionDncp', 'baseRetencionDncp', 'montoBaseRetencionDncp', 'tratamientoDncp',
  'retencionRentaAplica', 'porcentajeRetencionRenta', 'baseRetencionRenta', 'montoBaseRetencionRenta', 'deduccionesRenta', 'escenarioPrecio', 'observaciones',
] as const;

export function soloParametros(c: Partial<ConfiguracionFin>) {
  const vacio = (k: string) => (k === 'excepcionesCredito' ? [] : k === 'metodoImprevistos' ? 'NINGUNO' : k === 'porcentajeImprevistos' ? '0' : null);
  return Object.fromEntries(CAMPOS_CONFIG.map((k) => [k, c[k as keyof ConfiguracionFin] ?? vacio(k)])) as Record<(typeof CAMPOS_CONFIG)[number], unknown>;
}

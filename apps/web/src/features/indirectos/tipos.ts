/** Tipos de las respuestas del módulo de gastos indirectos (API: modules/indirectos). */
export interface Persona {
  nombre: string;
  apellido: string;
}
export interface Desviacion {
  absoluta: string | null;
  porcentaje: string | null;
  clasificacion: 'SIN_REAL' | 'NO_PREVISTO' | 'NO_EJECUTADO' | 'CON_DESVIACION' | 'SIN_DESVIACION';
}
export interface Concepto {
  id: number;
  idCategoria: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  tipoGasto: string;
  metodo: 'DIRECTO' | 'HORAS' | 'DISTRIBUCION';
  condicionDefecto: string;
  tasaIvaDefecto: string | null;
  deducibleRenta?: boolean;
  orden: number;
  estado: string;
}
export interface Categoria {
  id: number;
  codigo: string;
  nombre: string;
  area: string;
  descripcion: string | null;
  cobertura: string;
  estado: string;
  conceptos: Concepto[];
}
export interface CostoRecurso {
  id: number;
  vigenteDesde: string;
  vigenteHasta: string | null;
  moneda: string;
  costoLaboralMensual: string;
  desglose: { concepto: string; importe: string }[] | null;
  horasProductivas: string;
  costoHora: string;
  observaciones: string | null;
}
export interface Recurso {
  id: number;
  nombre: string;
  puesto: string | null;
  estado: string;
  departamento: { id: number; nombre: string } | null;
  categoria: { id: number; nombre: string; area: string } | null;
  componente: { id: number; codigoComponente: string; descripcion: string } | null;
  tieneCostoVigente: boolean;
  costoVigente: CostoRecurso | null;
  historialCostos: CostoRecurso[] | null;
}
export interface Politica {
  id: number;
  idConcepto: number;
  concepto?: { id: number; codigo: string; nombre: string; categoria: { nombre: string } };
  creador?: { nombre: string; apellido: string } | null;
  version: number;
  estado: string;
  base: string;
  porcentaje: string | null;
  montoPool: string | null;
  volumenTotal: string | null;
  importe: string | null;
  moneda: string;
  vigenteDesde: string;
  vigenteHasta: string | null;
  descripcion: string;
  documentoSustento: string | null;
}
export interface LineaHoras {
  id: number;
  recurso: { id: number; nombre: string; puesto: string | null };
  actividad: string;
  horasEstimadas: string;
  horasReales: string | null;
  costoHoraEstimado: string | null;
  costoHoraReal: string | null;
  importeEstimado: string | null;
}
export interface Documento {
  id: number;
  etapa: string;
  tipo: string;
  numero: string | null;
  fecha: string | null;
  nombreArchivo: string;
  tipoMime: string;
  tamano: number;
  fechaSubida: string;
  usuario: Persona;
}
export interface Gasto {
  id: number;
  idProyecto: number;
  categoria: { id: number; nombre: string; area: string; cobertura: string };
  concepto: { id: number; codigo: string; nombre: string; tipoGasto: string; metodo: string };
  metodo: 'DIRECTO' | 'HORAS' | 'DISTRIBUCION';
  descripcion: string;
  proveedor: string | null;
  responsable: string | null;
  origen: 'ESTIMADO' | 'NO_PREVISTO';
  estado: 'ESTIMADO' | 'CONFIRMADO' | 'EJECUTADO' | 'NO_EJECUTADO' | 'CANCELADO';
  moneda: string;
  condicionTributaria: string;
  tasaIva: string | null;
  porcentajeAcreditable: string | null;
  deducibleRenta?: boolean;
  estimado: { cantidad: string | null; precioUnitario: string | null; monto: string | null; importe: string; baseImponible: string; iva: string; creditoPotencial: string; creditoSegunGasto: string; tipoCambio: string | null; importeGs: string | null };
  distribucion: { base: string; porcentaje: string | null; montoPool: string | null; volumenTotal: string | null; montoBase: string | null; politica: { id: number; version: number; descripcion: string; vigenteDesde: string; documentoSustento: string | null } | null } | null;
  real: { cantidad: string | null; precioUnitario: string | null; monto: string | null; importe: string | null; baseImponible: string | null; iva: string | null; creditoPotencial: string | null; tipoCambio: string | null; fecha: string | null; importeGs: string | null; registradoPor: Persona | null; fechaRegistro: string | null } | null;
  desviacion: Desviacion;
  horas: LineaHoras[];
  documentos: Documento[];
  justificacion: string | null;
  revision: { estado: 'NINGUNA' | 'PENDIENTE' | 'REVISADA'; motivo: string | null; comentario: string | null; revisadoPor: Persona | null; fecha: string | null };
  observaciones: string | null;
  version: number;
  auditoria: { creadoPor: Persona | null; fechaCreacion: string; actualizadoPor: Persona | null; fechaActualizacion: string; confirmadoPor: Persona | null; fechaConfirmacion: string | null };
}
export interface TotalArea {
  area: string;
  estimado: string;
  real: string;
  desviacion: Desviacion;
}
export interface Totales {
  areas: TotalArea[];
  estimado: string;
  real: string;
  desviacion: Desviacion;
  excluidoPorAdministracion: string;
  iva: string;
  creditoPotencial: string;
  creditoSegunGasto: string;
  conReal: boolean;
}
export interface VistaIndirectos {
  proyecto: { id: number; codigoProyecto: string; nombre: string; estado: string };
  etapa: { estimacionHabilitada: boolean; realHabilitada: boolean; cierre: { estado: string; fechaCierre?: string | null; fechaReapertura?: string | null; motivoReapertura?: string | null } };
  referencia: { idPlanilla: number | null; planilla: string | null; tipoCambio: string; costoDirecto: { PYG: string; USD: string }; precioVentaNeto: { moneda: string; importe: string } | null };
  monedaTotales: string;
  totales: Totales;
  gastos: Gasto[];
  advertencias: { codigo: string; mensaje: string; gastos?: number[] }[];
  permisos: { verCostoLaboral: boolean; cerrar: boolean; areas: string[] };
}
export interface FilaComparacion {
  id: number;
  descripcion: string;
  categoria: string;
  estimado: string | null;
  real: string | null;
  justificacion: string | null;
}
export interface Comparacion {
  moneda: string;
  congelado?: boolean;
  fechaCierre?: string;
  totales: Totales;
  indicadores: {
    porcentajeDesviacion: string | null;
    categoriaMayorDesviacion: { area: string; nombre: string; desviacion: Desviacion } | null;
    recursosMayorConsumo: { recurso: string; horasEstimadas: string; horasReales: string }[];
    noPrevistos: FilaComparacion[];
    noEjecutados: FilaComparacion[];
  };
  efectoEnResultado: {
    analisis: { id: number; codigo: string; estado: string };
    gastosIndirectosDelAnalisis: string | null;
    costoTotalProyectado: string | null;
    participacionEstimada: string | null;
    participacionReal: string | null;
    utilidadAntesImpuestosProyectada: string;
    utilidadAntesImpuestosFinal: string;
    utilidadNetaProyectada: string;
    utilidadNetaFinal: string;
    diferenciaUtilidad: string;
    diferenciaUtilidadNeta: string;
  } | null;
  gastos: (FilaComparacion & { area: string; origen: string; estado: string; desviacion: Desviacion })[];
}
export interface FilaConsolidado {
  clave: string;
  estimado: string;
  real: string | null;
  desviacion: Desviacion;
}
export interface Consolidado {
  moneda: string;
  gastos: number;
  porCategoria: FilaConsolidado[];
  porDepartamento: FilaConsolidado[];
  porTipoProyecto: FilaConsolidado[];
  porPeriodo: FilaConsolidado[];
  porProyecto: FilaConsolidado[];
  advertencias: string[];
}

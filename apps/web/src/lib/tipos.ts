// Tipos de las respuestas de la API usados por la interfaz (los importes llegan como string decimal).
export type Dec = string;

export interface Pagina<T> {
  datos: T[];
  total: number;
  page: number;
  pageSize: number;
  paginas: number;
}

export interface Perfil {
  id: number;
  nombre: string;
  apellido: string;
  email: string;
  estado: string;
  debeCambiarPassword: boolean;
  mfaHabilitado: boolean;
  rolesGlobales: { id: number; codigo: string; nombre: string }[];
  permisos: string[];
  codigosRecuperacionRestantes: number;
}

export interface Empresa {
  id: number;
  razonSocial: string;
  nombreComercial: string | null;
  ruc: string;
  direccion: string | null;
  telefono: string | null;
  correo: string | null;
  estado: 'ACTIVO' | 'INACTIVO';
  fechaCreacion: string;
  fechaActualizacion: string;
  _count?: { proyectos: number };
  proyectosActivos?: number;
}

export interface TipoVenta {
  id: number;
  codigo: 'LICITACION' | 'VENTA_PRIVADA';
  nombre: string;
}
export interface Entidad {
  id: number;
  nombre: string;
  estado: string;
}

export interface Venta {
  id: number;
  idTipoVenta: number;
  idEntidad: number | null;
  numeroReferencia: string | null;
  nombreProceso: string;
  fechaPublicacion: string | null;
  fechaCierre: string | null;
  montoReferencial: Dec | null;
  monedaMonto: 'USD' | 'PYG' | null;
  estado: string;
  observaciones: string | null;
  tipoVenta: TipoVenta;
  entidad: Entidad | null;
  proyectos?: { id: number; codigoProyecto: string; nombre: string }[];
}

export interface PlanillaResumen {
  id: number;
  codigoPlanilla: string;
  version: number;
  estado: string;
  costoTotal: Dec;
  fechaAprobacion: string | null;
  fechaActualizacion: string;
}

export interface UsuarioMin {
  id: number;
  nombre: string;
  apellido: string;
  email?: string;
}

export interface Proyecto {
  id: number;
  idEmpresa: number;
  idVenta: number | null;
  idPerfilEntidad: number | null;
  codigoProyecto: string;
  nombre: string;
  descripcion: string | null;
  fechaInicio: string | null;
  fechaCierre: string | null;
  estado: string;
  prioridad: string;
  observaciones: string | null;
  idResponsable: number | null;
  fechaCreacion: string;
  fechaActualizacion: string;
  empresa: { id: number; razonSocial: string; nombreComercial?: string | null };
  venta: (Partial<Venta> & { id: number; nombreProceso: string; tipoVenta: TipoVenta; entidad: { nombre: string } | null }) | null;
  responsable: UsuarioMin | null;
  creador?: UsuarioMin;
  cantidadPlanillas: number;
  planillaActiva: PlanillaResumen | null;
  miembros?: { idUsuario: number; idRol: number; usuario: UsuarioMin; rol: { id: number; codigo: string; nombre: string } }[];
  permisos?: string[];
}

export interface Componente {
  id: number;
  codigoComponente: string;
  descripcion: string;
  tipoComponente: 'BIEN' | 'SERVICIO';
  modoCosto: 'DIRECTO' | 'POR_RECURSOS' | null;
  costoUnitarioReferencia: Dec;
  monedaReferencia: 'USD' | 'PYG';
  rubroCosto: string;
  condicionIva: 'GRAVADO' | 'EXENTO' | 'NO_GRAVADO';
  tasaIva: Dec;
  porcentajeCreditoFiscal: Dec | null;
  idUnidadMedida: number;
  idMarca: number | null;
  modelo: string | null;
  idPaisProcedencia: number | null;
  idDistribuidor: number | null;
  estado: 'ACTIVO' | 'INACTIVO';
  fechaActualizacion: string;
  marca: { id: number; nombre: string } | null;
  unidadMedida: { id: number; nombre: string; abreviatura: string };
  distribuidor: { id: number; razonSocial: string } | null;
  paisProcedencia: { id: number; nombre: string; codigo: string } | null;
  _count?: { precios: number; recursos: number; usosEnPlanillas: number };
  precios?: Precio[];
  /** Composición de un servicio por recursos: recurso del catálogo (idRecursoInterno) o componente heredado (idRecurso). */
  recursos?: {
    id: number;
    idRecurso: number | null;
    idRecursoInterno: number | null;
    cantidad: Dec;
    recurso: Componente | null;
    recursoInterno: { id: number; codigo: string; nombre: string; tipo: string; estado: string; unidadMedida: { abreviatura: string } | null } | null;
  }[];
  usadoComoRecursoEn?: { servicio: { id: number; codigoComponente: string; descripcion: string } }[];
  desglose?: {
    error?: string;
    costoUnitarioUsd?: Dec;
    tipoCambio?: { valor: Dec; fecha: string } | null;
    hojas?: { clase: 'RECURSO' | 'COMPONENTE'; tipoRecurso: string | null; id: number; codigo: string; descripcion: string; unidad: string; cantidad: Dec; moneda: string; costoOriginal: Dec; costoUsd: Dec; subtotalUsd: Dec }[];
  } | null;
}

export interface Precio {
  id: number;
  idDistribuidor: number;
  codigoProveedor: string | null;
  /** Costo total bruto de adquisición (precio de origen + adicionales + IVA adicional). */
  costoAdquisicion: Dec;
  moneda: 'USD' | 'PYG';
  vigenteDesde: string;
  vigenteHasta: string | null;
  estado: string;
  distribuidor: { id: number; razonSocial: string };
}

export type EstadoCosto = 'CONFIRMADO' | 'ESTIMADO' | 'PENDIENTE_REVISION';

export interface ConceptoAdquisicion {
  id: number;
  orden: number;
  descripcion: string;
  categoria: string;
  tipoCalculo: string;
  importe: Dec | null;
  moneda: 'USD' | 'PYG';
  tipoCambio: Dec | null;
  fechaTipoCambio: string | null;
  fuenteTipoCambio: string | null;
  base: string | null;
  porcentaje: Dec | null;
  formula: string | null;
  ivaCondicion: string;
  ivaTasa: Dec;
  ivaModo: string;
  ivaAcreditabilidad: string;
  ivaPorcentajeAcreditable: Dec | null;
  proveedorResponsable: string | null;
  documentoRespaldo: string | null;
  observaciones: string | null;
  estado: string;
  importeCalculado: Dec;
  ivaCalculado: Dec;
  creditoCalculado: Dec;
  totalCalculado: Dec;
  computado: boolean;
}

/** Alternativa de adquisición: cómo y a qué costo se adquiere un bien o servicio. */
export interface Alternativa extends Precio {
  idComponente: number;
  nombre: string | null;
  modalidad: string | null;
  codigoIncoterm: string | null;
  lugarConvenido: string | null;
  idPaisOrigen: number | null;
  precioBrutoOrigen: Dec;
  ivaCondicion: string;
  ivaTasa: Dec;
  ivaModo: string;
  ivaAcreditabilidad: string;
  ivaPorcentajeAcreditable: Dec | null;
  metodoCostos: 'DETALLADO' | 'ESTIMACION_PORCENTUAL' | 'ESTIMACION_IMPORTE_FIJO';
  porcentajeEstimacion: Dec | null;
  importeEstimacion: Dec | null;
  totalAdicionales: Dec;
  ivaContenido: Dec;
  ivaAdicional: Dec;
  creditoReconocido: Dec;
  costoEconomico: Dec;
  importeEstimado: Dec;
  estadoCosto: EstadoCosto;
  pendienteRevision: boolean;
  preferida: boolean;
  observaciones: string | null;
  detalleCalculo: ResultadoAdquisicionApi | null;
  incoterm: { codigo: string; nombre: string } | null;
  paisOrigen: { id: number; nombre: string; codigo: string } | null;
  conceptos: ConceptoAdquisicion[];
  _count?: { usosEnPlanillas: number };
}

export interface ResultadoAdquisicionApi {
  moneda: string;
  precioOrigen: string;
  precio: { importe: string; ivaIncluido: string; ivaAdicional: string; iva: string; credito: string; total: string };
  metodo: string;
  estimacion: { activa: boolean; tipo: 'PORCENTAJE' | 'IMPORTE_FIJO' | null; porcentaje: string | null; importe: string | null; diferenciaConDetalle: string | null };
  conceptos: { descripcion: string; categoria: string; grupo: string; estado: string; computado: boolean; motivoNoComputado: string | null; origen: string; importe: string; iva: string; credito: string; total: string }[];
  porGrupo: Record<string, string>;
  totalAdicionales: string;
  ivaContenido: string;
  ivaAdicional: string;
  ivaTotal: string;
  creditoReconocido: string;
  costoTotalBruto: string;
  costoEconomico: string;
  importeEstimado: string;
  estadoCosto: EstadoCosto;
  advertencias: string[];
}

export interface LineaPlanilla {
  id: number;
  idItem: number;
  /** COMPONENTE: bien o servicio del catálogo maestro; RECURSO: recurso del catálogo de recursos (costo directo). */
  tipoLinea: 'COMPONENTE' | 'RECURSO';
  idComponente: number | null;
  idRecursoInterno: number | null;
  tipoRecursoSnapshot: string | null;
  orden: number;
  cantidad: Dec;
  codigoSnapshot: string;
  tipoSnapshot: 'BIEN' | 'SERVICIO';
  descripcionSnapshot: string;
  marcaSnapshot: string | null;
  modeloSnapshot: string | null;
  idDistribuidor: number | null;
  distribuidorSnapshot: string | null;
  unidadMedidaSnapshot: string;
  monedaOriginal: 'USD' | 'PYG';
  costoUnitarioOriginal: Dec;
  costoUnitarioSnapshot: Dec;
  costoModificado: boolean;
  monedaCatalogo: string;
  costoUnitarioCatalogo: Dec;
  fechaCosto: string;
  registroOportunidad: boolean;
  numeroRegistro: string | null;
  costoTotal: Dec;
  /** Consolidación en guaraníes (servidor): unitario y subtotal de la línea, 0 decimales. */
  costoUnitarioLocal: Dec;
  costoTotalLocal: Dec;
  ivaIncluidoLocal: Dec | null;
  // Desglose tributario (costo con IVA incluido)
  rubroCosto: string | null;
  condicionIva: 'GRAVADO' | 'EXENTO' | 'NO_GRAVADO' | null;
  tasaIva: Dec | null;
  porcentajeCreditoFiscal: Dec | null;
  baseImponible: Dec | null;
  ivaIncluido: Dec | null;
  creditoFiscal: Dec | null;
  costoEconomico: Dec | null;
  // Snapshot de la alternativa de adquisición (importes unitarios en la moneda original)
  idAlternativa: number | null;
  modalidadSnapshot: string | null;
  incotermSnapshot: string | null;
  lugarConvenidoSnapshot: string | null;
  precioOrigenSnapshot: Dec | null;
  costosAdicionalesSnapshot: Dec | null;
  ivaUnitarioSnapshot: Dec | null;
  creditoUnitarioSnapshot: Dec | null;
  costoEconomicoUnitarioSnapshot: Dec | null;
  estadoCosto: EstadoCosto | null;
  composicionSnapshot: (Record<string, unknown> & { nombre?: string | null; proveedor?: string; conceptos?: { descripcion: string; categoria: string; total: string; iva: string; credito: string; computado: boolean; estado: string }[] }) | null;
  recursos: {
    id: number;
    idRecursoInterno: number | null;
    tipoRecursoSnapshot: string | null;
    /** ESTANDAR: copiado de la composición del servicio; AGREGADO: incorporado en la planilla. */
    origen: 'ESTANDAR' | 'AGREGADO';
    cantidadOriginal: Dec | null;
    eliminado: boolean;
    codigoSnapshot: string;
    descripcionSnapshot: string;
    unidadMedidaSnapshot: string;
    cantidad: Dec;
    monedaOriginal: string;
    costoUnitarioOriginal: Dec;
    costoUnitarioUsd: Dec;
    costoTotalUsd: Dec;
  }[];
}

export interface ItemPlanilla {
  id: number;
  numeroItem: number;
  codigoItem: string;
  descripcion: string;
  observaciones: string | null;
  registroOportunidad: 'NINGUNO' | 'PARCIAL' | 'TOTAL';
  estado: 'ACTIVO' | 'EXCLUIDO';
  costoTotal: Dec;
  costoTotalLocal: Dec;
  // Presentación contractual (independiente de las unidades de los componentes)
  idUnidadContractual: number | null;
  idPresentacion: number | null;
  unidadContractualSnapshot: string | null;
  presentacionSnapshot: string | null;
  cantidadContractual: Dec;
  unidadEditadaManual: boolean;
  advertenciaPerfil: string | null;
  componentes: LineaPlanilla[];
}

export type VisualizacionMoneda = 'AMBAS' | 'MONEDA_ADQUISICION' | 'GUARANIES';

export interface Presentacion {
  id: number;
  nombre: string;
  abreviatura: string;
  estado: 'ACTIVO' | 'INACTIVO';
}

export interface PerfilEntidad {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  fuenteDocumental: string | null;
  vigenciaDesde: string | null;
  vigenciaHasta: string | null;
  estadoValidacion: 'PENDIENTE_VALIDACION' | 'VALIDADO';
  reglasValidacion: string | null;
  estado: 'ACTIVO' | 'INACTIVO';
  combinaciones: { id: number; idUnidad: number; idPresentacion: number; predeterminada: boolean; unidad: { id: number; nombre: string; abreviatura: string }; presentacion: { id: number; nombre: string; abreviatura: string } }[];
  _count?: { proyectos: number; entidades: number };
}

export interface BaseCalculo {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  estrategia: string;
}

export interface CostoAdmin {
  id: number;
  categoria: 'GESTION' | 'ADMIN_EXTERNO' | 'ADMIN_INTERNO';
  orden: number;
  descripcion: string;
  tipoCalculo: 'IMPORTE_FIJO' | 'PORCENTAJE' | 'MANUAL';
  porcentaje: Dec | null;
  idBaseCalculo: number | null;
  montoBase: Dec | null;
  importe: Dec;
  observaciones: string | null;
  baseCalculo: BaseCalculo | null;
}

export interface Planilla {
  id: number;
  idProyecto: number;
  /** Controles de duplicación (§11): servicios repetidos, recurso directo y en servicio, horas directas e indirectas. */
  advertenciasDuplicacion?: { codigo: string; idItem: number | null; mensaje: string }[];
  codigoPlanilla: string;
  nombre: string;
  version: number;
  estado: 'BORRADOR' | 'EN_REVISION' | 'APROBADA' | 'REEMPLAZADA' | 'ANULADA';
  tipoCambio: Dec;
  fechaTipoCambio: string;
  fuenteTipoCambio: string | null;
  monedaConsolidacion: string;
  visualizacionMoneda: VisualizacionMoneda;
  /** POR_LINEA = suma de subtotales en Gs; CONVERSION_DEL_TOTAL = planillas anteriores a la consolidación por línea. */
  consolidacionLocal: 'POR_LINEA' | 'CONVERSION_DEL_TOTAL';
  totalesLocales: {
    moneda: string;
    costoEjecucion: Dec;
    costoGrupoComponentes: Dec;
    costoGrupoServicios: Dec;
    costoGrupoOtros: Dec;
    baseImponible: Dec;
    ivaIncluido: Dec;
    costoConfirmado: Dec;
    costoEstimado: Dec;
  };
  analisisSincronizados?: string[];
  costoComponentes: Dec;
  costoGestiones: Dec;
  costoAdministrativoExterno: Dec;
  costoAdministrativoInterno: Dec;
  costoTotal: Dec;
  costoTotalLocal: Dec;
  costoBienes: Dec;
  costoServicios: Dec;
  // Reingeniería: costo de ejecución con IVA incluido y su desglose
  /** Calidad del costo: pendiente = costoEjecucion − costoConfirmado − costoEstimado. */
  costoConfirmado: Dec;
  costoEstimado: Dec;
  modeloCalculo: 'LEGACY_V1' | 'EJECUCION_V2';
  costoEjecucion: Dec;
  costoGrupoComponentes: Dec;
  costoGrupoServicios: Dec;
  costoGrupoOtros: Dec;
  baseImponible: Dec;
  ivaIncluido: Dec;
  creditoFiscal: Dec;
  ivaNoRecuperable: Dec;
  costoEconomico: Dec;
  lineasSinCredito: number;
  avisos?: string[];
  actualizacion?: { lineasActualizadas: number; lineasOmitidas: { idLinea: number; codigo: string; motivo: string }[] };
  observaciones: string | null;
  revision: number;
  fechaCreacion: string;
  fechaActualizacion: string;
  fechaAprobacion: string | null;
  motivoAnulacion: string | null;
  fechaAnulacion: string | null;
  creador: UsuarioMin;
  aprobador: UsuarioMin | null;
  anulador: UsuarioMin | null;
  proyecto: {
    id: number;
    codigoProyecto: string;
    nombre: string;
    empresa: { id: number; razonSocial: string };
    idPerfilEntidad: number | null;
    perfilEntidad: { id: number; codigo: string; nombre: string; estadoValidacion: string; combinaciones: { idUnidad: number; idPresentacion: number; predeterminada: boolean }[] } | null;
    venta: { id: number; nombreProceso: string; montoReferencial: Dec | null; monedaMonto: string | null; tipoVenta: TipoVenta; entidad: Entidad | null } | null;
  };
  items: ItemPlanilla[];
  costosAdmin: CostoAdmin[];
  versiones: { id: number; version: number; estado: string; costoTotal: Dec; fechaCreacion: string; fechaAprobacion: string | null; creador: UsuarioMin }[];
  esUltimaVersion: boolean;
  permisos?: string[];
}

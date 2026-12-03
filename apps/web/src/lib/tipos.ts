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
  recursos?: { id: number; idRecurso: number; cantidad: Dec; recurso: Componente }[];
  usadoComoRecursoEn?: { servicio: { id: number; codigoComponente: string; descripcion: string } }[];
  desglose?: {
    error?: string;
    costoUnitarioUsd?: Dec;
    tipoCambio?: { valor: Dec; fecha: string } | null;
    hojas?: { id: number; codigo: string; descripcion: string; unidad: string; cantidad: Dec; moneda: string; costoOriginal: Dec; costoUsd: Dec; subtotalUsd: Dec }[];
  } | null;
}

export interface Precio {
  id: number;
  idDistribuidor: number;
  codigoProveedor: string | null;
  costoAdquisicion: Dec;
  moneda: 'USD' | 'PYG';
  vigenteDesde: string;
  vigenteHasta: string | null;
  estado: string;
  distribuidor: { id: number; razonSocial: string };
}

export interface LineaPlanilla {
  id: number;
  idItem: number;
  idComponente: number;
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
  // Desglose tributario (costo con IVA incluido)
  rubroCosto: string | null;
  condicionIva: 'GRAVADO' | 'EXENTO' | 'NO_GRAVADO' | null;
  tasaIva: Dec | null;
  porcentajeCreditoFiscal: Dec | null;
  baseImponible: Dec | null;
  ivaIncluido: Dec | null;
  creditoFiscal: Dec | null;
  costoEconomico: Dec | null;
  recursos: {
    id: number;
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
  componentes: LineaPlanilla[];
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
  codigoPlanilla: string;
  nombre: string;
  version: number;
  estado: 'BORRADOR' | 'EN_REVISION' | 'APROBADA' | 'REEMPLAZADA' | 'ANULADA';
  tipoCambio: Dec;
  fechaTipoCambio: string;
  costoComponentes: Dec;
  costoGestiones: Dec;
  costoAdministrativoExterno: Dec;
  costoAdministrativoInterno: Dec;
  costoTotal: Dec;
  costoTotalLocal: Dec;
  costoBienes: Dec;
  costoServicios: Dec;
  // Reingeniería: costo de ejecución con IVA incluido y su desglose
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
    venta: { id: number; nombreProceso: string; montoReferencial: Dec | null; monedaMonto: string | null; tipoVenta: TipoVenta; entidad: Entidad | null } | null;
  };
  items: ItemPlanilla[];
  costosAdmin: CostoAdmin[];
  versiones: { id: number; version: number; estado: string; costoTotal: Dec; fechaCreacion: string; fechaAprobacion: string | null; creador: UsuarioMin }[];
  esUltimaVersion: boolean;
  permisos?: string[];
}

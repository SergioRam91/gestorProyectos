// Enumeraciones del dominio. Deben coincidir con los enums de Prisma (apps/api/prisma/schema.prisma).

export const EstadoRegistro = ['ACTIVO', 'INACTIVO'] as const;
export type EstadoRegistro = (typeof EstadoRegistro)[number];

export const EstadoProyecto = [
  'IDENTIFICADO',
  'PREVENTA',
  'PROPUESTA_PRESENTADA',
  'ADJUDICADO',
  'EN_EJECUCION',
  'CERRADO',
  'PERDIDO',
  'CANCELADO',
] as const;
export type EstadoProyecto = (typeof EstadoProyecto)[number];
/** Estados que cuentan como "en preventa" en el dashboard. */
export const ESTADOS_PREVENTA: EstadoProyecto[] = ['IDENTIFICADO', 'PREVENTA'];
/** Estados que no cuentan como proyecto activo. */
export const ESTADOS_PROYECTO_INACTIVO: EstadoProyecto[] = ['CERRADO', 'PERDIDO', 'CANCELADO'];

export const PrioridadProyecto = ['BAJA', 'MEDIA', 'ALTA', 'CRITICA'] as const;
export type PrioridadProyecto = (typeof PrioridadProyecto)[number];

export const EstadoVenta = [
  'EN_ANALISIS',
  'PUBLICADA',
  'EN_PREPARACION',
  'PRESENTADA',
  'ADJUDICADA',
  'NO_ADJUDICADA',
  'DESIERTA',
  'CANCELADA',
] as const;
export type EstadoVenta = (typeof EstadoVenta)[number];

export const EstadoUsuario = ['PENDIENTE_MFA', 'ACTIVO', 'BLOQUEADO', 'INACTIVO'] as const;
export type EstadoUsuario = (typeof EstadoUsuario)[number];

export const TipoComponente = ['BIEN', 'SERVICIO'] as const;
export type TipoComponente = (typeof TipoComponente)[number];

export const ModoCostoServicio = ['DIRECTO', 'POR_RECURSOS'] as const;
export type ModoCostoServicio = (typeof ModoCostoServicio)[number];

export const EstadoPlanilla = ['BORRADOR', 'EN_REVISION', 'APROBADA', 'REEMPLAZADA', 'ANULADA'] as const;
export type EstadoPlanilla = (typeof EstadoPlanilla)[number];

export const EstadoItem = ['ACTIVO', 'EXCLUIDO'] as const;
export type EstadoItem = (typeof EstadoItem)[number];

export const RegistroOportunidadItem = ['NINGUNO', 'PARCIAL', 'TOTAL'] as const;
export type RegistroOportunidadItem = (typeof RegistroOportunidadItem)[number];

export const CategoriaCostoAdmin = ['GESTION', 'ADMIN_EXTERNO', 'ADMIN_INTERNO'] as const;
export type CategoriaCostoAdmin = (typeof CategoriaCostoAdmin)[number];

export const TipoCalculoAdmin = ['IMPORTE_FIJO', 'PORCENTAJE', 'MANUAL'] as const;
export type TipoCalculoAdmin = (typeof TipoCalculoAdmin)[number];

export const EstrategiaBase = [
  'COSTO_COMPONENTES',
  'COSTO_BIENES',
  'COSTO_SERVICIOS',
  'SUBTOTAL_CON_GESTIONES',
  'SUBTOTAL_CON_EXTERNOS',
  'MONTO_REFERENCIAL_VENTA',
  'MONTO_MANUAL',
] as const;
export type EstrategiaBase = (typeof EstrategiaBase)[number];


// ------------------------------------------------------------ Reingeniería financiera
/** Modelo de cálculo de la planilla: LEGACY_V1 (sumaba administración y pólizas al costo) o EJECUCION_V2. */
export const ModeloCalculoPlanilla = ['LEGACY_V1', 'EJECUCION_V2'] as const;
export type ModeloCalculoPlanilla = (typeof ModeloCalculoPlanilla)[number];

/** Rubro del costo de ejecución; agrupa en componentes / servicios / otros. */
export const RubroCosto = [
  'BIEN', 'EQUIPO', 'HARDWARE', 'LICENCIA',
  'SERVICIO', 'MANO_OBRA', 'INSTALACION', 'CONFIGURACION',
  'TRANSPORTE', 'VIATICOS', 'CONSUMIBLES', 'OTRO',
] as const;
export type RubroCosto = (typeof RubroCosto)[number];
export const GrupoCosto = ['COMPONENTES', 'SERVICIOS', 'OTROS'] as const;
export type GrupoCosto = (typeof GrupoCosto)[number];
export const GRUPO_DE_RUBRO: Record<RubroCosto, GrupoCosto> = {
  BIEN: 'COMPONENTES', EQUIPO: 'COMPONENTES', HARDWARE: 'COMPONENTES', LICENCIA: 'COMPONENTES',
  SERVICIO: 'SERVICIOS', MANO_OBRA: 'SERVICIOS', INSTALACION: 'SERVICIOS', CONFIGURACION: 'SERVICIOS',
  TRANSPORTE: 'OTROS', VIATICOS: 'OTROS', CONSUMIBLES: 'OTROS', OTRO: 'OTROS',
};

export const CondicionIva = ['GRAVADO', 'EXENTO', 'NO_GRAVADO'] as const;
export type CondicionIva = (typeof CondicionIva)[number];

export const TratamientoCredito = ['SEGUN_COMPONENTES', 'PORCENTAJE_UNIFORME', 'SIN_CREDITO'] as const;
export type TratamientoCredito = (typeof TratamientoCredito)[number];

export const ModoAnalisis = ['UTILIDAD_DESEADA', 'PRESUPUESTO_CLIENTE'] as const;
export type ModoAnalisis = (typeof ModoAnalisis)[number];

export const CriterioUtilidad = ['NETO_SOBRE_PRECIO_NETO', 'NETO_SOBRE_PRECIO_BRUTO', 'SOBRE_COSTO_ECONOMICO', 'UTILIDAD_ABSOLUTA'] as const;
export type CriterioUtilidad = (typeof CriterioUtilidad)[number];

export const TipoEscenario = ['CONSERVADOR', 'ESPERADO', 'OPTIMISTA', 'PRESUPUESTO_CLIENTE', 'PRECIO_MINIMO', 'OTRO'] as const;
export type TipoEscenario = (typeof TipoEscenario)[number];

export const EstadoAnalisis = ['BORRADOR', 'APROBADO', 'REEMPLAZADO', 'ANULADO'] as const;
export type EstadoAnalisis = (typeof EstadoAnalisis)[number];

export const ModalidadPoliza = ['PCT_PRECIO_BRUTO', 'PCT_PRECIO_NETO', 'PCT_MONTO_ASEGURADO', 'IMPORTE_FIJO', 'COTIZACION', 'MANUAL'] as const;
export type ModalidadPoliza = (typeof ModalidadPoliza)[number];

export const BaseRetencionIva = ['IVA_DEBITO', 'PRECIO_VENTA_NETO', 'PRECIO_VENTA_BRUTO', 'MONTO_MANUAL'] as const;
export type BaseRetencionIva = (typeof BaseRetencionIva)[number];

export const BaseRetencionDncp = ['PRECIO_VENTA_NETO', 'PRECIO_VENTA_BRUTO', 'MONTO_MANUAL'] as const;
export type BaseRetencionDncp = (typeof BaseRetencionDncp)[number];

export const TratamientoDncp = ['RETENCION_RECUPERABLE', 'GASTO_DEFINITIVO'] as const;
export type TratamientoDncp = (typeof TratamientoDncp)[number];

export const BaseRenta = ['RESULTADO_ANTES_IMPUESTOS', 'PRECIO_VENTA_NETO', 'MONTO_MANUAL'] as const;
export type BaseRenta = (typeof BaseRenta)[number];

export const ModalidadConcepto = ['IMPORTE_FIJO', 'PCT_PRECIO_BRUTO', 'PCT_PRECIO_NETO'] as const;
export type ModalidadConcepto = (typeof ModalidadConcepto)[number];

export const ClasificacionConcepto = ['COSTO_DEFINITIVO', 'IMPUESTO_DEFINITIVO'] as const;
export type ClasificacionConcepto = (typeof ClasificacionConcepto)[number];

/** Bases invariables por requerimiento (no configurables). */
export const BASE_ADMIN_INTERNO = 'PRECIO_VENTA_BRUTO';
export const BASE_ADMIN_EXTERNO = 'PRECIO_VENTA_NETO';

export const MONEDA_CALCULO = 'USD';
export const MONEDA_LOCAL = 'PYG';

/** Etiquetas legibles para la interfaz. */
export const ETIQUETAS: Record<string, string> = {
  ACTIVO: 'Activo',
  INACTIVO: 'Inactivo',
  IDENTIFICADO: 'Identificado',
  PREVENTA: 'Preventa',
  PROPUESTA_PRESENTADA: 'Propuesta presentada',
  ADJUDICADO: 'Adjudicado',
  EN_EJECUCION: 'En ejecución',
  CERRADO: 'Cerrado',
  PERDIDO: 'Perdido',
  CANCELADO: 'Cancelado',
  BAJA: 'Baja',
  MEDIA: 'Media',
  ALTA: 'Alta',
  CRITICA: 'Crítica',
  EN_ANALISIS: 'En análisis',
  PUBLICADA: 'Publicada',
  EN_PREPARACION: 'En preparación',
  PRESENTADA: 'Presentada',
  ADJUDICADA: 'Adjudicada',
  NO_ADJUDICADA: 'No adjudicada',
  DESIERTA: 'Desierta',
  CANCELADA: 'Cancelada',
  PENDIENTE_MFA: 'Pendiente MFA',
  BLOQUEADO: 'Bloqueado',
  BIEN: 'Bien',
  SERVICIO: 'Servicio',
  DIRECTO: 'Costo directo',
  POR_RECURSOS: 'Por recursos',
  BORRADOR: 'Borrador',
  EN_REVISION: 'En revisión',
  APROBADA: 'Aprobada',
  REEMPLAZADA: 'Reemplazada',
  ANULADA: 'Anulada',
  EXCLUIDO: 'Excluido',
  NINGUNO: 'Sin registro',
  PARCIAL: 'Parcial',
  TOTAL: 'Total',
  GESTION: 'Gestiones administrativas',
  ADMIN_EXTERNO: 'Administración externa',
  ADMIN_INTERNO: 'Administración interna',
  IMPORTE_FIJO: 'Importe fijo',
  PORCENTAJE: 'Porcentaje',
  MANUAL: 'Manual',
  COSTO_COMPONENTES: 'Costo de componentes',
  COSTO_BIENES: 'Costo de bienes',
  COSTO_SERVICIOS: 'Costo de servicios',
  SUBTOTAL_CON_GESTIONES: 'Componentes + gestiones',
  SUBTOTAL_CON_EXTERNOS: 'Componentes + gestiones + adm. externa',
  MONTO_REFERENCIAL_VENTA: 'Monto referencial de la venta',
  MONTO_MANUAL: 'Monto base manual',
  LEGACY_V1: 'Modelo anterior (incluía adm. y pólizas sobre costo)',
  EJECUCION_V2: 'Costo de ejecución',
  EQUIPO: 'Equipo', HARDWARE: 'Hardware', LICENCIA: 'Licencia',
  MANO_OBRA: 'Mano de obra', INSTALACION: 'Instalación', CONFIGURACION: 'Configuración', TRANSPORTE: 'Transporte',
  VIATICOS: 'Viáticos', CONSUMIBLES: 'Consumibles', OTRO: 'Otro',
  COMPONENTES: 'Componentes', SERVICIOS: 'Servicios', OTROS: 'Otros costos de ejecución',
  GRAVADO: 'Gravado', EXENTO: 'Exento', NO_GRAVADO: 'No gravado',
  SEGUN_COMPONENTES: 'Según cada componente', PORCENTAJE_UNIFORME: 'Porcentaje uniforme', SIN_CREDITO: 'Sin crédito fiscal',
  UTILIDAD_DESEADA: 'Precio por utilidad deseada', PRESUPUESTO_CLIENTE: 'Presupuesto del cliente',
  NETO_SOBRE_PRECIO_NETO: 'Utilidad neta / precio neto', NETO_SOBRE_PRECIO_BRUTO: 'Utilidad neta / precio bruto',
  SOBRE_COSTO_ECONOMICO: 'Rentabilidad sobre costo económico', UTILIDAD_ABSOLUTA: 'Utilidad absoluta',
  CONSERVADOR: 'Conservador', ESPERADO: 'Esperado', OPTIMISTA: 'Optimista', PRECIO_MINIMO: 'Precio mínimo aceptable',
  APROBADO: 'Aprobado', REEMPLAZADO: 'Reemplazado', ANULADO: 'Anulado',
  PCT_PRECIO_BRUTO: '% sobre precio bruto', PCT_PRECIO_NETO: '% sobre precio neto', PCT_MONTO_ASEGURADO: '% sobre monto asegurado',
  COTIZACION: 'Cotización de aseguradora',
  IVA_DEBITO: 'IVA débito', PRECIO_VENTA_NETO: 'Precio de venta neto', PRECIO_VENTA_BRUTO: 'Precio de venta bruto',
  RETENCION_RECUPERABLE: 'Retención recuperable', GASTO_DEFINITIVO: 'Gasto definitivo',
  RESULTADO_ANTES_IMPUESTOS: 'Resultado antes de impuestos',
  COSTO_DEFINITIVO: 'Costo definitivo', IMPUESTO_DEFINITIVO: 'Impuesto definitivo',
  INTERNA: 'Administración interna', EXTERNA: 'Administración externa',
};

export function etiqueta(valor: string | null | undefined): string {
  if (!valor) return '';
  return ETIQUETAS[valor] ?? valor;
}

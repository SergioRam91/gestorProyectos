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
};

export function etiqueta(valor: string | null | undefined): string {
  if (!valor) return '';
  return ETIQUETAS[valor] ?? valor;
}

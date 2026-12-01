/**
 * Regla única de "planilla activa" de un proyecto (usada por ficha, listados y dashboard):
 *   1. La APROBADA más reciente (por fecha de aprobación).
 *   2. Si no hay aprobadas, la versión no anulada ni reemplazada actualizada más recientemente.
 */
export interface PlanillaResumen {
  id: number;
  estado: string;
  fechaAprobacion: Date | null;
  fechaActualizacion: Date;
}

export function planillaActiva<T extends PlanillaResumen>(planillas: T[]): T | null {
  const aprobadas = planillas
    .filter((p) => p.estado === 'APROBADA')
    .sort((a, b) => (b.fechaAprobacion?.getTime() ?? 0) - (a.fechaAprobacion?.getTime() ?? 0));
  if (aprobadas.length) return aprobadas[0];
  const vigentes = planillas
    .filter((p) => p.estado === 'BORRADOR' || p.estado === 'EN_REVISION')
    .sort((a, b) => b.fechaActualizacion.getTime() - a.fechaActualizacion.getTime());
  return vigentes[0] ?? null;
}

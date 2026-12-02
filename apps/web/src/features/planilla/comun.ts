'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError, mensajeError } from '@/lib/api';
import type { Planilla } from '@/lib/tipos';

export type Cabeceras = Record<string, string>;

/**
 * Toda mutación del editor devuelve la planilla completa recalculada por el backend.
 * DEF-012: cada mutación envía la revisión que el usuario está viendo (If-Match). Si otro usuario
 * modificó la planilla entretanto, el backend responde 409 y se recarga la versión vigente.
 */
export function useMutacionPlanilla<V>(idPlanilla: number, fn: (v: V, h: Cabeceras) => Promise<Planilla>, exito?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: V) => {
      const rev = qc.getQueryData<Planilla>(['planilla', idPlanilla])?.revision;
      return fn(v, rev !== undefined ? { 'if-match': String(rev) } : {});
    },
    onSuccess: (p) => {
      qc.setQueryData<Planilla>(['planilla', idPlanilla], (prev) => ({ ...p, permisos: prev?.permisos ?? p.permisos }));
      if (p.id !== idPlanilla) qc.invalidateQueries({ queryKey: ['planilla', p.id] });
      qc.invalidateQueries({ queryKey: ['costeo-proyecto', p.idProyecto] });
      if (exito) toast.success(exito);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.codigo === 'REVISION_DESACTUALIZADA') {
        qc.invalidateQueries({ queryKey: ['planilla', idPlanilla] });
        toast.warning('Otro usuario modificó la planilla. Se cargó la versión vigente: revise y repita el cambio.');
      } else {
        toast.error(mensajeError(e));
      }
    },
  });
}

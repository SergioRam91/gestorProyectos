'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Planilla } from '@/lib/tipos';

/** Toda mutación del editor devuelve la planilla completa recalculada por el backend. */
export function useMutacionPlanilla<V>(idPlanilla: number, fn: (v: V) => Promise<Planilla>, exito?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (p) => {
      qc.setQueryData<Planilla>(['planilla', idPlanilla], (prev) => ({ ...p, permisos: prev?.permisos ?? p.permisos }));
      if (p.id !== idPlanilla) qc.invalidateQueries({ queryKey: ['planilla', p.id] });
      qc.invalidateQueries({ queryKey: ['costeo-proyecto', p.idProyecto] });
      if (exito) toast.success(exito);
    },
  });
}

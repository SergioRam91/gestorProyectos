'use client';
import { formatMonto } from '@erp/shared';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { mensajeError, put } from '@/lib/api';
import type { Planilla, VisualizacionMoneda } from '@/lib/tipos';
import { cn } from '@/lib/utils';

const OPCIONES: { valor: VisualizacionMoneda; texto: string; ayuda: string }[] = [
  { valor: 'MONEDA_ADQUISICION', texto: 'Moneda de adquisición', ayuda: 'Unitarios en la moneda cotizada; totales en USD (moneda de cálculo)' },
  { valor: 'GUARANIES', texto: 'Guaraníes', ayuda: 'Unitarios, subtotales y totales consolidados en Gs' },
  { valor: 'AMBAS', texto: 'Ambas', ayuda: 'Moneda de adquisición y equivalente en Gs' },
];

/**
 * Modalidad de visualización de moneda de la planilla. Es una preferencia de presentación (no cambia importes):
 * se guarda en la planilla y puede cambiarse en cualquier estado.
 */
export function SelectorMoneda({ planilla }: { planilla: Planilla }) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (v: VisualizacionMoneda) => put<Planilla>(`/planillas/${planilla.id}/visualizacion-moneda`, { visualizacionMoneda: v }),
    onSuccess: (p) => qc.setQueryData<Planilla>(['planilla', planilla.id], (prev) => ({ ...p, permisos: prev?.permisos ?? p.permisos })),
    onError: (e) => toast.error(mensajeError(e)),
  });
  return (
    <div role="radiogroup" aria-label="Moneda de visualización" className="inline-flex rounded-lg border bg-subtle p-0.5 text-xs">
      {OPCIONES.map((o) => {
        const activo = planilla.visualizacionMoneda === o.valor;
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={activo}
            title={o.ayuda}
            disabled={m.isPending}
            onClick={() => !activo && m.mutate(o.valor)}
            className={cn('rounded-md px-2.5 py-1 font-medium transition-colors', activo ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}
          >
            {o.texto}
          </button>
        );
      })}
    </div>
  );
}

/** Importe según la modalidad: USD (moneda de cálculo), Gs consolidado, o ambos (Gs debajo, atenuado). */
export function Importe({ usd, gs, modo, className, fuerte }: { usd: string | null | undefined; gs: string | null | undefined; modo: VisualizacionMoneda; className?: string; fuerte?: boolean }) {
  if (modo === 'GUARANIES') return <span className={cn('num whitespace-nowrap', fuerte && 'font-semibold', className)}>{formatMonto(gs, 'PYG')}</span>;
  if (modo === 'MONEDA_ADQUISICION') return <span className={cn('num whitespace-nowrap', fuerte && 'font-semibold', className)}>{formatMonto(usd)}</span>;
  return (
    <span className={cn('inline-flex flex-col items-end leading-tight', className)}>
      <span className={cn('num whitespace-nowrap', fuerte && 'font-semibold')}>{formatMonto(usd)}</span>
      <span className="num whitespace-nowrap text-[11px] text-muted-foreground">{formatMonto(gs, 'PYG')}</span>
    </span>
  );
}

export const tituloUnitario = (modo: VisualizacionMoneda) => (modo === 'GUARANIES' ? 'Costo unitario Gs' : modo === 'AMBAS' ? 'Costo unitario' : 'Costo unitario (moneda cotizada)');
export const tituloSubtotal = (modo: VisualizacionMoneda) => (modo === 'GUARANIES' ? 'Subtotal Gs' : modo === 'AMBAS' ? 'Subtotal USD / Gs' : 'Subtotal USD');

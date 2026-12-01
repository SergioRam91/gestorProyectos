import { cva, type VariantProps } from 'class-variance-authority';
import {
  Ban,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock,
  History,
  PauseCircle,
  Trophy,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { etiqueta } from '@erp/shared';
import { cn } from '@/lib/utils';

export const badgeVariants = cva('inline-flex items-center gap-1 rounded-full border px-2 py-px text-[11px] font-medium whitespace-nowrap [&_svg]:size-3', {
  variants: {
    tone: {
      neutral: 'border-border bg-muted text-muted-foreground',
      primary: 'border-transparent bg-primary-soft text-primary-soft-foreground',
      success: 'border-transparent bg-success-soft text-success',
      warning: 'border-transparent bg-warning-soft text-warning',
      danger: 'border-transparent bg-destructive-soft text-destructive',
      info: 'border-transparent bg-info-soft text-info',
      outline: 'border-border-strong text-foreground/80 bg-transparent',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export function Badge({ tone, className, children }: VariantProps<typeof badgeVariants> & { className?: string; children: React.ReactNode }) {
  return <span className={cn(badgeVariants({ tone }), className)}>{children}</span>;
}

type Tono = NonNullable<VariantProps<typeof badgeVariants>['tone']>;
const ESTADOS: Record<string, [Tono, LucideIcon]> = {
  BORRADOR: ['neutral', CircleDashed],
  EN_REVISION: ['warning', Clock],
  APROBADA: ['success', CheckCircle2],
  REEMPLAZADA: ['outline', History],
  ANULADA: ['danger', Ban],
  ACTIVO: ['success', CircleDot],
  INACTIVO: ['neutral', PauseCircle],
  PENDIENTE_MFA: ['warning', Clock],
  BLOQUEADO: ['danger', Ban],
  IDENTIFICADO: ['neutral', CircleDashed],
  PREVENTA: ['primary', CircleDot],
  PROPUESTA_PRESENTADA: ['info', Clock],
  ADJUDICADO: ['success', Trophy],
  EN_EJECUCION: ['success', CircleDot],
  CERRADO: ['outline', CheckCircle2],
  PERDIDO: ['danger', XCircle],
  CANCELADO: ['neutral', Ban],
  EN_ANALISIS: ['neutral', CircleDashed],
  PUBLICADA: ['info', CircleDot],
  EN_PREPARACION: ['primary', Clock],
  PRESENTADA: ['warning', Clock],
  ADJUDICADA: ['success', Trophy],
  NO_ADJUDICADA: ['danger', XCircle],
  DESIERTA: ['neutral', XCircle],
  CANCELADA: ['neutral', Ban],
};

/** Estado de negocio: siempre icono + texto (nunca solo color). */
export function EstadoBadge({ estado, className }: { estado: string; className?: string }) {
  const [tone, Icono] = ESTADOS[estado] ?? ['neutral', CircleDot];
  return (
    <Badge tone={tone} className={className}>
      <Icono aria-hidden />
      {etiqueta(estado)}
    </Badge>
  );
}

const PRIORIDAD: Record<string, string> = { BAJA: 'bg-muted-foreground/40', MEDIA: 'bg-info', ALTA: 'bg-warning', CRITICA: 'bg-destructive' };
export function Prioridad({ valor }: { valor: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-foreground/80">
      <span className={cn('size-1.5 rounded-full', PRIORIDAD[valor])} aria-hidden />
      {etiqueta(valor)}
    </span>
  );
}

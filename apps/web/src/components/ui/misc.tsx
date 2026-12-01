'use client';
import { formatMonto } from '@erp/shared';
import { AlertTriangle, Inbox } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Dialog, DialogContent, DialogFooter } from './overlay';

/** Importe con cifras tabulares. Los importes llegan como string decimal desde la API. */
export function Monto({ valor, moneda = 'USD', className }: { valor: string | number | null | undefined; moneda?: string; className?: string }) {
  return <span className={cn('num whitespace-nowrap', className)}>{formatMonto(valor, moneda)}</span>;
}

export function Codigo({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn('num text-[12px] text-muted-foreground', className)}>{children}</span>;
}

export function PageHeader({
  title,
  description,
  actions,
  migas,
  meta,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  migas?: { label: string; href?: string }[];
  meta?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3">
      {migas && (
        <nav className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-label="Ruta">
          {migas.map((m, i) => (
            <React.Fragment key={i}>
              {i > 0 && <span className="text-border-strong">/</span>}
              {m.href ? (
                <Link href={m.href} className="hover:text-foreground">
                  {m.label}
                </Link>
              ) : (
                <span className="text-foreground/80">{m.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
          {meta && <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Vacio({ titulo, descripcion, accion, icono: Icono = Inbox, className }: { titulo: string; descripcion?: string; accion?: React.ReactNode; icono?: React.ElementType; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-12 text-center', className)}>
      <div className="mb-1 rounded-full border bg-subtle p-3 text-muted-foreground">
        <Icono className="size-5" />
      </div>
      <p className="text-[13px] font-medium">{titulo}</p>
      {descripcion && <p className="max-w-sm text-xs text-muted-foreground">{descripcion}</p>}
      {accion && <div className="mt-2">{accion}</div>}
    </div>
  );
}

export function Confirmar({
  abierto,
  onAbierto,
  titulo,
  descripcion,
  textoConfirmar = 'Confirmar',
  peligro,
  onConfirmar,
  cargando,
  children,
}: {
  abierto: boolean;
  onAbierto: (v: boolean) => void;
  titulo: string;
  descripcion?: React.ReactNode;
  textoConfirmar?: string;
  peligro?: boolean;
  onConfirmar: () => void;
  cargando?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent title={titulo} className="max-w-md">
        <div className="flex gap-3 px-5 py-4 text-[13px]">
          {peligro && <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />}
          <div className="flex-1 space-y-3">
            {descripcion && <div className="text-muted-foreground">{descripcion}</div>}
            {children}
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant={peligro ? 'destructive' : 'primary'} onClick={onConfirmar} loading={cargando}>
            {textoConfirmar}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Aviso({ tono = 'info', icono: Icono, children, className }: { tono?: 'info' | 'warning' | 'danger' | 'success'; icono?: React.ElementType; children: React.ReactNode; className?: string }) {
  const t = { info: 'bg-info-soft text-info', warning: 'bg-warning-soft text-warning', danger: 'bg-destructive-soft text-destructive', success: 'bg-success-soft text-success' }[tono];
  return (
    <div className={cn('flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-[13px]', t, className)}>
      {Icono && <Icono className="mt-0.5 size-4 shrink-0" />}
      <div className="min-w-0 flex-1 text-foreground/85">{children}</div>
    </div>
  );
}

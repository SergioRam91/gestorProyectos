'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { EstadoVenta, etiqueta, ventaSchema } from '@erp/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { useEntidades, useTiposVenta } from '@/features/opciones';
import { patch, post } from '@/lib/api';
import type { Venta } from '@/lib/tipos';
import { aFechaInput } from '@/lib/utils';

type Datos = z.input<typeof ventaSchema>;

export function FormVenta({ abierto, onAbierto, venta, onGuardada }: { abierto: boolean; onAbierto: (v: boolean) => void; venta?: Venta | null; onGuardada?: (v: Venta) => void }) {
  const qc = useQueryClient();
  const tipos = useTiposVenta().data;
  const entidades = useEntidades().data;
  const f = useForm<Datos>({
    resolver: zodResolver(ventaSchema),
    values: {
      idTipoVenta: venta?.idTipoVenta ?? tipos?.[0]?.id ?? 0,
      idEntidad: venta?.idEntidad ?? null,
      numeroReferencia: venta?.numeroReferencia ?? '',
      nombreProceso: venta?.nombreProceso ?? '',
      fechaPublicacion: aFechaInput(venta?.fechaPublicacion),
      fechaCierre: aFechaInput(venta?.fechaCierre),
      montoReferencial: venta?.montoReferencial ?? '',
      monedaMonto: venta?.monedaMonto ?? 'PYG',
      estado: (venta?.estado as Datos['estado']) ?? 'EN_ANALISIS',
      observaciones: venta?.observaciones ?? '',
    },
  });
  const idTipo = Number(f.watch('idTipoVenta'));
  const esLicitacion = tipos?.find((t) => t.id === idTipo)?.codigo === 'LICITACION';
  const m = useMutation({
    mutationFn: (d: Datos) => (venta ? patch<Venta>(`/ventas/${venta.id}`, d) : post<Venta>('/ventas', d)),
    onSuccess: (v) => {
      toast.success(venta ? 'Venta actualizada' : 'Venta registrada');
      qc.invalidateQueries({ queryKey: ['ventas'] });
      onAbierto(false);
      onGuardada?.(v);
    },
  });
  const err = f.formState.errors;
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent lado title={venta ? 'Editar venta' : 'Nueva venta o licitación'} description="Proceso comercial al que pueden asociarse uno o varios proyectos (ej. lotes).">
        <form id="form-venta" onSubmit={f.handleSubmit((d) => m.mutate(d))} className="space-y-4 px-5 py-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tipo" required>
              <Select {...f.register('idTipoVenta', { valueAsNumber: true })}>
                {tipos?.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </Select>
            </Field>
            <Field label="Entidad licitante" required={esLicitacion} error={err.idEntidad?.message} hint={esLicitacion ? undefined : 'Opcional en ventas privadas'}>
              <Select {...f.register('idEntidad', { setValueAs: (v) => (v ? Number(v) : null) })}>
                <option value="">—</option>
                {entidades?.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Nombre del proceso" required error={err.nombreProceso?.message}>
            <Input {...f.register('nombreProceso')} placeholder="Ej. LPN 12/2026 — Red de datos y videovigilancia" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="N.º de referencia / ID" error={err.numeroReferencia?.message}>
              <Input className="num" {...f.register('numeroReferencia')} />
            </Field>
            <Field label="Estado">
              <Select {...f.register('estado')}>
                {EstadoVenta.map((e) => <option key={e} value={e}>{etiqueta(e)}</option>)}
              </Select>
            </Field>
            <Field label="Publicación">
              <Input type="date" {...f.register('fechaPublicacion')} />
            </Field>
            <Field label="Cierre / apertura de ofertas">
              <Input type="date" {...f.register('fechaCierre')} />
            </Field>
          </div>
          <div className="grid grid-cols-[1fr_110px] gap-3">
            <Field label="Monto referencial" error={err.montoReferencial?.message}>
              <Input inputMode="decimal" className="num text-right" {...f.register('montoReferencial')} />
            </Field>
            <Field label="Moneda">
              <Select {...f.register('monedaMonto')}>
                <option value="PYG">PYG</option>
                <option value="USD">USD</option>
              </Select>
            </Field>
          </div>
          <Field label="Observaciones">
            <Textarea {...f.register('observaciones')} />
          </Field>
        </form>
        <DialogFooter className="mt-auto">
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" type="submit" form="form-venta" loading={m.isPending}>
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

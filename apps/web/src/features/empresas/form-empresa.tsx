'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { empresaSchema } from '@erp/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { patch, post } from '@/lib/api';
import type { Empresa } from '@/lib/tipos';

type Datos = z.input<typeof empresaSchema>;

export function FormEmpresa({ abierto, onAbierto, empresa, onGuardada }: { abierto: boolean; onAbierto: (v: boolean) => void; empresa?: Empresa | null; onGuardada?: (e: Empresa) => void }) {
  const qc = useQueryClient();
  const f = useForm<Datos>({
    resolver: zodResolver(empresaSchema),
    values: {
      razonSocial: empresa?.razonSocial ?? '',
      nombreComercial: empresa?.nombreComercial ?? '',
      ruc: empresa?.ruc ?? '',
      direccion: empresa?.direccion ?? '',
      telefono: empresa?.telefono ?? '',
      correo: empresa?.correo ?? '',
    },
  });
  const m = useMutation({
    mutationFn: (d: Datos) => (empresa ? patch<Empresa>(`/empresas/${empresa.id}`, d) : post<Empresa>('/empresas', d)),
    onSuccess: (e) => {
      toast.success(empresa ? 'Empresa actualizada' : 'Empresa creada', { description: e.razonSocial });
      qc.invalidateQueries({ queryKey: ['empresas'] });
      qc.invalidateQueries({ queryKey: ['opc', 'empresas'] });
      qc.invalidateQueries({ queryKey: ['empresa', e.id] });
      onAbierto(false);
      onGuardada?.(e);
    },
  });
  const err = f.formState.errors;
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent lado title={empresa ? 'Editar empresa' : 'Nueva empresa'} description="Cliente u organización con la que se gestionan proyectos.">
        <form id="form-empresa" onSubmit={f.handleSubmit((d) => m.mutate(d))} className="space-y-4 px-5 py-5" noValidate>
          <Field label="Razón social" required error={err.razonSocial?.message}>
            <Input autoFocus {...f.register('razonSocial')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre comercial" error={err.nombreComercial?.message}>
              <Input {...f.register('nombreComercial')} />
            </Field>
            <Field label="RUC" required error={err.ruc?.message} hint="Ej. 80012345-6">
              <Input className="num" {...f.register('ruc')} />
            </Field>
          </div>
          <Field label="Dirección" error={err.direccion?.message}>
            <Input {...f.register('direccion')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Teléfono" error={err.telefono?.message}>
              <Input {...f.register('telefono')} />
            </Field>
            <Field label="Correo" error={err.correo?.message}>
              <Input type="email" {...f.register('correo')} />
            </Field>
          </div>
        </form>
        <DialogFooter className="mt-auto">
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" type="submit" form="form-empresa" loading={m.isPending}>
            {empresa ? 'Guardar cambios' : 'Crear empresa'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { EstadoProyecto, PrioridadProyecto, etiqueta, proyectoSchema } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { useEmpresasOpc, useUsuariosOpc } from '@/features/opciones';
import { FormVenta } from '@/features/ventas/form-venta';
import { get, patch, post } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import type { Pagina, Proyecto, Venta } from '@/lib/tipos';
import { aFechaInput } from '@/lib/utils';

type Datos = z.input<typeof proyectoSchema>;

export function FormProyecto({
  abierto,
  onAbierto,
  proyecto,
  empresaInicial,
  onGuardado,
}: {
  abierto: boolean;
  onAbierto: (v: boolean) => void;
  proyecto?: Proyecto | null;
  empresaInicial?: number;
  onGuardado?: (p: Proyecto) => void;
}) {
  const qc = useQueryClient();
  const empresas = useEmpresasOpc().data;
  const usuarios = useUsuariosOpc().data;
  const ventas = useQuery({ queryKey: ['ventas', 'opc'], queryFn: () => get<Pagina<Venta>>('/ventas?pageSize=200'), enabled: abierto }).data;
  const [nuevaVenta, setNuevaVenta] = useState(false);
  const puedeVenta = usePermiso('core.venta.crear');
  const f = useForm<Datos>({
    resolver: zodResolver(proyectoSchema),
    values: {
      idEmpresa: proyecto?.idEmpresa ?? empresaInicial ?? (undefined as unknown as number),
      idVenta: proyecto?.idVenta ?? null,
      codigoProyecto: proyecto?.codigoProyecto ?? '',
      nombre: proyecto?.nombre ?? '',
      descripcion: proyecto?.descripcion ?? '',
      fechaInicio: aFechaInput(proyecto?.fechaInicio),
      fechaCierre: aFechaInput(proyecto?.fechaCierre),
      estado: (proyecto?.estado as Datos['estado']) ?? 'IDENTIFICADO',
      prioridad: (proyecto?.prioridad as Datos['prioridad']) ?? 'MEDIA',
      observaciones: proyecto?.observaciones ?? '',
      idResponsable: proyecto?.idResponsable ?? null,
    },
  });
  const m = useMutation({
    mutationFn: (d: Datos) => (proyecto ? patch<Proyecto>(`/proyectos/${proyecto.id}`, d) : post<Proyecto>('/proyectos', d)),
    onSuccess: (p) => {
      toast.success(proyecto ? 'Proyecto actualizado' : `Proyecto ${p.codigoProyecto} creado`);
      qc.invalidateQueries({ queryKey: ['proyectos'] });
      qc.invalidateQueries({ queryKey: ['proyecto', p.id] });
      onAbierto(false);
      onGuardado?.(p);
    },
  });
  const err = f.formState.errors;
  const num = { setValueAs: (v: string) => (v ? Number(v) : null) };
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent lado title={proyecto ? 'Editar proyecto' : 'Nuevo proyecto'} description="El proyecto es el núcleo: costeo, propuestas y demás módulos se relacionan con él.">
        <form id="form-proyecto" onSubmit={f.handleSubmit((d) => m.mutate(d))} className="space-y-4 px-5 py-5" noValidate>
          <Field label="Empresa" required error={err.idEmpresa?.message}>
            <Select {...f.register('idEmpresa', { valueAsNumber: true })}>
              <option value="">Seleccione…</option>
              {empresas?.map((e) => <option key={e.id} value={e.id}>{e.razonSocial}</option>)}
            </Select>
          </Field>
          <Field label="Nombre del proyecto" required error={err.nombre?.message}>
            <Input {...f.register('nombre')} placeholder="Ej. Red y CCTV Hospital Central" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Código" hint="Vacío = se genera automáticamente" error={err.codigoProyecto?.message}>
              <Input className="num uppercase" {...f.register('codigoProyecto')} placeholder="PRY-2026-0001" />
            </Field>
            <Field label="Responsable">
              <Select {...f.register('idResponsable', num)}>
                <option value="">Sin asignar</option>
                {usuarios?.map((u) => <option key={u.id} value={u.id}>{u.nombre} {u.apellido}</option>)}
              </Select>
            </Field>
            <Field label="Estado">
              <Select {...f.register('estado')}>
                {EstadoProyecto.map((e) => <option key={e} value={e}>{etiqueta(e)}</option>)}
              </Select>
            </Field>
            <Field label="Prioridad">
              <Select {...f.register('prioridad')}>
                {PrioridadProyecto.map((e) => <option key={e} value={e}>{etiqueta(e)}</option>)}
              </Select>
            </Field>
          </div>
          <Field
            label="Venta o licitación"
            htmlFor="proyecto-venta"
            hint="Opcional. Sin venta, el proyecto queda en etapa de análisis/preventa."
          >
            <div className="flex gap-2">
              <Select id="proyecto-venta" {...f.register('idVenta', num)}>
                <option value="">Sin venta asociada</option>
                {ventas?.datos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.entidad ? `${v.entidad.nombre} · ` : ''}
                    {v.nombreProceso}
                  </option>
                ))}
              </Select>
              {puedeVenta && (
                <Button type="button" size="icon" onClick={() => setNuevaVenta(true)} aria-label="Nueva venta">
                  <Plus />
                </Button>
              )}
            </div>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Inicio">
              <Input type="date" {...f.register('fechaInicio')} />
            </Field>
            <Field label="Cierre" error={err.fechaCierre?.message}>
              <Input type="date" {...f.register('fechaCierre')} />
            </Field>
          </div>
          <Field label="Descripción">
            <Textarea {...f.register('descripcion')} />
          </Field>
          <Field label="Observaciones">
            <Textarea {...f.register('observaciones')} className="min-h-14" />
          </Field>
        </form>
        <DialogFooter className="mt-auto">
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" type="submit" form="form-proyecto" loading={m.isPending}>
            {proyecto ? 'Guardar cambios' : 'Crear proyecto'}
          </Button>
        </DialogFooter>
      </DialogContent>
      <FormVenta
        abierto={nuevaVenta}
        onAbierto={setNuevaVenta}
        onGuardada={(v) => {
          qc.invalidateQueries({ queryKey: ['ventas', 'opc'] }).then(() => f.setValue('idVenta', v.id));
        }}
      />
    </Dialog>
  );
}

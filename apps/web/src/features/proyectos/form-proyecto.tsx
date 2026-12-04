'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { EstadoProyecto, PrioridadProyecto, etiqueta, proyectoSchema } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { useEmpresasOpc, usePerfilesEntidad, useUsuariosOpc } from '@/features/opciones';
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
  // DEF-004: búsqueda en el servidor, ventas más recientes primero (antes: las 200 más antiguas, sin búsqueda)
  const [busquedaVenta, setBusquedaVenta] = useState('');
  const [busqueda, setBusqueda] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setBusqueda(busquedaVenta.trim()), 250);
    return () => clearTimeout(t);
  }, [busquedaVenta]);
  const ventas = useQuery({
    queryKey: ['ventas', 'opc', busqueda],
    queryFn: () => get<Pagina<Venta>>(`/ventas?pageSize=50&sort=fechaCreacion&dir=desc${busqueda ? `&q=${encodeURIComponent(busqueda)}` : ''}`),
    enabled: abierto,
  }).data;
  // DEF-011: la venta elegida (o recién creada con "+") siempre figura entre las opciones
  type OpcionVenta = { id: number; nombreProceso: string; entidad?: { nombre: string } | null };
  const [seleccionada, setSeleccionada] = useState<OpcionVenta | null>(null);
  useEffect(() => {
    if (abierto) setSeleccionada(proyecto?.venta ? { id: proyecto.venta.id, nombreProceso: proyecto.venta.nombreProceso, entidad: proyecto.venta.entidad } : null);
  }, [abierto, proyecto]);
  const opcionesVenta = useMemo(() => {
    const lista: OpcionVenta[] = ventas?.datos ?? [];
    return seleccionada && !lista.some((v) => v.id === seleccionada.id) ? [seleccionada, ...lista] : lista;
  }, [ventas, seleccionada]);
  const [nuevaVenta, setNuevaVenta] = useState(false);
  const puedeVenta = usePermiso('core.venta.crear');
  const { data: perfiles } = usePerfilesEntidad();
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
      idPerfilEntidad: proyecto?.idPerfilEntidad ?? null,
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
  // Fija el valor una vez que la opción existe en el selector
  useEffect(() => {
    if (seleccionada && f.getValues('idVenta') !== seleccionada.id) f.setValue('idVenta', seleccionada.id, { shouldDirty: true });
  }, [seleccionada, opcionesVenta, f]);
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
            <Input
              className="mb-2"
              type="search"
              aria-label="Filtrar ventas por nombre o número de proceso"
              placeholder="Buscar por nombre o número de proceso…"
              value={busquedaVenta}
              onChange={(e) => setBusquedaVenta(e.target.value)}
            />
            <div className="flex gap-2">
              <Select
                id="proyecto-venta"
                {...f.register('idVenta', {
                  ...num,
                  onChange: (e) => {
                    const id = Number(e.target.value);
                    const v = opcionesVenta.find((x) => x.id === id) ?? null;
                    setSeleccionada(v);
                    // Propone el perfil de la entidad convocante de la venta (si tiene uno y el proyecto aún no)
                    const idPerfil = (v?.entidad as { idPerfil?: number | null } | null | undefined)?.idPerfil;
                    if (idPerfil && !f.getValues('idPerfilEntidad')) f.setValue('idPerfilEntidad', idPerfil, { shouldDirty: true });
                  },
                })}
              >
                <option value="">Sin venta asociada</option>
                {opcionesVenta.map((v) => (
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
          <Field label="Perfil de la entidad convocante" hint="Propone la unidad y la presentación contractual de los ítems. Los perfiles son configurables y pueden estar pendientes de validación.">
            <Select {...f.register('idPerfilEntidad', num)}>
              <option value="">Sin perfil</option>
              {perfiles?.filter((x) => x.estado === 'ACTIVO').map((x) => (
                <option key={x.id} value={x.id}>{x.codigo} — {x.nombre}{x.estadoValidacion === 'PENDIENTE_VALIDACION' ? ' (pendiente de validación)' : ''}</option>
              ))}
            </Select>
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
          // Se agrega a las opciones antes de seleccionarla: lo que se ve es lo que se guarda
          setSeleccionada({ id: v.id, nombreProceso: v.nombreProceso, entidad: v.entidad ?? null });
          qc.invalidateQueries({ queryKey: ['ventas', 'opc'] });
        }}
      />
    </Dialog>
  );
}

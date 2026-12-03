'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { CondicionIva, RubroCosto, componenteSchema, etiqueta } from '@erp/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Boxes, Wrench } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Aviso } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { useMaestro } from '@/features/opciones';
import { patch, post } from '@/lib/api';
import type { Componente } from '@/lib/tipos';
import { cn } from '@/lib/utils';

type Datos = z.input<typeof componenteSchema>;

export function FormComponente({ abierto, onAbierto, componente, onGuardado }: { abierto: boolean; onAbierto: (v: boolean) => void; componente?: Componente | null; onGuardado?: (c: Componente) => void }) {
  const qc = useQueryClient();
  const marcas = useMaestro<{ id: number; nombre: string; estado: string }>('marcas').data;
  const unidades = useMaestro<{ id: number; nombre: string; abreviatura: string }>('unidades').data;
  const dists = useMaestro<{ id: number; razonSocial: string; estado: string }>('distribuidores').data;
  const paises = useMaestro<{ id: number; nombre: string; codigo: string }>('paises').data;
  const f = useForm<Datos>({
    resolver: zodResolver(componenteSchema),
    values: {
      codigoComponente: componente?.codigoComponente ?? '',
      descripcion: componente?.descripcion ?? '',
      tipoComponente: componente?.tipoComponente ?? 'BIEN',
      modoCosto: componente?.modoCosto ?? null,
      costoUnitarioReferencia: componente?.costoUnitarioReferencia ?? '0',
      monedaReferencia: componente?.monedaReferencia ?? 'USD',
      idUnidadMedida: componente?.idUnidadMedida ?? (undefined as unknown as number),
      idMarca: componente?.idMarca ?? null,
      modelo: componente?.modelo ?? '',
      idPaisProcedencia: componente?.idPaisProcedencia ?? null,
      idDistribuidor: componente?.idDistribuidor ?? null,
      rubroCosto: (componente?.rubroCosto as Datos['rubroCosto']) ?? undefined,
      condicionIva: componente?.condicionIva ?? 'GRAVADO',
      tasaIva: componente?.tasaIva ?? '10',
      porcentajeCreditoFiscal: componente?.porcentajeCreditoFiscal ?? null,
    },
  });
  const tipo = f.watch('tipoComponente');
  const modo = f.watch('modoCosto');
  const porRecursos = tipo === 'SERVICIO' && modo === 'POR_RECURSOS';
  const m = useMutation({
    mutationFn: (d: Datos) => {
      if (componente) {
        const { tipoComponente: _t, ...resto } = d;
        return patch<Componente>(`/componentes/${componente.id}`, resto);
      }
      return post<Componente>('/componentes', d);
    },
    onSuccess: (c) => {
      toast.success(componente ? 'Componente actualizado' : `Componente ${c.codigoComponente} creado`);
      qc.invalidateQueries({ queryKey: ['componentes'] });
      qc.invalidateQueries({ queryKey: ['componente', c.id] });
      onAbierto(false);
      onGuardado?.(c);
    },
  });
  const err = f.formState.errors;
  const num = { setValueAs: (v: string) => (v ? Number(v) : null) };
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent lado title={componente ? `Editar ${componente.codigoComponente}` : 'Nuevo componente'} description="Elemento reutilizable del catálogo maestro que alimenta las planillas de costos.">
        <form id="form-componente" onSubmit={f.handleSubmit((d) => m.mutate(d))} className="space-y-4 px-5 py-5" noValidate>
          {!componente && (
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de componente">
              {([['BIEN', 'Bien', 'Equipos, licencias, materiales', Boxes], ['SERVICIO', 'Servicio', 'Mano de obra, instalación, soporte', Wrench]] as const).map(([v, l, d, I]) => (
                <button
                  type="button"
                  key={v}
                  role="radio"
                  aria-checked={tipo === v}
                  onClick={() => {
                    f.setValue('tipoComponente', v);
                    f.setValue('modoCosto', v === 'SERVICIO' ? 'DIRECTO' : null);
                  }}
                  className={cn('flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors', tipo === v ? 'border-primary bg-primary-soft/50 ring-1 ring-primary' : 'hover:bg-subtle')}
                >
                  <I className={cn('mt-0.5 size-4', tipo === v ? 'text-primary' : 'text-muted-foreground')} />
                  <span>
                    <span className="block text-[13px] font-medium">{l}</span>
                    <span className="block text-xs text-muted-foreground">{d}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
            <Field label="Código interno" required error={err.codigoComponente?.message}>
              <Input className="num uppercase" disabled={!!componente} {...f.register('codigoComponente')} placeholder="FG-50G" />
            </Field>
            <Field label="Unidad de medida" required error={err.idUnidadMedida?.message}>
              <Select {...f.register('idUnidadMedida', { valueAsNumber: true })}>
                <option value="">Seleccione…</option>
                {unidades?.map((u) => <option key={u.id} value={u.id}>{u.nombre} ({u.abreviatura})</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Descripción" required error={err.descripcion?.message}>
            <Textarea className="min-h-16" {...f.register('descripcion')} />
          </Field>
          {tipo === 'SERVICIO' && (
            <Field label="Cálculo del costo" error={err.modoCosto?.message}>
              <Select {...f.register('modoCosto')}>
                <option value="DIRECTO">Costo directo</option>
                <option value="POR_RECURSOS">Por recursos (horas, viáticos, materiales…)</option>
              </Select>
            </Field>
          )}
          {porRecursos ? (
            <Aviso tono="info" icono={Wrench}>El costo se calculará automáticamente a partir de los recursos que defina en la ficha del servicio.</Aviso>
          ) : (
            <div className="grid grid-cols-[1fr_100px] gap-3">
              <Field label="Costo unitario de referencia" error={err.costoUnitarioReferencia?.message} hint="Costo general; los precios por distribuidor se cargan en la ficha.">
                <Input inputMode="decimal" className="num text-right" {...f.register('costoUnitarioReferencia')} />
              </Field>
              <Field label="Moneda">
                <Select {...f.register('monedaReferencia')}>
                  <option value="USD">USD</option>
                  <option value="PYG">PYG</option>
                </Select>
              </Field>
            </div>
          )}
          <fieldset className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-xs font-medium text-foreground/80">Datos tributarios</legend>
            <p className="text-xs text-muted-foreground">El costo se registra CON IVA incluido. Estos datos permiten desglosarlo; no se vuelve a sumar IVA.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Rubro de costo" hint="Agrupa en componentes, servicios u otros costos de ejecución">
                <Select {...f.register('rubroCosto', { setValueAs: (v: string) => v || undefined })}>
                  <option value="">Según el tipo</option>
                  {RubroCosto.map((r) => <option key={r} value={r}>{etiqueta(r)}</option>)}
                </Select>
              </Field>
              <Field label="Condición de IVA">
                <Select {...f.register('condicionIva')}>
                  {CondicionIva.map((c) => <option key={c} value={c}>{etiqueta(c)}</option>)}
                </Select>
              </Field>
              <Field label="Tasa de IVA incluida (%)" error={err.tasaIva?.message}>
                <Input inputMode="decimal" className="num text-right" {...f.register('tasaIva')} />
              </Field>
              <Field label="IVA acreditable (%)" error={err.porcentajeCreditoFiscal?.message} hint="Vacío = no configurado: no se asume crédito fiscal">
                <Input inputMode="decimal" className="num text-right" placeholder="no configurado" {...f.register('porcentajeCreditoFiscal', { setValueAs: (v: string) => (v === '' || v === null ? null : v) })} />
              </Field>
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Marca">
              <Select {...f.register('idMarca', num)}>
                <option value="">—</option>
                {marcas?.filter((x) => x.estado === 'ACTIVO').map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </Select>
            </Field>
            <Field label="Modelo">
              <Input {...f.register('modelo')} />
            </Field>
            <Field label="Distribuidor preferido">
              <Select {...f.register('idDistribuidor', num)}>
                <option value="">—</option>
                {dists?.filter((x) => x.estado === 'ACTIVO').map((x) => <option key={x.id} value={x.id}>{x.razonSocial}</option>)}
              </Select>
            </Field>
            <Field label="Procedencia">
              <Select {...f.register('idPaisProcedencia', num)}>
                <option value="">—</option>
                {paises?.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </Select>
            </Field>
          </div>
        </form>
        <DialogFooter className="mt-auto">
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" type="submit" form="form-componente" loading={m.isPending}>
            {componente ? 'Guardar cambios' : porRecursos ? 'Crear componente' : 'Crear componente y cargar adquisición'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { basesPermitidas, CategoriaCostoAdmin, convertirAUsd, costoAdminSchema, etiqueta, formatPorcentaje, type CostoAdminForm } from '@erp/shared';
import Decimal from 'decimal.js';
import { Landmark, Pencil, Plus, ShieldCheck, Trash2, Building } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Aviso, Confirmar, Monto } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { useBases } from '@/features/opciones';
import { del, patch, post } from '@/lib/api';
import type { CostoAdmin, Planilla } from '@/lib/tipos';
import { useMutacionPlanilla } from './comun';

const INFO: Record<string, { icono: React.ElementType; desc: string; sugeridos: string[] }> = {
  GESTION: { icono: ShieldCheck, desc: 'Pólizas y garantías exigidas por el proceso.', sugeridos: ['Póliza de garantía de oferta', 'Póliza de fiel cumplimiento'] },
  ADMIN_EXTERNO: { icono: Landmark, desc: 'Porcentajes externos sobre una base económica configurable.', sugeridos: ['Administración externa'] },
  ADMIN_INTERNO: { icono: Building, desc: 'Porcentajes internos asociados a los costos del proyecto.', sugeridos: ['Administración interna'] },
};

/** Valores de cada base para la vista previa (el backend calcula el importe definitivo). */
function montosBase(p: Planilla, categoria: string, idEditando?: number) {
  const suma = (cat: string) => p.costosAdmin.filter((a) => a.categoria === cat && a.id !== idEditando).reduce((s, a) => s.add(a.importe), new Decimal(0));
  const comp = new Decimal(p.costoComponentes);
  const gest = categoria === 'GESTION' ? new Decimal(0) : suma('GESTION');
  const ext = categoria === 'ADMIN_INTERNO' ? suma('ADMIN_EXTERNO') : new Decimal(0);
  const v = p.proyecto.venta;
  let venta: string | null = null;
  try {
    if (v?.montoReferencial && v.monedaMonto) venta = convertirAUsd(v.montoReferencial, v.monedaMonto, p.tipoCambio);
  } catch { /* sin monto */ }
  return {
    COSTO_COMPONENTES: comp.toString(),
    COSTO_BIENES: p.costoBienes,
    COSTO_SERVICIOS: p.costoServicios,
    SUBTOTAL_CON_GESTIONES: comp.add(gest).toString(),
    SUBTOTAL_CON_EXTERNOS: comp.add(gest).add(ext).toString(),
    MONTO_REFERENCIAL_VENTA: venta,
    MONTO_MANUAL: null,
  } as Record<string, string | null>;
}

function FormCosto({ planilla, categoria, costo, onCerrar }: { planilla: Planilla; categoria: string; costo?: CostoAdmin; onCerrar: () => void }) {
  const bases = useBases().data ?? [];
  const f = useForm<CostoAdminForm>({
    resolver: zodResolver(costoAdminSchema),
    defaultValues: {
      categoria: (costo?.categoria ?? categoria) as CostoAdminForm['categoria'],
      descripcion: costo?.descripcion ?? '',
      tipoCalculo: costo?.tipoCalculo ?? 'PORCENTAJE',
      porcentaje: costo?.porcentaje ?? '',
      idBaseCalculo: costo?.idBaseCalculo ?? null,
      montoBase: costo?.baseCalculo?.estrategia === 'MONTO_MANUAL' ? (costo.montoBase ?? '') : '',
      importe: costo && costo.tipoCalculo !== 'PORCENTAJE' ? costo.importe : '',
      observaciones: costo?.observaciones ?? '',
    },
  });
  const cat = f.watch('categoria');
  const tipo = f.watch('tipoCalculo');
  const idBase = f.watch('idBaseCalculo');
  const pct = f.watch('porcentaje');
  const montoManual = f.watch('montoBase');
  const permitidas = basesPermitidas(cat as (typeof CategoriaCostoAdmin)[number]);
  const base = bases.find((b) => b.id === Number(idBase));
  const valores = montosBase(planilla, cat, costo?.id);
  const valorBase = base ? (base.estrategia === 'MONTO_MANUAL' ? montoManual || null : valores[base.estrategia]) : null;
  let previa: string | null = null;
  try {
    if (tipo === 'PORCENTAJE' && valorBase && pct) previa = new Decimal(String(valorBase)).mul(String(pct)).div(100).toFixed(4);
    else if (tipo !== 'PORCENTAJE') previa = f.watch('importe') ? new Decimal(String(f.watch('importe'))).toFixed(4) : null;
  } catch { previa = null; }
  const nuevoTotal = previa !== null ? new Decimal(planilla.costoTotal).sub(costo?.importe ?? 0).add(previa).toFixed(4) : null;

  const m = useMutacionPlanilla(planilla.id, (d: CostoAdminForm) => (costo ? patch<Planilla>(`/costos-admin/${costo.id}`, d) : post<Planilla>(`/planillas/${planilla.id}/costos-admin`, d)), costo ? 'Costo actualizado' : 'Costo agregado');
  const e = f.formState.errors;
  const num = { setValueAs: (v: string) => (v ? Number(v) : null) };
  return (
    <Dialog open onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent title={costo ? 'Editar costo administrativo' : `Agregar · ${etiqueta(categoria)}`} description="Los importes se calculan y validan en el servidor; aquí se muestra una vista previa.">
        <form id="form-costo" onSubmit={f.handleSubmit((d) => m.mutate(d, { onSuccess: onCerrar }))} className="space-y-4 px-5 py-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Categoría">
              <Select {...f.register('categoria')}>
                {CategoriaCostoAdmin.map((c) => <option key={c} value={c}>{etiqueta(c)}</option>)}
              </Select>
            </Field>
            <Field label="Tipo de cálculo">
              <Select {...f.register('tipoCalculo')}>
                <option value="PORCENTAJE">Porcentaje sobre una base</option>
                <option value="IMPORTE_FIJO">Importe fijo</option>
                <option value="MANUAL">Cálculo manual (con justificación)</option>
              </Select>
            </Field>
          </div>
          <Field label="Descripción" htmlFor="costo-descripcion" required error={e.descripcion?.message}>
            <Input id="costo-descripcion" list={`sug-${cat}`} autoFocus {...f.register('descripcion')} />
            <datalist id={`sug-${cat}`}>{INFO[cat]?.sugeridos.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
          {tipo === 'PORCENTAJE' ? (
            <>
              <div className="grid grid-cols-[1fr_120px] gap-3">
                <Field label="Base de cálculo" required error={e.idBaseCalculo?.message}>
                  <Select {...f.register('idBaseCalculo', num)}>
                    <option value="">Seleccione…</option>
                    {bases.filter((b) => permitidas.includes(b.estrategia as never)).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.nombre}{valores[b.estrategia] ? ` — US$ ${Number(valores[b.estrategia]).toLocaleString('es-PY', { maximumFractionDigits: 2 })}` : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Porcentaje" htmlFor="costo-porcentaje" required error={e.porcentaje?.message}>
                  <div className="relative">
                    <Input id="costo-porcentaje" inputMode="decimal" className="num pr-7 text-right" {...f.register('porcentaje')} />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                  </div>
                </Field>
              </div>
              {base && <p className="-mt-2 text-xs text-muted-foreground">{base.descripcion}</p>}
              {base?.estrategia === 'MONTO_MANUAL' && (
                <Field label="Monto base (USD)" required error={e.montoBase?.message} hint="Ej. monto estimado de la oferta sobre el que se calcula la póliza.">
                  <Input inputMode="decimal" className="num text-right" {...f.register('montoBase')} />
                </Field>
              )}
              {base?.estrategia === 'MONTO_REFERENCIAL_VENTA' && !valores.MONTO_REFERENCIAL_VENTA && (
                <Aviso tono="warning">El proyecto no tiene una venta con monto referencial.</Aviso>
              )}
            </>
          ) : (
            <Field label="Importe (USD)" required error={e.importe?.message}>
              <Input inputMode="decimal" className="num text-right" {...f.register('importe')} />
            </Field>
          )}
          <Field label="Observaciones" required={tipo === 'MANUAL'} error={e.observaciones?.message}>
            <Textarea className="min-h-14" {...f.register('observaciones')} />
          </Field>
          <div className="grid grid-cols-2 gap-3 rounded-lg border bg-subtle p-3">
            <div>
              <p className="text-xs text-muted-foreground">Importe estimado</p>
              <Monto valor={previa} className="text-[15px] font-semibold" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Costo total resultante</p>
              <Monto valor={nuevoTotal} className="text-[15px] font-semibold" />
            </div>
          </div>
        </form>
        <DialogFooter>
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" type="submit" form="form-costo" loading={m.isPending}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CostosAdministrativos({ planilla, editable }: { planilla: Planilla; editable: boolean }) {
  const [form, setForm] = useState<{ categoria: string; costo?: CostoAdmin } | null>(null);
  const [borrar, setBorrar] = useState<CostoAdmin | null>(null);
  const eliminar = useMutacionPlanilla(planilla.id, (id: number) => del<Planilla>(`/costos-admin/${id}`), 'Costo eliminado');
  const subtotales: Record<string, string> = { GESTION: planilla.costoGestiones, ADMIN_EXTERNO: planilla.costoAdministrativoExterno, ADMIN_INTERNO: planilla.costoAdministrativoInterno };
  return (
    <div className="space-y-4">
      {CategoriaCostoAdmin.map((cat) => {
        const I = INFO[cat].icono;
        const lista = planilla.costosAdmin.filter((a) => a.categoria === cat);
        return (
          <Card key={cat}>
            <CardHeader
              title={<span className="flex items-center gap-2"><I className="size-4 text-muted-foreground" />{etiqueta(cat)}</span>}
              description={INFO[cat].desc}
              actions={
                <>
                  <Monto valor={subtotales[cat]} className="mr-2 text-[13px] font-semibold" />
                  {editable && <Button size="sm" onClick={() => setForm({ categoria: cat })}><Plus /> Agregar</Button>}
                </>
              }
            />
            {lista.length ? (
              <ul className="divide-y">
                {lista.map((a) => (
                  <li key={a.id} className="group flex items-center gap-4 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium">{a.descripcion}</p>
                      <p className="text-xs text-muted-foreground">
                        {a.tipoCalculo === 'PORCENTAJE' ? (
                          <>
                            <span className="num">{formatPorcentaje(a.porcentaje)}</span> sobre {a.baseCalculo?.nombre.toLowerCase()} (<Monto valor={a.montoBase} />)
                          </>
                        ) : (
                          etiqueta(a.tipoCalculo)
                        )}
                        {a.observaciones && ` · ${a.observaciones}`}
                      </p>
                    </div>
                    <Monto valor={a.importe} className="text-[13px] font-medium" />
                    {editable && (
                      <div className="flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        <Button variant="ghost" size="icon-sm" onClick={() => setForm({ categoria: cat, costo: a })} aria-label="Editar"><Pencil /></Button>
                        <Button variant="ghost" size="icon-sm" onClick={() => setBorrar(a)} aria-label="Eliminar"><Trash2 /></Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-4 text-xs text-muted-foreground">Sin registros.</p>
            )}
          </Card>
        );
      })}
      {form && <FormCosto planilla={planilla} categoria={form.categoria} costo={form.costo} onCerrar={() => setForm(null)} />}
      <Confirmar
        abierto={!!borrar}
        onAbierto={(v) => !v && setBorrar(null)}
        peligro
        titulo="Eliminar costo administrativo"
        descripcion={borrar?.descripcion}
        textoConfirmar="Eliminar"
        cargando={eliminar.isPending}
        onConfirmar={() => borrar && eliminar.mutate(borrar.id, { onSuccess: () => setBorrar(null) })}
      />
    </div>
  );
}

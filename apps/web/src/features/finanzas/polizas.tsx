'use client';
import { etiqueta, formatMonto, formatPorcentaje, ModalidadPoliza } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/input';
import { Aviso, Confirmar, Monto, Vacio } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { ApiError, del, get, mensajeError, patch, post } from '@/lib/api';
import { fecha, hoyLocal } from '@/lib/utils';
import type { Analisis, PolizaAnalisis, TipoPoliza } from './tipos';

type Form = Record<string, string | boolean | null>;
const vacio = (t?: TipoPoliza): Form => ({
  idTipoPoliza: t ? String(t.id) : '',
  nombre: '',
  modalidadCalculo: t?.modalidadSugerida ?? 'PCT_PRECIO_BRUTO',
  aseguradora: '',
  porcentajeBaseAsegurada: t?.baseAseguradaSugerida ?? '',
  tarifaAseguradora: t?.tarifaSugerida ?? '',
  montoAsegurado: '',
  monedaCobertura: 'USD',
  costoCotizado: '',
  monedaCotizacion: 'USD',
  tipoCambio: '',
  fechaCotizacion: '',
  vigenciaDesde: '',
  vigenciaHasta: '',
  activa: true,
  observaciones: '',
});

function DialogoPoliza({ analisis, poliza, abierto, onAbierto }: { analisis: Analisis; poliza: PolizaAnalisis | null; abierto: boolean; onAbierto: (v: boolean) => void }) {
  const qc = useQueryClient();
  const tipos = useQuery({ queryKey: ['tipos-poliza'], queryFn: () => get<TipoPoliza[]>('/finanzas/tipos-poliza') }).data ?? [];
  const [f, setF] = useState<Form>(vacio());
  useEffect(() => {
    if (!abierto) return;
    if (poliza) {
      const d = (x: string | null) => (x ? x.slice(0, 10) : '');
      setF({ ...vacio(), ...Object.fromEntries(Object.entries(poliza).map(([k, x]) => [k, x === null ? '' : (x as string | boolean)])), idTipoPoliza: String(poliza.idTipoPoliza), fechaCotizacion: d(poliza.fechaCotizacion), vigenciaDesde: d(poliza.vigenciaDesde), vigenciaHasta: d(poliza.vigenciaHasta) });
    } else setF(vacio(tipos[0]));
  }, [abierto, poliza, tipos]);
  const set = (k: string, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  const m = useMutation({
    mutationFn: () => {
      const cuerpo = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v]));
      return poliza ? patch<Analisis>(`/analisis-polizas/${poliza.id}`, cuerpo) : post<Analisis>(`/analisis/${analisis.id}/polizas`, cuerpo);
    },
    onSuccess: (a) => {
      qc.setQueryData(['analisis', analisis.id], (prev: Analisis | undefined) => ({ ...prev, ...a }));
      toast.success(poliza ? 'Póliza actualizada' : 'Póliza agregada');
      onAbierto(false);
    },
  });
  const errores = m.error instanceof ApiError && Array.isArray(m.error.detalles) ? Object.fromEntries((m.error.detalles as { campo: string; mensaje: string }[]).map((d) => [d.campo, d.mensaje])) : {};
  const mod = String(f.modalidadCalculo);
  const porPrecio = mod === 'PCT_PRECIO_BRUTO' || mod === 'PCT_PRECIO_NETO';
  const txt = (k: string) => String(f[k] ?? '');
  const inp = (k: string, label: string, hint?: string) => (
    <Field label={label} error={errores[k]} hint={hint}>
      <Input className="num" value={txt(k)} onChange={(e) => set(k, e.target.value)} />
    </Field>
  );
  const moneda = (k: string, label: string) => (
    <Field label={label}>
      <Select value={txt(k)} onChange={(e) => set(k, e.target.value)}>
        <option value="USD">USD</option>
        <option value="PYG">PYG</option>
      </Select>
    </Field>
  );
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent lado title={poliza ? 'Editar póliza' : 'Agregar póliza'} description="El monto asegurado es la cobertura; el costo es lo que se paga a la aseguradora.">
        <div className="space-y-4 px-5 py-5">
          <Field label="Tipo de póliza" required>
            <Select
              value={txt('idTipoPoliza')}
              onChange={(e) => {
                const t = tipos.find((x) => x.id === Number(e.target.value));
                setF((p) => ({ ...p, idTipoPoliza: e.target.value, ...(t && !poliza ? { modalidadCalculo: t.modalidadSugerida, porcentajeBaseAsegurada: t.baseAseguradaSugerida ?? '', tarifaAseguradora: t.tarifaSugerida ?? '' } : {}) }));
              }}
            >
              {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre (opcional)"><Input value={txt('nombre')} onChange={(e) => set('nombre', e.target.value)} placeholder="Por defecto, el del tipo" /></Field>
            <Field label="Aseguradora"><Input value={txt('aseguradora')} onChange={(e) => set('aseguradora', e.target.value)} /></Field>
          </div>
          <Field label="Modalidad de cálculo" required>
            <Select value={mod} onChange={(e) => set('modalidadCalculo', e.target.value)}>
              {ModalidadPoliza.map((x) => <option key={x} value={x}>{etiqueta(x)}</option>)}
            </Select>
          </Field>
          {porPrecio && (
            <>
              <Aviso tono="info">Costo = {mod === 'PCT_PRECIO_BRUTO' ? 'PV bruto' : 'PV neto'} × % base asegurada × tarifa. Se recalcula cuando cambia el precio.</Aviso>
              <div className="grid gap-3 sm:grid-cols-2">
                {inp('porcentajeBaseAsegurada', 'Base asegurada (%)')}
                {inp('tarifaAseguradora', 'Tarifa de la aseguradora (%)')}
              </div>
            </>
          )}
          {mod === 'PCT_MONTO_ASEGURADO' && (
            <div className="grid gap-3 sm:grid-cols-3">
              {inp('montoAsegurado', 'Monto asegurado')}
              {moneda('monedaCobertura', 'Moneda')}
              {inp('tarifaAseguradora', 'Tarifa (%)')}
            </div>
          )}
          {!porPrecio && mod !== 'PCT_MONTO_ASEGURADO' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {inp('costoCotizado', mod === 'COTIZACION' ? 'Costo cotizado' : 'Importe', 'Lo que se paga: es el costo de la póliza')}
                {moneda('monedaCotizacion', 'Moneda del costo')}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {inp('montoAsegurado', 'Monto asegurado (cobertura)', 'Informativo: no se suma como costo')}
                {moneda('monedaCobertura', 'Moneda de la cobertura')}
              </div>
            </>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {inp('tipoCambio', 'Tipo de cambio (PYG por USD)', `Vacío = TC del análisis (${analisis.tipoCambio})`)}
            <Field label="Fecha de cotización"><Input type="date" value={txt('fechaCotizacion')} onChange={(e) => set('fechaCotizacion', e.target.value)} /></Field>
            <Field label="Vigencia desde"><Input type="date" value={txt('vigenciaDesde')} onChange={(e) => set('vigenciaDesde', e.target.value)} /></Field>
            <Field label="Vigencia hasta" error={errores.vigenciaHasta}><Input type="date" value={txt('vigenciaHasta')} onChange={(e) => set('vigenciaHasta', e.target.value)} /></Field>
          </div>
          <Field label="Observaciones" error={errores.observaciones} required={mod === 'MANUAL'}>
            <Textarea value={txt('observaciones')} onChange={(e) => set('observaciones', e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-[13px]"><Checkbox checked={!!f.activa} onChange={(e) => set('activa', e.target.checked)} /> Póliza activa (suma al análisis)</label>
          {m.error && !Object.keys(errores).length && <p className="text-xs text-destructive" role="alert">{mensajeError(m.error)}</p>}
        </div>
        <DialogFooter className="mt-auto">
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" loading={m.isPending} disabled={m.isPending} onClick={() => m.mutate()}>{poliza ? 'Guardar' : 'Agregar póliza'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pantalla 3: gestión de pólizas del escenario (cantidad libre, cada una con su modalidad). */
export function GestionPolizas({ analisis: a, editable }: { analisis: Analisis; editable: boolean }) {
  const qc = useQueryClient();
  const [dialogo, setDialogo] = useState<{ abierto: boolean; poliza: PolizaAnalisis | null }>({ abierto: false, poliza: null });
  const [quitar, setQuitar] = useState<PolizaAnalisis | null>(null);
  const borrar = useMutation({
    mutationFn: (id: number) => del<Analisis>(`/analisis-polizas/${id}`),
    onSuccess: (r) => {
      qc.setQueryData(['analisis', a.id], (prev: Analisis | undefined) => ({ ...prev, ...r }));
      setQuitar(null);
      toast.success('Póliza quitada');
    },
  });
  const hoy = hoyLocal();
  return (
    <Card>
      <CardHeader
        title="Pólizas"
        description="El costo de cada póliza se calcula por separado y no forma parte del costo de ejecución."
        actions={editable && <Button variant="primary" size="sm" onClick={() => setDialogo({ abierto: true, poliza: null })}><Plus /> Agregar póliza</Button>}
      />
      {a.polizas.length === 0 ? (
        <Vacio icono={ShieldCheck} titulo="Sin pólizas" descripcion="Agregue las garantías y seguros que exige la oferta: oferta, fiel cumplimiento, anticipo, accidentes personales…" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-4 py-2 font-medium">Póliza</th>
                <th className="px-2 font-medium">Modalidad</th>
                <th className="px-2 font-medium">Aseguradora</th>
                <th className="px-2 text-right font-medium">Base aseg.</th>
                <th className="px-2 text-right font-medium">Tarifa</th>
                <th className="px-2 text-right font-medium">Monto asegurado</th>
                <th className="px-2 text-right font-medium">Costo</th>
                <th className="px-2 font-medium">Vigencia</th>
                <th className="w-20" />
              </tr>
            </thead>
            <tbody>
              {a.polizas.map((p) => {
                const vencida = p.vigenciaHasta && p.vigenciaHasta.slice(0, 10) < hoy;
                return (
                  <tr key={p.id} className={p.activa ? 'border-b' : 'border-b text-muted-foreground line-through'}>
                    <td className="px-4 py-2">{p.nombre}<p className="text-xs text-muted-foreground">{p.tipoPoliza.nombre}</p></td>
                    <td className="px-2 text-xs">{etiqueta(p.modalidadCalculo)}</td>
                    <td className="px-2 text-xs">{p.aseguradora ?? '—'}</td>
                    <td className="num px-2 text-right">{p.porcentajeBaseAsegurada ? formatPorcentaje(p.porcentajeBaseAsegurada) : '—'}</td>
                    <td className="num px-2 text-right">{p.tarifaAseguradora ? formatPorcentaje(p.tarifaAseguradora) : '—'}</td>
                    <td className="px-2 text-right text-xs">{p.montoAseguradoCalculado ? formatMonto(p.montoAseguradoCalculado, a.moneda) : '—'}</td>
                    <td className="px-2 text-right font-medium"><Monto valor={p.costoCalculado} moneda={a.moneda} /></td>
                    <td className="px-2 text-xs">
                      {p.vigenciaHasta ? fecha(p.vigenciaHasta) : '—'}
                      {vencida && <Badge tone="danger" className="ml-1">Vencida</Badge>}
                    </td>
                    <td className="px-2 text-right">
                      {editable && (
                        <>
                          <Button variant="ghost" size="icon-sm" aria-label={`Editar ${p.nombre}`} onClick={() => setDialogo({ abierto: true, poliza: p })}><Pencil /></Button>
                          <Button variant="ghost" size="icon-sm" aria-label={`Quitar ${p.nombre}`} onClick={() => setQuitar(p)}><Trash2 /></Button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-subtle font-medium">
                <td className="px-4 py-2" colSpan={6}>Total pólizas (los montos asegurados no se suman)</td>
                <td className="px-2 text-right"><Monto valor={a.resultado?.costoPolizas ?? a.polizas.reduce((s, p) => s + Number(p.costoCalculado), 0)} moneda={a.moneda} /></td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <DialogoPoliza analisis={a} poliza={dialogo.poliza} abierto={dialogo.abierto} onAbierto={(v) => setDialogo((d) => ({ ...d, abierto: v }))} />
      <Confirmar abierto={!!quitar} onAbierto={(v) => !v && setQuitar(null)} peligro titulo="Quitar póliza" descripcion={`Se quitará «${quitar?.nombre}» del análisis.`} textoConfirmar="Quitar" cargando={borrar.isPending} onConfirmar={() => quitar && borrar.mutate(quitar.id)} />
    </Card>
  );
}

'use client';
import { BaseRiesgo, CategoriaRiesgo, EstadoRiesgo, ETIQUETAS_RIESGO, etiqueta, formatPorcentaje, NivelRiesgo, riesgoSchema, TipoImpactoRiesgo } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Aviso, Monto } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { ApiError, del, get, mensajeError, patch, post } from '@/lib/api';
import type { Planilla } from '@/lib/tipos';
import type { Analisis, RiesgoAnalisis } from './tipos';

const er = (k: string | null | undefined) => (k ? ETIQUETAS_RIESGO[k] ?? etiqueta(k) : '—');
const TONO_NIVEL: Record<string, 'neutral' | 'info' | 'warning' | 'danger'> = { BAJO: 'neutral', MEDIO: 'info', ALTO: 'warning', CRITICO: 'danger' };

function EditorRiesgo({ analisis: a, riesgo, onCerrar }: { analisis: Analisis; riesgo: RiesgoAnalisis | null; onCerrar: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    nombre: riesgo?.nombre ?? '',
    categoria: riesgo?.categoria ?? 'OTROS',
    descripcion: riesgo?.descripcion ?? '',
    probabilidad: riesgo?.probabilidad ?? '',
    tipoImpacto: riesgo?.tipoImpacto ?? 'IMPORTE_FIJO',
    importeImpacto: riesgo?.importeImpacto ?? '',
    monedaImpacto: riesgo?.monedaImpacto ?? a.moneda,
    porcentajeImpacto: riesgo?.porcentajeImpacto ?? '',
    baseAfectada: riesgo?.baseAfectada ?? 'COSTO_DIRECTO',
    codigoItem: riesgo?.codigoItem ?? '',
    nivel: riesgo?.nivel ?? 'MEDIO',
    observaciones: riesgo?.observaciones ?? '',
    estado: riesgo?.estado ?? 'ACTIVO',
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const { data: planilla } = useQuery({ queryKey: ['planilla', a.idPlanilla], queryFn: () => get<Planilla>(`/planillas/${a.idPlanilla}`), enabled: v.baseAfectada === 'ITEM' });
  const m = useMutation({
    mutationFn: () => {
      const fijo = v.tipoImpacto === 'IMPORTE_FIJO';
      const datos = {
        ...v,
        importeImpacto: fijo ? v.importeImpacto || null : null,
        monedaImpacto: fijo ? v.monedaImpacto : null,
        porcentajeImpacto: fijo ? null : v.porcentajeImpacto || null,
        baseAfectada: fijo ? 'COSTO_DIRECTO' : v.baseAfectada,
        codigoItem: !fijo && v.baseAfectada === 'ITEM' ? v.codigoItem || null : null,
      };
      const r = riesgoSchema.safeParse(datos);
      if (!r.success) {
        setErr(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
        throw new ApiError(400, 'VALIDACION', r.error.issues[0].message);
      }
      return riesgo ? patch<Analisis>(`/analisis-riesgos/${riesgo.id}`, datos) : post<Analisis>(`/analisis/${a.id}/riesgos`, datos);
    },
    onSuccess: (r) => {
      qc.setQueryData(['analisis', a.id], (prev: Analisis | undefined) => ({ ...prev, ...r }));
      toast.success('Riesgo guardado y análisis recalculado');
      onCerrar();
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  const fijo = v.tipoImpacto === 'IMPORTE_FIJO';
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent lado title={riesgo ? `Riesgo: ${riesgo.nombre}` : 'Nuevo riesgo'} description="Exposición = probabilidad × impacto económico. El impacto porcentual se aplica solo sobre el costo directo o la parte afectada de él.">
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          <Field label="Nombre del riesgo" error={err.nombre} className="sm:col-span-2"><Input value={v.nombre} onChange={(e) => set('nombre', e.target.value)} /></Field>
          <Field label="Categoría">
            <Select value={v.categoria} onChange={(e) => set('categoria', e.target.value)}>{CategoriaRiesgo.map((c) => <option key={c} value={c}>{er(c)}</option>)}</Select>
          </Field>
          <Field label="Nivel">
            <Select value={v.nivel} onChange={(e) => set('nivel', e.target.value)}>{NivelRiesgo.map((c) => <option key={c} value={c}>{er(c)}</option>)}</Select>
          </Field>
          <Field label="Descripción" className="sm:col-span-2"><Textarea rows={2} value={v.descripcion} onChange={(e) => set('descripcion', e.target.value)} /></Field>
          <Field label="Probabilidad de ocurrencia" error={err.probabilidad} htmlFor="riesgo-probabilidad">
            <div className="flex items-center gap-2"><Input id="riesgo-probabilidad" className="num text-right" inputMode="decimal" value={v.probabilidad} onChange={(e) => set('probabilidad', e.target.value)} /><span className="text-xs text-muted-foreground">%</span></div>
          </Field>
          <Field label="Tipo de impacto">
            <Select value={v.tipoImpacto} onChange={(e) => set('tipoImpacto', e.target.value)}>{TipoImpactoRiesgo.map((c) => <option key={c} value={c}>{er(c)}</option>)}</Select>
          </Field>
          {fijo ? (
            <>
              <Field label="Impacto económico" error={err.importeImpacto}><Input className="num text-right" inputMode="decimal" value={v.importeImpacto} onChange={(e) => set('importeImpacto', e.target.value)} /></Field>
              <Field label="Moneda" error={err.monedaImpacto} hint={v.monedaImpacto !== a.moneda ? `Se convierte con el TC de la planilla (${a.tipoCambio})` : undefined}>
                <Select value={v.monedaImpacto} onChange={(e) => set('monedaImpacto', e.target.value)}><option>PYG</option><option>USD</option></Select>
              </Field>
            </>
          ) : (
            <>
              <Field label="Variación sobre la base" error={err.porcentajeImpacto} htmlFor="riesgo-variacion">
                <div className="flex items-center gap-2"><Input id="riesgo-variacion" className="num text-right" inputMode="decimal" value={v.porcentajeImpacto} onChange={(e) => set('porcentajeImpacto', e.target.value)} /><span className="text-xs text-muted-foreground">%</span></div>
              </Field>
              <Field label="Base afectada">
                <Select value={v.baseAfectada} onChange={(e) => set('baseAfectada', e.target.value)}>{BaseRiesgo.map((c) => <option key={c} value={c}>{er(c)}</option>)}</Select>
              </Field>
              {v.baseAfectada === 'ITEM' && (
                <Field label="Ítem afectado" error={err.codigoItem} className="sm:col-span-2">
                  <Select value={v.codigoItem} onChange={(e) => set('codigoItem', e.target.value)}>
                    <option value="">—</option>
                    {planilla?.items.filter((i) => i.estado === 'ACTIVO').map((i) => <option key={i.id} value={i.codigoItem}>{i.codigoItem} · {i.descripcion}</option>)}
                  </Select>
                </Field>
              )}
            </>
          )}
          <Field label="Estado" hint="Solo los riesgos activos integran la reserva">
            <Select value={v.estado} onChange={(e) => set('estado', e.target.value)}>{EstadoRiesgo.map((c) => <option key={c} value={c}>{etiqueta(c)}</option>)}</Select>
          </Field>
          <Field label="Observaciones" className="sm:col-span-2"><Textarea rows={2} value={v.observaciones} onChange={(e) => set('observaciones', e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Imprevistos del escenario: método, reserva aplicada y matriz de riesgos. Todos los importes vienen del servidor. */
export function MatrizRiesgos({ analisis: a, editable }: { analisis: Analisis; editable: boolean }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<RiesgoAnalisis | null | undefined>(undefined);
  const quitar = useMutation({
    mutationFn: (id: number) => del<Analisis>(`/analisis-riesgos/${id}`),
    onSuccess: (r) => { qc.setQueryData(['analisis', a.id], (prev: Analisis | undefined) => ({ ...prev, ...r })); toast.success('Riesgo eliminado'); },
    onError: (e) => toast.error(mensajeError(e)),
  });
  const imp = a.resultado?.detalle.imprevistos;
  const metodo = a.configuracion?.metodoImprevistos ?? 'NINGUNO';
  const fila = (k: string, v: string | null | undefined, fuerte = false) => (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className={fuerte ? 'font-medium' : 'text-muted-foreground'}>{k}</dt>
      <dd><Monto valor={v} moneda={a.moneda} className={fuerte ? 'font-semibold' : ''} /></dd>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader
            title="Matriz de riesgos"
            description="Riesgos del escenario. Exposición = probabilidad × impacto. Se copian al duplicar el escenario o crear una nueva versión."
            actions={editable ? <Button size="sm" onClick={() => setEdit(null)}><Plus /> Agregar riesgo</Button> : undefined}
          />
          {a.riesgos.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead>
                  <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2 text-left font-medium">Riesgo</th>
                    <th className="px-2 py-2 text-left font-medium">Nivel</th>
                    <th className="px-2 py-2 text-right font-medium">Probabilidad</th>
                    <th className="px-2 py-2 text-right font-medium">Impacto</th>
                    <th className="px-2 py-2 text-right font-medium">Exposición</th>
                    <th className="w-20" />
                  </tr>
                </thead>
                <tbody>
                  {a.riesgos.map((r) => (
                    <tr key={r.id} className={r.estado !== 'ACTIVO' ? 'border-b text-muted-foreground last:border-0' : 'border-b last:border-0'}>
                      <td className="px-4 py-2">
                        <p className="font-medium">{r.nombre} {r.estado !== 'ACTIVO' && <Badge tone="outline" className="ml-1">{etiqueta(r.estado)} · no suma</Badge>}</p>
                        <p className="text-xs text-muted-foreground">
                          {er(r.categoria)} · {r.tipoImpacto === 'IMPORTE_FIJO' ? `importe fijo en ${r.monedaImpacto}` : `${formatPorcentaje(r.porcentajeImpacto)} de ${er(r.baseAfectada).toLowerCase()}${r.codigoItem ? ` ${r.codigoItem}` : ''}`}
                          {r.baseCalculada && <> (base <Monto valor={r.baseCalculada} moneda={a.moneda} />)</>}
                        </p>
                      </td>
                      <td className="px-2"><Badge tone={TONO_NIVEL[r.nivel]}>{er(r.nivel)}</Badge></td>
                      <td className="num px-2 text-right">{formatPorcentaje(r.probabilidad)}</td>
                      <td className="px-2 text-right"><Monto valor={r.impactoCalculado} moneda={a.moneda} /></td>
                      <td className="px-2 text-right"><Monto valor={r.exposicion} moneda={a.moneda} className="font-medium" /></td>
                      <td className="pr-2 text-right">
                        {editable && (
                          <>
                            <Button variant="ghost" size="icon-sm" aria-label={`Editar ${r.nombre}`} onClick={() => setEdit(r)}><Pencil /></Button>
                            <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${r.nombre}`} loading={quitar.isPending && quitar.variables === r.id} onClick={() => quitar.mutate(r.id)}><Trash2 /></Button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-4 text-xs text-muted-foreground">Sin riesgos cargados.</p>
          )}
        </Card>
        <Card>
          <CardHeader title="Reserva de imprevistos" description={`Método: ${er(metodo)}`} />
          <dl className="px-4 pb-4 text-[13px]">
            {fila('Costo directo (planilla)', imp?.costoDirecto ?? a.resultado?.costoProyecto)}
            {metodo === 'PORCENTAJE' && imp && <p className="py-1 text-xs text-muted-foreground">{formatPorcentaje(imp.porcentajeAplicado)} del costo directo</p>}
            {metodo === 'MATRIZ_RIESGOS' && imp && fila('Exposición total de la matriz', imp.exposicionTotal)}
            {imp && imp.ajusteManual !== null && (
              <>
                {fila('Reserva calculada', imp.reservaCalculada)}
                {fila('Ajuste manual', imp.ajusteManual)}
                <p className="py-1 text-xs text-muted-foreground">Motivo: {a.configuracion?.motivoAjusteReserva}</p>
              </>
            )}
            {fila('Reserva aplicada', a.resultado?.reservaImprevistos ?? '0', true)}
            <div className="mt-1 border-t pt-1">{fila('Costo ajustado (base del precio)', a.resultado?.costoAjustado ?? a.resultado?.costoProyecto, true)}</div>
          </dl>
        </Card>
      </div>
      {metodo !== 'MATRIZ_RIESGOS' && a.riesgos.length > 0 && (
        <Aviso tono="info" icono={ShieldAlert}>La matriz no se aplica: el método vigente es «{er(metodo)}». Cámbielo en la configuración para usar la exposición de los riesgos. Los métodos nunca se suman.</Aviso>
      )}
      {edit !== undefined && <EditorRiesgo analisis={a} riesgo={edit} onCerrar={() => setEdit(undefined)} />}
    </div>
  );
}

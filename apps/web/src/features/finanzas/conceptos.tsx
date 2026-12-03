'use client';
import { ClasificacionConcepto, etiqueta, formatPorcentaje, ModalidadConcepto } from '@erp/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { Monto } from '@/components/ui/misc';
import { ApiError, del, mensajeError, post } from '@/lib/api';
import type { Analisis } from './tipos';

const AYUDA: Record<string, string> = {
  COSTO_DEFINITIVO: 'Reduce la utilidad y es un pago.',
  IMPUESTO_DEFINITIVO: 'Reduce la utilidad y es un pago.',
  RETENCION_RECUPERABLE: 'Se retiene del cobro y se recupera luego: solo afecta el efectivo, no la utilidad.',
  RETENCION_DEFINITIVA: 'Se retiene del cobro y no se recupera: reduce la utilidad.',
};
const MODALIDAD: Record<string, string> = { IMPORTE_FIJO: 'Importe fijo', PCT_PRECIO_BRUTO: '% del precio bruto', PCT_PRECIO_NETO: '% del precio neto' };

/** Otros gastos, impuestos y retenciones configurables del escenario (§12.4 y §12.5). */
export function ConceptosAnalisis({ analisis: a, editable }: { analisis: Analisis; editable: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ nombre: '', clasificacion: 'RETENCION_RECUPERABLE', modalidad: 'PCT_PRECIO_NETO', valor: '' });
  const actualizar = (r: Analisis) => qc.setQueryData(['analisis', a.id], (prev: Analisis | undefined) => ({ ...prev, ...r }));
  const agregar = useMutation({
    mutationFn: () => post<Analisis>(`/analisis/${a.id}/conceptos`, f),
    onSuccess: (r) => {
      actualizar(r);
      setF({ ...f, nombre: '', valor: '' });
      toast.success('Concepto agregado y análisis recalculado');
    },
  });
  const quitar = useMutation({
    mutationFn: (id: number) => del<Analisis>(`/analisis-conceptos/${id}`),
    onSuccess: (r) => { actualizar(r); toast.success('Concepto quitado'); },
    onError: (e) => toast.error(mensajeError(e)),
  });
  const errores = agregar.error instanceof ApiError && Array.isArray(agregar.error.detalles) ? Object.fromEntries((agregar.error.detalles as { campo: string; mensaje: string }[]).map((d) => [d.campo, d.mensaje])) : {};
  return (
    <Card>
      <CardHeader title="Otros gastos, impuestos y retenciones" description="Conceptos propios de este escenario. Ningún porcentaje se aplica por defecto: se cargan solo si corresponden a la operación." />
      {a.conceptos.length > 0 && (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">Concepto</th>
              <th className="px-2 py-2 text-left font-medium">Tratamiento</th>
              <th className="px-2 py-2 text-right font-medium">Valor</th>
              <th className="px-2 py-2 text-right font-medium">Importe proyectado</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {a.conceptos.map((c) => (
              <tr key={c.id} className="border-b last:border-0">
                <td className="px-4 py-2">{c.nombre}</td>
                <td className="px-2 text-muted-foreground">{etiqueta(c.clasificacion)}</td>
                <td className="num px-2 text-right">{c.modalidad === 'IMPORTE_FIJO' ? <Monto valor={c.valor} moneda={a.moneda} /> : `${formatPorcentaje(c.valor)} ${c.modalidad === 'PCT_PRECIO_BRUTO' ? 'del bruto' : 'del neto'}`}</td>
                <td className="px-2 text-right"><Monto valor={c.importeCalculado} moneda={a.moneda} /></td>
                <td className="px-2 text-right">
                  {editable && <Button variant="ghost" size="icon-sm" aria-label={`Quitar ${c.nombre}`} loading={quitar.isPending && quitar.variables === c.id} onClick={() => quitar.mutate(c.id)}><Trash2 /></Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editable && (
        <div className="grid gap-3 border-t p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1.6fr_1.2fr_1fr_auto] xl:items-end">
          <Field label="Nombre del concepto" error={errores.nombre}><Input value={f.nombre} placeholder="Ej. Retención municipal" onChange={(e) => setF({ ...f, nombre: e.target.value })} /></Field>
          <Field label="Tratamiento" hint={AYUDA[f.clasificacion]}>
            <Select value={f.clasificacion} onChange={(e) => setF({ ...f, clasificacion: e.target.value })}>
              {ClasificacionConcepto.map((c) => <option key={c} value={c}>{etiqueta(c)}</option>)}
            </Select>
          </Field>
          <Field label="Cálculo">
            <Select value={f.modalidad} onChange={(e) => setF({ ...f, modalidad: e.target.value })}>
              {ModalidadConcepto.map((c) => <option key={c} value={c}>{MODALIDAD[c]}</option>)}
            </Select>
          </Field>
          <Field label={f.modalidad === 'IMPORTE_FIJO' ? `Importe (${a.moneda})` : 'Porcentaje'} error={errores.valor}>
            <Input className="num text-right" inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />
          </Field>
          <Button onClick={() => agregar.mutate()} loading={agregar.isPending} disabled={!f.nombre || !f.valor}><Plus /> Agregar</Button>
        </div>
      )}
      {agregar.error && !Object.keys(errores).length && <p className="px-4 pb-3 text-xs text-destructive">{mensajeError(agregar.error)}</p>}
    </Card>
  );
}

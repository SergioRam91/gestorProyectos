'use client';
import { etiqueta, formatMonto } from '@erp/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Aviso, Codigo } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { type RecursoCat, SelectorRecurso } from '@/features/recursos/catalogo';
import { post } from '@/lib/api';
import type { Planilla } from '@/lib/tipos';
import { useMutacionPlanilla } from './comun';

/**
 * Agrega un recurso del catálogo a la planilla: como línea directa de un ítem (`items/:id/recursos`) o a la
 * composición de un servicio ya incorporado (`item-componentes/:id/recursos`). El costo se copia (snapshot) con el
 * TC de la planilla: un cambio posterior en el catálogo no altera la planilla.
 */
export function AgregarRecurso({ planilla, url, titulo, descripcion, excluir, onCerrar }: { planilla: Planilla; url: string; titulo: string; descripcion: string; excluir?: number[]; onCerrar: () => void }) {
  const [r, setR] = useState<RecursoCat | null>(null);
  const [cantidad, setCantidad] = useState('1');
  const m = useMutacionPlanilla(planilla.id, (_: void, h) => post<Planilla>(url, { idRecurso: r!.id, cantidad }, h), 'Recurso agregado');
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent title={titulo} description={descripcion} className="max-w-2xl">
        {!r ? (
          <SelectorRecurso excluir={excluir} onElegir={setR} />
        ) : (
          <>
            <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
              <p className="text-[13px] sm:col-span-2">
                <Codigo className="mr-2 text-foreground">{r.codigo}</Codigo>
                {r.nombre} · {etiqueta(r.tipo)}
                {r.costoVigente && <span className="text-muted-foreground"> · {formatMonto(r.costoVigente.costoUnitario, r.costoVigente.moneda)} por {r.unidadMedida?.abreviatura ?? 'u'}</span>}
              </p>
              <Field label={`Cantidad (${r.unidadMedida?.nombre.toLowerCase() ?? 'unidades'})`} required>
                <Input autoFocus className="num text-right" inputMode="decimal" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
              </Field>
              {r.tipo === 'HUMANO' && <Aviso tono="info" className="sm:col-span-2">Si estas horas también se estiman como gasto indirecto del proyecto, el sistema lo advierte para que no se cuenten dos veces.</Aviso>}
            </div>
            <DialogFooter>
              <Button onClick={() => setR(null)}>Elegir otro</Button>
              <Button variant="primary" loading={m.isPending} disabled={!(Number(cantidad) > 0)} onClick={() => m.mutate(undefined, { onSuccess: onCerrar })}>Agregar</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

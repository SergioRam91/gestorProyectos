'use client';
import { convertirAUsd, costoLinea, formatMonto } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BadgeCheck, Boxes, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input } from '@/components/ui/input';
import { Aviso, Monto } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { BuscadorComponentes } from '@/features/catalogo/buscador';
import { get, post } from '@/lib/api';
import type { Componente, ItemPlanilla, Planilla } from '@/lib/tipos';
import { cn } from '@/lib/utils';
import { useMutacionPlanilla } from './comun';

export function AgregarComponente({ planilla, item, onCerrar }: { planilla: Planilla; item: ItemPlanilla; onCerrar: () => void }) {
  const [elegido, setElegido] = useState<number | null>(null);
  const [dist, setDist] = useState<number | 'ref' | null>(null);
  const [cantidad, setCantidad] = useState('1');
  const [ro, setRo] = useState(false);
  const [nro, setNro] = useState('');
  const { data: c } = useQuery({ queryKey: ['componente', elegido], queryFn: () => get<Componente>(`/componentes/${elegido}`), enabled: !!elegido });
  const m = useMutacionPlanilla(planilla.id, (_: void, h) =>
    post<Planilla>(`/items/${item.id}/componentes`, {
      idComponente: elegido,
      idDistribuidor: typeof distSel === 'number' ? distSel : null,
      usarCostoReferencia: distSel === 'ref',
      cantidad,
      registroOportunidad: ro,
      numeroRegistro: ro ? nro : null,
    }, h),
    'Componente agregado',
  );
  const precios = c?.precios?.filter((p) => p.estado === 'ACTIVO') ?? [];
  const porRecursos = c?.modoCosto === 'POR_RECURSOS';
  // Selección por defecto: precio del distribuidor preferido, si existe
  const distSel = dist ?? (precios.find((p) => p.idDistribuidor === c?.idDistribuidor)?.idDistribuidor ?? 'ref');
  const costoSel = porRecursos
    ? { costo: c?.desglose?.costoUnitarioUsd ?? c?.costoUnitarioReferencia ?? '0', moneda: 'USD' }
    : distSel === 'ref'
      ? { costo: c?.costoUnitarioReferencia ?? '0', moneda: c?.monedaReferencia ?? 'USD' }
      : (() => { const p = precios.find((x) => x.idDistribuidor === distSel)!; return { costo: p.costoAdquisicion, moneda: p.moneda }; })();
  let previa: string | null = null;
  try {
    previa = c ? costoLinea(cantidad, convertirAUsd(costoSel.costo, costoSel.moneda, planilla.tipoCambio)) : null;
  } catch {
    previa = null;
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent title={`Agregar componente al ítem ${item.codigoItem}`} description={item.descripcion} className="max-w-2xl">
        {!elegido || !c ? (
          <BuscadorComponentes onElegir={(x) => { setElegido(x.id); setDist(null); }} excluir={item.componentes.map((x) => x.idComponente)} />
        ) : (
          <div className="space-y-5 px-5 py-5">
            <button onClick={() => setElegido(null)} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Elegir otro</button>
            <div className="flex items-start gap-3 rounded-lg border bg-subtle p-3">
              <div className={cn('grid size-9 place-items-center rounded-md', c.tipoComponente === 'BIEN' ? 'bg-card text-muted-foreground' : 'bg-info-soft text-info')}>
                {c.tipoComponente === 'BIEN' ? <Boxes className="size-4" /> : <Wrench className="size-4" />}
              </div>
              <div className="min-w-0 text-[13px]">
                <p className="font-medium"><span className="num mr-2">{c.codigoComponente}</span>{c.descripcion}</p>
                <p className="text-xs text-muted-foreground">{[c.marca?.nombre, c.modelo, c.unidadMedida.nombre, c.paisProcedencia?.nombre].filter(Boolean).join(' · ')}</p>
              </div>
            </div>
            {porRecursos ? (
              <Aviso tono="info" icono={Wrench}>Servicio calculado por recursos: se copiará su desglose ({c.recursos?.length ?? 0} recursos) convertido con el TC de la planilla ({planilla.tipoCambio}).</Aviso>
            ) : (
              <fieldset>
                <legend className="mb-2 text-xs font-medium text-foreground/80">Origen del costo</legend>
                <div className="space-y-1.5">
                  {[...precios.map((p) => ({ k: p.idDistribuidor as number | 'ref', l: p.distribuidor.razonSocial, costo: p.costoAdquisicion, moneda: p.moneda, sub: p.vigenteHasta ? `válido hasta ${p.vigenteHasta.slice(0, 10)}` : p.codigoProveedor ? `SKU ${p.codigoProveedor}` : undefined })), { k: 'ref' as const, l: 'Costo de referencia del catálogo', costo: c.costoUnitarioReferencia, moneda: c.monedaReferencia, sub: c.distribuidor ? `Distribuidor preferido: ${c.distribuidor.razonSocial}` : undefined }].map((o) => (
                    <label key={String(o.k)} className={cn('flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5', distSel === o.k ? 'border-primary bg-primary-soft/40 ring-1 ring-primary' : 'hover:bg-subtle')}>
                      <input type="radio" name="dist" className="accent-[var(--primary)]" checked={distSel === o.k} onChange={() => setDist(o.k)} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium">{o.l}</span>
                        {o.sub && <span className="block text-xs text-muted-foreground">{o.sub}</span>}
                      </span>
                      <span className="num text-[13px] font-medium">{formatMonto(o.costo, o.moneda)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="grid grid-cols-[140px_1fr] gap-4">
              <Field label={`Cantidad (${c.unidadMedida.abreviatura})`}>
                <Input autoFocus value={cantidad} onChange={(e) => setCantidad(e.target.value)} inputMode="decimal" className="num text-right" />
              </Field>
              <div className="flex flex-col justify-end gap-2">
                <label className="flex items-center gap-2 text-[13px]">
                  <Checkbox checked={ro} onChange={(e) => setRo(e.target.checked)} /> <BadgeCheck className="size-4 text-success" /> Registro de oportunidad
                </label>
                {ro && <Input value={nro} onChange={(e) => setNro(e.target.value)} placeholder="N.º de registro (opcional)" />}
              </div>
            </div>
          </div>
        )}
        <DialogFooter className="justify-between">
          <p className="text-xs text-muted-foreground">
            {previa !== null && <>Subtotal preliminar: <Monto valor={previa} className="font-medium text-foreground" /> <span className="text-muted-foreground/80">· el servidor confirma el importe</span></>}
          </p>
          <div className="flex gap-2">
            <Button onClick={onCerrar}>Cancelar</Button>
            <Button variant="primary" disabled={!c} loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: onCerrar })}>
              Agregar
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

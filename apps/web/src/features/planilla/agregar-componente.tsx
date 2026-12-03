'use client';
import { convertirAUsd, costoLinea, etiqueta, formatMonto } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BadgeCheck, Boxes, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input } from '@/components/ui/input';
import { Aviso, Monto } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { BuscadorComponentes } from '@/features/catalogo/buscador';
import { get, post } from '@/lib/api';
import type { Alternativa, Componente, EstadoCosto, ItemPlanilla, Planilla } from '@/lib/tipos';
import { Badge } from '@/components/ui/badge';
import { EstadoCostoBadge } from '@/features/catalogo/alternativas';
import { cn } from '@/lib/utils';
import { useMutacionPlanilla } from './comun';

export function AgregarComponente({ planilla, item, onCerrar }: { planilla: Planilla; item: ItemPlanilla; onCerrar: () => void }) {
  const [elegido, setElegido] = useState<number | null>(null);
  const [alt, setAlt] = useState<number | 'ref' | null>(null);
  const [cantidad, setCantidad] = useState('1');
  const [ro, setRo] = useState(false);
  const [nro, setNro] = useState('');
  const { data: c } = useQuery({ queryKey: ['componente', elegido], queryFn: () => get<Componente>(`/componentes/${elegido}`), enabled: !!elegido });
  const { data: alternativas } = useQuery({ queryKey: ['alternativas', elegido], queryFn: () => get<Alternativa[]>(`/componentes/${elegido}/alternativas`), enabled: !!elegido });
  const m = useMutacionPlanilla(planilla.id, (_: void, h) =>
    post<Planilla>(`/items/${item.id}/componentes`, {
      idComponente: elegido,
      idDistribuidor: null,
      idAlternativa: typeof altSel === 'number' ? altSel : null,
      usarCostoReferencia: altSel === 'ref',
      cantidad,
      registroOportunidad: ro,
      numeroRegistro: ro ? nro : null,
    }, h),
    'Componente agregado',
  );
  const hoy = new Date().toISOString().slice(0, 10);
  // Solo alternativas utilizables: activas, con proveedor activo y cotización vigente
  const utilizables = (alternativas ?? []).filter((a) => a.estado === 'ACTIVO' && (!a.vigenteHasta || a.vigenteHasta.slice(0, 10) >= hoy));
  const porRecursos = c?.modoCosto === 'POR_RECURSOS';
  // Selección por defecto: la alternativa preferida, si es utilizable
  const altSel = alt ?? (utilizables.find((a) => a.preferida)?.id ?? 'ref');
  const sel = typeof altSel === 'number' ? utilizables.find((a) => a.id === altSel) : undefined;
  const costoSel = porRecursos
    ? { costo: c?.desglose?.costoUnitarioUsd ?? c?.costoUnitarioReferencia ?? '0', moneda: 'USD' }
    : sel
      ? { costo: sel.costoAdquisicion, moneda: sel.moneda }
      : { costo: c?.costoUnitarioReferencia ?? '0', moneda: c?.monedaReferencia ?? 'USD' };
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
          <BuscadorComponentes onElegir={(x) => { setElegido(x.id); setAlt(null); }} excluir={item.componentes.map((x) => x.idComponente)} />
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
                <legend className="mb-2 text-xs font-medium text-foreground/80">Alternativa de adquisición</legend>
                <div className="space-y-1.5">
                  {[
                    ...utilizables.map((a) => ({
                      k: a.id as number | 'ref',
                      l: a.nombre ?? a.distribuidor.razonSocial,
                      sub: [a.nombre ? a.distribuidor.razonSocial : null, a.modalidad ? etiqueta(a.modalidad) : 'Sin modalidad (pendiente de revisión)', a.codigoIncoterm, a.vigenteHasta ? `válida hasta ${a.vigenteHasta.slice(0, 10)}` : null].filter(Boolean).join(' · '),
                      costo: a.costoAdquisicion,
                      economico: a.costoEconomico as string | null,
                      moneda: a.moneda,
                      estado: a.estadoCosto as EstadoCosto | null,
                      preferida: a.preferida,
                    })),
                    { k: 'ref' as const, l: 'Costo de referencia del catálogo', sub: 'Sin composición: queda pendiente de confirmación', costo: c.costoUnitarioReferencia, economico: null, moneda: c.monedaReferencia, estado: null, preferida: false },
                  ].map((o) => (
                    <label key={String(o.k)} className={cn('flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5', altSel === o.k ? 'border-primary bg-primary-soft/40 ring-1 ring-primary' : 'hover:bg-subtle')}>
                      <input type="radio" name="alternativa" className="accent-[var(--primary)]" checked={altSel === o.k} onChange={() => setAlt(o.k)} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium">{o.l}{o.preferida && <Badge tone="primary">Preferida</Badge>}{o.k !== 'ref' && <EstadoCostoBadge estado={o.estado} />}</span>
                        <span className="block text-xs text-muted-foreground">{o.sub}</span>
                      </span>
                      <span className="text-right">
                        <span className="num block text-[13px] font-medium">{formatMonto(o.costo, o.moneda)}</span>
                        {o.economico !== null && <span className="num block text-[11px] text-muted-foreground">econ. {formatMonto(o.economico, o.moneda)}</span>}
                      </span>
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

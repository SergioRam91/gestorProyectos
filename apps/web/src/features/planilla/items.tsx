'use client';
import { CondicionIva, RubroCosto, costoLinea, etiqueta, formatCantidad, formatMonto, formatPorcentaje } from '@erp/shared';
import {
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  ChevronRight,
  CircleSlash,
  Eye,
  MoreHorizontal,
  PencilLine,
  Plus,
  RotateCcw,
  Trash2,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Confirmar, Monto, Vacio } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Popover, PopoverContent, PopoverTrigger, Tip } from '@/components/ui/overlay';
import { del, patch, post } from '@/lib/api';
import type { ItemPlanilla, LineaPlanilla, Planilla } from '@/lib/tipos';
import { cn } from '@/lib/utils';
import { AgregarComponente } from './agregar-componente';
import { useMutacionPlanilla } from './comun';

/**
 * Datos tributarios de la línea. El costo YA incluye IVA: aquí se indica cuánto IVA contiene y qué
 * parte es crédito fiscal recuperable (vacío = no configurado: no se asume crédito).
 */
function DatosFiscales({ planilla, linea, editable }: { planilla: Planilla; linea: LineaPlanilla; editable: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [d, setD] = useState({ rubroCosto: linea.rubroCosto ?? 'BIEN', condicionIva: linea.condicionIva ?? 'GRAVADO', tasaIva: linea.tasaIva ?? '10', porcentajeCreditoFiscal: linea.porcentajeCreditoFiscal ?? '' });
  useEffect(() => {
    if (abierto) setD({ rubroCosto: linea.rubroCosto ?? 'BIEN', condicionIva: linea.condicionIva ?? 'GRAVADO', tasaIva: linea.tasaIva ?? '10', porcentajeCreditoFiscal: linea.porcentajeCreditoFiscal ?? '' });
  }, [abierto, linea]);
  const m = useMutacionPlanilla(planilla.id, (_: void, h) => patch<Planilla>(`/item-componentes/${linea.id}`, { ...d, porcentajeCreditoFiscal: d.porcentajeCreditoFiscal === '' ? null : d.porcentajeCreditoFiscal }, h), 'Datos tributarios actualizados');
  if (linea.tasaIva === null) return <span className="text-[11px]">IVA: modelo anterior</span>;
  const sinCredito = linea.porcentajeCreditoFiscal === null && linea.condicionIva === 'GRAVADO';
  const etiquetaIva = linea.condicionIva === 'GRAVADO' ? `IVA ${formatPorcentaje(linea.tasaIva)} incl.` : etiqueta(linea.condicionIva);
  const resumen = (
    <Badge tone={sinCredito ? 'warning' : 'neutral'} className="py-0">
      {etiqueta(linea.rubroCosto)} · {etiquetaIva} · crédito {sinCredito ? 'no configurado' : formatPorcentaje(linea.porcentajeCreditoFiscal ?? '0')}
    </Badge>
  );
  if (!editable) return <Tip contenido={`IVA incluido ${formatMonto(linea.ivaIncluido)} · crédito ${formatMonto(linea.creditoFiscal)} · costo económico ${formatMonto(linea.costoEconomico)}`}>{resumen}</Tip>;
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Datos tributarios de ${linea.codigoSnapshot}`}>{resumen}</button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-3 p-4">
        <p className="text-xs text-muted-foreground">El costo de la línea ya incluye IVA: no se suma de nuevo.</p>
        <Field label="Rubro">
          <Select value={d.rubroCosto} onChange={(e) => setD({ ...d, rubroCosto: e.target.value })}>
            {RubroCosto.map((r) => <option key={r} value={r}>{etiqueta(r)}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Condición IVA">
            <Select value={d.condicionIva} onChange={(e) => setD({ ...d, condicionIva: e.target.value as typeof d.condicionIva })}>
              {CondicionIva.map((c) => <option key={c} value={c}>{etiqueta(c)}</option>)}
            </Select>
          </Field>
          <Field label="Tasa IVA %">
            <Input className="num" value={d.tasaIva} disabled={d.condicionIva !== 'GRAVADO'} onChange={(e) => setD({ ...d, tasaIva: e.target.value })} />
          </Field>
        </div>
        <Field label="% del IVA acreditable" hint="Vacío = no configurado (no se asume crédito fiscal)">
          <Input className="num" value={d.porcentajeCreditoFiscal} placeholder="no configurado" onChange={(e) => setD({ ...d, porcentajeCreditoFiscal: e.target.value })} />
        </Field>
        <p className="text-xs text-muted-foreground">IVA incluido {formatMonto(linea.ivaIncluido)} · crédito {formatMonto(linea.creditoFiscal)} · costo económico {formatMonto(linea.costoEconomico)}</p>
        <Button variant="primary" className="w-full" loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => setAbierto(false) })}>Guardar</Button>
      </PopoverContent>
    </Popover>
  );
}

/** Input que confirma al salir o con Enter; Escape descarta. */
function CampoEnLinea({ valor, onGuardar, className, ariaLabel, onCambio, deshabilitado }: { valor: string; onGuardar: (v: string) => void; className?: string; ariaLabel: string; onCambio?: (v: string) => void; deshabilitado?: boolean }) {
  const [v, setV] = useState(valor);
  useEffect(() => setV(valor), [valor]);
  const confirmar = () => {
    if (v.trim() && v !== valor) onGuardar(v.trim());
    else setV(valor);
  };
  return (
    <Input
      value={v}
      disabled={deshabilitado}
      aria-label={ariaLabel}
      onChange={(e) => { setV(e.target.value); onCambio?.(e.target.value); }}
      onBlur={confirmar}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') { setV(valor); onCambio?.(valor); }
      }}
      className={cn('h-7 border-transparent bg-transparent shadow-none hover:border-input focus-visible:bg-card', className)}
    />
  );
}

function CostoOverride({ planilla, linea, puede }: { planilla: Planilla; linea: LineaPlanilla; puede: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [costo, setCosto] = useState(linea.costoUnitarioOriginal);
  const [moneda, setMoneda] = useState(linea.monedaOriginal);
  const m = useMutacionPlanilla(planilla.id, (b: object, h) => patch<Planilla>(`/item-componentes/${linea.id}`, b, h), 'Costo actualizado');
  const tieneRecursos = linea.recursos.length > 0;
  const contenido = (
    <span className="inline-flex flex-col items-end">
      <span className="inline-flex items-center gap-1">
        {linea.costoModificado && <PencilLine className="size-3 text-warning" aria-label="Costo modificado" />}
        <span className="num">{formatMonto(linea.costoUnitarioSnapshot)}</span>
      </span>
      {linea.monedaOriginal !== 'USD' && <span className="num text-[11px] text-muted-foreground">{formatMonto(linea.costoUnitarioOriginal, linea.monedaOriginal)}</span>}
    </span>
  );
  if (!puede || tieneRecursos) {
    return <Tip contenido={`Catálogo al incorporarlo: ${formatMonto(linea.costoUnitarioCatalogo, linea.monedaCatalogo)}`}><span>{contenido}</span></Tip>;
  }
  return (
    <Popover open={abierto} onOpenChange={(v) => { setAbierto(v); setCosto(linea.costoUnitarioOriginal); setMoneda(linea.monedaOriginal); }}>
      <PopoverTrigger asChild>
        <button className="rounded px-1 py-0.5 hover:bg-muted" aria-label="Modificar costo unitario">{contenido}</button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3">
        <p className="text-[13px] font-medium">Costo unitario aplicado</p>
        <p className="text-xs text-muted-foreground">
          Catálogo al incorporarlo: <span className="num">{formatMonto(linea.costoUnitarioCatalogo, linea.monedaCatalogo)}</span>. El cambio queda auditado y solo afecta a esta planilla.
        </p>
        <div className="grid grid-cols-[1fr_80px] gap-2">
          <Input value={costo} onChange={(e) => setCosto(e.target.value)} inputMode="decimal" className="num text-right" autoFocus aria-label="Costo unitario" />
          <Select value={moneda} onChange={(e) => setMoneda(e.target.value as 'USD' | 'PYG')} aria-label="Moneda"><option>USD</option><option>PYG</option></Select>
        </div>
        <div className="flex justify-between gap-2">
          <Button size="sm" variant="ghost" onClick={() => m.mutate({ restaurarCosto: true }, { onSuccess: () => setAbierto(false) })}><RotateCcw /> Catálogo actual</Button>
          <Button size="sm" variant="primary" loading={m.isPending} onClick={() => m.mutate({ costoUnitarioOriginal: costo, monedaOriginal: moneda }, { onSuccess: () => setAbierto(false) })}>Aplicar</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function FilaComponente({ planilla, linea, editable, puedeCosto }: { planilla: Planilla; linea: LineaPlanilla; editable: boolean; puedeCosto: boolean }) {
  const [cant, setCant] = useState(linea.cantidad);
  const [abierto, setAbierto] = useState(false);
  const [quitar, setQuitar] = useState(false);
  const m = useMutacionPlanilla(planilla.id, (b: object, h) => patch<Planilla>(`/item-componentes/${linea.id}`, b, h));
  const borrar = useMutacionPlanilla(planilla.id, (_: void, h) => del<Planilla>(`/item-componentes/${linea.id}`, h), 'Componente quitado');
  const rec = useMutacionPlanilla(planilla.id, ({ id, cantidad }: { id: number; cantidad: string }, h) => patch<Planilla>(`/item-componente-recursos/${id}`, { cantidad }, h));
  useEffect(() => setCant(linea.cantidad), [linea.cantidad]);
  let preliminar = linea.costoTotal;
  let esPreliminar = false;
  try {
    if (cant !== linea.cantidad) {
      preliminar = costoLinea(cant, linea.costoUnitarioSnapshot);
      esPreliminar = true;
    }
  } catch {
    /* cantidad inválida mientras se escribe */
  }
  const servicio = linea.recursos.length > 0;
  return (
    <>
      <tr className="group/linea border-b border-border/60 hover:bg-subtle/60">
        <td className="w-10" />
        <td className="py-2 pr-2">
          <div className="flex items-start gap-2">
            {servicio ? (
              <button onClick={() => setAbierto(!abierto)} className="mt-0.5 rounded p-0.5 text-muted-foreground hover:bg-muted" aria-label="Ver recursos" aria-expanded={abierto}>
                <ChevronRight className={cn('size-3.5 transition-transform', abierto && 'rotate-90')} />
              </button>
            ) : (
              <span className="mt-[7px] ml-1.5 size-1.5 shrink-0 rounded-full bg-border-strong" />
            )}
            <div className="min-w-0">
              <p className="text-[13px] leading-snug">
                <Link href={`/catalogo/componentes/${linea.idComponente}`} className="num mr-2 text-xs font-medium text-muted-foreground hover:text-primary">{linea.codigoSnapshot}</Link>
                {linea.descripcionSnapshot}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {[linea.marcaSnapshot, linea.modeloSnapshot].filter(Boolean).join(' ')}
                {linea.tipoSnapshot === 'SERVICIO' && <Badge tone="info" className="py-0"><Wrench />{servicio ? `${linea.recursos.length} recursos` : 'Servicio'}</Badge>}
                <DatosFiscales planilla={planilla} linea={linea} editable={editable} />
              </p>
            </div>
          </div>
        </td>
        <td className="px-2 text-[13px] text-muted-foreground">{linea.distribuidorSnapshot ?? '—'}</td>
        <td className="px-2">
          <div className="flex items-center justify-end gap-1">
            {editable ? (
              <CampoEnLinea valor={linea.cantidad} onCambio={setCant} onGuardar={(v) => m.mutate({ cantidad: v })} className="w-20 num text-right" ariaLabel={`Cantidad de ${linea.codigoSnapshot}`} />
            ) : (
              <span className="num">{formatCantidad(linea.cantidad)}</span>
            )}
            <span className="w-7 text-xs text-muted-foreground">{linea.unidadMedidaSnapshot}</span>
          </div>
        </td>
        <td className="px-2 text-right text-[13px]">
          <CostoOverride planilla={planilla} linea={linea} puede={editable && puedeCosto} />
        </td>
        <td className="px-2 text-right">
          <Monto valor={preliminar} className={cn('text-[13px]', esPreliminar && 'italic text-muted-foreground')} />
        </td>
        <td className="px-2 text-center">
          <Tip contenido={linea.registroOportunidad ? `Registro de oportunidad${linea.numeroRegistro ? `: ${linea.numeroRegistro}` : ''}` : 'Sin registro de oportunidad'}>
            <label className="inline-flex cursor-pointer items-center">
              <input
                type="checkbox"
                className="peer sr-only"
                checked={linea.registroOportunidad}
                disabled={!editable || m.isPending}
                onChange={(e) => m.mutate({ registroOportunidad: e.target.checked })}
                aria-label={`Registro de oportunidad de ${linea.codigoSnapshot}`}
              />
              <BadgeCheck className={cn('size-4 transition-colors', linea.registroOportunidad ? 'text-success' : 'text-border-strong', editable && 'hover:text-success/70')} />
            </label>
          </Tip>
        </td>
        <td className="w-10 pr-2 text-right">
          {editable && (
            <Button variant="ghost" size="icon-sm" className="opacity-0 group-hover/linea:opacity-100 focus-visible:opacity-100" onClick={() => setQuitar(true)} aria-label={`Quitar ${linea.codigoSnapshot}`}>
              <Trash2 />
            </Button>
          )}
        </td>
      </tr>
      {abierto &&
        linea.recursos.map((r) => (
          <tr key={r.id} className="border-b border-border/40 bg-subtle/50 text-xs text-muted-foreground">
            <td />
            <td className="py-1.5 pl-9 pr-2">
              <span className="num mr-2">{r.codigoSnapshot}</span>
              {r.descripcionSnapshot}
            </td>
            <td className="px-2">{r.monedaOriginal !== 'USD' && <span className="num">{formatMonto(r.costoUnitarioOriginal, r.monedaOriginal)}</span>}</td>
            <td className="px-2">
              <div className="flex items-center justify-end gap-1">
                {editable && puedeCosto ? (
                  <CampoEnLinea valor={r.cantidad} onGuardar={(v) => rec.mutate({ id: r.id, cantidad: v })} className="h-6 w-16 num text-right text-xs" ariaLabel={`Cantidad de ${r.codigoSnapshot}`} />
                ) : (
                  <span className="num">{formatCantidad(r.cantidad)}</span>
                )}
                <span className="w-7">{r.unidadMedidaSnapshot}</span>
              </div>
            </td>
            <td className="num px-2 text-right">{formatMonto(r.costoUnitarioUsd)}</td>
            <td className="num px-2 text-right">{formatMonto(r.costoTotalUsd)}</td>
            <td colSpan={2} className="px-2 text-[11px]">por unidad</td>
          </tr>
        ))}
      <Confirmar
        abierto={quitar}
        onAbierto={setQuitar}
        peligro
        titulo="Quitar componente"
        descripcion={<>Se quitará <b>{linea.codigoSnapshot}</b> del ítem. La operación queda registrada en la auditoría.</>}
        textoConfirmar="Quitar"
        cargando={borrar.isPending}
        onConfirmar={() => borrar.mutate(undefined, { onSuccess: () => setQuitar(false) })}
      />
    </>
  );
}

function FilaItem({ planilla, item, idx, total, editable, puedeCosto }: { planilla: Planilla; item: ItemPlanilla; idx: number; total: number; editable: boolean; puedeCosto: boolean }) {
  const [agregar, setAgregar] = useState(false);
  const [eliminar, setEliminar] = useState(false);
  const editar = useMutacionPlanilla(planilla.id, (b: object, h) => patch<Planilla>(`/items/${item.id}`, b, h));
  const borrar = useMutacionPlanilla(planilla.id, (_: void, h) => del<Planilla>(`/items/${item.id}`, h), 'Ítem eliminado');
  const mover = useMutacionPlanilla(planilla.id, (dir: -1 | 1, h) => {
    const ids = planilla.items.map((i) => i.id);
    const j = idx + dir;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    return post<Planilla>(`/planillas/${planilla.id}/items/reordenar`, { orden: ids }, h);
  });
  const excluido = item.estado === 'EXCLUIDO';
  return (
    <tbody className={cn(excluido && 'opacity-60')}>
      <tr className="border-y bg-subtle">
        <td className="w-10 py-2 pl-3">
          <span className="num grid size-6 place-items-center rounded-md border bg-card text-[11px] font-semibold">{item.numeroItem}</span>
        </td>
        <td className="py-2 pr-2" colSpan={4}>
          <div className="flex items-center gap-2">
            <span className="num shrink-0 text-[11px] text-muted-foreground">Ítem {item.codigoItem}</span>
            {editable ? (
              <CampoEnLinea valor={item.descripcion} onGuardar={(v) => editar.mutate({ descripcion: v })} className="font-semibold" ariaLabel={`Descripción del ítem ${item.codigoItem}`} />
            ) : (
              <span className="font-semibold">{item.descripcion}</span>
            )}
            {excluido && <Badge tone="outline"><CircleSlash /> Excluido</Badge>}
          </div>
        </td>
        <td className="px-2 text-right">
          <Monto valor={item.costoTotal} className="text-[13px] font-semibold" />
        </td>
        <td className="px-2 text-center">
          {item.registroOportunidad !== 'NINGUNO' && (
            <Tip contenido={`Registro de oportunidad: ${etiqueta(item.registroOportunidad).toLowerCase()}`}>
              <Badge tone="success" className="px-1.5">{item.registroOportunidad === 'TOTAL' ? 'RO' : 'RO parcial'}</Badge>
            </Tip>
          )}
        </td>
        <td className="w-10 pr-2 text-right">
          {editable && (
            <Menu>
              <MenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`Acciones del ítem ${item.codigoItem}`}><MoreHorizontal /></Button>
              </MenuTrigger>
              <MenuContent>
                <MenuItem onSelect={() => setAgregar(true)}><Plus /> Agregar componente</MenuItem>
                <MenuItem disabled={idx === 0} onSelect={() => mover.mutate(-1)}><ArrowUp /> Subir</MenuItem>
                <MenuItem disabled={idx === total - 1} onSelect={() => mover.mutate(1)}><ArrowDown /> Bajar</MenuItem>
                <MenuItem onSelect={() => editar.mutate({ estado: excluido ? 'ACTIVO' : 'EXCLUIDO' })}>
                  {excluido ? <Eye /> : <CircleSlash />} {excluido ? 'Incluir en el total' : 'Excluir del total'}
                </MenuItem>
                <MenuSeparator />
                <MenuItem peligro onSelect={() => setEliminar(true)}><Trash2 /> Eliminar ítem</MenuItem>
              </MenuContent>
            </Menu>
          )}
        </td>
      </tr>
      {item.componentes.map((l) => (
        <FilaComponente key={l.id} planilla={planilla} linea={l} editable={editable} puedeCosto={puedeCosto} />
      ))}
      {editable && (
        <tr>
          <td />
          <td colSpan={7} className="py-1.5">
            <button onClick={() => setAgregar(true)} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary-soft">
              <Plus className="size-3.5" /> Agregar componente
            </button>
          </td>
        </tr>
      )}
      {!editable && !item.componentes.length && (
        <tr><td /><td colSpan={7} className="py-2 text-xs text-muted-foreground">Sin componentes</td></tr>
      )}
      {agregar && <AgregarComponente planilla={planilla} item={item} onCerrar={() => setAgregar(false)} />}
      <Confirmar
        abierto={eliminar}
        onAbierto={setEliminar}
        peligro
        titulo={`Eliminar ítem ${item.codigoItem}`}
        descripcion={`Se eliminarán el ítem y sus ${item.componentes.length} componentes de este borrador.`}
        textoConfirmar="Eliminar"
        cargando={borrar.isPending}
        onConfirmar={() => borrar.mutate(undefined, { onSuccess: () => setEliminar(false) })}
      />
    </tbody>
  );
}

export function EditorItems({ planilla, editable, puedeCosto }: { planilla: Planilla; editable: boolean; puedeCosto: boolean }) {
  const [desc, setDesc] = useState('');
  const crear = useMutacionPlanilla(planilla.id, (_: void, h) => post<Planilla>(`/planillas/${planilla.id}/items`, { descripcion: desc }, h));
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[860px] border-collapse">
          <thead>
            <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="h-9 w-10" />
              <th className="text-left font-medium">Ítem / componente</th>
              <th className="px-2 text-left font-medium">Distribuidor</th>
              <th className="w-36 px-2 text-right font-medium">Cantidad</th>
              <th className="w-32 px-2 text-right font-medium">Unitario USD</th>
              <th className="w-32 px-2 text-right font-medium">Total USD</th>
              <th className="w-24 px-2 text-center font-medium"><Tip contenido="Registro de oportunidad"><span>RO</span></Tip></th>
              <th className="w-10" />
            </tr>
          </thead>
          {planilla.items.map((it, i) => (
            <FilaItem key={it.id} planilla={planilla} item={it} idx={i} total={planilla.items.length} editable={editable} puedeCosto={puedeCosto} />
          ))}
        </table>
      </div>
      {!planilla.items.length && (
        <Vacio titulo="La planilla no tiene ítems" descripcion="Agregue un ítem (ej. «FortiGate 50G + FortiCare 3 años») y luego sus componentes desde el catálogo." />
      )}
      {editable && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (desc.trim()) crear.mutate(undefined, { onSuccess: () => setDesc('') });
          }}
          className="flex items-end gap-2 border-t bg-subtle px-3 py-3"
        >
          <Field label="Nuevo ítem" className="flex-1">
            <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Descripción del ítem, ej. Switch de acceso PoE 24 puertos" />
          </Field>
          <Button type="submit" variant="primary" disabled={!desc.trim()} loading={crear.isPending}><Plus /> Agregar ítem</Button>
        </form>
      )}
    </div>
  );
}


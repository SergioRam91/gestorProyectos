'use client';
import { CondicionIva, RubroCosto, costoLinea, etiqueta, formatCantidad, formatMonto, formatPorcentaje } from '@erp/shared';
import {
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  ChevronRight,
  CircleSlash,
  Eye,
  GripVertical,
  MoreHorizontal,
  Ruler,
  HardHat,
  TriangleAlert,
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
import { useQuery } from '@tanstack/react-query';
import { EstadoCostoBadge } from '@/features/catalogo/alternativas';
import { del, get, patch, post } from '@/lib/api';
import type { Alternativa, ItemPlanilla, LineaPlanilla, Planilla, Presentacion } from '@/lib/tipos';
import { cn } from '@/lib/utils';
import { AgregarComponente } from './agregar-componente';
import { AgregarRecurso } from './agregar-recurso';
import { useMutacionPlanilla } from './comun';
import { Importe, SelectorMoneda, tituloSubtotal, tituloUnitario } from './moneda';

/**
 * Datos tributarios de la línea. El costo YA incluye IVA: aquí solo se indica cuánto IVA contiene.
 * El crédito fiscal no se pide en la planilla: se proyecta en el análisis financiero del proyecto.
 * Un % acreditable cargado antes se conserva sin cambios (no se envía ni se borra).
 */
function DatosFiscales({ planilla, linea, editable }: { planilla: Planilla; linea: LineaPlanilla; editable: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [d, setD] = useState({ rubroCosto: linea.rubroCosto ?? 'BIEN', condicionIva: linea.condicionIva ?? 'GRAVADO', tasaIva: linea.tasaIva ?? '10', porcentajeCreditoFiscal: linea.porcentajeCreditoFiscal ?? '' });
  useEffect(() => {
    if (abierto) setD({ rubroCosto: linea.rubroCosto ?? 'BIEN', condicionIva: linea.condicionIva ?? 'GRAVADO', tasaIva: linea.tasaIva ?? '10', porcentajeCreditoFiscal: linea.porcentajeCreditoFiscal ?? '' });
  }, [abierto, linea]);
  const m = useMutacionPlanilla(planilla.id, (_: void, h) => patch<Planilla>(`/item-componentes/${linea.id}`, { rubroCosto: d.rubroCosto, condicionIva: d.condicionIva, tasaIva: d.tasaIva }, h), 'Datos tributarios actualizados');
  if (linea.tasaIva === null) return <span className="text-[11px]">IVA: modelo anterior</span>;
  if (linea.ivaUnitarioSnapshot !== null) {
    // IVA y crédito tomados de la composición de la alternativa: no se re-desglosan con una tasa
    return (
      <Tip contenido={`IVA contenido ${formatMonto(linea.ivaIncluido)}, tomado del costo de adquisición. Se corrige en la alternativa de adquisición.`}>
        <Badge className="py-0">{etiqueta(linea.rubroCosto)} · IVA de la adquisición</Badge>
      </Tip>
    );
  }
  const etiquetaIva = linea.condicionIva === 'GRAVADO' ? `IVA ${formatPorcentaje(linea.tasaIva)} incl.` : etiqueta(linea.condicionIva);
  const resumen = (
    <Badge tone="neutral" className="py-0">
      {etiqueta(linea.rubroCosto)} · {etiquetaIva}
    </Badge>
  );
  if (!editable) return <Tip contenido={`IVA contenido ${formatMonto(linea.ivaIncluido)}`}>{resumen}</Tip>;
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
        <p className="text-xs text-muted-foreground">IVA contenido {formatMonto(linea.ivaIncluido)}. El crédito fiscal se proyecta en el análisis financiero del proyecto.</p>
        <Button variant="primary" className="w-full" loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => setAbierto(false) })}>Guardar</Button>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Alternativa de adquisición aplicada a la línea (snapshot): proveedor, modalidad, Incoterm,
 * calidad del costo y la composición congelada al incorporarla. En borrador permite cambiarla.
 */
function Adquisicion({ planilla, linea, editable }: { planilla: Planilla; linea: LineaPlanilla; editable: boolean }) {
  const [abierto, setAbierto] = useState(false);
  if (linea.tipoLinea === 'RECURSO') {
    return (
      <span className="block px-1 text-left">
        <span className="block truncate">Catálogo de recursos</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">Costo vigente copiado al agregarlo</span>
      </span>
    );
  }
  return <AdquisicionComponente planilla={planilla} linea={linea} editable={editable} abierto={abierto} setAbierto={setAbierto} />;
}

function AdquisicionComponente({ planilla, linea, editable, abierto, setAbierto }: { planilla: Planilla; linea: LineaPlanilla; editable: boolean; abierto: boolean; setAbierto: (v: boolean) => void }) {
  const comp = linea.composicionSnapshot;
  const { data: alternativas } = useQuery({
    queryKey: ['alternativas', linea.idComponente],
    queryFn: () => get<Alternativa[]>(`/componentes/${linea.idComponente}/alternativas`),
    enabled: abierto && editable && linea.recursos.length === 0,
  });
  const cambiar = useMutacionPlanilla(planilla.id, (idAlternativa: number | null, h) => patch<Planilla>(`/item-componentes/${linea.id}`, idAlternativa ? { idAlternativa } : { idDistribuidor: null }, h), 'Alternativa aplicada');
  const titulo = linea.recursos.length ? 'Recursos del servicio' : comp?.nombre ?? linea.distribuidorSnapshot ?? 'Costo de referencia';
  const resumen = (
    <span className="block min-w-0 text-left">
      <span className="block truncate">{titulo}</span>
      <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        {comp?.nombre && linea.distribuidorSnapshot && <span>{linea.distribuidorSnapshot}</span>}
        {linea.modalidadSnapshot && <span>{etiqueta(linea.modalidadSnapshot)}</span>}
        {linea.incotermSnapshot && <span className="num">{linea.incotermSnapshot}</span>}
        <EstadoCostoBadge estado={linea.estadoCosto} />
      </span>
    </span>
  );
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <button type="button" className="w-full rounded px-1 py-0.5 hover:bg-muted" aria-label={`Adquisición de ${linea.codigoSnapshot}`}>{resumen}</button>
      </PopoverTrigger>
      <PopoverContent className="w-96 space-y-3 p-4">
        <p className="text-[13px] font-medium">Costo de adquisición aplicado</p>
        {comp ? (
          <>
            <table className="w-full text-xs">
              <tbody>
                <tr><td className="py-0.5 text-muted-foreground">Precio de origen</td><td className="num text-right">{formatMonto(linea.precioOrigenSnapshot, linea.monedaOriginal)}</td></tr>
                {(comp.conceptos ?? []).filter((k) => k.computado).map((k, i) => (
                  <tr key={i}><td className="py-0.5 text-muted-foreground">+ {k.descripcion}</td><td className="num text-right">{formatMonto(k.total, linea.monedaOriginal)}</td></tr>
                ))}
                {Number(comp.importeEstimadoUnitario ?? 0) > 0 && (comp.metodoCostos === 'ESTIMACION_PORCENTUAL' || comp.metodoCostos === 'ESTIMACION_IMPORTE_FIJO') && (
                  <tr><td className="py-0.5 text-muted-foreground">+ Estimación {comp.metodoCostos === 'ESTIMACION_IMPORTE_FIJO' ? '(importe fijo)' : `${String(comp.porcentajeEstimacion)} %`}</td><td className="num text-right">{formatMonto(String(comp.importeEstimadoUnitario), linea.monedaOriginal)}</td></tr>
                )}
                <tr className="border-t font-medium"><td className="py-1">Costo total de adquisición unitario</td><td className="num text-right">{formatMonto(linea.costoUnitarioCatalogo, linea.monedaOriginal)}</td></tr>
                <tr><td className="py-0.5 text-muted-foreground">IVA contenido</td><td className="num text-right">{formatMonto(linea.ivaUnitarioSnapshot, linea.monedaOriginal)}</td></tr>
              </tbody>
            </table>
            <p className="text-[11px] text-muted-foreground">Copia congelada el {String(comp.fechaSnapshot ?? '').slice(0, 10)} con TC {String(comp.tipoCambioPlanilla ?? planilla.tipoCambio)}: los cambios posteriores de la alternativa no alteran esta planilla.</p>
          </>
        ) : linea.recursos.length ? (
          <p className="text-xs text-muted-foreground">Costo calculado a partir de los recursos del servicio. Se informa como pendiente de confirmación.</p>
        ) : (
          <p className="text-xs text-muted-foreground">{linea.costoModificado ? 'Costo modificado manualmente: reemplaza la composición y queda pendiente de confirmación.' : 'Costo de referencia del catálogo, sin composición: queda pendiente de confirmación.'}</p>
        )}
        {editable && linea.recursos.length === 0 && (
          <Field label="Cambiar alternativa">
            <Select
              value={linea.idAlternativa ?? ''}
              disabled={cambiar.isPending}
              onChange={(e) => cambiar.mutate(e.target.value ? Number(e.target.value) : null, { onSuccess: () => setAbierto(false) })}
            >
              <option value="">Costo de referencia del catálogo</option>
              {alternativas?.filter((a) => a.estado === 'ACTIVO' || a.id === linea.idAlternativa).map((a) => (
                <option key={a.id} value={a.id}>{a.nombre ?? a.distribuidor.razonSocial} · {a.modalidad ? etiqueta(a.modalidad) : 'sin modalidad'} · {formatMonto(a.costoAdquisicion, a.moneda)}</option>
              ))}
            </Select>
          </Field>
        )}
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
  const modo = planilla.visualizacionMoneda;
  // Principal: moneda cotizada (o Gs); secundario: el equivalente en la otra moneda
  const principal = modo === 'GUARANIES' ? formatMonto(linea.costoUnitarioLocal, 'PYG') : formatMonto(linea.costoUnitarioOriginal, linea.monedaOriginal);
  const secundario =
    modo === 'AMBAS'
      ? linea.monedaOriginal === 'PYG' ? formatMonto(linea.costoUnitarioSnapshot) : formatMonto(linea.costoUnitarioLocal, 'PYG')
      : modo === 'MONEDA_ADQUISICION' && linea.monedaOriginal !== 'USD' ? formatMonto(linea.costoUnitarioSnapshot) : null;
  const contenido = (
    <span className="inline-flex flex-col items-end">
      <span className="inline-flex items-center gap-1">
        {linea.costoModificado && <PencilLine className="size-3 text-warning" aria-label="Costo modificado" />}
        <span className="num">{principal}</span>
      </span>
      {secundario && <span className="num text-[11px] text-muted-foreground">{secundario}</span>}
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
  const rec = useMutacionPlanilla(planilla.id, ({ id, ...b }: { id: number; cantidad?: string; eliminado?: false }, h) => patch<Planilla>(`/item-componente-recursos/${id}`, b, h));
  const quitarRec = useMutacionPlanilla(planilla.id, (id: number, h) => del<Planilla>(`/item-componente-recursos/${id}`, h), 'Recurso quitado del servicio');
  const [agregarRec, setAgregarRec] = useState(false);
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
                <Link href={linea.tipoLinea === 'RECURSO' ? '/catalogo/recursos' : `/catalogo/componentes/${linea.idComponente}`} className="num mr-2 text-xs font-medium text-muted-foreground hover:text-primary">{linea.codigoSnapshot}</Link>
                {linea.descripcionSnapshot}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {[linea.marcaSnapshot, linea.modeloSnapshot].filter(Boolean).join(' ')}
                {linea.tipoLinea === 'RECURSO' ? (
                  <Badge tone="primary" className="py-0"><HardHat />{etiqueta(linea.tipoRecursoSnapshot)} · costo directo</Badge>
                ) : (
                  linea.tipoSnapshot === 'SERVICIO' && <Badge tone="info" className="py-0"><Wrench />{servicio ? `${linea.recursos.filter((r) => !r.eliminado).length} recursos${linea.recursos.some((r) => r.origen === 'AGREGADO' || r.eliminado || (r.cantidadOriginal !== null && Number(r.cantidadOriginal) !== Number(r.cantidad))) ? ' · personalizado' : ''}` : 'Servicio'}</Badge>
                )}
                <DatosFiscales planilla={planilla} linea={linea} editable={editable} />
              </p>
            </div>
          </div>
        </td>
        <td className="px-2 text-[13px]"><Adquisicion planilla={planilla} linea={linea} editable={editable} /></td>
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
          <Importe usd={preliminar} gs={linea.costoTotalLocal} modo={planilla.visualizacionMoneda} className={cn('text-[13px]', esPreliminar && 'italic text-muted-foreground')} />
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
        linea.recursos.map((r) => {
          const cambio = r.cantidadOriginal !== null && Number(r.cantidadOriginal) !== Number(r.cantidad);
          return (
            <tr key={r.id} className={cn('border-b border-border/40 bg-subtle/50 text-xs text-muted-foreground', r.eliminado && 'opacity-60')}>
              <td />
              <td className="py-1.5 pl-9 pr-2">
                <span className={cn(r.eliminado && 'line-through')}>
                  <span className="num mr-2">{r.codigoSnapshot}</span>
                  {r.descripcionSnapshot}
                </span>
                {r.origen === 'AGREGADO' && <Badge tone="primary" className="ml-2 py-0">Agregado</Badge>}
                {r.eliminado && <Badge tone="outline" className="ml-2 py-0">Quitado</Badge>}
                {cambio && !r.eliminado && <span className="ml-2 text-[11px]">estándar {formatCantidad(r.cantidadOriginal!)}</span>}
              </td>
              <td className="px-2">{r.monedaOriginal !== 'USD' && <span className="num">{formatMonto(r.costoUnitarioOriginal, r.monedaOriginal)}</span>}</td>
              <td className="px-2">
                <div className="flex items-center justify-end gap-1">
                  {editable && puedeCosto && !r.eliminado ? (
                    <CampoEnLinea valor={r.cantidad} onGuardar={(v) => rec.mutate({ id: r.id, cantidad: v })} className="h-6 w-16 num text-right text-xs" ariaLabel={`Cantidad de ${r.codigoSnapshot}`} />
                  ) : (
                    <span className="num">{formatCantidad(r.cantidad)}</span>
                  )}
                  <span className="w-7">{r.unidadMedidaSnapshot}</span>
                </div>
              </td>
              <td className="num px-2 text-right">{formatMonto(r.costoUnitarioUsd)}</td>
              <td className={cn('num px-2 text-right', r.eliminado && 'line-through')}>{formatMonto(r.costoTotalUsd)}</td>
              <td className="px-2 text-[11px]">por unidad</td>
              <td className="pr-2 text-right">
                {editable && puedeCosto && (r.eliminado ? (
                  <Button variant="ghost" size="icon-sm" onClick={() => rec.mutate({ id: r.id, eliminado: false })} aria-label={`Restaurar ${r.codigoSnapshot}`}><RotateCcw /></Button>
                ) : (
                  <Button variant="ghost" size="icon-sm" onClick={() => quitarRec.mutate(r.id)} aria-label={`Quitar ${r.codigoSnapshot} del servicio`}><Trash2 /></Button>
                ))}
              </td>
            </tr>
          );
        })}
      {abierto && editable && puedeCosto && (
        <tr className="border-b border-border/40 bg-subtle/50">
          <td />
          <td colSpan={7} className="py-1 pl-9">
            <button onClick={() => setAgregarRec(true)} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary-soft">
              <Plus className="size-3.5" /> Agregar recurso al servicio
            </button>
          </td>
        </tr>
      )}
      {agregarRec && (
        <AgregarRecurso
          planilla={planilla}
          url={`/item-componentes/${linea.id}/recursos`}
          titulo={`Agregar recurso a ${linea.codigoSnapshot}`}
          descripcion="Se suma solo a esta planilla: la composición estándar del servicio en el catálogo no cambia."
          excluir={linea.recursos.map((r) => r.idRecursoInterno).filter((x): x is number => x !== null)}
          onCerrar={() => setAgregarRec(false)}
        />
      )}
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

/**
 * Presentación contractual del ítem: unidad, presentación y cantidad que se ofertan a la entidad. Es independiente
 * de las unidades de compra de los componentes (no altera sus cantidades ni costos). Se propone desde el perfil de la
 * entidad del proyecto; la edición manual queda auditada con su motivo.
 */
function PresentacionContractual({ planilla, item, editable }: { planilla: Planilla; item: ItemPlanilla; editable: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [d, setD] = useState({ idUnidad: '', idPresentacion: '', cantidad: '1', motivo: '' });
  const { data: unidades } = useQuery({ queryKey: ['maestros', 'unidades'], queryFn: () => get<{ id: number; nombre: string; abreviatura: string }[]>('/maestros/unidades'), enabled: abierto });
  const { data: presentaciones } = useQuery({ queryKey: ['maestros', 'presentaciones'], queryFn: () => get<Presentacion[]>('/maestros/presentaciones'), enabled: abierto });
  useEffect(() => {
    if (abierto) setD({ idUnidad: item.idUnidadContractual ? String(item.idUnidadContractual) : '', idPresentacion: item.idPresentacion ? String(item.idPresentacion) : '', cantidad: item.cantidadContractual, motivo: '' });
  }, [abierto, item]);
  const m = useMutacionPlanilla(
    planilla.id,
    (_: void, h) => patch<Planilla>(`/items/${item.id}`, { idUnidadContractual: d.idUnidad ? Number(d.idUnidad) : null, idPresentacion: d.idPresentacion ? Number(d.idPresentacion) : null, cantidadContractual: d.cantidad, motivoCambioUnidad: d.motivo || null }, h),
    'Presentación contractual actualizada',
  );
  const perfil = planilla.proyecto.perfilEntidad;
  const recomendada = (u: number, pz: number) => perfil?.combinaciones.some((c) => c.idUnidad === u && c.idPresentacion === pz);
  const texto = item.unidadContractualSnapshot || item.presentacionSnapshot
    ? `${formatCantidad(item.cantidadContractual)} ${item.unidadContractualSnapshot ?? '—'}${item.presentacionSnapshot ? ` · ${item.presentacionSnapshot}` : ''}`
    : 'Sin unidad contractual';
  const chip = (
    <span className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] text-muted-foreground', item.advertenciaPerfil && 'border-warning/50 text-warning')}>
      <Ruler className="size-3" /> {texto}
      {item.unidadEditadaManual && <PencilLine className="size-3" aria-label="Editada manualmente" />}
      {item.advertenciaPerfil && <TriangleAlert className="size-3" aria-label="No coincide con el perfil de la entidad" />}
    </span>
  );
  const conTip = item.advertenciaPerfil ? <Tip contenido={item.advertenciaPerfil}>{chip}</Tip> : chip;
  if (!editable) return conTip;
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Presentación contractual del ítem ${item.codigoItem}`}>{conTip}</button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-3 p-4">
        <p className="text-[13px] font-medium">Presentación contractual del ítem</p>
        <p className="text-xs text-muted-foreground">
          Es la unidad que se oferta a la entidad. No cambia las cantidades ni los costos de los componentes.
          {perfil ? <> Perfil: <b>{perfil.codigo}</b>{perfil.estadoValidacion === 'PENDIENTE_VALIDACION' && ' (pendiente de validación)'}.</> : ' El proyecto no tiene perfil de entidad.'}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Unidad">
            <Select value={d.idUnidad} onChange={(e) => setD({ ...d, idUnidad: e.target.value })}>
              <option value="">—</option>
              {unidades?.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </Select>
          </Field>
          <Field label="Presentación">
            <Select value={d.idPresentacion} onChange={(e) => setD({ ...d, idPresentacion: e.target.value })}>
              <option value="">—</option>
              {presentaciones?.filter((x) => x.estado === 'ACTIVO').map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Cantidad contractual">
          <Input className="num text-right" value={d.cantidad} inputMode="decimal" onChange={(e) => setD({ ...d, cantidad: e.target.value })} />
        </Field>
        {perfil && perfil.combinaciones.length > 0 && d.idUnidad && d.idPresentacion && !recomendada(Number(d.idUnidad), Number(d.idPresentacion)) && (
          <p className="flex gap-1.5 text-xs text-warning"><TriangleAlert className="size-3.5 shrink-0" /> Esta combinación no figura en el perfil {perfil.codigo}. Se permite, pero quedará señalada.</p>
        )}
        <Field label="Motivo del cambio" hint="Queda registrado en la auditoría">
          <Input value={d.motivo} onChange={(e) => setD({ ...d, motivo: e.target.value })} placeholder="Ej. el pliego solicita la unidad «Lote»" />
        </Field>
        <Button variant="primary" className="w-full" loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => setAbierto(false) })}>Guardar</Button>
      </PopoverContent>
    </Popover>
  );
}

interface Arrastre {
  origen: number | null;
  destino: { id: number; antes: boolean } | null;
}

function FilaItem({
  planilla,
  item,
  idx,
  total,
  editable,
  puedeCosto,
  arrastre,
  onArrastre,
  onSoltar,
  moviendo,
}: {
  planilla: Planilla;
  item: ItemPlanilla;
  idx: number;
  total: number;
  editable: boolean;
  puedeCosto: boolean;
  arrastre: Arrastre;
  onArrastre: (a: Arrastre) => void;
  onSoltar: () => void;
  moviendo: boolean;
}) {
  const [agregar, setAgregar] = useState(false);
  const [agregarRecurso, setAgregarRecurso] = useState(false);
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
  const arrastrando = arrastre.origen === item.id;
  const destino = arrastre.destino?.id === item.id && arrastre.origen !== item.id ? arrastre.destino : null;
  return (
    <tbody
      className={cn(excluido && 'opacity-60', arrastrando && 'opacity-40', moviendo && 'pointer-events-none')}
      data-item={item.codigoItem}
      onDragOver={(e) => {
        if (!editable || arrastre.origen === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const r = e.currentTarget.getBoundingClientRect();
        const antes = e.clientY < r.top + r.height / 2;
        if (arrastre.destino?.id !== item.id || arrastre.destino.antes !== antes) onArrastre({ ...arrastre, destino: { id: item.id, antes } });
      }}
      onDrop={(e) => {
        if (!editable || arrastre.origen === null) return;
        e.preventDefault();
        onSoltar();
      }}
    >
      <tr className={cn('border-y bg-subtle', destino?.antes && 'shadow-[inset_0_2px_0_0_var(--color-primary)]')}>
        <td className="w-10 py-2 pl-1.5">
          <div className="flex items-center gap-0.5">
            {editable && (
              <span
                draggable
                role="button"
                tabIndex={-1}
                aria-label={`Arrastrar el ítem ${item.codigoItem} para reordenarlo`}
                title="Arrastrar para reordenar"
                className="cursor-grab rounded p-0.5 text-muted-foreground hover:bg-muted active:cursor-grabbing"
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(item.id));
                  onArrastre({ origen: item.id, destino: null });
                }}
                onDragEnd={() => onArrastre({ origen: null, destino: null })}
              >
                <GripVertical className="size-3.5" />
              </span>
            )}
            <span className="num grid size-6 place-items-center rounded-md border bg-card text-[11px] font-semibold">{item.numeroItem}</span>
          </div>
        </td>
        <td className="py-2 pr-2" colSpan={4}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="num shrink-0 text-[11px] text-muted-foreground">Ítem {item.codigoItem}</span>
            {editable ? (
              <CampoEnLinea valor={item.descripcion} onGuardar={(v) => editar.mutate({ descripcion: v })} className="min-w-[240px] flex-1 font-semibold" ariaLabel={`Descripción del ítem ${item.codigoItem}`} />
            ) : (
              <span className="font-semibold">{item.descripcion}</span>
            )}
            <PresentacionContractual planilla={planilla} item={item} editable={editable} />
            {excluido && <Badge tone="outline"><CircleSlash /> Excluido</Badge>}
          </div>
        </td>
        <td className="px-2 text-right">
          <Importe usd={item.costoTotal} gs={item.costoTotalLocal} modo={planilla.visualizacionMoneda} className="text-[13px]" fuerte />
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
                <MenuItem onSelect={() => setAgregarRecurso(true)}><HardHat /> Agregar recurso directo</MenuItem>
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
            <button onClick={() => setAgregarRecurso(true)} className="ml-1 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary-soft">
              <HardHat className="size-3.5" /> Agregar recurso
            </button>
          </td>
        </tr>
      )}
      {!editable && !item.componentes.length && (
        <tr><td /><td colSpan={7} className="py-2 text-xs text-muted-foreground">Sin componentes</td></tr>
      )}
      {destino && !destino.antes && <tr aria-hidden><td colSpan={8} className="h-0.5 bg-primary p-0" /></tr>}
      {agregar && <AgregarComponente planilla={planilla} item={item} onCerrar={() => setAgregar(false)} />}
      {agregarRecurso && (
        <AgregarRecurso
          planilla={planilla}
          url={`/items/${item.id}/recursos`}
          titulo={`Agregar recurso al ítem ${item.codigoItem}`}
          descripcion="Línea de costo directo con un recurso del catálogo (horas, viáticos, transporte, materiales…), junto a los bienes y servicios del ítem."
          onCerrar={() => setAgregarRecurso(false)}
        />
      )}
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

/** Nuevo orden de ítems al soltar `origen` antes o después de `destino` (se mueve el ítem completo con sus componentes). */
export function reordenar(ids: number[], origen: number, destino: number, antes: boolean): number[] {
  if (origen === destino) return ids;
  const resto = ids.filter((i) => i !== origen);
  const k = resto.indexOf(destino);
  resto.splice(antes ? k : k + 1, 0, origen);
  return resto;
}

export function EditorItems({ planilla, editable, puedeCosto }: { planilla: Planilla; editable: boolean; puedeCosto: boolean }) {
  const [desc, setDesc] = useState('');
  const [arrastre, setArrastre] = useState<Arrastre>({ origen: null, destino: null });
  const crear = useMutacionPlanilla(planilla.id, (_: void, h) => post<Planilla>(`/planillas/${planilla.id}/items`, { descripcion: desc }, h));
  // El orden se persiste en el servidor (transacción única); si falla, se recarga el orden vigente
  const ordenar = useMutacionPlanilla(planilla.id, (orden: number[], h) => post<Planilla>(`/planillas/${planilla.id}/items/reordenar`, { orden }, h), 'Orden de ítems guardado');
  const modo = planilla.visualizacionMoneda;
  const soltar = () => {
    const { origen, destino } = arrastre;
    setArrastre({ origen: null, destino: null });
    if (origen === null || !destino) return;
    const actual = planilla.items.map((i) => i.id);
    const nuevo = reordenar(actual, origen, destino.id, destino.antes);
    if (nuevo.join() !== actual.join()) ordenar.mutate(nuevo);
  };
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <SelectorMoneda planilla={planilla} />
        <p className="text-[11px] text-muted-foreground">
          {editable ? 'Arrastre un ítem por el asa para reordenarlo. ' : ''}
          {modo !== 'MONEDA_ADQUISICION' && (planilla.consolidacionLocal === 'POR_LINEA' ? 'Gs consolidados línea por línea' : 'Gs convertidos desde el total USD (planilla anterior)')}
          {modo !== 'MONEDA_ADQUISICION' && <> · TC <span className="num">{formatMonto(planilla.tipoCambio, 'PYG')}</span></>}
        </p>
      </div>
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[1000px] border-collapse">
          <thead>
            <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="h-9 w-14" />
              <th className="text-left font-medium">Ítem / componente</th>
              <th className="px-2 text-left font-medium">Alternativa de adquisición</th>
              <th className="w-28 px-2 text-right font-medium">Cantidad</th>
              <th className="w-36 px-2 text-right font-medium"><Tip contenido="Costo unitario total de adquisición (precio + IVA + importación y nacionalización)"><span>{tituloUnitario(modo)}</span></Tip></th>
              <th className="w-36 px-2 text-right font-medium">{tituloSubtotal(modo)}</th>
              <th className="w-16 px-2 text-center font-medium"><Tip contenido="Registro de oportunidad"><span>RO</span></Tip></th>
              <th className="w-10" />
            </tr>
          </thead>
          {planilla.items.map((it, i) => (
            <FilaItem
              key={it.id}
              planilla={planilla}
              item={it}
              idx={i}
              total={planilla.items.length}
              editable={editable}
              puedeCosto={puedeCosto}
              arrastre={arrastre}
              onArrastre={setArrastre}
              onSoltar={soltar}
              moviendo={ordenar.isPending}
            />
          ))}
          {planilla.items.length > 0 && (
            <tfoot>
              <tr className="border-t-2 text-[13px]">
                <td />
                <td colSpan={4} className="py-2.5 font-semibold">Total de la planilla (ítems activos, IVA incluido)</td>
                <td className="px-2 text-right">
                  <Importe usd={planilla.costoEjecucion} gs={planilla.totalesLocales.costoEjecucion} modo={modo} fuerte />
                </td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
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

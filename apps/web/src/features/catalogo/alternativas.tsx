'use client';
/**
 * Alternativas de adquisición de un componente (nivel 1 del costo): formulario en 8 secciones con
 * el cálculo en vivo. El cálculo lo hace SIEMPRE la API (motor compartido): la interfaz solo
 * muestra el resultado y su origen.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import {
  alternativaAdquisicionSchema,
  BaseConceptoAdquisicion,
  CategoriaConceptoAdquisicion,
  etiqueta,
  ETIQUETAS_ACREDITABILIDAD,
  formatMonto,
  ModalidadAdquisicion,
  TipoCalculoConcepto,
} from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Copy, Info, Pencil, Plus, Ship, Sparkles, Star, Trash2, Truck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useFieldArray, useForm, useWatch, type Control, type UseFormRegister } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Badge, EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, DataList } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Aviso, Codigo, Monto, Vacio } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter, Tip } from '@/components/ui/overlay';
import { useMaestro } from '@/features/opciones';
import { get, post, put } from '@/lib/api';
import type { Alternativa, Componente, EstadoCosto, ResultadoAdquisicionApi } from '@/lib/tipos';
import { aFechaInput, cn, fecha, hoyLocal } from '@/lib/utils';

type Form = z.input<typeof alternativaAdquisicionSchema>;
type Iva = Form['ivaPrecio'];

// ------------------------------------------------------------------ tratamiento de IVA (un selector)
type TipoIva = 'INCLUIDO' | 'ADICIONAL' | 'EXENTO' | 'NO_GRAVADO';
const TIPOS_IVA: [TipoIva, string][] = [
  ['INCLUIDO', 'IVA incluido en el importe'],
  ['ADICIONAL', 'IVA adicional (se suma)'],
  ['EXENTO', 'Exento'],
  ['NO_GRAVADO', 'No gravado'],
];
const tipoIvaDe = (t: Pick<Iva, 'condicion' | 'modo'>): TipoIva => (t.condicion === 'GRAVADO' ? t.modo : t.condicion);
const ivaDesdeTipo = (tipo: TipoIva, previo: Iva): Iva =>
  tipo === 'INCLUIDO' || tipo === 'ADICIONAL'
    ? { ...previo, condicion: 'GRAVADO', modo: tipo, tasa: previo.tasa && previo.tasa !== '0' ? previo.tasa : '10' }
    : { ...previo, condicion: tipo, modo: 'INCLUIDO', tasa: '0' };

const MODALIDADES: Record<string, { icono: React.ElementType; ayuda: string }> = {
  DISTRIBUIDOR_LOCAL: { icono: Truck, ayuda: 'Precio puesto en el país; normalmente sin costos de importación.' },
  DISTRIBUIDOR_EXTRANJERO: { icono: Ship, ayuda: 'Proveedor del exterior que entrega según el Incoterm convenido.' },
  IMPORTACION_DIRECTA: { icono: Ship, ayuda: 'La empresa importa: flete, seguro, despacho, aranceles e impuestos a su cargo.' },
  PRECIO_LISTA: { icono: Info, ayuda: 'Precio de referencia o de lista, sin cotización formal.' },
};

const ESTADO_TONO: Record<EstadoCosto, 'success' | 'warning' | 'danger'> = { CONFIRMADO: 'success', ESTIMADO: 'warning', PENDIENTE_REVISION: 'danger' };
export function EstadoCostoBadge({ estado }: { estado: EstadoCosto | null | undefined }) {
  if (!estado) return <Badge tone="danger">Pendiente de confirmación</Badge>;
  return <Badge tone={ESTADO_TONO[estado]}>{etiqueta(estado)}</Badge>;
}

const conceptoNuevo = (moneda: 'USD' | 'PYG'): Form['conceptos'] extends (infer T)[] | undefined ? T : never => ({
  descripcion: '',
  categoria: 'TRANSPORTE_INTERNACIONAL',
  tipoCalculo: 'IMPORTE_MANUAL',
  importe: '',
  moneda,
  tipoCambio: '',
  base: null,
  porcentaje: '',
  formula: '',
  iva: { condicion: 'NO_GRAVADO', tasa: '0', modo: 'INCLUIDO', acreditabilidad: 'NO_ACREDITABLE', porcentajeAcreditable: null },
  estado: 'ESTIMADO',
  proveedorResponsable: '',
  documentoRespaldo: '',
  observaciones: '',
});

function valoresIniciales(a: Alternativa | null, c: Componente): Form {
  const ivaComp: Iva = {
    condicion: c.condicionIva as Iva['condicion'],
    tasa: String(c.tasaIva ?? '10'),
    modo: 'INCLUIDO',
    acreditabilidad: c.porcentajeCreditoFiscal === null ? 'NO_DEFINIDA' : Number(c.porcentajeCreditoFiscal) >= 100 ? 'TOTAL' : Number(c.porcentajeCreditoFiscal) <= 0 ? 'NO_ACREDITABLE' : 'PARCIAL',
    porcentajeAcreditable: c.porcentajeCreditoFiscal !== null && Number(c.porcentajeCreditoFiscal) > 0 && Number(c.porcentajeCreditoFiscal) < 100 ? String(c.porcentajeCreditoFiscal) : null,
  };
  if (!a) {
    return {
      idDistribuidor: c.idDistribuidor ?? (undefined as unknown as number),
      nombre: '',
      codigoProveedor: '',
      modalidad: 'DISTRIBUIDOR_LOCAL',
      codigoIncoterm: null,
      lugarConvenido: '',
      idPaisOrigen: c.idPaisProcedencia,
      moneda: 'USD',
      precioBrutoOrigen: '',
      ivaPrecio: ivaComp,
      metodoCostos: 'DETALLADO',
      porcentajeEstimacion: null,
      conceptos: [],
      vigenteDesde: hoyLocal(),
      vigenteHasta: null,
      observaciones: '',
      estado: 'ACTIVO',
    };
  }
  const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
  return {
    idDistribuidor: a.idDistribuidor,
    nombre: a.nombre ?? '',
    codigoProveedor: a.codigoProveedor ?? '',
    // Una alternativa migrada no tiene modalidad: el usuario debe elegirla al revisarla
    modalidad: (a.modalidad ?? '') as Form['modalidad'],
    codigoIncoterm: a.codigoIncoterm,
    lugarConvenido: a.lugarConvenido ?? '',
    idPaisOrigen: a.idPaisOrigen,
    moneda: a.moneda,
    precioBrutoOrigen: String(a.precioBrutoOrigen),
    ivaPrecio: { condicion: a.ivaCondicion as Iva['condicion'], tasa: String(a.ivaTasa), modo: a.ivaModo as Iva['modo'], acreditabilidad: a.ivaAcreditabilidad as Iva['acreditabilidad'], porcentajeAcreditable: s(a.ivaPorcentajeAcreditable) },
    metodoCostos: a.metodoCostos,
    porcentajeEstimacion: s(a.porcentajeEstimacion),
    conceptos: a.conceptos.map((k) => ({
      descripcion: k.descripcion,
      categoria: k.categoria as never,
      tipoCalculo: k.tipoCalculo as never,
      importe: s(k.importe) ?? '',
      moneda: k.moneda,
      tipoCambio: s(k.tipoCambio) ?? '',
      fechaTipoCambio: aFechaInput(k.fechaTipoCambio) || null,
      fuenteTipoCambio: k.fuenteTipoCambio ?? '',
      base: k.base as never,
      porcentaje: s(k.porcentaje) ?? '',
      formula: k.formula ?? '',
      iva: { condicion: k.ivaCondicion as Iva['condicion'], tasa: String(k.ivaTasa), modo: k.ivaModo as Iva['modo'], acreditabilidad: k.ivaAcreditabilidad as Iva['acreditabilidad'], porcentajeAcreditable: s(k.ivaPorcentajeAcreditable) },
      estado: k.estado as never,
      proveedorResponsable: k.proveedorResponsable ?? '',
      documentoRespaldo: k.documentoRespaldo ?? '',
      observaciones: k.observaciones ?? '',
    })),
    vigenteDesde: aFechaInput(a.vigenteDesde) || hoyLocal(),
    vigenteHasta: aFechaInput(a.vigenteHasta) || null,
    observaciones: a.observaciones ?? '',
    estado: a.estado as 'ACTIVO',
  };
}

// ------------------------------------------------------------------ piezas del formulario
function Seccion({ n, titulo, descripcion, children }: { n: number; titulo: string; descripcion?: string; children: React.ReactNode }) {
  return (
    <section className="border-b px-5 py-5 last:border-0" aria-labelledby={`sec-${n}`}>
      <div className="mb-3 flex items-baseline gap-2">
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary-soft-foreground">{n}</span>
        <div>
          <h3 id={`sec-${n}`} className="text-[13px] font-semibold">{titulo}</h3>
          {descripcion && <p className="text-xs text-muted-foreground">{descripcion}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/** Selector compacto del tratamiento de IVA: tipo + tasa + acreditabilidad (+ % si es parcial). */
function TratamientoIva({ valor, onCambio, etiquetaCampo, soloAcreditabilidad = false, error }: { valor: Iva; onCambio: (v: Iva) => void; etiquetaCampo: string; soloAcreditabilidad?: boolean; error?: string }) {
  const tipo = tipoIvaDe(valor);
  const gravado = valor.condicion === 'GRAVADO';
  return (
    <div className="grid gap-2 sm:grid-cols-[1.3fr_80px_1.3fr_90px]">
      {!soloAcreditabilidad && (
        <>
          <Field label={`IVA (${etiquetaCampo})`}>
            <Select value={tipo} onChange={(e) => onCambio(ivaDesdeTipo(e.target.value as TipoIva, valor))}>
              {TIPOS_IVA.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Tasa %">
            <Input inputMode="decimal" className="num text-right" disabled={!gravado} value={valor.tasa} onChange={(e) => onCambio({ ...valor, tasa: e.target.value })} />
          </Field>
        </>
      )}
      <Field label="Crédito fiscal" className={soloAcreditabilidad ? 'sm:col-span-3' : undefined} hint={valor.acreditabilidad === 'NO_DEFINIDA' && (gravado || soloAcreditabilidad) ? 'Sin definir no se reconoce crédito.' : undefined}>
        <Select value={valor.acreditabilidad} disabled={!gravado && !soloAcreditabilidad} onChange={(e) => onCambio({ ...valor, acreditabilidad: e.target.value as Iva['acreditabilidad'], porcentajeAcreditable: e.target.value === 'PARCIAL' ? (valor.porcentajeAcreditable ?? '') : null })}>
          {Object.entries(ETIQUETAS_ACREDITABILIDAD).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </Field>
      <Field label="% acreditable" error={error}>
        <Input inputMode="decimal" className="num text-right" disabled={valor.acreditabilidad !== 'PARCIAL'} value={String(valor.porcentajeAcreditable ?? '')} onChange={(e) => onCambio({ ...valor, porcentajeAcreditable: e.target.value })} />
      </Field>
    </div>
  );
}

function FilaConcepto({ i, control, register, setIva, quitar, duplicar, moneda, resultado, errores }: {
  i: number;
  control: Control<Form>;
  register: UseFormRegister<Form>;
  setIva: (v: Iva) => void;
  quitar: () => void;
  duplicar: () => void;
  moneda: string;
  resultado?: ResultadoAdquisicionApi['conceptos'][number];
  errores?: Record<string, { message?: string } | undefined>;
}) {
  const k = useWatch({ control, name: `conceptos.${i}` });
  if (!k) return null;
  const esIvaImportacion = k.categoria === 'IVA_IMPORTACION';
  return (
    <li className={cn('rounded-lg border bg-card p-3', resultado && !resultado.computado && 'border-dashed bg-subtle')}>
      <div className="grid gap-2 md:grid-cols-[1.6fr_1.2fr_1.2fr_110px]">
        <Field label="Concepto" required error={errores?.descripcion?.message}><Input placeholder="Flete Miami – Asunción" {...register(`conceptos.${i}.descripcion`)} /></Field>
        <Field label="Categoría">
          <Select {...register(`conceptos.${i}.categoria`)}>{CategoriaConceptoAdquisicion.map((c) => <option key={c} value={c}>{etiqueta(c)}</option>)}</Select>
        </Field>
        <Field label="Cálculo">
          <Select {...register(`conceptos.${i}.tipoCalculo`)}>{TipoCalculoConcepto.map((c) => <option key={c} value={c}>{etiqueta(c)}</option>)}</Select>
        </Field>
        <Field label="Estado">
          <Select {...register(`conceptos.${i}.estado`)}><option value="ESTIMADO">Estimado</option><option value="CONFIRMADO">Confirmado</option><option value="DESCARTADO">Descartado</option></Select>
        </Field>
      </div>
      <div className="mt-2 grid gap-2 md:grid-cols-[1.2fr_90px_1fr_1.6fr]">
        {(k.tipoCalculo === 'IMPORTE_MANUAL' || k.tipoCalculo === 'INFORMATIVO') && (
          <Field label="Importe" required error={errores?.importe?.message}><Input inputMode="decimal" className="num text-right" {...register(`conceptos.${i}.importe`)} /></Field>
        )}
        {k.tipoCalculo === 'PORCENTAJE_BASE' && (
          <>
            <Field label="Porcentaje %" required error={errores?.porcentaje?.message}><Input inputMode="decimal" className="num text-right" {...register(`conceptos.${i}.porcentaje`)} /></Field>
            <Field label="Base" className="md:col-span-3" error={errores?.base?.message}>
              <Select {...register(`conceptos.${i}.base`)}><option value="">Seleccione…</option>{BaseConceptoAdquisicion.map((b) => <option key={b} value={b}>{etiqueta(b)}</option>)}</Select>
            </Field>
          </>
        )}
        {k.tipoCalculo === 'FORMULA' && (
          <Field label="Fórmula" className="md:col-span-4" required error={errores?.formula?.message} hint="Variables: ORIGEN, TRANSPORTE, SEGURO, CIF, ARANCELES, TASAS, ADUANA, ACUMULADO. Operadores + − * / y paréntesis.">
            <Input className="num" placeholder="ADUANA * 10 / 100" {...register(`conceptos.${i}.formula`)} />
          </Field>
        )}
        {(k.tipoCalculo === 'IMPORTE_MANUAL' || k.tipoCalculo === 'INFORMATIVO') && (
          <>
            <Field label="Moneda"><Select {...register(`conceptos.${i}.moneda`)}><option value="USD">USD</option><option value="PYG">PYG</option></Select></Field>
            {k.moneda !== moneda ? (
              <>
                <Field label="Tipo de cambio (₲ por US$)" required><Input inputMode="decimal" className="num text-right" {...register(`conceptos.${i}.tipoCambio`)} /></Field>
                <Field label="Fecha y fuente del TC">
                  <div className="flex gap-1.5"><Input type="date" {...register(`conceptos.${i}.fechaTipoCambio`)} /><Input placeholder="BCP, banco…" {...register(`conceptos.${i}.fuenteTipoCambio`)} /></div>
                </Field>
              </>
            ) : <div className="md:col-span-2" />}
          </>
        )}
      </div>
      <div className="mt-2">
        {esIvaImportacion ? (
          <>
            <p className="mb-1 text-xs text-muted-foreground">Todo el importe de este concepto es IVA: solo se define su acreditabilidad.</p>
            <TratamientoIva soloAcreditabilidad etiquetaCampo="concepto" valor={k.iva as Iva} onCambio={setIva} />
          </>
        ) : (
          <TratamientoIva etiquetaCampo="concepto" valor={k.iva as Iva} onCambio={setIva} />
        )}
      </div>
      <div className="mt-2 grid gap-2 md:grid-cols-[1fr_1fr_auto]">
        <Field label="Proveedor responsable"><Input {...register(`conceptos.${i}.proveedorResponsable`)} /></Field>
        <Field label="Documento de respaldo"><Input placeholder="Cotización, factura, DUA…" {...register(`conceptos.${i}.documentoRespaldo`)} /></Field>
        <div className="flex items-end gap-1">
          <Tip contenido="Duplicar concepto"><Button type="button" variant="ghost" size="icon-sm" onClick={duplicar} aria-label="Duplicar concepto"><Copy /></Button></Tip>
          <Tip contenido="Quitar concepto"><Button type="button" variant="ghost" size="icon-sm" onClick={quitar} aria-label="Quitar concepto"><Trash2 /></Button></Tip>
        </div>
      </div>
      {resultado && (
        <p className={cn('mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2 text-xs', resultado.computado ? 'text-muted-foreground' : 'text-warning')}>
          {resultado.computado ? <CheckCircle2 className="size-3.5 text-success" /> : <AlertTriangle className="size-3.5" />}
          <span>{resultado.origen}</span>
          {resultado.computado ? (
            <>
              <span>Total <b className="num text-foreground">{formatMonto(resultado.total, moneda)}</b></span>
              <span>IVA <span className="num">{formatMonto(resultado.iva, moneda)}</span></span>
              <span>Crédito <span className="num">{formatMonto(resultado.credito, moneda)}</span></span>
            </>
          ) : <span>{resultado.motivoNoComputado}</span>}
        </p>
      )}
    </li>
  );
}

function ResultadoCosto({ r, cargando, error }: { r: ResultadoAdquisicionApi | null; cargando: boolean; error: string | null }) {
  if (error) return <Aviso tono="danger">{error}</Aviso>;
  if (!r) return <p className="text-xs text-muted-foreground">{cargando ? 'Calculando…' : 'Complete el precio para ver el resultado.'}</p>;
  const m = r.moneda;
  const filas: [string, string, string?][] = [
    ['Precio bruto de origen', r.precioOrigen, r.precio.ivaIncluido !== '0.000000' ? `contiene IVA ${formatMonto(r.precio.ivaIncluido, m)}` : undefined],
    ...(r.precio.ivaAdicional !== '0.000000' ? [['IVA adicional del precio', r.precio.ivaAdicional] as [string, string]] : []),
    ...Object.entries(r.porGrupo).filter(([, v]) => Number(v) !== 0).map(([g, v]) => [g === 'ESTIMACION' ? `Estimación ${r.estimacion.porcentaje} %` : etiqueta(g), v] as [string, string]),
  ];
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_260px]">
      <table className="w-full text-[13px]">
        <tbody>
          {filas.map(([l, v, nota]) => (
            <tr key={l} className="border-b">
              <td className="py-1.5">{l}{nota && <span className="ml-2 text-xs text-muted-foreground">{nota}</span>}</td>
              <td className="num py-1.5 text-right">{formatMonto(v, m)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-2">Costo total bruto</td>
            <td className="num py-2 text-right">{formatMonto(r.costoTotalBruto, m)}</td>
          </tr>
          <tr className="text-muted-foreground">
            <td className="py-1">IVA contenido en el costo</td>
            <td className="num py-1 text-right">{formatMonto(r.ivaTotal, m)}</td>
          </tr>
          <tr className="text-success">
            <td className="py-1">− Crédito fiscal reconocido</td>
            <td className="num py-1 text-right">{formatMonto(r.creditoReconocido, m)}</td>
          </tr>
          <tr className="border-t font-semibold">
            <td className="py-2">Costo económico</td>
            <td className="num py-2 text-right">{formatMonto(r.costoEconomico, m)}</td>
          </tr>
        </tbody>
      </table>
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-xs">Calidad del costo <EstadoCostoBadge estado={r.estadoCosto} /></div>
        {Number(r.importeEstimado) > 0 && <p className="text-xs text-muted-foreground">Parte estimada: <span className="num">{formatMonto(r.importeEstimado, m)}</span></p>}
        {!r.estimacion.activa && r.estimacion.importe && (
          <p className="text-xs text-muted-foreground">
            Estimación de referencia ({r.estimacion.porcentaje} %): {formatMonto(r.estimacion.importe, m)} · diferencia con el detalle {formatMonto(r.estimacion.diferenciaConDetalle, m)}. No se suma.
          </p>
        )}
        {r.advertencias.map((a) => <Aviso key={a} tono="warning" className="text-xs">{a}</Aviso>)}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ formulario
export function FormAlternativa({ c, alternativa, abierto, onAbierto }: { c: Componente; alternativa: Alternativa | null; abierto: boolean; onAbierto: (v: boolean) => void }) {
  const qc = useQueryClient();
  const dists = useMaestro<{ id: number; razonSocial: string; estado: string }>('distribuidores').data;
  const paises = useMaestro<{ id: number; nombre: string }>('paises').data;
  const incoterms = useQuery({ queryKey: ['incoterms'], queryFn: () => get<{ codigo: string; nombre: string; descripcion: string | null }[]>('/incoterms'), staleTime: 300_000 }).data;
  const f = useForm<Form>({ resolver: zodResolver(alternativaAdquisicionSchema), defaultValues: valoresIniciales(alternativa, c) });
  const conceptos = useFieldArray({ control: f.control, name: 'conceptos' });
  const v = useWatch({ control: f.control }) as Form;
  const e = f.formState.errors;

  // Cálculo en vivo con el motor de la API (debounce)
  const [res, setRes] = useState<{ r: ResultadoAdquisicionApi | null; error: string | null; cargando: boolean }>({ r: alternativa?.detalleCalculo && 'costoTotalBruto' in alternativa.detalleCalculo ? alternativa.detalleCalculo : null, error: null, cargando: false });
  const entrada = useMemo(
    () => JSON.stringify({ moneda: v.moneda, precioBrutoOrigen: v.precioBrutoOrigen, ivaPrecio: v.ivaPrecio, metodoCostos: v.metodoCostos, porcentajeEstimacion: v.porcentajeEstimacion || null, conceptos: v.conceptos }),
    [v.moneda, v.precioBrutoOrigen, v.ivaPrecio, v.metodoCostos, v.porcentajeEstimacion, v.conceptos],
  );
  useEffect(() => {
    if (!v.precioBrutoOrigen || Number.isNaN(Number(v.precioBrutoOrigen))) return;
    setRes((x) => ({ ...x, cargando: true }));
    const t = setTimeout(() => {
      post<ResultadoAdquisicionApi>('/alternativas/simular', JSON.parse(entrada))
        .then((r) => setRes({ r, error: null, cargando: false }))
        .catch((err: Error) => setRes({ r: null, error: err.message, cargando: false }));
    }, 350);
    return () => clearTimeout(t);
  }, [entrada, v.precioBrutoOrigen]);

  const sugerencia = useMutation({
    mutationFn: () => {
      const q = new URLSearchParams({ idComponente: String(c.id) });
      if (v.modalidad) q.set('modalidad', v.modalidad);
      if (v.idDistribuidor) q.set('idDistribuidor', String(v.idDistribuidor));
      if (v.idPaisOrigen) q.set('idPaisOrigen', String(v.idPaisOrigen));
      return get<{ porcentaje: string | null; aviso: string; parametro: { descripcion: string } | null }>(`/alternativas/sugerencia-estimacion?${q}`);
    },
    onSuccess: (s) => {
      if (!s.porcentaje) return toast.info('No hay un porcentaje de estimación configurado para esta combinación');
      f.setValue('porcentajeEstimacion', s.porcentaje, { shouldDirty: true });
      // Sin costos detallados, la estimación pasa a ser el método; con detalle cargado queda como
      // referencia (no se reemplazan costos reales ni se suman ambos)
      const conDetalle = (f.getValues('conceptos') ?? []).length > 0;
      if (!conDetalle) f.setValue('metodoCostos', 'ESTIMACION_PORCENTUAL', { shouldDirty: true });
      toast.success(`Sugerencia aplicada: ${s.porcentaje} %`, {
        description: `${s.parametro?.descripcion ?? ''}. ${s.aviso}${conDetalle ? ' Hay costos detallados: el porcentaje queda como referencia y no se suma.' : ''}`,
      });
    },
  });

  const guardar = useMutation({
    mutationFn: (d: Form) => (alternativa ? put<Alternativa>(`/alternativas/${alternativa.id}`, d) : post<Alternativa>(`/componentes/${c.id}/alternativas`, d)),
    onSuccess: (a) => {
      toast.success(alternativa ? 'Alternativa actualizada' : 'Alternativa registrada', { description: `Costo total bruto ${formatMonto(a.costoAdquisicion, a.moneda)} · económico ${formatMonto(a.costoEconomico, a.moneda)}` });
      qc.invalidateQueries({ queryKey: ['alternativas', c.id] });
      qc.invalidateQueries({ queryKey: ['componente', c.id] });
      qc.invalidateQueries({ queryKey: ['historial-precios', c.id] });
      onAbierto(false);
    },
  });

  const estimacion = v.metodoCostos === 'ESTIMACION_PORCENTUAL';
  const conImportacion = v.modalidad === 'IMPORTACION_DIRECTA' || v.modalidad === 'DISTRIBUIDOR_EXTRANJERO';
  const errConceptos = e.conceptos as unknown as Record<string, { message?: string } | undefined>[] | undefined;

  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent
        className="max-w-5xl"
        title={alternativa ? `Alternativa de adquisición${alternativa.nombre ? ` · ${alternativa.nombre}` : ''}` : 'Nueva alternativa de adquisición'}
        description="Precio + costos adicionales + impuestos = costo total bruto; menos el crédito fiscal reconocido = costo económico. Sin cálculos de rentabilidad: el análisis es del proyecto."
      >
        <form id="form-alternativa" onSubmit={f.handleSubmit((d) => guardar.mutate(d))} noValidate>
          {alternativa?.pendienteRevision && (
            <Aviso tono="warning" className="m-5 mb-0">
              Costo migrado de la versión anterior (importe final con IVA incluido según el componente). Elija la modalidad, revise el precio de origen y cargue los costos adicionales que correspondan; al guardar queda revisada.
            </Aviso>
          )}
          <Seccion n={1} titulo="Datos generales del componente">
            <DataList items={[['Componente', <span key="c"><Codigo className="mr-2 text-foreground">{c.codigoComponente}</Codigo>{c.descripcion}</span>], ['Tipo', etiqueta(c.tipoComponente)], ['Rubro', etiqueta(c.rubroCosto)], ['Unidad', c.unidadMedida.nombre]]} />
          </Seccion>

          <Seccion n={2} titulo="Proveedor">
            <div className="grid gap-3 md:grid-cols-[1.4fr_1fr_1fr]">
              <Field label="Proveedor" required error={e.idDistribuidor?.message}>
                <Select {...f.register('idDistribuidor', { valueAsNumber: true })}>
                  <option value="">Seleccione…</option>
                  {dists?.filter((d) => d.estado === 'ACTIVO' || d.id === alternativa?.idDistribuidor).map((d) => <option key={d.id} value={d.id}>{d.razonSocial}</option>)}
                </Select>
              </Field>
              <Field label="Nombre de la alternativa" hint="Ej.: EXW Miami, distribuidor local"><Input {...f.register('nombre')} /></Field>
              <Field label="SKU del proveedor"><Input className="num" {...f.register('codigoProveedor')} /></Field>
            </div>
          </Seccion>

          <Seccion n={3} titulo="Modalidad de adquisición">
            <div role="radiogroup" aria-label="Modalidad de adquisición" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {ModalidadAdquisicion.map((m) => {
                const { icono: Icono, ayuda } = MODALIDADES[m];
                const sel = v.modalidad === m;
                return (
                  <label key={m} className={cn('flex cursor-pointer gap-2 rounded-lg border p-3 text-[13px] transition-colors', sel ? 'border-primary bg-primary-soft/40' : 'hover:bg-muted/50')}>
                    <input type="radio" value={m} className="sr-only" {...f.register('modalidad')} />
                    <Icono className={cn('mt-0.5 size-4 shrink-0', sel ? 'text-primary' : 'text-muted-foreground')} />
                    <span><span className="font-medium">{etiqueta(m)}</span><span className="mt-0.5 block text-xs text-muted-foreground">{ayuda}</span></span>
                  </label>
                );
              })}
            </div>
            {e.modalidad && <p className="mt-1 text-xs text-destructive">Elija la modalidad de adquisición</p>}
          </Seccion>

          <Seccion n={4} titulo="Condiciones comerciales e Incoterm" descripcion="El Incoterm es referencia de responsabilidades: los costos que se suman son los que se cargan en la composición.">
            <div className="grid gap-3 md:grid-cols-5">
              <Field label="Incoterm">
                <Select {...f.register('codigoIncoterm')}>
                  <option value="">Sin Incoterm</option>
                  {incoterms?.map((i) => <option key={i.codigo} value={i.codigo}>{i.codigo} · {i.nombre}</option>)}
                </Select>
              </Field>
              <Field label="Lugar convenido"><Input placeholder="Miami, FL" {...f.register('lugarConvenido')} /></Field>
              <Field label="País de origen">
                <Select {...f.register('idPaisOrigen', { setValueAs: (x) => (x === '' || x === null ? null : Number(x)) })}>
                  <option value="">—</option>
                  {paises?.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </Select>
              </Field>
              <Field label="Fecha de cotización"><Input type="date" {...f.register('vigenteDesde')} /></Field>
              <Field label="Válida hasta" error={e.vigenteHasta?.message}><Input type="date" {...f.register('vigenteHasta')} /></Field>
            </div>
          </Seccion>

          <Seccion n={5} titulo="Precio bruto" descripcion="El precio tal como lo cotiza el proveedor. Indique si incluye o no el IVA para no duplicarlo.">
            <div className="grid gap-3 md:grid-cols-[1fr_100px_2fr]">
              <Field label="Precio bruto de origen" required error={e.precioBrutoOrigen?.message}>
                <Input inputMode="decimal" className="num text-right" {...f.register('precioBrutoOrigen')} />
              </Field>
              <Field label="Moneda"><Select {...f.register('moneda')}><option value="USD">USD</option><option value="PYG">PYG</option></Select></Field>
              <div className="grid grid-cols-[1.3fr_80px] gap-2">
                <Field label="IVA del precio">
                  <Select value={tipoIvaDe(v.ivaPrecio)} onChange={(x) => f.setValue('ivaPrecio', ivaDesdeTipo(x.target.value as TipoIva, v.ivaPrecio), { shouldDirty: true })}>
                    {TIPOS_IVA.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </Select>
                </Field>
                <Field label="Tasa %"><Input inputMode="decimal" className="num text-right" disabled={v.ivaPrecio.condicion !== 'GRAVADO'} {...f.register('ivaPrecio.tasa')} /></Field>
              </div>
            </div>
          </Seccion>

          <Seccion n={6} titulo="Composición de costos adicionales" descripcion="Transporte, seguro, despacho, aranceles, IVA de importación, tasas, almacenamiento… sin límite de conceptos. Cada porcentaje se calcula solo sobre los conceptos anteriores.">
            <div className="mb-3 flex flex-wrap items-end gap-3">
              <Field label="Método">
                <Select {...f.register('metodoCostos')}>
                  <option value="DETALLADO">Costos detallados (reales)</option>
                  <option value="ESTIMACION_PORCENTUAL">Estimación porcentual</option>
                </Select>
              </Field>
              <Field label="% de estimación" error={e.porcentajeEstimacion?.message} hint={estimacion ? 'Sobre el precio de origen; reemplaza al detalle.' : 'Queda como referencia, no se suma.'}>
                <Input inputMode="decimal" className="num w-28 text-right" {...f.register('porcentajeEstimacion')} />
              </Field>
              <Button type="button" size="sm" onClick={() => sugerencia.mutate()} loading={sugerencia.isPending}><Sparkles /> Sugerir porcentaje</Button>
              <span className="text-xs text-muted-foreground">El porcentaje sugerido es una referencia editable, no una tasa legal.</span>
            </div>
            {estimacion && conceptos.fields.length > 0 && (
              <Aviso tono="info" className="mb-3 text-xs">Con la estimación activa, los conceptos cargados se conservan pero no se suman (no se duplica el costo). Cambie a “Costos detallados” cuando tenga los costos reales.</Aviso>
            )}
            {!conImportacion && !conceptos.fields.length && <p className="mb-2 text-xs text-muted-foreground">Una compra local normalmente no tiene costos adicionales; agregue fletes u otros gastos si corresponden.</p>}
            <ol className="space-y-2">
              {conceptos.fields.map((fld, i) => (
                <FilaConcepto
                  key={fld.id}
                  i={i}
                  control={f.control}
                  register={f.register}
                  setIva={(iva) => f.setValue(`conceptos.${i}.iva`, iva, { shouldDirty: true })}
                  quitar={() => conceptos.remove(i)}
                  duplicar={() => conceptos.insert(i + 1, { ...f.getValues(`conceptos.${i}`) })}
                  moneda={v.moneda}
                  resultado={res.r?.conceptos[i]}
                  errores={errConceptos?.[i]}
                />
              ))}
            </ol>
            <Button type="button" size="sm" className="mt-2" onClick={() => conceptos.append(conceptoNuevo(v.moneda))}><Plus /> Agregar concepto</Button>
          </Seccion>

          <Seccion n={7} titulo="Tratamiento tributario" descripcion="Acreditabilidad del IVA del precio. Se define aparte de si el importe tiene IVA; cada concepto tiene su propio tratamiento.">
            <TratamientoIva soloAcreditabilidad etiquetaCampo="precio" valor={v.ivaPrecio} onCambio={(iva) => f.setValue('ivaPrecio', iva, { shouldDirty: true })} error={(e.ivaPrecio as { porcentajeAcreditable?: { message?: string } } | undefined)?.porcentajeAcreditable?.message} />
          </Seccion>

          <Seccion n={8} titulo="Resultado del costo de adquisición" descripcion="Calculado por el servidor con el motor de costos; se guarda junto con su detalle.">
            <ResultadoCosto r={res.r} cargando={res.cargando} error={res.error} />
            <Field label="Observaciones" className="mt-4"><Textarea rows={2} {...f.register('observaciones')} /></Field>
          </Seccion>
        </form>
        <DialogFooter>
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" type="submit" form="form-alternativa" loading={guardar.isPending}>{alternativa?.pendienteRevision ? 'Guardar como revisada' : 'Guardar alternativa'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ lista
/**
 * `abrirNueva`: al llegar desde el alta del componente, el formulario de la primera alternativa se
 * abre directamente (el costo de adquisición es parte del alta, no un paso aparte).
 */
export function AlternativasComponente({ c, puede, abrirNueva = false }: { c: Componente; puede: boolean; abrirNueva?: boolean }) {
  const qc = useQueryClient();
  const [editar, setEditar] = useState<Alternativa | null | undefined>(abrirNueva && puede ? null : undefined);
  const { data } = useQuery({ queryKey: ['alternativas', c.id], queryFn: () => get<Alternativa[]>(`/componentes/${c.id}/alternativas`) });
  const preferida = useMutation({
    mutationFn: (id: number) => post(`/alternativas/${id}/preferida`),
    onSuccess: () => { toast.success('Alternativa preferida actualizada'); qc.invalidateQueries({ queryKey: ['alternativas', c.id] }); qc.invalidateQueries({ queryKey: ['componente', c.id] }); },
  });
  const pendientes = data?.filter((a) => a.pendienteRevision).length ?? 0;
  return (
    <Card>
      <CardHeader
        title="Alternativas de adquisición"
        description="Cada forma de comprar el componente con su costo total bruto y económico. Al incorporarlo a una planilla se elige la alternativa."
        actions={puede && <Button size="sm" onClick={() => setEditar(null)}><Plus /> Nueva alternativa</Button>}
      />
      {pendientes > 0 && <Aviso tono="warning" className="mx-4 mt-3 text-xs">{pendientes === 1 ? 'Una alternativa migrada está pendiente de revisión' : `${pendientes} alternativas migradas están pendientes de revisión`}: falta la modalidad y el desglose del costo.</Aviso>}
      {data?.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2 text-left font-medium">Alternativa</th>
                <th className="px-2 py-2 text-right font-medium">Precio origen</th>
                <th className="px-2 py-2 text-right font-medium">Adicionales</th>
                <th className="px-2 py-2 text-right font-medium">Costo bruto</th>
                <th className="px-2 py-2 text-right font-medium">Crédito</th>
                <th className="px-2 py-2 text-right font-medium">Costo económico</th>
                <th className="w-20" />
              </tr>
            </thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id} className={cn('border-b last:border-0', a.estado !== 'ACTIVO' && 'opacity-60')}>
                  <td className="px-4 py-2.5">
                    <p className="flex flex-wrap items-center gap-1.5 font-medium">
                      {a.nombre ?? a.distribuidor.razonSocial}
                      {a.preferida && <Badge tone="primary"><Star /> Preferida</Badge>}
                      <EstadoCostoBadge estado={a.estadoCosto} />
                      {a.estado !== 'ACTIVO' && <EstadoBadge estado={a.estado} />}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {a.nombre && <>{a.distribuidor.razonSocial} · </>}
                      {a.modalidad ? etiqueta(a.modalidad) : 'Sin modalidad'}
                      {a.codigoIncoterm && <> · <Codigo>{a.codigoIncoterm}</Codigo>{a.lugarConvenido && ` ${a.lugarConvenido}`}</>}
                      {a.metodoCostos === 'ESTIMACION_PORCENTUAL' && ` · estimación ${a.porcentajeEstimacion} %`}
                      {` · ${fecha(a.vigenteDesde)}`}{a.vigenteHasta && ` → ${fecha(a.vigenteHasta)}`}
                      {a._count?.usosEnPlanillas ? ` · usada en ${a._count.usosEnPlanillas} línea(s) de planilla` : ''}
                    </p>
                  </td>
                  <td className="num whitespace-nowrap px-2 text-right text-muted-foreground">{formatMonto(a.precioBrutoOrigen, a.moneda)}</td>
                  <td className="num whitespace-nowrap px-2 text-right text-muted-foreground">{formatMonto(a.totalAdicionales, a.moneda)}</td>
                  <td className="whitespace-nowrap px-2 text-right"><Monto valor={a.costoAdquisicion} moneda={a.moneda} className="font-semibold" /></td>
                  <td className="num whitespace-nowrap px-2 text-right text-success">{formatMonto(a.creditoReconocido, a.moneda)}</td>
                  <td className="whitespace-nowrap px-2 text-right"><Monto valor={a.costoEconomico} moneda={a.moneda} className="font-semibold" /></td>
                  <td className="px-2 text-right">
                    {puede && (
                      <div className="flex justify-end">
                        {!a.preferida && a.estado === 'ACTIVO' && <Tip contenido="Marcar como preferida"><Button variant="ghost" size="icon-sm" onClick={() => preferida.mutate(a.id)} aria-label="Marcar como preferida"><Star /></Button></Tip>}
                        <Tip contenido={a.pendienteRevision ? 'Revisar' : 'Editar'}><Button variant="ghost" size="icon-sm" onClick={() => setEditar(a)} aria-label={`Editar ${a.nombre ?? a.distribuidor.razonSocial}`}><Pencil /></Button></Tip>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Vacio
          icono={Truck}
          titulo="Falta el costo de adquisición"
          descripcion="Registre cómo se compra este componente (proveedor, modalidad, precio, costos adicionales e impuestos). Mientras tanto, en las planillas se usará el costo de referencia y quedará pendiente de confirmación."
          accion={puede && <Button variant="primary" size="sm" onClick={() => setEditar(null)}><Plus /> Registrar costo de adquisición</Button>}
        />
      )}
      {editar !== undefined && <FormAlternativa key={editar?.id ?? 'nueva'} c={c} alternativa={editar} abierto onAbierto={(x) => !x && setEditar(undefined)} />}
    </Card>
  );
}

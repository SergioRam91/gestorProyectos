'use client';
import { CriterioUtilidad, etiqueta, formatPorcentaje, type ResultadoCompleto, TipoEscenario } from '@erp/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Calculator, Save, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Checkbox, Field, Input, Select } from '@/components/ui/input';
import { Aviso, Monto } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { get, mensajeError, patch, post } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Objetivo } from './rentabilidad';
import type { Analisis, FilaComparacion } from './tipos';

interface Simulacion {
  resultado: ResultadoCompleto | null;
  error: { codigo: string; mensaje: string } | null;
}

function useDiferido<T>(v: T, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

/** Cálculo en el backend sin guardar (mismo motor que el guardado). */
function useSimulacion(id: number, cuerpo: object, habilitada = true) {
  const diferido = useDiferido(cuerpo);
  return useQuery({
    queryKey: ['simulacion', id, diferido],
    queryFn: () => post<Simulacion>(`/analisis/${id}/simular`, diferido),
    placeholderData: keepPreviousData,
    enabled: habilitada,
  });
}

// ----------------------------------------------------------------------------- Pantalla 4
/** Pantalla 4: formación del precio (por utilidad deseada o por presupuesto del cliente). */
export function FormacionPrecio({ analisis: a, editable }: { analisis: Analisis; editable: boolean }) {
  const qc = useQueryClient();
  const c = a.configuracion!;
  const [modo, setModo] = useState(a.modoCalculo);
  const [presupuesto, setPresupuesto] = useState(a.presupuestoCliente ?? '');
  const [incluyeIva, setIncluyeIva] = useState(a.presupuestoIncluyeIva);
  const [criterio, setCriterio] = useState(c.criterioUtilidad);
  const [porcentaje, setPorcentaje] = useState(c.porcentajeUtilidadDeseada ?? '');
  const [absoluta, setAbsoluta] = useState(c.utilidadAbsolutaDeseada ?? '');
  useEffect(() => {
    setModo(a.modoCalculo);
    setPresupuesto(a.presupuestoCliente ?? '');
    setIncluyeIva(a.presupuestoIncluyeIva);
    setCriterio(c.criterioUtilidad);
    setPorcentaje(c.porcentajeUtilidadDeseada ?? '');
    setAbsoluta(c.utilidadAbsolutaDeseada ?? '');
  }, [a, c]);
  const configuracion = criterio === 'UTILIDAD_ABSOLUTA' ? { criterioUtilidad: criterio, utilidadAbsolutaDeseada: absoluta || null } : { criterioUtilidad: criterio, porcentajeUtilidadDeseada: porcentaje || null };
  const cuerpo = { modoCalculo: modo, presupuestoCliente: modo === 'PRESUPUESTO_CLIENTE' ? presupuesto || null : undefined, presupuestoIncluyeIva: incluyeIva, configuracion };
  const sim = useSimulacion(a.id, cuerpo, modo === 'UTILIDAD_DESEADA' || !!presupuesto);
  const guardar = useMutation({
    mutationFn: async () => {
      await patch<Analisis>(`/analisis/${a.id}/configuracion`, configuracion);
      return patch<Analisis>(`/analisis/${a.id}`, { modoCalculo: modo, presupuestoCliente: modo === 'PRESUPUESTO_CLIENTE' ? presupuesto : undefined, presupuestoIncluyeIva: incluyeIva });
    },
    onSuccess: (r) => {
      qc.setQueryData(['analisis', a.id], (prev: Analisis | undefined) => ({ ...prev, ...r }));
      toast.success('Formación del precio guardada');
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  const r = sim.data?.resultado;
  const m = a.moneda;
  return (
    <div className="grid gap-5 xl:grid-cols-[380px_1fr]">
      <Card>
        <CardHeader title="Modo de análisis" />
        <div className="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Modo de análisis">
            {(['UTILIDAD_DESEADA', 'PRESUPUESTO_CLIENTE'] as const).map((x) => (
              <button key={x} type="button" role="radio" aria-checked={modo === x} disabled={!editable}
                onClick={() => setModo(x)}
                className={cn('rounded-lg border px-3 py-2.5 text-left text-[13px] transition-colors', modo === x ? 'border-primary bg-primary-soft text-primary-soft-foreground' : 'hover:bg-muted')}>
                <span className="font-medium">{x === 'UTILIDAD_DESEADA' ? 'Calcular precio' : 'Analizar presupuesto'}</span>
                <span className="block text-xs text-muted-foreground">{x === 'UTILIDAD_DESEADA' ? 'por utilidad deseada' : 'definido por el cliente'}</span>
              </button>
            ))}
          </div>
          {modo === 'PRESUPUESTO_CLIENTE' && (
            <>
              <Field label={`Presupuesto del cliente (${m})`} required>
                <Input className="num text-right" inputMode="decimal" value={presupuesto} disabled={!editable} onChange={(e) => setPresupuesto(e.target.value)} />
              </Field>
              <Field label="El presupuesto">
                <Select value={incluyeIva ? 'si' : 'no'} disabled={!editable} onChange={(e) => setIncluyeIva(e.target.value === 'si')}>
                  <option value="si">incluye IVA (precio final)</option>
                  <option value="no">no incluye IVA (precio neto)</option>
                </Select>
              </Field>
            </>
          )}
          <Field label="Criterio de rentabilidad">
            <Select value={criterio} disabled={!editable} onChange={(e) => setCriterio(e.target.value)}>
              {CriterioUtilidad.map((x) => <option key={x} value={x}>{etiqueta(x)}</option>)}
            </Select>
          </Field>
          {criterio === 'UTILIDAD_ABSOLUTA' ? (
            <Field label={`Utilidad deseada (${m})`}><Input className="num text-right" value={absoluta} disabled={!editable} onChange={(e) => setAbsoluta(e.target.value)} /></Field>
          ) : (
            <Field label="Utilidad deseada después de impuestos (%)"><Input className="num text-right" value={porcentaje} disabled={!editable} onChange={(e) => setPorcentaje(e.target.value)} /></Field>
          )}
          {editable && <Button variant="primary" className="w-full" loading={guardar.isPending} onClick={() => guardar.mutate()}><Save /> Guardar en el análisis</Button>}
        </div>
      </Card>
      <div className="space-y-4">
        {sim.data?.error && <Aviso tono="danger">{sim.data.error.mensaje}</Aviso>}
        {sim.error && <Aviso tono="danger">{mensajeError(sim.error)}</Aviso>}
        {r && (
          <>
            <Card>
              <CardHeader title={modo === 'UTILIDAD_DESEADA' ? 'Precio de venta requerido' : 'Resultado con el presupuesto del cliente'} actions={<Badge tone="info"><Sparkles /> Vista previa calculada en el servidor</Badge>} />
              <div className="grid gap-4 p-4 sm:grid-cols-3">
                <div><p className="text-xs text-muted-foreground">Precio bruto (con IVA)</p><Monto valor={r.precio.bruto} moneda={m} className="text-[22px] font-semibold" /></div>
                <div><p className="text-xs text-muted-foreground">Precio neto</p><Monto valor={r.precio.neto} moneda={m} className="text-[17px] font-medium" /></div>
                <div><p className="text-xs text-muted-foreground">Utilidad neta</p><Monto valor={r.resultados.utilidadNeta} moneda={m} className="text-[17px] font-medium" /><p className="text-xs text-muted-foreground">margen {r.resultados.margenNeto ? formatPorcentaje(Number(r.resultados.margenNeto).toFixed(2)) : '—'}</p></div>
              </div>
              {r.resolucion && (
                <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                  Resolución {r.resolucion.metodo === 'DIRECTO' ? 'directa (tramo lineal)' : `numérica (${r.resolucion.iteraciones} iteraciones)`}; precio redondeado hacia arriba a la unidad de la moneda; exceso sobre el objetivo <Monto valor={r.resolucion.error} moneda={m} />.
                </p>
              )}
            </Card>
            <Objetivo r={r} moneda={m} />
            <Card>
              <CardHeader title="Negociación" />
              <dl className="grid gap-x-8 gap-y-2 p-4 text-[13px] sm:grid-cols-2">
                {(
                  [
                    ['Precio mínimo aceptable (utilidad 0)', r.negociacion.precioMinimoAceptable],
                    ['Precio para la utilidad objetivo', r.negociacion.precioObjetivo],
                    ...(modo === 'PRESUPUESTO_CLIENTE'
                      ? [
                          ['Reducción máxima admisible sobre el presupuesto', r.negociacion.reduccionMaximaAdmisible],
                          ['Margen de negociación disponible', r.negociacion.margenNegociacion],
                        ]
                      : []),
                  ] as [string, string | null][]
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3 border-b py-1.5"><dt className="text-muted-foreground">{k}</dt><dd><Monto valor={v} moneda={m} /></dd></div>
                ))}
              </dl>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------- Pantalla 6
const PARAMS: { k: string; label: string; base: string; aplica?: string; max?: number }[] = [
  { k: 'porcentajeAdminInterno', label: 'Administración interna', base: 'PV bruto', aplica: 'adminInternoActivo' },
  { k: 'porcentajeAdminExterno', label: 'Administración externa', base: 'PV neto', aplica: 'adminExternoActivo' },
  { k: 'porcentajeUtilidadDeseada', label: 'Utilidad deseada', base: 'según criterio', max: 80 },
  { k: 'tasaIva', label: 'IVA', base: 'precio neto', max: 30 },
  { k: 'porcentajeRetencionIva', label: 'Retención de IVA', base: 'IVA débito', aplica: 'retencionIvaAplica' },
  { k: 'tasaRenta', label: 'Impuesto a la renta', base: 'resultado', aplica: 'rentaAplica', max: 50 },
  { k: 'porcentajeRetencionDncp', label: 'Retención DNCP', base: 'PV neto', aplica: 'retencionDncpAplica', max: 5 },
];

/** Pantalla 6: simulador. Nunca guarda en el análisis; puede guardar un escenario nuevo. */
export function Simulador({ analisis: a, puedeGuardar }: { analisis: Analisis; puedeGuardar: boolean }) {
  const router = useRouter();
  const c = a.configuracion!;
  const inicial = () => ({
    ...Object.fromEntries(PARAMS.flatMap((p) => [[p.k, String(c[p.k as keyof typeof c] ?? '0')], ...(p.aplica ? [[p.aplica, c[p.aplica as keyof typeof c] as boolean]] : [])])),
    modoCalculo: a.modoCalculo,
    presupuestoCliente: a.presupuestoCliente ?? '',
  });
  const [v, setV] = useState<Record<string, string | boolean>>(inicial);
  const [guardar, setGuardar] = useState(false);
  const [nombre, setNombre] = useState('');
  const [tipo, setTipo] = useState('OTRO');
  const { modoCalculo, presupuestoCliente, ...configuracion } = v;
  const cuerpo = { configuracion, modoCalculo, presupuestoCliente: modoCalculo === 'PRESUPUESTO_CLIENTE' ? presupuestoCliente || null : undefined };
  const sim = useSimulacion(a.id, cuerpo, modoCalculo === 'UTILIDAD_DESEADA' || !!presupuestoCliente);
  const actual = a.resultado?.detalle.resultado;
  const r = sim.data?.resultado;
  const escenario = useMutation({
    mutationFn: () => post<Analisis>(`/analisis/${a.id}/guardar-escenario`, { ...cuerpo, nombreEscenario: nombre, tipoEscenario: tipo }),
    onSuccess: (n) => {
      toast.success(`Escenario ${n.codigoAnalisis} guardado`);
      router.push(`/finanzas/${n.id}`);
    },
    onError: (e) => toast.error(mensajeError(e)),
  });
  const filas: [string, (x: ResultadoCompleto) => string | null][] = [
    ['Precio bruto', (x) => x.precio.bruto],
    ['Precio neto', (x) => x.precio.neto],
    ['Costo económico', (x) => x.costos.costoEconomico],
    ['Administración interna', (x) => x.administracion.interna.importe],
    ['Administración externa', (x) => x.administracion.externa.importe],
    ['Pólizas', (x) => x.costoPolizas],
    ['Impuesto a la renta', (x) => x.resultados.impuestoRenta],
    ['Utilidad neta proyectada', (x) => x.resultados.utilidadNeta],
    ['Efectivo disponible proyectado', (x) => x.flujo.flujoCaja],
  ];
  return (
    <div className="grid gap-5 xl:grid-cols-[360px_1fr]">
      <Card>
        <CardHeader title="Parámetros a simular" description="Los cambios no se guardan en el análisis." />
        <div className="space-y-4 p-4">
          <Field label="Modo">
            <Select value={String(modoCalculo)} onChange={(e) => setV({ ...v, modoCalculo: e.target.value })}>
              <option value="UTILIDAD_DESEADA">Precio por utilidad deseada</option>
              <option value="PRESUPUESTO_CLIENTE">Presupuesto del cliente</option>
            </Select>
          </Field>
          {modoCalculo === 'PRESUPUESTO_CLIENTE' && (
            <Field label={`Presupuesto (${a.moneda}, con IVA)`}><Input className="num text-right" value={String(presupuestoCliente)} onChange={(e) => setV({ ...v, presupuestoCliente: e.target.value })} /></Field>
          )}
          {PARAMS.map((p) => (
            <div key={p.k}>
              <div className="mb-1 flex items-center justify-between gap-2 text-[13px]">
                <label className="flex items-center gap-2" htmlFor={`sim-${p.k}`}>
                  {p.aplica && <Checkbox checked={!!v[p.aplica]} onChange={(e) => setV({ ...v, [p.aplica!]: e.target.checked })} aria-label={`Aplicar ${p.label}`} />}
                  {p.label} <span className="text-[11px] text-muted-foreground">s/ {p.base}</span>
                </label>
                <span className="flex items-center gap-1">
                  <Input id={`sim-${p.k}`} className="num h-7 w-20 text-right text-xs" value={String(v[p.k])} onChange={(e) => setV({ ...v, [p.k]: e.target.value })} />
                  <span className="text-xs text-muted-foreground">%</span>
                </span>
              </div>
              <input type="range" min={0} max={p.max ?? 40} step={0.1} value={Number(v[p.k]) || 0} disabled={p.aplica ? !v[p.aplica] : false} onChange={(e) => setV({ ...v, [p.k]: e.target.value })} className="w-full accent-[var(--color-primary)]" aria-label={`${p.label} (deslizador)`} />
            </div>
          ))}
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => setV(inicial())}>Restablecer</Button>
            {puedeGuardar && <Button variant="primary" className="flex-1" onClick={() => setGuardar(true)} disabled={!r}><Save /> Guardar escenario</Button>}
          </div>
        </div>
      </Card>
      <div className="space-y-4">
        {sim.data?.error && <Aviso tono="danger">{sim.data.error.mensaje}</Aviso>}
        <Card>
          <CardHeader title="Impacto financiero" description={`Comparado con el análisis guardado (${a.codigoAnalisis} v${a.version})`} actions={sim.isFetching && <Badge tone="info"><Calculator /> Calculando…</Badge>} />
          <table className="w-full text-[13px]">
            <thead><tr className="border-b text-xs text-muted-foreground"><th className="px-4 py-2 text-left font-medium">Concepto</th><th className="px-2 text-right font-medium">Guardado</th><th className="px-2 text-right font-medium">Simulado</th><th className="px-4 text-right font-medium">Diferencia</th></tr></thead>
            <tbody>
              {filas.map(([k, fn]) => {
                const x = actual ? fn(actual) : null;
                const y = r ? fn(r) : null;
                const dif = x !== null && y !== null ? Number(y) - Number(x) : null;
                return (
                  <tr key={k} className="border-b last:border-0">
                    <td className="px-4 py-2">{k}</td>
                    <td className="px-2 text-right"><Monto valor={x} moneda={a.moneda} /></td>
                    <td className="px-2 text-right font-medium"><Monto valor={y} moneda={a.moneda} /></td>
                    <td className={cn('px-4 text-right text-xs', dif && dif > 0 && 'text-success', dif && dif < 0 && 'text-destructive')}>
                      {dif ? <span className="inline-flex items-center gap-0.5">{dif > 0 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}<Monto valor={Math.abs(dif)} moneda={a.moneda} /></span> : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        {r && <Objetivo r={r} moneda={a.moneda} />}
      </div>
      <Dialog open={guardar} onOpenChange={setGuardar}>
        <DialogContent title="Guardar como escenario nuevo" description="Se crea un análisis independiente con estos parámetros y las mismas pólizas.">
          <div className="space-y-4 px-5 py-5">
            <Field label="Nombre del escenario" required><Input value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus /></Field>
            <Field label="Tipo de escenario">
              <Select value={tipo} onChange={(e) => setTipo(e.target.value)}>{TipoEscenario.map((t) => <option key={t} value={t}>{etiqueta(t)}</option>)}</Select>
            </Field>
          </div>
          <DialogFooter>
            <Button onClick={() => setGuardar(false)}>Cancelar</Button>
            <Button variant="primary" disabled={!nombre.trim()} loading={escenario.isPending} onClick={() => escenario.mutate()}>Guardar escenario</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ----------------------------------------------------------------------------- Pantalla 7
/** Pantalla 7: comparación de escenarios del proyecto. */
export function Comparacion({ analisis: a }: { analisis: Analisis }) {
  const { data } = useQuery({ queryKey: ['comparacion', a.idProyecto], queryFn: () => get<FilaComparacion[]>(`/proyectos/${a.idProyecto}/analisis-comparacion`) });
  if (!data) return null;
  const filas: [string, keyof FilaComparacion, 'monto' | 'pct'][] = [
    ['Precio bruto', 'precioVentaBruto', 'monto'],
    ['Precio neto', 'precioVentaNeto', 'monto'],
    ['Costo del proyecto', 'costoProyecto', 'monto'],
    ['Costo económico', 'costoEconomico', 'monto'],
    ['Gastos indirectos', 'gastosIndirectos', 'monto'],
    ['Margen de contribución', 'margenContribucion', 'monto'],
    ['Adm. interna', 'administracionInterna', 'monto'],
    ['Adm. externa', 'administracionExterna', 'monto'],
    ['Pólizas', 'polizas', 'monto'],
    ['Resultado después de indirectos', 'resultadoDespuesIndirectos', 'monto'],
    ['Impuesto a la renta', 'impuestoRenta', 'monto'],
    ['Utilidad neta proyectada', 'utilidadNeta', 'monto'],
    ['Margen neto', 'margenNeto', 'pct'],
    ['Rentabilidad s/ costo', 'rentabilidadSobreCosto', 'pct'],
    ['Efectivo disponible proyectado', 'flujoCaja', 'monto'],
    ['Pendiente de recuperar', 'pendienteRecuperar', 'monto'],
    ['Precio mínimo aceptable', 'precioMinimoAceptable', 'monto'],
  ];
  return (
    <Card>
      <CardHeader title="Comparación de escenarios" description="Análisis en borrador y aprobados del proyecto." />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead>
            <tr className="border-b align-bottom text-xs">
              <th className="sticky left-0 bg-card px-4 py-2 text-left font-medium text-muted-foreground">Concepto</th>
              {data.map((e) => (
                <th key={e.id} className={cn('px-3 py-2 text-right font-medium', e.id === a.id && 'bg-primary-soft/50')}>
                  <Link href={`/finanzas/${e.id}`} className="hover:underline">{e.nombreEscenario}</Link>
                  <span className="block font-normal text-muted-foreground">{e.codigo} · {etiqueta(e.tipoEscenario)} · {etiqueta(e.estado)}</span>
                  {e.escenarioPrecio && <span className="block font-normal text-muted-foreground">{e.escenarioPrecio === 'DIRECTO' ? 'Precio sobre costos directos' : 'Precio integral'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map(([k, campo, tipo]) => (
              <tr key={k} className={cn('border-b last:border-0', campo === 'utilidadNeta' && 'font-semibold')}>
                <td className="sticky left-0 bg-card px-4 py-2">{k}</td>
                {data.map((e) => (
                  <td key={e.id} className={cn('px-3 text-right', e.id === a.id && 'bg-primary-soft/30')}>
                    {e.error ? <span className="text-xs text-destructive">sin resultado</span> : tipo === 'pct' ? (e[campo] ? formatPorcentaje(Number(e[campo]).toFixed(2)) : '—') : <Monto valor={e[campo] as string | null} moneda={e.moneda} />}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <td className="sticky left-0 bg-card px-4 py-2">¿Alcanza la utilidad deseada?</td>
              {data.map((e) => (
                <td key={e.id} className="px-3 text-right">{e.cumpleObjetivo === null ? '—' : e.cumpleObjetivo ? <Badge tone="success">Sí</Badge> : <Badge tone="warning">No</Badge>}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

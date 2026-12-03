'use client';
import { etiqueta, formatMonto, formatPorcentaje, type ResultadoCompleto } from '@erp/shared';
import { AlertTriangle, Banknote, CheckCircle2, Info, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { Card, CardHeader } from '@/components/ui/card';
import { Aviso, Monto } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import type { Analisis } from './tipos';

/**
 * Dashboard financiero PROYECTADO del proyecto (secciones A–E de la especificación). Todo importe es una
 * proyección: se calcula con el costo consolidado de una versión de la planilla y los parámetros del escenario.
 * Los dos indicadores principales —utilidad neta proyectada y efectivo disponible proyectado— se muestran
 * separados y nunca se usan uno en lugar del otro.
 */

const pct = (v: string | null | undefined) => (v === null || v === undefined ? '—' : formatPorcentaje(Number(v).toFixed(2)));
const esCero = (v: string | null | undefined) => !v || Number(v) === 0;

/** Importe en la moneda del análisis y, si no es guaraníes, su equivalente en guaraníes. */
function Importe({ valor, moneda, tc, className }: { valor: string | null | undefined; moneda: string; tc: number; className?: string }) {
  return (
    <span className="inline-flex flex-col items-end">
      <Monto valor={valor} moneda={moneda} className={className} />
      {moneda !== 'PYG' && valor !== null && valor !== undefined && (
        <span className="text-[11px] text-muted-foreground">≈ <Monto valor={(Number(valor) * tc).toFixed(0)} moneda="PYG" /></span>
      )}
    </span>
  );
}

type Fila = { k: string; v: string | null | undefined; signo?: '+' | '−' | '='; fuerte?: boolean; nota?: string; tono?: string; oculta?: boolean };

function Seccion({ letra, titulo, descripcion, filas, moneda, tc, children }: { letra: string; titulo: string; descripcion?: React.ReactNode; filas: Fila[]; moneda: string; tc: number; children?: React.ReactNode }) {
  return (
    <Card className="flex flex-col">
      <CardHeader title={<span className="flex items-center gap-2"><span className="num grid size-5 place-items-center rounded bg-primary-soft text-[11px] font-semibold text-primary-soft-foreground" aria-hidden>{letra}</span><span>{titulo}</span></span>} description={descripcion} />
      <dl className="flex-1 space-y-1.5 p-4 text-[13px]">
        {filas.filter((f) => !f.oculta).map((f) => (
          <div key={f.k} className={cn('flex items-start justify-between gap-3', f.fuerte && 'border-t pt-1.5 font-semibold', f.tono)}>
            <dt>
              {f.signo && <span className="mr-1.5 inline-block w-3 text-muted-foreground">{f.signo}</span>}
              {f.k}
              {f.nota && <span className="block pl-[18px] text-[11px] font-normal text-muted-foreground">{f.nota}</span>}
            </dt>
            <dd className="text-right"><Importe valor={f.v} moneda={moneda} tc={tc} /></dd>
          </div>
        ))}
      </dl>
      {children}
    </Card>
  );
}

/** Indicador principal (tarjeta destacada). */
function Indicador({ titulo, valor, moneda, tc, icono: Icono, tono, children }: { titulo: string; valor: string; moneda: string; tc: number; icono: React.ElementType; tono: string; children: React.ReactNode }) {
  return (
    <div className={cn('rounded-xl border bg-card p-4 shadow-xs', tono)}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Icono className="size-3.5" />{titulo}</p>
      <Monto valor={moneda === 'PYG' ? valor : (Number(valor) * tc).toFixed(0)} moneda="PYG" className="mt-1 block text-[26px] font-semibold leading-tight tracking-tight" />
      {moneda !== 'PYG' && <p className="text-xs text-muted-foreground"><Monto valor={valor} moneda={moneda} /> · TC {tc}</p>}
      <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">{children}</div>
    </div>
  );
}

function Kpi({ titulo, valor, moneda, sub }: { titulo: string; valor: string; moneda: string; sub?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-3.5">
      <p className="text-xs text-muted-foreground">{titulo}</p>
      <Monto valor={valor} moneda={moneda} className="mt-1 block text-[17px] font-semibold tracking-tight" />
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function DashboardProyectado({ analisis: a, r }: { analisis: Analisis; r: ResultadoCompleto }) {
  const m = a.moneda;
  const tc = Number(a.tipoCambio) || 1;
  const res = r.resultados;
  const f = r.flujo;
  const fis = r.fiscal;
  const o = r.objetivo;
  const conv = (usd: string | number) => (m === 'USD' ? String(usd) : (Number(usd) * tc).toFixed(4));
  const c = a.calidadCosto;
  const otrosGastos = r.conceptos.filter((x) => x.clasificacion === 'COSTO_DEFINITIVO');
  const otrosImpuestos = r.conceptos.filter((x) => x.clasificacion === 'IMPUESTO_DEFINITIVO');
  const otrasRet = r.conceptos.filter((x) => x.clasificacion === 'RETENCION_RECUPERABLE' || x.clasificacion === 'RETENCION_DEFINITIVA');
  const sumar = (xs: { importe: string }[]) => xs.reduce((s, x) => s + Number(x.importe), 0).toFixed(4);
  const posicionIva = Number(fis.posicionIva);
  const diferenciaObjetivo = Number(o.diferencia);

  return (
    <div className="space-y-4">
      <Aviso tono="info" icono={Info}>
        <b>Proyección financiera del proyecto.</b> Todos los importes son estimaciones calculadas con los costos de la planilla{' '}
        <Link className="font-medium text-primary hover:underline" href={`/planillas/${a.planilla.id}`}>{a.planilla.codigoPlanilla} v{a.planilla.version}</Link> y los parámetros de este escenario. No existe rentabilidad por componente.
      </Aviso>

      {/* Indicadores principales: independientes y claramente diferenciados */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Indicador titulo="Utilidad neta proyectada" valor={res.utilidadNeta} moneda={m} tc={tc} icono={TrendingUp} tono="border-emerald-500/40">
          <p>Ganancia económica después de costos e impuestos definitivos. Indicador de rentabilidad.</p>
          <p>
            {pct(res.margenNeto)} del precio de venta neto · rentabilidad s/ costo económico {pct(res.rentabilidadSobreCosto)}
          </p>
          <p className={diferenciaObjetivo >= 0 ? 'text-success' : 'text-warning'}>
            {o.cumple ? 'Alcanza' : 'No alcanza'} la utilidad deseada · diferencia <Monto valor={o.diferencia} moneda={m} />
          </p>
        </Indicador>
        <Indicador titulo="Efectivo disponible proyectado" valor={f.flujoCaja} moneda={m} tc={tc} icono={Banknote} tono="border-teal-500/40">
          <p>Dinero estimado que queda después de pagos, retenciones e impuestos. Indicador de liquidez, no de rentabilidad.</p>
          <p>Importes recuperables posteriormente: <Monto valor={f.pendienteRecuperar} moneda={m} /></p>
          <p>Estimación consolidada: sin cronograma de cobros y pagos no es un saldo de caja a una fecha.</p>
        </Indicador>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi titulo="Precio de venta bruto (con IVA)" valor={r.precio.bruto} moneda={m} sub={`IVA ${formatPorcentaje(Number(r.precio.tasaIva))} incluido`} />
        <Kpi titulo="Precio de venta neto" valor={r.precio.neto} moneda={m} />
        <Kpi titulo="Costo total consolidado" valor={r.costos.costoProyecto} moneda={m} sub="Con IVA contenido" />
        <Kpi titulo="Utilidad deseada" valor={o.utilidadObjetivo} moneda={m} sub={`${etiqueta(o.criterio)}${o.porcentaje ? ` · ${formatPorcentaje(o.porcentaje)}` : ''}`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2 2xl:grid-cols-3">
        <Seccion
          letra="A"
          titulo="Costos"
          descripcion="Costo consolidado del proyecto (total de adquisición de bienes, servicios y otros costos directos)."
          moneda={m}
          tc={tc}
          filas={[
            { k: 'Costo total de bienes', v: conv(a.planilla.costoGrupoComponentes) },
            { k: 'Costo total de servicios', v: conv(a.planilla.costoGrupoServicios) },
            { k: 'Otros costos directos', v: conv(a.planilla.costoGrupoOtros) },
            { k: 'Costo total consolidado del proyecto', v: r.costos.costoProyecto, signo: '=', fuerte: true },
            { k: 'IVA contenido en las adquisiciones', v: r.costos.ivaIncluido, nota: 'Insumo del análisis tributario (sección C)' },
          ]}
        >
          {c && (
            <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
              Calidad del costo: confirmado {formatPorcentaje(c.porcentajeConfirmado)} · estimado {formatPorcentaje(c.porcentajeEstimado)} · pendiente {formatPorcentaje(c.porcentajePendiente)}
            </p>
          )}
        </Seccion>

        <Seccion
          letra="B"
          titulo="Formación del precio"
          descripcion={r.resolucion ? 'Precio calculado a partir de la utilidad deseada (cálculo inverso).' : 'Precio a partir del presupuesto del cliente.'}
          moneda={m}
          tc={tc}
          filas={[
            { k: 'Precio de venta neto', v: r.precio.neto },
            { k: 'IVA débito', v: r.precio.ivaDebito, signo: '+', nota: 'Precio bruto − precio neto' },
            { k: 'Precio de venta bruto', v: r.precio.bruto, signo: '=', fuerte: true },
            { k: `Administración interna (${formatPorcentaje(r.administracion.interna.porcentaje)} del precio bruto)`, v: r.administracion.interna.importe, oculta: !r.administracion.interna.activo },
            { k: `Administración externa (${formatPorcentaje(r.administracion.externa.porcentaje)} del precio neto)`, v: r.administracion.externa.importe, oculta: !r.administracion.externa.activo },
            { k: 'Pólizas', v: r.costoPolizas },
            { k: 'Otros gastos definitivos', v: sumar(otrosGastos), oculta: !otrosGastos.length },
          ]}
        />

        <Seccion
          letra="C"
          titulo="Análisis tributario"
          descripcion="El crédito fiscal se proyecta aquí a partir del IVA contenido en las adquisiciones."
          moneda={m}
          tc={tc}
          filas={[
            { k: 'IVA débito', v: fis.ivaDebito },
            { k: 'IVA crédito proyectado', v: fis.ivaCredito, signo: '−', nota: `${etiqueta(r.costos.tratamientoCredito)}${esCero(r.costos.ivaNoRecuperable) ? '' : ` · IVA no recuperable ${formatMonto(r.costos.ivaNoRecuperable, m)}`}` },
            { k: 'Retención de IVA (imputada al IVA)', v: fis.retencionIva, signo: '−', oculta: esCero(fis.retencionIva) },
            posicionIva >= 0
              ? { k: 'IVA neto a pagar', v: fis.ivaAPagar, signo: '=', fuerte: true }
              : { k: 'Saldo de IVA a favor', v: fis.saldoIvaAFavor, signo: '=', fuerte: true, nota: 'Recuperable: no es costo del proyecto' },
            { k: 'Impuesto a la renta proyectado', v: fis.impuestoRenta },
            { k: 'Retención de renta (imputada al impuesto)', v: fis.retencionRenta, oculta: esCero(fis.retencionRenta), nota: `Renta a pagar ${formatMonto(fis.rentaAPagar, m)}${esCero(fis.saldoRentaAFavor) ? '' : ` · saldo a favor ${formatMonto(fis.saldoRentaAFavor, m)}`}` },
            { k: `Retención DNCP (${r.resultados.retencionDncpComoGasto !== '0.0000' ? 'gasto definitivo' : 'recuperable'})`, v: fis.retencionDncp, oculta: esCero(fis.retencionDncp) },
            ...otrasRet.map((x) => ({ k: `${x.nombre} (${x.clasificacion === 'RETENCION_DEFINITIVA' ? 'definitiva' : 'recuperable'})`, v: x.importe })),
            { k: 'Otros impuestos definitivos', v: sumar(otrosImpuestos), oculta: !otrosImpuestos.length },
          ]}
        />

        <Seccion
          letra="D"
          titulo="Rentabilidad económica"
          descripcion="Las retenciones recuperables no se descuentan de la utilidad."
          moneda={m}
          tc={tc}
          filas={[
            { k: 'Utilidad deseada', v: o.utilidadObjetivo, nota: `${etiqueta(o.criterio)}${o.porcentaje ? ` · ${formatPorcentaje(o.porcentaje)}` : ''}` },
            { k: 'Resultado antes de impuestos', v: res.utilidadAntesImpuestos },
            { k: 'Impuesto a la renta proyectado', v: res.impuestoRenta, signo: '−' },
            { k: 'Otros impuestos y retenciones definitivas', v: (Number(res.impuestosDefinitivosAdicionales) + Number(res.retencionesDefinitivas)).toFixed(4), signo: '−', oculta: esCero(res.impuestosDefinitivosAdicionales) && esCero(res.retencionesDefinitivas) },
            { k: 'Utilidad neta proyectada', v: res.utilidadNeta, signo: '=', fuerte: true, nota: `Margen neto ${pct(res.margenNeto)} del precio neto · rentabilidad s/ costo económico ${pct(res.rentabilidadSobreCosto)}` },
            { k: 'Diferencia respecto del objetivo', v: o.diferencia, tono: o.cumple ? 'text-success' : 'text-warning' },
          ]}
        />

        <Seccion
          letra="E"
          titulo="Disponibilidad financiera"
          descripcion="Estimación consolidada de cobros y pagos. No es la utilidad."
          moneda={m}
          tc={tc}
          filas={[
            { k: 'Ingresos proyectados (precio facturado)', v: f.precioFacturado },
            { k: 'Retenciones estimadas', v: f.retenciones.total, signo: '−', nota: `IVA ${formatMonto(f.retenciones.iva, m)} · renta ${formatMonto(f.retenciones.renta, m)} · DNCP ${formatMonto(f.retenciones.dncp, m)} · otras ${formatMonto(f.retenciones.otras, m)}` },
            { k: 'Egresos proyectados (proveedores, administración, pólizas, otros)', v: (Number(f.totalEgresos) - Number(f.impuestosYPagos)).toFixed(4), signo: '−' },
            { k: 'Impuestos y pagos proyectados', v: f.impuestosYPagos, signo: '−', nota: 'IVA a pagar + renta a pagar + otros impuestos definitivos' },
            { k: 'Efectivo disponible proyectado', v: f.flujoCaja, signo: '=', fuerte: true },
            { k: 'Importes recuperables', v: f.pendienteRecuperar, signo: '+', nota: 'Saldos a favor y retenciones recuperables' },
            { k: 'Efectivo + recuperables (= utilidad neta)', v: f.conciliacion.flujoMasPendiente, signo: '=', nota: `Conciliación con la utilidad neta proyectada · diferencia ${formatMonto(f.conciliacion.diferencia, m)}` },
          ]}
        />

        <Card className="flex flex-col">
          <CardHeader title="Utilidad frente a efectivo" description="Por qué los dos indicadores pueden diferir." />
          <div className="space-y-2 p-4 text-[13px] text-muted-foreground">
            <p>La <b className="text-foreground">utilidad neta proyectada</b> mide la ganancia económica: precio neto menos costos, administración, pólizas e impuestos definitivos.</p>
            <p>El <b className="text-foreground">efectivo disponible proyectado</b> mide el dinero: lo cobrado (después de retenciones) menos los pagos, incluido el IVA de las compras y el IVA a pagar.</p>
            <p>La diferencia entre ambos son los importes temporalmente retenidos o pendientes de recuperar: <Monto valor={f.pendienteRecuperar} moneda={m} className="text-foreground" />.</p>
          </div>
        </Card>
      </div>

      <Aviso tono={o.cumple ? 'success' : 'warning'} icono={o.cumple ? CheckCircle2 : AlertTriangle}>
        Utilidad deseada <Monto valor={o.utilidadObjetivo} moneda={m} />: {o.cumple ? 'se alcanza' : 'NO se alcanza'} con la utilidad neta proyectada (diferencia <Monto valor={o.diferencia} moneda={m} />).
      </Aviso>
      {r.advertencias.map((x, i) => <Aviso key={i} tono="warning" icono={AlertTriangle}>{x}</Aviso>)}
    </div>
  );
}

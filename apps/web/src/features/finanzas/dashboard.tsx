'use client';
import { ETIQUETAS_RIESGO, etiqueta, formatPorcentaje, type ResultadoCompleto } from '@erp/shared';
import { AlertTriangle, Banknote, ChevronRight, Info, Receipt, TrendingUp, Wallet } from 'lucide-react';
import Link from 'next/link';
import { Aviso, Monto } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import type { Analisis } from './tipos';

/**
 * Resumen ejecutivo del análisis PROYECTADO. Cuatro indicadores principales, una fila compacta complementaria y seis
 * secciones desplegables con el detalle y la fórmula de cada importe. Todos los importes vienen calculados del
 * servidor en la moneda del análisis: la interfaz no convierte ni recalcula.
 */

const pct = (v: string | null | undefined) => (v === null || v === undefined ? '—' : formatPorcentaje(Number(v).toFixed(2)));
const cero = (v: string | null | undefined) => !v || Number(v) === 0;

type Fila = { k: string; v: string | null | undefined; signo?: '+' | '−' | '='; fuerte?: boolean; formula?: string; tono?: string; oculta?: boolean };

function Seccion({ titulo, resumen, filas, moneda, abierta, children }: { titulo: string; resumen: React.ReactNode; filas: Fila[]; moneda: string; abierta?: boolean; children?: React.ReactNode }) {
  return (
    <details className="group rounded-xl border bg-card shadow-xs [&_summary::-webkit-details-marker]:hidden" open={abierta}>
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-subtle/60">
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
        <span className="flex-1 text-[14px] font-semibold">{titulo}</span>
        <span className="text-right text-[13px]">{resumen}</span>
      </summary>
      <dl className="space-y-1.5 border-t px-4 py-3 text-[13px]">
        {filas.filter((f) => !f.oculta).map((f) => (
          <div key={f.k} className={cn('flex items-start justify-between gap-3', f.fuerte && 'border-t pt-1.5 font-semibold', f.tono)}>
            <dt>
              {f.signo && <span className="mr-1.5 inline-block w-3 text-muted-foreground">{f.signo}</span>}
              {f.k}
              {f.formula && <span className="block pl-[18px] text-[11px] font-normal text-muted-foreground">{f.formula}</span>}
            </dt>
            <dd className="text-right"><Monto valor={f.v} moneda={moneda} /></dd>
          </div>
        ))}
      </dl>
      {children}
    </details>
  );
}

function Indicador({ titulo, valor, moneda, icono: Icono, acento, children }: { titulo: string; valor: string; moneda: string; icono: React.ElementType; acento: string; children?: React.ReactNode }) {
  return (
    <div className={cn('rounded-xl border border-l-4 bg-card p-4 shadow-xs', acento)}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Icono className="size-3.5" />{titulo}</p>
      <Monto valor={valor} moneda={moneda} className="mt-1 block text-[24px] font-semibold leading-tight tracking-tight" />
      {children && <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">{children}</div>}
    </div>
  );
}

function Dato({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 px-3 py-2">
      <dt className="truncate text-[11px] text-muted-foreground">{k}</dt>
      <dd className="text-[13px] font-medium">{children}</dd>
    </div>
  );
}

export function DashboardProyectado({ analisis: a, r }: { analisis: Analisis; r: ResultadoCompleto }) {
  const m = a.moneda;
  const res = r.resultados;
  const f = r.flujo;
  const fis = r.fiscal;
  const o = r.objetivo;
  const c = r.costos;
  const g = a.calidadCosto;
  const rs = r.resumen;
  const metodo = c.metodoImprevistos ?? 'NINGUNO';
  const ivaAFavor = Number(fis.posicionIva) < 0;
  const otrasRet = r.conceptos.filter((x) => x.clasificacion === 'RETENCION_RECUPERABLE' || x.clasificacion === 'RETENCION_DEFINITIVA');
  const otrosImp = r.conceptos.filter((x) => x.clasificacion === 'IMPUESTO_DEFINITIVO');

  return (
    <div className="space-y-4">
      <Aviso tono="info" icono={Info}>
        <b>Proyección financiera del proyecto.</b> Importes estimados con los costos de la planilla{' '}
        <Link className="font-medium text-primary hover:underline" href={`/planillas/${a.planilla.id}`}>{a.planilla.codigoPlanilla} v{a.planilla.version}</Link>
        {' '}(TC {a.tipoCambio}) y los parámetros de este escenario. No es una liquidación tributaria.{' '}
        <b>{r.escenario.tipo === 'DIRECTO' ? 'Precio sobre costos directos' : 'Precio integral'}</b>
        {r.escenario.tipo === 'DIRECTO' && !cero(c.gastosIndirectos) ? ': los gastos indirectos no integran el precio y se descuentan del resultado.' : '.'}
      </Aviso>

      {/* Indicadores principales */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="indicadores">
        <Indicador titulo="Precio de venta bruto" valor={r.precio.bruto} moneda={m} icono={Receipt} acento="border-l-primary">
          <p>Precio neto + IVA {formatPorcentaje(Number(r.precio.tasaIva))}</p>
        </Indicador>
        <Indicador titulo="Costo total del proyecto" valor={rs.costoTotal} moneda={m} icono={Wallet} acento="border-l-slate-400">
          <p className="flex justify-between gap-2"><span>Costo directo</span><Monto valor={rs.desglose.costoDirecto} moneda={m} /></p>
          {!cero(rs.desglose.gastosIndirectos) && <p className="flex justify-between gap-2"><span>Gastos indirectos</span><Monto valor={rs.desglose.gastosIndirectos} moneda={m} /></p>}
          {!cero(rs.desglose.reserva) && <p className="flex justify-between gap-2"><span>Reserva de imprevistos</span><Monto valor={rs.desglose.reserva} moneda={m} /></p>}
          <p className="flex justify-between gap-2"><span>Administración y pólizas</span><Monto valor={(Number(rs.desglose.administracion) + Number(rs.desglose.polizas)).toFixed(4)} moneda={m} /></p>
          {!cero(rs.desglose.otrosCostos) && <p className="flex justify-between gap-2"><span>Otros costos</span><Monto valor={rs.desglose.otrosCostos} moneda={m} /></p>}
        </Indicador>
        <Indicador titulo="Utilidad neta proyectada" valor={res.utilidadNeta} moneda={m} icono={TrendingUp} acento={o.cumple ? 'border-l-emerald-500' : 'border-l-amber-500'}>
          <p>{pct(res.margenNeto)} del precio neto</p>
          <p className={o.cumple ? 'text-success' : 'text-warning'}>
            {o.cumple ? 'Alcanza' : 'No alcanza'} la deseada{o.base === 'ANTES_DE_INDIRECTOS' ? ' antes de indirectos' : ''} (<Monto valor={o.utilidadObjetivo} moneda={m} />)
          </p>
        </Indicador>
        <Indicador titulo="Efectivo disponible proyectado" valor={f.flujoCaja} moneda={m} icono={Banknote} acento="border-l-teal-500">
          <p>Después de pagos, retenciones e impuestos</p>
          {!cero(f.pendienteRecuperar) && <p>+ <Monto valor={f.pendienteRecuperar} moneda={m} /> recuperables luego</p>}
        </Indicador>
      </div>

      {/* Fila complementaria compacta */}
      <dl className="grid grid-cols-2 divide-x divide-y rounded-xl border bg-subtle sm:grid-cols-6 sm:divide-y-0" data-testid="complementarios">
        <Dato k="Precio de venta neto"><Monto valor={r.precio.neto} moneda={m} /></Dato>
        <Dato k={`Margen de contribución (${pct(r.cascada.margenContribucionPct)})`}><Monto valor={r.cascada.margenContribucion} moneda={m} /></Dato>
        <Dato k={ivaAFavor ? 'Saldo de IVA a favor' : 'IVA a pagar'}><Monto valor={ivaAFavor ? fis.saldoIvaAFavor : fis.ivaAPagar} moneda={m} /></Dato>
        <Dato k="Impuesto a la renta"><Monto valor={fis.impuestoRenta} moneda={m} /></Dato>
        <Dato k="Utilidad deseada">{o.porcentaje ? formatPorcentaje(o.porcentaje) : <Monto valor={o.utilidadObjetivo} moneda={m} />}</Dato>
        <Dato k="Reserva de imprevistos"><Monto valor={c.reservaImprevistos} moneda={m} /></Dato>
      </dl>

      {/* Detalle desplegable */}
      <div className="space-y-2">
        <Seccion
          titulo="Costos e imprevistos"
          resumen={<Monto valor={c.costoAjustado} moneda={m} />}
          moneda={m}
          filas={[
            { k: 'Bienes', v: g?.bienes, oculta: !g },
            { k: 'Servicios', v: g?.servicios, oculta: !g },
            { k: 'Otros costos directos', v: g?.otros, oculta: !g },
            { k: 'Costo directo del proyecto', v: c.costoProyecto, signo: '=', fuerte: true, formula: `Consolidado de la planilla ${a.planilla.codigoPlanilla} v${a.planilla.version} (IVA contenido incluido)` },
            { k: 'Gastos indirectos del proyecto', v: c.gastosIndirectos, signo: '+', formula: 'Administración, legal, preventa y estructura estimados en la sección del proyecto (antes de la utilidad)', oculta: cero(c.gastosIndirectos) },
            { k: 'Costo económico base', v: c.costoBase, signo: '=', fuerte: true, formula: 'Costo directo + gastos indirectos', oculta: cero(c.gastosIndirectos) },
            { k: `Reserva de imprevistos (${ETIQUETAS_RIESGO[metodo] ?? metodo})`, v: c.reservaImprevistos, signo: '+', formula: metodo === 'PORCENTAJE' ? 'Costo directo × % de imprevistos' : metodo === 'MATRIZ_RIESGOS' ? 'Σ probabilidad × impacto de los riesgos activos' : 'Sin reserva' },
            { k: 'Costo ajustado', v: c.costoAjustado, signo: '=', fuerte: true, formula: cero(c.gastosIndirectos) ? 'Costo directo + reserva: base de la formación del precio' : 'Costo económico base + reserva (la reserva conserva su base: el costo directo)' },
          ]}
        >
          {r.indirectos && (
            <p className="border-t px-4 py-2.5 text-xs text-muted-foreground" data-testid="indicadores-indirectos">
              Gastos indirectos: {formatPorcentaje(r.indirectos.porcentajeSobreCostoDirecto ?? '0')} del costo directo
              {r.indirectos.porcentajeSobreCostoEconomico && <> · {formatPorcentaje(r.indirectos.porcentajeSobreCostoEconomico)} del costo económico</>}
              {r.indirectos.porcentajeSobrePrecioNeto && <> · {formatPorcentaje(r.indirectos.porcentajeSobrePrecioNeto)} del precio neto</>}
              {!cero(r.indirectos.excluidoPorAdministracion) && <> · <Monto valor={r.indirectos.excluidoPorAdministracion} moneda={m} /> excluidos por estar cubiertos por la administración</>}
            </p>
          )}
          {g && (
            <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
              Calidad del costo: confirmado {formatPorcentaje(g.porcentajeConfirmado)} · estimado {formatPorcentaje(g.porcentajeEstimado)} · pendiente {formatPorcentaje(g.porcentajePendiente)}
            </p>
          )}
        </Seccion>

        <Seccion
          titulo="Formación del precio"
          resumen={<Monto valor={r.precio.bruto} moneda={m} />}
          moneda={m}
          filas={[
            { k: 'Costo ajustado', v: c.costoAjustado },
            { k: 'Crédito fiscal proyectado', v: c.creditoFiscal, signo: '−', formula: 'El IVA recuperable no es costo' },
            { k: 'Costo económico', v: c.costoEconomico, signo: '=', fuerte: true },
            { k: `Administración interna (${formatPorcentaje(r.administracion.interna.porcentaje)})`, v: r.administracion.interna.importe, signo: '+', formula: 'Precio de venta bruto × %', oculta: !r.administracion.interna.activo },
            { k: `Administración externa (${formatPorcentaje(r.administracion.externa.porcentaje)})`, v: r.administracion.externa.importe, signo: '+', formula: 'Precio de venta neto × %', oculta: !r.administracion.externa.activo },
            { k: 'Gastos indirectos sobre el precio neto', v: r.indirectos?.sobrePrecioNeto, signo: '+', formula: 'Distribución con base en el precio de venta neto', oculta: !r.indirectos || cero(r.indirectos.sobrePrecioNeto) },
            { k: 'Pólizas', v: r.costoPolizas, signo: '+', oculta: cero(r.costoPolizas) },
            { k: 'Otros costos definitivos', v: rs.desglose.otrosCostos, signo: '+', oculta: cero(rs.desglose.otrosCostos) },
            { k: 'Resultado antes de impuestos', v: res.utilidadAntesImpuestos, signo: '+', formula: r.resolucion ? 'Calculado para alcanzar la utilidad deseada (cálculo inverso)' : 'Precio neto − costos (presupuesto del cliente)' },
            { k: 'Precio de venta neto', v: r.precio.neto, signo: '=', fuerte: true },
            { k: `IVA débito (${formatPorcentaje(Number(r.precio.tasaIva))})`, v: r.precio.ivaDebito, signo: '+', formula: 'Precio neto × tasa de IVA' },
            { k: 'Precio de venta bruto', v: r.precio.bruto, signo: '=', fuerte: true },
          ]}
        />

        <Seccion
          titulo="IVA y crédito fiscal"
          resumen={<span>{ivaAFavor ? 'Saldo a favor ' : 'A pagar '}<Monto valor={ivaAFavor ? fis.saldoIvaAFavor : fis.ivaAPagar} moneda={m} /></span>}
          moneda={m}
          filas={[
            { k: 'IVA débito', v: fis.ivaDebito, formula: 'Precio bruto − precio neto' },
            { k: 'IVA contenido en los costos', v: c.ivaIncluido, formula: 'Desglosado una sola vez de los costos de la planilla' },
            { k: 'Crédito fiscal proyectado', v: fis.ivaCredito, signo: '−', formula: etiqueta(c.tratamientoCredito) },
            { k: 'IVA no acreditable estimado', v: c.ivaNoRecuperable, formula: 'IVA contenido − crédito proyectado: queda como costo', oculta: cero(c.ivaNoRecuperable) },
            { k: 'Retención de IVA', v: fis.retencionIva, signo: '−', formula: 'Se imputa al IVA a pagar', oculta: cero(fis.retencionIva) },
            ivaAFavor
              ? { k: 'Saldo de IVA a favor', v: fis.saldoIvaAFavor, signo: '=', fuerte: true, formula: 'Recuperable: no es costo del proyecto' }
              : { k: 'IVA neto a pagar', v: fis.ivaAPagar, signo: '=', fuerte: true, formula: 'Débito − crédito − retención de IVA' },
          ]}
        />

        <Seccion
          titulo="Retenciones e impuestos"
          resumen={<Monto valor={f.impuestosYPagos} moneda={m} />}
          moneda={m}
          filas={[
            { k: 'Base imponible de la renta', v: fis.baseImponibleRenta },
            { k: 'Impuesto a la renta proyectado', v: fis.impuestoRenta },
            { k: 'Retención de renta', v: fis.retencionRenta, signo: '−', formula: 'Se imputa al impuesto', oculta: cero(fis.retencionRenta) },
            { k: 'Renta a pagar', v: fis.rentaAPagar, signo: '=', oculta: cero(fis.retencionRenta) },
            { k: 'Saldo de renta a favor', v: fis.saldoRentaAFavor, oculta: cero(fis.saldoRentaAFavor) },
            { k: `Retención DNCP (${!cero(res.retencionDncpComoGasto) ? 'gasto definitivo' : 'recuperable'})`, v: fis.retencionDncp, oculta: cero(fis.retencionDncp) },
            ...otrasRet.map((x) => ({ k: `${x.nombre} (${x.clasificacion === 'RETENCION_DEFINITIVA' ? 'definitiva' : 'recuperable'})`, v: x.importe })),
            ...otrosImp.map((x) => ({ k: `${x.nombre} (impuesto definitivo)`, v: x.importe })),
            { k: 'Impuestos y pagos tributarios', v: f.impuestosYPagos, signo: '=', fuerte: true, formula: 'IVA a pagar + renta a pagar + otros impuestos definitivos' },
          ]}
        />

        <Seccion
          titulo="Rentabilidad"
          resumen={<span className={o.cumple ? 'text-success' : 'text-warning'}><Monto valor={res.utilidadNeta} moneda={m} /> · {pct(res.margenNeto)}</span>}
          moneda={m}
          filas={[
            { k: 'Resultado antes de impuestos', v: res.utilidadAntesImpuestos },
            { k: 'Impuesto a la renta', v: res.impuestoRenta, signo: '−' },
            { k: 'Otros impuestos y retenciones definitivas', v: (Number(res.impuestosDefinitivosAdicionales) + Number(res.retencionesDefinitivas)).toFixed(4), signo: '−', oculta: cero(res.impuestosDefinitivosAdicionales) && cero(res.retencionesDefinitivas) },
            { k: 'Utilidad neta proyectada', v: res.utilidadNeta, signo: '=', fuerte: true, formula: `${pct(res.margenNeto)} del precio neto · ${pct(res.rentabilidadSobreCosto)} sobre el costo económico` },
            { k: `Utilidad deseada (${etiqueta(o.criterio)}${o.porcentaje ? ` · ${formatPorcentaje(o.porcentaje)}` : ''})`, v: o.utilidadObjetivo },
            { k: 'Diferencia respecto de la deseada', v: o.diferencia, tono: o.cumple ? 'text-success' : 'text-warning' },
          ]}
        />

        <Seccion
          titulo="Disponibilidad"
          resumen={<Monto valor={f.flujoCaja} moneda={m} />}
          moneda={m}
          filas={[
            { k: 'Precio facturado', v: f.precioFacturado },
            { k: 'Retenciones', v: f.retenciones.total, signo: '−', formula: 'IVA, renta, DNCP y otras retenidas en el cobro' },
            { k: 'Egresos operativos', v: rs.egresosOperativos, signo: '−', formula: 'Proveedores, imprevistos, administración, pólizas y otros costos' },
            { k: 'Impuestos y pagos tributarios', v: f.impuestosYPagos, signo: '−' },
            { k: 'Efectivo disponible proyectado', v: f.flujoCaja, signo: '=', fuerte: true, formula: 'Estimación consolidada, sin cronograma de cobros y pagos' },
            { k: 'Importes recuperables', v: f.pendienteRecuperar, signo: '+', formula: 'Saldos a favor y retenciones recuperables' },
            { k: 'Efectivo + recuperables (= utilidad neta)', v: f.conciliacion.flujoMasPendiente, signo: '=', formula: `Conciliación con la utilidad neta · diferencia ${f.conciliacion.diferencia}` },
          ]}
        />
      </div>

      {r.advertencias.map((x, i) => <Aviso key={i} tono="warning" icono={AlertTriangle}>{x}</Aviso>)}
    </div>
  );
}

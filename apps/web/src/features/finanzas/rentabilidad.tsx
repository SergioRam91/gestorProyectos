'use client';
import { etiqueta, formatNumero, formatPorcentaje, type PasoCalculo, type ResultadoCompleto } from '@erp/shared';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/card';
import { Aviso, Monto } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

/** Colores por tipo de concepto (requerimiento: diferenciar visualmente). */
export const COLOR_GRUPO: Record<PasoCalculo['grupo'], { punto: string; texto: string; etiqueta: string }> = {
  PRECIO: { punto: 'bg-sky-500', texto: 'text-sky-700 dark:text-sky-300', etiqueta: 'Precio' },
  COSTO: { punto: 'bg-slate-500', texto: 'text-slate-700 dark:text-slate-300', etiqueta: 'Costos de ejecución' },
  ADMINISTRACION: { punto: 'bg-violet-500', texto: 'text-violet-700 dark:text-violet-300', etiqueta: 'Costos administrativos' },
  POLIZA: { punto: 'bg-amber-500', texto: 'text-amber-700 dark:text-amber-300', etiqueta: 'Pólizas' },
  IVA: { punto: 'bg-cyan-500', texto: 'text-cyan-700 dark:text-cyan-300', etiqueta: 'IVA' },
  IMPUESTO: { punto: 'bg-rose-500', texto: 'text-rose-700 dark:text-rose-300', etiqueta: 'Impuestos definitivos' },
  RETENCION: { punto: 'bg-orange-500', texto: 'text-orange-700 dark:text-orange-300', etiqueta: 'Retenciones' },
  UTILIDAD: { punto: 'bg-emerald-500', texto: 'text-emerald-700 dark:text-emerald-300', etiqueta: 'Utilidad' },
  FLUJO: { punto: 'bg-teal-500', texto: 'text-teal-700 dark:text-teal-300', etiqueta: 'Efectivo disponible' },
};

export function Leyenda() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {Object.entries(COLOR_GRUPO).map(([k, c]) => (
        <span key={k} className="inline-flex items-center gap-1.5"><span className={cn('size-2 rounded-full', c.punto)} />{c.etiqueta}</span>
      ))}
    </div>
  );
}

const pct = (v: string | null) => (v === null ? '—' : formatPorcentaje(Number(v).toFixed(2)));

export function Objetivo({ r, moneda }: { r: ResultadoCompleto; moneda: string }) {
  const o = r.objetivo;
  const antes = o.base === 'ANTES_DE_INDIRECTOS';
  return (
    <Aviso tono={o.cumple ? 'success' : 'warning'} icono={o.cumple ? CheckCircle2 : AlertTriangle}>
      Utilidad deseada{antes ? ' (margen comercial, antes de gastos indirectos)' : ''}: <b>{etiqueta(o.criterio)}</b>
      {o.porcentaje ? <> {formatPorcentaje(o.porcentaje)}</> : null} = <Monto valor={o.utilidadObjetivo} moneda={moneda} />.{' '}
      {o.cumple ? 'Se alcanza' : 'NO se alcanza'} (diferencia <Monto valor={o.diferencia} moneda={moneda} />).
      {antes && <> Después de los gastos indirectos la utilidad neta es <Monto valor={r.resultados.utilidadNeta} moneda={moneda} />.</>}
    </Aviso>
  );
}

/** Cascada de resultado (§7.1): margen de contribución → resultado después de indirectos → utilidad neta. */
export function CascadaResultado({ r, moneda }: { r: ResultadoCompleto; moneda: string }) {
  const k = r.cascada;
  const formula = (concepto: string) => r.pasos.find((p) => p.concepto === concepto)?.formula;
  return (
    <Card>
      <CardHeader title="Margen de contribución y resultado" description={r.escenario.tipo === 'DIRECTO' ? 'Precio sobre costos directos: los gastos indirectos se descuentan después del margen.' : 'Precio integral: el precio recupera los gastos indirectos, que se descuentan una sola vez.'} />
      <table className="w-full text-[13px]" data-testid="cascada">
        <tbody>
          <Fila concepto="Precio de venta neto" valor={k.precioNeto} moneda={moneda} grupo="PRECIO" />
          <Fila signo="−" concepto="Costos directos económicos" formula="Costo directo de la planilla − su crédito fiscal proyectado" valor={k.costosDirectosEconomicos} moneda={moneda} grupo="COSTO" />
          <Fila signo="=" concepto="Margen de contribución" formula={k.margenContribucionPct ? `${pct(k.margenContribucionPct)} del precio neto` : undefined} valor={k.margenContribucion} moneda={moneda} grupo="UTILIDAD" fuerte />
          <Fila signo="−" concepto="Imprevistos, administración, pólizas y otros cargos" valor={k.otrosCargos} moneda={moneda} grupo="ADMINISTRACION" />
          <Fila signo="=" concepto="Resultado antes de gastos indirectos" valor={k.resultadoAntesIndirectos} moneda={moneda} grupo="UTILIDAD" />
          <Fila signo="−" concepto="Gastos indirectos económicos" formula={formula('Gastos indirectos económicos')} valor={k.gastosIndirectosEconomicos} moneda={moneda} grupo="COSTO" />
          <Fila signo="=" concepto="Resultado después de gastos indirectos" formula="= utilidad antes de impuestos" valor={k.resultadoDespuesIndirectos} moneda={moneda} grupo="UTILIDAD" fuerte />
          <Fila signo="−" concepto="Impuestos y retenciones definitivas" valor={(Number(k.resultadoDespuesIndirectos) - Number(k.utilidadNeta)).toFixed(4)} moneda={moneda} grupo="IMPUESTO" />
          <Fila signo="=" concepto="Utilidad neta proyectada" formula={k.utilidadNetaPct ? `${pct(k.utilidadNetaPct)} del precio neto` : undefined} valor={k.utilidadNeta} moneda={moneda} grupo="UTILIDAD" fuerte />
        </tbody>
      </table>
    </Card>
  );
}

/** Las fórmulas llegan con importes de 4 decimales: se muestran con formato local. */
const legible = (f?: string) => f?.replace(/-?\d+\.\d{4}\b/g, (n) => formatNumero(n, Math.abs(Number(n)) >= 1000 ? 0 : 2));

function Fila({ concepto, formula, valor, moneda, grupo, signo, fuerte }: { concepto: string; formula?: string; valor: string; moneda: string; grupo: PasoCalculo['grupo']; signo?: '−' | '+' | '='; fuerte?: boolean }) {
  return (
    <tr className={cn('border-b last:border-0', fuerte && 'bg-subtle font-semibold')}>
      <td className="w-6 py-2 pl-4"><span className={cn('block size-2 rounded-full', COLOR_GRUPO[grupo].punto)} /></td>
      <td className="py-2 pr-2">
        <span className="mr-1.5 inline-block w-3 text-muted-foreground">{signo}</span>
        {concepto}
        {formula && <p className="ml-4 text-[11px] font-normal text-muted-foreground">{legible(formula)}</p>}
      </td>
      <td className="px-4 text-right align-top"><Monto valor={valor} moneda={moneda} /></td>
    </tr>
  );
}

/** Pantalla 5: estructura financiera detallada, con fórmulas; resultados económicos separados del flujo de caja. */
export function AnalisisRentabilidad({ r, moneda }: { r: ResultadoCompleto; moneda: string }) {
  const formula = (concepto: string) => r.pasos.find((p) => p.concepto === concepto)?.formula;
  const res = r.resultados;
  const f = r.flujo;
  return (
    <div className="space-y-4">
      <Leyenda />
      <CascadaResultado r={r} moneda={moneda} />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Estado de resultados proyectado" description="Ingresos netos de IVA. Las retenciones recuperables no se restan." />
          <table className="w-full text-[13px]">
            <tbody>
              <Fila concepto="Ingresos netos de IVA (precio neto)" formula={formula('Precio de venta neto')} valor={r.precio.neto} moneda={moneda} grupo="PRECIO" />
              <Fila signo="−" concepto="Costo económico del proyecto" formula={formula('Costo económico')} valor={r.costos.costoEconomico} moneda={moneda} grupo="COSTO" />
              <Fila signo="−" concepto="Administración interna" formula={formula('Administración interna')} valor={r.administracion.interna.importe} moneda={moneda} grupo="ADMINISTRACION" />
              <Fila signo="−" concepto="Administración externa" formula={formula('Administración externa')} valor={r.administracion.externa.importe} moneda={moneda} grupo="ADMINISTRACION" />
              {r.polizas.filter((p) => p.activa).map((p) => (
                <Fila key={p.nombre} signo="−" concepto={`Póliza: ${p.nombre}`} formula={p.formula} valor={p.costo} moneda={moneda} grupo="POLIZA" />
              ))}
              {r.conceptos.filter((c) => c.clasificacion === 'COSTO_DEFINITIVO').map((c) => (
                <Fila key={c.nombre} signo="−" concepto={c.nombre} formula="Costo definitivo adicional" valor={c.importe} moneda={moneda} grupo="COSTO" />
              ))}
              {res.retencionDncpComoGasto !== '0.0000' && <Fila signo="−" concepto="Retención DNCP (gasto definitivo)" valor={res.retencionDncpComoGasto} moneda={moneda} grupo="IMPUESTO" />}
              <Fila signo="=" concepto="Utilidad antes de impuestos" formula={formula('Utilidad antes de impuestos')} valor={res.utilidadAntesImpuestos} moneda={moneda} grupo="UTILIDAD" fuerte />
              <Fila signo="−" concepto="Impuesto a la renta proyectado" formula={formula('Impuesto a la renta proyectado')} valor={res.impuestoRenta} moneda={moneda} grupo="IMPUESTO" />
              {r.conceptos.filter((c) => c.clasificacion === 'IMPUESTO_DEFINITIVO').map((c) => (
                <Fila key={c.nombre} signo="−" concepto={c.nombre} formula="Impuesto definitivo adicional" valor={c.importe} moneda={moneda} grupo="IMPUESTO" />
              ))}
              {r.conceptos.filter((c) => c.clasificacion === 'RETENCION_DEFINITIVA').map((c) => (
                <Fila key={c.nombre} signo="−" concepto={c.nombre} formula="Retención definitiva (no recuperable)" valor={c.importe} moneda={moneda} grupo="RETENCION" />
              ))}
              <Fila signo="=" concepto="Utilidad neta proyectada" formula={`Margen neto ${pct(res.margenNeto)} del precio neto · ${pct(res.margenSobrePrecioBruto)} del bruto · rentabilidad s/ costo ${pct(res.rentabilidadSobreCosto)}`} valor={res.utilidadNeta} moneda={moneda} grupo="UTILIDAD" fuerte />
            </tbody>
          </table>
        </Card>
        <Card>
          <CardHeader title="Efectivo disponible proyectado" description="Lo que se estima que entra y sale. No es la utilidad ni un saldo de caja a una fecha." />
          <table className="w-full text-[13px]">
            <tbody>
              <Fila concepto="Precio final facturado (con IVA)" valor={f.precioFacturado} moneda={moneda} grupo="PRECIO" />
              <Fila signo="−" concepto="Retención de IVA" formula={formula('Retención de IVA')} valor={r.fiscal.retencionIva} moneda={moneda} grupo="RETENCION" />
              <Fila signo="−" concepto="Retención DNCP" formula={formula('Retención DNCP')} valor={r.fiscal.retencionDncp} moneda={moneda} grupo="RETENCION" />
              {f.retenciones.renta !== '0.0000' && <Fila signo="−" concepto="Retención de renta" formula={formula('Retención de renta')} valor={f.retenciones.renta} moneda={moneda} grupo="RETENCION" />}
              {f.retenciones.otras !== '0.0000' && <Fila signo="−" concepto="Otras retenciones" valor={f.retenciones.otras} moneda={moneda} grupo="RETENCION" />}
              <Fila signo="=" concepto="Importe efectivamente cobrado" valor={f.importeCobrado} moneda={moneda} grupo="FLUJO" fuerte />
              <Fila signo="−" concepto="Pagos a proveedores (con IVA)" valor={f.egresos.proveedores} moneda={moneda} grupo="COSTO" />
              {f.egresos.indirectos !== '0.0000' && <Fila signo="−" concepto="Gastos indirectos" valor={f.egresos.indirectos} moneda={moneda} grupo="COSTO" />}
              {f.egresos.imprevistos !== '0.0000' && <Fila signo="−" concepto="Reserva de imprevistos" valor={f.egresos.imprevistos} moneda={moneda} grupo="COSTO" />}
              <Fila signo="−" concepto="Administración" valor={f.egresos.administracion} moneda={moneda} grupo="ADMINISTRACION" />
              <Fila signo="−" concepto="Pólizas" valor={f.egresos.polizas} moneda={moneda} grupo="POLIZA" />
              {f.egresos.conceptos !== '0.0000' && <Fila signo="−" concepto="Otros conceptos" valor={f.egresos.conceptos} moneda={moneda} grupo="COSTO" />}
              <Fila signo="−" concepto="IVA a pagar" formula={formula('IVA a pagar')} valor={f.egresos.ivaAPagar} moneda={moneda} grupo="IVA" />
              <Fila signo="−" concepto="Impuesto a la renta a pagar" formula={r.fiscal.retencionRenta !== '0.0000' ? 'Impuesto proyectado − retención de renta' : undefined} valor={f.egresos.impuestoRenta} moneda={moneda} grupo="IMPUESTO" />
              <Fila signo="=" concepto="Efectivo disponible proyectado" valor={f.flujoCaja} moneda={moneda} grupo="FLUJO" fuerte />
              <Fila signo="+" concepto="Saldos fiscales a favor (IVA y renta)" valor={f.creditosFiscalesPendientes} moneda={moneda} grupo="IVA" />
              <Fila signo="+" concepto="Retenciones pendientes de recuperar" valor={f.retencionesPendientes} moneda={moneda} grupo="RETENCION" />
              <Fila signo="=" concepto="Conciliación: flujo + pendiente de recuperar" formula={`Debe igualar la utilidad neta · diferencia ${f.conciliacion.diferencia}`} valor={f.conciliacion.flujoMasPendiente} moneda={moneda} grupo="UTILIDAD" fuerte />
            </tbody>
          </table>
        </Card>
      </div>
      <Card>
        <CardHeader title="Posición fiscal proyectada" />
        <dl className="grid gap-x-8 gap-y-2 p-4 text-[13px] sm:grid-cols-2 xl:grid-cols-3">
          {(
            [
              ['IVA débito (venta)', r.fiscal.ivaDebito],
              ['IVA contenido en las adquisiciones', r.costos.ivaIncluido],
              ['IVA crédito proyectado', r.fiscal.ivaCredito],
              ['IVA no recuperable (en el costo)', r.costos.ivaNoRecuperable],
              ['IVA neto (débito − crédito)', r.fiscal.ivaNeto],
              ['Retención de IVA sufrida', r.fiscal.retencionIva],
              ['IVA a pagar', r.fiscal.ivaAPagar],
              ['Saldo de IVA a favor', r.fiscal.saldoIvaAFavor],
              ['Base imponible de renta', r.fiscal.baseImponibleRenta],
              ['Retención de renta sufrida', r.fiscal.retencionRenta],
              ['Impuesto a la renta a pagar', r.fiscal.rentaAPagar],
              ['Saldo de renta a favor', r.fiscal.saldoRentaAFavor],
            ] as [string, string][]
          ).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-b py-1.5"><dt className="text-muted-foreground">{k}</dt><dd><Monto valor={v} moneda={moneda} /></dd></div>
          ))}
        </dl>
      </Card>
      <Aviso tono="info" icono={Info}>
        Todos los importes son proyecciones. El IVA débito no es ingreso propio y no se resta como gasto. El crédito fiscal proyectado ya está descontado en el costo económico y no se resta dos veces. Las retenciones recuperables afectan el efectivo disponible, no la utilidad.
      </Aviso>
    </div>
  );
}

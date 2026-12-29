'use client';
import { formatPorcentaje } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { Fragment } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, Skeleton } from '@/components/ui/card';
import { Aviso, Monto } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Analisis } from './tipos';

interface Lado {
  escenario: 'DIRECTO' | 'INTEGRAL';
  costosDirectos: string;
  gastosIndirectos: string;
  tratamientoIndirectos: 'INFORMATIVO' | 'INCORPORADO';
  precioNetoRequerido: string | null;
  precioBrutoRequerido: string | null;
  precioNeto: string;
  precioBruto: string;
  margenContribucion: string;
  resultadoDespuesIndirectos: string;
  utilidadNeta: string;
  utilidadNetaPct: string | null;
  efectivoDisponible: string;
}

interface Comparacion {
  moneda: string;
  modo: 'UTILIDAD_DESEADA' | 'PRESUPUESTO_CLIENTE';
  escenarioActual: 'DIRECTO' | 'INTEGRAL';
  hayIndirectos?: boolean;
  directo?: Lado;
  integral?: Lado;
  diferenciaPrecioBruto?: string | null;
  diferenciaPrecioNeto?: string | null;
  diferenciaPrecioPct?: string | null;
  error: { codigo: string; mensaje: string } | null;
}

export const NOMBRE_ESCENARIO = { DIRECTO: 'Precio sobre costos directos', INTEGRAL: 'Precio integral' } as const;

const pctDe = (a: string, b: string) => (Number(b) === 0 ? '—' : formatPorcentaje(((Number(a) / Number(b)) * 100).toFixed(2)));

/**
 * Comparación de escenarios (§7.3): el mismo análisis calculado en el servidor con el precio sobre costos directos y
 * con el precio integral. No guarda nada: para adoptar un escenario se cambia en la configuración del análisis.
 */
export function EscenariosPrecio({ analisis: a }: { analisis: Analisis }) {
  const { data } = useQuery({ queryKey: ['escenarios', a.id, a.revision], queryFn: () => get<Comparacion>(`/analisis/${a.id}/escenarios`) });
  if (!data) return <Skeleton className="h-72 w-full rounded-xl" />;
  if (data.error || !data.directo || !data.integral) return <Aviso tono="warning">{data.error?.mensaje ?? 'Sin resultado'}</Aviso>;
  const m = data.moneda;
  const d = data.directo;
  const i = data.integral;
  const porPresupuesto = data.modo === 'PRESUPUESTO_CLIENTE';
  const filas: { k: string; d: React.ReactNode; i: React.ReactNode; fuerte?: boolean; grupo?: string }[] = [
    { grupo: 'Costos', k: 'Costos directos', d: <Monto valor={d.costosDirectos} moneda={m} />, i: <Monto valor={i.costosDirectos} moneda={m} /> },
    { k: 'Gastos indirectos', d: <><Monto valor={d.gastosIndirectos} moneda={m} /> <Badge className="ml-1">informativos</Badge></>, i: <><Monto valor={i.gastosIndirectos} moneda={m} /> <Badge tone="info" className="ml-1">en el precio</Badge></> },
    { grupo: 'Indicadores comerciales', k: porPresupuesto ? 'Precio neto requerido para el objetivo' : 'Precio de venta neto', d: <Monto valor={d.precioNetoRequerido} moneda={m} />, i: <Monto valor={i.precioNetoRequerido} moneda={m} />, fuerte: true },
    { k: porPresupuesto ? 'Precio bruto requerido para el objetivo' : 'Precio de venta bruto', d: <Monto valor={d.precioBrutoRequerido} moneda={m} />, i: <Monto valor={i.precioBrutoRequerido} moneda={m} />, fuerte: true },
    ...(porPresupuesto ? [{ k: 'Precio del presupuesto (bruto)', d: <Monto valor={d.precioBruto} moneda={m} />, i: <Monto valor={i.precioBruto} moneda={m} /> }] : []),
    { k: 'Margen de contribución', d: <Monto valor={d.margenContribucion} moneda={m} />, i: <Monto valor={i.margenContribucion} moneda={m} /> },
    { k: 'Margen de contribución / precio neto', d: pctDe(d.margenContribucion, d.precioNeto), i: pctDe(i.margenContribucion, i.precioNeto) },
    { grupo: 'Rentabilidad', k: 'Resultado después de gastos indirectos', d: <Monto valor={d.resultadoDespuesIndirectos} moneda={m} />, i: <Monto valor={i.resultadoDespuesIndirectos} moneda={m} /> },
    { k: 'Utilidad neta proyectada', d: <Monto valor={d.utilidadNeta} moneda={m} />, i: <Monto valor={i.utilidadNeta} moneda={m} />, fuerte: true },
    { k: 'Utilidad neta / precio neto', d: d.utilidadNetaPct ? formatPorcentaje(Number(d.utilidadNetaPct).toFixed(2)) : '—', i: i.utilidadNetaPct ? formatPorcentaje(Number(i.utilidadNetaPct).toFixed(2)) : '—' },
    { grupo: 'Indicadores financieros', k: 'Efectivo disponible proyectado', d: <Monto valor={d.efectivoDisponible} moneda={m} />, i: <Monto valor={i.efectivoDisponible} moneda={m} /> },
  ];
  return (
    <div className="space-y-4">
      {!data.hayIndirectos && <Aviso tono="info" icono={Info}>El proyecto no tiene gastos indirectos estimados: ambos escenarios dan el mismo precio.</Aviso>}
      <Card>
        <CardHeader
          title="Comparación de escenarios de precio"
          description={`Mismos costos, configuración, pólizas y conceptos; cambia solo si el precio recupera los gastos indirectos. ${porPresupuesto ? 'Con presupuesto del cliente, el precio es el mismo y cambia el precio requerido para alcanzar la utilidad deseada.' : ''}`}
        />
        <table className="w-full text-[13px]" data-testid="comparacion-escenarios">
          <thead>
            <tr className="border-b text-xs">
              <th className="px-4 py-2 text-left font-medium text-muted-foreground">Concepto</th>
              {(['DIRECTO', 'INTEGRAL'] as const).map((e) => (
                <th key={e} className={cn('px-4 py-2 text-right font-medium', data.escenarioActual === e && 'bg-primary-soft/50')}>
                  {NOMBRE_ESCENARIO[e]}
                  {data.escenarioActual === e && <span className="block font-normal text-primary">escenario del análisis</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <Fragment key={f.k}>
                {f.grupo && (
                  <tr className="border-b bg-subtle">
                    <td colSpan={3} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{f.grupo}</td>
                  </tr>
                )}
                <tr className={cn('border-b last:border-0', f.fuerte && 'font-semibold')}>
                  <td className="px-4 py-2">{f.k}</td>
                  <td className={cn('px-4 text-right', data.escenarioActual === 'DIRECTO' && 'bg-primary-soft/30')}>{f.d}</td>
                  <td className={cn('px-4 text-right', data.escenarioActual === 'INTEGRAL' && 'bg-primary-soft/30')}>{f.i}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t bg-subtle font-semibold">
              <td className="px-4 py-2.5">Diferencia de precio (integral − directo)</td>
              <td colSpan={2} className="px-4 text-right">
                <Monto valor={data.diferenciaPrecioBruto ?? null} moneda={m} /> bruto · <Monto valor={data.diferenciaPrecioNeto ?? null} moneda={m} /> neto
                {data.diferenciaPrecioPct && <span className="ml-2 font-normal text-muted-foreground">({formatPorcentaje(Number(data.diferenciaPrecioPct).toFixed(2))})</span>}
              </td>
            </tr>
          </tfoot>
        </table>
      </Card>
      <Aviso tono="info" icono={Info}>
        <b>Precio sobre costos directos:</b> el precio se forma con los costos directos, la reserva, la administración, las pólizas y la utilidad deseada; los gastos indirectos no integran la base del precio y se descuentan del resultado (margen de contribución − indirectos).{' '}
        <b>Precio integral:</b> el precio también recupera los gastos indirectos. En ambos los indirectos se restan una sola vez.
      </Aviso>
    </div>
  );
}

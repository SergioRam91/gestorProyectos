'use client';
import { formatNumero } from '@erp/shared';
import Decimal from 'decimal.js';
import { Card, CardHeader } from '@/components/ui/card';
import { Monto } from '@/components/ui/misc';
import type { Planilla } from '@/lib/tipos';
import { cn } from '@/lib/utils';

/** Panel lateral siempre visible con la estructura de costos (valores del servidor). */
export function PanelTotales({ p }: { p: Planilla }) {
  const filas: [string, string, boolean?][] = [
    ['Componentes', p.costoComponentes],
    ['   Bienes', p.costoBienes, true],
    ['   Servicios', p.costoServicios, true],
    ['Gestiones administrativas', p.costoGestiones],
    ['Administración externa', p.costoAdministrativoExterno],
    ['Administración interna', p.costoAdministrativoInterno],
  ];
  const ro = p.items.flatMap((i) => i.componentes).filter((c) => c.registroOportunidad).length;
  return (
    <Card className="overflow-hidden">
      <div className="border-b bg-gradient-to-b from-primary-soft/60 to-card px-4 py-4">
        <p className="text-xs font-medium text-primary-soft-foreground">Costo total</p>
        <Monto valor={p.costoTotal} className="mt-1 block text-[26px] font-semibold leading-tight tracking-tight" />
        <p className="mt-1 text-xs text-muted-foreground">
          ≈ <Monto valor={p.costoTotalLocal} moneda="PYG" /> · TC <span className="num">{formatNumero(p.tipoCambio, 0)}</span>
        </p>
      </div>
      <dl className="space-y-2 px-4 py-3.5 text-[13px]">
        {filas.map(([k, v, sub]) => (
          <div key={k} className={cn('flex items-center justify-between gap-3', sub && 'pl-3 text-xs text-muted-foreground')}>
            <dt className={cn(!sub && 'text-foreground/80')}>{k.trim()}</dt>
            <dd><Monto valor={v} className={cn(!sub && 'font-medium')} /></dd>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-3 divide-x border-t text-center text-xs">
        <div className="py-2.5"><p className="num text-[15px] font-semibold">{p.items.length}</p><p className="text-muted-foreground">ítems</p></div>
        <div className="py-2.5"><p className="num text-[15px] font-semibold">{p.items.reduce((s, i) => s + i.componentes.length, 0)}</p><p className="text-muted-foreground">componentes</p></div>
        <div className="py-2.5"><p className="num text-[15px] font-semibold">{ro}</p><p className="text-muted-foreground">con RO</p></div>
      </div>
    </Card>
  );
}

/** Pantalla 5: estructura de costos desglosada y consolidada. */
export function ResumenFinal({ p }: { p: Planilla }) {
  const total = new Decimal(p.costoTotal);
  const pct = (v: string) => (total.gt(0) ? new Decimal(v).div(total).mul(100).toNumber() : 0);
  const bloques: [string, string][] = [
    ['Componentes', p.costoComponentes],
    ['Gestiones administrativas', p.costoGestiones],
    ['Administración externa', p.costoAdministrativoExterno],
    ['Administración interna', p.costoAdministrativoInterno],
  ];
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Card>
        <CardHeader title="Estructura de costos" description="Participación de cada componente del costo sobre el total." />
        <div className="space-y-3.5 p-4">
          {bloques.map(([k, v]) => (
            <div key={k} title={`${k}: ${pct(v).toFixed(2)} %`}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
                <span>{k}</span>
                <span className="flex items-baseline gap-3">
                  <span className="num text-xs text-muted-foreground">{formatNumero(pct(v), 1)} %</span>
                  <Monto valor={v} className="w-28 text-right font-medium" />
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-bar" style={{ width: `${pct(v)}%` }} /></div>
            </div>
          ))}
          <div className="flex items-baseline justify-between border-t pt-3">
            <span className="text-[13px] font-semibold">Costo total</span>
            <span className="text-right">
              <Monto valor={p.costoTotal} className="text-lg font-semibold" />
              <span className="block text-xs text-muted-foreground"><Monto valor={p.costoTotalLocal} moneda="PYG" /></span>
            </span>
          </div>
        </div>
      </Card>
      <Card>
        <CardHeader title="Costo por ítem" />
        <table className="w-full text-[13px]">
          <tbody>
            {p.items.map((i) => (
              <tr key={i.id} className={cn('border-b last:border-0', i.estado === 'EXCLUIDO' && 'text-muted-foreground line-through')}>
                <td className="num w-14 px-4 py-2 text-xs text-muted-foreground">{i.codigoItem}</td>
                <td className="py-2">{i.descripcion}</td>
                <td className="num px-2 text-right text-xs text-muted-foreground">{i.estado === 'ACTIVO' ? `${formatNumero(pct(i.costoTotal), 1)} %` : 'excluido'}</td>
                <td className="px-4 text-right"><Monto valor={i.costoTotal} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

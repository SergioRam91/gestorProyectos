'use client';
import { formatNumero } from '@erp/shared';
import Decimal from 'decimal.js';
import { Calculator } from 'lucide-react';
import Link from 'next/link';
import { Card, CardHeader } from '@/components/ui/card';
import { Aviso, Monto } from '@/components/ui/misc';
import type { Planilla } from '@/lib/tipos';
import { cn } from '@/lib/utils';

const esLegacy = (p: Planilla) => p.modeloCalculo === 'LEGACY_V1';

/** Panel lateral con el costo de ejecución (valores del servidor; todos con IVA incluido). */
export function PanelTotales({ p }: { p: Planilla }) {
  const legacy = esLegacy(p);
  const filas: [string, string, boolean?][] = legacy
    ? [
        ['Componentes', p.costoComponentes],
        ['Gestiones (modelo anterior)', p.costoGestiones],
        ['Adm. externa (modelo anterior)', p.costoAdministrativoExterno],
        ['Adm. interna (modelo anterior)', p.costoAdministrativoInterno],
      ]
    : [
        ['Componentes', p.costoGrupoComponentes],
        ['Servicios', p.costoGrupoServicios],
        ['Otros costos de ejecución', p.costoGrupoOtros],
        ['IVA incluido', p.ivaIncluido, true],
        ['Crédito fiscal recuperable', p.creditoFiscal, true],
        ['Costo económico', p.costoEconomico, true],
      ];
  const ro = p.items.flatMap((i) => i.componentes).filter((c) => c.registroOportunidad).length;
  return (
    <Card className="overflow-hidden">
      <div className="border-b bg-gradient-to-b from-primary-soft/60 to-card px-4 py-4">
        <p className="text-xs font-medium text-primary-soft-foreground">{legacy ? 'Costo total histórico' : 'Costo total del proyecto (IVA incluido)'}</p>
        <Monto valor={p.costoTotal} className="mt-1 block text-[26px] font-semibold leading-tight tracking-tight" />
        <p className="mt-1 text-xs text-muted-foreground">
          ≈ <Monto valor={p.costoTotalLocal} moneda="PYG" /> · TC <span className="num">{formatNumero(p.tipoCambio, 0)}</span>
        </p>
      </div>
      <dl className="space-y-2 px-4 py-3.5 text-[13px]">
        {filas.map(([k, v, sub]) => (
          <div key={k} className={cn('flex items-center justify-between gap-3', sub && 'text-xs text-muted-foreground')}>
            <dt className={cn(!sub && 'text-foreground/80')}>{k}</dt>
            <dd><Monto valor={v} className={cn(!sub && 'font-medium')} /></dd>
          </div>
        ))}
      </dl>
      {!legacy && p.lineasSinCredito > 0 && (
        <p className="border-t px-4 py-2 text-xs text-warning">{p.lineasSinCredito} línea(s) sin acreditabilidad de IVA configurada: no se asume crédito fiscal.</p>
      )}
      <div className="grid grid-cols-3 divide-x border-t text-center text-xs">
        <div className="py-2.5"><p className="num text-[15px] font-semibold">{p.items.length}</p><p className="text-muted-foreground">ítems</p></div>
        <div className="py-2.5"><p className="num text-[15px] font-semibold">{p.items.reduce((s, i) => s + i.componentes.length, 0)}</p><p className="text-muted-foreground">componentes</p></div>
        <div className="py-2.5"><p className="num text-[15px] font-semibold">{ro}</p><p className="text-muted-foreground">con RO</p></div>
      </div>
      <div className="border-t px-4 py-3 text-xs">
        <Link href={`/finanzas?proyecto=${p.idProyecto}`} className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline">
          <Calculator className="size-3.5" /> Precio, administración, pólizas y utilidad → Análisis financiero
        </Link>
      </div>
    </Card>
  );
}

/** Estructura del costo de ejecución desglosada por grupo, por ítem y con su componente de IVA. */
export function ResumenFinal({ p }: { p: Planilla }) {
  const legacy = esLegacy(p);
  const total = new Decimal(p.costoTotal);
  const pct = (v: string) => (total.gt(0) ? new Decimal(v).div(total).mul(100).toNumber() : 0);
  const bloques: [string, string][] = legacy
    ? [
        ['Componentes', p.costoComponentes],
        ['Gestiones (modelo anterior)', p.costoGestiones],
        ['Administración externa (modelo anterior)', p.costoAdministrativoExterno],
        ['Administración interna (modelo anterior)', p.costoAdministrativoInterno],
      ]
    : [
        ['Componentes (bienes, equipos, hardware, licencias)', p.costoGrupoComponentes],
        ['Servicios (servicios, mano de obra, instalación, configuración)', p.costoGrupoServicios],
        ['Otros costos de ejecución (transporte, viáticos, consumibles…)', p.costoGrupoOtros],
      ];
  return (
    <div className="space-y-5">
      {legacy && (
        <Aviso tono="warning">
          Planilla del modelo anterior: su total incluía administración y pólizas calculadas sobre el costo. Se conserva sin cambios como registro histórico. Una nueva versión se calcula como costo de ejecución.
        </Aviso>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title={legacy ? 'Estructura de costos (histórica)' : 'Costo de ejecución del proyecto'} description={legacy ? undefined : 'Todos los importes incluyen IVA. No incluye administración, pólizas, impuestos ni utilidad.'} />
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
              <span className="text-[13px] font-semibold">{legacy ? 'Costo total histórico' : 'Costo total del proyecto'}</span>
              <span className="text-right">
                <Monto valor={p.costoTotal} className="text-lg font-semibold" />
                <span className="block text-xs text-muted-foreground"><Monto valor={p.costoTotalLocal} moneda="PYG" /></span>
              </span>
            </div>
          </div>
        </Card>
        {!legacy && (
          <Card>
            <CardHeader title="IVA incluido en los costos" description="Desglose interno: el costo total no cambia." />
            <dl className="space-y-2.5 p-4 text-[13px]">
              {(
                [
                  ['Costo total con IVA incluido', p.costoTotal, true],
                  ['Base imponible', p.baseImponible],
                  ['IVA incluido', p.ivaIncluido],
                  ['Crédito fiscal recuperable', p.creditoFiscal],
                  ['IVA no recuperable', p.ivaNoRecuperable],
                  ['Costo económico (costo − crédito fiscal)', p.costoEconomico, true],
                ] as [string, string, boolean?][]
              ).map(([k, v, b]) => (
                <div key={k} className={cn('flex justify-between gap-3', b && 'border-t pt-2.5 font-medium')}>
                  <dt>{k}</dt>
                  <dd><Monto valor={v} /></dd>
                </div>
              ))}
            </dl>
          </Card>
        )}
        <Card className="xl:col-span-2">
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
    </div>
  );
}

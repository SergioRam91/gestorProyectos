'use client';
import { formatMonto, formatNumero } from '@erp/shared';
import Decimal from 'decimal.js';
import { Calculator } from 'lucide-react';
import Link from 'next/link';
import { Card, CardHeader } from '@/components/ui/card';
import { Aviso, Monto } from '@/components/ui/misc';
import type { Planilla } from '@/lib/tipos';
import { cn } from '@/lib/utils';
import { Importe } from './moneda';

const esLegacy = (p: Planilla) => p.modeloCalculo === 'LEGACY_V1';

/** Panel lateral con el costo de ejecución (valores del servidor; todos con IVA incluido). */
/** Calidad del costo: qué parte está confirmada, estimada o pendiente (pendiente = total − confirmado − estimado). */
function CalidadCosto({ p }: { p: Planilla }) {
  // En guaraníes se muestran los importes consolidados del servidor (no se convierte en el navegador)
  const gs = p.visualizacionMoneda === 'GUARANIES';
  const mon = gs ? 'PYG' : 'USD';
  const total = Number(gs ? p.totalesLocales.costoEjecucion : p.costoEjecucion);
  const conf = Number((gs ? p.totalesLocales.costoConfirmado : p.costoConfirmado) ?? 0);
  const est = Number((gs ? p.totalesLocales.costoEstimado : p.costoEstimado) ?? 0);
  const pend = Math.max(0, total - conf - est);
  if (!total) return null;
  const seg: [string, number, string][] = [
    ['Confirmado', conf, 'bg-success'],
    ['Estimado', est, 'bg-warning'],
    ['Pendiente', pend, 'bg-destructive/70'],
  ];
  return (
    <div className="border-t px-4 py-3 text-xs" aria-label="Calidad del costo">
      <p className="mb-1.5 font-medium text-foreground/80">Calidad del costo</p>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-muted">
        {seg.map(([k, v, c]) => v > 0 && <div key={k} className={c} style={{ width: `${(v / total) * 100}%` }} />)}
      </div>
      <dl className="mt-2 space-y-1">
        {seg.map(([k, v, c]) => (
          <div key={k} className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-muted-foreground"><span className={cn('size-2 rounded-full', c)} />{k}</dt>
            <dd className="num">{formatMonto(v.toFixed(4), mon)} <span className="text-muted-foreground">({((v / total) * 100).toFixed(1)} %)</span></dd>
          </div>
        ))}
      </dl>
      {pend > 0 && <p className="mt-1.5 text-muted-foreground">Pendiente: líneas con costo de referencia, servicios por recursos, costos modificados o alternativas migradas sin revisar.</p>}
    </div>
  );
}

export function PanelTotales({ p }: { p: Planilla }) {
  const legacy = esLegacy(p);
  const L = p.totalesLocales;
  const filas: [string, string, string, boolean?][] = legacy
    ? [
        ['Componentes', p.costoComponentes, L.costoGrupoComponentes],
        ['Gestiones (modelo anterior)', p.costoGestiones, ''],
        ['Adm. externa (modelo anterior)', p.costoAdministrativoExterno, ''],
        ['Adm. interna (modelo anterior)', p.costoAdministrativoInterno, ''],
      ]
    : [
        ['Componentes', p.costoGrupoComponentes, L.costoGrupoComponentes],
        ['Servicios', p.costoGrupoServicios, L.costoGrupoServicios],
        ['Otros costos de ejecución', p.costoGrupoOtros, L.costoGrupoOtros],
        ['IVA contenido en las adquisiciones', p.ivaIncluido, L.ivaIncluido, true],
      ];
  const modo = legacy ? 'MONEDA_ADQUISICION' : p.visualizacionMoneda;
  const ro = p.items.flatMap((i) => i.componentes).filter((c) => c.registroOportunidad).length;
  return (
    <Card className="overflow-hidden">
      <div className="border-b bg-gradient-to-b from-primary-soft/60 to-card px-4 py-4">
        <p className="text-xs font-medium text-primary-soft-foreground">{legacy ? 'Costo total histórico' : 'Costo total del proyecto (IVA incluido)'}</p>
        {modo === 'GUARANIES' ? (
          <Monto valor={L.costoEjecucion} moneda="PYG" className="mt-1 block text-[26px] font-semibold leading-tight tracking-tight" />
        ) : (
          <Monto valor={p.costoTotal} className="mt-1 block text-[26px] font-semibold leading-tight tracking-tight" />
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          {modo === 'GUARANIES' ? <Monto valor={p.costoTotal} /> : <Monto valor={L.costoEjecucion} moneda="PYG" />}
          {' · '}TC <span className="num">{formatNumero(p.tipoCambio, 0)}</span>
        </p>
        {!legacy && (
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {p.consolidacionLocal === 'POR_LINEA' ? 'Total en Gs = suma de los subtotales de línea. Es el costo directo que toma el análisis financiero.' : 'Gs convertidos desde el total USD (planilla anterior a la consolidación por línea).'}
          </p>
        )}
      </div>
      <dl className="space-y-2 px-4 py-3.5 text-[13px]">
        {filas.map(([k, v, vl, sub]) => (
          <div key={k} className={cn('flex items-center justify-between gap-3', sub && 'text-xs text-muted-foreground')}>
            <dt className={cn(!sub && 'text-foreground/80')}>{k}</dt>
            <dd>{vl ? <Importe usd={v} gs={vl} modo={modo} className={cn('text-right', !sub && 'font-medium')} /> : <Monto valor={v} />}</dd>
          </div>
        ))}
      </dl>
      {!legacy && <CalidadCosto p={p} />}
      {!legacy && (
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">El crédito fiscal no se descuenta en la planilla: lo proyecta el análisis financiero según su criterio (automático, conservador o personalizado).</p>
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
                <span className="block text-xs text-muted-foreground"><Monto valor={legacy ? p.costoTotalLocal : p.totalesLocales.costoEjecucion} moneda="PYG" /></span>
              </span>
            </div>
          </div>
        </Card>
        {!legacy && (
          <Card>
            <CardHeader title="IVA contenido en los costos" description="Desglose interno: el costo total no cambia. El crédito fiscal se proyecta en el análisis financiero del proyecto." />
            <dl className="space-y-2.5 p-4 text-[13px]">
              {(
                [
                  ['Costo total con IVA incluido', p.costoTotal, p.totalesLocales.costoEjecucion, true],
                  ['Base imponible', p.baseImponible, p.totalesLocales.baseImponible],
                  ['IVA contenido', p.ivaIncluido, p.totalesLocales.ivaIncluido],
                ] as [string, string, string, boolean?][]
              ).map(([k, v, vl, b]) => (
                <div key={k} className={cn('flex justify-between gap-3', b && 'border-t pt-2.5 font-medium')}>
                  <dt>{k}</dt>
                  <dd><Importe usd={v} gs={vl} modo={p.visualizacionMoneda} className="text-right" /></dd>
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
                  <td className="px-4 text-right">{legacy ? <Monto valor={i.costoTotal} /> : <Importe usd={i.costoTotal} gs={i.costoTotalLocal} modo={p.visualizacionMoneda} className="text-right" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

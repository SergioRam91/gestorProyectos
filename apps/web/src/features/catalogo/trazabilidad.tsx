'use client';
import { formatMonto, formatCantidad } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, CalendarSearch, Info, Link2, PencilLine, Truck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EstadoBadge } from '@/components/ui/badge';
import { Card, CardHeader, Skeleton } from '@/components/ui/card';
import { Checkbox, Input } from '@/components/ui/input';
import { Aviso, Codigo, Monto, Vacio } from '@/components/ui/misc';
import { Tip } from '@/components/ui/overlay';
import { get, qs } from '@/lib/api';
import { fecha } from '@/lib/utils';

interface Traza {
  componente: { codigo: string; descripcion: string; unidad: string; costoReferenciaActual: string; monedaReferencia: string };
  resumen: {
    usos: number;
    proyectos: number;
    empresas: number;
    cantidadTotal: string;
    costoMinimoUsd: string | null;
    costoMaximoUsd: string | null;
    costoPromedioPonderadoUsd: string | null;
    ultimoCostoUsd: string | null;
    ultimoUso: string | null;
    conRegistroOportunidad: number;
    conCostoModificado: number;
    ultimaAprobada: { costoUnitarioUsd: string; proyecto: string; planilla: string; fechaAprobacion: string } | null;
  };
  porDistribuidor: { distribuidor: string; usos: number; costoMinimoUsd: string; costoMaximoUsd: string; ultimoCostoUsd: string; ultimaFecha: string }[];
  acompanantes: { codigo: string; descripcion: string; tipo: string; veces: number; porcentaje: number }[];
  usos: {
    idItemComponente: number;
    fechaCosto: string;
    proyecto: { id: number; codigo: string; nombre: string };
    empresa: { nombre: string };
    venta: { tipo: string; entidad: string | null } | null;
    planilla: { id: number; codigo: string; version: number; estado: string; tipoCambio: string; esUltimaVersion: boolean };
    item: { codigo: string; descripcion: string };
    distribuidor: string | null;
    cantidad: string;
    unidad: string;
    monedaOriginal: string;
    costoUnitarioOriginal: string;
    costoUnitarioUsd: string;
    costoCatalogo: { moneda: string; costo: string };
    costoModificado: boolean;
    registroOportunidad: boolean;
    numeroRegistro: string | null;
    acompanantes: { codigo: string; descripcion: string }[];
  }[];
  precioEnFecha: {
    fecha: string;
    referencia: { costo_nuevo: string; moneda: string; fecha_hora: string } | null;
    distribuidores: { distribuidor: string; costo_nuevo: string; moneda: string; fecha_hora: string }[];
    ultimoUsoEnPlanilla: { costo_unitario_usd: string; codigo_proyecto: string; fecha_costo: string } | null;
  } | null;
  margen: { disponible: boolean; nota: string };
}

function Stat({ k, v, sub }: { k: string; v: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="p-4">
      <p className="text-xs text-muted-foreground">{k}</p>
      <div className="mt-1 text-[17px] font-semibold tracking-tight">{v}</div>
      {sub && <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Vista del motor de costos históricos y trazabilidad de precios de un componente. */
export function TrazabilidadComponente({ id }: { id: number }) {
  const [soloAprobadas, setSoloAprobadas] = useState(false);
  const [fechaConsulta, setFecha] = useState('');
  const { data: t, isLoading } = useQuery({
    queryKey: ['trazabilidad', id, soloAprobadas, fechaConsulta],
    queryFn: () => get<Traza>(`/componentes/${id}/trazabilidad${qs({ soloAprobadas, fecha: fechaConsulta })}`),
    placeholderData: (p) => p,
  });
  if (isLoading || !t) return <Skeleton className="h-80 w-full rounded-xl" />;
  const r = t.resumen;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-[13px]">
          <Checkbox checked={soloAprobadas} onChange={(e) => setSoloAprobadas(e.target.checked)} /> Solo planillas aprobadas
        </label>
        <div className="flex items-center gap-2 text-[13px]">
          <CalendarSearch className="size-4 text-muted-foreground" /> ¿Qué precio tenía el
          <Input type="date" value={fechaConsulta} onChange={(e) => setFecha(e.target.value)} className="w-auto" aria-label="Fecha de consulta" />?
        </div>
      </div>

      {t.precioEnFecha && (
        <Card className="border-primary/30">
          <CardHeader title={`Precio vigente al ${fecha(t.precioEnFecha.fecha)}`} description="Último valor registrado en el historial de precios hasta esa fecha." />
          <div className="flex flex-wrap gap-6 p-4 text-[13px]">
            <div>
              <p className="text-xs text-muted-foreground">Costo de referencia</p>
              <p className="mt-0.5 font-medium">{t.precioEnFecha.referencia ? <Monto valor={t.precioEnFecha.referencia.costo_nuevo} moneda={t.precioEnFecha.referencia.moneda} /> : '—'}</p>
            </div>
            {t.precioEnFecha.distribuidores.map((d) => (
              <div key={d.distribuidor}>
                <p className="text-xs text-muted-foreground">{d.distribuidor}</p>
                <p className="mt-0.5 font-medium"><Monto valor={d.costo_nuevo} moneda={d.moneda} /> <span className="text-xs font-normal text-muted-foreground">desde {fecha(d.fecha_hora)}</span></p>
              </div>
            ))}
            {t.precioEnFecha.ultimoUsoEnPlanilla && (
              <div>
                <p className="text-xs text-muted-foreground">Último costo usado en planilla</p>
                <p className="mt-0.5 font-medium">
                  <Monto valor={t.precioEnFecha.ultimoUsoEnPlanilla.costo_unitario_usd} /> <span className="text-xs font-normal text-muted-foreground">{t.precioEnFecha.ultimoUsoEnPlanilla.codigo_proyecto}</span>
                </p>
              </div>
            )}
          </div>
        </Card>
      )}

      {r.usos === 0 ? (
        <Card><Vacio titulo="Todavía no se utilizó en planillas" descripcion="Cuando este componente se incorpore a planillas de costos, aquí verá su historial por proyecto." /></Card>
      ) : (
        <>
          <Card>
            <div className="grid grid-cols-2 divide-x divide-y md:grid-cols-3 xl:grid-cols-6 xl:divide-y-0">
              <Stat k="Proyectos" v={<span className="num">{r.proyectos}</span>} sub={`${r.usos} usos · ${r.empresas} empresa(s)`} />
              <Stat k="Último costo" v={<Monto valor={r.ultimoCostoUsd} />} sub={r.ultimoUso ? fecha(r.ultimoUso) : undefined} />
              <Stat k="Mínimo" v={<Monto valor={r.costoMinimoUsd} />} />
              <Stat k="Máximo" v={<Monto valor={r.costoMaximoUsd} />} />
              <Stat k="Promedio ponderado" v={<Monto valor={r.costoPromedioPonderadoUsd} />} sub={`${formatCantidad(r.cantidadTotal)} ${t.componente.unidad} en total`} />
              <Stat
                k="En planilla aprobada"
                v={r.ultimaAprobada ? <Monto valor={r.ultimaAprobada.costoUnitarioUsd} /> : '—'}
                sub={r.ultimaAprobada ? `${r.ultimaAprobada.proyecto} · ${r.ultimaAprobada.planilla}` : 'Sin aprobaciones'}
              />
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Por distribuidor" description="Costos aplicados según quién suministró el componente" />
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2 text-left font-medium">Distribuidor</th>
                    <th className="px-2 py-2 text-right font-medium">Usos</th>
                    <th className="px-2 py-2 text-right font-medium">Rango</th>
                    <th className="px-4 py-2 text-right font-medium">Último</th>
                  </tr>
                </thead>
                <tbody>
                  {t.porDistribuidor.map((d) => (
                    <tr key={d.distribuidor} className="border-b last:border-0">
                      <td className="px-4 py-2.5"><span className="inline-flex items-center gap-2"><Truck className="size-3.5 text-muted-foreground" />{d.distribuidor}</span></td>
                      <td className="num px-2 text-right">{d.usos}</td>
                      <td className="num px-2 text-right text-xs text-muted-foreground">{formatMonto(d.costoMinimoUsd)} – {formatMonto(d.costoMaximoUsd)}</td>
                      <td className="px-4 text-right"><Monto valor={d.ultimoCostoUsd} className="font-medium" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card>
              <CardHeader title="Cotizado junto con" description="Componentes que lo acompañaron en el mismo ítem (ej. licencias y soporte)" />
              <ul className="space-y-3 p-4">
                {t.acompanantes.length ? (
                  t.acompanantes.map((a) => (
                    <li key={a.codigo} title={`${a.veces} de ${r.usos}`}>
                      <div className="mb-1 flex items-center justify-between gap-3 text-[13px]">
                        <span className="min-w-0 truncate"><Codigo className="mr-2 text-foreground">{a.codigo}</Codigo>{a.descripcion}</span>
                        <span className="num shrink-0 text-xs font-medium">{a.porcentaje} %</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-bar" style={{ width: `${a.porcentaje}%` }} /></div>
                    </li>
                  ))
                ) : (
                  <p className="text-[13px] text-muted-foreground">Siempre se cotizó solo.</p>
                )}
              </ul>
            </Card>
          </div>

          <Card>
            <CardHeader title="Historial de uso en planillas" description="Cada fila es el costo congelado en una planilla. Los cambios del catálogo no alteran estos valores." />
            <div className="overflow-x-auto scrollbar-thin">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b bg-subtle text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2 text-left font-medium">Fecha</th>
                    <th className="px-2 py-2 text-left font-medium">Proyecto</th>
                    <th className="px-2 py-2 text-left font-medium">Planilla</th>
                    <th className="px-2 py-2 text-left font-medium">Distribuidor</th>
                    <th className="px-2 py-2 text-right font-medium">Cant.</th>
                    <th className="px-2 py-2 text-right font-medium">Costo aplicado</th>
                    <th className="px-2 py-2 text-right font-medium">Catálogo</th>
                    <th className="px-4 py-2 text-left font-medium">Con</th>
                  </tr>
                </thead>
                <tbody>
                  {t.usos.map((u) => (
                    <tr key={u.idItemComponente} className="border-b last:border-0 hover:bg-subtle">
                      <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{fecha(u.fechaCosto)}</td>
                      <td className="px-2 py-2.5">
                        <Link href={`/proyectos/${u.proyecto.id}`} className="font-medium hover:text-primary">{u.proyecto.codigo}</Link>
                        <p className="max-w-56 truncate text-xs text-muted-foreground">{u.empresa.nombre}{u.venta?.entidad ? ` · ${u.venta.entidad}` : ''}</p>
                      </td>
                      <td className="px-2 py-2.5">
                        <Link href={`/planillas/${u.planilla.id}`} className="inline-flex items-center gap-2 hover:text-primary">
                          <Codigo className="text-foreground">{u.planilla.codigo} v{u.planilla.version}</Codigo>
                          <EstadoBadge estado={u.planilla.estado} />
                        </Link>
                        <p className="text-xs text-muted-foreground">Ítem {u.item.codigo}</p>
                      </td>
                      <td className="px-2 py-2.5 text-[13px]">{u.distribuidor ?? <span className="text-muted-foreground">Referencia</span>}</td>
                      <td className="num px-2 text-right">{formatCantidad(u.cantidad)}</td>
                      <td className="px-2 text-right">
                        <span className="inline-flex items-center gap-1.5">
                          {u.registroOportunidad && <Tip contenido={`Registro de oportunidad${u.numeroRegistro ? `: ${u.numeroRegistro}` : ''}`}><BadgeCheck className="size-3.5 text-success" /></Tip>}
                          {u.costoModificado && <Tip contenido="Costo modificado manualmente en la planilla"><PencilLine className="size-3.5 text-warning" /></Tip>}
                          <Monto valor={u.costoUnitarioUsd} className="font-medium" />
                        </span>
                        {u.monedaOriginal !== 'USD' && <p className="text-[11px] text-muted-foreground">{formatMonto(u.costoUnitarioOriginal, u.monedaOriginal)} · TC {u.planilla.tipoCambio}</p>}
                      </td>
                      <td className="px-2 text-right text-xs text-muted-foreground"><span className="num">{formatMonto(u.costoCatalogo.costo, u.costoCatalogo.moneda)}</span></td>
                      <td className="px-4">
                        <div className="flex flex-wrap gap-1">
                          {u.acompanantes.map((a) => (
                            <Tip key={a.codigo} contenido={a.descripcion}><span className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10.5px]"><Link2 className="size-3 text-muted-foreground" />{a.codigo}</span></Tip>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
      <Aviso tono="info" icono={Info}>
        <span className="font-medium">Margen aplicado en la propuesta:</span> {t.margen.nota}
      </Aviso>
    </div>
  );
}


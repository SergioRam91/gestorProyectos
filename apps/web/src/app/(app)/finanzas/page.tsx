'use client';
import { etiqueta, formatPorcentaje } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { Calculator, Plus, Settings2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge, EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Codigo, Monto, PageHeader, Vacio } from '@/components/ui/misc';
import { NuevoAnalisis } from '@/features/finanzas/nuevo-analisis';
import { get } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import { fecha } from '@/lib/utils';

interface Fila {
  id: number;
  codigoAnalisis: string;
  version: number;
  nombreEscenario: string;
  tipoEscenario: string;
  modoCalculo: string;
  estado: string;
  moneda: string;
  precioVentaBruto: string | null;
  utilidadCalculada: string | null;
  margenNeto: string | null;
  cumpleObjetivo: boolean | null;
  errorCalculo: string | null;
  fechaCreacion: string;
  proyecto: { id: number; codigoProyecto: string; nombre: string };
  planilla: { codigoPlanilla: string; version: number; estado: string };
  /** El escenario usa una versión de costos anterior a la vigente (sus resultados son históricos). */
  costosVersionAnterior?: boolean;
}

function Listado() {
  const params = useSearchParams();
  const [proyecto, setProyecto] = useState(params.get('proyecto') ?? '');
  const [nuevo, setNuevo] = useState(false);
  const puedeEditar = usePermiso('finanzas.analisis.editar');
  const proyectos = useQuery({ queryKey: ['proyectos', 'opc'], queryFn: () => get<{ id: number; codigoProyecto: string; nombre: string }[]>('/proyectos/opciones') }).data ?? [];
  const { data, isLoading } = useQuery({
    queryKey: ['analisis', 'lista', proyecto],
    queryFn: () => get<Fila[]>(proyecto ? `/proyectos/${proyecto}/analisis` : '/analisis'),
  });
  return (
    <>
      <PageHeader
        title="Análisis financiero"
        description="Precio de venta, administración, pólizas, impuestos, utilidad y flujo de caja de cada proyecto."
        actions={
          <>
            <Button asChild><Link href="/finanzas/configuracion"><Settings2 /> Configuración</Link></Button>
            {puedeEditar && <Button variant="primary" onClick={() => setNuevo(true)}><Plus /> Nuevo análisis</Button>}
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b p-3">
          <Select className="max-w-sm" value={proyecto} onChange={(e) => setProyecto(e.target.value)} aria-label="Filtrar por proyecto">
            <option value="">Todos los proyectos</option>
            {proyectos.map((p) => <option key={p.id} value={p.id}>{p.codigoProyecto} · {p.nombre}</option>)}
          </Select>
        </div>
        {isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : !data?.length ? (
          <Vacio icono={Calculator} titulo="Sin análisis financieros" descripcion="Cree un análisis a partir de la planilla de costos de un proyecto." accion={puedeEditar && <Button variant="primary" onClick={() => setNuevo(true)}><Plus /> Nuevo análisis</Button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Escenario</th>
                  <th className="px-2 font-medium">Proyecto</th>
                  <th className="px-2 font-medium">Modo</th>
                  <th className="px-2 font-medium">Estado</th>
                  <th className="px-2 text-right font-medium">Precio bruto</th>
                  <th className="px-2 text-right font-medium">Utilidad neta</th>
                  <th className="px-2 text-right font-medium">Margen</th>
                  <th className="px-4 font-medium">Creado</th>
                </tr>
              </thead>
              <tbody>
                {data.map((a) => (
                  <tr key={a.id} className="border-b last:border-0 hover:bg-subtle/60">
                    <td className="px-4 py-2">
                      <Link href={`/finanzas/${a.id}`} className="font-medium hover:text-primary">{a.nombreEscenario}</Link>
                      <p className="text-xs text-muted-foreground"><Codigo>{a.codigoAnalisis} v{a.version}</Codigo> · {etiqueta(a.tipoEscenario)} · planilla {a.planilla.codigoPlanilla} v{a.planilla.version}{a.costosVersionAnterior && <span className="ml-1.5 text-warning">· costos de una versión anterior</span>}</p>
                    </td>
                    <td className="px-2"><Link href={`/proyectos/${a.proyecto.id}`} className="hover:text-primary">{a.proyecto.codigoProyecto}</Link><p className="text-xs text-muted-foreground">{a.proyecto.nombre}</p></td>
                    <td className="px-2 text-xs">{etiqueta(a.modoCalculo)}</td>
                    <td className="px-2"><EstadoBadge estado={a.estado} /></td>
                    <td className="px-2 text-right">{a.errorCalculo ? <Badge tone="danger">sin resultado</Badge> : <Monto valor={a.precioVentaBruto} moneda={a.moneda} />}</td>
                    <td className="px-2 text-right"><Monto valor={a.utilidadCalculada} moneda={a.moneda} /></td>
                    <td className="px-2 text-right">
                      {a.margenNeto ? formatPorcentaje(Number(a.margenNeto).toFixed(2)) : '—'}
                      {a.cumpleObjetivo === false && <Badge tone="warning" className="ml-1">bajo objetivo</Badge>}
                    </td>
                    <td className="px-4 text-xs text-muted-foreground">{fecha(a.fechaCreacion)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <NuevoAnalisis abierto={nuevo} onAbierto={setNuevo} idProyecto={proyecto ? Number(proyecto) : undefined} />
    </>
  );
}

export default function PaginaFinanzas() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
      <Listado />
    </Suspense>
  );
}

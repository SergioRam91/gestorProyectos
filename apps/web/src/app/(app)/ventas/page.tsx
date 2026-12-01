'use client';
import { EstadoVenta, etiqueta } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { Gavel, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Columna, DataTable, useEstadoTabla } from '@/components/ui/data-table';
import { Select } from '@/components/ui/input';
import { Codigo, Monto, PageHeader, Vacio } from '@/components/ui/misc';
import { useEntidades, useTiposVenta } from '@/features/opciones';
import { FormVenta } from '@/features/ventas/form-venta';
import { get, qs } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import type { Pagina, Venta } from '@/lib/tipos';
import { fecha } from '@/lib/utils';

export default function Ventas() {
  const t = useEstadoTabla({ sort: 'fechaCreacion', dir: 'desc' });
  const [f, setF] = useState<Record<string, string>>({});
  const [editar, setEditar] = useState<Venta | null | undefined>(undefined);
  const puedeCrear = usePermiso('core.venta.crear');
  const puedeEditar = usePermiso('core.venta.editar');
  const tipos = useTiposVenta().data;
  const entidades = useEntidades().data;
  const { data, isFetching } = useQuery({ queryKey: ['ventas', t.consulta, f], queryFn: () => get<Pagina<Venta>>(`/ventas${qs({ ...t.consulta, ...f })}`), placeholderData: (p) => p });
  const columnas: Columna<Venta>[] = [
    {
      header: 'Proceso',
      meta: { sort: 'nombreProceso' },
      cell: ({ row: { original: v } }) => (
        <div className="max-w-[420px]">
          <p className="truncate font-medium">{v.nombreProceso}</p>
          <p className="text-xs text-muted-foreground">
            {v.tipoVenta.nombre}
            {v.entidad && ` · ${v.entidad.nombre}`}
            {v.numeroReferencia && <> · <Codigo>{v.numeroReferencia}</Codigo></>}
          </p>
        </div>
      ),
    },
    {
      header: 'Proyectos',
      cell: ({ row }) =>
        row.original.proyectos?.length ? (
          <div className="flex flex-wrap gap-1">
            {row.original.proyectos.map((p) => (
              <Link key={p.id} onClick={(e) => e.stopPropagation()} href={`/proyectos/${p.id}`} className="rounded border bg-subtle px-1.5 py-0.5 font-mono text-[11px] hover:border-border-strong">
                {p.codigoProyecto}
              </Link>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    { header: 'Cierre', meta: { sort: 'fechaCierre' }, cell: ({ row }) => fecha(row.original.fechaCierre) },
    { header: 'Monto referencial', meta: { align: 'right' }, cell: ({ row }) => row.original.montoReferencial ? <Monto valor={row.original.montoReferencial} moneda={row.original.monedaMonto ?? 'PYG'} /> : '—' },
    { header: 'Estado', meta: { sort: 'estado' }, cell: ({ row }) => <EstadoBadge estado={row.original.estado} /> },
  ];
  return (
    <>
      <PageHeader
        title="Ventas y licitaciones"
        description="Procesos comerciales. Una venta puede agrupar varios proyectos (por ejemplo, los lotes de una licitación)."
        actions={puedeCrear && <Button variant="primary" onClick={() => setEditar(null)}><Plus /> Nueva venta</Button>}
      />
      <DataTable
        columnas={columnas}
        datos={data?.datos}
        total={data?.total}
        cargando={isFetching}
        estado={t.estado}
        onEstado={t.set}
        buscar="Buscar proceso o referencia…"
        onFila={puedeEditar ? (v) => setEditar(v) : undefined}
        toolbar={
          <>
            <Select value={f.idTipoVenta ?? ''} onChange={(e) => setF({ ...f, idTipoVenta: e.target.value })} className="w-auto" aria-label="Tipo">
              <option value="">Tipo</option>
              {tipos?.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </Select>
            <Select value={f.idEntidad ?? ''} onChange={(e) => setF({ ...f, idEntidad: e.target.value })} className="w-auto" aria-label="Entidad">
              <option value="">Entidad</option>
              {entidades?.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </Select>
            <Select value={f.estado ?? ''} onChange={(e) => setF({ ...f, estado: e.target.value })} className="w-auto" aria-label="Estado">
              <option value="">Estado</option>
              {EstadoVenta.map((x) => <option key={x} value={x}>{etiqueta(x)}</option>)}
            </Select>
          </>
        }
        vacio={<Vacio icono={Gavel} titulo="Sin ventas registradas" />}
      />
      <FormVenta abierto={editar !== undefined} onAbierto={(v) => !v && setEditar(undefined)} venta={editar} />
    </>
  );
}

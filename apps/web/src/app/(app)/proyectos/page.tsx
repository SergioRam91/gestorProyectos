'use client';
import { EstadoProyecto, etiqueta } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { FolderKanban, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { EstadoBadge, Prioridad } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Columna, DataTable, useEstadoTabla } from '@/components/ui/data-table';
import { Select } from '@/components/ui/input';
import { Codigo, Monto, PageHeader, Vacio } from '@/components/ui/misc';
import { useEmpresasOpc, useTiposVenta, useUsuariosOpc } from '@/features/opciones';
import { FormProyecto } from '@/features/proyectos/form-proyecto';
import { get, qs } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import type { Pagina, Proyecto } from '@/lib/tipos';
import { iniciales, relativo } from '@/lib/utils';

const columnas: Columna<Proyecto>[] = [
  {
    header: 'Proyecto',
    meta: { sort: 'nombre' },
    cell: ({ row: { original: p } }) => (
      <div className="min-w-0 max-w-[380px]">
        <p className="truncate font-medium">{p.nombre}</p>
        <p className="truncate text-xs text-muted-foreground">
          <Codigo>{p.codigoProyecto}</Codigo> · {p.empresa.razonSocial}
        </p>
      </div>
    ),
  },
  {
    header: 'Venta',
    cell: ({ row: { original: p } }) =>
      p.venta ? (
        <div className="max-w-[220px]">
          <p className="truncate text-[13px]">{p.venta.tipoVenta.nombre}{p.venta.entidad ? ` · ${p.venta.entidad.nombre}` : ''}</p>
          <p className="truncate text-xs text-muted-foreground">{p.venta.nombreProceso}</p>
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">Sin venta · preventa</span>
      ),
  },
  { header: 'Estado', meta: { sort: 'estado' }, cell: ({ row }) => <EstadoBadge estado={row.original.estado} /> },
  { header: 'Prioridad', meta: { sort: 'prioridad' }, cell: ({ row }) => <Prioridad valor={row.original.prioridad} /> },
  {
    header: 'Responsable',
    cell: ({ row: { original: p } }) =>
      p.responsable ? (
        <span className="inline-flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded-full bg-muted text-[10px] font-semibold">{iniciales(p.responsable.nombre, p.responsable.apellido)}</span>
          <span className="text-[13px]">{p.responsable.nombre}</span>
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      ),
  },
  {
    header: 'Costo vigente',
    meta: { align: 'right' },
    cell: ({ row: { original: p } }) =>
      p.planillaActiva ? (
        <div className="text-right">
          <Monto valor={p.planillaActiva.costoTotal} className="font-medium" />
          <p className="text-[11px] text-muted-foreground">
            {p.planillaActiva.codigoPlanilla} v{p.planillaActiva.version} · {etiqueta(p.planillaActiva.estado)}
          </p>
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">Sin costeo</span>
      ),
  },
  { header: 'Actualizado', meta: { sort: 'fechaActualizacion', align: 'right' }, cell: ({ row }) => <span className="whitespace-nowrap text-xs text-muted-foreground">{relativo(row.original.fechaActualizacion)}</span> },
];

function Proyectos() {
  const router = useRouter();
  const sp = useSearchParams();
  const t = useEstadoTabla({ sort: 'fechaActualizacion', dir: 'desc' });
  const [f, setF] = useState<Record<string, string>>({ estado: sp.get('estado') ?? '' });
  const [nuevo, setNuevo] = useState(sp.get('nuevo') === '1');
  const puedeCrear = usePermiso('core.proyecto.crear');
  const empresas = useEmpresasOpc().data;
  const usuarios = useUsuariosOpc().data;
  const tipos = useTiposVenta().data;
  const { data, isFetching } = useQuery({
    queryKey: ['proyectos', t.consulta, f],
    queryFn: () => get<Pagina<Proyecto>>(`/proyectos${qs({ ...t.consulta, ...f })}`),
    placeholderData: (p) => p,
  });
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <>
      <PageHeader
        title="Proyectos"
        description="Núcleo del sistema: cada proyecto pertenece a una empresa y puede estar asociado a una venta o licitación."
        actions={puedeCrear && <Button variant="primary" onClick={() => setNuevo(true)}><Plus /> Nuevo proyecto</Button>}
      />
      <DataTable
        columnas={columnas}
        datos={data?.datos}
        total={data?.total}
        cargando={isFetching}
        estado={t.estado}
        onEstado={t.set}
        buscar="Buscar por nombre, código o empresa…"
        onFila={(p) => router.push(`/proyectos/${p.id}`)}
        toolbar={
          <>
            <Select value={f.idEmpresa ?? ''} onChange={(e) => set('idEmpresa', e.target.value)} className="w-auto max-w-48" aria-label="Empresa">
              <option value="">Empresa</option>
              {empresas?.map((e) => <option key={e.id} value={e.id}>{e.razonSocial}</option>)}
            </Select>
            <Select value={f.estado ?? ''} onChange={(e) => set('estado', e.target.value)} className="w-auto" aria-label="Estado">
              <option value="">Estado</option>
              {EstadoProyecto.map((s) => <option key={s} value={s}>{etiqueta(s)}</option>)}
            </Select>
            <Select value={f.idTipoVenta ?? (f.sinVenta ? 'sin' : '')} onChange={(e) => setF((x) => ({ ...x, idTipoVenta: e.target.value === 'sin' ? '' : e.target.value, sinVenta: e.target.value === 'sin' ? 'true' : '' }))} className="w-auto" aria-label="Tipo de venta">
              <option value="">Tipo de venta</option>
              {tipos?.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              <option value="sin">Sin venta (preventa)</option>
            </Select>
            <Select value={f.idResponsable ?? ''} onChange={(e) => set('idResponsable', e.target.value)} className="w-auto" aria-label="Responsable">
              <option value="">Responsable</option>
              {usuarios?.map((u) => <option key={u.id} value={u.id}>{u.nombre} {u.apellido}</option>)}
            </Select>
          </>
        }
        vacio={<Vacio icono={FolderKanban} titulo="No hay proyectos" descripcion="Cree un proyecto para comenzar el relevamiento y el costeo." />}
      />
      <FormProyecto abierto={nuevo} onAbierto={setNuevo} empresaInicial={Number(sp.get('empresa')) || undefined} onGuardado={(p) => router.push(`/proyectos/${p.id}`)} />
    </>
  );
}

export default function Pagina() {
  return (
    <Suspense>
      <Proyectos />
    </Suspense>
  );
}

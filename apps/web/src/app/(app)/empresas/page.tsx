'use client';
import { useQuery } from '@tanstack/react-query';
import { Building2, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Columna, DataTable, useEstadoTabla } from '@/components/ui/data-table';
import { Select } from '@/components/ui/input';
import { Codigo, PageHeader, Vacio } from '@/components/ui/misc';
import { FormEmpresa } from '@/features/empresas/form-empresa';
import { get, qs } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import type { Empresa, Pagina } from '@/lib/tipos';
import { fecha } from '@/lib/utils';

const columnas: Columna<Empresa>[] = [
  {
    header: 'Razón social',
    meta: { sort: 'razonSocial' },
    cell: ({ row: { original: e } }) => (
      <div className="flex items-center gap-2.5">
        <div className="grid size-8 shrink-0 place-items-center rounded-lg border bg-subtle text-[11px] font-semibold text-muted-foreground">
          {e.razonSocial.slice(0, 2).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="truncate font-medium">{e.razonSocial}</p>
          {e.nombreComercial && <p className="truncate text-xs text-muted-foreground">{e.nombreComercial}</p>}
        </div>
      </div>
    ),
  },
  { header: 'RUC', meta: { sort: 'ruc' }, cell: ({ row }) => <Codigo className="text-foreground/80">{row.original.ruc}</Codigo> },
  { header: 'Contacto', cell: ({ row }) => <span className="text-muted-foreground">{row.original.correo ?? row.original.telefono ?? '—'}</span> },
  {
    header: 'Proyectos',
    meta: { align: 'right' },
    cell: ({ row }) => (
      <span className="num">
        {row.original.proyectosActivos}
        <span className="text-muted-foreground"> / {row.original._count?.proyectos}</span>
      </span>
    ),
  },
  { header: 'Estado', meta: { sort: 'estado' }, cell: ({ row }) => <EstadoBadge estado={row.original.estado} /> },
  { header: 'Alta', meta: { sort: 'fechaCreacion' }, cell: ({ row }) => <span className="text-muted-foreground">{fecha(row.original.fechaCreacion)}</span> },
];

export default function Empresas() {
  const router = useRouter();
  const t = useEstadoTabla({ sort: 'razonSocial' });
  const [estado, setEstado] = useState('');
  const [nuevo, setNuevo] = useState(false);
  const puedeCrear = usePermiso('core.empresa.crear');
  const { data, isFetching } = useQuery({
    queryKey: ['empresas', t.consulta, estado],
    queryFn: () => get<Pagina<Empresa>>(`/empresas${qs({ ...t.consulta, estado })}`),
    placeholderData: (p) => p,
  });
  return (
    <>
      <PageHeader
        title="Empresas"
        description="Clientes y organizaciones. Cada empresa puede tener múltiples proyectos."
        actions={puedeCrear && <Button variant="primary" onClick={() => setNuevo(true)}><Plus /> Nueva empresa</Button>}
      />
      <DataTable
        columnas={columnas}
        datos={data?.datos}
        total={data?.total}
        cargando={isFetching}
        estado={t.estado}
        onEstado={t.set}
        buscar="Buscar por razón social, nombre o RUC…"
        onFila={(e) => router.push(`/empresas/${e.id}`)}
        toolbar={
          <Select value={estado} onChange={(e) => setEstado(e.target.value)} className="w-auto" aria-label="Estado">
            <option value="">Activas e inactivas</option>
            <option value="ACTIVO">Activas</option>
            <option value="INACTIVO">Inactivas</option>
          </Select>
        }
        vacio={<Vacio icono={Building2} titulo="No hay empresas" descripcion="Registre la primera empresa para comenzar a cargar proyectos." accion={puedeCrear && <Button variant="primary" onClick={() => setNuevo(true)}><Plus /> Nueva empresa</Button>} />}
      />
      <FormEmpresa abierto={nuevo} onAbierto={setNuevo} onGuardada={(e) => router.push(`/empresas/${e.id}`)} />
    </>
  );
}

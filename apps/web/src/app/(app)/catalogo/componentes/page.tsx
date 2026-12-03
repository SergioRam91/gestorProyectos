'use client';
import { formatMonto } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import { Boxes, Download, FileUp, MoreHorizontal, Plus, Wrench } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Columna, DataTable, useEstadoTabla } from '@/components/ui/data-table';
import { Input, Select } from '@/components/ui/input';
import { Codigo, PageHeader, Vacio } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/overlay';
import { FormComponente } from '@/features/catalogo/form-componente';
import { Importar } from '@/features/catalogo/importar';
import { useMaestro } from '@/features/opciones';
import { descargar, get, qs } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import type { Componente, Pagina } from '@/lib/tipos';

const columnas: Columna<Componente>[] = [
  { header: 'Código', meta: { sort: 'codigoComponente', className: 'w-36' }, cell: ({ row }) => <Codigo className="font-medium text-foreground">{row.original.codigoComponente}</Codigo> },
  {
    header: 'Descripción',
    meta: { sort: 'descripcion' },
    cell: ({ row: { original: c } }) => (
      <div className="min-w-0 max-w-[440px]">
        <p className="truncate font-medium">{c.descripcion}</p>
        <p className="truncate text-xs text-muted-foreground">{[c.marca?.nombre, c.modelo, c.paisProcedencia?.nombre].filter(Boolean).join(' · ') || '—'}</p>
      </div>
    ),
  },
  {
    header: 'Tipo',
    meta: { sort: 'tipoComponente' },
    cell: ({ row: { original: c } }) =>
      c.tipoComponente === 'BIEN' ? (
        <Badge><Boxes /> Bien</Badge>
      ) : (
        <Badge tone="info"><Wrench /> Servicio{c.modoCosto === 'POR_RECURSOS' ? ' · recursos' : ''}</Badge>
      ),
  },
  { header: 'Distribuidor', cell: ({ row: { original: c } }) => <span className="text-[13px]">{c.distribuidor?.razonSocial ?? '—'}{(c._count?.precios ?? 0) > 1 && <span className="text-xs text-muted-foreground"> +{c._count!.precios - 1}</span>}</span> },
  {
    header: 'Costo ref.',
    meta: { sort: 'costoUnitarioReferencia', align: 'right' },
    cell: ({ row: { original: c } }) => (
      <span className="num whitespace-nowrap">
        {formatMonto(c.costoUnitarioReferencia, c.monedaReferencia)}
        <span className="text-xs text-muted-foreground"> /{c.unidadMedida.abreviatura}</span>
      </span>
    ),
  },
  { header: 'Usos', meta: { align: 'right' }, cell: ({ row }) => <span className="num text-muted-foreground">{row.original._count?.usosEnPlanillas}</span> },
  { header: 'Estado', meta: { sort: 'estado' }, cell: ({ row }) => <EstadoBadge estado={row.original.estado} /> },
];

export default function Componentes() {
  const router = useRouter();
  const t = useEstadoTabla({ sort: 'codigoComponente' });
  const [f, setF] = useState<Record<string, string>>({ estado: 'ACTIVO' });
  const [nuevo, setNuevo] = useState(false);
  const [importar, setImportar] = useState(false);
  const puedeCrear = usePermiso('catalogo.componente.crear');
  const puedeImportar = usePermiso('catalogo.componente.importar');
  const marcas = useMaestro<{ id: number; nombre: string }>('marcas').data;
  const dists = useMaestro<{ id: number; razonSocial: string }>('distribuidores').data;
  const { data, isFetching } = useQuery({ queryKey: ['componentes', t.consulta, f], queryFn: () => get<Pagina<Componente>>(`/componentes${qs({ ...t.consulta, ...f })}`), placeholderData: (p) => p });
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <>
      <PageHeader
        title="Catálogo de componentes"
        description="Catálogo maestro de bienes y servicios. Las planillas toman una copia histórica de cada componente al incorporarlo."
        actions={
          <>
            <Menu>
              <MenuTrigger asChild>
                <Button><MoreHorizontal /> Importar / exportar</Button>
              </MenuTrigger>
              <MenuContent>
                {puedeImportar && <MenuItem onSelect={() => setImportar(true)}><FileUp /> Importar Excel o CSV</MenuItem>}
                <MenuItem onSelect={() => descargar(`/componentes/exportar${qs({ ...f, q: t.consulta.q, formato: 'xlsx' })}`)}><Download /> Exportar a Excel</MenuItem>
                <MenuItem onSelect={() => descargar(`/componentes/exportar${qs({ ...f, q: t.consulta.q, formato: 'csv' })}`)}><Download /> Exportar a CSV</MenuItem>
              </MenuContent>
            </Menu>
            {puedeCrear && <Button variant="primary" onClick={() => setNuevo(true)}><Plus /> Nuevo componente</Button>}
          </>
        }
      />
      <DataTable
        columnas={columnas}
        datos={data?.datos}
        total={data?.total}
        cargando={isFetching}
        estado={t.estado}
        onEstado={t.set}
        buscar="Código, descripción, modelo o marca…"
        onFila={(c) => router.push(`/catalogo/componentes/${c.id}`)}
        toolbar={
          <>
            <Select value={f.tipo ?? ''} onChange={(e) => set('tipo', e.target.value)} className="w-auto" aria-label="Tipo">
              <option value="">Bienes y servicios</option>
              <option value="BIEN">Bienes</option>
              <option value="SERVICIO">Servicios</option>
            </Select>
            <Select value={f.idMarca ?? ''} onChange={(e) => set('idMarca', e.target.value)} className="w-auto" aria-label="Marca">
              <option value="">Marca</option>
              {marcas?.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </Select>
            <Input value={f.modelo ?? ''} onChange={(e) => set('modelo', e.target.value)} placeholder="Modelo" className="w-32" aria-label="Modelo" />
            <Select value={f.idDistribuidor ?? ''} onChange={(e) => set('idDistribuidor', e.target.value)} className="w-auto max-w-48" aria-label="Distribuidor">
              <option value="">Distribuidor</option>
              {dists?.map((m) => <option key={m.id} value={m.id}>{m.razonSocial}</option>)}
            </Select>
            <Select value={f.estado ?? ''} onChange={(e) => set('estado', e.target.value)} className="w-auto" aria-label="Estado">
              <option value="ACTIVO">Activos</option>
              <option value="INACTIVO">Inactivos</option>
              <option value="">Todos</option>
            </Select>
          </>
        }
        vacio={<Vacio icono={Boxes} titulo="El catálogo está vacío" descripcion="Cargue componentes uno a uno o impórtelos desde Excel." />}
      />
      <FormComponente abierto={nuevo} onAbierto={setNuevo} onGuardado={(c) => router.push(`/catalogo/componentes/${c.id}${c.modoCosto === 'POR_RECURSOS' ? '' : '?nuevaAlternativa=1'}`)} />
      <Importar abierto={importar} onAbierto={setImportar} />
    </>
  );
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderPlus, Mail, MapPin, MoreHorizontal, Pencil, Phone, Power } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { EstadoBadge, Prioridad } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, DataList, Skeleton } from '@/components/ui/card';
import { Codigo, PageHeader, Vacio, Confirmar } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/overlay';
import { FormEmpresa } from '@/features/empresas/form-empresa';
import { get, patch } from '@/lib/api';
import { usePermiso } from '@/lib/sesion';
import type { Empresa } from '@/lib/tipos';
import { fecha } from '@/lib/utils';

type Detalle = Empresa & { proyectos: { id: number; codigoProyecto: string; nombre: string; estado: string; prioridad: string; fechaActualizacion: string; venta: { tipoVenta: { nombre: string } } | null }[] };

export default function EmpresaDetalle({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const [editar, setEditar] = useState(false);
  const [confirmarBaja, setConfirmarBaja] = useState(false);
  const puedeEditar = usePermiso('core.empresa.editar');
  const puedeProyecto = usePermiso('core.proyecto.crear');
  const { data: e } = useQuery({ queryKey: ['empresa', Number(id)], queryFn: () => get<Detalle>(`/empresas/${id}`) });
  const estado = useMutation({
    // DEF-018/024: la desactivación se confirma (la API exige "confirmar" si hay proyectos activos)
    mutationFn: () => patch(`/empresas/${id}`, e?.estado === 'ACTIVO' ? { estado: 'INACTIVO', confirmar: true } : { estado: 'ACTIVO' }),
    onSuccess: () => {
      setConfirmarBaja(false);
      toast.success('Estado actualizado');
      qc.invalidateQueries({ queryKey: ['empresa', Number(id)] });
    },
  });
  if (!e) return <Skeleton className="h-64 w-full rounded-xl" />;
  return (
    <>
      <PageHeader
        migas={[{ label: 'Empresas', href: '/empresas' }, { label: e.razonSocial }]}
        title={
          <span className="flex items-center gap-3">
            {e.razonSocial} <EstadoBadge estado={e.estado} />
          </span>
        }
        description={e.nombreComercial ?? undefined}
        meta={<>RUC <Codigo className="text-foreground">{e.ruc}</Codigo></>}
        actions={
          <>
            {puedeProyecto && e.estado === 'ACTIVO' && (
              <Button asChild variant="primary">
                <Link href={`/proyectos?nuevo=1&empresa=${e.id}`}>
                  <FolderPlus /> Nuevo proyecto
                </Link>
              </Button>
            )}
            {puedeEditar && (
              <>
                <Button onClick={() => setEditar(true)}>
                  <Pencil /> Editar
                </Button>
                <Menu>
                  <MenuTrigger asChild>
                    <Button size="icon" aria-label="Más acciones"><MoreHorizontal /></Button>
                  </MenuTrigger>
                  <MenuContent>
                    <MenuItem onSelect={() => (e.estado === 'ACTIVO' ? setConfirmarBaja(true) : estado.mutate())} peligro={e.estado === 'ACTIVO'}>
                      <Power /> {e.estado === 'ACTIVO' ? 'Desactivar empresa' : 'Reactivar empresa'}
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </>
            )}
          </>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <Card>
          <CardHeader title="Datos de contacto" />
          <div className="p-4">
            <DataList
              items={[
                ['Dirección', e.direccion && <span className="inline-flex gap-1.5"><MapPin className="mt-0.5 size-3.5 text-muted-foreground" />{e.direccion}</span>],
                ['Teléfono', e.telefono && <span className="inline-flex gap-1.5"><Phone className="mt-0.5 size-3.5 text-muted-foreground" />{e.telefono}</span>],
                ['Correo', e.correo && <a href={`mailto:${e.correo}`} className="inline-flex gap-1.5 text-primary hover:underline"><Mail className="mt-0.5 size-3.5" />{e.correo}</a>],
                ['Alta', fecha(e.fechaCreacion)],
                ['Actualizada', fecha(e.fechaActualizacion, true)],
              ]}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="Proyectos" description={`${e.proyectos.length} proyecto(s)`} />
          {e.proyectos.length ? (
            <ul className="divide-y">
              {e.proyectos.map((p) => (
                <li key={p.id}>
                  <Link href={`/proyectos/${p.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-subtle">
                    <Codigo className="w-28 shrink-0">{p.codigoProyecto}</Codigo>
                    <span className="min-w-0 flex-1 truncate font-medium">{p.nombre}</span>
                    <span className="hidden text-xs text-muted-foreground md:block">{p.venta?.tipoVenta.nombre ?? 'Sin venta'}</span>
                    <Prioridad valor={p.prioridad} />
                    <EstadoBadge estado={p.estado} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Vacio titulo="Sin proyectos" descripcion="Esta empresa todavía no tiene proyectos." />
          )}
        </Card>
      </div>
      <FormEmpresa abierto={editar} onAbierto={setEditar} empresa={e} />
      <Confirmar
        abierto={confirmarBaja}
        onAbierto={setConfirmarBaja}
        peligro
        titulo={`Desactivar ${e.razonSocial}`}
        descripcion={
          <>
            La empresa no podrá usarse en proyectos nuevos.{' '}
            {e.proyectos.filter((p) => !['CERRADO', 'PERDIDO', 'CANCELADO'].includes(p.estado)).length > 0 && (
              <b>Tiene {e.proyectos.filter((p) => !['CERRADO', 'PERDIDO', 'CANCELADO'].includes(p.estado)).length} proyecto(s) activo(s), que seguirán abiertos.</b>
            )}
          </>
        }
        textoConfirmar="Desactivar"
        cargando={estado.isPending}
        onConfirmar={() => estado.mutate()}
      />
    </>
  );
}

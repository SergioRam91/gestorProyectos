'use client';
import { useQuery } from '@tanstack/react-query';
import { EstadoProyecto, etiqueta } from '@erp/shared';
import { AlarmClock, ArrowUpRight, CalendarClock, ClipboardCheck, FileClock, FolderKanban, Gavel, Handshake, Hourglass, Layers, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, Skeleton } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Monto, PageHeader, Vacio } from '@/components/ui/misc';
import { useEmpresasOpc, useEntidades, useTiposVenta, useUsuariosOpc } from '@/features/opciones';
import { get, qs } from '@/lib/api';
import { usePerfil } from '@/lib/sesion';
import { cn, fecha, relativo } from '@/lib/utils';

interface Dashboard {
  kpis: Record<string, number | string>;
  proyectosPorEstado: { estado: string; cantidad: number }[];
  planillasEnRevision: { id: number; codigo: string; nombre: string; costoTotal: string; proyecto: string; empresa: string }[];
  proximosCierres: { id: number; codigo: string; nombre: string; empresa: string; proceso: string; entidad: string | null; fechaCierre: string }[];
  actividadReciente: { id: string; entidad: string; accion: string; fechaHora: string; idProyecto: number | null; usuario: { nombre: string; apellido: string } | null }[];
}

function Kpi({ titulo, valor, icono: I, detalle, href, destacado }: { titulo: string; valor: React.ReactNode; icono: React.ElementType; detalle?: React.ReactNode; href?: string; destacado?: boolean }) {
  const cuerpo = (
    <Card className={cn('group h-full p-4 transition-colors', href && 'hover:border-border-strong', destacado && 'bg-gradient-to-br from-primary-soft/60 to-card')}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{titulo}</p>
        <I className="size-4 text-muted-foreground/70" />
      </div>
      <p className="num mt-2.5 text-[26px] font-semibold leading-none tracking-tight">{valor}</p>
      {detalle && <p className="mt-2 text-xs text-muted-foreground">{detalle}</p>}
    </Card>
  );
  return href ? <Link href={href}>{cuerpo}</Link> : cuerpo;
}

const ACCIONES: Record<string, string> = {
  CREAR: 'creó',
  EDITAR: 'editó',
  CAMBIO_ESTADO: 'cambió el estado de',
  APROBAR: 'aprobó',
  ANULAR: 'anuló',
  ENVIAR_REVISION: 'envió a revisión',
  NUEVA_VERSION: 'generó una nueva versión de',
  COMPONENTE_AGREGADO: 'agregó un componente en',
  COSTO_ADMIN_CREADO: 'agregó un costo administrativo en',
  COSTO_MODIFICADO: 'modificó un costo en',
  ITEM_CREADO: 'agregó un ítem en',
  MIEMBRO_AGREGADO: 'asignó un miembro en',
  CAMBIO_TIPO_CAMBIO: 'cambió el tipo de cambio de',
  EXPORTAR_PDF: 'exportó a PDF',
  EXPORTAR_EXCEL: 'exportó a Excel',
};
const ENTIDADES: Record<string, string> = { PROYECTO: 'el proyecto', PLANILLA_COSTO: 'la planilla', COSTO_ITEM: 'la planilla', ITEM_COMPONENTE: 'la planilla', COSTO_ADMINISTRATIVO: 'la planilla' };

export default function DashboardPage() {
  const { data: perfil } = usePerfil();
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const { data, isLoading } = useQuery({ queryKey: ['dashboard', f], queryFn: () => get<Dashboard>(`/dashboard${qs(f)}`) });
  const empresas = useEmpresasOpc().data;
  const usuarios = useUsuariosOpc().data;
  const tipos = useTiposVenta().data;
  const entidades = useEntidades().data;
  const k = data?.kpis;
  const maxEstado = Math.max(1, ...(data?.proyectosPorEstado.map((p) => p.cantidad) ?? [1]));
  const hora = new Date().getHours();

  return (
    <>
      <PageHeader
        title={`${hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches'}, ${perfil?.nombre ?? ''}`}
        description="Estado comercial y de costeo de los proyectos que usted puede ver."
      />

      <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Filtros del dashboard">
        <Select value={f.idEmpresa ?? ''} onChange={(e) => set('idEmpresa', e.target.value)} className="w-auto min-w-40" aria-label="Empresa">
          <option value="">Todas las empresas</option>
          {empresas?.map((e) => <option key={e.id} value={e.id}>{e.razonSocial}</option>)}
        </Select>
        <Select value={f.estado ?? ''} onChange={(e) => set('estado', e.target.value)} className="w-auto" aria-label="Estado">
          <option value="">Todos los estados</option>
          {EstadoProyecto.map((s) => <option key={s} value={s}>{etiqueta(s)}</option>)}
        </Select>
        <Select value={f.idResponsable ?? ''} onChange={(e) => set('idResponsable', e.target.value)} className="w-auto" aria-label="Responsable">
          <option value="">Cualquier responsable</option>
          {usuarios?.map((u) => <option key={u.id} value={u.id}>{u.nombre} {u.apellido}</option>)}
        </Select>
        <Select value={f.idTipoVenta ?? ''} onChange={(e) => set('idTipoVenta', e.target.value)} className="w-auto" aria-label="Tipo de venta">
          <option value="">Tipo de venta</option>
          {tipos?.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </Select>
        <Select value={f.idEntidad ?? ''} onChange={(e) => set('idEntidad', e.target.value)} className="w-auto" aria-label="Entidad licitante">
          <option value="">Entidad licitante</option>
          {entidades?.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </Select>
        <div className="flex items-center gap-1.5">
          <Input type="date" value={f.desde ?? ''} onChange={(e) => set('desde', e.target.value)} className="w-auto" aria-label="Desde" />
          <span className="text-xs text-muted-foreground">a</span>
          <Input type="date" value={f.hasta ?? ''} onChange={(e) => set('hasta', e.target.value)} className="w-auto" aria-label="Hasta" />
        </div>
        {Object.values(f).some(Boolean) && (
          <Button variant="ghost" size="sm" onClick={() => setF({})}>
            <RotateCcw /> Limpiar
          </Button>
        )}
      </div>

      {isLoading || !k ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[104px] rounded-xl" />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi destacado titulo="Costo total aprobado" valor={<Monto valor={k.costoTotalAprobadoUsd} />} icono={ClipboardCheck} detalle={<>En curso: <Monto valor={k.costoTotalEnCursoUsd} /></>} />
          <Kpi titulo="Proyectos activos" valor={k.proyectosActivos} icono={FolderKanban} detalle={`${k.totalProyectos} en total`} href="/proyectos" />
          <Kpi titulo="En preventa" valor={k.enPreventa} icono={Hourglass} detalle={`${k.sinVenta} sin venta asociada`} href="/proyectos?estado=PREVENTA" />
          <Kpi titulo="Pendientes de costeo" valor={k.pendientesCosteo} icono={Layers} detalle="Activos sin planilla" />
          <Kpi titulo="Licitaciones" valor={k.licitaciones} icono={Gavel} href="/ventas" />
          <Kpi titulo="Ventas privadas" valor={k.ventasPrivadas} icono={Handshake} href="/ventas" />
          <Kpi titulo="Planillas en revisión" valor={k.planillasEnRevision} icono={FileClock} detalle={`${k.planillasBorrador} en borrador`} />
          <Kpi titulo="Planillas aprobadas" valor={k.planillasAprobadas} icono={ClipboardCheck} />
        </div>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Planillas en revisión" description="Requieren aprobación" />
          {data?.planillasEnRevision.length ? (
            <ul className="divide-y">
              {data.planillasEnRevision.map((p) => (
                <li key={p.id}>
                  <Link href={`/planillas/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-subtle">
                    <div className="grid size-8 place-items-center rounded-lg bg-warning-soft text-warning">
                      <FileClock className="size-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">{p.nombre}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        <span className="num">{p.codigo}</span> · {p.proyecto} · {p.empresa}
                      </p>
                    </div>
                    <Monto valor={p.costoTotal} className="text-[13px] font-medium" />
                    <ArrowUpRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Vacio icono={ClipboardCheck} titulo="Nada pendiente de aprobación" descripcion="Las planillas enviadas a revisión aparecerán aquí." />
          )}
        </Card>

        <Card>
          <CardHeader title="Proyectos por estado" description={`${k?.totalProyectos ?? 0} proyectos`} />
          <div className="space-y-2.5 p-4">
            {data?.proyectosPorEstado.length ? (
              [...data.proyectosPorEstado]
                .sort((a, b) => b.cantidad - a.cantidad)
                .map((p) => (
                  <Link key={p.estado} href={`/proyectos?estado=${p.estado}`} className="group block" title={`${etiqueta(p.estado)}: ${p.cantidad}`}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-foreground/80 group-hover:text-foreground">{etiqueta(p.estado)}</span>
                      <span className="num font-medium">{p.cantidad}</span>
                    </div>
                    <div className="h-2 rounded-full bg-muted">
                      <div className="h-2 rounded-full bg-bar transition-all group-hover:brightness-110" style={{ width: `${(p.cantidad / maxEstado) * 100}%` }} />
                    </div>
                  </Link>
                ))
            ) : (
              <p className="py-6 text-center text-xs text-muted-foreground">Sin proyectos</p>
            )}
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Próximos cierres de procesos" description="Licitaciones y ventas con fecha de cierre" />
          {data?.proximosCierres.length ? (
            <ul className="divide-y">
              {data.proximosCierres.map((c) => {
                const dias = Math.ceil((new Date(c.fechaCierre).getTime() - Date.now()) / 86400000);
                return (
                  <li key={c.id}>
                    <Link href={`/proyectos/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-subtle">
                      <div className={cn('grid size-8 place-items-center rounded-lg', dias <= 7 ? 'bg-destructive-soft text-destructive' : 'bg-muted text-muted-foreground')}>
                        {dias <= 7 ? <AlarmClock className="size-4" /> : <CalendarClock className="size-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium">{c.proceso}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {c.entidad ?? 'Venta privada'} · {c.codigo} · {c.empresa}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[13px]">{fecha(c.fechaCierre)}</p>
                        <p className={cn('text-xs', dias <= 7 ? 'text-destructive' : 'text-muted-foreground')}>en {dias} días</p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Vacio icono={CalendarClock} titulo="Sin cierres próximos" />
          )}
        </Card>

        <Card>
          <CardHeader title="Actividad reciente" />
          <ul className="space-y-3 p-4">
            {data?.actividadReciente.length ? (
              data.actividadReciente.map((a) => (
                <li key={a.id} className="flex gap-2.5 text-xs">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-border-strong" />
                  <div>
                    <p>
                      <span className="font-medium">{a.usuario ? `${a.usuario.nombre} ${a.usuario.apellido}` : 'Sistema'}</span>{' '}
                      <span className="text-muted-foreground">
                        {ACCIONES[a.accion] ?? a.accion.toLowerCase().replaceAll('_', ' ')} {ENTIDADES[a.entidad] ?? ''}
                      </span>
                    </p>
                    <p className="text-muted-foreground/80">{relativo(a.fechaHora)}</p>
                  </div>
                </li>
              ))
            ) : (
              <p className="text-xs text-muted-foreground">Sin actividad</p>
            )}
          </ul>
        </Card>
      </div>
    </>
  );
}

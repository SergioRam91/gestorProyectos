'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { etiqueta, planillaCrearSchema } from '@erp/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  Building2,
  Calculator,
  CalendarDays,
  ClipboardList,
  FilePlus2,
  FileSpreadsheet,
  Gavel,
  LayoutGrid,
  LibraryBig,
  Pencil,
  Receipt,
  Ruler,
  ScrollText,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Badge, EstadoBadge, Prioridad } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, DataList, Skeleton } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Codigo, Monto, PageHeader, Vacio } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay';
import { useTcVigente, useUsuariosOpc } from '@/features/opciones';
import { SeccionIndirectos } from '@/features/indirectos/seccion-proyecto';
import { FormProyecto } from '@/features/proyectos/form-proyecto';
import { del, get, post } from '@/lib/api';
import { tiene } from '@/lib/sesion';
import type { Planilla, PlanillaResumen, Proyecto } from '@/lib/tipos';
import { cn, fecha, iniciales, relativo } from '@/lib/utils';

interface ResumenCosteo {
  activa: (PlanillaResumen & { nombre: string; costoComponentes: string; costoGestiones: string; costoAdministrativoExterno: string; costoAdministrativoInterno: string; tipoCambio: string; costoTotalLocal: string }) | null;
  series: {
    codigo: string;
    nombre: string;
    ultimaVersion: PlanillaResumen & { nombre: string; fechaActualizacion: string; _count: { items: number }; creador: { nombre: string; apellido: string } };
    aprobada: PlanillaResumen | null;
    versiones: (PlanillaResumen & { fechaCreacion: string })[];
  }[];
}

const MODULOS = [
  { clave: 'relevamiento', nombre: 'Relevamiento', icono: Ruler },
  { clave: 'propuesta', nombre: 'Propuesta comercial', icono: FileSpreadsheet },
  { clave: 'precios-referenciales', nombre: 'Precios referenciales', icono: LibraryBig },
  { clave: 'especificaciones', nombre: 'Especificaciones técnicas', icono: ClipboardList },
  { clave: 'licitacion', nombre: 'Proceso licitatorio', icono: ScrollText },
];

function NuevaPlanilla({ idProyecto, abierto, onAbierto }: { idProyecto: number; abierto: boolean; onAbierto: (v: boolean) => void }) {
  const router = useRouter();
  const tc = useTcVigente().data;
  const f = useForm<z.input<typeof planillaCrearSchema>>({ resolver: zodResolver(planillaCrearSchema), values: { nombre: '', tipoCambio: tc?.valor ?? '', observaciones: '' } });
  const m = useMutation({
    mutationFn: (d: z.input<typeof planillaCrearSchema>) => post<Planilla>(`/proyectos/${idProyecto}/planillas`, { ...d, tipoCambio: d.tipoCambio || undefined }),
    onSuccess: (p) => {
      toast.success(`Planilla ${p.codigoPlanilla} creada`);
      router.push(`/planillas/${p.id}`);
    },
  });
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent title="Nueva planilla de costos" description="Se calcula en USD. El tipo de cambio queda guardado en la planilla y puede ajustarse mientras sea borrador.">
        <form id="nueva-planilla" onSubmit={f.handleSubmit((d) => m.mutate(d))} className="space-y-4 px-5 py-5">
          <Field label="Nombre" required error={f.formState.errors.nombre?.message}>
            <Input autoFocus {...f.register('nombre')} placeholder="Ej. Solución de seguridad perimetral" />
          </Field>
          <Field label="Tipo de cambio (PYG por 1 USD)" error={f.formState.errors.tipoCambio?.message} hint={tc ? `Vigente: ${tc.valor} al ${fecha(tc.fecha)}` : 'No hay tipo de cambio de referencia: ingréselo.'}>
            <Input inputMode="decimal" className="num" {...f.register('tipoCambio')} />
          </Field>
          <Field label="Observaciones">
            <Textarea {...f.register('observaciones')} className="min-h-14" />
          </Field>
        </form>
        <DialogFooter>
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          <Button variant="primary" type="submit" form="nueva-planilla" loading={m.isPending}>
            Crear y abrir editor
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TabCosteo({ p }: { p: Proyecto }) {
  const [nueva, setNueva] = useState(false);
  const { data } = useQuery({ queryKey: ['costeo-proyecto', p.id], queryFn: () => get<ResumenCosteo>(`/proyectos/${p.id}/costeo`) });
  const puedeCrear = tiene(p.permisos, 'costeo.planilla.crear');
  if (!data) return <Skeleton className="h-48 w-full rounded-xl" />;
  const a = data.activa;
  return (
    <div className="space-y-5">
      {a ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-subtle px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Calculator className="size-4 text-primary" />
              <p className="text-[13px] font-semibold">Planilla activa</p>
              <Codigo>
                {a.codigoPlanilla} · v{a.version}
              </Codigo>
              <EstadoBadge estado={a.estado} />
            </div>
            <Button asChild size="sm">
              <Link href={`/planillas/${a.id}`}>
                Abrir <ArrowRight />
              </Link>
            </Button>
          </div>
          <div className="grid grid-cols-2 divide-x divide-y md:grid-cols-5 md:divide-y-0">
            {[
              ['Componentes', a.costoComponentes],
              ['Gestiones', a.costoGestiones],
              ['Adm. externa', a.costoAdministrativoExterno],
              ['Adm. interna', a.costoAdministrativoInterno],
            ].map(([k, v]) => (
              <div key={k} className="p-4">
                <p className="text-xs text-muted-foreground">{k}</p>
                <Monto valor={v} className="mt-1 block text-[15px] font-medium" />
              </div>
            ))}
            <div className="col-span-2 bg-primary-soft/40 p-4 md:col-span-1">
              <p className="text-xs font-medium text-primary-soft-foreground">Costo total</p>
              <Monto valor={a.costoTotal} className="mt-1 block text-lg font-semibold" />
              <Monto valor={a.costoTotalLocal} moneda="PYG" className="text-xs text-muted-foreground" />
            </div>
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Planillas de costos"
          description="Cada serie conserva todas sus versiones. Una planilla aprobada no se modifica: se versiona."
          actions={puedeCrear && <Button variant="primary" size="sm" onClick={() => setNueva(true)}><FilePlus2 /> Nueva planilla</Button>}
        />
        {data.series.length ? (
          <ul className="divide-y">
            {data.series.map((s) => (
              <li key={s.codigo} className="px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-3">
                  <Link href={`/planillas/${s.ultimaVersion.id}`} className="min-w-0 flex-1 group">
                    <p className="flex items-center gap-2 font-medium group-hover:text-primary">
                      <Codigo className="text-foreground/70">{s.codigo}</Codigo> {s.nombre}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Última: v{s.ultimaVersion.version} · {s.ultimaVersion._count.items} ítems · {s.ultimaVersion.creador.nombre} {s.ultimaVersion.creador.apellido} · {relativo(s.ultimaVersion.fechaActualizacion)}
                    </p>
                  </Link>
                  <EstadoBadge estado={s.ultimaVersion.estado} />
                  <Monto valor={s.ultimaVersion.costoTotal} className="w-32 text-right font-medium" />
                </div>
                {s.versiones.length > 1 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {s.versiones.map((v) => (
                      <Link key={v.id} href={`/planillas/${v.id}`} className="inline-flex items-center gap-1.5 rounded-md border bg-subtle px-2 py-1 text-[11px] hover:border-border-strong">
                        <span className="num font-medium">v{v.version}</span>
                        <span className="text-muted-foreground">{etiqueta(v.estado)}</span>
                        <Monto valor={v.costoTotal} className="text-muted-foreground" />
                      </Link>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Vacio icono={Calculator} titulo="Proyecto pendiente de costeo" descripcion="Cree la primera planilla de costos a partir del catálogo maestro." accion={puedeCrear && <Button variant="primary" onClick={() => setNueva(true)}><FilePlus2 /> Nueva planilla</Button>} />
        )}
      </Card>
      <NuevaPlanilla idProyecto={p.id} abierto={nueva} onAbierto={setNueva} />
    </div>
  );
}

function TabEquipo({ p }: { p: Proyecto }) {
  const qc = useQueryClient();
  const usuarios = useUsuariosOpc().data;
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => get<{ id: number; codigo: string; nombre: string; asignableProyecto: boolean }[]>('/roles') }).data;
  const [u, setU] = useState('');
  const [r, setR] = useState('');
  const puede = tiene(p.permisos, 'core.proyecto.asignar_miembros');
  const refrescar = () => qc.invalidateQueries({ queryKey: ['proyecto', p.id] });
  const agregar = useMutation({ mutationFn: () => post(`/proyectos/${p.id}/miembros`, { idUsuario: Number(u), idRol: Number(r) }), onSuccess: () => { toast.success('Miembro asignado'); setU(''); refrescar(); } });
  const quitar = useMutation({ mutationFn: (m: { idUsuario: number; idRol: number }) => del(`/proyectos/${p.id}/miembros?idUsuario=${m.idUsuario}&idRol=${m.idRol}`), onSuccess: refrescar });
  return (
    <Card>
      <CardHeader title="Equipo del proyecto" description="Los roles asignados aquí aplican solo a este proyecto y se suman a los roles globales del usuario." />
      {puede && (
        <div className="flex flex-wrap items-end gap-2 border-b bg-subtle px-4 py-3">
          <Field label="Usuario" className="min-w-52 flex-1">
            <Select value={u} onChange={(e) => setU(e.target.value)}>
              <option value="">Seleccione…</option>
              {usuarios?.map((x) => <option key={x.id} value={x.id}>{x.nombre} {x.apellido} · {x.email}</option>)}
            </Select>
          </Field>
          <Field label="Rol en el proyecto" className="min-w-48">
            <Select value={r} onChange={(e) => setR(e.target.value)}>
              <option value="">Seleccione…</option>
              {roles?.filter((x) => x.asignableProyecto).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </Select>
          </Field>
          <Button variant="primary" disabled={!u || !r} loading={agregar.isPending} onClick={() => agregar.mutate()}>
            <UserPlus /> Asignar
          </Button>
        </div>
      )}
      {p.miembros?.length ? (
        <ul className="divide-y">
          {p.miembros.map((m) => (
            <li key={`${m.idUsuario}-${m.idRol}`} className="flex items-center gap-3 px-4 py-3">
              <span className="grid size-8 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary-soft-foreground">{iniciales(m.usuario.nombre, m.usuario.apellido)}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium">{m.usuario.nombre} {m.usuario.apellido}</p>
                <p className="text-xs text-muted-foreground">{m.usuario.email}</p>
              </div>
              <Badge tone="primary">{m.rol.nombre}</Badge>
              {puede && (
                <Button variant="ghost" size="icon-sm" onClick={() => quitar.mutate(m)} aria-label="Quitar">
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Vacio icono={Users} titulo="Sin miembros asignados" descripcion="Los usuarios con roles globales ya pueden ver este proyecto según sus permisos." />
      )}
    </Card>
  );
}

function TabActividad({ id }: { id: number }) {
  const { data } = useQuery({ queryKey: ['actividad', id], queryFn: () => get<{ id: string; accion: string; entidad: string; fechaHora: string; usuario: { nombre: string; apellido: string } | null; valorNuevo: Record<string, unknown> | null }[]>(`/proyectos/${id}/actividad`) });
  return (
    <Card>
      <CardHeader title="Historial del proyecto" description="Registro de auditoría: quién hizo qué y cuándo." />
      <ol className="relative space-y-4 p-5 before:absolute before:inset-y-5 before:left-[25px] before:w-px before:bg-border">
        {data?.map((a) => (
          <li key={a.id} className="relative flex gap-3 pl-0">
            <span className="relative z-10 mt-1 grid size-3 place-items-center rounded-full border-2 border-card bg-border-strong" />
            <div className="text-[13px]">
              <p>
                <span className="font-medium">{a.usuario ? `${a.usuario.nombre} ${a.usuario.apellido}` : 'Sistema'}</span>{' '}
                <span className="text-muted-foreground">· {a.accion.replaceAll('_', ' ').toLowerCase()} · {a.entidad.replaceAll('_', ' ').toLowerCase()}</span>
              </p>
              <p className="text-xs text-muted-foreground">{fecha(a.fechaHora, true)}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export default function FichaProyecto({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [editar, setEditar] = useState(false);
  const [tab, setTab] = useState('costeo');
  const { data: p } = useQuery({ queryKey: ['proyecto', Number(id)], queryFn: () => get<Proyecto>(`/proyectos/${id}`) });
  if (!p) return <Skeleton className="h-72 w-full rounded-xl" />;
  const v = p.venta;
  return (
    <>
      <PageHeader
        migas={[{ label: 'Proyectos', href: '/proyectos' }, { label: p.codigoProyecto }]}
        title={p.nombre}
        meta={
          <>
            <Codigo className="text-foreground/80">{p.codigoProyecto}</Codigo>
            <Link href={`/empresas/${p.empresa.id}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Building2 className="size-3.5" />{p.empresa.razonSocial}</Link>
            <span className="inline-flex items-center gap-1.5"><Gavel className="size-3.5" />{v ? `${v.tipoVenta.nombre}${v.entidad ? ` · ${v.entidad.nombre}` : ''}` : 'Sin venta (preventa)'}</span>
            <EstadoBadge estado={p.estado} />
            <Prioridad valor={p.prioridad} />
          </>
        }
        actions={
          <>
            {tiene(p.permisos, 'finanzas.analisis.ver') && (
              <Button asChild><Link href={`/finanzas?proyecto=${p.id}`}><Calculator /> Análisis financiero</Link></Button>
            )}
            {tiene(p.permisos, 'core.proyecto.editar') && <Button onClick={() => setEditar(true)}><Pencil /> Editar</Button>}
          </>
        }
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-5">
          <TabsTrigger value="resumen"><LayoutGrid /> Resumen</TabsTrigger>
          <TabsTrigger value="costeo"><Calculator /> Costeo</TabsTrigger>
          {tiene(p.permisos, 'indirectos.ver') && <TabsTrigger value="indirectos"><Receipt /> Gastos indirectos</TabsTrigger>}
          <TabsTrigger value="equipo"><Users /> Equipo <span className="num text-xs text-muted-foreground">{p.miembros?.length}</span></TabsTrigger>
          <TabsTrigger value="actividad"><Activity /> Actividad</TabsTrigger>
        </TabsList>
        <TabsContent value="resumen">
          <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
            <div className="space-y-5">
              <Card>
                <CardHeader title="Datos del proyecto" />
                <div className="p-4">
                  <DataList
                    items={[
                      ['Descripción', p.descripcion],
                      ['Responsable', p.responsable && `${p.responsable.nombre} ${p.responsable.apellido}`],
                      ['Fechas', <span key="f" className="inline-flex items-center gap-1.5"><CalendarDays className="size-3.5 text-muted-foreground" />{fecha(p.fechaInicio)} → {fecha(p.fechaCierre)}</span>],
                      ['Creado por', p.creador && `${p.creador.nombre} ${p.creador.apellido} · ${fecha(p.fechaCreacion)}`],
                      ['Observaciones', p.observaciones],
                    ]}
                  />
                </div>
              </Card>
              <Card>
                <CardHeader title="Módulos del proyecto" description="Satélites que se relacionan con el proyecto." />
                <div className="grid gap-px overflow-hidden rounded-b-xl bg-border sm:grid-cols-2 lg:grid-cols-3">
                  <button onClick={() => setTab('costeo')} className="flex items-center gap-3 bg-card p-4 text-left hover:bg-subtle">
                    <Calculator className="size-4 text-primary" />
                    <span className="text-[13px] font-medium">Costeo</span>
                    <Badge tone="success" className="ml-auto">Activo</Badge>
                  </button>
                  {MODULOS.map((m) => (
                    <Link key={m.clave} href={`/modulos/${m.clave}`} className={cn('flex items-center gap-3 bg-card p-4 hover:bg-subtle')}>
                      <m.icono className="size-4 text-muted-foreground" />
                      <span className="text-[13px] text-muted-foreground">{m.nombre}</span>
                      <Badge tone="outline" className="ml-auto">Pronto</Badge>
                    </Link>
                  ))}
                </div>
              </Card>
            </div>
            <Card className="h-fit">
              <CardHeader title="Venta asociada" />
              <div className="p-4">
                {v ? (
                  <DataList
                    items={[
                      ['Tipo', v.tipoVenta.nombre],
                      ['Entidad', v.entidad?.nombre],
                      ['Proceso', v.nombreProceso],
                      ['Referencia', v.numeroReferencia && <Codigo key="r">{v.numeroReferencia}</Codigo>],
                      ['Cierre', fecha(v.fechaCierre ?? null)],
                      ['Monto ref.', v.montoReferencial ? <Monto key="m" valor={v.montoReferencial} moneda={v.monedaMonto ?? 'PYG'} /> : null],
                      ['Estado', v.estado && <EstadoBadge key="e" estado={v.estado} />],
                    ]}
                  />
                ) : (
                  <p className="text-[13px] text-muted-foreground">El proyecto todavía no está asociado a una venta: se encuentra en etapa de análisis o preventa.</p>
                )}
              </div>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value="costeo"><TabCosteo p={p} /></TabsContent>
        {tiene(p.permisos, 'indirectos.ver') && <TabsContent value="indirectos"><SeccionIndirectos idProyecto={p.id} permisos={p.permisos} /></TabsContent>}
        <TabsContent value="equipo"><TabEquipo p={p} /></TabsContent>
        <TabsContent value="actividad"><TabActividad id={p.id} /></TabsContent>
      </Tabs>
      <FormProyecto abierto={editar} onAbierto={setEditar} proyecto={p} />
    </>
  );
}

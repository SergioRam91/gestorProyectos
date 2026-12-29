'use client';
import { etiqueta, formatNumero } from '@erp/shared';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  Check,
  ChevronDown,
  Copy,
  FileDown,
  FileSpreadsheet,
  GitBranchPlus,
  Layers,
  Lock,
  MoreHorizontal,
  PieChart,
  RefreshCcw,
  Send,
  Undo2,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { EstadoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Aviso, Codigo, Confirmar, Monto, PageHeader } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Popover, PopoverContent, PopoverTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay';
import { useMutacionPlanilla } from '@/features/planilla/comun';
import { CostosAdministrativosHistoricos } from '@/features/planilla/costos-admin';
import { EditorItems } from '@/features/planilla/items';
import { PanelTotales, ResumenFinal } from '@/features/planilla/resumen';
import { descargar, get, patch, post } from '@/lib/api';
import { tiene } from '@/lib/sesion';
import type { Planilla } from '@/lib/tipos';
import { fecha, relativo } from '@/lib/utils';

function TipoCambio({ p, editable }: { p: Planilla; editable: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [v, setV] = useState(p.tipoCambio);
  const [fuente, setFuente] = useState(p.fuenteTipoCambio ?? '');
  const m = useMutacionPlanilla(p.id, (_: void, h) => patch<Planilla>(`/planillas/${p.id}`, { tipoCambio: v, fuenteTipoCambio: fuente || null, revision: p.revision }, h));
  const texto = (
    <span className="inline-flex items-center gap-1">
      TC <span className="num font-medium text-foreground">{formatNumero(p.tipoCambio, 2)}</span> PYG/USD · {fecha(p.fechaTipoCambio)}
      {p.fuenteTipoCambio && <span className="text-muted-foreground">· {p.fuenteTipoCambio}</span>}
      {editable && <ChevronDown className="size-3" />}
    </span>
  );
  if (!editable) return texto;
  return (
    <Popover open={abierto} onOpenChange={(o) => { setAbierto(o); setV(p.tipoCambio); setFuente(p.fuenteTipoCambio ?? ''); }}>
      <PopoverTrigger asChild><button className="rounded px-1 hover:bg-muted">{texto}</button></PopoverTrigger>
      <PopoverContent className="w-80 space-y-3">
        <p className="text-xs text-muted-foreground">USD → {p.monedaConsolidacion}. El TC pertenece a esta versión de la planilla y lo usan los análisis financieros vinculados.</p>
        <Field label="Tipo de cambio de la planilla" hint="Se reconvierten a USD los costos cotizados en guaraníes y se recalculan los subtotales en Gs.">
          <Input value={v} onChange={(e) => setV(e.target.value)} className="num text-right" inputMode="decimal" autoFocus />
        </Field>
        <Field label="Fuente" hint="Ej. BCP referencial, cotización bancaria del día">
          <Input value={fuente} onChange={(e) => setFuente(e.target.value)} maxLength={150} />
        </Field>
        <Button
          variant="primary"
          size="sm"
          className="w-full"
          loading={m.isPending}
          onClick={() =>
            m.mutate(undefined, {
              onSuccess: (r) => {
                setAbierto(false);
                const n = r.analisisSincronizados?.length ?? 0;
                toast.success(n ? `Tipo de cambio actualizado. Análisis en borrador recalculados: ${r.analisisSincronizados!.join(', ')}` : 'Tipo de cambio actualizado; costos en guaraníes recalculados');
              },
            })
          }
        >
          Aplicar
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export default function EditorPlanilla({ params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = use(params);
  const id = Number(idStr);
  const router = useRouter();
  const [anular, setAnular] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [confirmarAprobar, setConfirmarAprobar] = useState(false);
  const { data: p, isLoading } = useQuery({ queryKey: ['planilla', id], queryFn: () => get<Planilla>(`/planillas/${id}`) });

  const useAccion = (ruta: string, msg?: string, body?: () => object) =>
    useMutacionPlanilla<void>(id, (_, h) => post<Planilla>(`/planillas/${id}/${ruta}`, body?.(), h), msg);
  /** Avisos del servidor (costos administrativos no copiados, líneas no actualizadas): se muestran, nunca se ocultan. */
  const avisar = (r: Planilla) => {
    for (const a of r.avisos ?? []) toast.warning(a, { duration: 10000 });
    const om = r.actualizacion?.lineasOmitidas ?? [];
    if (om.length) toast.warning(`${om.length} línea(s) no se actualizaron: ${om.map((o) => `${o.codigo} (${o.motivo})`).join('; ')}`, { duration: 12000 });
  };
  const enviar = useAccion('enviar-revision', 'Planilla enviada a revisión');
  const devolver = useAccion('devolver', 'Planilla devuelta a borrador');
  const aprobar = useAccion('aprobar', 'Planilla aprobada');
  const refrescar = useAccion('actualizar-costos', 'Costos actualizados desde el catálogo');
  const anularM = useAccion('anular', 'Planilla anulada', () => ({ motivo }));
  const versionM = useAccion('nueva-version');
  const duplicarM = useAccion('duplicar', undefined, () => ({}));

  if (isLoading || !p) return <div className="space-y-4"><Skeleton className="h-16 w-1/2" /><Skeleton className="h-96 w-full rounded-xl" /></div>;

  const permisos = p.permisos;
  const borrador = p.estado === 'BORRADOR';
  const editable = borrador && tiene(permisos, 'costeo.planilla.editar');
  const puedeCosto = tiene(permisos, 'costeo.planilla.modificar_costo');
  const exportar = async (fmt: 'excel' | 'pdf') => {
    try {
      await descargar(`/planillas/${p.id}/exportar/${fmt}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const ultimaAbierta = p.versiones.find((v) => v.estado === 'BORRADOR' || v.estado === 'EN_REVISION');

  return (
    <>
      <PageHeader
        migas={[
          { label: 'Proyectos', href: '/proyectos' },
          { label: p.proyecto.codigoProyecto, href: `/proyectos/${p.proyecto.id}` },
          { label: `${p.codigoPlanilla} v${p.version}` },
        ]}
        title={<span className="flex flex-wrap items-center gap-3">{p.nombre} <EstadoBadge estado={p.estado} /></span>}
        meta={
          <>
            <Menu>
              <MenuTrigger asChild>
                <button className="inline-flex items-center gap-1 rounded px-1 hover:bg-muted">
                  <Codigo className="text-foreground">{p.codigoPlanilla}</Codigo> · versión <span className="num font-medium text-foreground">{p.version}</span> de {p.versiones.length}
                  <ChevronDown className="size-3" />
                </button>
              </MenuTrigger>
              <MenuContent align="start" className="w-72">
                <MenuLabel>Versiones de {p.codigoPlanilla}</MenuLabel>
                {p.versiones.map((v) => (
                  <MenuItem key={v.id} onSelect={() => router.push(`/planillas/${v.id}`)}>
                    <span className="num w-7 font-medium text-foreground">v{v.version}</span>
                    <span className="flex-1 text-xs">{etiqueta(v.estado)} · {fecha(v.fechaCreacion)}</span>
                    <Monto valor={v.costoTotal} className="text-xs" />
                    {v.id === p.id && <Check className="size-3.5" />}
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
            <Link href={`/proyectos/${p.proyecto.id}`} className="hover:text-foreground">{p.proyecto.empresa.razonSocial}</Link>
            <TipoCambio p={p} editable={editable} />
            <span>Creada por {p.creador.nombre} {p.creador.apellido} · actualizada {relativo(p.fechaActualizacion)}</span>
          </>
        }
        actions={
          <>
            <Menu>
              <MenuTrigger asChild><Button><FileDown /> Exportar</Button></MenuTrigger>
              <MenuContent>
                <MenuItem disabled={!tiene(permisos, 'costeo.planilla.exportar')} onSelect={() => exportar('excel')}><FileSpreadsheet /> Excel (.xlsx)</MenuItem>
                <MenuItem disabled={!tiene(permisos, 'costeo.planilla.exportar')} onSelect={() => exportar('pdf')}><FileDown /> PDF</MenuItem>
              </MenuContent>
            </Menu>
            {borrador && tiene(permisos, 'costeo.planilla.enviar_revision') && (
              <Button variant="primary" loading={enviar.isPending} onClick={() => enviar.mutate()}><Send /> Enviar a revisión</Button>
            )}
            {p.estado === 'EN_REVISION' && tiene(permisos, 'costeo.planilla.enviar_revision') && (
              <Button loading={devolver.isPending} onClick={() => devolver.mutate()}><Undo2 /> Devolver a borrador</Button>
            )}
            {p.estado === 'EN_REVISION' && tiene(permisos, 'costeo.planilla.aprobar') && (
              <Button variant="primary" onClick={() => setConfirmarAprobar(true)}><Check /> Aprobar</Button>
            )}
            {['APROBADA', 'REEMPLAZADA', 'ANULADA'].includes(p.estado) && p.esUltimaVersion && tiene(permisos, 'costeo.planilla.crear') && (
              <Button variant="primary" loading={versionM.isPending} onClick={() => versionM.mutate(undefined, { onSuccess: (n) => { toast.success(`Versión ${n.version} creada como borrador`); avisar(n); router.push(`/planillas/${n.id}`); } })}>
                <GitBranchPlus /> Nueva versión
              </Button>
            )}
            <Menu>
              <MenuTrigger asChild><Button size="icon" aria-label="Más acciones"><MoreHorizontal /></Button></MenuTrigger>
              <MenuContent>
                {tiene(permisos, 'costeo.planilla.crear') && (
                  <MenuItem onSelect={() => duplicarM.mutate(undefined, { onSuccess: (n) => { toast.success(`Duplicada como ${n.codigoPlanilla}`); avisar(n); router.push(`/planillas/${n.id}`); } })}><Copy /> Duplicar como nueva planilla</MenuItem>
                )}
                {editable && <MenuItem onSelect={() => refrescar.mutate(undefined, { onSuccess: avisar })}><RefreshCcw /> Actualizar costos desde el catálogo</MenuItem>}
                {['BORRADOR', 'EN_REVISION', 'APROBADA'].includes(p.estado) && tiene(permisos, 'costeo.planilla.anular') && (
                  <>
                    <MenuSeparator />
                    <MenuItem peligro onSelect={() => setAnular(true)}><Ban /> Anular planilla</MenuItem>
                  </>
                )}
              </MenuContent>
            </Menu>
          </>
        }
      />

      {!borrador && (
        <Aviso tono={p.estado === 'ANULADA' ? 'danger' : p.estado === 'EN_REVISION' ? 'warning' : 'info'} icono={Lock} className="mb-4">
          {p.estado === 'EN_REVISION' && 'En revisión: el contenido está bloqueado hasta que se apruebe o se devuelva a borrador.'}
          {p.estado === 'APROBADA' && <>Aprobada por {p.aprobador?.nombre} {p.aprobador?.apellido} el {fecha(p.fechaAprobacion, true)}. No puede modificarse: genere una nueva versión para hacer cambios.</>}
          {p.estado === 'REEMPLAZADA' && 'Esta versión fue reemplazada por una aprobación posterior. Se conserva como historial.'}
          {p.estado === 'ANULADA' && <>Anulada el {fecha(p.fechaAnulacion, true)}. Motivo: {p.motivoAnulacion}</>}
          {ultimaAbierta && ultimaAbierta.id !== p.id && (
            <> · <Link href={`/planillas/${ultimaAbierta.id}`} className="font-medium underline">Ir a la v{ultimaAbierta.version} ({etiqueta(ultimaAbierta.estado).toLowerCase()})</Link></>
          )}
        </Aviso>
      )}

      {!!p.advertenciasDuplicacion?.length && (
        <Aviso tono="warning" className="mb-4">
          <p className="font-medium">Posibles duplicaciones de costo</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {p.advertenciasDuplicacion.map((a, i) => <li key={i}>{a.mensaje}</li>)}
          </ul>
        </Aviso>
      )}

      <div className="grid gap-5 2xl:grid-cols-[1fr_300px]">
        <Tabs defaultValue="items" className="min-w-0">
          <TabsList className="mb-4">
            <TabsTrigger value="items"><Layers /> Ítems y componentes <span className="num text-xs text-muted-foreground">{p.items.length}</span></TabsTrigger>
            {p.modeloCalculo === 'LEGACY_V1' && p.costosAdmin.length > 0 && (
              <TabsTrigger value="admin"><Wallet /> Costos administrativos (histórico) <span className="num text-xs text-muted-foreground">{p.costosAdmin.length}</span></TabsTrigger>
            )}
            <TabsTrigger value="resumen"><PieChart /> Resumen</TabsTrigger>
          </TabsList>
          <TabsContent value="items"><EditorItems planilla={p} editable={editable} puedeCosto={puedeCosto} /></TabsContent>
          <TabsContent value="admin"><CostosAdministrativosHistoricos planilla={p} /></TabsContent>
          <TabsContent value="resumen"><ResumenFinal p={p} /></TabsContent>
        </Tabs>
        <aside className="2xl:sticky 2xl:top-6 2xl:self-start 2xl:pt-[52px]">
          <PanelTotales p={p} />
          {p.observaciones && <p className="mt-3 rounded-lg border bg-card p-3 text-xs text-muted-foreground">{p.observaciones}</p>}
        </aside>
      </div>

      <Confirmar
        abierto={confirmarAprobar}
        onAbierto={setConfirmarAprobar}
        titulo={`Aprobar ${p.codigoPlanilla} v${p.version}`}
        descripcion={<>El costo total de <b><Monto valor={p.costoTotal} /></b> quedará congelado. {p.versiones.some((v) => v.estado === 'APROBADA') && 'La versión aprobada anterior pasará a «Reemplazada».'}</>}
        textoConfirmar="Aprobar planilla"
        cargando={aprobar.isPending}
        onConfirmar={() => aprobar.mutate(undefined, { onSuccess: () => setConfirmarAprobar(false) })}
      />
      <Confirmar
        abierto={anular}
        onAbierto={setAnular}
        peligro
        titulo={`Anular ${p.codigoPlanilla} v${p.version}`}
        descripcion="La planilla se conservará como historial pero no podrá usarse. Esta acción no se puede deshacer."
        textoConfirmar="Anular"
        cargando={anularM.isPending}
        onConfirmar={() => anularM.mutate(undefined, { onSuccess: () => { setAnular(false); setMotivo(''); } })}
      >
        <Field label="Motivo" required>
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
        </Field>
      </Confirmar>
    </>
  );
}
